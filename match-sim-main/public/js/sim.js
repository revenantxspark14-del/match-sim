// Match model. Goals are Poisson distributed. Team ratings (1-100) shift the expected goals.
import { poisson } from "./rng.js";

export const DEFAULT_OPTS = {
  baseGoals: 1.3, // average goals per team in an even match
  homeAdv: 0.1, // home edge, as a log-scale boost for the home team and cut for the away team
  sensitivity: 0.013, // how strongly a rating gap matters. Lower means more upsets
};

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * adv (optional) replaces the home edge for one match: 0 = neutral ground, positive = home side favoured,
 * negative = the away side is the favoured one (for example a host nation listed as the away team).
 */
export function expectedGoals(rh, ra, opts = DEFAULT_OPTS, neutral = false, adv = null) {
  const o = { ...DEFAULT_OPTS, ...opts };
  const d = rh - ra;
  const ha = neutral ? 0 : adv == null ? o.homeAdv : adv;
  return [o.baseGoals * Math.exp(ha + o.sensitivity * d), o.baseGoals * Math.exp(-ha - o.sensitivity * d)];
}

export function playMatch(rh, ra, opts, rng, neutral = false, adv = null) {
  const [lh, la] = expectedGoals(rh, ra, opts, neutral, adv);
  return { hg: poisson(lh, rng), ag: poisson(la, rng) };
}

/** 30 minutes: a third of the goals of a full match. */
export function playExtraTime(rh, ra, opts, rng, neutral = false, adv = null) {
  const [lh, la] = expectedGoals(rh, ra, opts, neutral, adv);
  return { hg: poisson(lh / 3, rng), ag: poisson(la / 3, rng) };
}

/** Penalty shoot-out. Returns kicks scored by A and B (never level). Slight edge to the better rated side. */
export function shootout(rA, rB, rng, kicks = 5) {
  const pA = clamp(0.75 + 0.0004 * (rA - rB), 0.6, 0.88);
  const pB = clamp(0.75 - 0.0004 * (rA - rB), 0.6, 0.88);
  let a = 0;
  let b = 0;
  for (let i = 0; i < kicks; i++) {
    if (rng() < pA) a++;
    if (rng() < pB) b++;
  }
  while (a === b) {
    const x = rng() < pA;
    const y = rng() < pB;
    if (x) a++;
    if (y) b++;
  }
  return { a, b };
}

/** Result odds for a pairing, by simulation. Used by the settings preview. */
export function oddsFor(rh, ra, opts, rng, n = 6000, neutral = false) {
  let hw = 0, dr = 0, aw = 0, goals = 0;
  for (let i = 0; i < n; i++) {
    const { hg, ag } = playMatch(rh, ra, opts, rng, neutral);
    goals += hg + ag;
    if (hg > ag) hw++;
    else if (hg < ag) aw++;
    else dr++;
  }
  return { home: hw / n, draw: dr / n, away: aw / n, goals: goals / n };
}
