import { hashStr } from "./rng.js";

/** Points for a win, draw and loss, and the order in which ties on points are split. */
export const DEFAULT_RULES = { pts: { w: 3, d: 1, l: 0 }, tiebreak: ["pts", "gd", "gf", "wins", "random"] };

export const TIEBREAKERS = {
  pts: "Points",
  h2h: "Head-to-head (points, goal difference, goals among tied teams)",
  gd: "Goal difference",
  gf: "Goals scored",
  ga: "Fewest goals conceded",
  wins: "Most wins",
  awaygf: "Away goals scored",
  random: "Fixed coin flip",
};

export const mergeRules = r => ({
  pts: { ...DEFAULT_RULES.pts, ...((r && r.pts) || {}) },
  tiebreak: r && Array.isArray(r.tiebreak) && r.tiebreak.length ? r.tiebreak : DEFAULT_RULES.tiebreak,
});

function tally(teamIds, fixtures, pts) {
  const rows = new Map();
  for (const id of teamIds) rows.set(id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, agf: 0 });
  for (const f of fixtures) {
    if (!f.played) continue;
    const h = rows.get(f.home);
    const a = rows.get(f.away);
    if (!h || !a) continue;
    h.p++; a.p++;
    h.gf += f.hg; h.ga += f.ag;
    a.gf += f.ag; a.ga += f.hg; a.agf += f.ag;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += pts.w; a.pts += pts.l; }
    else if (f.hg < f.ag) { a.w++; h.l++; a.pts += pts.w; h.pts += pts.l; }
    else { h.d++; a.d++; h.pts += pts.d; a.pts += pts.d; }
  }
  for (const r of rows.values()) r.gd = r.gf - r.ga;
  return rows;
}

const KEY = {
  pts: r => r.pts,
  gd: r => r.gd,
  gf: r => r.gf,
  ga: r => -r.ga,
  wins: r => r.w,
  awaygf: r => r.agf,
};

/** Splits a list of rows into blocks of equal key, best block first. */
function splitBy(block, keyFn) {
  const sorted = [...block].sort((x, y) => keyFn(y) - keyFn(x));
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && keyFn(last[0]) === keyFn(r)) last.push(r); else out.push([r]);
  }
  return out;
}

function orderBlock(block, crit, i, fixtures, rules) {
  if (block.length <= 1) return block;
  if (i >= crit.length) return [...block].sort((x, y) => hashStr(x.id) - hashStr(y.id));
  const c = crit[i];
  if (c === "random") return [...block].sort((x, y) => hashStr(x.id) - hashStr(y.id));
  let parts;
  if (c === "h2h") {
    const ids = new Set(block.map(r => r.id));
    const mini = tally([...ids], fixtures.filter(f => ids.has(f.home) && ids.has(f.away)), rules.pts);
    const key = r => { const m = mini.get(r.id); return m.pts * 1e6 + m.gd * 1e3 + m.gf; };
    parts = splitBy(block, key);
  } else parts = splitBy(block, KEY[c] || KEY.pts);
  return parts.flatMap(p => orderBlock(p, crit, i + 1, fixtures, rules));
}

/**
 * League table from played fixtures. Without rules: points, goal difference, goals for, wins, then a fixed coin flip.
 * rules = { pts: { w, d, l }, tiebreak: [...] } changes the points and the order of tie-breaks.
 * adjust = { teamId: points } adds or removes points (bonus or deduction).
 */
export function computeTable(teamIds, fixtures, rules = null, adjust = null) {
  const R = mergeRules(rules);
  const rows = tally(teamIds, fixtures, R.pts);
  if (adjust) for (const [id, v] of Object.entries(adjust)) if (rows.has(id)) rows.get(id).pts += +v || 0;
  const list = [...rows.values()];
  // Points always come first, then the rules' order (so a rule list without "pts" still ranks by points).
  const crit = R.tiebreak[0] === "pts" ? R.tiebreak : ["pts", ...R.tiebreak.filter(c => c !== "pts")];
  const played = fixtures.filter(f => f.played);
  const ordered = orderBlock(list, crit, 0, played, R);
  ordered.forEach((r, i) => (r.pos = i + 1));
  return ordered;
}

/** Orders extra qualifiers (best runners-up or third-placed teams) from different groups. Head-to-head cannot apply across groups. */
export function compareRows(x, y, rules = null) {
  const crit = mergeRules(rules).tiebreak.filter(c => c !== "h2h" && c !== "random");
  for (const c of ["pts", ...crit.filter(c => c !== "pts")]) {
    const k = KEY[c];
    if (k && k(y) !== k(x)) return k(y) - k(x);
  }
  return hashStr(x.id) - hashStr(y.id);
}
