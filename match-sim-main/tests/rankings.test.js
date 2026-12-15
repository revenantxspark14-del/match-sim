import test from "node:test";
import assert from "node:assert/strict";
import { createTournament, runSim, currentStage, stageTables, champion, refreshTie, settleChampion } from "../public/js/tournament.js";
import { finalRankings, isFinished } from "../public/js/rankings.js";
import { resolveTie } from "../public/js/bracket.js";
import { tableMatrix, toTSV, HEADER } from "../public/js/export.js";
import { DEFAULT_OPTS } from "../public/js/sim.js";

const mkRoster = n => {
  const roster = {};
  const cs = ["ENG", "ESP", "ITA", "GER", "FRA", "POR", "NED", "TUR", "BEL"];
  for (let i = 0; i < n; i++) roster["t" + i] = { name: "Team " + i, rating: 90 - i, country: cs[i % 9] };
  return roster;
};
const ids = r => Object.keys(r);
const play = t => runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });

function checkComplete(t, rows) {
  const n = t.teamIds.length;
  assert.equal(rows.length, n);
  assert.deepEqual(rows.map(r => r.pos), Array.from({ length: n }, (_, i) => i + 1));
  assert.equal(new Set(rows.map(r => r.id)).size, n, "every team exactly once");
  assert.deepEqual([...rows.map(r => r.id)].sort(), [...t.teamIds].sort());
}

test("nothing is shown while the tournament is still running", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 3 });
  assert.equal(finalRankings(t), null);
  runSim(t, { opt: DEFAULT_OPTS, myId: "t5" });
  assert.equal(finalRankings(t), null);
});

test("36-team UCL: champion, runner-up, third place, then knockout teams, then league order", () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const roster = mkRoster(36);
    const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed });
    play(t);
    assert.ok(isFinished(t));
    const rows = finalRankings(t);
    checkComplete(t, rows);

    const ko = t.stages[1];
    const final = ko.rounds[ko.rounds.length - 1];
    assert.ok(final.third, "third-place playoff exists");
    const fin = final.entries[0];
    assert.equal(rows[0].id, ko.champion);
    assert.equal(rows[0].id, fin.winner);
    assert.equal(rows[1].id, fin.winner === fin.a ? fin.b : fin.a);
    assert.equal(rows[2].id, final.third.winner);
    assert.equal(rows[3].id, final.third.winner === final.third.a ? final.third.b : final.third.a);

    // positions 1-16 are exactly the 16 teams of the round of 16
    const r16 = ko.rounds.find(r => r.name === "Round of 16");
    const r16Teams = new Set(r16.entries.flatMap(e => [e.a, e.b]));
    assert.equal(r16Teams.size, 16);
    assert.deepEqual(new Set(rows.slice(0, 16).map(r => r.id)), r16Teams);

    // positions 5-8 quarter-final losers, 9-16 round of 16 losers, each block by narrowest defeat then league position
    const qf = ko.rounds.find(r => r.name === "Quarter-finals");
    const loserInfo = round => round.entries.map(e => {
      const r = resolveTie(e);
      const loser = e.winner === e.a ? e.b : e.a;
      return { id: loser, margin: loser === e.a ? r.aggA - r.aggB : r.aggB - r.aggA };
    });
    const leaguePos = Object.fromEntries(stageTables(t.stages[0])[0].rows.map(r => [r.id, r.pos]));
    const expectBlock = (round, from) => {
      const exp = loserInfo(round).sort((x, y) => y.margin - x.margin || leaguePos[x.id] - leaguePos[y.id]).map(x => x.id);
      assert.deepEqual(rows.slice(from, from + exp.length).map(r => r.id), exp);
    };
    expectBlock(qf, 4);
    expectBlock(r16, 8);

    // 17-36: untouched league-phase order of the teams that missed the round of 16
    const table = stageTables(t.stages[0])[0].rows;
    const expectedRest = table.filter(r => !r16Teams.has(r.id)).map(r => r.id);
    assert.equal(expectedRest.length, 20);
    assert.deepEqual(rows.slice(16).map(r => r.id), expectedRest);
    // and the league-phase numbers are the original ones
    for (const r of rows.slice(16)) {
      const orig = table.find(x => x.id === r.id);
      assert.deepEqual([r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd, r.pts], [orig.p, orig.w, orig.d, orig.l, orig.gf, orig.ga, orig.gd, orig.pts]);
    }
  }
});

test("the final rankings are the same every time they are read", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 12 });
  play(t);
  const a = finalRankings(t);
  const copy = JSON.parse(JSON.stringify(t)); // as saved and loaded again
  assert.deepEqual(finalRankings(copy), a);
});

test("copy for Sheets uses the same columns and tab format, all 36 teams in order", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 7 });
  play(t);
  const rows = finalRankings(t);
  const tsv = toTSV([{ title: null, matrix: tableMatrix(rows, id => t.roster[id].name) }]);
  const lines = tsv.split("\n");
  assert.equal(lines.length, 37);
  assert.equal(lines[0], HEADER.join("\t"));
  assert.equal(lines[1].split("\t")[0], "1");
  assert.equal(lines[36].split("\t")[0], "36");
  assert.ok(lines.every(l => l.split("\t").length === 10));
  assert.deepEqual(lines.slice(1).map(l => l.split("\t")[1]), rows.map(r => t.roster[r.id].name));
});

test("editing the final updates the rankings", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 21 });
  play(t);
  const before = finalRankings(t);
  const ko = t.stages[1];
  const final = ko.rounds[ko.rounds.length - 1].entries[0];
  const loser = final.winner === final.a ? final.b : final.a;
  // make the old runner-up win 5-0 and name the champion again, as the app does after an edit
  ko.champion = null;
  final.et = null; final.pens = null;
  final.legs[0].hg = loser === final.legs[0].home ? 5 : 0;
  final.legs[0].ag = loser === final.legs[0].home ? 0 : 5;
  refreshTie(final);
  assert.equal(finalRankings(t), null, "not finished until the champion is named again");
  assert.ok(settleChampion(t));
  const after = finalRankings(t);
  checkComplete(t, after);
  assert.equal(after[0].id, loser);
  assert.equal(after[1].id, before[0].id);
});

test("third-place playoff can be switched off; semi-final losers are then ranked by margin", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 5, cfg: { thirdPlace: false } });
  play(t);
  assert.ok(!t.stages[1].rounds.some(r => r.third));
  const rows = finalRankings(t);
  checkComplete(t, rows);
  assert.equal(rows[0].id, champion(t));
});

test("a tournament created before the third-place playoff existed still works", () => {
  const roster = mkRoster(36);
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids(roster), roster, seed: 5 });
  delete t.cfg.thirdPlace;
  play(t);
  checkComplete(t, finalRankings(t));
});

test("groups, cup and league tournaments get a complete ranking too", () => {
  for (const [preset, n, cfg] of [["groups", 16, { groups: 4, advance: 2 }], ["groups", 12, { groups: 3, advance: 1, extra: 1 }], ["cup", 11, {}], ["cup", 4, {}], ["cup", 2, {}], ["cup", 3, {}], ["league", 8, {}]]) {
    const roster = mkRoster(n);
    const t = createTournament({ id: "x", name: preset, preset, teamIds: ids(roster), roster, seed: 9, cfg });
    assert.equal(finalRankings(t), null);
    play(t);
    const rows = finalRankings(t);
    assert.ok(rows, `${preset} ${n} finished`);
    checkComplete(t, rows);
    if (preset === "league") assert.deepEqual(rows.map(r => r.id), stageTables(currentStage(t))[0].rows.map(r => r.id));
    else assert.equal(rows[0].id, champion(t));
  }
});

test("groups: teams that did not qualify stay in group-position order", () => {
  const roster = mkRoster(16);
  const t = createTournament({ id: "x", name: "G", preset: "groups", teamIds: ids(roster), roster, seed: 4, cfg: { groups: 4, advance: 2 } });
  play(t);
  const rows = finalRankings(t);
  const out = rows.slice(8);
  assert.ok(out.every(r => !r.ko));
  const posIn = id => stageTables(t.stages[0]).flatMap(tb => tb.rows).find(r => r.id === id).pos;
  const ps = out.map(r => posIn(r.id));
  assert.deepEqual(ps, [...ps].sort((a, b) => a - b));
});
