import { h, field, isInt, confirm2 } from "./dom.js";
import { state } from "./storage.js";
import { mulberry32 } from "./rng.js";
import { fixturesHTML, fixturesTSV } from "./export.js";
import { parseOpponents, simulate, totals } from "./matchsim.js";

const KEY = "fixture-sim-matchsim";
const LABELS = { n: "Total matches", gf: "Total goals scored", ga: "Total goals conceded", w: "Wins", d: "Draws", l: "Losses", cs: "Clean sheets" };
let m = { form: { n: "38", gf: "95", ga: "30", w: "28", d: "6", l: "4", opps: "" }, rows: [], target: null, edited: false };
try { m = JSON.parse(localStorage.getItem(KEY)) || m; } catch (e) {}

async function copy(html, text) {
  try {
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([text], { type: "text/plain" }) })]);
    return true;
  } catch (e) {
    let ok = false;
    const on = ev => { ev.clipboardData.setData("text/html", html); ev.clipboardData.setData("text/plain", text); ev.preventDefault(); ok = true; };
    document.addEventListener("copy", on);
    document.execCommand("copy");
    document.removeEventListener("copy", on);
    return ok;
  }
}

export function matchSimView(render) {
  const commit = () => { try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) {} render(); };
  const count = h("p", { class: "hint" });
  const showCount = () => (count.textContent = `Total opponents: ${parseOpponents(m.form.opps).length}`);
  showCount();
  const keep = k => e => { m.form[k] = e.target.value; showCount(); try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (x) {} };
  const boxes = keys => h("div", { class: "row top-align" }, keys.map(k => field(LABELS[k], h("input", { type: "text", inputmode: "numeric", value: m.form[k] ?? "", placeholder: k === "cs" ? "Any" : "", oninput: keep(k) }))));
  const errors = h("div", { role: "alert" });
  const run = () => {
    if (m.edited && !confirm2("Replace your edited fixtures with a new simulation?")) return;
    const x = {};
    for (const k in LABELS) x[k] = isInt(m.form[k]) ? +m.form[k] : NaN;
    if (!String(m.form.cs ?? "").trim()) x.cs = null;
    const res = simulate(x, parseOpponents(m.form.opps, state.teams), mulberry32(Date.now()));
    if (res.errors.length) return errors.replaceChildren(...res.errors.map(t => h("p", { style: "color:var(--bad)" }, t)));
    m.rows = res.rows; m.target = x; m.edited = false; commit();
  };
  const root = h("div", { class: "stack" }, h("section", null, h("h2", null, "Match simulator"),
    boxes(["n", "gf", "ga"]), boxes(["w", "d", "l"]), boxes(["cs"]),
    field("Opponents, one per line: name, rating (1–100)", h("textarea", { rows: 8, placeholder: "Arsenal, 88\nLiverpool, 90", oninput: keep("opps") }, m.form.opps), "No rating means your saved team's rating, or 60."),
    count, errors,
    h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: run }, m.rows.length ? "Regenerate" : "Simulate"))));
  if (!m.rows.length) return root;

  const now = totals(m.rows), want = m.target;
  const off = Object.keys(LABELS).filter(k => want[k] != null && now[k] !== want[k]);
  const status = h("div", { role: "status", style: `padding:10px;border-radius:8px;background:var(${off.length ? "--warn-bg" : "--ok-bg"})` },
    off.length ? "Targets not met." : "All targets met.",
    Object.keys(LABELS).slice(1).map(k => {
      const left = want[k] - now[k];
      if (want[k] == null) return h("div", null, `${LABELS[k]}: ${now[k]}`);
      return h("div", null, `${LABELS[k]}: ${now[k]} of ${want[k]}` + (left ? ` (${Math.abs(left)} ${left > 0 ? "remaining" : "too many"})` : ""));
    }));
  const change = fn => { fn(); m.edited = true; commit(); };
  const score = (r, k, label) => h("input", { type: "text", inputmode: "numeric", "aria-label": label, value: r[k], style: "width:48px", onchange: e => isInt(e.target.value) && +e.target.value <= 99 ? change(() => (r[k] = +e.target.value)) : (e.target.value = r[k]) });
  const move = (i, j) => change(() => ([m.rows[i], m.rows[j]] = [m.rows[j], m.rows[i]]));
  const names = [...new Set(parseOpponents(m.form.opps).map(o => o.name))];
  const table = h("table", { class: "edit" }, h("tr", null, ["GP", "Opponent", "Score", "Order"].map(t => h("th", null, t))),
    m.rows.map((r, i) => h("tr", null, h("td", null, i + 1),
      h("td", null, h("select", { "aria-label": `Opponent, match ${i + 1}`, onchange: e => change(() => (r.opp = e.target.value)) },
        [...new Set([r.opp, ...names])].map(n => h("option", { value: n, selected: n === r.opp }, n)))),
      h("td", null, score(r, "f", "Goals scored"), " – ", score(r, "a", "Goals conceded")),
      h("td", null, [[-1, "↑", "Move up"], [1, "↓", "Move down"]].map(([s, t, label]) => h("button", { type: "button", class: "mini", "aria-label": label, disabled: !m.rows[i + s], onclick: () => move(i, i + s) }, t))))));
  const missing = names.filter(n => !m.rows.some(r => r.opp === n));
  const say = h("span", { class: "hint", role: "status" });
  const toSheets = async () => {
    if ((off.length || missing.length) && !confirm2("The fixtures don't match your targets or opponent list. Copy anyway?")) return;
    const out = [{ gp: "GP", opp: "Opponent", result: "Score" }, ...m.rows.map((r, i) => ({ gp: i + 1, opp: r.opp, result: `${r.f}-${r.a}` }))];
    say.textContent = (await copy(fixturesHTML(out), fixturesTSV(out))) ? "Copied. Paste into cell A1." : "Copy was blocked by the browser.";
  };
  root.append(h("section", null, status,
    missing.length ? h("p", { style: "color:var(--bad)" }, "Not in any fixture: " + missing.join(", ")) : null,
    want.gf / want.n > 5 || want.ga / want.n > 5 ? h("p", { class: "hint" }, "These goal totals are far above real football, so expect big scores.") : null,
    h("div", { style: "overflow-x:auto" }, table),
    h("div", { class: "row" }, h("button", { type: "button", class: "primary", onclick: toSheets }, "Copy to Sheets"), say)));
  return root;
}
