// The format builder: pick a template or design your own stages, then create the tournament.
import { h, field, numBox, selectBox, checkBox, isInt } from "./dom.js";
import { STAGE_TYPES, TEMPLATES, defaultStage, describePlan, koRoundList } from "./formats.js";
import { TIEBREAKERS, DEFAULT_RULES } from "./table.js";
import { createTournament } from "./tournament.js";
import { parseGroups, problems } from "./customgroups.js";
import { state, uid, save } from "./storage.js";
import { byRating } from "./fixtures.js";

const clone = o => JSON.parse(JSON.stringify(o));
export const freshRules = () => ({ pts: { ...DEFAULT_RULES.pts }, tiebreak: DEFAULT_RULES.tiebreak.filter(x => x !== "random") });

/** Points for a win, draw and loss, and the order of tie-breaks. Edits `rules` in place and calls onChange(). */
export function rulesEditor(rules, onChange) {
  if (!rules.tiebreak || !rules.tiebreak.length) rules.tiebreak = freshRules().tiebreak;
  rules.tiebreak = rules.tiebreak.filter(x => x !== "random");
  if (rules.tiebreak[0] !== "pts") rules.tiebreak.unshift("pts");
  const box = h("div", { class: "rules" });
  const paint = () => {
    box.replaceChildren();
    const set = k => v => { rules.pts[k] = v; onChange(); };
    box.append(h("div", { class: "row top-align" }, field("Points for a win", numBox(rules.pts.w, -5, 10, set("w"))), field("for a draw", numBox(rules.pts.d, -5, 10, set("d"))), field("for a loss", numBox(rules.pts.l, -5, 10, set("l")))));
    box.append(h("p", { class: "hint" }, "Teams level on points are split by these, top to bottom. If everything is level, a fixed coin flip decides."));
    const list = h("ol", { class: "tbl" });
    const rest = rules.tiebreak.slice(1);
    rest.forEach((c, i) => {
      const move = d => { const a = rules.tiebreak; const j = i + 1 + d; if (j < 1 || j >= a.length) return; [a[i + 1], a[j]] = [a[j], a[i + 1]]; paint(); onChange(); };
      list.append(h("li", null, h("span", null, TIEBREAKERS[c]),
        h("button", { type: "button", class: "mini", "aria-label": "Move up", onclick: () => move(-1) }, "↑"),
        h("button", { type: "button", class: "mini", "aria-label": "Move down", onclick: () => move(1) }, "↓"),
        h("button", { type: "button", class: "mini", "aria-label": "Remove", onclick: () => { rules.tiebreak.splice(i + 1, 1); paint(); onChange(); } }, "✕")));
    });
    box.append(h("p", { class: "hint" }, "Points first, then:"), list);
    const unused = Object.keys(TIEBREAKERS).filter(k => k !== "pts" && k !== "random" && !rules.tiebreak.includes(k));
    const add = h("select", { "aria-label": "Add a tie-break", onchange: e => { if (e.target.value) { rules.tiebreak.push(e.target.value); paint(); onChange(); } } },
      h("option", { value: "" }, "Add a tie-break…"), unused.map(k => h("option", { value: k }, TIEBREAKERS[k])));
    box.append(h("div", { class: "row" }, unused.length ? add : null, h("button", { type: "button", onclick: () => { const f = freshRules(); rules.pts = f.pts; rules.tiebreak = f.tiebreak; paint(); onChange(); } }, "Reset to 3-1-0")));
  };
  paint();
  return box;
}

const MEET = [[1, "Once"], [2, "Home and away"], [3, "3 times"], [4, "4 times"]];
const LEGS = [["", "As set above"], [1, "One match"], [2, "Two legs"]];
const VENUE = [["", "As set above"], ["neutral", "Neutral ground"], ["home", "Home and away"]];

function koSettings(c, i, d, N, refresh) {
  const box = h("div", { class: "stack-s" });
  const sel = (label, key, opts) => field(label, selectBox(opts, d[key] ?? opts[0][0], v => { d[key] = isNaN(+v) || v === "" ? v : +v; refresh(); }));
  box.append(field("How the bracket starts", selectBox([["seeded", "Seeded bracket (best v worst)"], ["ucl", "Champions League style: top places go straight in, next teams play off"]], d.entry || "seeded", v => { d.entry = v; refresh(true); })));
  if (d.entry === "ucl") {
    box.append(h("div", { class: "row top-align" },
      field("Places straight into the next round", selectBox([2, 4, 8, 16].map(v => [v, v]), d.direct, v => { d.direct = +v; refresh(true); })),
      field("Play-off legs", selectBox([[1, "One match"], [2, "Two legs"]], d.playoffLegs || 2, v => { d.playoffLegs = +v; refresh(); }))),
    checkBox("Play-off round for the next " + 2 * (d.direct || 8) + " teams", d.playoff !== false, v => { d.playoff = v; refresh(true); }));
  } else {
    box.append(sel("First-round pairings", "bracket", [["standard", "Seeded: 1 v last, 2 v second last…"], ["cross", "Group winners v runners-up of the paired group (needs top 2 of an even number of groups)"], ["random", "Random draw"]]));
    box.append(checkBox("Keep teams from the same group apart in the first round", d.avoidSameGroup !== false, v => { d.avoidSameGroup = v; refresh(); }));
  }
  box.append(sel("Later rounds", "koDraw", [["bracket", "Fixed bracket: winners of neighbouring ties meet"], ["reseed", "Re-seed every round: best v worst"], ["random", "Fresh random draw every round"]]));
  box.append(h("div", { class: "row top-align" },
    field("Rounds", selectBox([[1, "One match"], [2, "Two legs"]], d.koLegs || 1, v => { d.koLegs = +v; refresh(true); })),
    field("Final", selectBox([[1, "One match"], [2, "Two legs"]], d.finalLegs || 1, v => { d.finalLegs = +v; refresh(true); })),
    field("Neutral venue", selectBox([["none", "No"], ["final", "Final only"], ["all", "Every round"]], d.neutralKO || "none", v => { d.neutralKO = v; refresh(true); }))));
  box.append(checkBox("Third-place playoff (decides 3rd and 4th)", !!d.thirdPlace, v => { d.thirdPlace = v; refresh(); }));
  const tr = d.tieRules || (d.tieRules = { away: false, et: true, pens: true, fallback: "seed" });
  box.append(h("p", { class: "hint" }, "When a tie is level:"),
    checkBox("Away goals count first (two-legged ties)", tr.away, v => { tr.away = v; refresh(); }),
    checkBox("Extra time", tr.et, v => { tr.et = v; refresh(); }),
    checkBox("Penalty shoot-out", tr.pens, v => { tr.pens = v; refresh(true); }));
  if (!tr.pens) box.append(field("If still level", selectBox([["seed", "Higher seed goes through"], ["coin", "Coin toss"]], tr.fallback || "seed", v => { tr.fallback = v; refresh(); })));
  const rounds = koRoundList(c.plan, i, N, c.cfg);
  if (rounds.length) {
    const det = h("details", { class: "sub" }, h("summary", null, "Settings for single rounds"));
    det.append(h("p", { class: "hint" }, "Override the legs or the venue of one round. Leave it on “As set above” to use the settings above."));
    d.roundOpts = d.roundOpts || {};
    for (const r of rounds) {
      const o = d.roundOpts[r.key] || (d.roundOpts[r.key] = {});
      det.append(h("div", { class: "row top-align" }, h("strong", { class: "rn" }, r.name),
        selectBox(LEGS, o.legs ?? "", v => { if (v === "") delete o.legs; else o.legs = +v; refresh(true); }, r.name + " legs"),
        selectBox(VENUE, o.neutral == null ? "" : o.neutral ? "neutral" : "home", v => { if (v === "") delete o.neutral; else o.neutral = v === "neutral"; refresh(true); }, r.name + " venue")));
    }
    box.append(det);
  }
  return box;
}

function stageEditor(c, i, N, refresh, repaint) {
  const d = c.plan[i];
  const card = h("div", { class: "stagecard" });
  const head = h("div", { class: "row between" },
    h("strong", null, "Stage " + (i + 1)),
    h("span", { class: "row", style: "margin:0" },
      h("button", { type: "button", class: "mini", disabled: i === 0, "aria-label": "Move stage up", onclick: () => { [c.plan[i - 1], c.plan[i]] = [c.plan[i], c.plan[i - 1]]; repaint(); } }, "↑"),
      h("button", { type: "button", class: "mini", disabled: i === c.plan.length - 1, "aria-label": "Move stage down", onclick: () => { [c.plan[i + 1], c.plan[i]] = [c.plan[i], c.plan[i + 1]]; repaint(); } }, "↓"),
      h("button", { type: "button", class: "mini", disabled: c.plan.length < 2, "aria-label": "Remove stage", onclick: () => { c.plan.splice(i, 1); repaint(); } }, "Remove")));
  card.append(head, h("div", { class: "row top-align" },
    field("Name", h("input", { type: "text", value: d.name || "", onchange: e => { d.name = e.target.value.trim() || STAGE_TYPES[d.type].split(" (")[0]; refresh(); } })),
    field("Type", selectBox(Object.entries(STAGE_TYPES), d.type, v => { c.plan[i] = { ...defaultStage(v), name: d.name && d.name !== STAGE_TYPES[d.type] ? d.name : defaultStage(v).name }; repaint(); }))));
  const body = h("div", { class: "stack-s" });
  if (d.type === "groups") {
    body.append(h("div", { class: "row top-align" },
      field("Groups", numBox(d.groups, 1, 32, v => { d.groups = v; refresh(); })),
      field("Meetings", selectBox(MEET, d.meetings || 1, v => { d.meetings = +v; refresh(); })),
      field("Top teams of each group that go through", numBox(d.advance, 0, 16, v => { d.advance = v; refresh(); }))),
      field("How groups are drawn", selectBox([["pots", "Pots: one team per pot in each group"], ["snake", "Snake by rating: evenly balanced"], ["random", "Fully random"]], d.drawMode || "pots", v => { d.drawMode = v; refresh(); })));
    d.extras = d.extras || [];
    d.extras.forEach((e, k) => body.append(h("div", { class: "row" }, "Also the best", numBox(e.count, 1, 32, v => { e.count = v; refresh(); }), "teams finishing", numBox(e.pos, 2, 16, v => { e.pos = v; refresh(); }), "in their group",
      h("button", { type: "button", class: "mini", onclick: () => { d.extras.splice(k, 1); repaint(); } }, "✕"))));
    body.append(h("div", { class: "row" }, h("button", { type: "button", class: "mini", onclick: () => { d.extras.push({ pos: (d.advance || 2) + 1, count: 2 }); repaint(); } }, "Add best-placed extra teams (like the best third places)")));
  } else if (d.type === "league") {
    body.append(h("div", { class: "row top-align" }, field("Meetings", selectBox(MEET, d.meetings || 2, v => { d.meetings = +v; refresh(); })),
      field("Top teams that go through (0 = everyone)", numBox(d.take || 0, 0, 128, v => { d.take = v; refresh(); }))));
  } else if (d.type === "swiss") {
    body.append(h("div", { class: "row top-align" }, field("Pots", numBox(d.pots, 2, 8, v => { d.pots = v; refresh(); })),
      field("Top teams that go through (0 = by the knockout)", numBox(d.take || 0, 0, 128, v => { d.take = v; refresh(); }))),
      h("p", { class: "hint" }, "Every team plays 2 opponents from each pot, one at home and one away."));
  } else body.append(koSettings(c, i, d, N, refresh));
  card.append(body);
  return card;
}

/** Everything about the tournament as a whole: points, venue, hosts, draws and realism. */
function globalSettings(c, N, refresh) {
  const root = h("div", { class: "stack-s" });
  const cfg = c.cfg;
  cfg.rules = cfg.rules || freshRules();
  const det = (title, ...kids) => h("details", { class: "sub" }, h("summary", null, title), ...kids);
  root.append(det("Table rules: points and tie-breaks", rulesEditor(cfg.rules, refresh)));
  const hostBox = h("div");
  const paintHosts = () => {
    hostBox.replaceChildren();
    const sel = [...c.selected].filter(id => state.teams.some(t => t.id === id));
    cfg.hosts = (cfg.hosts || []).filter(id => sel.includes(id));
    const name = id => { const t = state.teams.find(x => x.id === id); return (t.flag ? t.flag + " " : "") + t.name; };
    hostBox.append(h("div", { class: "chips" }, cfg.hosts.map(id => h("span", { class: "chip ok" }, name(id), " ", h("button", { type: "button", class: "x", "aria-label": "Remove host", onclick: () => { cfg.hosts = cfg.hosts.filter(x => x !== id); paintHosts(); refresh(); } }, "✕")))));
    const add = h("select", { "aria-label": "Add a host", onchange: e => { if (e.target.value) { cfg.hosts.push(e.target.value); paintHosts(); refresh(); } } },
      h("option", { value: "" }, "Add a host nation…"), byRating(sel.filter(id => !cfg.hosts.includes(id)), Object.fromEntries(state.teams.map(t => [t.id, t]))).map(id => h("option", { value: id }, name(id))));
    hostBox.append(add);
  };
  paintHosts();
  root.append(det("Venues and hosts",
    field("Where matches are played", selectBox([["home", "Home and away (home advantage applies)"], ["neutral", "Neutral ground (a tournament in one country)"]], cfg.venue || "home", v => { cfg.venue = v; refresh(); })),
    h("p", { class: "hint" }, "Hosts keep their home advantage in every match, even on neutral ground, and are put in different groups first in the draw."), hostBox));
  const caps = checkBox("Allow up to 2 teams from Europe (UEFA) in one group", !!(cfg.sepCaps && cfg.sepCaps.UEFA >= 2), v => { cfg.sepCaps = v ? { UEFA: 2 } : null; refresh(); });
  root.append(det("Draws: keeping teams apart",
    field("Keep these apart in group and league draws", selectBox([["country", "Teams from the same country"], ["confed", "Teams from the same confederation (national teams)"], ["none", "Nothing, draw freely"]], cfg.avoidCountry === false ? "none" : cfg.sepKey || "country", v => {
      if (v === "none") cfg.avoidCountry = false; else { cfg.avoidCountry = true; cfg.sepKey = v; }
      refresh(true);
    })), caps));
  const o = c.opts;
  const og = (key, label, min, max) => field(label, h("input", { type: "text", inputmode: "decimal", class: "mid", placeholder: "app setting", value: o[key] ?? "", onchange: e => {
    const v = e.target.value.trim();
    if (!v) delete o[key]; else if (!isNaN(+v) && +v >= min && +v <= max) o[key] = +v; else e.target.value = o[key] ?? "";
  } }));
  root.append(det("Match realism for this tournament only", h("p", { class: "hint" }, "Leave a box empty to use the numbers from the Settings tab."), h("div", { class: "row top-align" }, og("baseGoals", "Goals per team", 0.3, 4), og("homeAdv", "Home advantage", 0, 1), og("sensitivity", "Rating strength", 0, 0.1))));
  return root;
}

/** Draws the whole "New tournament" screen. api: { teamPicker, pasteBox, rerender, created(t), cancel() }. */
export function builderView(c, api) {
  const root = h("div", { class: "stack" });
  c.plan = c.plan || [defaultStage("groups"), defaultStage("ko")];
  c.cfg = c.cfg || {};
  c.opts = c.opts || {};
  const sec = h("section", null, h("h2", null, "New tournament"));
  sec.append(h("label", { for: "tname" }, "Name"), h("input", { id: "tname", type: "text", placeholder: "e.g. World Cup 2026", value: c.name, onchange: e => (c.name = e.target.value) }));

  // format picker
  const pick = h("select", { id: "tpl", onchange: e => applyTemplate(e.target.value) },
    h("option", { value: "" }, "Choose a ready-made format…"),
    ["National teams", "Clubs", "Start from scratch"].map(g => h("optgroup", { label: g }, TEMPLATES.filter(t => t.group === g).map(t => h("option", { value: "t:" + t.id, selected: c.tpl === "t:" + t.id }, t.label)))),
    state.formats.length ? h("optgroup", { label: "My formats" }, state.formats.map(f => h("option", { value: "f:" + f.id, selected: c.tpl === "f:" + f.id }, f.name))) : null);
  const blurb = h("p", { class: "hint" });
  const applyTemplate = key => {
    if (!key) return;
    c.tpl = key;
    let tpl, n = 0;
    if (key.startsWith("t:")) tpl = TEMPLATES.find(t => "t:" + t.id === key);
    else tpl = state.formats.find(f => "f:" + f.id === key);
    if (!tpl) return;
    c.plan = clone(tpl.plan);
    c.cfg = clone(tpl.cfg || {});
    c.error = ""; c.pasted = null;
    n = tpl.n || 0;
    if (!c.name) c.name = tpl.label || tpl.name || "";
    if (n && c.selected.size !== n) {
      const all = state.teams;
      const nat = all.filter(t => t.national);
      const pool = (tpl.cfg && tpl.cfg.sepKey === "confed" && nat.length >= n) ? nat : all;
      if (pool.length >= n) { c.selected = new Set(byRating(pool.map(t => t.id), Object.fromEntries(pool.map(t => [t.id, t]))).slice(0, n)); c.autoPicked = n; }
      else c.autoPicked = 0;
    }
    c.blurb = tpl.blurb || "";
    api.rerender();
  };
  sec.append(h("label", { for: "tpl", class: "mt" }, "Format"), pick, blurb);
  blurb.textContent = (c.blurb || "") + (c.autoPicked ? ` The ${c.autoPicked} strongest teams were selected for you. Change them below.` : "");

  // teams
  const summary = h("div", { class: "plansum" });
  const refresh = full => { paintSummary(); if (full) api.rerender(); };
  const first = c.plan[0];
  const canPaste = first && (first.type === "groups" || first.type === "swiss");
  if (!canPaste) c.mode = "auto";
  const teamsBox = h("div");
  if (canPaste) teamsBox.append(h("label", { for: "tmode", class: "mt" }, "How do you want to set the teams?"),
    h("select", { id: "tmode", onchange: e => { c.mode = e.target.value; api.rerender(); } },
      [["auto", first.type === "swiss" ? "Pick teams (pots made from ratings)" : "Pick teams (the app draws the groups)"], ["paste", first.type === "swiss" ? "Paste my own pots" : "Paste my own groups"]].map(([v, l]) => h("option", { value: v, selected: (c.mode || "auto") === v }, l))));
  const pasting = c.mode === "paste" && canPaste;
  const teamCount = () => {
    if (pasting) { const r = c.pasted; return r ? r.groups.reduce((s, g) => s + g.ids.length, 0) : 0; }
    return c.selected.size;
  };
  const N = () => teamCount();
  if (pasting) {
    teamsBox.append(h("p", { class: "hint" }, first.type === "swiss"
      ? "Paste each pot, separated by a blank line (for example 4 pots of 9). Teams are matched by name to your saved teams. A single list is cut into equal pots."
      : "Paste each group, separated by a blank line. You can start a group with a title line such as Group A."));
    teamsBox.append(api.pasteBox(c, "paste", () => (first.type === "swiss" ? first.pots : 0), r => { c.pasted = r; paintSummary(); }).node);
  } else teamsBox.append(h("h3", null, "Teams"), api.teamPicker(c.selected, () => paintSummary()));

  // stages
  const stages = h("div", { class: "stages" });
  const repaint = () => api.rerender();
  c.plan.forEach((d, i) => stages.append(stageEditor(c, i, N(), refresh, repaint)));
  const addType = h("select", { id: "addstage", "aria-label": "Stage type to add" }, Object.entries(STAGE_TYPES).map(([k, l]) => h("option", { value: k }, l)));
  stages.append(h("div", { class: "row" }, addType, h("button", { type: "button", onclick: () => {
    const type = document.getElementById("addstage").value;
    const last = c.plan[c.plan.length - 1];
    const at = last && last.type === "ko" ? c.plan.length - 1 : c.plan.length; // a knockout stays last
    c.plan.splice(at, 0, defaultStage(type));
    api.rerender();
  } }, "Add a stage")));

  function paintSummary() {
    summary.replaceChildren();
    const n = teamCount();
    const cfg = { ...c.cfg };
    const d = describePlan(c.plan, n, cfg);
    summary.append(h("h3", null, "What this format does with " + n + " teams"));
    const ol = h("ol", { class: "flow" });
    d.steps.forEach(s => ol.append(h("li", null, h("strong", null, s.name), h("span", { class: "chip" }, s.type === "ko" ? s.teamsIn + " teams → champion" : s.teamsIn + " → " + s.teamsOut), s.lines.map(l => h("p", { class: "hint" }, l)))));
    summary.append(ol);
    d.errors.forEach(e => summary.append(h("p", { class: "err" }, e)));
  }
  sec.append(teamsBox, h("h3", null, "Stages"), h("p", { class: "hint" }, "A tournament is a list of stages. Each stage sends its best teams to the next one. Change anything: groups, how many go through, the knockout bracket and how every tie is decided."), stages);
  sec.append(h("h3", null, "Tournament settings"), globalSettings(c, N(), refresh));
  paintSummary();
  sec.append(summary);

  // actions
  const err = h("p", { class: "err" }, c.error || "");
  const create = () => {
    try {
      let teamIds = [...c.selected];
      const plan = clone(c.plan);
      const cfg = { ...clone(c.cfg), plan };
      if (pasting) {
        if (!(c.paste || "").trim()) throw new Error("Paste your " + (plan[0].type === "swiss" ? "pots" : "groups") + " first.");
        const r = parseGroups(c.paste, state.teams, { splitInto: plan[0].type === "swiss" ? plan[0].pots : 0 });
        if (problems(r)) throw new Error("Fix the highlighted names first (missing, unclear or listed twice).");
        const gs = r.groups.filter(g => g.ids.length);
        if (!gs.length) throw new Error("No teams found in what you pasted.");
        teamIds = gs.flatMap(g => g.ids);
        const names = gs.map((g, i) => g.name || (plan[0].type === "swiss" ? "Pot " + (i + 1) : "Group " + String.fromCharCode(65 + i)));
        if (plan[0].type === "swiss") { cfg.customPots = gs.map(g => g.ids); cfg.potNames = names; plan[0].pots = gs.length; }
        else { cfg.drawnGroups = gs.map(g => g.ids); cfg.groupNames = names; plan[0].groups = gs.length; plan[0].advance = Math.min(plan[0].advance, ...gs.map(g => g.ids.length)); }
      }
      const d = describePlan(plan, teamIds.length, cfg);
      if (d.errors.length) throw new Error(d.errors[0]);
      const opts = Object.keys(c.opts).length ? { ...c.opts } : undefined;
      const t = createTournament({ id: uid(), name: (c.name || "").trim() || (c.blurb ? "Tournament" : "My tournament"), preset: "custom", teamIds, cfg, roster: Object.fromEntries(state.teams.map(x => [x.id, x])), opts });
      api.created(t);
    } catch (e) { c.error = e.message; err.textContent = e.message; }
  };
  const share = h("textarea", { rows: 4, placeholder: "Format text appears here. Paste a format you saved or got from a friend, then press Load.", spellcheck: "false", value: c.shareText || "" });
  share.addEventListener("input", () => (c.shareText = share.value));
  sec.append(err, h("div", { class: "row" },
    h("button", { type: "button", class: "primary", onclick: create }, "Create tournament"),
    h("button", { type: "button", onclick: () => {
      const name = window.prompt("Name for this format", c.name || "My format");
      if (!name) return;
      state.formats.push({ id: uid(), name: name.trim(), plan: clone(c.plan), cfg: clone(c.cfg), n: teamCount(), blurb: "" });
      save(); c.tpl = "f:" + state.formats[state.formats.length - 1].id; api.rerender();
    } }, "Save this format"),
    h("button", { type: "button", onclick: api.cancel }, "Cancel")));
  const share2 = h("details", { class: "sub" }, h("summary", null, "Share or load a format as text"), share,
    h("div", { class: "row" },
      h("button", { type: "button", onclick: () => { c.shareText = JSON.stringify({ name: c.name, plan: c.plan, cfg: c.cfg }, null, 1); share.value = c.shareText; } }, "Write this format as text"),
      h("button", { type: "button", onclick: () => {
        try {
          const o = JSON.parse(share.value);
          if (!o || !Array.isArray(o.plan) || !o.plan.length || o.plan.some(s => !STAGE_TYPES[s.type])) throw new Error("This text is not a format.");
          c.plan = o.plan; c.cfg = o.cfg || {}; c.error = ""; if (o.name && !c.name) c.name = o.name;
          api.rerender();
        } catch (e) { c.error = e.message.startsWith("This") ? e.message : "This text is not a format."; err.textContent = c.error; }
      } }, "Load it")));
  sec.append(share2);
  if (state.formats.length) {
    sec.append(h("details", { class: "sub" }, h("summary", null, "My saved formats (" + state.formats.length + ")"),
      state.formats.map(f => h("div", { class: "row between" }, h("span", null, f.name), h("button", { type: "button", class: "mini", onclick: () => { state.formats = state.formats.filter(x => x !== f); if (c.tpl === "f:" + f.id) c.tpl = null; save(); api.rerender(); } }, "Delete")))));
  }
  root.append(sec);
  return root;
}
