// Turns pasted text into groups (or pots) using the teams you have already saved.
// Accepted layouts:
//   Real Madrid            Group A
//   Man City               Real Madrid
//   (blank line)           Man City
//   Inter                  (blank line)
//   ...                    Group B: Inter, Porto, Celtic
// Bullets and numbers in front of a name ("1. Real Madrid", "- Man City") are ignored.

const strip = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const HEADER = /^(group|pot|grupo)\s*[\w-]*$/i;

export function parseBlocks(text) {
  const blocks = [];
  let cur = null;
  const start = name => { cur = { name: name || null, names: [] }; blocks.push(cur); };
  for (const raw of String(text || "").split(/\r?\n/)) {
    let line = raw.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "");
    if (!line) { cur = null; continue; }
    const colon = line.match(/^((?:group|pot|grupo)\s*[\w-]*)\s*:\s*(.*)$/i);
    if (colon) {
      start(colon[1].trim());
      for (const n of colon[2].split(/[,;\t]/).map(s => s.trim()).filter(Boolean)) cur.names.push(n);
      continue;
    }
    if (HEADER.test(line)) { start(line); continue; }
    if (!cur) start(null);
    cur.names.push(line);
  }
  // A block with one line of comma separated names is a whole group on one line.
  for (const b of blocks) if (b.names.length === 1 && /[,;\t]/.test(b.names[0])) b.names = b.names[0].split(/[,;\t]/).map(s => s.trim()).filter(Boolean);
  return blocks.filter(b => b.names.length);
}

/** Finds the saved team for a pasted name. Exact match first, then a unique partial match. */
export function findTeam(name, teams) {
  const n = strip(name);
  if (!n) return { none: true };
  const exact = teams.filter(t => strip(t.name) === n);
  if (exact.length === 1) return { team: exact[0] };
  if (exact.length > 1) return { ambiguous: exact };
  const part = teams.filter(t => { const s = strip(t.name); return s.includes(n) || n.includes(s); });
  if (part.length === 1) return { team: part[0] };
  if (part.length > 1) return { ambiguous: part };
  // Short forms: every word typed starts a word of the saved name ("Man City" -> "Manchester City").
  const words = n.split(" ");
  const pre = teams.filter(t => { const tw = strip(t.name).split(" "); return words.every(w => tw.some(x => x.startsWith(w))); });
  if (pre.length === 1) return { team: pre[0] };
  if (pre.length > 1) return { ambiguous: pre };
  return { none: true };
}

/**
 * parseGroups(text, teams, { splitInto }) ->
 *   { groups: [{ name, ids }], missing: [name], ambiguous: [{ name, options }], duplicates: [name] }
 * If everything is pasted as one block and splitInto is given, the list is cut into that many equal groups in order.
 */
export function parseGroups(text, teams, { splitInto = 0 } = {}) {
  let blocks = parseBlocks(text);
  if (blocks.length === 1 && splitInto > 1 && blocks[0].names.length % splitInto === 0) {
    const all = blocks[0].names, size = all.length / splitInto;
    blocks = Array.from({ length: splitInto }, (_, i) => ({ name: null, names: all.slice(i * size, (i + 1) * size) }));
  }
  const out = { groups: [], missing: [], ambiguous: [], duplicates: [] };
  const seen = new Set();
  blocks.forEach((b, i) => {
    const ids = [];
    for (const name of b.names) {
      const r = findTeam(name, teams);
      if (r.none) { out.missing.push(name); continue; }
      if (r.ambiguous) { out.ambiguous.push({ name, options: r.ambiguous.map(t => t.name) }); continue; }
      if (seen.has(r.team.id)) { out.duplicates.push(r.team.name); continue; }
      seen.add(r.team.id);
      ids.push(r.team.id);
    }
    out.groups.push({ name: b.name, ids });
  });
  return out;
}

export const problems = r => r.missing.length + r.ambiguous.length + r.duplicates.length;
