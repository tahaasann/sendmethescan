// ZIP, Word, Excel and CSV files, written by hand to keep the app small.

const enc = new TextEncoder();
let table;
function crc32(b) {
  if (!table) { table = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[i] = c; } }
  let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = table[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{ name, data: string | Uint8Array }] → uncompressed ZIP. */
export function makeZip(files, when = new Date()) {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1), date = ((Math.max(1980, when.getFullYear()) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts = [], dir = []; let at = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = crc32(data);
    const common = (v, o) => { v.setUint16(o, 20, true); v.setUint16(o + 2, 0x0800, true); v.setUint16(o + 4, 0, true); v.setUint16(o + 6, time, true); v.setUint16(o + 8, date, true); v.setUint32(o + 10, crc, true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, name.length, true); };
    const h = new Uint8Array(30 + name.length), hv = new DataView(h.buffer); hv.setUint32(0, 0x04034b50, true); common(hv, 4); h.set(name, 30);
    const c = new Uint8Array(46 + name.length), cv = new DataView(c.buffer); cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); common(cv, 6); cv.setUint32(42, at, true); c.set(name, 46);
    parts.push(h, data); dir.push(c); at += h.length + data.length;
  }
  const size = dir.reduce((t, d) => t + d.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, size, true); ev.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22); let o = 0; for (const p of [...parts, ...dir, end]) { out.set(p, o); o += p.length; }
  return out;
}

const xml = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006";
const types = (rows) => HEAD + `<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${rows.map(([p, t]) => `<Override PartName="${p}" ContentType="application/vnd.openxmlformats-officedocument.${t}+xml"/>`).join("")}</Types>`;
const rels = (rows) => HEAD + `<Relationships xmlns="${PKG}/relationships">${rows.map(([t, to], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${t}" Target="${to}"/>`).join("")}</Relationships>`;

/** pages: array of page texts. */
export function makeDocx(pages) {
  const body = pages.map((text, i) => text.split("\n").map((l, k) => `<w:p>${i && !k ? '<w:pPr><w:pageBreakBefore/></w:pPr>' : ""}<w:r><w:t xml:space="preserve">${xml(l)}</w:t></w:r></w:p>`).join("")).join("");
  return makeZip([
    { name: "[Content_Types].xml", data: types([["/word/document.xml", "wordprocessingml.document.main"]]) },
    { name: "_rels/.rels", data: rels([["officeDocument", "word/document.xml"]]) },
    { name: "word/document.xml", data: HEAD + `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>` },
  ]);
}

const column = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

/** sheets: [{ name, rows: [[string | number]] }]; the first row is bold. */
export function makeXlsx(sheets) {
  const used = new Set(), title = (s) => { let v = s.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 28) || "Sheet", k = 2; const b = v; while (used.has(v.toLowerCase())) v = `${b} ${k++}`; used.add(v.toLowerCase()); return v; };
  const cell = (v, r, c, bold) => { const ref = column(c) + (r + 1), s = bold ? ' s="1"' : ""; return typeof v === "number" && isFinite(v) ? `<c r="${ref}"${s}><v>${v}</v></c>` : v === "" || v == null ? "" : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`; };
  const sheet = ({ rows, head = true }) => {
    const wide = []; rows.forEach((r) => r.forEach((v, i) => (wide[i] = Math.min(60, Math.max(wide[i] || 9, String(v ?? "").length + 2)))));
    const cols = wide.length ? `<cols>${Array.from(wide, (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w || 9}" customWidth="1"/>`).join("")}</cols>` : "";
    return HEAD + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((v, x) => cell(v, y, x, head && !y)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  };
  const S = "spreadsheetml.";
  return makeZip([
    { name: "[Content_Types].xml", data: types([["/xl/workbook.xml", S + "sheet.main"], ["/xl/styles.xml", S + "styles"], ...sheets.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, S + "worksheet"])]) },
    { name: "_rels/.rels", data: rels([["officeDocument", "xl/workbook.xml"]]) },
    { name: "xl/workbook.xml", data: HEAD + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${xml(title(s.name))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", data: rels([...sheets.map((_, i) => ["worksheet", `worksheets/sheet${i + 1}.xml`]), ["styles", "styles.xml"]]) },
    { name: "xl/styles.xml", data: HEAD + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>' },
    ...sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheet(s) })),
  ]);
}

/** Text from a stranger's paper must never run as a formula in a spreadsheet. */
const guard = (v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d.,\s]+$/.test(v) ? "'" + v : v);
export function makeCsv(rows) {
  return "\ufeff" + rows.map((r) => r.map((v) => { const s = String(guard(v ?? "")); return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n") + "\r\n";
}

/** Groups recognised words into table rows; a wide gap starts a new cell. */
export function rowsFromWords(words) {
  const rows = [];
  for (const w of [...words].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const mid = w.y + w.h / 2, row = rows.find((r) => Math.abs(r.mid - mid) < Math.min(r.h, w.h) * 0.6);
    if (row) { row.words.push(w); row.mid += (mid - row.mid) / row.words.length; row.h = Math.max(row.h, w.h); } else rows.push({ mid, h: w.h, words: [w] });
  }
  rows.sort((a, b) => a.mid - b.mid);
  return rows.map((r) => {
    const cells = []; let end = -Infinity;
    for (const w of r.words.sort((a, b) => a.x - b.x)) { if (w.x - end > r.h * 1.3) cells.push(w.t); else cells[cells.length - 1] += " " + w.t; end = Math.max(end, w.x + w.w); }
    return cells;
  });
}
