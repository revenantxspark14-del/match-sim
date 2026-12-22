// Match simulator: fixtures that hit exact W/D/L, goals for and goals against. Scores are [ours, theirs].
import { shuffle } from "./rng.js";

export function parseOpponents(text, teams = []) {
  return text.split("\n").map(s => s.trim()).filter(Boolean).map(line => {
    const m = line.match(/^(.*?)\s*[,;\t]\s*(\d+)$/);
    const name = m ? m[1] : line;
    const known = teams.find(t => t.name.toLowerCase() === name.toLowerCase());
    return { name, rating: Math.min(100, Math.max(1, m ? +m[2] : known ? known.rating : 60)) };
  });
}

export function validate(x, opps) {
  const { n, gf, ga, w, d, l } = x;
  const e = [];
  if ([n, gf, ga, w, d, l].some(v => !Number.isInteger(v) || v < 0)) return ["Fill every number box with a whole number (0 or more)."];
  if (n < 1 || n > 200) e.push("Total matches must be from 1 to 200.");
  if (w + d + l !== n) e.push(`W + D + L is ${w + d + l}, but total matches is ${n}.`);
  if (!opps.length) e.push("Add at least one opponent.");
  if (opps.length > n) e.push(`${opps.length} opponents can't all be played in ${n} matches.`);
  if (gf < w) e.push(`${w} wins need at least ${w} goals scored.`);
  if (ga < l) e.push(`${l} losses need at least ${l} goals conceded.`);
  if (!w && gf > ga - l) e.push(`With no wins, goals scored can be at most ${ga - l}.`);
  if (!l && ga > gf - w) e.push(`With no losses, goals conceded can be at most ${gf - w}.`);
  const cs = x.cs;
  if (cs != null && !e.length) {
    if (!Number.isInteger(cs) || cs < 0) e.push("Clean sheets must be a whole number, or left empty.");
    else if (cs > w + d) e.push(`Clean sheets can be at most ${w + d} (wins + draws).`);
    else if (!cleanSplits(x).length) e.push(`${cs} clean sheets can't fit these goals and results. Change clean sheets, goals scored or goals conceded.`);
  }
  return e;
}

// How many of the clean sheets can be 0-0 draws, keeping every goal total reachable.
function cleanSplits({ gf, ga, w, d, l, cs }) {
  const ok = [];
  for (let cd = Math.max(0, cs - w); cd <= Math.min(d, cs); cd++) {
    const dirtyW = w - (cs - cd), dirtyD = d - cd;
    const f = gf - w - dirtyW - dirtyD, a = ga - dirtyW - dirtyD - l;
    if (f < 0 || a < 0 || (!w && f > a) || (!l && a > f) || (a && !(l + dirtyW + dirtyD))) continue;
    ok.push(cd);
  }
  return ok;
}

export function totals(rows) {
  const t = { n: rows.length, gf: 0, ga: 0, w: 0, d: 0, l: 0, cs: 0 };
  for (const { f, a } of rows) { t.gf += f; t.ga += a; if (!a) t.cs++; t[f > a ? "w" : f < a ? "l" : "d"]++; }
  return t;
}

export function simulate(x, opps, rng) {
  const errors = validate(x, opps);
  if (errors.length) return { errors };
  // Every opponent appears, repeats are spread as evenly as possible.
  let list = [];
  while (list.length < x.n) list.push(...shuffle(opps, rng));
  list = list.slice(0, x.n);
  // The toughest opponents (with some luck) get the losses, then the draws.
  const order = list.map((o, i) => [o.rating + (rng() - 0.5) * 24, i]).sort((p, q) => q[0] - p[0]).map(p => p[1]);
  const rows = list.map(o => ({ opp: o.name, rating: o.rating, f: 0, a: 0 }));
  const kind = [];
  order.forEach((i, k) => {
    kind[i] = k < x.l ? "l" : k < x.l + x.d ? "d" : "w";
    if (kind[i] === "l") rows[i].a = 1;
    if (kind[i] === "w") rows[i].f = 1;
  });
  // Clean sheets: 0-0 for some draws, and the weaker opponents for wins. Everyone else concedes.
  const clean = [];
  if (x.cs != null) {
    const splits = cleanSplits(x), ideal = (x.cs * x.d) / (x.w + x.d || 1);
    const cd = splits.sort((p, q) => Math.abs(p - ideal) - Math.abs(q - ideal))[0];
    const draws = order.filter(i => kind[i] === "d"), wins = order.filter(i => kind[i] === "w");
    draws.slice(draws.length - cd).forEach(i => (clean[i] = true));
    wins.slice(wins.length - (x.cs - cd)).forEach(i => (clean[i] = true));
    rows.forEach((r, i) => {
      if (clean[i] || kind[i] === "l") return;
      r.a = 1;
      r.f = kind[i] === "w" ? 2 : 1;
    });
  }
  const mean = rows.reduce((s, r) => s + r.rating, 0) / x.n;
  const cap = Math.min(30, Math.max(12, Math.ceil((1.8 * x.gf) / (x.w || x.n)) + 3, Math.ceil((1.8 * x.ga) / (x.l || x.n)) + 3));
  let f = x.gf - rows.reduce((s, r) => s + r.f, 0), a = x.ga - rows.reduce((s, r) => s + r.a, 0);
  while (f > 0 || a > 0) {
    let move;
    if ((!x.w && f) || (!x.l && a)) move = "both";
    else if (f && a && rng() < 0.35) move = "both";
    else move = rng() * (f + a) < f ? "f" : "a";
    const df = move === "a" ? 0 : 1, da = move === "f" ? 0 : 1;
    const seen = {};
    rows.forEach(r => (seen[r.f + "-" + r.a] = (seen[r.f + "-" + r.a] || 0) + 1));
    const weights = rows.map((r, i) => {
      if ((move === "both" && clean[i]) || (move === "f" && kind[i] !== "w") || (move === "a" && kind[i] !== "l") || r.f + df > cap || r.a + da > cap) return 0;
      const edge = move === "f" ? mean - r.rating : move === "a" ? r.rating - mean : 0;
      return Math.exp(0.05 * edge) / (1 + r.f * df + r.a * da) ** 2 / (1 + (seen[`${r.f + df}-${r.a + da}`] || 0) * 0.3);
    });
    let pick = rng() * weights.reduce((s, v) => s + v, 0);
    const i = weights.findIndex(v => v > 0 && (pick -= v) <= 0);
    if (i < 0) return { errors: ["Those goal totals are too high for this many matches (30 goals per side is the limit)."] };
    rows[i].f += df; rows[i].a += da; f -= df; a -= da;
  }
  return { errors: [], rows };
}
