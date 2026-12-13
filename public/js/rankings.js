// Final tournament rankings: one definitive order of every team once a tournament has ended.
//
//   1. Champion, 2. runner-up, 3. third-place playoff winner, 4. its loser.
//   Then the rest of the teams that reached the knockout rounds, by how late they went out and how narrowly.
//   Then every team that never reached the knockout rounds, in their original league-phase order.
//
// The numbers in each row (P W D L GF GA GD Pts) are the team's league-phase record (group record for group
// tournaments, knockout legs for a cup). Nothing here changes the league tables or their sorting.

import { computeTable, compareRows } from "./table.js";
import { resolveTie, legPlayed } from "./bracket.js";
import { stageTables, stageComplete } from "./tournament.js";

/** True once the tournament has officially ended (champion named, third-place playoff included, or league finished). */
export function isFinished(t) {
  const last = t.stages[t.stages.length - 1];
  if (last.type === "ko") return !!last.champion;
  return t.preset === "league" && stageComplete(last);
}

const blankRow = id => ({ id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 });

/** League-phase record per team and the original order (0 = best) used for tiebreaks and for non-qualifiers. */
function baseline(t) {
  const first = t.stages[0];
  const stats = new Map();
  const order = new Map();
  if (first.type === "league") {
    let rows;
    if (first.kind === "groups") {
      // Group position first, then the same comparison the app uses for the best runners-up.
      rows = stageTables(first).flatMap(tb => tb.rows).sort((x, y) => x.pos - y.pos || compareRows(x, y));
    } else rows = stageTables(first)[0].rows;
    rows.forEach((r, i) => { stats.set(r.id, r); order.set(r.id, i); });
  } else {
    // Knockout cup: no league phase, so the record is made from the knockout legs.
    const fx = [];
    for (const round of first.rounds) {
      for (const e of [...round.entries.filter(x => x.kind === "tie"), ...(round.third ? [round.third] : [])]) {
        for (const l of e.legs) if (legPlayed(l)) fx.push({ home: l.home, away: l.away, hg: l.hg, ag: l.ag, played: true });
      }
    }
    computeTable(t.teamIds, fx).forEach(r => stats.set(r.id, r));
    t.teamIds.forEach(id => order.set(id, (first.rank && first.rank[id] ? first.rank[id] : 1e9) - 1));
  }
  return { stats, order };
}

/**
 * finalRankings(t) -> null while the tournament is still going, otherwise
 * [{ pos, id, p, w, d, l, gf, ga, gd, pts, finish, ko }] with every team exactly once, pos 1..N.
 * It is calculated from the saved results each time, so it is always the same for the same results
 * and follows any result that is edited later.
 */
export function finalRankings(t) {
  if (!isFinished(t)) return null;
  const { stats, order } = baseline(t);
  const ko = t.stages.find(s => s.type === "ko");
  const ord = id => (order.has(id) ? order.get(id) : 1e9);

  const top = []; // [{ id, finish }] in final order
  const inMain = new Set(); // teams that reached the knockout rounds proper (not only the play-off round)
  const lostPlayoff = new Set();
  let eliminated = []; // { id, ri, margin, finish }

  if (ko) {
    const last = ko.rounds.length - 1;
    let runnerUp = null, third = null, fourth = null;
    ko.rounds.forEach((round, ri) => {
      for (const e of round.entries) {
        if (e.kind === "bye") { if (!round.playoff) inMain.add(e.team); continue; }
        const r = resolveTie(e);
        const winner = e.winner || (r.done ? r.winner : null);
        if (round.playoff) {
          if (winner) lostPlayoff.add(winner === e.a ? e.b : e.a);
          continue;
        }
        inMain.add(e.a); inMain.add(e.b);
        if (!winner) continue;
        const loser = winner === e.a ? e.b : e.a;
        // How heavy the defeat was: aggregate goal difference from the loser's side (0 = level, decided by penalties).
        const margin = r.done ? (loser === e.a ? r.aggA - r.aggB : r.aggB - r.aggA) : 0;
        if (ri === last && round.entries.length === 1) runnerUp = loser;
        else eliminated.push({ id: loser, ri, margin, finish: round.name });
      }
      if (round.third && round.third.winner) {
        const tw = round.third.winner;
        third = tw;
        fourth = tw === round.third.a ? round.third.b : round.third.a;
      }
    });
    if (ko.champion) top.push({ id: ko.champion, finish: "Champion" });
    if (runnerUp) top.push({ id: runnerUp, finish: "Runner-up" });
    if (third) top.push({ id: third, finish: "Third place" });
    if (fourth) top.push({ id: fourth, finish: "Fourth place" });
    const taken = new Set(top.map(x => x.id));
    // Later exit first, then the narrower defeat, then the original league-phase position.
    eliminated = eliminated.filter(x => !taken.has(x.id)).sort((x, y) => y.ri - x.ri || y.margin - x.margin || ord(x.id) - ord(y.id) || (x.id < y.id ? -1 : 1));
    top.push(...eliminated);
  }

  const rest = t.teamIds.filter(id => !top.some(x => x.id === id)).sort((x, y) => ord(x) - ord(y) || (x < y ? -1 : 1));
  const baseLabel = t.preset === "groups" ? "Group stage" : t.preset === "swiss" ? "League phase" : "";
  const list = [...top, ...rest.map(id => ({ id, finish: lostPlayoff.has(id) ? "Knockout play-offs" : baseLabel }))];

  // Safety net: every team exactly once, no gaps in the positions.
  const seen = new Set();
  const out = [];
  for (const x of list) {
    if (seen.has(x.id) || !t.roster[x.id]) continue;
    seen.add(x.id);
    out.push(x);
  }
  for (const id of t.teamIds) if (!seen.has(id)) { seen.add(id); out.push({ id, finish: baseLabel }); }

  return out.map((x, i) => ({ ...(stats.get(x.id) || blankRow(x.id)), pos: i + 1, finish: x.finish, ko: inMain.has(x.id) }));
}
