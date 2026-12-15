import { computeTable, compareRows } from "./table.js";
import { resolveTie, legPlayed } from "./bracket.js";
import { stageTables, planDone } from "./tournament.js";

/** True once the tournament has officially ended (champion named, third-place playoff included, or the last league finished). */
export function isFinished(t) {
  const last = t.stages[t.stages.length - 1];
  if (last.type === "ko") return !!last.champion;
  return planDone(t);
}

const blankRow = id => ({ id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 });

/** Order of the teams of a league or group stage, best first. Groups: by position, then the same comparison as for best runners-up. */
function stageOrder(st) {
  if (st.kind === "groups") return stageTables(st).flatMap(tb => tb.rows).sort((x, y) => x.pos - y.pos || compareRows(x, y, st.rules)).map(r => r.id);
  return stageTables(st)[0].rows.map(r => r.id);
}

/** Record of each team in the first stage (P W D L GF GA GD Pts). A knockout cup uses its knockout legs. */
function baseline(t) {
  const first = t.stages[0];
  const stats = new Map();
  if (first.type === "league") {
    const rows = first.kind === "groups" ? stageTables(first).flatMap(tb => tb.rows) : stageTables(first)[0].rows;
    rows.forEach(r => stats.set(r.id, r));
  } else {
    const fx = [];
    for (const round of first.rounds) {
      for (const e of [...round.entries.filter(x => x.kind === "tie"), ...(round.third ? [round.third] : [])]) {
        for (const l of e.legs) if (legPlayed(l)) fx.push({ home: l.home, away: l.away, hg: l.hg, ag: l.ag, played: true });
      }
    }
    computeTable(t.teamIds, fx).forEach(r => stats.set(r.id, r));
  }
  return stats;
}

/**
 * finalRankings(t) -> null while the tournament is still going, otherwise
 * [{ pos, id, p, w, d, l, gf, ga, gd, pts, finish, ko }] with every team exactly once, pos 1..N.
 * It is calculated from the saved results each time, so it is always the same for the same results
 * and follows any result that is edited later.
 * Order: the last stage first (champion, runner-up, third place, fourth place, then knockout exits by round and
 * narrowness of the defeat, or the final table of a league). Teams that left earlier stages follow, latest stage first,
 * each in the order of that stage's table.
 */
export function finalRankings(t) {
  if (!isFinished(t)) return null;
  const stats = baseline(t);
  const out = [];
  const seen = new Set();
  const push = (id, finish, ord) => { if (seen.has(id) || !t.roster[id]) return; seen.add(id); out.push({ id, finish, ord }); };
  const inMain = new Set();
  const lostPlayoff = new Set();
  const lastIdx = t.stages.length - 1;
  // Position of every team in the table of the earliest league stage, used to split knockout exits that are otherwise level.
  const firstLeague = t.stages.find(s => s.type === "league");
  const baseOrder = new Map();
  if (firstLeague) stageOrder(firstLeague).forEach((id, i) => baseOrder.set(id, i));
  else {
    const f = t.stages[0];
    t.teamIds.forEach(id => baseOrder.set(id, (f.rank && f.rank[id] ? f.rank[id] : 1e9) - 1));
  }
  const ord = id => (baseOrder.has(id) ? baseOrder.get(id) : 1e9);

  for (let si = lastIdx; si >= 0; si--) {
    const st = t.stages[si];
    if (st.type === "ko") {
      let eliminated = [];
      let runnerUp = null, third = null, fourth = null;
      const last = st.rounds.length - 1;
      st.rounds.forEach((round, ri) => {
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
          const margin = r.done && !r.forced ? (loser === e.a ? r.aggA - r.aggB : r.aggB - r.aggA) : 0;
          if (ri === last && round.entries.length === 1) runnerUp = loser;
          else eliminated.push({ id: loser, ri, margin, finish: round.name });
        }
        if (round.third && round.third.winner) {
          const tw = round.third.winner;
          third = tw;
          fourth = tw === round.third.a ? round.third.b : round.third.a;
        }
      });
      if (st.champion) push(st.champion, "Champion");
      if (runnerUp) push(runnerUp, "Runner-up");
      if (third) push(third, "Third place");
      if (fourth) push(fourth, "Fourth place");
      // Later exit first, then the narrower defeat, then the original league-phase position.
      eliminated = eliminated.filter(x => !seen.has(x.id)).sort((x, y) => y.ri - x.ri || y.margin - x.margin || ord(x.id) - ord(y.id) || (x.id < y.id ? -1 : 1));
      eliminated.forEach(x => push(x.id, x.finish));
    } else {
      const only = t.stages.length === 1 && st.kind === "league";
      const rest = stageOrder(st).filter(id => !seen.has(id));
      // Teams level on the earlier rule (they left the same stage) keep that stage's table order.
      rest.forEach(id => push(id, lostPlayoff.has(id) ? "Knockout play-offs" : only ? "" : st.name));
    }
  }
  for (const id of t.teamIds) push(id, "");
  return out.map((x, i) => ({ ...(stats.get(x.id) || blankRow(x.id)), pos: i + 1, finish: x.finish, ko: inMain.has(x.id) }));
}
