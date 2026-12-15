import { mulberry32, hashStr, shuffle } from "./rng.js";
import { playMatch, playExtraTime, shootout, DEFAULT_OPTS } from "./sim.js";
import { computeTable, compareRows } from "./table.js";
import { splitPots, swissFixtures, roundRobin, drawGroups, byRating, opponentsByPot } from "./fixtures.js";
import { resolveTie, legPlayed, uclKnockout, seededKnockout, advanceKnockout, isPow2, roundTies, roundDone, DEFAULT_TIE_RULES, seededOrder } from "./bracket.js";

export const PRESETS = {
  swiss: { label: "League phase + knockouts (Champions League style)" },
  groups: { label: "Groups + knockouts (World Cup style)" },
  league: { label: "League (round robin)" },
  cup: { label: "Knockout cup" },
  custom: { label: "Custom format (your own stages)" },
};

export const DEFAULT_CFG = {
  swiss: { pots: 4, direct: 8, playoff: true, avoidCountry: true, playoffLegs: 2, koLegs: 2, finalLegs: 1, neutralFinal: true, thirdPlace: true },
  groups: { groups: 4, advance: 2, extra: 0, double: false, avoidCountry: true, koLegs: 2, finalLegs: 1, neutralFinal: true, thirdPlace: true },
  league: { double: true },
  cup: { seeding: "rating", koLegs: 1, finalLegs: 1, neutralFinal: true, thirdPlace: true },
  custom: { avoidCountry: true },
};

export function nextRng(t) {
  t.counter = (t.counter || 0) + 1;
  return mulberry32(hashStr(t.seed + ":" + t.counter));
}

const groupName = i => "Group " + (i < 26 ? String.fromCharCode(65 + i) : i + 1);

function leagueFixtures(stageId, list, group) {
  return list.map((f, i) => ({ id: `${stageId}-f${group === null ? "" : group + "-"}${i}`, home: f.home, away: f.away, round: f.round || null, group, hg: null, ag: null, played: false }));
}

/* ---------- the plan: an ordered list of stages ---------- */

/** The old four presets are just short plans. */
export function planFromPreset(preset, c = {}) {
  if (preset === "swiss") return [{ type: "swiss", name: "League phase" }, { type: "ko", entry: "ucl", name: "Knockouts" }];
  if (preset === "groups") return [{ type: "groups", name: "Group stage" }, { type: "ko", entry: "seeded", name: "Knockouts" }];
  if (preset === "league") return [{ type: "league", name: "League" }];
  if (preset === "cup") return [{ type: "ko", entry: "seeded", name: "Knockout", cup: true }];
  return null;
}

/** The plan of a tournament. Tournaments saved before plans existed get one made from their type. */
export function planOf(t) {
  if (!t.plan) t.plan = planFromPreset(t.preset, t.cfg) || [];
  return t.plan;
}

const meetingsOf = c => (c.meetings != null ? +c.meetings : c.double ? 2 : 1);

/** Settings of a knockout stage: the tournament's settings with the stage's own on top. */
export const koCfgOf = (t, idx) => ({ ...t.cfg, ...(planOf(t)[idx] || {}) });

const koCtx = t => ({ shuffle, get rng() { return nextRng(t); } });

/** Teams of a group stage keyed to their group, so the bracket can keep them apart in round one. */
function originOf(st) {
  if (st.kind !== "groups") return null;
  const o = {};
  st.groups.forEach((g, i) => g.teams.forEach(id => (o[id] = i)));
  return o;
}

/* ---------- matches: venue and strength ---------- */

/** The tournament's own realism settings on top of the app-wide ones. */
export const optsOf = (t, opt) => ({ ...DEFAULT_OPTS, ...(opt || {}), ...(t.opts || {}) });

/**
 * Home edge for one match, as a number for the match model: 0 on neutral ground, negative when the away team is the host.
 * Host nations keep their edge everywhere (even in a "neutral" tournament) when cfg.hosts is set.
 */
export function venueAdv(t, O, home, away, neutral = false) {
  const hosts = t.cfg.hosts || [];
  const base = O.homeAdv;
  const hh = hosts.includes(home), ha = hosts.includes(away);
  if (hosts.length && t.cfg.hostEdge !== false && hh !== ha) return hh ? base : -base;
  if (neutral || t.cfg.venue === "neutral") return 0;
  return base;
}

/* ---------- building stages ---------- */

function buildStage(t, idx, teamIds, ctx = {}) {
  const plan = planOf(t);
  const def = plan[idx];
  const rng = nextRng(t);
  const N = teamIds.length;
  const c = { ...t.cfg, ...def };
  const id = "s" + idx;
  const withRules = st => { const r = def.rules || t.cfg.rules; if (r) st.rules = r; if (def.def !== undefined) st.def = def.def; return st; };
  const avoid = c.avoidCountry !== false;
  const sepOpts = { avoidCountry: avoid, sepKey: c.sepKey || "country" };

  if (def.type === "swiss") {
    const nk = plan[idx + 1];
    let direct = c.direct, playoff = c.playoff;
    if (nk && nk.type === "ko" && nk.entry === "ucl") { if (nk.direct != null) direct = nk.direct; if (nk.playoff != null) playoff = nk.playoff; }
    if (c.customPots) c.pots = c.customPots.length;
    if (nk && nk.type === "ko" && nk.entry === "ucl" || (!nk && c.direct)) {
      if (!isPow2(direct) || direct < 2) throw new Error("Direct qualifiers must be 2, 4, 8 or 16.");
    }
    if (c.pots < 2) throw new Error("Use at least 2 pots.");
    if (c.customPots && c.customPots.some(p => p.length !== c.customPots[0].length)) throw new Error("Every pot needs the same number of teams. Yours have " + c.customPots.map(p => p.length).join(", ") + ".");
    if (N % c.pots) throw new Error(`${N} teams don't split evenly into ${c.pots} pots. Use a multiple of ${c.pots}.`);
    if (N / c.pots < 3) throw new Error("Each pot needs at least 3 teams.");
    if (nk && nk.type === "ko" && nk.entry === "ucl") {
      if (playoff && N < 3 * direct) throw new Error(`The play-off needs at least ${3 * direct} teams. Turn the play-off off or lower the direct places.`);
      if (!playoff && N < direct) throw new Error(`Need at least ${direct} teams for ${direct} knockout places.`);
    }
    if (c.customPots) t.cfg.pots = c.pots;
    const { pots, manual } = c.customPots && idx === 0 ? { pots: c.customPots.map(p => byRating(p, t.roster)), manual: true } : splitPots(teamIds, t.roster, c.pots);
    if (pots.some(p => p.length !== N / c.pots)) throw new Error("The pot numbers you set don't give equal pots. Fix the Pot column or clear it.");
    const { fixtures, conflicts } = swissFixtures(pots, t.roster, rng, sepOpts);
    let zones;
    if (nk && nk.type === "ko" && nk.entry === "ucl") zones = { direct, playoffEnd: playoff ? 3 * direct : direct };
    else if (nk) zones = { direct: Math.min(def.take || N, N), playoffEnd: Math.min(def.take || N, N) };
    else zones = { direct: 0, playoffEnd: 0, none: true };
    return withRules({ id, type: "league", kind: "swiss", name: def.name || "League phase", teams: [...teamIds], pots, potNames: c.potNames || null, manualPots: manual, conflicts, gamesEach: 2 * c.pots,
      zones, avoidCountry: avoid, sepKey: sepOpts.sepKey, fixtures: leagueFixtures(id, fixtures, null) });
  }

  if (def.type === "groups") {
    let groups, conflicts = 0;
    if (c.drawnGroups && idx === 0) groups = c.drawnGroups.map(g => [...g]);
    else {
      if (c.groups < 1) throw new Error("Use at least 1 group.");
      if (N < c.groups * 2) throw new Error("Each group needs at least 2 teams.");
      const roster = idx === 0 ? t.roster : Object.fromEntries(teamIds.map(i => [i, { ...t.roster[i], pot: null }]));
      const d = drawGroups(teamIds, roster, c.groups, rng, { ...sepOpts, caps: c.sepCaps || null, mode: c.drawMode || "pots", hosts: idx === 0 ? (c.hosts || []) : [] });
      groups = d.groups;
      conflicts = d.conflicts;
    }
    if (groups.some(g => g.length < 2)) throw new Error("Each group needs at least 2 teams.");
    const minSize = Math.min(...groups.map(g => g.length));
    if (c.advance > minSize) throw new Error("More teams advance than the smallest group has.");
    const extras = (c.extras || (c.extra > 0 ? [{ pos: c.advance + 1, count: c.extra }] : [])).filter(e => e.count > 0);
    const extraTotal = extras.reduce((s, e) => s + e.count, 0);
    for (const e of extras) {
      if (e.pos <= c.advance) throw new Error("Best-placed extra teams must come from a position below the ones that advance automatically.");
      const avail = groups.filter(g => g.length >= e.pos).length;
      if (!avail) throw new Error("There are no teams left to pick the best extra qualifiers from.");
      if (e.count > avail) throw new Error(`Only ${avail} teams finish ${e.pos}th or lower in a group, but ${e.count} extra places were asked for.`);
    }
    const Q = groups.length * c.advance + extraTotal;
    if (Q < 2) throw new Error("At least 2 teams must reach the next stage.");
    const fixtures = [];
    groups.forEach((g, gi) => fixtures.push(...leagueFixtures(id, roundRobin(g, meetingsOf(c), rng), gi)));
    const names = (idx === 0 && c.groupNames) || def.groupNames || null;
    return withRules({ id, type: "league", kind: "groups", name: def.name || "Group stage", conflicts,
      groups: groups.map((g, i) => ({ name: (names && names[i]) || groupName(i), teams: g })), zones: { advance: c.advance, extra: extraTotal, extras }, fixtures });
  }

  if (def.type === "league") {
    const meetings = meetingsOf(c);
    const fixtures = leagueFixtures(id, roundRobin(teamIds, meetings, rng), null);
    const take = def.take ? Math.min(def.take, N) : 0;
    return withRules({ id, type: "league", kind: "league", name: def.name || "League", teams: [...teamIds], zones: take && plan[idx + 1] ? { take } : {}, fixtures });
  }

  if (def.type === "ko") {
    const ko = { id, type: "ko", name: def.name || "Knockouts", rounds: [], rank: {}, champion: null };
    if (def.entry === "ucl") uclKnockout(ko, ctx.seeds || teamIds, c, rng, shuffle);
    else {
      const seeds = idx === 0 ? (c.seeding === "random" ? shuffle(teamIds, rng) : byRating(teamIds, t.roster)) : ctx.seeds || teamIds;
      seededKnockout(ko, seeds, c, { origin: ctx.origin || null, crossSlots: ctx.crossSlots || null, rng, shuffle });
    }
    return ko;
  }
  throw new Error("Unknown stage type.");
}

/** Builds a new tournament. Throws an Error with a plain message if the setup does not work. */
export function createTournament({ id, name, preset, teamIds, cfg, roster, seed, opts }) {
  const t = {
    id, name, preset, cfg: { ...DEFAULT_CFG[preset], ...(cfg || {}) },
    roster: Object.fromEntries(teamIds.map(i => [i, { ...roster[i] }])),
    teamIds: [...teamIds], seed: seed == null ? Math.floor(Math.random() * 1e9) : seed, counter: 0, stages: [], created: Date.now(),
  };
  if (opts) t.opts = { ...opts };
  if (teamIds.length < 2) throw new Error("Pick at least 2 teams.");
  if (preset === "custom") {
    if (!t.cfg.plan || !t.cfg.plan.length) throw new Error("Add at least one stage to the format.");
    t.plan = JSON.parse(JSON.stringify(t.cfg.plan));
    delete t.cfg.plan;
    for (let i = 0; i < t.plan.length - 1; i++) if (t.plan[i].type === "ko") throw new Error("A knockout stage has to be the last stage.");
    const last = t.plan[t.plan.length - 1];
    if (last.type === "groups" && (last.groups || 0) > 1) throw new Error("A group stage can't be the last stage when it has more than one group. Add a knockout or a final league after it.");
  } else {
    t.plan = planFromPreset(preset, t.cfg);
    if (!t.plan) throw new Error("Unknown tournament type.");
  }
  t.stages.push(buildStage(t, 0, teamIds, {}));
  return t;
}

/* ---------- editing your own league-phase fixtures ---------- */

/** True while the league phase of a Champions League style tournament can still be edited. */
export const canEditMyFixtures = (t, me) => !!t.stages[0] && t.stages[0].kind === "swiss" && !!me && !!t.roster[me] && t.stages.length === 1 && !anyPlayed(t);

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
    avoidCountry: st.avoidCountry != null ? st.avoidCountry : t.cfg.avoidCountry,
    sepKey: st.sepKey || "country",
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
  const rl = st.rules || null, adj = st.adjust || null;
  if (st.kind === "groups") return st.groups.map((g, gi) => ({ name: g.name, rows: computeTable(g.teams, st.fixtures.filter(f => f.group === gi), rl, adj) }));
  return [{ name: null, rows: computeTable(st.teams, st.fixtures, rl, adj) }];
}

/** True when the last stage of the plan exists and is finished. */
export const planDone = t => t.stages.length === planOf(t).length && stageComplete(currentStage(t));

export function champion(t) {
  const st = currentStage(t);
  if (st.type === "ko") return st.champion || null;
  if ((st.kind === "league" || st.kind === "swiss") && planDone(t)) return stageTables(st)[0].rows[0].id;
  if (st.kind === "groups" && planDone(t) && st.groups.length === 1) return stageTables(st)[0].rows[0].id;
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

function awayGoals(tie) {
  let a = 0, b = 0;
  for (const l of tie.legs) { if (l.home === tie.a) b += l.ag; else a += l.ag; }
  return { a, b };
}

/** Call after any edit to a tie. Clears extra time and penalties that no longer apply and sets the winner. */
export function refreshTie(tie) {
  const rules = { ...DEFAULT_TIE_RULES, ...(tie.rules || {}) };
  if (tie.legs.every(legPlayed)) {
    const base = aggregate(tie, false);
    const aw = awayGoals(tie);
    const byAway = rules.away && tie.legs.length === 2 && base.a === base.b && aw.a !== aw.b && !tie.et;
    if (base.a !== base.b || byAway) { tie.et = null; tie.pens = null; tie.coin = null; }
    else {
      if (!rules.et) tie.et = null;
      const tot = aggregate(tie, true);
      if (tot.a !== tot.b) { tie.pens = null; tie.coin = null; }
      if (!rules.pens) tie.pens = null;
      if (rules.pens || rules.fallback !== "coin") tie.coin = null;
    }
  } else { tie.et = null; tie.pens = null; tie.coin = null; }
  const r = resolveTie(tie);
  tie.winner = r.done ? r.winner : null;
  return r;
}

export function simulateTie(t, tie, opt, rng) {
  const O = optsOf(t, opt);
  const R = id => t.roster[id].rating;
  const adv = (h, a) => venueAdv(t, O, h, a, tie.neutral);
  for (const l of tie.legs) {
    if (!legPlayed(l)) {
      const r = playMatch(R(l.home), R(l.away), O, rng, false, adv(l.home, l.away));
      l.hg = r.hg; l.ag = r.ag;
    }
  }
  tie.et = null; tie.pens = null; tie.coin = null;
  const rules = { ...DEFAULT_TIE_RULES, ...(tie.rules || {}) };
  const base = aggregate(tie, false);
  const aw = awayGoals(tie);
  const byAway = rules.away && tie.legs.length === 2 && aw.a !== aw.b;
  if (base.a === base.b && !byAway) {
    const last = tie.legs[tie.legs.length - 1];
    if (rules.et) {
      const r = playExtraTime(R(last.home), R(last.away), O, rng, false, adv(last.home, last.away));
      tie.et = last.home === tie.a ? { a: r.hg, b: r.ag } : { a: r.ag, b: r.hg };
    }
    const lvl = aggregate(tie, true);
    if (lvl.a === lvl.b) {
      if (rules.pens) tie.pens = shootout(R(tie.a), R(tie.b), rng);
      else if (rules.fallback === "coin") tie.coin = rng() < 0.5 ? "a" : "b";
    }
  }
  refreshTie(tie);
}

export function simulateFixture(t, f, opt, rng) {
  const O = optsOf(t, opt);
  const R = id => t.roster[id].rating;
  const r = playMatch(R(f.home), R(f.away), O, rng, false, venueAdv(t, O, f.home, f.away, false));
  f.hg = r.hg; f.ag = r.ag; f.played = true;
}

/** Picks the winner of a tie by hand (walkover, withdrawal, anything not played). */
export function forceWinner(tie, id) {
  if (id !== tie.a && id !== tie.b) throw new Error("That team is not in this tie.");
  tie.forced = id;
  refreshTie(tie);
}
export function clearForced(tie) { delete tie.forced; refreshTie(tie); }

/* ---------- who goes through ---------- */

function groupQualifiers(t, st) {
  const tables = stageTables(st);
  const { advance: adv, extras = [] } = st.zones;
  const seeds = [];
  const cmp = (x, y) => compareRows(x, y, st.rules);
  for (let pos = 1; pos <= adv; pos++) seeds.push(...tables.map(tb => tb.rows[pos - 1]).filter(Boolean).sort(cmp).map(r => r.id));
  const labels = {};
  tables.forEach((tb, gi) => tb.rows.forEach((r, i) => (labels[r.id] = (i + 1) + st.groups[gi].name.replace(/^Group\s+/i, ""))));
  for (const e of extras) seeds.push(...tables.map(tb => tb.rows[e.pos - 1]).filter(Boolean).sort(cmp).slice(0, e.count).map(r => r.id));
  const G = st.groups.length;
  let crossSlots = null;
  if (adv === 2 && !extras.length && G >= 2 && G % 2 === 0 && isPow2(G)) {
    const W = gi => tables[gi].rows[0] && tables[gi].rows[0].id, R2 = gi => tables[gi].rows[1] && tables[gi].rows[1].id;
    const top = [], bottom = [];
    for (let i = 0; i < G; i += 2) { top.push([W(i), R2(i + 1)]); bottom.push([W(i + 1), R2(i)]); }
    // Group pairs go to opposite halves, so A and B only meet again late.
    crossSlots = [...top, ...bottom].flat();
    if (crossSlots.some(x => !x)) crossSlots = null;
  }
  return { seeds, origin: originOf(st), crossSlots, labels };
}

/**
 * The teams that leave stage idx, best first, as they stand now (so it also works as a live preview).
 * A manual list set with setQualifiers wins. Returns { seeds, origin, crossSlots, labels, manual }.
 */
export function qualifiers(t, idx) {
  const st = t.stages[idx];
  const plan = planOf(t);
  const def = plan[idx] || {}, next = plan[idx + 1];
  if (st.kind === "groups") {
    const q = groupQualifiers(t, st);
    if (st.qualOverride && st.qualOverride.length) return { ...q, seeds: [...st.qualOverride], crossSlots: null, manual: true };
    return q;
  }
  const rows = stageTables(st)[0].rows.map(r => r.id);
  const labels = {};
  rows.forEach((id, i) => (labels[id] = "#" + (i + 1)));
  if (st.qualOverride && st.qualOverride.length) return { seeds: [...st.qualOverride], origin: null, crossSlots: null, labels, manual: true };
  const keepAll = next && next.type === "ko" && next.entry === "ucl";
  const take = keepAll ? rows.length : def.take ? Math.min(def.take, rows.length) : rows.length;
  return { seeds: rows.slice(0, take), origin: null, crossSlots: null, labels, manual: false };
}

/** Chooses by hand which teams go through, and in which order (best seed first). */
export function setQualifiers(t, idx, ids) {
  const st = t.stages[idx];
  if (!st || st.type !== "league") throw new Error("Only league and group stages have qualifiers.");
  if (idx !== t.stages.length - 1) throw new Error("Step back to this stage first.");
  const pool = new Set(st.kind === "groups" ? st.groups.flatMap(g => g.teams) : st.teams);
  if (new Set(ids).size !== ids.length) throw new Error("A team is listed twice.");
  if (ids.some(i => !pool.has(i))) throw new Error("That team is not in this stage.");
  if (ids.length < 2) throw new Error("At least 2 teams must go through.");
  st.qualOverride = [...ids];
}
export function clearQualifiers(t, idx) { delete t.stages[idx].qualOverride; }

/** Creates the next stage or round if the current one is finished. Returns true if something was created. */
export function advance(t) {
  const idx = t.stages.length - 1;
  const st = t.stages[idx];
  if (st.type === "ko") return advanceKnockout(st, koCfgOf(t, idx), koCtx(t));
  if (!stageComplete(st)) return false;
  const plan = planOf(t);
  const nextDef = plan[idx + 1];
  if (!nextDef) return false;
  const q = qualifiers(t, idx);
  if (nextDef.type !== "ko" && q.seeds.length < 2) throw new Error("Fewer than 2 teams go through to the next stage.");
  t.stages.push(buildStage(t, idx + 1, q.seeds, q));
  return true;
}

/**
 * Plays matches automatically. Matches that involve myId are left alone unless includeMine is set.
 * untilEnd: keep going through rounds and stages. Otherwise stop after the current round or stage.
 * pause: stop when a stage with a next stage is finished instead of creating the next stage.
 * Returns {simulated, blocked, paused}: blocked means it stopped because matches of your team still need results.
 */
export function runSim(t, { opt, myId = null, includeMine = false, untilEnd = false, pause = false } = {}) {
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
      // pause: stop when a league or group stage is finished, so the qualifiers can be checked or changed by hand.
      if (pause && planOf(t)[t.stages.length]) return { simulated, blocked: false, paused: true };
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
  if (st.type === "ko") {
    if (st.champion) { st.champion = null; return true; }
    if (st.rounds.length > 1) { st.rounds.pop(); return true; }
    if (t.stages.length > 1) { t.stages.pop(); return true; }
    return false;
  }
  if (t.stages.length > 1 && st.fixtures.every(f => !f.played)) { t.stages.pop(); return true; }
  return false;
}

export function anyPlayed(t) {
  return t.stages.some(st => (st.type === "league" ? st.fixtures.some(f => f.played) : st.rounds.some(r => roundTies(r).some(e => e.legs.some(legPlayed) || e.forced))));
}

/* ---------- editing matches, teams and points by hand ---------- */

let xid = 0;
/** Adds a match. In a group stage both teams must be in the same group (group = its index). */
export function addFixture(st, home, away, group = null) {
  if (!home || !away || home === away) throw new Error("Pick two different teams.");
  const pool = st.kind === "groups" ? st.groups[group] && st.groups[group].teams : st.teams;
  if (!pool || !pool.includes(home) || !pool.includes(away)) throw new Error(st.kind === "groups" ? "Both teams must be in that group." : "Both teams must be in this stage.");
  const f = { id: `${st.id}-x${Date.now().toString(36)}${xid++}`, home, away, round: null, group: st.kind === "groups" ? group : null, hg: null, ag: null, played: false, extra: true };
  st.fixtures.push(f);
  return f;
}
export function removeFixture(st, fid) {
  const i = st.fixtures.findIndex(f => f.id === fid);
  if (i < 0) throw new Error("Match not found.");
  st.fixtures.splice(i, 1);
}
export function flipFixture(f) {
  [f.home, f.away] = [f.away, f.home];
  if (f.played) [f.hg, f.ag] = [f.ag, f.hg];
}

/** Rating changes only affect this tournament. */
export function setRating(t, id, rating) {
  if (!t.roster[id]) throw new Error("Team not found.");
  t.roster[id].rating = Math.min(100, Math.max(1, Math.round(+rating) || t.roster[id].rating));
}

/** Bonus or deduction of points in a league or group stage. */
export function setAdjust(st, id, pts) {
  st.adjust = { ...(st.adjust || {}) };
  if (!+pts) delete st.adjust[id]; else st.adjust[id] = +pts;
  if (!Object.keys(st.adjust).length) delete st.adjust;
}

/** Changes the settings of a stage that has not been built yet (for example the knockout rules while the group stage is on). */
export function patchPlanStage(t, idx, patch) {
  const plan = planOf(t);
  if (!plan[idx]) throw new Error("No such stage.");
  // A knockout that already exists keeps its rounds; the change applies to the rounds still to be made.
  if (idx < t.stages.length && t.stages[idx].type !== "ko") throw new Error("This stage already exists. Step back to change how it is built.");
  plan[idx] = { ...plan[idx], ...patch };
}
