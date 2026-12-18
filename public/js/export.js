// Exports a points table as CSV, tab separated text (paste into Google Sheets or Excel) or a real .xlsx file.
// Columns: Pos  Team  P  W  D  L  GF  GA  GD  Pts

export const HEADER = ["Pos", "Team", "P", "W", "D", "L", "GF", "GA", "GD", "Pts"];

/** rows: table rows from computeTable. nameOf(id) gives the team name. */
export function tableMatrix(rows, nameOf) {
  return [HEADER, ...rows.map(r => [r.pos, nameOf(r.id), r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd, r.pts])];
}

const csvCell = v => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** sections: [{ title: string|null, matrix }]. A title adds a line above that table. */
export function toCSV(sections) {
  const out = [];
  sections.forEach((sec, i) => {
    if (i) out.push("");
    if (sec.title) out.push(csvCell(sec.title));
    for (const row of sec.matrix) out.push(row.map(csvCell).join(","));
  });
  return "﻿" + out.join("\r\n") + "\r\n"; // the BOM keeps accents correct when Excel opens it
}

export function toTSV(sections) {
  const clean = v => String(v).replace(/[\t\r\n]+/g, " ");
  const out = [];
  sections.forEach((sec, i) => {
    if (i) out.push("");
    if (sec.title) out.push(clean(sec.title));
    for (const row of sec.matrix) out.push(row.map(clean).join("\t"));
  });
  return out.join("\n");
}

/* ---------- my team's fixtures: GP | Opponent (2 merged cells) | Results (3 merged cells) ---------- */

/**
 * Every match of one team across all stages of a tournament, in order.
 * Returns [{ gp, opp, result }]. result is "" until played, always from that team's side ("2-1" = it scored 2).
 * Two-legged ties give one row per leg. Penalties are added to the last leg of a tie, e.g. "1-1 (4-3 pens)".
 */
export function myFixtureRows(t, me) {
  const name = id => (t.roster[id] && t.roster[id].name) || "?";
  const score = (g, a, home) => (g == null || a == null ? "" : home ? g + "-" + a : a + "-" + g);
  const out = [];
  for (const st of t.stages || []) {
    if (st.type === "league") {
      for (const f of st.fixtures || []) {
        if (f.home !== me && f.away !== me) continue;
        const home = f.home === me;
        out.push({ opp: name(home ? f.away : f.home), result: f.played ? score(f.hg, f.ag, home) : "" });
      }
    } else {
      for (const round of st.rounds || []) {
        const ties = [...(round.entries || []).filter(e => e.kind !== "bye"), ...(round.third ? [round.third] : [])];
        for (const tie of ties) {
          if (tie.a !== me && tie.b !== me) continue;
          tie.legs.forEach((l, i) => {
            const home = l.home === me;
            let result = score(l.hg, l.ag, home);
            if (result && i === tie.legs.length - 1 && tie.pens) {
              const mine = tie.a === me ? tie.pens.a : tie.pens.b, theirs = tie.a === me ? tie.pens.b : tie.pens.a;
              result += ` (${mine}-${theirs} pens)`;
            }
            out.push({ opp: name(home ? l.away : l.home), result });
          });
        }
      }
    }
  }
  return out.map((r, i) => ({ gp: i + 1, ...r }));
}

/** Plain text version: GP, Opponent, (blank for the merged cell), Results, (2 blanks). Columns line up with the merged layout. */
export function fixturesTSV(rows, withHeader = false) {
  const clean = v => String(v).replace(/[\t\r\n]+/g, " ");
  const all = [...(withHeader ? [{ gp: "GP", opp: "Opponent", result: "Results" }] : []), ...rows];
  return all.map(r => [r.gp, clean(r.opp), "", clean(r.result), "", ""].join("\t")).join("\n");
}

/**
 * HTML table for pasting into Google Sheets. colspan makes Sheets merge the cells (Opponent over 2, Results over 3),
 * and data-sheets-value marks the result as text so "2-1" is not turned into a date.
 */
export function fixturesHTML(rows, withHeader = false) {
  const text = v => `data-sheets-value="${xml(JSON.stringify({ 1: 2, 2: String(v) }))}"`;
  const num = v => `data-sheets-value="${xml(JSON.stringify({ 1: 3, 3: v }))}"`;
  const tr = (gp, opp, res, head) => {
    const st = ' style="text-align:center' + (head ? ";font-weight:bold" : "") + '"';
    return `<tr><td${st} ${typeof gp === "number" ? num(gp) : text(gp)}>${xml(gp)}</td><td colspan="2"${st} ${text(opp)}>${xml(opp)}</td><td colspan="3"${st} ${text(res)}>${xml(res)}</td></tr>`;
  };
  const body = [...(withHeader ? [tr("GP", "Opponent", "Results", true)] : []), ...rows.map(r => tr(r.gp, r.opp, r.result, false))];
  return `<google-sheets-html-origin><table xmlns="http://www.w3.org/1999/xhtml" cellspacing="0" cellpadding="0" dir="ltr" border="1"><tbody>${body.join("")}</tbody></table>`;
}

/* ---------- .xlsx (a zip of XML files, written without compression) ---------- */

const enc = new TextEncoder();
const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

let CRC = null;
function crc32(bytes) {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      CRC[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  const u16 = n => [n & 255, (n >>> 8) & 255];
  const u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const head = Uint8Array.from([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(head, name, data);
    central.push(Uint8Array.from([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), name);
    offset += head.length + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = Uint8Array.from([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cdSize), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of all) { out.set(p, pos); pos += p.length; }
  return out;
}

const colLetter = i => String.fromCharCode(65 + i);

function sheetXml(matrix) {
  const rows = matrix.map((row, r) => {
    const cells = row.map((v, c) => {
      const ref = colLetter(c) + (r + 1);
      const style = r === 0 ? ' s="1"' : "";
      return typeof v === "number" && isFinite(v)
        ? `<c r="${ref}"${style}><v>${v}</v></c>`
        : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    });
    return `<row r="${r + 1}">${cells.join("")}</row>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="6" customWidth="1"/><col min="2" max="2" width="30" customWidth="1"/><col min="3" max="10" width="7" customWidth="1"/></cols><sheetData>${rows.join("")}</sheetData></worksheet>`;
}

/** sheets: [{ name, matrix }]. Returns the file as bytes. */
export function toXlsx(sheets) {
  const used = new Set();
  const named = sheets.map((s, i) => {
    let n = String(s.name || "Sheet " + (i + 1)).replace(/[\[\]:*?\/\\]/g, " ").trim().slice(0, 31) || "Sheet " + (i + 1);
    let k = 2, base = n;
    while (used.has(n.toLowerCase())) n = base.slice(0, 28) + " " + k++;
    used.add(n.toLowerCase());
    return { name: n, matrix: s.matrix };
  });
  const files = [
    { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${named.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
    { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: "xl/workbook.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${named.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${named.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${named.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    { name: "xl/styles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    ...named.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s.matrix) })),
  ];
  return zip(files);
}
