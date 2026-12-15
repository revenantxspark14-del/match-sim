// Tournament formats: stage building blocks, ready-made templates, and a plain-language check of a plan.
import { nextPow2, roundName, isPow2, roundOpts } from "./bracket.js";

export const STAGE_TYPES = {
  groups: "Groups (several small round robins)",
  league: "League (one table)",
  swiss: "League phase with pots (Champions League style)",
  ko: "Knockout",
};

export function defaultStage(type) {
  if (type === "groups") return { type, name: "Group stage", groups: 4, meetings: 1, advance: 2, extras: [], drawMode: "pots" };
  if (type === "league") return { type, name: "League", meetings: 2, take: 0 };
  if (type === "swiss") return { type, name: "League phase", pots: 4, take: 0 };
  return { type: "ko", name: "Knockouts", entry: "seeded", koLegs: 1, finalLegs: 1, thirdPlace: true, neutralKO: "final", bracket: "standard", koDraw: "bracket", direct: 8, playoff: true, playoffLegs: 2 };
}

const NATIONAL = { venue: "neutral", sepKey: "confed", sepCaps: { UEFA: 2 }, avoidCountry: true };
const ko1 = { type: "ko", name: "Knockouts", entry: "seeded", koLegs: 1, finalLegs: 1, thirdPlace: true, neutralKO: "all", bracket: "standard", koDraw: "bracket", avoidSameGroup: true };

export const TEMPLATES = [
  { id: "wc48", group: "National teams", label: "World Cup 2026 style (48 teams)", n: 48,
    blurb: "12 groups of 4. The top 2 and the 8 best third-placed teams reach a round of 32, then single matches.",
    cfg: NATIONAL, plan: [{ type: "groups", name: "Group stage", groups: 12, meetings: 1, advance: 2, extras: [{ pos: 3, count: 8 }], drawMode: "pots" }, { ...ko1 }] },
  { id: "wc32", group: "National teams", label: "World Cup classic (32 teams)", n: 32,
    blurb: "8 groups of 4, top 2 go through. Group winners meet runners-up of the paired group.",
    cfg: NATIONAL, plan: [{ type: "groups", name: "Group stage", groups: 8, meetings: 1, advance: 2, extras: [], drawMode: "pots" }, { ...ko1, bracket: "cross" }] },
  { id: "euro24", group: "National teams", label: "Euros / Africa Cup style (24 teams)", n: 24,
    blurb: "6 groups of 4. The top 2 and the 4 best third-placed teams reach a round of 16.",
    cfg: NATIONAL, plan: [{ type: "groups", name: "Group stage", groups: 6, meetings: 1, advance: 2, extras: [{ pos: 3, count: 4 }], drawMode: "pots" }, { ...ko1 }] },
  { id: "copa16", group: "National teams", label: "Copa América style (16 teams)", n: 16,
    blurb: "4 groups of 4, top 2 go through to the quarter-finals.",
    cfg: NATIONAL, plan: [{ type: "groups", name: "Group stage", groups: 4, meetings: 1, advance: 2, extras: [], drawMode: "pots" }, { ...ko1, bracket: "cross" }] },
  { id: "two-groups", group: "National teams", label: "Two group stages (24 teams)", n: 24,
    blurb: "6 groups of 4, then the top 2 of each play 4 groups of 3. The 4 group winners play semi-finals and a final.",
    cfg: NATIONAL, plan: [{ type: "groups", name: "First group stage", groups: 6, meetings: 1, advance: 2, extras: [], drawMode: "pots" }, { type: "groups", name: "Second group stage", groups: 4, meetings: 1, advance: 1, extras: [], drawMode: "snake" }, { ...ko1 }] },
  { id: "ucl36", group: "Clubs", label: "Champions League (36 teams)", n: 36,
    blurb: "One league phase of 8 games each, a knockout play-off for places 9 to 24, then two-legged rounds and a one-off final.",
    cfg: {}, plan: [{ type: "swiss", name: "League phase", pots: 4 }, { type: "ko", name: "Knockouts", entry: "ucl", direct: 8, playoff: true, playoffLegs: 2, koLegs: 2, finalLegs: 1, neutralKO: "final", thirdPlace: false, avoidSameGroup: true }] },
  { id: "ucl32", group: "Clubs", label: "Classic Champions League (32 teams)", n: 32,
    blurb: "8 groups of 4, home and away. Two-legged knockouts with a fresh draw every round and a one-off final.",
    cfg: {}, plan: [{ type: "groups", name: "Group stage", groups: 8, meetings: 2, advance: 2, extras: [], drawMode: "pots" }, { type: "ko", name: "Knockouts", entry: "seeded", koLegs: 2, finalLegs: 1, thirdPlace: false, neutralKO: "final", bracket: "random", koDraw: "random", avoidSameGroup: true }] },
  { id: "awaygoals", group: "Clubs", label: "Away-goals cup era (32 teams)", n: 32,
    blurb: "8 groups of 4, then two-legged ties where away goals break a level aggregate before extra time.",
    cfg: {}, plan: [{ type: "groups", name: "Group stage", groups: 8, meetings: 2, advance: 2, extras: [], drawMode: "pots" }, { type: "ko", name: "Knockouts", entry: "seeded", koLegs: 2, finalLegs: 2, thirdPlace: false, neutralKO: "none", bracket: "random", koDraw: "random", avoidSameGroup: true, tieRules: { away: true, et: true, pens: true } }] },
  { id: "league20", group: "Clubs", label: "League, home and away (20 teams)", n: 20,
    blurb: "Everyone plays everyone twice. The table decides the champion.", cfg: {}, plan: [{ type: "league", name: "League", meetings: 2, take: 0 }] },
  { id: "playoffs", group: "Clubs", label: "League + top 4 play-offs (10 teams)", n: 10,
    blurb: "A home and away league. The top 4 play semi-finals (two legs) and a one-off final.",
    cfg: {}, plan: [{ type: "league", name: "League", meetings: 2, take: 4 }, { type: "ko", name: "Play-offs", entry: "seeded", koLegs: 2, finalLegs: 1, thirdPlace: false, neutralKO: "final", bracket: "standard", koDraw: "bracket" }] },
  { id: "cup64", group: "Clubs", label: "Knockout cup (single matches)", n: 32,
    blurb: "Seeded single matches. A level match goes to extra time and penalties.", cfg: {}, plan: [{ type: "ko", name: "Knockout", entry: "seeded", cup: true, koLegs: 1, finalLegs: 1, thirdPlace: false, neutralKO: "final", bracket: "standard", koDraw: "bracket" }] },
  { id: "blank", group: "Start from scratch", label: "Blank: groups + knockouts", n: 0, blurb: "A starting point you can change stage by stage.", cfg: {}, plan: [defaultStage("groups"), defaultStage("ko")] },
];

/** Teams per group: [small, large]. */
const sizes = (n, g) => [Math.floor(n / g), Math.ceil(n / g)];
const pairs = k => (k * (k - 1)) / 2;
const plural = (n, w) => n + " " + (n === 1 ? w : /ch$/.test(w) ? w + "es" : w + "s");

/**
 * Describes what a plan does to N teams, stage by stage, and lists anything that won't work.
 * Returns { steps: [{ name, type, teamsIn, teamsOut, lines: [] }], errors: [] }.
 */
export function describePlan(plan, N, cfg = {}) {
  const steps = [];
  const errors = [];
  let n = N;
  const err = (i, msg) => errors.push(`Stage ${i + 1} (${plan[i].name || plan[i].type}): ${msg}`);
  plan.forEach((d, i) => {
    const s = { name: d.name || d.type, type: d.type, teamsIn: n, teamsOut: n, lines: [] };
    steps.push(s);
    if (n < 2) { err(i, "fewer than 2 teams arrive here."); return; }
    if (d.type === "ko" && i < plan.length - 1) err(i, "a knockout can only be the last stage.");
    if (d.type === "groups") {
      const G = +d.groups || 0;
      if (G < 1) { err(i, "use at least 1 group."); return; }
      const [lo, hi] = sizes(n, G);
      if (lo < 2) { err(i, `${plural(n, "team")} can't fill ${plural(G, "group")} of at least 2.`); return; }
      const m = d.meetings || 1;
      let matches = 0;
      for (let g = 0; g < G; g++) matches += pairs(g < n % G ? hi : lo) * m;
      s.lines.push(`${plural(G, "group")} of ${lo === hi ? lo : lo + " or " + hi}, ${m === 1 ? "everyone plays everyone once" : m === 2 ? "home and away" : "each pair meets " + m + " times"} (${plural(matches, "match")}).`);
      const adv = +d.advance || 0;
      if (adv > lo) err(i, `${adv} teams advance but the smallest group has ${lo}.`);
      let out = G * adv;
      for (const e of d.extras || []) {
        if (e.count < 1) continue;
        const avail = lo >= e.pos ? G : hi >= e.pos ? n % G : 0;
        if (e.pos <= adv) err(i, "best-placed extra teams must come from a position below the automatic ones.");
        else if (e.count > avail) err(i, `only ${avail} teams finish ${e.pos}th or lower, but ${e.count} extra places are set.`);
        s.lines.push(`Top ${adv} of each group plus the best ${e.count} of the teams finishing ${e.pos}${e.pos === 3 ? "rd" : "th"}.`);
        out += e.count;
      }
      if (!(d.extras || []).some(e => e.count > 0)) s.lines.push(`Top ${adv} of each group go through.`);
      s.teamsOut = out;
      if (out < 2 && i < plan.length - 1) err(i, "fewer than 2 teams go through.");
    } else if (d.type === "league") {
      const m = d.meetings || 1;
      s.lines.push(`${plural(Math.round((n * (n - 1) * m) / 2), "match")}, ${m === 1 ? "everyone plays everyone once" : m === 2 ? "home and away" : "each pair meets " + m + " times"}.`);
      const take = d.take ? Math.min(d.take, n) : n;
      s.teamsOut = i < plan.length - 1 ? take : n;
      if (i < plan.length - 1) s.lines.push(`The top ${take} go through.`);
    } else if (d.type === "swiss") {
      const P = +d.pots || 0;
      if (P < 2) { err(i, "use at least 2 pots."); return; }
      if (n % P) { err(i, `${n} teams don't split evenly into ${P} pots.`); return; }
      if (n / P < 3) { err(i, "each pot needs at least 3 teams."); return; }
      s.lines.push(`${plural(P, "pot")} of ${n / P}. Every team plays 2 opponents from each pot: ${2 * P} games each, ${(n * P)} matches.`);
      const nk = plan[i + 1];
      if (nk && nk.type === "ko" && nk.entry === "ucl") s.teamsOut = nk.playoff ? Math.min(n, 3 * nk.direct) : Math.min(n, nk.direct);
      else s.teamsOut = d.take ? Math.min(d.take, n) : n;
    } else if (d.type === "ko") {
      const c = { ...cfg, ...d };
      const rounds = [];
      if (d.entry === "ucl") {
        const dir = +d.direct;
        if (!isPow2(dir) || dir < 2) { err(i, "direct places must be 2, 4, 8 or 16."); return; }
        if (d.playoff && n < 3 * dir) { err(i, `the play-off needs at least ${3 * dir} teams.`); return; }
        if (!d.playoff && n < dir) { err(i, `needs at least ${dir} teams.`); return; }
        if (d.playoff) { const o = roundOpts(c, 2 * dir, true); rounds.push(`Play-offs (${o.legs === 2 ? "two legs" : "one match"})`); }
        for (let S = 2 * dir; S >= 2; S /= 2) { const o = roundOpts(c, S); rounds.push(`${roundName(S)} (${o.legs === 2 ? "two legs" : "one match"})`); }
        s.lines.push(`The top ${dir} wait in the ${roundName(2 * dir).toLowerCase()}${d.playoff ? `; places ${dir + 1}–${3 * dir} play off for the rest` : ""}.`);
      } else {
        const S = nextPow2(n);
        const byes = S - n;
        for (let r = S; r >= 2; r /= 2) { const o = roundOpts(c, r); rounds.push(`${roundName(r)} (${o.legs === 2 ? "two legs" : "one match"})`); }
        if (byes) s.lines.push(`${plural(byes, "bye")}: the top ${byes} seeds skip the first round.`);
      }
      s.lines.push(rounds.join(" → ") + ".");
      s.teamsOut = 1;
    }
    n = s.teamsOut;
  });
  return { steps, errors };
}

/** Rounds a knockout stage will have, for per-round settings: [{ key, name }]. key is the number of teams in the round, or "playoff". */
export function koRoundList(plan, idx, N, cfg = {}) {
  const d = plan[idx];
  if (!d || d.type !== "ko") return [];
  const out = [];
  if (d.entry === "ucl") {
    const dir = +d.direct || 8;
    if (d.playoff) out.push({ key: "playoff", name: "Play-offs" });
    for (let S = 2 * dir; S >= 2; S /= 2) out.push({ key: S, name: roundName(S) });
    return out;
  }
  const n = describePlan(plan, N, cfg).steps[idx];
  const S = nextPow2(Math.max(2, (n && n.teamsIn) || N));
  for (let r = S; r >= 2; r /= 2) out.push({ key: r, name: roundName(r) });
  return out;
}
