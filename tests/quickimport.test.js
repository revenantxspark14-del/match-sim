import test from "node:test";
import assert from "node:assert";
import { parseImport, applyImport } from "../public/js/quickimport.js";

// Even-numbered matches are away games.
const make = n => {
  const roster = { me: { name: "Man City" } }, fixtures = [];
  for (let i = 1; i <= n; i++) {
    roster["o" + i] = { name: "Club " + i };
    fixtures.push({ id: "f" + i, home: i % 2 ? "me" : "o" + i, away: i % 2 ? "o" + i : "me", hg: null, ag: null, played: false });
  }
  return { roster, stages: [{ type: "league", fixtures }] };
};

test("1, 20 and 100 results in reverse order, with away conversion", () => {
  for (const n of [1, 20, 100]) {
    const t = make(n), text = Array.from({ length: n }, (_, i) => `${n - i} club ${n - i} FC 3-1`).join("\n\n");
    const r = applyImport(t, "me", text);
    assert.equal(r.imported, n);
    assert.equal(r.record.w, n);
    assert.equal(r.remaining, 0);
    if (n > 1) assert.deepEqual([r.t.stages[0].fixtures[1].hg, r.t.stages[0].fixtures[1].ag], [1, 3]);
    assert.equal(t.stages[0].fixtures[0].played, false);
    assert.equal(applyImport(r.t, "me", text).imported, 0);
  }
});

test("draws, losses, bad lines, duplicates and overwrite", () => {
  const t = make(4), text = "1 Club 1 2-2\n2 Club 2 0-1\n2 Club 2 5-0\n9 Club 9 1-0\n3 Club 4 1-0\n4 Club 4 x-1\n4 Club 4 -1-0";
  assert.deepEqual(parseImport(t, "me", text).map(r => r.status), ["valid", "valid", "duplicate", "invalid", "mismatch", "invalid", "invalid"]);
  const r = applyImport(t, "me", text);
  assert.deepEqual([r.imported, r.record.d, r.record.l], [2, 1, 1]);
  assert.equal(applyImport(r.t, "me", "1 Club 1 4-0").imported, 0);
  const o = applyImport(r.t, "me", "1 Club 1 4-0\n3 Club 3 1-0", new Set([1]));
  assert.deepEqual([o.imported, o.overwritten, o.record.p], [2, 1, 3]);
});
