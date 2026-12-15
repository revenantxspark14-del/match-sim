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
export function makeTie(id, a, b, nLegs, neutral, rules = null) {
  const legs = nLegs === 2
    ? [{ home: b, away: a, hg: null, ag: null }, { home: a, away: b, hg: null, ag: null }]
    : [{ home: a, away: b, hg: null, ag: null }];
  const tie = { kind: "tie", id, a, b, legs, neutral: !!neutral, et: null, pens: null, winner: null };
  if (rules) tie.rules = { ...rules };
  return tie;
}

/** What happens when a tie is level. Ties made without rules behave as: extra time, then penalties. */
export const DEFAULT_TIE_RULES = { away: false, et: true, pens: true, fallback: "seed" };

/** Legs, neutral ground and tie rules for a round of S teams. Per-round settings in cfg.roundOpts[S] win. */
export function roundOpts(cfg, S, playoff = false) {
  const o = (cfg.roundOpts && cfg.roundOpts[playoff ? "playoff" : S]) || {};
  const byRound = cfg.legsBySize && cfg.legsBySize[S];
  const legs = o.legs ?? (playoff ? cfg.playoffLegs : byRound ?? (S === 2 ? cfg.finalLegs : cfg.koLegs)) ?? 1;
  const mode = cfg.neutralKO ?? (cfg.neutralFinal ? "final" : "none");
  const neutral = o.neutral ?? (!playoff && (mode === "all" || (S === 2 && mode === "final")));
  const rules = { ...DEFAULT_TIE_RULES, ...(cfg.tieRules || {}), ...(o.rules || {}) };
  return { legs: legs === 2 ? 2 : 1, neutral: !!neutral, rules };
}

export function legPlayed(l) { return l.hg !== null && l.ag !== null && l.hg !== undefined && l.ag !== undefined; }

/**
 * Works out who won a tie from what has been entered.
 * Returns {done, winner, aggA, aggB, level} and says if extra time or penalties are still needed.
 */
export function resolveTie(tie) {
  if (!tie.legs.every(legPlayed)) {
    if (tie.forced) return { done: true, winner: tie.forced, aggA: 0, aggB: 0, level: false, forced: true };
    return { done: false };
  }
  let aggA = 0, aggB = 0, awayA = 0, awayB = 0;
  for (const l of tie.legs) {
    if (l.home === tie.a) { aggA += l.hg; aggB += l.ag; awayB += l.ag; } else { aggA += l.ag; aggB += l.hg; awayA += l.ag; }
  }
  if (tie.forced) return { done: true, winner: tie.forced, aggA, aggB, level: aggA === aggB, forced: true };
  const rules = { ...DEFAULT_TIE_RULES, ...(tie.rules || {}) };
  const base = { aggA, aggB };
  if (aggA !== aggB) return { done: true, winner: aggA > aggB ? tie.a : tie.b, aggA, aggB, level: false };
  // Away goals rule: only after two legs, before extra time.
  if (rules.away && tie.legs.length === 2 && awayA !== awayB && !tie.et) {
    return { done: true, winner: awayA > awayB ? tie.a : tie.b, ...base, level: true, byAway: true };
  }
  if (tie.et && rules.et) { aggA += tie.et.a; aggB += tie.et.b; }
  if (aggA !== aggB) return { done: true, winner: aggA > aggB ? tie.a : tie.b, aggA, aggB, level: false };
  if (rules.pens) {
    if (tie.pens && tie.pens.a !== tie.pens.b && tie.pens.a !== null && tie.pens.b !== null) {
      return { done: true, winner: tie.pens.a > tie.pens.b ? tie.a : tie.b, aggA, aggB, level: true };
    }
    return { done: false, level: true, aggA, aggB };
  }
  // No penalties: a fixed fallback decides.
  if (rules.fallback === "seed") return { done: true, winner: tie.a, aggA, aggB, level: true, bySeed: true };
  if (rules.fallback === "coin" && tie.coin) return { done: true, winner: tie.coin === "a" ? tie.a : tie.b, aggA, aggB, level: true, byCoin: true };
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

/** Swaps teams so that nobody meets a team from their own group in the first round, when that is possible. */
export function avoidSameOrigin(slots, origin) {
  if (!origin) return slots;
  const out = [...slots];
  const same = i => out[i] && out[i + 1] && origin[out[i]] != null && origin[out[i]] === origin[out[i + 1]];
  for (let guard = 0; guard < 50; guard++) {
    let fixed = false;
    for (let i = 0; i < out.length; i += 2) {
      if (!same(i)) continue;
      for (let j = 0; j < out.length && !fixed; j += 2) {
        if (j === i) continue;
        for (const [x, y] of [[i + 1, j], [i + 1, j + 1]]) {
          const t = [...out]; [t[x], t[y]] = [t[y], t[x]];
          const bad = k => t[k] && t[k + 1] && origin[t[k]] != null && origin[t[k]] === origin[t[k + 1]];
          if (!bad(i) && !bad(j) && !(out[y] === null || out[x] === null)) { out[x] = t[x]; out[y] = t[y]; fixed = true; break; }
        }
      }
      if (fixed) break;
    }
    if (!fixed) break;
  }
  return out;
}

/**
 * Standard seeded bracket. seeds = team ids best first. If the size is not a power of two
 * the top seeds get byes.
 * ctx (optional): { rng, shuffle, origin: { teamId: groupIndex }, crossSlots }.
 *   cfg.bracket: "standard" (1 v last), "random" (random draw), "cross" (winners meet runners-up of the paired group, uses ctx.crossSlots).
 *   cfg.avoidSameGroup keeps teams from the same group apart in the first round.
 */
export function seededKnockout(stage, seeds, cfg, ctx = {}) {
  stage.rank = Object.fromEntries(seeds.map((id, i) => [id, i + 1]));
  const S = nextPow2(seeds.length);
  let slots;
  if (cfg.bracket === "cross" && ctx.crossSlots && ctx.crossSlots.length === S) slots = [...ctx.crossSlots];
  else if (cfg.bracket === "random" && ctx.rng && ctx.shuffle) {
    const order = ctx.shuffle(seeds, ctx.rng);
    slots = seededOrder(S).map(s => order[s - 1] || null);
  } else slots = seededOrder(S).map(s => seeds[s - 1] || null);
  if (cfg.avoidSameGroup !== false && cfg.bracket !== "cross") slots = avoidSameOrigin(slots, ctx.origin);
  const o = roundOpts(cfg, S);
  const mk = (a, b) => makeTie(`${stage.id}:0:${stage._n++}`, a, b, o.legs, o.neutral, o.rules);
  stage._n = 0;
  const entries = entriesFromSlots(slots, stage.rank, mk);
  stage.rounds.push({ name: roundName(S), legs: o.legs, entries });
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
  const po = roundOpts(cfg, 2 * d, true);
  const playLegs = po.legs;
  const mk = (a, b) => makeTie(`${stage.id}:0:${stage._n++}`, a, b, playLegs, po.neutral, po.rules);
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

/**
 * Builds the next round from the winners. Sets stage.champion after the final. Returns true if something changed.
 * cfg.koDraw: "bracket" (winners of neighbouring ties meet, the default), "reseed" (best seed v worst seed) or "random"
 * (a fresh draw every round, needs ctx.rng and ctx.shuffle).
 */
export function advanceKnockout(stage, cfg, ctx = {}) {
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
  const o = roundOpts(cfg, S);
  const ri = stage.rounds.length;
  let order = w;
  const mode = cfg.koDraw || "bracket";
  if (mode === "reseed") {
    const byRank = [...w].sort((x, y) => stage.rank[x] - stage.rank[y]);
    order = seededOrder(S).map(s => byRank[s - 1]);
  } else if (mode === "random" && ctx.rng && ctx.shuffle) order = ctx.shuffle(w, ctx.rng);
  const entries = [];
  for (let i = 0; i < order.length; i += 2) {
    const [a, b] = stage.rank[order[i]] <= stage.rank[order[i + 1]] ? [order[i], order[i + 1]] : [order[i + 1], order[i]];
    entries.push(makeTie(`${stage.id}:${ri}:${i / 2}`, a, b, o.legs, o.neutral, o.rules));
  }
  const round = { name: roundName(S), legs: o.legs, entries };
  // Third-place playoff between the two semi-final losers (only when both semi-finals were played).
  if (cfg.thirdPlace && S === 2 && last.entries.length === 2 && last.entries.every(e => e.kind === "tie" && e.winner)) {
    const losers = last.entries.map(e => (e.winner === e.a ? e.b : e.a));
    const [a, b] = stage.rank[losers[0]] <= stage.rank[losers[1]] ? losers : [losers[1], losers[0]];
    round.third = makeTie(`${stage.id}:${ri}:third`, a, b, o.legs, o.neutral, o.rules);
  }
  stage.rounds.push(round);
  return true;
}

/* ---------- editing a round before it is played ---------- */

/** Teams taking part in a round (in ties or with a bye), in bracket order. */
export const roundTeams = round => round.entries.flatMap(e => (e.kind === "bye" ? [e.team] : [e.a, e.b]));

/** A round can be reshaped while it is the newest round and nothing in it has been played. */
export const canEditRound = (stage, ri) => !stage.champion && ri === stage.rounds.length - 1 && roundTies(stage.rounds[ri]).every(e => !e.legs.some(legPlayed) && !e.forced);

/**
 * Replaces the pairings of a round. pairs = one [teamA, teamB] per tie, in bracket order; byes stay where they are.
 * Every team of the round must appear exactly once.
 */
export function setRoundPairings(stage, ri, pairs) {
  const round = stage.rounds[ri];
  if (!canEditRound(stage, ri)) throw new Error("This round can't be changed any more: a match in it has been played, or a later round exists.");
  const ties = round.entries.filter(e => e.kind === "tie");
  if (pairs.length !== ties.length) throw new Error("Expected " + ties.length + " pairings.");
  const had = [...roundTeams(round)].sort().join("|");
  const now = [...round.entries.filter(e => e.kind === "bye").map(e => e.team), ...pairs.flat()];
  if ([...now].sort().join("|") !== had) throw new Error("Every team in the round must be used exactly once.");
  if (pairs.some(([x, y]) => !x || !y || x === y)) throw new Error("A team can't play itself.");
  let k = 0;
  round.entries.forEach((e, i) => {
    if (e.kind !== "tie") return;
    const [x, y] = pairs[k++];
    const [a, b] = (stage.rank[x] || 1e9) <= (stage.rank[y] || 1e9) ? [x, y] : [y, x];
    const fresh = makeTie(e.id, a, b, e.legs.length, e.neutral, e.rules);
    round.entries[i] = fresh;
  });
  return round;
}

/** Changes legs, neutral venue or tie rules of one round that has not started. */
export function setRoundSettings(stage, ri, { legs, neutral, rules }) {
  const round = stage.rounds[ri];
  if (!canEditRound(stage, ri)) throw new Error("This round can't be changed any more.");
  for (const e of roundTies(round)) {
    if (legs && legs !== e.legs.length) {
      const [x, y] = [e.a, e.b];
      const fresh = makeTie(e.id, x, y, legs, neutral == null ? e.neutral : neutral, rules || e.rules);
      Object.keys(e).forEach(k => delete e[k]);
      Object.assign(e, fresh);
    } else {
      if (neutral != null) e.neutral = !!neutral;
      if (rules) e.rules = { ...(e.rules || {}), ...rules };
    }
  }
  if (legs) round.legs = legs;
  return round;
}
