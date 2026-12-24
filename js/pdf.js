// A small PDF writer: one JPEG per page, plus an invisible text layer so the
// scan can be searched and copied.

const MM = 72 / 25.4;
const A4 = [210 * MM, 297 * MM], LETTER = [612, 792];
const CARD = [85.6 * MM, 54 * MM];

const latin = (s) => { const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i) & 255; return o; };
const n = (v) => String(Math.round(v * 100) / 100);

// WinAnsi codes that are free or rarely needed carry the Turkish letters.
const TURKISH = { "Ğ": [0x81, "Gbreve"], "ğ": [0x8d, "gbreve"], "İ": [0x8f, "Idotaccent"], "ı": [0x90, "dotlessi"], "Ş": [0x9d, "Scedilla"], "ş": [0x7f, "scedilla"], "₺": [0xa0, "lira"] };
const WIN = { "€": 0x80, "‚": 0x82, "ƒ": 0x83, "„": 0x84, "…": 0x85, "†": 0x86, "‡": 0x87, "ˆ": 0x88, "‰": 0x89, "Š": 0x8a, "‹": 0x8b, "Œ": 0x8c, "Ž": 0x8e, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "˜": 0x98, "™": 0x99, "š": 0x9a, "›": 0x9b, "œ": 0x9c, "ž": 0x9e, "Ÿ": 0x9f };
const code = (ch) => { const c = ch.codePointAt(0); if (TURKISH[ch]) return TURKISH[ch][0]; if (WIN[ch]) return WIN[ch]; return (c >= 32 && c < 127) || (c > 160 && c < 256) ? c : 0; };
const hex = (s) => { let o = ""; for (const ch of s) { const c = code(ch); if (c) o += c.toString(16).padStart(2, "0"); } return o; };

const HELV = "278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584".split(" ").map(Number);
const widthOf = (c) => (c >= 32 && c < 127 ? HELV[c - 32] : c === 0x90 ? 278 : c >= 0xc0 && c < 0xe0 ? 722 : 556);
const textWidth = (h) => { let w = 0; for (let i = 0; i < h.length; i += 2) w += widthOf(parseInt(h.substr(i, 2), 16)); return w / 1000; };

function toUnicode() {
  const rows = [];
  for (let c = 32; c < 127; c++) rows.push([c, c]);
  for (let c = 161; c < 256; c++) rows.push([c, c]);
  for (const [ch, c] of Object.entries(WIN)) rows.push([c, ch.codePointAt(0)]);
  for (const [ch, [c]] of Object.entries(TURKISH)) rows.push([c, ch.codePointAt(0)]);
  let out = "/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n";
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    out += `${part.length} beginbfchar\n${part.map(([c, u]) => `<${c.toString(16).padStart(2, "0")}> <${u.toString(16).padStart(4, "0")}>`).join("\n")}\nendbfchar\n`;
  }
  return out + "endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend";
}

function paperFor(w, h, size) {
  const r = w / h, fits = (p) => Math.abs(r / (p[0] / p[1]) - 1) < 0.02, turn = ([a, b]) => [b, a];
  if (size === "a4") return r > 1 ? turn(A4) : A4;
  if (size === "letter") return r > 1 ? turn(LETTER) : LETTER;
  for (const p of [A4, turn(A4), LETTER, turn(LETTER)]) if (fits(p)) return p;
  const long = Math.max(A4[1], 0); return r > 1 ? [long, long / r] : [long * r, long];
}

/**
 * pages: [{ jpeg: Uint8Array, w, h, words?: [{ t, x, y, w, h }] }], word boxes
 * in pixels. `card` puts the front and back of a card on one sheet, life size.
 */
export function makePdf(pages, { size = "auto", title = "", card = false } = {}) {
  const chunks = [], offsets = []; let at = 0;
  const put = (d) => { const b = typeof d === "string" ? latin(d) : d; chunks.push(b); at += b.length; };
  const obj = (id, head, stream) => {
    offsets[id] = at; put(`${id} 0 obj\n`);
    if (stream === undefined) put(head);
    else { const b = typeof stream === "string" ? latin(stream) : stream; put(`<< ${head} /Length ${b.length} >>\nstream\n`); put(b); put("\nendstream"); }
    put("\nendobj\n");
  };
  put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  // Work out where every picture sits before writing anything.
  const sheets = [];
  if (card) {
    const paper = size === "letter" ? LETTER : A4;
    for (let i = 0; i < pages.length; i += 2) {
      const pair = pages.slice(i, i + 2), gap = 14 * MM, boxes = pair.map((p) => { const wide = p.w >= p.h, r = p.h / p.w; return wide ? [CARD[0], CARD[0] * r] : [CARD[1], CARD[1] * r]; });
      let y = paper[1] / 2 + (boxes.reduce((t, b) => t + b[1], 0) + gap * (boxes.length - 1)) / 2;
      sheets.push({ paper, items: pair.map((p, k) => { y -= boxes[k][1]; const it = { p, x: (paper[0] - boxes[k][0]) / 2, y, w: boxes[k][0], h: boxes[k][1] }; y -= gap; return it; }) });
    }
  } else for (const p of pages) {
    const paper = paperFor(p.w, p.h, size), k = Math.min(paper[0] / p.w, paper[1] / p.h), w = p.w * k, h = p.h * k;
    sheets.push({ paper, items: [{ p, x: (paper[0] - w) / 2, y: (paper[1] - h) / 2, w, h }] });
  }

  let next = 6; const kids = [];
  for (const s of sheets) {
    const pageId = next++, contentId = next++; kids.push(pageId);
    let draw = "", res = ""; const pictures = [];
    s.items.forEach((it, k) => {
      const id = next++; pictures.push([id, it.p]); res += `/I${k} ${id} 0 R `;
      draw += `q ${n(it.w)} 0 0 ${n(it.h)} ${n(it.x)} ${n(it.y)} cm /I${k} Do Q\n`;
      const words = it.p.words || []; if (!words.length) return;
      const kx = it.w / it.p.w, ky = it.h / it.p.h;
      draw += "BT 3 Tr\n";
      for (const w of words) {
        const h = hex(w.t); if (!h) continue;
        const fs = Math.max(1, w.h * ky), natural = textWidth(h) * fs; if (!natural) continue;
        draw += `/F1 ${n(fs)} Tf ${n(((w.w * kx) / natural) * 100)} Tz 1 0 0 1 ${n(it.x + w.x * kx)} ${n(it.y + it.h - (w.y + w.h * 0.8) * ky)} Tm <${h}20> Tj\n`;
      }
      draw += "ET\n";
    });
    obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(s.paper[0])} ${n(s.paper[1])}] /Resources << /XObject << ${res}>> /Font << /F1 4 0 R >> >> /Contents ${contentId} 0 R >>`);
    obj(contentId, "", draw);
    for (const [id, p] of pictures) obj(id, `/Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.jpeg);
  }
  const diffs = Object.values(TURKISH).sort((a, b) => a[0] - b[0]).map(([c, g]) => `${c} /${g}`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + " 0 R").join(" ")}] >>`);
  const u16 = "FEFF" + [...title].map((c) => { const p = c.codePointAt(0); return (p > 0xffff ? "003F" : p.toString(16).padStart(4, "0")); }).join("");
  obj(3, `<< /Title <${u16}> /Producer (Send Me The Scan) >>`);
  obj(4, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding << /Type /Encoding /BaseEncoding /WinAnsiEncoding /Differences [${diffs}] >> /ToUnicode 5 0 R >>`);
  obj(5, "", toUnicode());
  const xref = at, count = next;
  put(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) put(String(offsets[i]).padStart(10, "0") + " 00000 n \n");
  put(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(at); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
