import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../public/js/rng.js";
import { DEFAULT_OPTS, playMatch, oddsFor } from "../public/js/sim.js";
import { swissFixtures, splitPots, roundRobin, drawGroups } from "../public/js/fixtures.js";
import { createTournament, runSim, currentStage, champion, stageTables, refreshTie, involves } from "../public/js/tournament.js";
import { resolveTie, makeTie } from "../public/js/bracket.js";

function makeRoster(n, { countries = 0 } = {}) {
  const roster = {};
  for (let i = 0; i < n; i++) {
    roster["t" + i] = { name: "Team " + String(i + 1).padStart(2, "0"), rating: Math.round(90 - (i * 55) / Math.max(1, n - 1)), country: countries ? "C" + (i % countries) : "" };
  }
  return roster;
}
const ids = r => Object.keys(r);

test("match model gives realistic football numbers", () => {
  const rng = mulberry32(1);
  const even = oddsFor(70, 70, DEFAULT_OPTS, rng, 40000);
  assert.ok(even.goals > 2.3 && even.goals < 3.0, "average goals " + even.goals);
  assert.ok(even.home > 0.4 && even.home < 0.5, "home win " + even.home);
  assert.ok(even.draw > 0.22 && even.draw < 0.32, "draw " + even.draw);
  const fav = oddsFor(85, 55, DEFAULT_OPTS, rng, 40000);
  assert.ok(fav.home > 0.65 && fav.home < 0.85, "favourite home win " + fav.home);
  assert.ok(fav.away > 0.03 && fav.away < 0.15, "underdog away win " + fav.away);
  const flat = oddsFor(85, 55, { ...DEFAULT_OPTS, sensitivity: 0.004 }, rng, 40000);
  assert.ok(flat.home < fav.home, "lower sensitivity means more upsets");
});

test("league phase: 36 teams, 4 pots, 8 games each, 144 matches", () => {
  const roster = makeRoster(36);
  const { pots } = splitPots(ids(roster), roster, 4);
  assert.deepEqual(pots.map(p => p.length), [9, 9, 9, 9]);
  const { fixtures } = swissFixtures(pots, roster, mulberry32(7));
  assert.equal(fixtures.length, 144);
  const potOf = {};
  pots.forEach((p, i) => p.forEach(id => (potOf[id] = i)));
  for (const id of ids(roster)) {
    const mine = fixtures.filter(f => f.home === id || f.away === id);
    assert.equal(mine.length, 8, id + " plays 8");
    assert.equal(mine.filter(f => f.home === id).length, 4, id + " 4 home");
    const opp = mine.map(f => (f.home === id ? f.away : f.home));
    assert.equal(new Set(opp).size, 8, id + " 8 different opponents");
    const perPot = [0, 0, 0, 0];
    opp.forEach(o => perPot[potOf[o]]++);
    assert.deepEqual(perPot, [2, 2, 2, 2], id + " 2 per pot");
    assert.ok(!opp.includes(id));
  }
});

test("league phase avoids same country opponents when it can", () => {
  const roster = makeRoster(36, { countries: 12 });
  const { pots } = splitPots(ids(roster), roster, 4);
  const { fixtures, conflicts } = swissFixtures(pots, roster, mulberry32(3));
  assert.equal(conflicts, 0);
  assert.equal(fixtures.filter(f => roster[f.home].country === roster[f.away].country).length, 0);
});

test("manual pot numbers are used when every team has one", () => {
  const roster = makeRoster(12);
  ids(roster).forEach((id, i) => (roster[id].pot = (i % 4) + 1));
  const { pots, manual } = splitPots(ids(roster), roster, 4);
  assert.ok(manual);
  assert.ok(pots[0].every(id => roster[id].pot === 1));
});

test("round robin: everyone meets once per leg, once per matchday", () => {
  for (const n of [6, 7, 10]) {
    const r = ids(makeRoster(n));
    const fx = roundRobin(r, true, mulberry32(5));
    const pairs = n * (n - 1);
    assert.equal(fx.length, pairs);
    const rounds = Math.max(...fx.map(f => f.round));
    for (let k = 1; k <= rounds; k++) {
      const teams = fx.filter(f => f.round === k).flatMap(f => [f.home, f.away]);
      assert.equal(new Set(teams).size, teams.length, "team twice in round " + k);
    }
    const seen = new Set(fx.map(f => f.home + ">" + f.away));
    assert.equal(seen.size, pairs, "each home fixture once");
  }
});

test("group draw: one team per pot in each group, country kept apart", () => {
  const roster = makeRoster(32, { countries: 10 });
  const d = drawGroups(ids(roster), roster, 8, mulberry32(11));
  assert.equal(d.groups.length, 8);
  assert.ok(d.groups.every(g => g.length === 4));
  assert.equal(d.conflicts, 0);
  const potOf = {};
  d.pots.forEach((p, i) => p.forEach(id => (potOf[id] = i)));
  for (const g of d.groups) assert.deepEqual(g.map(id => potOf[id]).sort(), [0, 1, 2, 3]);
  assert.equal(d.steps.length, 32);
});

test("full Champions League style tournament runs to a champion", () => {
  const roster = makeRoster(36, { countries: 12 });
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 42 });
  const st0 = currentStage(t);
  assert.equal(st0.fixtures.length, 144);
  const res = runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.equal(res.blocked, false);
  const ko = currentStage(t);
  assert.equal(ko.type, "ko");
  const table = stageTables(st0)[0].rows;
  assert.equal(table.length, 36);
  assert.ok(table.every(r => r.p === 8));
  assert.equal(table.reduce((s, r) => s + r.gf, 0), table.reduce((s, r) => s + r.ga, 0));
  const top8 = table.slice(0, 8).map(r => r.id);
  const bottom12 = table.slice(24).map(r => r.id);
  const [po, r16, qf, sf, fin] = ko.rounds;
  assert.equal(po.name, "Knockout play-offs");
  assert.equal(po.entries.filter(e => e.kind === "tie").length, 8);
  assert.equal(po.entries.filter(e => e.kind === "bye").length, 8);
  assert.deepEqual(po.entries.filter(e => e.kind === "bye").map(e => e.team).sort(), [...top8].sort());
  const inPlayoff = po.entries.filter(e => e.kind === "tie").flatMap(e => [e.a, e.b]);
  assert.deepEqual([...inPlayoff].sort(), table.slice(8, 24).map(r => r.id).sort());
  for (const e of po.entries.filter(e => e.kind === "tie")) assert.equal(e.legs.length, 2);
  assert.deepEqual([r16, qf, sf, fin].map(r => r.entries.length), [8, 4, 2, 1]);
  assert.equal(fin.entries[0].legs.length, 1);
  assert.ok(fin.entries[0].neutral);
  const played = new Set(ko.rounds.flatMap(r => r.entries.filter(e => e.kind === "tie").flatMap(e => [e.a, e.b])).concat(top8));
  assert.ok(bottom12.every(id => !played.has(id)), "bottom 12 are eliminated");
  assert.ok(champion(t));
  assert.equal(champion(t), ko.champion);
});

test("seeded teams are drawn against a team from the mirrored playoff block", () => {
  const roster = makeRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 9 });
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true });
  const ko = currentStage(t);
  const table = stageTables(t.stages[0])[0].rows.map(r => r.id);
  for (const e of ko.rounds[0].entries.filter(e => e.kind === "tie")) {
    const pa = table.indexOf(e.a) + 1, pb = table.indexOf(e.b) + 1;
    assert.ok(pa >= 9 && pa <= 16, "seeded side is 9-16, got " + pa);
    assert.ok(pb >= 17 && pb <= 24, "unseeded side is 17-24, got " + pb);
  }
});

test("my team's matches are left unplayed until I enter them", () => {
  const roster = makeRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 5 });
  const me = "t20";
  const res = runSim(t, { opt: DEFAULT_OPTS, myId: me, untilEnd: true });
  assert.equal(res.blocked, true);
  const st = currentStage(t);
  const left = st.fixtures.filter(f => !f.played);
  assert.equal(left.length, 8);
  assert.ok(left.every(f => involves(f, me)));
  assert.equal(res.simulated, 144 - 8);
  for (const f of left) { f.hg = 1; f.ag = 1; f.played = true; }
  const res2 = runSim(t, { opt: DEFAULT_OPTS, myId: me, untilEnd: true });
  assert.ok(currentStage(t).type === "ko");
  assert.ok(res2.simulated > 0);
});

test("groups + knockouts, with best third-placed teams filling the bracket", () => {
  const roster = makeRoster(20);
  const t = createTournament({ id: "g", name: "G", preset: "groups", teamIds: ids(roster), roster, seed: 3, cfg: { groups: 5, advance: 2, extra: 2, koLegs: 1 } });
  assert.equal(t.stages[0].groups.length, 5);
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  const ko = currentStage(t);
  assert.ok(champion(t));
  const first = ko.rounds[0];
  assert.equal(first.entries.length, 8);
  assert.equal(first.entries.filter(e => e.kind === "bye").length, 4);
  const teams = new Set(ko.rounds[0].entries.flatMap(e => (e.kind === "bye" ? [e.team] : [e.a, e.b])));
  assert.equal(teams.size, 12);
});

test("cup with byes and a league both finish", () => {
  const roster = makeRoster(11);
  const cup = createTournament({ id: "c", name: "C", preset: "cup", teamIds: ids(roster), roster, seed: 8 });
  assert.equal(currentStage(cup).rounds[0].entries.filter(e => e.kind === "bye").length, 5);
  runSim(cup, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.ok(champion(cup));
  const lg = createTournament({ id: "l", name: "L", preset: "league", teamIds: ids(makeRoster(6)), roster: makeRoster(6), seed: 2 });
  assert.equal(currentStage(lg).fixtures.length, 30);
  runSim(lg, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.equal(champion(lg), stageTables(currentStage(lg))[0].rows[0].id);
});

test("tie decided on aggregate, then extra time, then penalties", () => {
  const tie = makeTie("x", "A", "B", 2, false);
  tie.legs[0].hg = 1; tie.legs[0].ag = 2; // B home 1 - A away 2 -> A leads 2-1
  assert.equal(refreshTie(tie).done, false);
  tie.legs[1].hg = 0; tie.legs[1].ag = 1; // A home 0 - B away 1 -> aggregate 2-2
  assert.equal(refreshTie(tie).done, false);
  assert.equal(tie.winner, null);
  tie.pens = { a: 3, b: 4 };
  refreshTie(tie);
  assert.equal(tie.winner, "B");
  tie.legs[1].hg = 3; // change result so A wins on aggregate
  refreshTie(tie);
  assert.equal(tie.winner, "A");
  assert.equal(tie.pens, null, "penalties cleared once no longer needed");
  tie.legs[1].hg = 0; tie.et = { a: 1, b: 0 };
  refreshTie(tie);
  assert.equal(tie.winner, "A");
});

test("same seed gives the same tournament", () => {
  const roster = makeRoster(36);
  const mk = () => createTournament({ id: "x", name: "U", preset: "swiss", teamIds: ids(roster), roster, seed: 77 });
  const a = mk(), b = mk();
  assert.deepEqual(a.stages[0].fixtures, b.stages[0].fixtures);
  runSim(a, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  runSim(b, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.equal(champion(a), champion(b));
});

test("bad setups give plain errors", () => {
  const roster = makeRoster(35);
  assert.throws(() => createTournament({ id: "x", name: "U", preset: "swiss", teamIds: ids(roster), roster }), /split evenly/);
  const r2 = makeRoster(12);
  assert.throws(() => createTournament({ id: "x", name: "U", preset: "swiss", teamIds: ids(r2), roster: r2 }), /play-off needs/);
});
