import { mulberry32, hashStr, shuffle } from "./rng.js";
import { playMatch, playExtraTime, shootout } from "./sim.js";
import { computeTable, compareRows } from "./table.js";
import { splitPots, swissFixtures, roundRobin, drawGroups, byRating, opponentsByPot } from "./fixtures.js";
import { resolveTie, legPlayed, uclKnockout, seededKnockout, advanceKnockout, isPow2, roundTies, roundDone } from "./bracket.js";

export const PRESETS = {
  swiss: { label: "League phase + knockouts (Champions League style)" },
  groups: { label: "Groups + knockouts (World Cup style)" },
  league: { label: "League (round robin)" },
  cup: { label: "Knockout cup" },
};

export const DEFAULT_CFG = {
  swiss: { pots: 4, direct: 8, playoff: true, avoidCountry: true, playoffLegs: 2, koLegs: 2, finalLegs: 1, neutralFinal: true, thirdPlace: true },
  groups: { groups: 4, advance: 2, extra: 0, double: false, avoidCountry: true, koLegs: 2, finalLegs: 1, neutralFinal: true, thirdPlace: true },
  league: { double: true },
  cup: { seeding: "rating", koLegs: 1, finalLegs: 1, neutralFinal: true, thirdPlace: true },
};

export function nextRng(t) {
  t.counter = (t.counter || 0) + 1;
  return mulberry32(hashStr(t.seed + ":" + t.counter));
}

const groupName = i => "Group " + (i < 26 ? String.fromCharCode(65 + i) : i + 1);

function leagueFixtures(stageId, list, group) {
  return list.map((f, i) => ({ id: `${stageId}-f${group === null ? "" : group + "-"}${i}`, home: f.home, away: f.away, round: f.round || null, group, hg: null, ag: null, played: false }));
}

/** Builds a new tournament. Throws an Error with a plain message if the setup does not work. */
export function createTournament({ id, name, preset, teamIds, cfg, roster, seed }) {
  const t = {
    id, name, preset, cfg: { ...DEFAULT_CFG[preset], ...(cfg || {}) },
    roster: Object.fromEntries(teamIds.map(i => [i, { ...roster[i] }])),
    teamIds: [...teamIds], seed: seed == null ? Math.floor(Math.random() * 1e9) : seed, counter: 0, stages: [], created: Date.now(),
  };
  const c = t.cfg;
  const rng = nextRng(t);
  const N = teamIds.length;
  if (N < 2) throw new Error("Pick at least 2 teams.");

  if (preset === "swiss") {
    if (c.customPots) c.pots = c.customPots.length;
    if (!isPow2(c.direct) || c.direct < 2) throw new Error("Direct qualifiers must be 2, 4, 8 or 16.");
    if (c.pots < 2) throw new Error("Use at least 2 pots.");
    if (c.customPots && c.customPots.some(p => p.length !== c.customPots[0].length)) throw new Error("Every pot needs the same number of teams. Yours have " + c.customPots.map(p => p.length).join(", ") + ".");
    if (N % c.pots) throw new Error(`${N} teams don't split evenly into ${c.pots} pots. Use a multiple of ${c.pots}.`);
    if (N / c.pots < 3) throw new Error("Each pot needs at least 3 teams.");
    if (c.playoff && N < 3 * c.direct) throw new Error(`The play-off needs at least ${3 * c.direct} teams. Turn the play-off off or lower the direct places.`);
    if (!c.playoff && N < c.direct) throw new Error(`Need at least ${c.direct} teams for ${c.direct} knockout places.`);
    const { pots, manual } = c.customPots ? { pots: c.customPots.map(p => byRating(p, t.roster)), manual: true } : splitPots(teamIds, t.roster, c.pots);
    if (pots.some(p => p.length !== N / c.pots)) throw new Error("The pot numbers you set don't give equal pots. Fix the Pot column or clear it.");
    const { fixtures, conflicts } = swissFixtures(pots, t.roster, rng, { avoidCountry: c.avoidCountry });
    t.stages.push({ id: "s0", type: "league", kind: "swiss", name: "League phase", teams: [...teamIds], pots, potNames: c.potNames || null, manualPots: manual, conflicts, gamesEach: 2 * c.pots,
      zones: { direct: c.direct, playoffEnd: c.playoff ? 3 * c.direct : c.direct }, fixtures: leagueFixtures("s0", fixtures, null) });
  } else if (preset === "groups") {
    let groups, conflicts = 0;
    if (c.drawnGroups) groups = c.drawnGroups.map(g => [...g]);
    else {
      if (c.groups < 1) throw new Error("Use at least 1 group.");
      if (N < c.groups * 2) throw new Error("Each group needs at least 2 teams.");
      const d = drawGroups(teamIds, t.roster, c.groups, rng, { avoidCountry: c.avoidCountry });
      groups = d.groups;
      conflicts = d.conflicts;
    }
    if (groups.some(g => g.length < 2)) throw new Error("Each group needs at least 2 teams.");
    if (c.advance > Math.min(...groups.map(g => g.length))) throw new Error("More teams advance than the smallest group has.");
    const Q = groups.length * c.advance + c.extra;
    if (Q < 2) throw new Error("At least 2 teams must reach the knockouts.");
    if (c.extra > 0 && c.advance >= Math.min(...groups.map(g => g.length))) throw new Error("There are no teams left to pick the best extra qualifiers from.");
    const fixtures = [];
    groups.forEach((g, gi) => fixtures.push(...leagueFixtures("s0", roundRobin(g, c.double, rng), gi)));
    t.stages.push({ id: "s0", type: "league", kind: "groups", name: "Group stage", conflicts,
      groups: groups.map((g, i) => ({ name: (c.groupNames && c.groupNames[i]) || groupName(i), teams: g })), zones: { advance: c.advance, extra: c.extra }, fixtures });
  } else if (preset === "league") {
    const fixtures = leagueFixtures("s0", roundRobin(teamIds, c.double, rng), null);
    t.stages.push({ id: "s0", type: "league", kind: "league", name: "League", teams: [...teamIds], zones: {}, fixtures });
  } else if (preset === "cup") {
    const seeds = c.seeding === "random" ? shuffle(teamIds, rng) : byRating(teamIds, t.roster);
    const st = { id: "s0", type: "ko", name: "Knockout", rounds: [], rank: {}, champion: null };
    seededKnockout(st, seeds, c);
    t.stages.push(st);
  } else throw new Error("Unknown tournament type.");
  return t;
}

/* ---------- editing your own league-phase fixtures ---------- */

/** True while the league phase of a Champions League style tournament can still be edited. */
export const canEditMyFixtures = (t, me) => t.preset === "swiss" && !!me && !!t.roster[me] && t.stages.length === 1 && !anyPlayed(t);

/** Your current opponents per pot: [{ home, away }]. home = team you host, away = team that hosts you. */
export function myOpponents(t, me) {
  const st = t.stages[0];
  return opponentsByPot(st.fixtures, st.pots, me);
}

/**
 * Sets your team's opponents (picks: [{ home, away }] per pot) and redraws only what has to change.
 * Fixtures between other pots stay as they were. Throws an Error with a plain message if the picks don't work.
 */
export function setMyOpponents(t, me, picks, rng = nextRng(t)) {
  if (!canEditMyFixtures(t, me)) throw new Error("Fixtures can only be edited before any match is played.");
  const st = t.stages[0];
  const potNames = st.potNames || st.pots.map((_, i) => "Pot " + (i + 1));
  const { fixtures, conflicts } = swissFixtures(st.pots, t.roster, rng, {
    avoidCountry: t.cfg.avoidCountry,
    pin: { team: me, picks: Object.fromEntries(picks.map((k, i) => [i, k])), potNames },
    prev: st.fixtures,
  });
  st.fixtures = leagueFixtures(st.id, fixtures, null);
  st.conflicts = conflicts;
  return st;
}

/* ---------- reading state ---------- */

export const currentStage = t => t.stages[t.stages.length - 1];
export const stageComplete = st => (st.type === "league" ? st.fixtures.every(f => f.played) : !!st.champion);

export function stageTables(st) {
  if (st.kind === "groups") return st.groups.map((g, gi) => ({ name: g.name, rows: computeTable(g.teams, st.fixtures.filter(f => f.group === gi)) }));
  return [{ name: null, rows: computeTable(st.teams, st.fixtures) }];
}

export function champion(t) {
  const st = currentStage(t);
  if (st.type === "ko") return st.champion || null;
  if (st.kind === "league" && stageComplete(st)) return stageTables(st)[0].rows[0].id;
  return null;
}

export const involves = (m, id) => id != null && (m.home === id || m.away === id || m.a === id || m.b === id);

/* ---------- ties ---------- */

function aggregate(tie, withEt) {
  let a = 0, b = 0;
  for (const l of tie.legs) {
    if (l.home === tie.a) { a += l.hg; b += l.ag; } else { a += l.ag; b += l.hg; }
  }
  if (withEt && tie.et) { a += tie.et.a; b += tie.et.b; }
  return { a, b };
}

/** Call after any edit to a tie. Clears extra time and penalties that no longer apply and sets the winner. */
export function refreshTie(tie) {
  if (tie.legs.every(legPlayed)) {
    const base = aggregate(tie, false);
    if (base.a !== base.b) { tie.et = null; tie.pens = null; }
    else if (tie.et && base.a + tie.et.a !== base.b + tie.et.b) tie.pens = null;
  } else { tie.et = null; tie.pens = null; }
  const r = resolveTie(tie);
  tie.winner = r.done ? r.winner : null;
  return r;
}

export function simulateTie(t, tie, opt, rng) {
  const R = id => t.roster[id].rating;
  for (const l of tie.legs) {
    if (!legPlayed(l)) {
      const r = playMatch(R(l.home), R(l.away), opt, rng, tie.neutral);
      l.hg = r.hg; l.ag = r.ag;
    }
  }
  tie.et = null; tie.pens = null;
  const base = aggregate(tie, false);
  if (base.a === base.b) {
    const last = tie.legs[tie.legs.length - 1];
    const r = playExtraTime(R(last.home), R(last.away), opt, rng, tie.neutral);
    tie.et = last.home === tie.a ? { a: r.hg, b: r.ag } : { a: r.ag, b: r.hg };
    if (base.a + tie.et.a === base.b + tie.et.b) tie.pens = shootout(R(tie.a), R(tie.b), rng);
  }
  refreshTie(tie);
}

export function simulateFixture(t, f, opt, rng) {
  const R = id => t.roster[id].rating;
  const r = playMatch(R(f.home), R(f.away), opt, rng);
  f.hg = r.hg; f.ag = r.ag; f.played = true;
}

/* ---------- moving through the tournament ---------- */

function groupQualifiers(t, st) {
  const tables = stageTables(st);
  const { advance, extra } = st.zones;
  const seeds = [];
  for (let pos = 1; pos <= advance; pos++) seeds.push(...tables.map(tb => tb.rows[pos - 1]).filter(Boolean).sort(compareRows).map(r => r.id));
  if (extra > 0) {
    const pool = tables.map(tb => tb.rows[advance]).filter(Boolean).sort(compareRows).slice(0, extra);
    seeds.push(...pool.map(r => r.id));
  }
  return seeds;
}

/** Creates the next stage or round if the current one is finished. Returns true if something was created. */
export function advance(t) {
  const st = currentStage(t);
  if (st.type === "ko") return advanceKnockout(st, t.cfg);
  if (!stageComplete(st)) return false;
  const rng = nextRng(t);
  if (t.preset === "swiss") {
    const ranking = stageTables(st)[0].rows.map(r => r.id);
    const ko = { id: "s1", type: "ko", name: "Knockouts", rounds: [], rank: {}, champion: null };
    uclKnockout(ko, ranking, t.cfg, rng, shuffle);
    t.stages.push(ko);
    return true;
  }
  if (t.preset === "groups") {
    const seeds = groupQualifiers(t, st);
    const ko = { id: "s1", type: "ko", name: "Knockouts", rounds: [], rank: {}, champion: null };
    seededKnockout(ko, seeds, t.cfg);
    t.stages.push(ko);
    return true;
  }
  return false;
}

/**
 * Plays matches automatically. Matches that involve myId are left alone unless includeMine is set.
 * untilEnd: keep going through rounds and stages. Otherwise stop after the current round or stage.
 * Returns {simulated, blocked}: blocked means it stopped because matches of your team still need results.
 */
export function runSim(t, { opt, myId = null, includeMine = false, untilEnd = false } = {}) {
  let simulated = 0;
  for (let guard = 0; guard < 400; guard++) {
    const st = currentStage(t);
    if (st.type === "league") {
      for (const f of st.fixtures) {
        if (f.played || (!includeMine && involves(f, myId))) continue;
        simulateFixture(t, f, opt, nextRng(t));
        simulated++;
      }
      if (!stageComplete(st)) return { simulated, blocked: true };
      if (!advance(t)) return { simulated, blocked: false };
      if (!untilEnd) return { simulated, blocked: false };
    } else {
      if (st.champion) return { simulated, blocked: false };
      const round = st.rounds[st.rounds.length - 1];
      for (const e of roundTies(round)) {
        if (e.winner || (!includeMine && involves(e, myId))) continue;
        simulateTie(t, e, opt, nextRng(t));
        simulated++;
      }
      if (!roundDone(round)) return { simulated, blocked: true };
      advance(t);
      if (!untilEnd || st.champion) return { simulated, blocked: false };
    }
  }
  return { simulated, blocked: false };
}

/** One line describing where the tournament stands. */
export function statusText(t) {
  const st = currentStage(t);
  const ch = champion(t);
  if (ch) return "Champion: " + t.roster[ch].name;
  if (st.type === "league") {
    const left = st.fixtures.filter(f => !f.played).length;
    return `${st.name}: ${st.fixtures.length - left} of ${st.fixtures.length} matches played`;
  }
  const r = st.rounds[st.rounds.length - 1];
  const left = roundTies(r).filter(e => !e.winner).length;
  return `${r.name}: ${left} tie${left === 1 ? "" : "s"} to play`;
}

/**
 * After a result in the final or the third-place playoff is entered or changed, names the champion again
 * once both are finished, so the final rankings follow every edit. Does nothing earlier in the tournament.
 */
export function settleChampion(t) {
  const st = currentStage(t);
  if (st.type !== "ko" || st.champion) return false;
  const round = st.rounds[st.rounds.length - 1];
  if (round.entries.length !== 1 || round.entries[0].kind !== "tie" || !roundDone(round)) return false;
  return advance(t);
}

/** Steps back one round or stage so results can be edited. Returns true if something changed. */
export function undoAdvance(t) {
  const st = currentStage(t);
  if (st.type !== "ko") return false;
  if (st.champion) { st.champion = null; return true; }
  if (st.rounds.length > 1) { st.rounds.pop(); return true; }
  if (t.stages.length > 1) { t.stages.pop(); return true; }
  return false;
}

export function anyPlayed(t) {
  return t.stages.some(st => (st.type === "league" ? st.fixtures.some(f => f.played) : st.rounds.some(r => roundTies(r).some(e => e.legs.some(legPlayed)))));
}
