// Knockout brackets. A round is a list of entries: a tie to play, or a team with a bye.
// The next round pairs the winners of neighbouring entries.

export function seededOrder(n) {
  let order = [1];
  while (order.length < n) {
    const size = order.length * 2;
    order = order.flatMap(x => [x, size + 1 - x]);
  }
  return order;
}
export const nextPow2 = n => { let p = 1; while (p < n) p *= 2; return p; };
export const isPow2 = n => n >= 1 && (n & (n - 1)) === 0;

export function roundName(teamCount) {
  return ({ 2: "Final", 4: "Semi-finals", 8: "Quarter-finals", 16: "Round of 16", 32: "Round of 32", 64: "Round of 64" })[teamCount] || "Round of " + teamCount;
}

/** a is the better seed. Two legs: the better seed hosts the second leg. */
export function makeTie(id, a, b, nLegs, neutral) {
  const legs = nLegs === 2
    ? [{ home: b, away: a, hg: null, ag: null }, { home: a, away: b, hg: null, ag: null }]
    : [{ home: a, away: b, hg: null, ag: null }];
  return { kind: "tie", id, a, b, legs, neutral: !!neutral, et: null, pens: null, winner: null };
}

export function legPlayed(l) { return l.hg !== null && l.ag !== null && l.hg !== undefined && l.ag !== undefined; }

/**
 * Works out who won a tie from what has been entered.
 * Returns {done, winner, aggA, aggB, level} and says if extra time or penalties are still needed.
 */
export function resolveTie(tie) {
  if (!tie.legs.every(legPlayed)) return { done: false };
  let aggA = 0, aggB = 0;
  for (const l of tie.legs) {
    if (l.home === tie.a) { aggA += l.hg; aggB += l.ag; } else { aggA += l.ag; aggB += l.hg; }
  }
  if (tie.et) { aggA += tie.et.a; aggB += tie.et.b; }
  if (aggA !== aggB) return { done: true, winner: aggA > aggB ? tie.a : tie.b, aggA, aggB, level: false };
  if (tie.pens && tie.pens.a !== tie.pens.b && tie.pens.a !== null && tie.pens.b !== null) {
    return { done: true, winner: tie.pens.a > tie.pens.b ? tie.a : tie.b, aggA, aggB, level: true };
  }
  return { done: false, level: true, aggA, aggB };
}

/** Turns a list of slots (team ids or null, in bracket order) into entries. */
function entriesFromSlots(slots, rank, mk) {
  const entries = [];
  for (let i = 0; i < slots.length; i += 2) {
    const x = slots[i], y = slots[i + 1];
    if (x && y) {
      const [a, b] = rank[x] <= rank[y] ? [x, y] : [y, x];
      entries.push(mk(a, b));
    } else entries.push({ kind: "bye", team: x || y });
  }
  return entries;
}

/**
 * Standard seeded bracket. seeds = team ids best first. If the size is not a power of two
 * the top seeds get byes.
 */
export function seededKnockout(stage, seeds, cfg) {
  stage.rank = Object.fromEntries(seeds.map((id, i) => [id, i + 1]));
  const S = nextPow2(seeds.length);
  const slots = seededOrder(S).map(s => seeds[s - 1] || null);
  const teamsInRound = S;
  const legs = teamsInRound === 2 ? cfg.finalLegs : cfg.koLegs;
  const neutral = teamsInRound === 2 && cfg.neutralFinal;
  const mk = (a, b) => makeTie(`${stage.id}:0:${stage._n++}`, a, b, legs, neutral);
  stage._n = 0;
  const entries = entriesFromSlots(slots, stage.rank, mk);
  stage.rounds.push({ name: roundName(S), legs, entries });
  return stage;
}

/**
 * Champions League style knockout from a league phase ranking.
 * direct: teams that go straight to the round of 16 (2, 4, 8 or 16).
 * playoff: the next 2*direct teams play a two legged play-off for the other places.
 */
export function uclKnockout(stage, ranking, cfg, rng, shuffle) {
  const d = cfg.direct;
  stage.rank = Object.fromEntries(ranking.map((id, i) => [id, i + 1]));
  stage._n = 0;
  if (!cfg.playoff) {
    return seededKnockout(stage, ranking.slice(0, d), cfg);
  }
  const m = d / 2; // pairs of direct seeds
  const playLegs = cfg.playoffLegs;
  const mk = (a, b) => makeTie(`${stage.id}:0:${stage._n++}`, a, b, playLegs, false);
  // Playoff block k: seeded positions d+1+2k, d+2+2k against unseeded 3d-1-2k, 3d-2k (1-based).
  const blocks = [];
  for (let k = 0; k < m; k++) {
    const seeded = [ranking[d + 2 * k], ranking[d + 2 * k + 1]];
    const unseeded = shuffle([ranking[3 * d - 2 - 2 * k], ranking[3 * d - 1 - 2 * k]], rng);
    blocks.push([[seeded[0], unseeded[0]], [seeded[1], unseeded[1]]]);
  }
  // Direct pair j meets playoff block m-1-j.
  const pairOrder = seededOrder(m).map(x => x - 1); // bracket order of direct pairs
  const groups = [];
  for (let i = 0; i < pairOrder.length; i += 2) groups.push([pairOrder[i], pairOrder[i + 1]]);
  const entries = [];
  const seedOrder = [];
  for (let j = 0; j < m; j++) seedOrder[j] = shuffle([ranking[2 * j], ranking[2 * j + 1]], rng);
  const tieAt = (j, t) => ({ seed: seedOrder[j][t], pair: blocks[m - 1 - j][t] });
  const lines = [];
  for (const g of groups) {
    if (g.length === 1) {
      for (let t = 0; t < 2; t++) lines.push(tieAt(g[0], t));
    } else {
      const [A, B] = g;
      const a0 = tieAt(A, 0), a1 = tieAt(A, 1), b0 = tieAt(B, 0), b1 = tieAt(B, 1);
      lines.push(a0, b0, a1, b1);
    }
  }
  for (const line of lines) {
    entries.push({ kind: "bye", team: line.seed });
    const [x, y] = line.pair;
    entries.push(mk(...(stage.rank[x] <= stage.rank[y] ? [x, y] : [y, x])));
  }
  stage.rounds.push({ name: "Knockout play-offs", legs: playLegs, entries, playoff: true });
  return stage;
}

/** All ties still to play or played in a round, including the third-place playoff on the final round. */
export const roundTies = round => [...round.entries.filter(e => e.kind === "tie"), ...(round.third ? [round.third] : [])];

/** True when every tie of the round (and its third-place playoff, if any) has a winner. */
export const roundDone = round => round.entries.every(e => e.kind === "bye" || e.winner) && (!round.third || !!round.third.winner);

/** Winners (and bye teams) of a round, in bracket order. Null if the round is not finished. */
export function roundWinners(round) {
  const out = [];
  for (const e of round.entries) {
    if (e.kind === "bye") out.push(e.team);
    else if (e.winner) out.push(e.winner);
    else return null;
  }
  return out;
}

/** Builds the next round from the winners. Sets stage.champion after the final. Returns true if something changed. */
export function advanceKnockout(stage, cfg) {
  if (stage.champion) return false;
  const last = stage.rounds[stage.rounds.length - 1];
  const w = roundWinners(last);
  if (!w) return false;
  if (w.length === 1) {
    if (last.third && !last.third.winner) return false; // the tournament ends after the third-place playoff
    stage.champion = w[0];
    return true;
  }
  const S = w.length;
  const legs = S === 2 ? cfg.finalLegs : cfg.koLegs;
  const neutral = S === 2 && cfg.neutralFinal;
  const ri = stage.rounds.length;
  const entries = [];
  for (let i = 0; i < w.length; i += 2) {
    const [a, b] = stage.rank[w[i]] <= stage.rank[w[i + 1]] ? [w[i], w[i + 1]] : [w[i + 1], w[i]];
    entries.push(makeTie(`${stage.id}:${ri}:${i / 2}`, a, b, legs, neutral));
  }
  const round = { name: roundName(S), legs, entries };
  // Third-place playoff between the two semi-final losers (only when both semi-finals were played).
  if (cfg.thirdPlace && S === 2 && last.entries.length === 2 && last.entries.every(e => e.kind === "tie" && e.winner)) {
    const losers = last.entries.map(e => (e.winner === e.a ? e.b : e.a));
    const [a, b] = stage.rank[losers[0]] <= stage.rank[losers[1]] ? losers : [losers[1], losers[0]];
    round.third = makeTie(`${stage.id}:${ri}:third`, a, b, legs, neutral);
  }
  stage.rounds.push(round);
  return true;
}
