import { hashStr } from "./rng.js";

/** League table from played fixtures. Order: points, goal difference, goals for, wins, then a fixed coin flip. */
export function computeTable(teamIds, fixtures) {
  const rows = new Map();
  for (const id of teamIds) rows.set(id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 });
  for (const f of fixtures) {
    if (!f.played) continue;
    const h = rows.get(f.home);
    const a = rows.get(f.away);
    if (!h || !a) continue;
    h.p++; a.p++;
    h.gf += f.hg; h.ga += f.ag;
    a.gf += f.ag; a.ga += f.hg;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += 3; }
    else if (f.hg < f.ag) { a.w++; h.l++; a.pts += 3; }
    else { h.d++; a.d++; h.pts++; a.pts++; }
  }
  const list = [...rows.values()];
  for (const r of list) r.gd = r.gf - r.ga;
  list.sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || y.w - x.w || hashStr(x.id) - hashStr(y.id));
  list.forEach((r, i) => (r.pos = i + 1));
  return list;
}

/** Orders extra qualifiers (best runners-up or third-placed teams) from different groups. */
export function compareRows(x, y) {
  return y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || y.w - x.w || hashStr(x.id) - hashStr(y.id);
}
