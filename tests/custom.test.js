import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32, shuffle } from "../public/js/rng.js";
import { DEFAULT_OPTS, expectedGoals } from "../public/js/sim.js";
import { computeTable, compareRows } from "../public/js/table.js";
import { drawGroups, roundRobin } from "../public/js/fixtures.js";
import { makeTie, resolveTie, seededKnockout, advanceKnockout, setRoundPairings, canEditRound, setRoundSettings, roundTeams, roundOpts, avoidSameOrigin } from "../public/js/bracket.js";
import {
  createTournament, runSim, currentStage, champion, stageTables, refreshTie, simulateTie, forceWinner, clearForced,
  qualifiers, setQualifiers, advance, undoAdvance, addFixture, removeFixture, flipFixture, setRating, setAdjust, venueAdv, planOf, patchPlanStage,
} from "../public/js/tournament.js";
import { finalRankings } from "../public/js/rankings.js";
import { NATIONS, nationalTeams } from "../public/js/nations.js";
import { TEMPLATES, describePlan, defaultStage } from "../public/js/formats.js";

const mk = (n, f = i => ({})) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["t" + i, { name: "Team " + i, rating: 90 - i, country: "C" + (i % 5), ...f(i) }]));
const ids = r => Object.keys(r);
const fx = (home, away, hg, ag) => ({ home, away, hg, ag, played: true });

test("points system and tie-break order can be changed", () => {
  const f = [fx("A", "B", 1, 0), fx("B", "C", 2, 2), fx("C", "A", 0, 0)];
  const std = computeTable(["A", "B", "C"], f);
  assert.equal(std.find(r => r.id === "A").pts, 4);
  const two = computeTable(["A", "B", "C"], f, { pts: { w: 2, d: 1, l: 0 } });
  assert.equal(two.find(r => r.id === "A").pts, 3);
  const bonus = computeTable(["A", "B", "C"], f, { pts: { w: 3, d: 1, l: -1 } });
  assert.equal(bonus.find(r => r.id === "B").pts, 0, "a loss costs a point");
  const adj = computeTable(["A", "B", "C"], f, null, { A: -6 });
  assert.equal(adj[adj.length - 1].id, "A", "points deduction sends A to the bottom");
});

test("head-to-head can come before goal difference", () => {
  // A and B finish level on 6 points. B has the better goal difference, A won the match between them.
  const f = [fx("A", "B", 1, 0), fx("C", "A", 3, 0), fx("A", "D", 1, 0), fx("B", "C", 5, 0), fx("B", "D", 1, 0), fx("C", "D", 1, 1)];
  const byGd = computeTable(["A", "B", "C", "D"], f, { tiebreak: ["pts", "gd", "gf"] });
  const byH2h = computeTable(["A", "B", "C", "D"], f, { tiebreak: ["pts", "h2h", "gd", "gf"] });
  const pts = id => byGd.find(r => r.id === id).pts;
  assert.equal(pts("A"), pts("B"));
  assert.equal(byGd[0].id, "B");
  assert.equal(byH2h[0].id, "A");
  assert.deepEqual(byH2h.map(r => r.pos), [1, 2, 3, 4]);
});

test("away goals rule, no-penalty fallbacks and forced winners", () => {
  const rules = { away: true, et: true, pens: true };
  const tie = makeTie("x", "A", "B", 2, false, rules);
  // legs: B home, A away. 2-2 on aggregate, A scored 2 away, B scored 1 away.
  tie.legs[0].hg = 2; tie.legs[0].ag = 2; // B 2 - 2 A
  tie.legs[1].hg = 0; tie.legs[1].ag = 0; // A 0 - 0 B
  refreshTie(tie);
  assert.equal(tie.winner, "A", "A scored more away goals");
  const noAway = makeTie("y", "A", "B", 2, false, { ...rules, away: false });
  noAway.legs[0].hg = 2; noAway.legs[0].ag = 2; noAway.legs[1].hg = 0; noAway.legs[1].ag = 0;
  assert.equal(refreshTie(noAway).done, false);
  const seed = makeTie("z", "A", "B", 1, false, { et: false, pens: false, fallback: "seed" });
  seed.legs[0].hg = 1; seed.legs[0].ag = 1;
  refreshTie(seed);
  assert.equal(seed.winner, "A", "higher seed goes through when nothing else decides");
  const coin = makeTie("c", "A", "B", 1, false, { et: false, pens: false, fallback: "coin" });
  coin.legs[0].hg = 0; coin.legs[0].ag = 0;
  assert.equal(refreshTie(coin).done, false);
  coin.coin = "b"; refreshTie(coin);
  assert.equal(coin.winner, "B");
  const wo = makeTie("w", "A", "B", 2, false);
  forceWinner(wo, "B");
  assert.equal(wo.winner, "B", "walkover without playing");
  clearForced(wo);
  assert.equal(wo.winner, null);
  assert.throws(() => forceWinner(wo, "Q"), /not in this tie/);
});

test("simulating ties follows the rules (no extra time, no penalties)", () => {
  const roster = mk(8);
  const t = createTournament({ id: "c", name: "C", preset: "cup", teamIds: ids(roster), roster, seed: 4, cfg: { tieRules: { et: false, pens: false, fallback: "seed" }, koLegs: 1 } });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.ok(champion(t));
  for (const r of currentStage(t).rounds) for (const e of r.entries) { assert.equal(e.et, null); assert.equal(e.pens, null); assert.ok(e.winner); }
});

test("the next round can be a fresh random draw or re-seeded best against worst", () => {
  const roster = mk(8);
  const base = { koLegs: 1, finalLegs: 1, thirdPlace: false };
  const run = koDraw => {
    const st = { id: "k", type: "ko", rounds: [], rank: {}, champion: null };
    const cfg = { ...base, koDraw };
    seededKnockout(st, ids(roster), cfg);
    // seeds 1,2,3,4 win in round one except that 8 beats 1 (an upset)
    for (const e of st.rounds[0].entries) { e.winner = e.b === "t7" ? "t7" : e.a; }
    advanceKnockout(st, cfg, { rng: mulberry32(3), shuffle });
    return st.rounds[1].entries.map(e => [e.a, e.b]);
  };
  const reseed = run("reseed");
  // Winners are t7 (the upset), t1, t2, t3 (t0 lost). Best v worst: t1 v t7, t2 v t3.
  assert.deepEqual(reseed.map(p => [...p].sort()), [["t1", "t7"], ["t2", "t3"]]);
  const rnd = run("random");
  assert.equal(new Set(rnd.flat()).size, 4);
});

test("pairings of a round can be edited until a match is played", () => {
  const roster = mk(8);
  const t = createTournament({ id: "c", name: "C", preset: "cup", teamIds: ids(roster), roster, seed: 2 });
  const st = currentStage(t);
  assert.ok(canEditRound(st, 0));
  const teams = roundTeams(st.rounds[0]);
  setRoundPairings(st, 0, [[teams[0], teams[1]], [teams[2], teams[3]], [teams[4], teams[5]], [teams[6], teams[7]]].reverse());
  assert.equal(st.rounds[0].entries.length, 4);
  assert.throws(() => setRoundPairings(st, 0, [[teams[0], teams[0]], [teams[2], teams[3]], [teams[4], teams[5]], [teams[6], teams[7]]]), /itself|exactly once/);
  assert.throws(() => setRoundPairings(st, 0, [[teams[0], teams[1]]]), /Expected 4/);
  setRoundSettings(st, 0, { legs: 2 });
  assert.ok(st.rounds[0].entries.every(e => e.legs.length === 2));
  st.rounds[0].entries[0].legs[0].hg = 1; st.rounds[0].entries[0].legs[0].ag = 0;
  assert.equal(canEditRound(st, 0), false);
  assert.throws(() => setRoundSettings(st, 0, { legs: 1 }), /can't be changed/);
});

test("cross bracket: group winners meet runners-up of the paired group and the pairs are split across halves", () => {
  const roster = mk(16);
  const cfg = { plan: [{ type: "groups", name: "G", groups: 4, meetings: 1, advance: 2, extras: [] }, { type: "ko", entry: "seeded", koLegs: 1, finalLegs: 1, bracket: "cross", thirdPlace: false }] };
  const t = createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, seed: 11, cfg });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true });
  const st0 = t.stages[0], ko = t.stages[1];
  const win = gi => stageTables(st0)[gi].rows[0].id, run = gi => stageTables(st0)[gi].rows[1].id;
  const pairs = ko.rounds[0].entries.map(e => [e.a, e.b].sort().join("-"));
  const want = [[win(0), run(1)], [win(2), run(3)], [win(1), run(0)], [win(3), run(2)]].map(p => p.sort().join("-"));
  assert.deepEqual(pairs, want);
});

test("no first-round rematches of group opponents when avoidable", () => {
  const origin = { a: 0, b: 0, c: 1, d: 1, e: 2, f: 2, g: 3, h: 3 };
  const slots = avoidSameOrigin(["a", "b", "c", "d", "e", "f", "g", "h"], origin);
  for (let i = 0; i < slots.length; i += 2) assert.notEqual(origin[slots[i]], origin[slots[i + 1]]);
  assert.deepEqual([...slots].sort(), ["a", "b", "c", "d", "e", "f", "g", "h"]);
});

test("a custom plan can have two group stages before the knockouts", () => {
  const roster = mk(24);
  const tpl = TEMPLATES.find(x => x.id === "two-groups");
  const t = createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, seed: 6, cfg: { ...tpl.cfg, plan: tpl.plan } });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.deepEqual(t.stages.slice(0, 2).map(s => s.groups.reduce((a, g) => a + g.teams.length, 0)), [24, 12]);
  assert.equal(t.stages[1].groups.length, 4);
  assert.ok(champion(t));
  const rows = finalRankings(t);
  assert.equal(rows.length, 24);
  assert.equal(new Set(rows.map(r => r.id)).size, 24);
  assert.equal(rows[0].id, champion(t));
  // teams knocked out in the first group stage rank below everyone who played the second
  const second = new Set(t.stages[1].groups.flatMap(g => g.teams));
  const lastSecond = Math.max(...rows.filter(r => second.has(r.id)).map(r => r.pos));
  assert.equal(lastSecond, 12);
});

test("league with a cut-off feeds a play-off knockout, and a league as the last stage names the champion", () => {
  const roster = mk(10);
  const tpl = TEMPLATES.find(x => x.id === "playoffs");
  const t = createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, seed: 2, cfg: { plan: tpl.plan } });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true });
  const top4 = stageTables(t.stages[0])[0].rows.slice(0, 4).map(r => r.id);
  assert.deepEqual([...t.stages[1].rounds[0].entries.flatMap(e => [e.a, e.b])].sort(), [...top4].sort());
  const only = createTournament({ id: "y", name: "y", preset: "custom", teamIds: ids(roster), roster, seed: 2, cfg: { plan: [{ type: "league", name: "L", meetings: 3 }] } });
  assert.equal(only.stages[0].fixtures.length, 10 * 9 / 2 * 3);
  runSim(only, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.equal(champion(only), stageTables(only.stages[0])[0].rows[0].id);
  assert.equal(finalRankings(only).length, 10);
});

test("qualifiers can be chosen by hand, and live previews follow the table", () => {
  const roster = mk(8);
  const cfg = { plan: [{ type: "groups", name: "G", groups: 2, meetings: 1, advance: 2 }, { type: "ko", entry: "seeded", koLegs: 1, finalLegs: 1, thirdPlace: false }] };
  const t = createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, seed: 1, cfg });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true });
  const auto = qualifiers(t, 0).seeds;
  assert.equal(auto.length, 4);
  const losers = stageTables(t.stages[0]).map(tb => tb.rows[2].id);
  const chosen = [auto[1], auto[0], losers[0], auto[3]];
  assert.throws(() => setQualifiers(t, 0, [auto[0], auto[1]]), /Step back/, "the knockout already exists");
  assert.ok(undoAdvance(t));
  assert.equal(t.stages.length, 1);
  assert.throws(() => setQualifiers(t, 0, [auto[0], auto[0]]), /twice/);
  assert.throws(() => setQualifiers(t, 0, ["nobody", auto[0]]), /not in this stage/);
  setQualifiers(t, 0, chosen);
  assert.ok(advance(t));
  const used = t.stages[1].rounds[0].entries.flatMap(e => [e.a, e.b]).sort();
  assert.deepEqual(used, [...chosen].sort());
  assert.equal(t.stages[1].rank[chosen[0]], 1, "the order given is the seeding");
});

test("matches can be added, flipped and removed, and ratings and points edited", () => {
  const roster = mk(4);
  const t = createTournament({ id: "x", name: "x", preset: "league", teamIds: ids(roster), roster, seed: 1, cfg: { double: false } });
  const st = t.stages[0];
  assert.equal(st.fixtures.length, 6);
  const f = addFixture(st, "t0", "t1");
  assert.equal(st.fixtures.length, 7);
  assert.throws(() => addFixture(st, "t0", "t0"), /different/);
  assert.throws(() => addFixture(st, "t0", "zz"), /in this stage/);
  const home = f.home;
  flipFixture(f);
  assert.equal(f.away, home);
  removeFixture(st, f.id);
  assert.equal(st.fixtures.length, 6);
  setRating(t, "t3", 150);
  assert.equal(t.roster.t3.rating, 100);
  assert.notEqual(roster.t3.rating, 100, "the saved team is untouched");
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true });
  setAdjust(st, "t0", -100);
  assert.equal(stageTables(st)[0].rows.at(-1).id, "t0");
  setAdjust(st, "t0", 0);
  assert.equal(st.adjust, undefined);
  // groups: both teams must share the group
  const g = createTournament({ id: "g", name: "g", preset: "groups", teamIds: ids(mk(8)), roster: mk(8), seed: 1, cfg: { groups: 2, advance: 1 } });
  const gs = g.stages[0];
  const [a, b] = gs.groups[0].teams, other = gs.groups[1].teams[0];
  assert.ok(addFixture(gs, a, b, 0));
  assert.throws(() => addFixture(gs, a, other, 0), /same group|in that group/);
});

test("meetings: groups can meet 3 times, and hosts keep their edge on neutral ground", () => {
  const roster = mk(8);
  const t = createTournament({ id: "x", name: "x", preset: "groups", teamIds: ids(roster), roster, seed: 3, cfg: { groups: 2, advance: 1, meetings: 3, venue: "neutral", hosts: ["t5"] } });
  assert.equal(t.stages[0].fixtures.length, 2 * 6 * 3);
  const O = { ...DEFAULT_OPTS };
  assert.equal(venueAdv(t, O, "t1", "t2", false), 0, "neutral tournament");
  assert.equal(venueAdv(t, O, "t5", "t2", false), O.homeAdv, "host at home");
  assert.equal(venueAdv(t, O, "t2", "t5", false), -O.homeAdv, "host listed as away team");
  const [h, a] = expectedGoals(70, 70, O, false, -O.homeAdv);
  assert.ok(a > h, "the away listed host is favoured");
  const plain = createTournament({ id: "p", name: "p", preset: "league", teamIds: ids(roster), roster, seed: 3 });
  assert.equal(venueAdv(plain, O, "t1", "t2", false), O.homeAdv);
  assert.equal(venueAdv(plain, O, "t1", "t2", true), 0);
});

test("per-tournament realism overrides change results", () => {
  const roster = mk(8, i => ({ rating: i === 0 ? 100 : 20 }));
  const run = opts => {
    const t = createTournament({ id: "x", name: "x", preset: "league", teamIds: ids(roster), roster, seed: 9, cfg: { double: true }, opts });
    runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
    return stageTables(t.stages[0])[0].rows.reduce((s, r) => s + r.gf, 0);
  };
  assert.ok(run({ baseGoals: 2 }) > run({ baseGoals: 0.8 }));
});

test("group draw: hosts are placed first, snake and random modes are balanced, same-confederation caps hold", () => {
  const roster = {};
  const conf = ["UEFA", "UEFA", "UEFA", "UEFA", "AFC", "CAF", "CAF", "CONMEBOL"];
  for (let i = 0; i < 32; i++) roster["t" + i] = { name: "T" + i, rating: 90 - i, country: "C" + i, confed: conf[i % 8] };
  const all = Object.keys(roster);
  const hosts = ["t10", "t20", "t30"];
  const d = drawGroups(all, roster, 8, mulberry32(4), { hosts, sepKey: "confed", caps: { UEFA: 2 } });
  hosts.forEach((h, i) => assert.ok(d.groups[i].includes(h), "host " + h + " in group " + i));
  assert.ok(d.groups.every(g => g.length === 4));
  for (const g of d.groups) {
    const n = c => g.filter(id => roster[id].confed === c).length;
    assert.ok(n("UEFA") <= 2, "at most 2 from Europe");
  }
  for (const mode of ["snake", "random"]) {
    const r = drawGroups(all, roster, 8, mulberry32(8), { mode, avoidCountry: false });
    assert.ok(r.groups.every(g => g.length === 4), mode + " sizes");
    assert.equal(new Set(r.groups.flat()).size, 32);
  }
  const snake = drawGroups(all, roster, 8, mulberry32(8), { mode: "snake", avoidCountry: false });
  const avg = g => g.reduce((s, id) => s + roster[id].rating, 0) / g.length;
  assert.ok(Math.max(...snake.groups.map(avg)) - Math.min(...snake.groups.map(avg)) < 6, "snake keeps groups level");
});

test("national teams database", () => {
  assert.ok(NATIONS.length >= 60);
  assert.equal(new Set(NATIONS.map(n => n.name)).size, NATIONS.length, "unique names");
  assert.equal(new Set(NATIONS.map(n => n.code)).size, NATIONS.length, "unique codes");
  assert.ok(NATIONS.every(n => n.rating >= 1 && n.rating <= 100 && n.flag && n.confed));
  let k = 0;
  const top = nationalTeams({ top: 10 }, () => "id" + k++);
  assert.equal(top.length, 10);
  assert.ok(top[0].rating >= top[9].rating);
  const afr = nationalTeams({ confeds: ["CAF"] }, () => "i" + k++);
  assert.ok(afr.length >= 10 && afr.every(t => t.confed === "CAF" && t.national));
});

test("every template describes itself without errors and runs to a champion", () => {
  const roster = {};
  for (let i = 0; i < 64; i++) roster["t" + i] = { name: "T" + i, rating: 90 - i, country: "C" + (i % 9), confed: ["UEFA", "CAF", "AFC", "CONMEBOL"][i % 4] };
  for (const tpl of TEMPLATES) {
    const n = tpl.n || 16;
    const d = describePlan(tpl.plan, n, tpl.cfg);
    assert.deepEqual(d.errors, [], tpl.id);
    const teamIds = Object.keys(roster).slice(0, n);
    const t = createTournament({ id: tpl.id, name: tpl.label, preset: "custom", teamIds, roster, seed: 7, cfg: { ...tpl.cfg, plan: tpl.plan } });
    runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
    assert.ok(champion(t), tpl.id + " has a champion");
    assert.equal(finalRankings(t).length, n, tpl.id + " ranks every team");
  }
});

test("plan problems are explained in plain words", () => {
  const bad = describePlan([{ ...defaultStage("groups"), groups: 10, advance: 3 }, defaultStage("ko")], 16);
  assert.ok(bad.errors.some(e => /can't fill/.test(e)), bad.errors.join("|"));
  const adv = describePlan([{ ...defaultStage("groups"), groups: 4, advance: 5 }, defaultStage("ko")], 16);
  assert.ok(adv.errors.some(e => /smallest group/.test(e)));
  const ko = describePlan([defaultStage("ko"), defaultStage("league")], 8);
  assert.ok(ko.errors.some(e => /last stage/.test(e)));
  const roster = mk(16);
  assert.throws(() => createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, cfg: { plan: [defaultStage("ko"), defaultStage("league")] } }), /last stage/);
  assert.throws(() => createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, cfg: { plan: [{ ...defaultStage("groups"), groups: 4, extras: [{ pos: 2, count: 2 }] }, defaultStage("ko")] } }), /below the ones/);
  assert.throws(() => createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, cfg: { plan: [{ ...defaultStage("groups"), groups: 4, advance: 2, extras: [{ pos: 3, count: 9 }] }, defaultStage("ko")] } }), /Only 4 teams/);
  assert.throws(() => createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, cfg: { plan: [] } }), /at least one stage/);
});

test("knockout settings can be changed for a stage that is not built yet", () => {
  const roster = mk(8);
  const cfg = { plan: [{ type: "groups", name: "G", groups: 2, meetings: 1, advance: 2 }, { type: "ko", entry: "seeded", koLegs: 1, finalLegs: 1, thirdPlace: false }] };
  const t = createTournament({ id: "x", name: "x", preset: "custom", teamIds: ids(roster), roster, seed: 1, cfg });
  patchPlanStage(t, 1, { koLegs: 2, thirdPlace: true });
  assert.throws(() => patchPlanStage(t, 0, { groups: 1 }), /already exists/);
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  const ko = t.stages[1];
  assert.equal(ko.rounds[0].entries[0].legs.length, 2);
  assert.ok(ko.rounds.at(-1).third, "third-place playoff was switched on");
});

test("old saved tournaments without a plan still work", () => {
  const roster = mk(8);
  const t = createTournament({ id: "x", name: "x", preset: "groups", teamIds: ids(roster), roster, seed: 1, cfg: { groups: 2, advance: 2 } });
  delete t.plan;
  assert.equal(planOf(t).length, 2);
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.ok(champion(t));
});

test("round options by round size, and neutral venue for every knockout round", () => {
  const o = roundOpts({ koLegs: 2, finalLegs: 1, neutralKO: "all", roundOpts: { 8: { legs: 1 } } }, 8);
  assert.equal(o.legs, 1);
  assert.equal(o.neutral, true);
  assert.equal(roundOpts({ koLegs: 2, finalLegs: 1, neutralFinal: true }, 4).neutral, false);
  assert.equal(roundOpts({ koLegs: 2, finalLegs: 1, neutralFinal: true }, 2).neutral, true);
  assert.equal(roundOpts({ legsBySize: { 16: 2 }, koLegs: 1 }, 16).legs, 2);
});
