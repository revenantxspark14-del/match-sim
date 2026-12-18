import test from "node:test";
import assert from "node:assert/strict";
import { mulberry32 } from "../public/js/rng.js";
import { parseBlocks, parseGroups, findTeam, problems } from "../public/js/customgroups.js";
import { drawGroups } from "../public/js/fixtures.js";
import { createTournament, runSim, currentStage, champion, stageTables } from "../public/js/tournament.js";
import { DEFAULT_OPTS } from "../public/js/sim.js";
import { toCSV, toTSV, toXlsx, tableMatrix, HEADER } from "../public/js/export.js";

const teams = [
  { id: "1", name: "Fenerbahçe", rating: 80, country: "TUR" },
  { id: "2", name: "Real Madrid", rating: 90, country: "ESP" },
  { id: "3", name: "Manchester City", rating: 91, country: "ENG" },
  { id: "4", name: "Inter", rating: 85, country: "ITA" },
  { id: "5", name: "Man United", rating: 78, country: "ENG" },
];

test("pasted names are matched to saved teams, with accents and partial names", () => {
  assert.equal(findTeam("fenerbahce", teams).team.id, "1");
  assert.equal(findTeam("Real Madrid", teams).team.id, "2");
  assert.equal(findTeam("City", teams).team.id, "3");
  assert.ok(findTeam("Man", teams).ambiguous, "Man matches two teams");
  assert.ok(findTeam("Juventus", teams).none);
});

test("groups are read from blank-line blocks, headers and one-line lists", () => {
  const text = "Group A\n1. Fenerbahçe\n- Real Madrid\n\nGroup B: Man City, Inter\n\nJuventus";
  const b = parseBlocks(text);
  assert.deepEqual(b.map(x => x.name), ["Group A", "Group B", null]);
  assert.deepEqual(b[1].names, ["Man City", "Inter"]);
  const r = parseGroups(text, teams);
  assert.deepEqual(r.groups[0].ids, ["1", "2"]);
  assert.deepEqual(r.groups[1].ids, ["3", "4"]);
  assert.deepEqual(r.missing, ["Juventus"]);
  assert.equal(problems(r), 1);
});

test("a duplicate team across groups is reported", () => {
  const r = parseGroups("Inter\nReal Madrid\n\nInter\nFenerbahçe", teams);
  assert.deepEqual(r.duplicates, ["Inter"]);
});

test("one long list can be cut into equal pots in order", () => {
  const r = parseGroups("Fenerbahçe\nReal Madrid\nManchester City\nInter", teams, { splitInto: 2 });
  assert.deepEqual(r.groups.map(g => g.ids), [["1", "2"], ["3", "4"]]);
});

test("group draw falls back to rating pots when Pot numbers are too big for the groups", () => {
  const roster = {};
  for (let i = 0; i < 36; i++) roster["t" + i] = { name: "T" + i, rating: 90 - i, country: "", pot: Math.floor(i / 9) + 1 };
  const d = drawGroups(Object.keys(roster), roster, 4, mulberry32(1));
  assert.equal(d.groups.length, 4);
  assert.ok(d.groups.every(g => g.length === 9));
  assert.ok(d.note.includes("ignored"));
});

test("league phase with 4 pasted pots of 9: every team plays 2 from each pot", () => {
  const roster = {};
  for (let i = 0; i < 36; i++) roster["t" + i] = { name: "T" + i, rating: 90 - i, country: "" };
  const ids = Object.keys(roster);
  const customPots = [0, 1, 2, 3].map(k => ids.slice(k * 9, k * 9 + 9));
  // shuffle the pots so they are not the same as rating order
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids, roster, seed: 4, cfg: { customPots, potNames: ["A", "B", "C", "D"] } });
  const st = currentStage(t);
  assert.equal(st.fixtures.length, 144);
  const potOf = {};
  customPots.forEach((p, i) => p.forEach(id => (potOf[id] = i)));
  for (const id of ids) {
    const opp = st.fixtures.filter(f => f.home === id || f.away === id).map(f => (f.home === id ? f.away : f.home));
    assert.equal(opp.length, 8);
    const per = [0, 0, 0, 0];
    opp.forEach(o => per[potOf[o]]++);
    assert.deepEqual(per, [2, 2, 2, 2]);
  }
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.ok(champion(t));
});

test("pots of different sizes give a clear error", () => {
  const roster = {};
  for (let i = 0; i < 10; i++) roster["t" + i] = { name: "T" + i, rating: 70, country: "" };
  const ids = Object.keys(roster);
  assert.throws(() => createTournament({ id: "x", name: "U", preset: "swiss", teamIds: ids, roster, cfg: { customPots: [ids.slice(0, 4), ids.slice(4, 10)], direct: 2, playoff: false } }), /same number of teams/);
});

test("custom groups of 9 play a round robin and keep their names", () => {
  const roster = {};
  for (let i = 0; i < 18; i++) roster["t" + i] = { name: "T" + i, rating: 70 - i, country: "" };
  const ids = Object.keys(roster);
  const t = createTournament({ id: "g", name: "G", preset: "groups", teamIds: ids, roster, seed: 2, cfg: { drawnGroups: [ids.slice(0, 9), ids.slice(9)], groupNames: ["Alpha", "Beta"], advance: 4, koLegs: 1 } });
  const st = currentStage(t);
  assert.deepEqual(st.groups.map(g => g.name), ["Alpha", "Beta"]);
  assert.equal(st.fixtures.length, 72);
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.equal(stageTables(t.stages[0])[0].rows.length, 9);
  assert.ok(champion(t));
});

test("export: the exact columns, quoting and an Excel file with a valid zip structure", () => {
  const rows = [{ pos: 1, id: "a", p: 8, w: 6, d: 1, l: 1, gf: 20, ga: 7, gd: 13, pts: 19 }];
  const m = tableMatrix(rows, () => 'Real "Madrid", CF');
  assert.deepEqual(m[0], ["Pos", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"]);
  assert.deepEqual(HEADER, m[0]);
  assert.ok(toCSV([{ title: null, matrix: m }]).includes('1,"Real ""Madrid"", CF",8,6,1,1,20,7,13,19'));
  assert.ok(toTSV([{ title: null, matrix: m }]).split("\n")[0] === "Pos\tTeam\tP\tW\tD\tL\tGF\tGA\tGD\tPts");
  const x = toXlsx([{ name: "Group A", matrix: m }]);
  assert.equal(String.fromCharCode(x[0], x[1]), "PK");
  const text = new TextDecoder().decode(x);
  for (const f of ["[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml", "xl/styles.xml"]) assert.ok(text.includes(f), f);
});

/* ---------- editing my own league-phase fixtures ---------- */
import { setMyOpponents, myOpponents, canEditMyFixtures } from "../public/js/tournament.js";

function uclSetup(seed, withCountry = false) {
  const roster = {};
  const cs = ["ENG", "ESP", "ITA", "GER", "FRA", "POR", "NED", "TUR", "BEL"];
  for (let i = 0; i < 36; i++) roster["t" + i] = { name: "T" + i, rating: 90 - i, country: withCountry ? cs[i % 9] : "" };
  const ids = Object.keys(roster);
  const customPots = [0, 1, 2, 3].map(k => ids.slice(k * 9, k * 9 + 9));
  const t = createTournament({ id: "x", name: "UCL", preset: "swiss", teamIds: ids, roster, seed, cfg: { customPots } });
  return { t, ids, customPots };
}
function checkShape(t, ids, customPots) {
  const st = t.stages[0];
  assert.equal(st.fixtures.length, 144);
  const potOf = {};
  customPots.forEach((p, i) => p.forEach(id => (potOf[id] = i)));
  const pairs = new Set();
  for (const id of ids) {
    const home = st.fixtures.filter(f => f.home === id).map(f => f.away);
    const away = st.fixtures.filter(f => f.away === id).map(f => f.home);
    assert.equal(home.length, 4);
    assert.equal(away.length, 4);
    assert.deepEqual(home.map(o => potOf[o]).sort(), [0, 1, 2, 3], "one home game per pot");
    assert.deepEqual(away.map(o => potOf[o]).sort(), [0, 1, 2, 3], "one away game per pot");
  }
  for (const f of st.fixtures) {
    assert.notEqual(f.home, f.away);
    const k = [f.home, f.away].sort().join("|");
    assert.ok(!pairs.has(k), "no pairing twice: " + k);
    pairs.add(k);
  }
}

test("my team's opponents can be chosen; everyone still has a valid 8-game schedule", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { t, ids, customPots } = uclSetup(seed);
    const me = "t20"; // a pot 3 team
    const before = JSON.parse(JSON.stringify(t.stages[0].fixtures));
    // pick: pot 1 -> host t0, visit t1 | pot 2 -> host t10, visit t11 | pot 3 (own) -> host t18, visit t19 | pot 4 -> host t27, visit t35
    const picks = [{ home: "t0", away: "t1" }, { home: "t10", away: "t11" }, { home: "t18", away: "t19" }, { home: "t27", away: "t35" }];
    assert.ok(canEditMyFixtures(t, me));
    setMyOpponents(t, me, picks);
    assert.deepEqual(myOpponents(t, me), picks);
    checkShape(t, ids, customPots);
    // fixtures between pots that don't include my pot (pot 3) are untouched
    const key = f => f.home + ">" + f.away;
    const potOf = id => customPots.findIndex(p => p.includes(id));
    const untouched = f => potOf(f.home) !== 2 && potOf(f.away) !== 2;
    assert.deepEqual(before.filter(untouched).map(key).sort(), t.stages[0].fixtures.filter(untouched).map(key).sort());
  }
});

test("editing works for a team in the first and the last pot, and can be done twice", () => {
  for (const me of ["t3", "t30"]) {
    const { t, ids, customPots } = uclSetup(11);
    const mine = myOpponents(t, me);
    // swap home and away in every pot, then change one opponent
    const swapped = mine.map(k => ({ home: k.away, away: k.home }));
    setMyOpponents(t, me, swapped);
    assert.deepEqual(myOpponents(t, me), swapped);
    checkShape(t, ids, customPots);
    const own = customPots.findIndex(p => p.includes(me));
    const other = (own + 1) % 4;
    const picks = swapped.map(k => ({ ...k }));
    const cand = customPots[other].filter(x => x !== picks[other].home && x !== picks[other].away)[0];
    picks[other].home = cand;
    setMyOpponents(t, me, picks);
    assert.deepEqual(myOpponents(t, me), picks);
    checkShape(t, ids, customPots);
  }
});

test("the whole tournament still plays through after editing my fixtures", () => {
  const { t } = uclSetup(8, true);
  setMyOpponents(t, "t0", myOpponents(t, "t0").map(k => ({ home: k.away, away: k.home })));
  runSim(t, { opt: DEFAULT_OPTS, includeMine: true, untilEnd: true });
  assert.ok(champion(t));
});

test("bad picks give a plain error and change nothing", () => {
  const { t } = uclSetup(6);
  const before = JSON.stringify(t.stages[0].fixtures);
  const good = myOpponents(t, "t5");
  assert.throws(() => setMyOpponents(t, "t5", good.map((k, i) => (i === 1 ? { home: k.home, away: k.home } : k))), /two different opponents/);
  assert.throws(() => setMyOpponents(t, "t5", good.map((k, i) => (i === 1 ? { home: "t0", away: k.away } : k))), /is not in/);
  assert.throws(() => setMyOpponents(t, "t5", good.map((k, i) => (i === 0 ? { home: "t5", away: k.away } : k))), /can't play itself/);
  assert.equal(JSON.stringify(t.stages[0].fixtures), before);
});

test("editing is refused once a match has been played", () => {
  const { t } = uclSetup(9);
  const f = t.stages[0].fixtures[0];
  f.hg = 1; f.ag = 0; f.played = true;
  assert.equal(canEditMyFixtures(t, "t1"), false);
  assert.throws(() => setMyOpponents(t, "t1", myOpponents(t, "t1")), /before any match/);
});

import { myFixtureRows, fixturesTSV, fixturesHTML } from "../public/js/export.js";

test("my fixtures export: only my team, my score first, GP numbered, merged-cell html", () => {
  const roster = { a: { name: "Alpha" }, b: { name: "Beta" }, c: { name: "Gamma" }, d: { name: "Delta" } };
  const t = { roster, stages: [
    { type: "league", fixtures: [
      { home: "a", away: "b", hg: 2, ag: 1, played: true },
      { home: "c", away: "d", hg: 5, ag: 5, played: true },
      { home: "c", away: "a", hg: 3, ag: 0, played: true },
      { home: "a", away: "d", hg: null, ag: null, played: false },
    ] },
    { type: "ko", rounds: [{ entries: [
      { kind: "bye", team: "b" },
      { a: "a", b: "c", legs: [{ home: "a", away: "c", hg: 1, ag: 1 }, { home: "c", away: "a", hg: 1, ag: 1 }], pens: { a: 4, b: 3 } },
    ] }] },
  ] };
  const rows = myFixtureRows(t, "a");
  assert.deepEqual(rows.map(r => [r.gp, r.opp, r.result]), [
    [1, "Beta", "2-1"], [2, "Gamma", "0-3"], [3, "Delta", ""], [4, "Gamma", "1-1"], [5, "Gamma", "1-1 (4-3 pens)"],
  ]);
  assert.equal(fixturesTSV(rows).split("\n")[0], "1\tBeta\t\t2-1\t\t");
  assert.ok(fixturesTSV(rows, true).startsWith("GP\tOpponent\t\tResults"));
  const html = fixturesHTML(rows);
  assert.ok(html.includes('colspan="2"') && html.includes('colspan="3"'));
  assert.ok(html.includes("&quot;2&quot;:&quot;2-1&quot;"), "result is marked as text so Sheets keeps 2-1 and not a date");
});
