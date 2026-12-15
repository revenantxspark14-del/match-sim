// Panels that let you change a running tournament: matches, teams going through, bracket pairings, rules.
import { h, field, numBox, selectBox, checkBox } from "./dom.js";
import { rulesEditor } from "./builder.js";
import { byRating } from "./fixtures.js";
import { roundTeams, canEditRound, setRoundPairings, setRoundSettings, DEFAULT_TIE_RULES, roundName } from "./bracket.js";
import {
  planOf, qualifiers, setQualifiers, clearQualifiers, addFixture, setRating, setAdjust, patchPlanStage, stageTables, optsOf,
} from "./tournament.js";

const nm = (t, id) => { const r = t.roster[id]; return r ? (r.flag ? r.flag + " " : "") + r.name : "?"; };
const details = (title, open, ...kids) => { const d = h("details", { class: "sub" }, h("summary", null, title), ...kids); if (open) d.open = true; return d; };
const memo = {}; // small edit drafts, kept while you work on them

/** Edit ratings of the teams in this tournament only. */
export function strengthPanel(t, api) {
  const rows = byRating(t.teamIds, t.roster).map(id => h("div", { class: "row between tight" }, h("span", null, nm(t, id)), numBox(t.roster[id].rating, 1, 100, v => { setRating(t, id, v); api.save(); })));
  return details("Team strength in this tournament", false, h("p", { class: "hint" }, "Changes apply from the next match you simulate. Your saved teams are not changed."), h("div", { class: "scroll tall" }, rows));
}

/** Realism numbers, venue and hosts for this tournament. */
export function settingsPanel(t, api) {
  const o = t.opts || (t.opts = {});
  const base = optsOf(t, api.opts);
  const og = (key, label, min, max) => field(label, h("input", { type: "text", inputmode: "decimal", class: "mid", placeholder: String(api.opts[key]), value: o[key] ?? "", onchange: e => {
    const v = e.target.value.trim();
    if (!v) delete o[key]; else if (!isNaN(+v) && +v >= min && +v <= max) o[key] = +v; else e.target.value = o[key] ?? "";
    if (!Object.keys(o).length) delete t.opts;
    api.save();
  } }));
  const hosts = t.cfg.hosts || [];
  const hostSel = h("select", { "aria-label": "Add a host", onchange: e => { if (e.target.value) { t.cfg.hosts = [...hosts, e.target.value]; api.commit(); } } },
    h("option", { value: "" }, "Add a host…"), byRating(t.teamIds.filter(i => !hosts.includes(i)), t.roster).map(id => h("option", { value: id }, nm(t, id))));
  return details("Realism, venue and hosts", false,
    h("div", { class: "row top-align" }, og("baseGoals", "Goals per team", 0.3, 4), og("homeAdv", "Home advantage", 0, 1), og("sensitivity", "Rating strength", 0, 0.1)),
    h("p", { class: "hint" }, "Empty boxes use the Settings tab. Currently: " + base.baseGoals + " goals, " + base.homeAdv + " home advantage."),
    field("Matches are played", selectBox([["home", "Home and away"], ["neutral", "On neutral ground"]], t.cfg.venue || "home", v => { t.cfg.venue = v; api.commit(); })),
    h("div", { class: "chips" }, hosts.map(id => h("span", { class: "chip ok" }, nm(t, id), " ", h("button", { type: "button", class: "x", "aria-label": "Remove host", onclick: () => { t.cfg.hosts = hosts.filter(x => x !== id); api.commit(); } }, "✕")))), hostSel);
}

/** Points and tie-breaks for the stage on screen, plus bonus or deduction points. */
export function tableRulesPanel(t, st, api) {
  if (st.type !== "league") return null;
  st.rules = st.rules || { pts: { w: 3, d: 1, l: 0 }, tiebreak: ["pts", "gd", "gf", "wins"] };
  const teams = st.kind === "groups" ? st.groups.flatMap(g => g.teams) : st.teams;
  const adj = st.adjust || {};
  const sel = h("select", { "aria-label": "Team" }, byRating(teams, t.roster).map(id => h("option", { value: id }, nm(t, id))));
  const val = h("input", { type: "text", class: "sc", inputmode: "numeric", placeholder: "±pts", "aria-label": "Points to add or remove" });
  return details("Table rules and point changes", false,
    rulesEditor(st.rules, () => { api.commit(); }),
    h("h3", null, "Add or remove points"),
    h("div", { class: "row" }, sel, val, h("button", { type: "button", onclick: () => { const v = parseInt(val.value, 10); if (isNaN(v)) return; setAdjust(st, sel.value, (adj[sel.value] || 0) + v); api.commit(); } }, "Apply")),
    Object.keys(adj).map(id => h("div", { class: "row between tight" }, h("span", null, nm(t, id) + ": " + (adj[id] > 0 ? "+" : "") + adj[id] + " pts"), h("button", { type: "button", class: "mini", onclick: () => { setAdjust(st, id, 0); api.commit(); } }, "Remove"))));
}

/** Add a match to a league or group stage. */
export function addMatchPanel(t, st, api) {
  const gi = h("select", { "aria-label": "Group" }, (st.groups || []).map((g, i) => h("option", { value: i }, g.name)));
  const pool = () => (st.kind === "groups" ? st.groups[+gi.value].teams : st.teams);
  const home = h("select", { "aria-label": "Home team" }), away = h("select", { "aria-label": "Away team" });
  const fill = () => { for (const s of [home, away]) { s.replaceChildren(...byRating(pool(), t.roster).map(id => h("option", { value: id }, nm(t, id)))); } if (away.options[1]) away.selectedIndex = 1; };
  gi.addEventListener("change", fill);
  fill();
  const err = h("p", { class: "err" });
  return details("Add a match", false, h("p", { class: "hint" }, "Adds an extra match to the table. Use ⇄ on a match to swap home and away, ✕ to remove it."),
    h("div", { class: "row" }, st.kind === "groups" ? gi : null, home, "v", away,
      h("button", { type: "button", onclick: () => { try { addFixture(st, home.value, away.value, st.kind === "groups" ? +gi.value : null); api.commit(); } catch (e) { err.textContent = e.message; } } }, "Add")), err);
}

/** Teams going through to the next stage: live list, reorder, replace. */
export function qualifiersPanel(t, idx, api) {
  const plan = planOf(t);
  if (idx !== t.stages.length - 1 || !plan[idx + 1] || t.stages[idx].type !== "league") return null;
  const st = t.stages[idx];
  const key = t.id + ":" + idx;
  const q = qualifiers(t, idx);
  let m = memo[key];
  if (!m || m.sig !== t.stages.length + ":" + (st.qualOverride ? "m" : "a") + st.fixtures.filter(f => f.played).length) m = memo[key] = { list: [...q.seeds], sig: t.stages.length + ":" + (st.qualOverride ? "m" : "a") + st.fixtures.filter(f => f.played).length };
  const labels = q.labels || {};
  const pool = st.kind === "groups" ? st.groups.flatMap(g => g.teams) : st.teams;
  const box = h("div");
  const paint = () => {
    box.replaceChildren();
    const nextName = plan[idx + 1].name;
    box.append(h("p", { class: "hint" }, `${q.manual ? "You set this list by hand." : "This is who goes through now, from the current table."} Order = seeding in ${nextName}. Change it, then press Use this list.`));
    const ol = h("ol", { class: "tbl" });
    m.list.forEach((id, i) => ol.append(h("li", null, h("span", null, nm(t, id), labels[id] ? h("small", null, "  " + labels[id]) : null),
      h("button", { type: "button", class: "mini", "aria-label": "Move up", disabled: i === 0, onclick: () => { [m.list[i - 1], m.list[i]] = [m.list[i], m.list[i - 1]]; paint(); } }, "↑"),
      h("button", { type: "button", class: "mini", "aria-label": "Move down", disabled: i === m.list.length - 1, onclick: () => { [m.list[i + 1], m.list[i]] = [m.list[i], m.list[i + 1]]; paint(); } }, "↓"),
      h("button", { type: "button", class: "mini", "aria-label": "Remove", onclick: () => { m.list.splice(i, 1); paint(); } }, "✕"))));
    box.append(h("div", { class: "scroll tall" }, ol));
    const out = byRating(pool.filter(id => !m.list.includes(id)), t.roster);
    const add = h("select", { "aria-label": "Add a team", onchange: e => { if (e.target.value) { m.list.push(e.target.value); paint(); } } }, h("option", { value: "" }, "Add a team…"), out.map(id => h("option", { value: id }, nm(t, id))));
    const err = h("p", { class: "err" });
    box.append(h("div", { class: "row" }, out.length ? add : null,
      h("button", { type: "button", class: "primary", onclick: () => { try { setQualifiers(t, idx, m.list); delete memo[key]; api.commit(); } catch (e) { err.textContent = e.message; } } }, "Use this list"),
      st.qualOverride ? h("button", { type: "button", onclick: () => { clearQualifiers(t, idx); delete memo[key]; api.commit(); } }, "Go back to automatic") : null), err);
  };
  paint();
  return details("Teams going through to " + plan[idx + 1].name, !!st.qualOverride, box);
}

/** Change pairings and rules of the newest knockout round before it is played. */
export function roundEditor(t, st, ri, api) {
  if (!canEditRound(st, ri)) return null;
  const round = st.rounds[ri];
  const ties = round.entries.filter(e => e.kind === "tie");
  const key = t.id + ":" + st.id + ":" + ri;
  const sig = roundTeams(round).join(",");
  let m = memo[key];
  if (!m || m.sig !== sig) m = memo[key] = { sig, pairs: ties.map(e => [e.a, e.b]) };
  const teams = roundTeams(round);
  const box = h("div");
  const paint = () => {
    box.replaceChildren();
    box.append(h("p", { class: "hint" }, "Choose who plays whom in " + round.name + ". Picking a team that is already in another match swaps the two. Winners of neighbouring matches meet in the next round."));
    m.pairs.forEach((p, k) => {
      const sel = slot => h("select", { "aria-label": "Match " + (k + 1) + (slot ? " second team" : " first team"), onchange: e => {
        const v = e.target.value;
        for (let j = 0; j < m.pairs.length; j++) for (let s = 0; s < 2; s++) if ((j !== k || s !== slot) && m.pairs[j][s] === v) m.pairs[j][s] = m.pairs[k][slot];
        m.pairs[k][slot] = v; paint();
      } }, byRating(teams.filter(x => ties.some(e => e.a === x || e.b === x)), t.roster).map(id => h("option", { value: id, selected: id === p[slot] }, nm(t, id))));
      box.append(h("div", { class: "row top-align" }, h("span", { class: "rn" }, "Match " + (k + 1)), sel(0), "v", sel(1)));
    });
    const err = h("p", { class: "err" });
    const first = ties[0];
    const rules = { ...DEFAULT_TIE_RULES, ...(first && first.rules) };
    const draft = { legs: first ? first.legs.length : 1, neutral: first ? first.neutral : false, rules: { ...rules } };
    box.append(h("h3", null, "Round settings"), h("div", { class: "row top-align" },
      field("Format", selectBox([[1, "One match"], [2, "Two legs"]], draft.legs, v => (draft.legs = +v))),
      field("Venue", selectBox([["h", "Home and away"], ["n", "Neutral ground"]], draft.neutral ? "n" : "h", v => (draft.neutral = v === "n")))),
      checkBox("Away goals count first", rules.away, v => (draft.rules.away = v)), checkBox("Extra time", rules.et, v => (draft.rules.et = v)), checkBox("Penalty shoot-out", rules.pens, v => (draft.rules.pens = v)),
      field("If still level and no penalties", selectBox([["seed", "Higher seed goes through"], ["coin", "Coin toss"]], rules.fallback, v => (draft.rules.fallback = v))));
    box.append(err, h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: () => {
      try { setRoundPairings(st, ri, m.pairs); setRoundSettings(st, ri, draft); delete memo[key]; api.commit(); } catch (e) { err.textContent = e.message; }
    } }, "Apply to this round"), h("button", { type: "button", onclick: () => { delete memo[key]; api.rerender(); } }, "Reset")));
  };
  paint();
  return details("Edit " + round.name + ": pairings and rules", false, box);
}

/** Settings for the knockout rounds that have not been built yet. */
export function futureKoPanel(t, api) {
  const plan = planOf(t);
  const idx = plan.findIndex((d, i) => d.type === "ko" && (i >= t.stages.length || (i === t.stages.length - 1 && !t.stages[i].champion)));
  if (idx < 0) return null;
  const d = plan[idx];
  const set = (k, v) => { patchPlanStage(t, idx, { [k]: v }); api.save(); };
  const tr = { ...DEFAULT_TIE_RULES, ...(t.cfg.tieRules || {}), ...(d.tieRules || {}) };
  const setTr = (k, v) => { patchPlanStage(t, idx, { tieRules: { ...tr, [k]: v } }); api.commit(); };
  return details("Rules for the knockout rounds still to come", false,
    h("div", { class: "row top-align" },
      field("Rounds", selectBox([[1, "One match"], [2, "Two legs"]], (d.koLegs ?? t.cfg.koLegs) || 1, v => set("koLegs", +v))),
      field("Final", selectBox([[1, "One match"], [2, "Two legs"]], (d.finalLegs ?? t.cfg.finalLegs) || 1, v => set("finalLegs", +v))),
      field("Neutral venue", selectBox([["none", "No"], ["final", "Final only"], ["all", "Every round"]], d.neutralKO || t.cfg.neutralKO || (t.cfg.neutralFinal ? "final" : "none"), v => set("neutralKO", v)))),
    field("Next rounds are", selectBox([["bracket", "A fixed bracket"], ["reseed", "Re-seeded: best v worst"], ["random", "A fresh random draw"]], d.koDraw || t.cfg.koDraw || "bracket", v => set("koDraw", v))),
    checkBox("Third-place playoff", d.thirdPlace ?? t.cfg.thirdPlace ?? false, v => set("thirdPlace", v)),
    checkBox("Away goals count first", tr.away, v => setTr("away", v)), checkBox("Extra time", tr.et, v => setTr("et", v)), checkBox("Penalty shoot-out", tr.pens, v => setTr("pens", v)),
    !tr.pens ? field("If still level", selectBox([["seed", "Higher seed goes through"], ["coin", "Coin toss"]], tr.fallback, v => setTr("fallback", v))) : null,
    h("p", { class: "hint" }, "These apply to rounds created from now on. To change a round that already exists, use its own Edit panel."));
}
