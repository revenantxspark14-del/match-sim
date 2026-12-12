import { shuffle } from "./rng.js";

const country = (roster, id) => (roster[id] && roster[id].country ? String(roster[id].country).trim().toLowerCase() : "");

/** Teams sorted strongest first. */
export function byRating(ids, roster) {
  return [...ids].sort((a, b) => roster[b].rating - roster[a].rating || roster[a].name.localeCompare(roster[b].name));
}

/**
 * Splits teams into pots. If every team has a pot number (1, 2, 3...) those are used.
 * Otherwise teams are ranked by rating and cut into equal pots.
 */
export function splitPots(ids, roster, potCount) {
  const manual = ids.length > 0 && ids.every(id => Number.isInteger(roster[id].pot) && roster[id].pot >= 1 && roster[id].pot <= potCount);
  if (manual) {
    const pots = Array.from({ length: potCount }, (_, i) => byRating(ids.filter(id => roster[id].pot === i + 1), roster));
    return { pots, manual: true };
  }
  const sorted = byRating(ids, roster);
  const size = Math.ceil(sorted.length / potCount);
  const pots = [];
  for (let i = 0; i < potCount; i++) pots.push(sorted.slice(i * size, (i + 1) * size));
  return { pots, manual: false };
}

/**
 * League phase in the Champions League style. Every team plays 2 opponents from each pot
 * (one at home, one away), including its own pot. With 4 pots that is 8 games each.
 * 36 teams in 4 pots of 9 gives 144 matches.
 */
export function swissFixtures(pots, roster, rng, { avoidCountry = true, attempts = 600, pin = null, prev = null } = {}) {
  const n = pots[0].length;
  if (pots.some(p => p.length !== n)) throw new Error("All pots must hold the same number of teams.");
  if (n < 3) throw new Error("Each pot needs at least 3 teams.");
  const conflictsOf = fx => fx.filter(f => country(roster, f.home) && country(roster, f.home) === country(roster, f.away)).length;
  // pin = { team, picks: { [potIndex]: { home, away } } } fixes your team's opponents.
  // home = the opponent you host, away = the opponent who hosts you. Everything else is still drawn at random.
  const me = pin ? pin.team : null;
  const myPot = me ? pots.findIndex(p => p.includes(me)) : -1;
  if (pin && myPot < 0) throw new Error("Your team is not in this tournament.");
  const pick = q => {
    if (!pin || !pin.picks || !pin.picks[q]) return null;
    const { home, away } = pin.picks[q];
    if (!home || !away) return null;
    const name = id => (roster[id] ? roster[id].name : "?");
    if (home === away) throw new Error(`Pick two different opponents from ${pin.potNames && pin.potNames[q] || "pot " + (q + 1)}.`);
    for (const id of [home, away]) {
      if (id === me) throw new Error("Your team can't play itself.");
      if (!pots[q].includes(id)) throw new Error(`${name(id)} is not in ${pin.potNames && pin.potNames[q] || "pot " + (q + 1)}.`);
    }
    return { home, away };
  };
  const without = (list, ...ids) => list.filter(x => !ids.includes(x));
  // Each block of fixtures (one pot against itself, or two pots against each other) is independent,
  // so retry each block on its own until no two teams from the same country meet.
  const within = p => {
    const k = p === myPot ? pick(p) : null;
    if (k) {
      const mid = shuffle(without(pots[p], me, k.home, k.away), rng);
      const perm = [me, k.home, ...mid, k.away];
      return perm.map((t, i) => ({ home: t, away: perm[(i + 1) % n] }));
    }
    const perm = shuffle(pots[p], rng);
    return perm.map((t, i) => ({ home: t, away: perm[(i + 1) % n] }));
  };
  const cross = (p, q) => {
    let A, B;
    const kq = p === myPot ? pick(q) : null; // my team is in A, opponents come from B
    const kp = q === myPot ? pick(p) : null; // my team is in B, opponents come from A
    if (kq) {
      A = [me, ...shuffle(without(pots[p], me), rng)];
      B = [kq.home, ...shuffle(without(pots[q], kq.home, kq.away), rng), kq.away];
    } else if (kp) {
      A = [kp.away, kp.home, ...shuffle(without(pots[p], kp.home, kp.away), rng)];
      B = [me, ...shuffle(without(pots[q], me), rng)];
    } else {
      A = shuffle(pots[p], rng);
      B = shuffle(pots[q], rng);
    }
    const fx = [];
    for (let i = 0; i < n; i++) {
      fx.push({ home: A[i], away: B[i] });
      fx.push({ home: B[i], away: A[(i + 1) % n] });
    }
    return fx;
  };
  const best = make => {
    let b = make();
    let bc = avoidCountry ? conflictsOf(b) : 0;
    for (let i = 0; i < attempts && bc > 0; i++) {
      const f = make();
      const c = conflictsOf(f);
      if (c < bc) { b = f; bc = c; }
    }
    return { fx: b, c: bc };
  };
  const fixtures = [];
  const add = (r, touchesMe, size) => {
    // A block that does not involve your pot is copied from the previous draw, so only your pot's blocks change.
    if (prev && pin && !touchesMe) fixtures.push(...prev.slice(fixtures.length, fixtures.length + size).map(f => ({ home: f.home, away: f.away })));
    else fixtures.push(...r().fx);
  };
  for (let p = 0; p < pots.length; p++) add(() => best(() => within(p)), p === myPot, n);
  for (let p = 0; p < pots.length; p++) for (let q = p + 1; q < pots.length; q++) add(() => best(() => cross(p, q)), p === myPot || q === myPot, 2 * n);
  return { fixtures, conflicts: conflictsOf(fixtures) };
}

/** Your team's opponents in a league-phase draw, per pot: { home: team you host, away: team that hosts you }. */
export function opponentsByPot(fixtures, pots, me) {
  return pots.map(pot => {
    const out = { home: null, away: null };
    for (const f of fixtures) {
      if (f.home === me && pot.includes(f.away)) out.home = f.away;
      else if (f.away === me && pot.includes(f.home)) out.away = f.home;
    }
    return out;
  });
}

/** Round robin with matchdays (circle method). double = home and away. */
export function roundRobin(ids, double, rng) {
  let teams = shuffle(ids, rng);
  if (teams.length % 2) teams.push(null);
  const n = teams.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const games = [];
    for (let i = 0; i < n / 2; i++) {
      const a = teams[i];
      const b = teams[n - 1 - i];
      if (a === null || b === null) continue;
      games.push((r + i) % 2 === 0 ? { home: a, away: b } : { home: b, away: a });
    }
    rounds.push(games);
    teams = [teams[0], teams[n - 1], ...teams.slice(1, n - 1)];
  }
  const out = [];
  rounds.forEach((games, r) => games.forEach(g => out.push({ ...g, round: r + 1 })));
  if (double) rounds.forEach((games, r) => games.forEach(g => out.push({ home: g.away, away: g.home, round: rounds.length + r + 1 })));
  return out;
}

/**
 * Random group draw from pots. The strongest pot is drawn first.
 * Teams from the same country are kept out of the same group when possible.
 * Returns the groups plus the pick order (for a step by step reveal).
 */
export function drawGroups(ids, roster, groupCount, rng, { avoidCountry = true, attempts = 400 } = {}) {
  let manual = ids.every(id => Number.isInteger(roster[id].pot) && roster[id].pot >= 1);
  let pots;
  let note = "";
  if (manual) {
    const max = Math.max(...ids.map(id => roster[id].pot));
    pots = Array.from({ length: max }, (_, i) => ids.filter(id => roster[id].pot === i + 1)).filter(p => p.length);
    if (pots.some(p => p.length > groupCount)) {
      manual = false;
      note = "The Pot numbers on the Teams tab were ignored: one pot has more teams than there are groups. Pots were made from ratings instead.";
    }
  }
  if (!manual) {
    const sorted = byRating(ids, roster);
    pots = [];
    for (let i = 0; i < sorted.length; i += groupCount) pots.push(sorted.slice(i, i + groupCount));
  }
  const attempt = () => {
    const groups = Array.from({ length: groupCount }, () => []);
    const steps = [];
    let conflicts = 0;
    pots.forEach((pot, pi) => {
      const order = shuffle(pot, rng);
      // Fill the smallest groups first so uneven pots stay balanced.
      const slots = shuffle([...groups.keys()], rng).sort((a, b) => groups[a].length - groups[b].length).slice(0, pot.length);
      const free = new Set(slots);
      for (const team of order) {
        const c = country(roster, team);
        const ok = [...free].filter(g => !(avoidCountry && c && groups[g].some(t => country(roster, t) === c)));
        const choices = ok.length ? ok : [...free];
        if (!ok.length && avoidCountry && c) conflicts++;
        const g = choices[Math.floor(rng() * choices.length)];
        free.delete(g);
        groups[g].push(team);
        steps.push({ pot: pi + 1, team, group: g });
      }
    });
    return { groups, steps, conflicts, pots, note };
  };
  let best = attempt();
  for (let i = 0; i < attempts && best.conflicts > 0; i++) {
    const r = attempt();
    if (r.conflicts < best.conflicts) best = r;
  }
  return best;
}
