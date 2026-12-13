import { state, save, load, adopt, uid, sampleTeams } from "./storage.js";
import { DEFAULT_OPTS, oddsFor } from "./sim.js";
import { mulberry32 } from "./rng.js";
import { drawGroups, byRating } from "./fixtures.js";
import { legPlayed, roundDone } from "./bracket.js";
import { finalRankings } from "./rankings.js";
import { parseGroups, problems } from "./customgroups.js";
import { tableMatrix, toCSV, toTSV, toXlsx } from "./export.js";
import {
  PRESETS, DEFAULT_CFG, createTournament, currentStage, stageComplete, stageTables, champion, runSim, advance, undoAdvance,
  simulateFixture, simulateTie, refreshTie, statusText, anyPlayed, involves, nextRng,
  canEditMyFixtures, myOpponents, setMyOpponents, settleChampion,
} from "./tournament.js";

/* ---------- small helpers ---------- */
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v === false || v == null) continue;
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "value") e.value = v;
    else if (k === "checked") e.checked = !!v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const app = document.getElementById("app");
const ui = { tab: "teams", tid: null, creating: null, stageIdx: null, sub: "table", filter: "mine", showOnly: "all", msg: "", includeMine: false, draw: null, fx: null, fxOpen: false };

function commit() {
  save();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}
const isInt = s => /^\d+$/.test(String(s).trim());
const teamName = (t, id) => (t.roster[id] ? t.roster[id].name : "?");
const isMine = id => id != null && id === state.myTeamId;
const getT = () => state.tournaments.find(x => x.id === ui.tid);
const fmt = n => (Math.round(n * 100) / 100).toString();

/** Two number boxes. onSet(a, b) runs when both are filled, onClear() when both are emptied. */
function scoreBoxes(a, b, { onSet, onClear, disabled }) {
  const ia = h("input", { type: "text", inputmode: "numeric", class: "sc", "aria-label": "Home goals", value: a === null || a === undefined ? "" : a, disabled });
  const ib = h("input", { type: "text", inputmode: "numeric", class: "sc", "aria-label": "Away goals", value: b === null || b === undefined ? "" : b, disabled });
  const read = () => {
    const x = ia.value.trim(), y = ib.value.trim();
    if (isInt(x) && isInt(y)) onSet(+x, +y);
    else if (!x && !y) onClear();
    else if (a !== null && a !== undefined) onClear();
  };
  ia.addEventListener("change", read);
  ib.addEventListener("change", read);
  return h("span", { class: "score" }, ia, h("span", null, "–"), ib);
}

/* ---------- shell ---------- */
function render() {
  app.replaceChildren();
  const tabs = [["teams", "Teams"], ["tournaments", "Tournaments"], ["draw", "Draw tool"], ["settings", "Settings"]];
  app.append(
    h("header", { class: "top" },
      h("h1", null, "Fixture simulator"),
      h("nav", { class: "tabs", "aria-label": "Sections" }, tabs.map(([k, label]) =>
        h("button", { type: "button", class: "tab" + (ui.tab === k ? " on" : ""), onclick: () => { ui.tab = k; if (k !== "tournaments") ui.creating = null; render(); window.scrollTo(0, 0); } }, label)))
    )
  );
  const view = { teams: teamsView, tournaments: tournamentsView, draw: drawView, settings: settingsView }[ui.tab]();
  app.append(view);
}

/* ---------- teams ---------- */
function teamsView() {
  const root = h("div", { class: "stack" });
  const sec = h("section", null, h("h2", null, "Teams ", h("span", { class: "chip" }, state.teams.length)));
  sec.append(h("p", { class: "hint" }, "Rating is the team's strength from 1 to 100. A higher rating wins more often and scores more. Country and Pot are optional. Country keeps teams from the same country apart in draws. Pot (1, 2, 3...) sets the draw pots yourself. Leave Pot empty to let ratings decide."));
  const bar = h("div", { class: "row" },
    h("button", { type: "button", class: "primary", onclick: () => { state.teams.push({ id: uid(), name: "New team", rating: 60, country: "", pot: null }); commit(); } }, "Add team"),
    h("button", { type: "button", onclick: () => { if (state.teams.length && !confirm2("Replace your current teams with 36 sample teams?")) return; state.teams = sampleTeams(); state.myTeamId = null; commit(); } }, "Load 36 sample teams"),
    h("button", { type: "button", onclick: () => { state.teams.forEach(t => (t.rating = Math.max(30, Math.min(95, Math.round(60 + (Math.random() + Math.random() + Math.random() - 1.5) * 28))))); commit(); } }, "Random ratings"),
    h("button", { type: "button", onclick: () => { if (!confirm2("Remove all teams?")) return; state.teams = []; state.myTeamId = null; commit(); } }, "Clear")
  );
  sec.append(bar);
  const bulk = h("textarea", { id: "bulk", rows: 4, placeholder: "One team per line: Name, rating, country, pot\nReal Example, 88, ESP, 1\nSecond Example, 74" });
  sec.append(h("label", { for: "bulk", class: "mt" }, "Paste a list of teams"), bulk,
    h("div", { class: "row" }, h("button", { type: "button", onclick: () => {
      let added = 0;
      for (const line of bulk.value.split(/\r?\n/)) {
        const p = line.split(/[,\t;]/).map(s => s.trim());
        if (!p[0]) continue;
        const rating = isInt(p[1] || "") ? Math.min(100, Math.max(1, +p[1])) : 60;
        state.teams.push({ id: uid(), name: p[0], rating, country: p[2] || "", pot: isInt(p[3] || "") ? +p[3] : null });
        added++;
      }
      if (added) commit();
    } }, "Add pasted teams")));
  root.append(sec);

  if (state.teams.length) {
    const rows = state.teams.map(t => {
      const inp = (key, type, w) => h("input", { type: "text", class: w, value: t[key] == null ? "" : t[key], inputmode: type === "n" ? "numeric" : null, "aria-label": key + " of " + t.name,
        onchange: e => {
          const v = e.target.value.trim();
          if (key === "rating") t.rating = isInt(v) ? Math.min(100, Math.max(1, +v)) : t.rating;
          else if (key === "pot") t.pot = isInt(v) && +v >= 1 ? +v : null;
          else t[key] = v;
          if (key === "rating") e.target.value = t.rating;
          if (key === "name" && !v) { t.name = "Unnamed"; e.target.value = t.name; }
          save();
        } });
      return h("tr", { class: isMine(t.id) ? "mine" : null },
        h("td", null, h("input", { type: "radio", name: "mine", checked: isMine(t.id), "aria-label": "My team: " + t.name, onchange: () => { state.myTeamId = t.id; commit(); } })),
        h("td", null, inp("name", "t", "wide")), h("td", null, inp("rating", "n", "sc")), h("td", null, inp("country", "t", "mid")), h("td", null, inp("pot", "n", "sc")),
        h("td", null, h("button", { type: "button", class: "x", "aria-label": "Remove " + t.name, onclick: () => { state.teams = state.teams.filter(x => x !== t); if (state.myTeamId === t.id) state.myTeamId = null; commit(); } }, "✕")));
    });
    const tsec = h("section", null,
      h("h2", null, "Your team"),
      h("p", { class: "hint" }, state.myTeamId ? "Your team is marked. Automatic simulation skips its matches so you can enter those results yourself." : "Pick the circle next to your own team. Automatic simulation will skip its matches."),
      h("div", { class: "scroll" }, h("table", { class: "edit" },
        h("thead", null, h("tr", null, ["Mine", "Team", "Rating", "Country", "Pot", ""].map(x => h("th", null, x)))), h("tbody", null, rows))));
    root.append(tsec);
  }
  return root;
}
const confirm2 = msg => window.confirm(msg) !== false;

/* ---------- download / copy helpers ---------- */
const fileSlug = s => String(s || "table").normalize("NFKD").replace(/[^\w\s.-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "table";
function downloadBlob(blob, filename) {
  if (window.AndroidSave) { // running inside the Android app: save to the Downloads folder
    const fr = new FileReader();
    fr.onload = () => window.AndroidSave.save(filename, blob.type || "application/octet-stream", String(fr.result).split(",")[1] || "");
    fr.readAsDataURL(blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0;top:0;left:0" });
    ta.value = text;
    document.body.append(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* ignore */ }
    ta.remove();
    return ok;
  }
}

/** Paste box for custom groups or pots. Returns { node, parse() }. parse() gives the parsed result for the current text. */
function pasteBox(holder, key, splitInto, onChange) {
  const status = h("div", { class: "pastestatus" });
  const ta = h("textarea", { rows: 10, placeholder: "One team per line. Leave a blank line between groups.\n\nFenerbahçe\nReal Madrid\nMan City\n...\n\nGroup B\nTeam one\nTeam two", value: holder[key] || "", spellcheck: "false" });
  const parse = () => parseGroups(ta.value, state.teams, { splitInto: splitInto() });
  const paint = () => {
    holder[key] = ta.value;
    status.replaceChildren();
    if (!ta.value.trim()) { onChange && onChange(null); return; }
    const r = parse();
    status.append(h("p", { class: "hint" }, r.groups.length + " group" + (r.groups.length === 1 ? "" : "s") + ": " + r.groups.map(g => (g.name ? g.name + " " : "") + g.ids.length).join(" · ") + " teams"));
    const bad = (label, arr) => arr.length && status.append(h("p", { class: "err" }, label + ": " + arr.join(", ")));
    bad("Not in your saved teams", r.missing);
    bad("Matches more than one team (type more of the name)", r.ambiguous.map(a => a.name + " (" + a.options.join(" / ") + ")"));
    bad("Listed twice", r.duplicates);
    if (r.missing.length) {
      status.append(h("div", { class: "row" }, h("button", { type: "button", onclick: () => {
        r.missing.forEach(n => state.teams.push({ id: uid(), name: n, rating: 60, country: "", pot: null }));
        save();
        paint();
      } }, "Add the " + r.missing.length + " missing as new teams (rating 60)")));
    }
    onChange && onChange(r);
  };
  ta.addEventListener("input", paint);
  const node = h("div", null, ta, status);
  paint();
  return { node, parse, paint };
}

/* ---------- team picker (used by the maker and the draw tool) ---------- */
function teamPicker(selected, onChange) {
  const box = h("div", { class: "picker" });
  const count = h("p", { class: "hint" });
  const list = h("ul", { class: "checks" });
  const paint = () => {
    count.textContent = selected.size + " of " + state.teams.length + " teams selected";
    onChange && onChange();
  };
  state.teams.forEach(t => {
    const cb = h("input", { type: "checkbox", id: "pk-" + t.id, checked: selected.has(t.id), onchange: e => { e.target.checked ? selected.add(t.id) : selected.delete(t.id); paint(); } });
    list.append(h("li", null, cb, h("label", { for: "pk-" + t.id }, h("span", null, t.name), h("span", { class: "sub" }, t.rating + (t.country ? " · " + t.country : "")))));
  });
  const setAll = ids => { selected.clear(); ids.forEach(i => selected.add(i)); list.querySelectorAll("input").forEach(cb => (cb.checked = selected.has(cb.id.slice(3)))); paint(); };
  const top = h("input", { type: "text", class: "sc", inputmode: "numeric", placeholder: "N", "aria-label": "Number of strongest teams" });
  box.append(
    h("div", { class: "row" },
      h("button", { type: "button", onclick: () => setAll(state.teams.map(t => t.id)) }, "All"),
      h("button", { type: "button", onclick: () => setAll([]) }, "None"),
      h("span", { class: "inline" }, "Strongest ", top, h("button", { type: "button", onclick: () => { if (isInt(top.value)) setAll(byRating(state.teams.map(t => t.id), Object.fromEntries(state.teams.map(t => [t.id, t]))).slice(0, +top.value)); } }, "Select"))),
    count, list);
  paint();
  return box;
}

/* ---------- tournaments list and maker ---------- */
function tournamentsView() {
  if (ui.tid && getT()) return tournamentView(getT());
  if (ui.creating) return makerView();
  const root = h("div", { class: "stack" });
  const sec = h("section", null, h("h2", null, "Tournaments"));
  sec.append(h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
    if (state.teams.length < 2) { ui.msg = "Add at least 2 teams first."; ui.tab = "teams"; render(); return; }
    ui.creating = { name: "", preset: "swiss", selected: new Set(state.teams.map(t => t.id)), cfg: { ...DEFAULT_CFG.swiss }, error: "" };
    render();
  } }, "New tournament")));
  if (!state.tournaments.length) sec.append(h("p", { class: "empty" }, "No tournaments yet. Add your teams, then press New tournament."));
  [...state.tournaments].reverse().forEach(t => {
    const ch = champion(t);
    sec.append(h("div", { class: "card" },
      h("div", { class: "cardhead" }, h("strong", null, t.name), h("span", { class: "chip" + (ch ? " ok" : "") }, ch ? "Finished" : "In progress")),
      h("p", { class: "hint" }, PRESETS[t.preset].label + " · " + t.teamIds.length + " teams"),
      h("p", null, statusText(t)),
      h("div", { class: "row" },
        h("button", { type: "button", class: "primary", onclick: () => { ui.tid = t.id; ui.stageIdx = null; ui.sub = "table"; ui.msg = ""; ui.filter = state.myTeamId && t.roster[state.myTeamId] ? "mine" : "all"; render(); window.scrollTo(0, 0); } }, "Open"),
        h("button", { type: "button", onclick: () => { if (!confirm2("Delete “" + t.name + "”?")) return; state.tournaments = state.tournaments.filter(x => x !== t); commit(); } }, "Delete"))));
  });
  root.append(sec);
  if (ui.msg) { sec.prepend(h("p", { class: "note" }, ui.msg)); ui.msg = ""; }
  return root;
}

function makerView() {
  const c = ui.creating;
  const root = h("div", { class: "stack" });
  const sec = h("section", null, h("h2", null, "New tournament"));
  const info = h("p", { class: "hint info" });
  const optsBox = h("div");
  const sel = c.selected;
  const pasteMode = () => c.mode === "paste" && (c.preset === "swiss" || c.preset === "groups");
  const updateInfo = () => {
    if (pasteMode()) { info.textContent = c.preset === "swiss" ? "Each pasted group acts as a pot. Every team plays 2 opponents from each pot (including its own), so " + (2 * (c.pasted ? c.pasted.groups.length : c.cfg.pots)) + " games." : "Each pasted group becomes a group in the tournament."; return; }
    const n = sel.size, g = c.cfg;
    let s = n + " teams. ";
    if (c.preset === "swiss") {
      const pots = g.pots;
      s += n % pots || !n ? `${n} doesn't split evenly into ${pots} pots.` : `${pots} pots of ${n / pots}, ${2 * pots} games each, ${(n * 2 * pots) / 2} matches in the league phase.`;
    } else if (c.preset === "groups") {
      const size = Math.ceil(n / g.groups);
      s += `${g.groups} groups of about ${size}. ${g.groups * g.advance + g.extra} teams reach the knockouts.`;
    } else if (c.preset === "league") s += `${(n * (n - 1)) / (g.double ? 1 : 2)} matches.`;
    else s += "Top seeds get byes if the number is not a power of 2.";
    info.textContent = s;
  };
  const field = (label, control) => h("div", { class: "field" }, h("label", null, label), control);
  const numIn = (key, min, max) => h("input", { type: "text", class: "sc", inputmode: "numeric", value: c.cfg[key], onchange: e => { const v = e.target.value.trim(); c.cfg[key] = isInt(v) ? Math.min(max, Math.max(min, +v)) : c.cfg[key]; e.target.value = c.cfg[key]; updateInfo(); } });
  const chk = (key, label) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: c.cfg[key], onchange: e => { c.cfg[key] = e.target.checked; updateInfo(); } }), label);
  const sameCountry = label => h("label", { class: "check" }, h("input", { type: "checkbox", checked: !c.cfg.avoidCountry, onchange: e => { c.cfg.avoidCountry = !e.target.checked; } }), label);
  const legsSel = (key, label) => field(label, h("select", { onchange: e => (c.cfg[key] = +e.target.value) }, [1, 2].map(v => h("option", { value: v, selected: c.cfg[key] === v }, v === 1 ? "Single match" : "Two legs"))));
  const paintOpts = () => {
    optsBox.replaceChildren();
    const g = c.cfg;
    if (c.preset === "swiss") {
      optsBox.append(h("div", { class: "row top-align" }, field("Pots", numIn("pots", 2, 8)), field("Direct to round of 16", h("select", { onchange: e => { g.direct = +e.target.value; updateInfo(); } }, [2, 4, 8, 16].map(v => h("option", { value: v, selected: g.direct === v }, v)))),),
        chk("playoff", "Knockout play-off round (next " + "2 × direct places)"), sameCountry("Allow teams from the same country to meet"), chk("thirdPlace", "Third-place playoff (decides 3rd and 4th in the final rankings)"),
        h("div", { class: "row top-align" }, legsSel("playoffLegs", "Play-off"), legsSel("koLegs", "Round of 16 to semi-finals"), legsSel("finalLegs", "Final")));
    } else if (c.preset === "groups") {
      optsBox.append(h("div", { class: "row top-align" }, field("Groups", numIn("groups", 1, 16)), field("Advance per group", numIn("advance", 1, 8)), field("Best extra teams", numIn("extra", 0, 16))),
        chk("double", "Home and away in groups"), sameCountry("Allow teams from the same country in the same group"), chk("thirdPlace", "Third-place playoff"),
        h("div", { class: "row top-align" }, legsSel("koLegs", "Knockout rounds"), legsSel("finalLegs", "Final")));
    } else if (c.preset === "league") optsBox.append(chk("double", "Home and away (double round robin)"));
    else optsBox.append(chk("thirdPlace", "Third-place playoff"), h("div", { class: "row top-align" }, field("Seeding", h("select", { onchange: e => (g.seeding = e.target.value) }, [["rating", "By rating"], ["random", "Random draw"]].map(([v, l]) => h("option", { value: v, selected: g.seeding === v }, l)))), legsSel("koLegs", "Rounds"), legsSel("finalLegs", "Final")));
    updateInfo();
  };
  sec.append(
    h("label", { for: "tname" }, "Name"), h("input", { id: "tname", type: "text", placeholder: "e.g. UCL 2026/27", value: c.name, onchange: e => (c.name = e.target.value) }),
    h("label", { for: "tpreset", class: "mt" }, "Type"),
    h("select", { id: "tpreset", onchange: e => { c.preset = e.target.value; c.cfg = { ...DEFAULT_CFG[c.preset] }; c.error = ""; c.pasted = null; paintOpts(); paintTeams(); } }, Object.entries(PRESETS).map(([k, v]) => h("option", { value: k, selected: c.preset === k }, v.label))),
    optsBox, info);
  const teamsBox = h("div");
  const paintTeams = () => {
    teamsBox.replaceChildren();
    const canPaste = c.preset === "swiss" || c.preset === "groups";
    if (!canPaste) c.mode = "auto";
    if (canPaste) {
      teamsBox.append(h("label", { for: "tmode", class: "mt" }, "How do you want to set the teams?"),
        h("select", { id: "tmode", onchange: e => { c.mode = e.target.value; paintTeams(); updateInfo(); } },
          [["auto", c.preset === "swiss" ? "Pick teams (pots made from ratings)" : "Pick teams (random draw)"], ["paste", c.preset === "swiss" ? "Paste my own pots / groups" : "Paste my own groups"]].map(([v, l]) => h("option", { value: v, selected: (c.mode || "auto") === v }, l))));
    }
    if (pasteMode()) {
      teamsBox.append(h("p", { class: "hint" }, c.preset === "swiss"
        ? "Paste each group of teams, separated by a blank line (for example 4 groups of 9). Teams are matched by name to your saved teams and keep their ratings and countries. A single list is cut into equal pots."
        : "Paste each group, separated by a blank line. You can start a group with a title line such as Group A."));
      const pb = pasteBox(c, "paste", () => (c.preset === "swiss" ? c.cfg.pots : c.cfg.groups), r => { c.pasted = r; updateInfo(); });
      teamsBox.append(pb.node);
    } else teamsBox.append(h("h3", null, "Teams"), teamPicker(sel, updateInfo));
  };
  sec.append(teamsBox);
  const err = h("p", { class: "err" }, c.error);
  sec.append(err, h("div", { class: "row" },
    h("button", { type: "button", class: "primary", onclick: () => {
      try {
        let teamIds = [...sel], cfg = { ...c.cfg };
        if (pasteMode()) {
          if (!(c.paste || "").trim()) throw new Error("Paste your groups first.");
          const r = parseGroups(c.paste, state.teams, { splitInto: c.preset === "swiss" ? c.cfg.pots : 0 });
          if (problems(r)) throw new Error("Fix the highlighted names first (missing, unclear or listed twice).");
          const gs = r.groups.filter(g => g.ids.length);
          if (!gs.length) throw new Error("No teams found in what you pasted.");
          teamIds = gs.flatMap(g => g.ids);
          const names = gs.map((g, i) => g.name || (c.preset === "swiss" ? "Pot " + (i + 1) : "Group " + String.fromCharCode(65 + i)));
          if (c.preset === "swiss") { cfg.customPots = gs.map(g => g.ids); cfg.potNames = names; }
          else {
            cfg.drawnGroups = gs.map(g => g.ids); cfg.groupNames = names; cfg.groups = gs.length;
            cfg.advance = Math.min(cfg.advance, Math.min(...gs.map(g => g.ids.length)));
          }
        }
        const t = createTournament({ id: uid(), name: (c.name || "").trim() || PRESETS[c.preset].label.split(" (")[0], preset: c.preset, teamIds, cfg, roster: Object.fromEntries(state.teams.map(x => [x.id, x])) });
        state.tournaments.push(t);
        ui.creating = null; ui.tid = t.id; ui.stageIdx = null; ui.sub = "table"; ui.filter = state.myTeamId && t.roster[state.myTeamId] ? "mine" : "all"; ui.msg = "";
        commit(); window.scrollTo(0, 0);
      } catch (e) { c.error = e.message; err.textContent = e.message; }
    } }, "Create tournament"),
    h("button", { type: "button", onclick: () => { ui.creating = null; render(); } }, "Cancel")));
  paintOpts();
  paintTeams();
  root.append(sec);
  return root;
}

/* ---------- edit my own league-phase fixtures ---------- */
function rerender() { const y = window.scrollY; render(); window.scrollTo(0, y); }

/**
 * Lets you choose your own team's opponents in a Champions League style league phase.
 * Per pot you choose who you host and who you visit. Everything else is adjusted automatically.
 * onApplied() runs after the change (save and redraw the screen).
 */
function fixtureEditor(t, onApplied) {
  const me = state.myTeamId && t.roster[state.myTeamId] ? state.myTeamId : null;
  const st = t.stages[0];
  const sec = h("details", { class: "fxedit" }, h("summary", null, "Edit my fixtures"));
  sec.open = ui.fxOpen;
  sec.addEventListener("toggle", () => { ui.fxOpen = sec.open; });
  if (!me) { sec.append(h("p", { class: "hint" }, "Mark your team with the circle on the Teams tab, then you can choose its opponents here.")); return sec; }
  if (!canEditMyFixtures(t, me)) { sec.append(h("p", { class: "hint" }, "Fixtures can only be edited before any match is played. Clear the results first if you want to change them.")); return sec; }
  if (!ui.fx || ui.fx.tid !== t.id || ui.fx.seed !== t.seed) ui.fx = { tid: t.id, seed: t.seed, picks: myOpponents(t, me).map(k => ({ ...k })) };
  const picks = ui.fx.picks;
  const R = t.roster;
  const err = h("p", { class: "err" });
  sec.append(h("p", { class: "hint" }, `Pick who ${R[me].name} hosts and who it visits in each pot. Choosing a team you already have in the other slot swaps the two. The other teams' fixtures are adjusted automatically so everyone still plays 2 teams from every pot.`));
  st.pots.forEach((pot, i) => {
    const options = byRating(pot.filter(x => x !== me), R);
    const mk = (slot, label) => h("div", { class: "field" }, h("label", null, label),
      h("select", { "aria-label": label + " in " + ((st.potNames && st.potNames[i]) || "Pot " + (i + 1)), onchange: e => {
        const v = e.target.value, other = slot === "home" ? "away" : "home";
        if (picks[i][other] === v) picks[i][other] = picks[i][slot];
        picks[i][slot] = v;
        rerender();
      } }, options.map(id => h("option", { value: id, selected: picks[i][slot] === id }, R[id].name + (R[id].country && R[id].country === R[me].country ? " (same country)" : "")))));
    sec.append(h("h3", null, (st.potNames && st.potNames[i]) || "Pot " + (i + 1), pot.includes(me) ? h("small", null, " · your pot") : null),
      h("div", { class: "row top-align" }, mk("home", "Home vs"), mk("away", "Away at")));
  });
  sec.append(err, h("div", { class: "row" },
    h("button", { type: "button", class: "primary", onclick: () => {
      try {
        setMyOpponents(t, me, picks);
        ui.fx = null;
        ui.msg = "Your fixtures are updated. The rest of the draw was adjusted automatically.";
        onApplied();
      } catch (e) { err.textContent = e.message; }
    } }, "Apply my fixtures"),
    h("button", { type: "button", onclick: () => { ui.fx = null; rerender(); } }, "Reset")));
  return sec;
}

/* ---------- a tournament ---------- */
function tournamentView(t) {
  const root = h("div", { class: "stack" });
  const ch = champion(t);
  const head = h("section", null,
    h("div", { class: "row between" }, h("button", { type: "button", onclick: () => { ui.tid = null; render(); } }, "← All tournaments"), h("span", { class: "chip" }, PRESETS[t.preset].label.split(" (")[0])),
    h("h2", { class: "big" }, t.name));
  if (ch) head.append(h("div", { class: "champ" }, "🏆 Champion: ", h("strong", null, teamName(t, ch))));
  if (!ch) head.append(h("p", { class: "hint" }, statusText(t)));
  if (ui.msg) head.append(h("p", { class: "note" }, ui.msg));

  const mine = state.myTeamId && t.roster[state.myTeamId] ? state.myTeamId : null;
  const doSim = untilEnd => {
    const res = runSim(t, { opt: state.opts, myId: mine, includeMine: ui.includeMine, untilEnd });
    const parts = [`Simulated ${res.simulated} match${res.simulated === 1 ? "" : "es"}.`];
    if (champion(t)) parts.push("The tournament is finished.");
    else if (res.blocked && mine) parts.push(`Waiting for results involving ${teamName(t, mine)}. Enter them below or press Sim on each one, then simulate again.`);
    ui.msg = parts.join(" ");
    ui.stageIdx = null;
    commit();
  };
  const controls = h("div", { class: "row" },
    h("button", { type: "button", class: "primary", onclick: () => doSim(true) }, "Simulate to the end"),
    h("button", { type: "button", onclick: () => doSim(false) }, "Simulate this round"),
    h("button", { type: "button", onclick: () => { if (undoAdvance(t)) { ui.msg = "Stepped back."; ui.stageIdx = null; commit(); } else { ui.msg = "Nothing to step back."; render(); } } }, "Step back"));
  head.append(controls);
  head.append(h("label", { class: "check" }, h("input", { type: "checkbox", checked: ui.includeMine, onchange: e => (ui.includeMine = e.target.checked) }),
    mine ? "Also simulate " + teamName(t, mine) + "'s matches" : "Also simulate my team's matches"));
  if (!mine) head.append(h("p", { class: "hint" }, "No team of yours is in this tournament, so every match is simulated."));
  const tools = h("div", { class: "row" });
  if (!anyPlayed(t) && !t.cfg.drawnGroups) tools.append(h("button", { type: "button", onclick: () => {
    const n = createTournament({ id: t.id, name: t.name, preset: t.preset, teamIds: t.teamIds, cfg: t.cfg, roster: t.roster, seed: Math.floor(Math.random() * 1e9) });
    state.tournaments[state.tournaments.indexOf(t)] = n; ui.fx = null; ui.msg = "Drawn again."; commit();
  } }, "Redraw fixtures"));
  tools.append(h("button", { type: "button", onclick: () => { ui.msg = ""; render(); } }, "Refresh"));
  head.append(tools);
  root.append(head);
  { const fin = finalRankingsView(t); if (fin) root.append(fin); }
  if (t.preset === "swiss" && t.stages.length === 1) root.append(h("section", null, fixtureEditor(t, commit)));

  const last = t.stages.length - 1;
  const idx = ui.stageIdx == null || ui.stageIdx > last ? last : ui.stageIdx;
  if (t.stages.length > 1) root.append(h("div", { class: "row tabs2" }, t.stages.map((s, i) => h("button", { type: "button", class: "tab" + (i === idx ? " on" : ""), onclick: () => { ui.stageIdx = i; render(); } }, s.name))));
  const st = t.stages[idx];
  const editable = idx === last;
  // Any result can be changed. If later rounds or stages exist they are removed (after asking) and drawn again.
  const guardFor = ri => () => {
    const laterStage = idx < last;
    const laterRound = st.type === "ko" && ri != null && ri < st.rounds.length - 1;
    if (laterStage || laterRound) {
      if (!confirm2("Changing this result removes the later rounds, which will be drawn again from the new result. Continue?")) return false;
      if (st.type === "ko") st.rounds.length = ri + 1;
      t.stages.length = idx + 1;
      ui.stageIdx = null;
    }
    if (st.type === "ko") st.champion = null;
    return true;
  };
  root.append(st.type === "league" ? leagueStage(t, st, guardFor(null)) : koStage(t, st, guardFor));

  if (editable && st.type === "league" && stageComplete(st) && t.preset !== "league") {
    root.append(h("section", null, h("p", null, "All matches are done. Create the knockout stage from the final table."),
      h("button", { type: "button", class: "primary", onclick: () => { advance(t); ui.stageIdx = null; ui.msg = "Knockout stage created."; commit(); window.scrollTo(0, 0); } }, "Create knockout stage")));
  }
  if (editable && st.type === "ko" && !st.champion) {
    const round = st.rounds[st.rounds.length - 1];
    if (roundDone(round)) root.append(h("section", null, h("p", null, round.name + " is finished."),
      h("button", { type: "button", class: "primary", onclick: () => { advance(t); ui.msg = ""; commit(); } }, "Create next round")));
  }
  return root;
}

function nameCell(t, id, extra) {
  return h("span", { class: isMine(id) ? "tn mine" : "tn" }, teamName(t, id), extra);
}

/** "Export points table": Copy for Sheets, CSV and Excel. Used by the league tables and the final rankings. */
function exportBar({ sections, sheets, base }) {
  const say = h("span", { class: "hint" });
  return h("div", null, h("h3", null, "Export points table"),
    h("div", { class: "row" },
      h("button", { type: "button", onclick: async () => { say.textContent = (await copyText(toTSV(sections()))) ? "Copied. Paste into Google Sheets or Excel." : "Copy was blocked. Use a download instead."; } }, "Copy for Sheets"),
      h("button", { type: "button", onclick: () => downloadBlob(new Blob([toCSV(sections())], { type: "text/csv;charset=utf-8" }), base + ".csv") }, "CSV"),
      h("button", { type: "button", onclick: () => downloadBlob(new Blob([toXlsx(sheets())], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), base + ".xlsx") }, "Excel (.xlsx)")),
    say);
}

/** FINAL TOURNAMENT RANKINGS: appears when the tournament has ended. Null while it is still going. */
function finalRankingsView(t) {
  const rows = finalRankings(t);
  if (!rows) return null;
  const sec = h("section", { class: "final" }, h("h2", null, "FINAL TOURNAMENT RANKINGS"));
  const cols = ["#", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"];
  const someOut = rows.some(r => r.ko) && rows.some(r => !r.ko);
  const body = rows.map(r => h("tr", { class: (someOut && r.ko ? "z1" : "") + (isMine(r.id) ? " mine" : "") },
    h("td", null, r.pos),
    h("td", { class: "tl" }, teamName(t, r.id), r.finish ? h("small", { class: "fin" }, " · " + r.finish) : null),
    h("td", null, r.p), h("td", null, r.w), h("td", null, r.d), h("td", null, r.l), h("td", { class: "opt" }, r.gf), h("td", { class: "opt" }, r.ga),
    h("td", null, (r.gd > 0 ? "+" : "") + r.gd), h("td", { class: "pts" }, r.pts)));
  sec.append(h("div", { class: "scroll" }, h("table", { class: "league" }, h("thead", null, h("tr", null, cols.map((c, i) => h("th", { class: (i === 1 ? "tl " : "") + (c === "GF" || c === "GA" ? "opt" : "") }, c)))), h("tbody", null, body))));
  if (someOut) sec.append(h("div", { class: "legend" }, h("span", { class: "lg z1" }, "Reached the knockout rounds")));
  const nameOf = id => teamName(t, id);
  // Same matrix, same copy code and same columns as the league table.
  sec.append(exportBar({
    sections: () => [{ title: null, matrix: tableMatrix(finalRankings(t) || [], nameOf) }],
    sheets: () => [{ name: "Final rankings", matrix: tableMatrix(finalRankings(t) || [], nameOf) }],
    base: fileSlug(t.name + " final rankings"),
  }));
  sec.append(h("p", { class: "hint" }, "Top of the table: champion, runner-up, third-place playoff winner and loser. Then the other knockout teams by how late they went out and how narrow the defeat was (league-phase position breaks ties). All other teams keep their league-phase order. P W D L GF GA GD Pts are league-phase records."));
  return sec;
}

function leagueStage(t, st, guard) {
  const root = h("div", { class: "stack" });
  const subs = [["table", st.kind === "groups" ? "Tables" : "Table"], ["fixtures", "Fixtures"]];
  root.append(h("div", { class: "row tabs2" }, subs.map(([k, l]) => h("button", { type: "button", class: "tab" + (ui.sub === k ? " on" : ""), onclick: () => { ui.sub = k; render(); } }, l))));
  if (ui.sub === "table") {
    const sec = h("section", null);
    stageTables(st).forEach(tb => {
      if (tb.name) sec.append(h("h3", null, tb.name));
      const cols = ["#", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"];
      const body = tb.rows.map(r => {
        let z = "";
        if (st.kind === "swiss") z = r.pos <= st.zones.direct ? "z1" : r.pos <= st.zones.playoffEnd ? "z2" : "z3";
        else if (st.kind === "groups") z = r.pos <= st.zones.advance ? "z1" : st.zones.extra && r.pos === st.zones.advance + 1 ? "z2" : "";
        return h("tr", { class: z + (isMine(r.id) ? " mine" : "") },
          h("td", null, r.pos), h("td", { class: "tl" }, teamName(t, r.id)), h("td", null, r.p), h("td", null, r.w), h("td", null, r.d), h("td", null, r.l), h("td", { class: "opt" }, r.gf), h("td", { class: "opt" }, r.ga), h("td", null, (r.gd > 0 ? "+" : "") + r.gd), h("td", { class: "pts" }, r.pts));
      });
      sec.append(h("div", { class: "scroll" }, h("table", { class: "league" }, h("thead", null, h("tr", null, cols.map((c, i) => h("th", { class: (i === 1 ? "tl " : "") + (c === "GF" || c === "GA" ? "opt" : "") }, c)))), h("tbody", null, body))));
    });
    const legend = st.kind === "swiss"
      ? [["z1", `1–${st.zones.direct}: straight to the round of 16`], st.zones.playoffEnd > st.zones.direct ? ["z2", `${st.zones.direct + 1}–${st.zones.playoffEnd}: knockout play-offs`] : null, ["z3", "Eliminated"]]
      : st.kind === "groups" ? [["z1", `Top ${st.zones.advance} advance`], st.zones.extra ? ["z2", `Best ${st.zones.extra} of the next place also advance`] : null] : [];
    sec.append(h("div", { class: "legend" }, legend.filter(Boolean).map(([z, l]) => h("span", { class: "lg " + z }, l))));
    {
      const tables = stageTables(st);
      const nameOf = id => teamName(t, id);
      sec.append(exportBar({
        sections: () => tables.map(tb => ({ title: tables.length > 1 ? tb.name : null, matrix: tableMatrix(tb.rows, nameOf) })),
        sheets: () => tables.map((tb, i) => ({ name: tb.name || st.name || "Table " + (i + 1), matrix: tableMatrix(tb.rows, nameOf) })),
        base: fileSlug(t.name + " " + st.name),
      }));
    }
    if (st.conflicts) sec.append(h("p", { class: "hint" }, `${st.conflicts} match${st.conflicts === 1 ? "" : "es"} between teams of the same country could not be avoided.`));
    if (st.kind === "swiss") sec.append(h("p", { class: "hint" }, "Ties on points are split by goal difference, goals scored, wins, then a fixed coin flip."));
    root.append(sec);
    return root;
  }
  // fixtures
  const sec = h("section", null);
  const teamIds = st.kind === "groups" ? st.groups.flatMap(g => g.teams) : st.teams;
  const mine = state.myTeamId && t.roster[state.myTeamId] ? state.myTeamId : null;
  const opts = [["all", "All matches"], ...(mine ? [["mine", "My team"]] : []), ...teamIds.slice().sort((a, b) => teamName(t, a).localeCompare(teamName(t, b))).map(id => ["t:" + id, teamName(t, id)])];
  if (ui.filter !== "all" && !opts.some(o => o[0] === ui.filter || (ui.filter === "mine" && mine))) ui.filter = "all";
  sec.append(h("div", { class: "row top-align" },
    h("div", { class: "field" }, h("label", { for: "ff" }, "Show"), h("select", { id: "ff", onchange: e => { ui.filter = e.target.value; render(); } }, opts.map(([v, l]) => h("option", { value: v, selected: ui.filter === v }, l)))),
    h("div", { class: "field" }, h("label", { for: "fo" }, "Status"), h("select", { id: "fo", onchange: e => { ui.showOnly = e.target.value; render(); } }, [["all", "All"], ["todo", "Not played"], ["done", "Played"]].map(([v, l]) => h("option", { value: v, selected: ui.showOnly === v }, l))))));
  const who = ui.filter === "mine" ? mine : ui.filter.startsWith("t:") ? ui.filter.slice(2) : null;
  let list = st.fixtures.filter(f => (who ? involves(f, who) : true) && (ui.showOnly === "all" || (ui.showOnly === "todo" ? !f.played : f.played)));
  sec.append(h("p", { class: "hint" }, list.length + " matches shown"));
  let lastKey = null;
  const rows = h("div", { class: "fx" });
  list.forEach(f => {
    const key = st.kind === "groups" ? "g" + f.group + (f.round ? "r" + f.round : "") : f.round ? "r" + f.round : "";
    if (key !== lastKey) {
      lastKey = key;
      const label = (st.kind === "groups" ? st.groups[f.group].name : "") + (f.round ? (st.kind === "groups" ? " · " : "") + "Matchday " + f.round : "");
      if (label) rows.append(h("div", { class: "fxh" }, label));
    }
    rows.append(h("div", { class: "fxr" + (f.played ? " done" : "") },
      h("span", { class: "fh" }, nameCell(t, f.home)),
      scoreBoxes(f.hg, f.ag, {
        onSet: (a, b) => { if (!guard()) return render(); f.hg = a; f.ag = b; f.played = true; commit(); },
        onClear: () => { if (!guard()) return render(); f.hg = null; f.ag = null; f.played = false; commit(); } }),
      h("span", { class: "fa" }, nameCell(t, f.away)),
      h("button", { type: "button", class: "mini", "aria-label": f.played ? "Clear result" : "Simulate this match", onclick: () => {
        if (!guard()) return;
        if (f.played) { f.hg = null; f.ag = null; f.played = false; } else simulateFixture(t, f, state.opts, nextRng(t));
        commit();
      } }, f.played ? "Clear" : "Sim")));
  });
  sec.append(rows);
  root.append(sec);
  return root;
}

function tieCard(t, tie, guard, rank) {
  // After any edit, name the champion again if the final (and third-place playoff) are finished, so the final rankings follow edits.
  const commitTie = () => { settleChampion(t); commit(); };
  const card = h("div", { class: "tie" + (tie.winner ? " done" : "") });
  const seed = id => (rank[id] ? " (#" + rank[id] + ")" : "");
  card.append(h("div", { class: "tiehead" }, nameCell(t, tie.a, h("small", null, seed(tie.a))), h("span", { class: "vs" }, "vs"), nameCell(t, tie.b, h("small", null, seed(tie.b)))));
  tie.legs.forEach((l, i) => {
    card.append(h("div", { class: "leg" },
      h("span", { class: "lbl" }, tie.legs.length === 2 ? "Leg " + (i + 1) : tie.neutral ? "Neutral venue" : "Match"),
      h("span", { class: "fh" }, nameCell(t, l.home)),
      scoreBoxes(l.hg, l.ag, {
        onSet: (a, b) => { if (!guard()) return render(); l.hg = a; l.ag = b; refreshTie(tie); commitTie(); },
        onClear: () => { if (!guard()) return render(); l.hg = null; l.ag = null; refreshTie(tie); commitTie(); } }),
      h("span", { class: "fa" }, nameCell(t, l.away))));
  });
  const agg = tie.legs.every(legPlayed) ? (() => { let a = 0, b = 0; for (const l of tie.legs) { if (l.home === tie.a) { a += l.hg; b += l.ag; } else { a += l.ag; b += l.hg; } } return [a, b]; })() : null;
  if (agg && tie.legs.length === 2) card.append(h("div", { class: "aggline" }, "Aggregate " + agg[0] + "–" + agg[1]));
  const levelNow = agg && (agg[0] + (tie.et ? tie.et.a : 0) === agg[1] + (tie.et ? tie.et.b : 0));
  if (agg && (agg[0] === agg[1] || tie.et)) {
    card.append(h("div", { class: "leg" }, h("span", { class: "lbl" }, "Extra time"), h("span", { class: "fh" }, nameCell(t, tie.a)),
      scoreBoxes(tie.et ? tie.et.a : null, tie.et ? tie.et.b : null, {
        onSet: (a, b) => { if (!guard()) return render(); tie.et = { a, b }; refreshTie(tie); commitTie(); }, onClear: () => { if (!guard()) return render(); tie.et = null; refreshTie(tie); commitTie(); } }), h("span", { class: "fa" }, nameCell(t, tie.b))));
  }
  if (levelNow) {
    card.append(h("div", { class: "leg" }, h("span", { class: "lbl" }, "Penalties"), h("span", { class: "fh" }, nameCell(t, tie.a)),
      scoreBoxes(tie.pens ? tie.pens.a : null, tie.pens ? tie.pens.b : null, {
        onSet: (a, b) => { if (a === b) return; if (!guard()) return render(); tie.pens = { a, b }; refreshTie(tie); commitTie(); }, onClear: () => { if (!guard()) return render(); tie.pens = null; refreshTie(tie); commitTie(); } }), h("span", { class: "fa" }, nameCell(t, tie.b))));
  }
  if (tie.winner) card.append(h("div", { class: "adv" }, "→ ", teamName(t, tie.winner), " advance" + (tie.winner === tie.a || tie.winner === tie.b ? "s" : ""), tie.pens ? ` on penalties (${tie.pens.a}–${tie.pens.b})` : tie.et ? " after extra time" : ""));
  else if (agg && levelNow) card.append(h("div", { class: "hint" }, "Level. Add extra time (optional) and penalties."));
  card.append(h("div", { class: "row" },
    h("button", { type: "button", class: "mini", onclick: () => { if (!guard()) return; simulateTie(t, tie, state.opts, nextRng(t)); commitTie(); } }, tie.legs.some(legPlayed) && !tie.winner ? "Sim the rest" : "Sim"),
    tie.legs.some(legPlayed) ? h("button", { type: "button", class: "mini", onclick: () => { if (!guard()) return; tie.legs.forEach(l => { l.hg = null; l.ag = null; }); tie.et = null; tie.pens = null; tie.winner = null; commitTie(); } }, "Clear") : null));
  return card;
}

function koStage(t, st, guardFor) {
  const root = h("div", { class: "stack" });
  st.rounds.forEach((round, ri) => {
    const sec = h("section", null, h("h2", null, round.name, h("span", { class: "chip" }, round.legs === 2 ? "two legs" : "single match")));
    if (round.playoff) sec.append(h("p", { class: "hint" }, "Teams with a bye go straight to the round of 16 and wait for the winner shown next to them."));
    round.entries.forEach(e => {
      if (e.kind === "bye") sec.append(h("div", { class: "bye" }, nameCell(t, e.team, h("small", null, st.rank[e.team] ? " (#" + st.rank[e.team] + ")" : "")), h("span", { class: "chip" }, "bye")));
      else sec.append(tieCard(t, e, guardFor(ri), st.rank));
    });
    if (round.third) sec.append(h("h3", null, "Third-place playoff"), tieCard(t, round.third, guardFor(ri), st.rank));
    root.append(sec);
  });
  if (st.champion) root.append(h("section", null, h("div", { class: "champ" }, "🏆 Champion: ", h("strong", null, teamName(t, st.champion)))));
  return root;
}

/* ---------- group draw tool ---------- */
const letter = i => "Group " + String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
function drawView() {
  const root = h("div", { class: "stack" });
  const d = ui.draw || (ui.draw = { selected: new Set(state.teams.map(t => t.id)), groups: 8, allowSame: false, method: "random", paste: "", result: null, board: null, shown: 0, name: "", pots: 4, ucl: null });
  const roster = () => Object.fromEntries(state.teams.map(t => [t.id, t]));
  const sec = h("section", null, h("h2", null, "Group draw"));
  const err = h("p", { class: "err" });
  const methods = [["random", "Random draw"], ["paste", "Paste my own groups"], ["hand", "Place teams by hand"], ["ucl", "League phase (Champions League style)"]];
  sec.append(h("label", { for: "dm" }, "Method"), h("select", { id: "dm", onchange: e => { d.method = e.target.value; d.result = null; d.board = null; d.ucl = null; ui.fx = null; render(); } }, methods.map(([v, l]) => h("option", { value: v, selected: d.method === v }, l))));
  const numRow = () => h("div", { class: "field" }, h("label", { for: "dg" }, "Groups"), h("input", { id: "dg", type: "text", class: "sc", inputmode: "numeric", value: d.groups, onchange: e => { if (isInt(e.target.value)) d.groups = Math.min(32, Math.max(1, +e.target.value)); e.target.value = d.groups; } }));
  const sameBox = h("label", { class: "check" }, h("input", { type: "checkbox", checked: d.allowSame, onchange: e => (d.allowSame = e.target.checked) }), "Allow teams from the same country in the same group");

  if (d.method === "random") {
    sec.append(h("p", { class: "hint" }, "Pots are filled from the strongest teams down (or from the Pot column on the Teams tab). One team from each pot goes into every group, drawn at random. You can move teams between groups afterwards."));
    sec.append(h("div", { class: "row top-align" }, numRow(), sameBox), teamPicker(d.selected));
    sec.append(err, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
      try {
        const ids = [...d.selected];
        if (ids.length < d.groups * 2) throw new Error("Each group needs at least 2 teams. Select more teams or use fewer groups.");
        d.result = drawGroups(ids, roster(), d.groups, mulberry32(Math.floor(Math.random() * 1e9)), { avoidCountry: !d.allowSame });
        d.board = { names: d.result.groups.map((_, i) => letter(i)), lists: d.result.groups.map(g => [...g]), pool: [] };
        d.shown = 0;
        render();
      } catch (e) { err.textContent = e.message; }
    } }, d.result ? "Redraw" : "Draw groups")));
  } else if (d.method === "paste") {
    sec.append(h("p", { class: "hint" }, "Paste your groups, with a blank line between them (for example 4 groups of 9). Teams are matched by name to your saved teams and keep their ratings."));
    const pb = pasteBox(d, "paste", () => 0, null);
    sec.append(pb.node, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
      const r = pb.parse();
      if (!(d.paste || "").trim()) { err.textContent = "Paste your groups first."; return; }
      if (problems(r)) { err.textContent = "Fix the highlighted names first."; return; }
      const gs = r.groups.filter(g => g.ids.length);
      if (!gs.length) { err.textContent = "No teams found in what you pasted."; return; }
      d.result = null;
      d.board = { names: gs.map((g, i) => g.name || letter(i)), lists: gs.map(g => [...g.ids]), pool: [] };
      d.shown = -1;
      render();
    } }, "Use these groups")), err);
  } else if (d.method === "ucl") {
    sec.append(h("p", { class: "hint" }, "Pots come from the Pot column on the Teams tab, or from ratings if it is empty. Every team plays 2 opponents from each pot, one at home and one away. Draw it, then choose your own team's opponents below. The rest adjusts itself."));
    sec.append(h("div", { class: "row top-align" },
      h("div", { class: "field" }, h("label", { for: "dp" }, "Pots"), h("input", { id: "dp", type: "text", class: "sc", inputmode: "numeric", value: d.pots, onchange: e => { if (isInt(e.target.value)) d.pots = Math.min(8, Math.max(2, +e.target.value)); e.target.value = d.pots; } })), sameBox), teamPicker(d.selected));
    sec.append(err, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
      try {
        const ids = [...d.selected];
        d.ucl = createTournament({ id: "draft", name: d.name.trim() || "Champions League", preset: "swiss", teamIds: ids, roster: roster(), cfg: { pots: d.pots, avoidCountry: !d.allowSame } });
        ui.fx = null; ui.fxOpen = true;
        render();
      } catch (e) { d.ucl = null; err.textContent = e.message; }
    } }, d.ucl ? "Redraw league phase" : "Draw league phase")));
  } else {
    sec.append(h("p", { class: "hint" }, "Start with empty groups and put each team where you want it."));
    sec.append(h("div", { class: "row top-align" }, numRow()), teamPicker(d.selected));
    sec.append(err, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
      if (d.selected.size < 2) { err.textContent = "Select some teams first."; return; }
      d.result = null;
      d.board = { names: Array.from({ length: d.groups }, (_, i) => letter(i)), lists: Array.from({ length: d.groups }, () => []), pool: [...d.selected] };
      d.shown = -1;
      render();
    } }, d.board ? "Start over" : "Set up groups")));
  }
  root.append(sec);

  if (d.method === "ucl" && d.ucl) {
    const u = d.ucl, st = u.stages[0], R = u.roster, nm = id => (R[id] ? R[id].name : "?");
    const ps = h("section", null, h("h2", null, "Pots"));
    st.pots.forEach((p, i) => ps.append(h("p", { class: "pot" }, h("strong", null, ((st.potNames && st.potNames[i]) || "Pot " + (i + 1)) + ": "), p.map(nm).join(", "))));
    if (st.conflicts) ps.append(h("p", { class: "hint" }, st.conflicts + " match(es) between teams of the same country could not be avoided."));
    root.append(ps);
    const fe = fixtureEditor(u, () => render());
    fe.open = true;
    root.append(h("section", null, fe));
    if (ui.msg) { root.append(h("p", { class: "note" }, ui.msg)); ui.msg = ""; }
    const err3 = h("p", { class: "err" });
    root.append(h("section", null, h("label", { for: "un" }, "Tournament name"), h("input", { id: "un", type: "text", value: d.name, placeholder: "e.g. UCL 2026/27", onchange: e => (d.name = e.target.value) }), err3,
      h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
        u.id = uid(); u.name = d.name.trim() || "Champions League";
        state.tournaments.push(u);
        d.ucl = null; ui.fx = null; ui.fxOpen = false;
        ui.tab = "tournaments"; ui.tid = u.id; ui.stageIdx = null; ui.sub = "fixtures"; ui.filter = state.myTeamId && u.roster[state.myTeamId] ? "mine" : "all"; ui.msg = "Tournament created from your draw.";
        commit(); window.scrollTo(0, 0);
      } }, "Create tournament from this draw"))));
  }

  if (d.board) {
    const R = roster(), b = d.board, nm = id => (R[id] ? R[id].name : "?");
    const revealing = d.method === "random" && d.result && d.shown >= 0 && d.shown < d.result.steps.length;
    if (d.method === "random" && d.result) {
      const r = d.result;
      if (r.note) root.append(h("p", { class: "note" }, r.note));
      const rs = h("section", null, h("h2", null, "Pots"));
      r.pots.forEach((p, i) => rs.append(h("p", { class: "pot" }, h("strong", null, "Pot " + (i + 1) + ": "), p.map(nm).join(", "))));
      root.append(rs);
    }
    const gs = h("section", null, h("h2", null, "Groups ", revealing || (d.method === "random" && d.result && d.shown >= 0 && d.shown <= d.result.steps.length && d.shown < d.result.steps.length) ? h("span", { class: "chip" }, d.shown + " of " + d.result.steps.length + " drawn") : null));
    if (d.method === "random" && d.result) {
      gs.append(h("div", { class: "row" },
        h("button", { type: "button", onclick: () => { d.shown = Math.min(d.result.steps.length, d.shown + 1); render(); } }, "Draw next team"),
        h("button", { type: "button", onclick: () => { d.shown = d.result.steps.length; render(); } }, "Reveal all"),
        h("button", { type: "button", onclick: () => { d.shown = 0; render(); } }, "Hide")));
    }
    if (revealing || (d.method === "random" && d.result && d.shown < d.result.steps.length)) {
      const r = d.result;
      if (d.shown > 0) {
        const last = r.steps[d.shown - 1];
        gs.append(h("p", { class: "note" }, "Pot " + last.pot + ": ", h("strong", null, nm(last.team)), " goes to ", h("strong", null, b.names[last.group])));
      }
      const grid = h("div", { class: "groups" });
      const shownIn = Array.from({ length: r.groups.length }, () => []);
      r.steps.slice(0, Math.max(0, d.shown)).forEach(s => shownIn[s.group].push(s.team));
      shownIn.forEach((g, i) => grid.append(h("div", { class: "gcard" }, h("strong", null, b.names[i]), h("ul", null, g.map(id => h("li", null, nm(id), h("small", null, " " + R[id].rating)))))));
      gs.append(grid);
    } else {
      gs.append(h("p", { class: "hint" }, "Use “Move to” to change any team's group. Teams from the same country in one group are marked."));
      const move = (id, to) => {
        b.lists.forEach(l => { const i = l.indexOf(id); if (i >= 0) l.splice(i, 1); });
        const pi = b.pool.indexOf(id); if (pi >= 0) b.pool.splice(pi, 1);
        if (to === "pool") b.pool.push(id); else b.lists[+to].push(id);
        render();
      };
      const opts = id => [h("option", { value: "", selected: true }, "Move to…"), ...b.names.map((n, i) => h("option", { value: i }, n)), h("option", { value: "pool" }, "Unassigned")];
      const li = (id, list) => {
        const clash = list !== b.pool && R[id] && R[id].country && list.some(o => o !== id && R[o] && R[o].country === R[id].country);
        return h("li", { class: clash ? "warn" : null }, h("span", null, nm(id), h("small", null, " " + (R[id] ? R[id].rating : "") + (R[id] && R[id].country ? " · " + R[id].country : "")), clash ? h("small", { class: "tag" }, " same country") : null),
          h("select", { class: "mv", "aria-label": "Move " + nm(id), onchange: e => move(id, e.target.value) }, opts(id)));
      };
      const grid = h("div", { class: "groups" });
      if (b.pool.length) grid.append(h("div", { class: "gcard pool" }, h("strong", null, "Unassigned (" + b.pool.length + ")"), h("ul", null, b.pool.map(id => li(id, b.pool)))));
      b.lists.forEach((l, i) => {
        const avg = l.length ? Math.round(l.reduce((a, id) => a + (R[id] ? R[id].rating : 0), 0) / l.length) : 0;
        grid.append(h("div", { class: "gcard" },
          h("input", { type: "text", class: "gname", value: b.names[i], "aria-label": "Group name", onchange: e => { b.names[i] = e.target.value.trim() || letter(i); render(); } }),
          h("small", { class: "hint" }, l.length + " teams" + (l.length ? " · avg " + avg : "")),
          h("ul", null, l.map(id => li(id, l)))));
      });
      gs.append(grid);
      if (d.result && d.result.conflicts) gs.append(h("p", { class: "hint" }, d.result.conflicts + " same-country pairing(s) could not be avoided in the draw."));
      const err2 = h("p", { class: "err" });
      gs.append(h("label", { for: "dn", class: "mt" }, "Tournament name"), h("input", { id: "dn", type: "text", value: d.name, placeholder: "e.g. World Cup", onchange: e => (d.name = e.target.value) }),
        err2, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
          try {
            if (b.pool.length) throw new Error("Place the " + b.pool.length + " unassigned team(s) first.");
            const lists = b.lists.map((l, i) => ({ l, n: b.names[i] })).filter(x => x.l.length);
            if (lists.some(x => x.l.length < 2)) throw new Error("Each group needs at least 2 teams.");
            if (!lists.length) throw new Error("Nothing to create yet.");
            const t = createTournament({ id: uid(), name: d.name.trim() || "Group tournament", preset: "groups", teamIds: lists.flatMap(x => x.l), roster: R,
              cfg: { drawnGroups: lists.map(x => [...x.l]), groupNames: lists.map(x => x.n), groups: lists.length, advance: Math.min(2, Math.min(...lists.map(x => x.l.length))) } });
            state.tournaments.push(t);
            ui.tab = "tournaments"; ui.tid = t.id; ui.stageIdx = null; ui.sub = "table"; ui.filter = "all"; ui.msg = "Tournament created from your groups.";
            commit(); window.scrollTo(0, 0);
          } catch (e) { err2.textContent = e.message; }
        } }, "Create tournament from these groups")));
    }
    root.append(gs);
  }
  return root;
}

/* ---------- settings ---------- */
function settingsView() {
  const root = h("div", { class: "stack" });
  const o = state.opts;
  const sec = h("section", null, h("h2", null, "How realistic?"));
  const out = h("div", { class: "odds" });
  const slider = (key, label, min, max, step, help) => {
    const val = h("output", null, o[key]);
    return h("div", { class: "slide" }, h("label", { for: "s-" + key }, label, " ", val), h("input", { id: "s-" + key, type: "range", min, max, step, value: o[key],
      oninput: e => { o[key] = +e.target.value; val.textContent = o[key]; }, onchange: () => { save(); test(); } }), h("p", { class: "hint" }, help));
  };
  sec.append(
    slider("baseGoals", "Goals per team", 0.8, 2, 0.05, "Average goals one team scores in an even match. 1.3 gives about 2.6 goals per game."),
    slider("homeAdv", "Home advantage", 0, 0.3, 0.01, "0 means no home edge. 0.1 gives home teams about 43% wins in even matches."),
    slider("sensitivity", "Rating strength", 0.004, 0.025, 0.001, "How much a rating gap matters. Lower means more upsets."),
    h("div", { class: "row" }, h("button", { type: "button", onclick: () => { state.opts = { ...DEFAULT_OPTS }; commit(); } }, "Reset to defaults")));
  const home = h("input", { type: "text", class: "sc", inputmode: "numeric", value: "85", "aria-label": "Home rating" });
  const away = h("input", { type: "text", class: "sc", inputmode: "numeric", value: "55", "aria-label": "Away rating" });
  const test = () => {
    const a = isInt(home.value) ? +home.value : 70, b = isInt(away.value) ? +away.value : 70;
    const r = oddsFor(a, b, state.opts, mulberry32(12345), 8000);
    const pct = x => Math.round(x * 100) + "%";
    out.textContent = `Rating ${a} at home vs ${b}: home win ${pct(r.home)}, draw ${pct(r.draw)}, away win ${pct(r.away)}. ${r.goals.toFixed(2)} goals per match.`;
  };
  sec.append(h("h3", null, "Try it"), h("div", { class: "row" }, "Home", home, "vs away", away, h("button", { type: "button", onclick: test }, "Test")), out);
  root.append(sec);
  test();

  const data = h("section", null, h("h2", null, "Your data"),
    h("p", { class: "hint" }, "Everything is saved on this device. Export a backup file to move it to another device or keep a copy."),
    h("div", { class: "row" },
      h("button", { type: "button", onclick: () => {
        const blob = new Blob([JSON.stringify(state)], { type: "application/json" });
        const a = h("a", { href: URL.createObjectURL(blob), download: "fixture-simulator-backup.json" });
        document.body.append(a); a.click(); a.remove();
      } }, "Export backup"),
      h("button", { type: "button", onclick: () => file.click() }, "Import backup"),
      h("button", { type: "button", onclick: () => { if (!confirm2("Delete all teams and tournaments on this device?")) return; state.teams = []; state.tournaments = []; state.myTeamId = null; ui.tid = null; commit(); } }, "Delete everything")));
  const msg = h("p", { class: "hint" });
  const file = h("input", { type: "file", accept: ".json", hidden: true, onchange: async e => {
    try { adopt(JSON.parse(await e.target.files[0].text())); ui.tid = null; commit(); } catch (err) { msg.textContent = err.message; }
  } });
  data.append(file, msg);
  root.append(data);

  root.append(h("section", null, h("h2", null, "How the simulation works"),
    h("p", null, "Each team gets a rating. For every match the app works out how many goals each side is expected to score from the rating gap and the home edge, then draws the actual goals at random. That keeps upsets possible and gives realistic scorelines and tables."),
    h("p", null, "Knockout ties use aggregate score. If it is level, there is extra time (a third of the normal chance of goals) and then a penalty shoot-out. Finals are played at a neutral venue."),
    h("p", null, "League phase: every team plays 2 opponents from each pot, one at home and one away. With 4 pots that is 8 games.")));
  return root;
}

load();
render();
if ("serviceWorker" in navigator && !window.AndroidSave) navigator.serviceWorker.register("sw.js").catch(() => {});
