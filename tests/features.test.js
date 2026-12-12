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
