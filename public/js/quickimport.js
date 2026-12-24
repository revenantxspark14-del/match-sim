import { refreshTie, settleChampion } from "./tournament.js";

/** My matches in the same order as the "GP" column of the fixtures export. m is the stored record itself. */
export function mySchedule(t, me) {
  const out = [];
  const add = (m, si, ri, tie) => out.push({ gp: out.length + 1, m, si, ri, tie, home: m.home === me,
    opp: m.home === me ? m.away : m.home, played: tie ? m.hg != null && m.ag != null : !!m.played });
  t.stages.forEach((st, si) => {
    if (st.type === "league") st.fixtures.forEach(f => (f.home === me || f.away === me) && add(f, si));
    else st.rounds.forEach((r, ri) => [...r.entries.filter(e => e.kind !== "bye"), ...(r.third ? [r.third] : [])]
      .forEach(tie => (tie.a === me || tie.b === me) && tie.legs.forEach(l => add(l, si, ri, tie))));
  });
  return out;
}

const ALIASES = [["manchester city", "man city"], ["manchester united", "man united", "man utd"], ["tottenham hotspur", "tottenham", "spurs"],
  ["paris saint germain", "paris st germain", "psg"], ["inter milan", "internazionale", "inter"], ["wolverhampton wanderers", "wolves"]];
const plain = s => String(s).trim().replace(/\s+/g, " ").toLowerCase();
export function clubKey(s) {
  const k = plain(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/[.'’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(fc|afc|cf) | (fc|afc|cf)$/g, "");
  return (ALIASES.find(a => a.includes(k)) || [k])[0];
}

const view = (s, hg, ag) => (s.home ? hg + "-" + ag : ag + "-" + hg);

/** Reads the text and checks every line. Changes nothing. status: valid | invalid | duplicate | done | mismatch */
export function parseImport(t, me, text) {
  const list = mySchedule(t, me), seen = new Set(), name = id => t.roster[id]?.name || "?";
  return String(text).split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const x = line.match(/^(\d+)\s+(.+?)\s+(\d{1,2})\s*[-–—]\s*(\d{1,2})$/);
    const row = { line, status: "invalid" };
    if (!x || /[-–—]$/.test(x[2])) return { ...row, note: "Use: number, opponent, score (1 Arsenal 3-0)" };
    const gp = +x[1], mine = +x[3], theirs = +x[4], s = list[gp - 1];
    Object.assign(row, { gp, opp: x[2], mine, theirs, score: mine + "-" + theirs });
    if (!s) return { ...row, note: `No match ${gp}; your schedule has ${list.length}` };
    const want = name(s.opp), typed = plain(x[2]);
    const otherClub = typed !== plain(want) && Object.keys(t.roster).some(id => id !== s.opp && plain(name(id)) === typed);
    if (otherClub || clubKey(x[2]) !== clubKey(want)) return { ...row, status: "mismatch", note: `Match ${gp} is against ${want}` };
    if (seen.has(gp)) return { ...row, status: "duplicate", note: "Number repeated; the first line is used" };
    seen.add(gp);
    const locked = s.si < t.stages.length - 1 || (s.tie && s.ri < t.stages[s.si].rounds.length - 1);
    const hg = s.home ? mine : theirs, ag = s.home ? theirs : mine;
    if (!s.played) return locked ? { ...row, note: "Later rounds are already drawn; edit this one by hand" } : { ...row, status: "valid", hg, ag };
    const old = view(s, s.m.hg, s.m.ag);
    if (old === row.score) return { ...row, status: "done", note: "Already saved with this score" };
    if (locked) return { ...row, status: "done", note: `Saved ${old}; locked because later rounds depend on it` };
    return { ...row, status: "done", canOverwrite: true, hg, ag, note: `Saved ${old}, new ${row.score}` };
  });
}

/** Applies the rows to a copy, so the original is untouched if anything fails. overwrite = fixture numbers the user ticked. */
export function applyImport(t, me, text, overwrite = new Set()) {
  const copy = structuredClone(t), rows = parseImport(copy, me, text), list = mySchedule(copy, me);
  const res = { imported: 0, overwritten: 0, level: false };
  const ties = new Set();
  for (const r of rows) {
    const over = r.canOverwrite && overwrite.has(r.gp);
    if (r.status !== "valid" && !over) continue;
    const s = list[r.gp - 1];
    s.m.hg = r.hg; s.m.ag = r.ag;
    if (s.tie) ties.add(s.tie); else s.m.played = true;
    if (s.tie) copy.stages[s.si].champion = null;
    res.imported++; if (over) res.overwritten++;
  }
  ties.forEach(tie => { refreshTie(tie); if (!tie.winner && tie.legs.every(l => l.hg != null)) res.level = true; });
  if (ties.size) settleChampion(copy);
  const after = mySchedule(copy, me), done = after.filter(s => s.played);
  const rec = { p: done.length, w: 0, d: 0, l: 0, gf: 0, ga: 0, cs: 0 };
  for (const s of done) {
    const [f, a] = view(s, s.m.hg, s.m.ag).split("-").map(Number);
    rec.gf += f; rec.ga += a; if (!a) rec.cs++;
    rec[f > a ? "w" : f < a ? "l" : "d"]++;
  }
  return { ...res, t: copy, record: rec, remaining: after.length - done.length,
    duplicates: rows.filter(r => r.status === "duplicate").length,
    invalid: rows.filter(r => r.status === "invalid" || r.status === "mismatch").length,
    skippedDone: rows.filter(r => r.status === "done").length - res.overwritten };
}
