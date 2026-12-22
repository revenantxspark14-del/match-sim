import test from "node:test";
import assert from "node:assert/strict";
import { simulate, totals, parseOpponents } from "../public/js/matchsim.js";
import { mulberry32 } from "../public/js/rng.js";

const opps = parseOpponents(Array.from({ length: 19 }, (_, i) => `T${i}, ${50 + i * 2}`).join("\n"));
test("targets are exact", () => {
  for (const [gf, ga, w, d, l] of [[352, 25, 35, 2, 1], [95, 30, 28, 6, 4], [10, 60, 0, 8, 30], [38, 0, 38, 0, 0], [20, 20, 0, 38, 0]]) {
    for (let s = 1; s <= 20; s++) {
      const x = { n: 38, gf, ga, w, d, l };
      const res = simulate(x, opps, mulberry32(s));
      assert.deepEqual(res.errors, []);
      const { cs, ...t } = totals(res.rows);
      assert.deepEqual(t, x);
      assert.equal(new Set(res.rows.map(r => r.opp)).size, 19);
    }
  }
});
test("impossible inputs are refused", () => {
  assert.ok(simulate({ n: 38, gf: 10, ga: 5, w: 35, d: 2, l: 1 }, opps, mulberry32(1)).errors.length);
});

test("clean sheets are exact", () => {
  for (const [gf, ga, w, d, l, cs] of [[95, 30, 28, 6, 4, 18], [95, 30, 28, 6, 4, 8], [38, 0, 38, 0, 0, 38], [76, 38, 38, 0, 0, 0], [10, 30, 0, 20, 18, 12]]) {
    for (let s = 1; s <= 20; s++) {
      const x = { n: 38, gf, ga, w, d, l, cs };
      const res = simulate(x, opps, mulberry32(s));
      assert.deepEqual(res.errors, []);
      assert.deepEqual(totals(res.rows), x);
    }
  }
  assert.ok(simulate({ n: 38, gf: 95, ga: 2, w: 28, d: 6, l: 4, cs: 0 }, opps, mulberry32(1)).errors.length);
});
