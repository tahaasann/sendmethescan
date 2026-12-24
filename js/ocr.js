// Reads print on the phone itself. The reader is large, so it is fetched only
// when somebody first asks for text.
import { saveFiles, saveDoc } from "./store.js";
import { readable, lookAgain, free } from "./pictures.js";
import { readFields } from "./fields.js";
import { trace } from "./trace.js";

let ready = null, langs = "", idle = 0, report = () => {};
async function reader(want) {
  clearTimeout(idle);
  if (ready && langs === want) return ready;
  if (ready) (await ready).terminate();
  langs = want;
  ready = (async () => {
    const t0 = performance.now(), { default: T } = await import("../vendor/tesseract/tesseract.esm.min.js"), at = new URL("../vendor/tesseract/", import.meta.url).href;
    const w = await T.createWorker(want, 1, { workerPath: at + "worker.min.js", corePath: at, langPath: at.slice(0, -1), workerBlobURL: false, cacheMethod: "none", gzip: true, logger: (m) => report(m), errorHandler: () => {} });
    try { localStorage["smts.reader"] = "1"; } catch {}
    trace("okuyucu", { ms: Math.round(performance.now() - t0), dil: want }); return w;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
let busy = 0;
const rest = () => { clearTimeout(idle); if (!busy) idle = setTimeout(async () => { const w = ready; ready = null; if (w) (await w).terminate(); }, 45000); };
const model = (lang) => (lang === "tr" ? "tur" : "eng");
/** Gets the reader going early, once it has been used on this phone before. */
export function warmUp(lang) { try { if (!busy && localStorage["smts.reader"]) reader(model(lang)).then(rest, () => {}); } catch {} }

// Raise when reading gets better: pages an older reader gave up on may try again.
const READER = 2;
const unread = (p) => p.text == null || (p.poor && (p.reader || 1) < READER);
export const needsText = (doc) => doc.pages.some(unread);

/* What the reader gets to see: a plain grey picture, the same bytes on every phone.
   Smoothing or cleaning the grain first was measured and made reading worse. */
function greyOf(c) {
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
  for (let i = 0, k = 0; i < g.length; i++, k += 4) g[i] = (d[k] * 77 + d[k + 1] * 151 + d[k + 2] * 28) >> 8;
  return { g, w: c.width, h: c.height };
}
function fileOf({ g, w, h }) { const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), out = new Uint8Array(head.length + g.length); out.set(head); out.set(g, head.length); return out; }
// Ruled lines of tables and forms glue letters together. Long ones that are thin
// nearly all the way go; print smeared by a shaky hand is long too, but not thin.
function noRules({ g, w, h }) {
  const out = g.slice(), dark = (v) => v < 150;
  for (const [len, lines, step, next, min] of [[w, h, 1, w, w / 10], [h, w, w, 1, h / 28]]) for (let l = 0; l < lines; l++) {
    let from = -1, gap = 0;
    for (let k = 0; k <= len; k++) {
      const on = k < len && dark(g[l * next + k * step]);
      if (on) { if (from < 0) from = k; gap = 0; continue; }
      if (from < 0 || (++gap <= 2 && k < len)) continue;
      const to = k - gap;
      if (to - from > min) {
        const thin = []; for (let q = from; q <= to; q++) {
          const o = l * next + q * step; let a = 0, b = 0;
          while (a < 8 && l - a > 0 && dark(g[o - (a + 1) * next])) a++; while (b < 8 && l + b + 1 < lines && dark(g[o + (b + 1) * next])) b++;
          if (a + b < 7) thin.push([o, a, b]);
        }
        if (thin.length > (to - from) * 0.75) for (const [o, a, b] of thin) for (let z = -a - 1; z <= b + 1; z++) if (l + z >= 0 && l + z < lines) out[o + z * next] = 255;
      }
      from = -1; gap = 0;
    }
  }
  return { g: out, w, h };
}
const turnGrey = ({ g, w, h }, turn) => {
  if (!turn) return { g, w, h }; const side = turn % 2, W = side ? h : w, H = side ? w : h, out = new Uint8Array(g.length);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) out[turn === 1 ? x * W + (h - 1 - y) : turn === 2 ? g.length - 1 - i : (w - 1 - x) * W + y] = g[i];
  return { g: out, w: W, h: H };
};
// Average darkness of small tiles: print is light grey from afar, pictures are not.
const TILE = 16;
function tiles({ g, w, h }) {
  const W = Math.ceil(w / TILE), H = Math.ceil(h / TILE), sum = new Float32Array(W * H), ink = new Float32Array(W * H), n = new Float32Array(W * H);
  for (let y = 0, i = 0; y < h; y++) { const r = ((y / TILE) | 0) * W; for (let x = 0; x < w; x++, i++) { const o = r + ((x / TILE) | 0); sum[o] += g[i]; if (g[i] < 150) ink[o]++; n[o]++; } }
  for (let o = 0; o < n.length; o++) { sum[o] /= n[o]; ink[o] /= n[o]; } return { W, H, mean: sum, ink };
}
// White print on a dark panel turns into dark print on white.
function flipDark(pic) {
  const { g, w, h } = pic, { W, H, mean } = tiles(pic), dark = new Uint8Array(W * H); let any = false;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let s = 0, n = 0; for (let b = Math.max(0, y - 1); b <= Math.min(H - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(W - 1, x + 1); a++) { s += mean[b * W + a]; n++; } if (s / n < 128) { dark[y * W + x] = 1; any = true; } }
  if (!any) return pic; const out = g.slice();
  for (let y = 0, i = 0; y < h; y++) { const r = ((y / TILE) | 0) * W; for (let x = 0; x < w; x++, i++) if (dark[r + ((x / TILE) | 0)]) out[i] = 255 - g[i]; }
  return { g: out, w, h };
}
// The strip with the most print on it, to tell which way is up.
function densest(pic) {
  const { g, w, h } = pic, { W, H, ink } = tiles(pic), row = new Float32Array(H), tall = Math.max(3, Math.round(H * 0.16));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = ink[y * W + x]; if (v > 0.07 && v < 0.42) row[y]++; }
  let v = 0, best = -1, at = 0; for (let y = 0; y < H; y++) { v += row[y]; if (y >= tall) v -= row[y - tall]; if (y >= tall - 1 && v > best) { best = v; at = y - tall + 1; } }
  const top = at * TILE, end = Math.min(h, (at + tall) * TILE); return { g: g.slice(top * w, end * w), w, h: end - top };
}

/* Reading. Trust single words, not the average of the page: a photo or a logo on
   it drags the average down while the print next to it reads perfectly well. */
const LAYOUT = { block: "6", page: "3", loose: "11" };
const letters = (t) => (t.match(/[\p{L}\p{N}]/gu) || []).length;
async function look(w, pic, layout) {
  await w.setParameters({ tessedit_pageseg_mode: LAYOUT[layout], tessedit_do_invert: "0" });
  const { data } = await w.recognize(fileOf(pic), {}, { text: true, blocks: true }), lines = []; let good = 0, all = 0, flat = 0, tall = 0;
  for (const b of data.blocks || []) for (const g of b.paragraphs) { g.lines.forEach((l, i) => {
    const words = l.words.filter((x) => x.text.trim()); let sum = 0, n = 0; for (const x of words) { const k = letters(x.text); sum += x.confidence * k; n += k; all += k; if (x.confidence >= 60) { good += k; if (k > 3) x.bbox.x1 - x.bbox.x0 > x.bbox.y1 - x.bbox.y0 ? (flat += k) : (tall += k); } }
    // Marks read out of pictures, stamps and signatures: a line of doubtful bits.
    if (n && sum / n >= 40) lines.push({ words: words.filter((x) => x.confidence > 25 || letters(x.text) > 2), end: i === g.lines.length - 1 });
  }); }
  return { good, share: all ? good / all : 0, upright: flat + tall ? flat / (flat + tall) : 1, conf: data.confidence, lines, raw: data.text };
}
/* How much of what looks like print was not read, 0 to 1. */
function missed(pic, r) {
  const { W, H, ink } = tiles(pic), seen = new Uint8Array(W * H); let all = 0, left = 0;
  for (const l of r.lines) for (const { bbox: b } of l.words) for (let y = Math.max(0, (b.y0 / TILE - 0.6) | 0); y <= Math.min(H - 1, (b.y1 / TILE + 0.6) | 0); y++) for (let x = Math.max(0, (b.x0 / TILE - 0.6) | 0); x <= Math.min(W - 1, (b.x1 / TILE + 0.6) | 0); x++) seen[y * W + x] = 1;
  for (let o = 0; o < ink.length; o++) if (ink[o] > 0.05 && ink[o] < 0.45) { all++; if (!seen[o]) left++; }
  return all ? left / all : 0;
}
/* Adds the lines a second reading found where the first one saw nothing. */
function fillUp(r, more) {
  const lines = r.lines.slice(), boxes = r.lines.flatMap((l) => l.words.map((x) => x.bbox)); let good = r.good;
  for (const l of more.lines) {
    const words = l.words.filter(({ bbox: b }) => { const x = (b.x0 + b.x1) / 2, y = (b.y0 + b.y1) / 2; return !boxes.some((o) => x > o.x0 - 4 && x < o.x1 + 4 && y > o.y0 - 4 && y < o.y1 + 4); });
    let sum = 0, n = 0; for (const x of words) { const k = letters(x.text); sum += x.confidence * k; n += k; } if (n < 2 || sum / n < 60) continue;
    const top = words[0].bbox.y0, x0 = words[0].bbox.x0, x1 = words[words.length - 1].bbox.x1; let at = 0;
    lines.forEach((o, i) => { const f = o.words[0], e = o.words[o.words.length - 1]; if (f && f.bbox.y0 <= top && f.bbox.x0 < x1 && e.bbox.x1 > x0) at = i + 1; });
    lines.splice(at, 0, { words, end: l.end }); good += n;
  }
  return { ...r, lines, good };
}
const textOf = (r) => r.lines.map((l) => l.words.map((x) => x.text.trim()).join(" ") + (l.end ? "\n" : "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();

/** Does the reader work on this phone at all? Reads a line of known text. */
async function selfTest(w) {
  const c = document.createElement("canvas"); c.width = 760; c.height = 120; const x = c.getContext("2d", { willReadFrequently: true }); x.fillStyle = "#fff"; x.fillRect(0, 0, 760, 120); x.fillStyle = "#000"; x.font = "44px Arial, sans-serif"; x.fillText("Test 12345 paper scan", 40, 76);
  const r = await look(w, greyOf(c), "block"); free(c); return textOf(r).slice(0, 40);
}
/** The picture of a page as the reader gets it, for a report. */
export async function readerView(page) {
  const c = await readable(page), { g, w, h } = noRules(flipDark(greyOf(c))), x = c.getContext("2d"), d = x.createImageData(w, h);
  for (let i = 0, k = 0; i < g.length; i++, k += 4) { d.data[k] = d.data[k + 1] = d.data[k + 2] = g[i]; d.data[k + 3] = 255; }
  x.putImageData(d, 0, 0); return c;
}
const simd = () => { try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; } };

let queue = Promise.resolve();
/** Fills in text, words and fields. Calls tell(0..1) along the way. */
export function readText(doc, lang, tell = () => {}) {
  const job = queue.then(async () => {
    const todo = doc.pages.filter(unread); if (!todo.length) return doc;
    let i = 0, from = 0, span = 1; report = (m) => { if (m.status === "recognizing text") tell(0.1 + (0.9 * (i + from + span * m.progress)) / todo.length); };
    busy++; tell(0.03);
    try {
      const w = await reader(model(lang)); tell(0.1);
      for (const p of todo) {
        const t0 = performance.now(), c = await readable(p), raw = greyOf(c); free(c); let ink = 0; for (let k = 0; k < raw.g.length; k += 7) if (raw.g[k] < 150) ink++;
        let plain = flipDark(raw), pic = noRules(plain), turn = 0; const tried = [], note = (what, x) => tried.push(what + ":" + x.good + "/" + Math.round(x.share * 100) + (x.upright < 0.8 ? "/" + Math.round(x.upright * 100) : "")), worth = (x) => x.good * x.share;
        from = 0; span = 0.6; let r = await look(w, pic, "page"); note("page", r);
        // Which way is up shows in the reading itself. Only a page that reads badly, or
        // whose lines run up and down, is tried in the other directions.
        if (r.good < 12 || r.share < 0.7 || r.upright < 0.5) {
          // The directions are compared with each other: on a poor photo even the right
          // one reads only half of the words, but still far more than the wrong ones.
          const side = r.upright < 0.5, ways = side ? [] : [{ v: worth(await look(w, densest(pic), "block")), turn: 0 }]; from = 0.6; span = 0.05;
          for (const q of side ? [1, 3] : [2, 1, 3]) { const x = await look(w, densest(turnGrey(pic, q)), "block"); note("turn" + q, x); ways.push({ v: x.good > 8 ? worth(x) : 0, turn: q, sure: x.share > 0.6 }); }
          const [best, next] = ways.sort((m, n) => n.v - m.v), clear = best.v > next.v * (best.sure ? 1.5 : 3);
          // No strip settles it and the page is hardly readable: read it whole the other ways before giving up.
          const order = clear ? (best.turn ? [best.turn] : []) : r.good < 12 || r.share < 0.35 ? [2, 1, 3] : [];
          for (const q of order) {
            from = 0.7; span = 0.2; const other = turnGrey(pic, q), x = await look(w, other, "page"); note("page" + q, x);
            if (worth(x) > worth(r) * (side ? 0.6 : 1.2) && (clear || (x.good >= 12 && x.share > 0.5))) { r = x; turn = q; plain = turnGrey(plain, q); pic = other; break; }
          }
        }
        if (turn) { p.turn = (p.turn + turn) % 4; await lookAgain(p, null, true); }
        if (r.good >= 12 && r.share >= 0.7) p.sure = true;
        // Scattered print, or lines passed over: look again without expecting paragraphs.
        const gone = missed(pic, r); tried.push("missed:" + Math.round(gone * 100)); if (r.good < 24 || r.share < 0.92 || gone > 0.12) {
          from = 0.7; span = 0.28; const x = await look(w, plain, "loose"); note("loose", x);
          r = worth(x) > worth(r) * 1.5 ? fillUp(x, r) : fillUp(r, x);
        }
        const text = textOf(r), words = [], kx = p.w / pic.w, ky = p.h / pic.h; for (const l of r.lines) for (const x of l.words) words.push({ t: x.text.trim(), x: x.bbox.x0 * kx, y: x.bbox.y0 * ky, w: (x.bbox.x1 - x.bbox.x0) * kx, h: (x.bbox.y1 - x.bbox.y0) * ky });
        const empty = ink / (raw.g.length / 7) < 0.0004;
        const some = r.good >= 4 ? r.share > 0.2 : r.good > 0 && r.share > 0.7;
        p.text = some ? text : ""; p.poor = !some && !empty; p.shaky = some && r.share < 0.75; p.read = true; p.reader = READER; i++;
        p.how = { size: pic.w + "x" + pic.h, ink: +((ink / (raw.g.length / 7)) * 100).toFixed(1), tried: tried.join(" "), conf: Math.round(r.conf), s: Math.round((performance.now() - t0) / 100) / 10, simd: simd(), lang: model(lang) };
        if (p.poor || p.shaky) p.how.raw = r.raw.replace(/\s+/g, " ").trim().slice(0, 1200);
        if (p.poor || p.shaky) p.how.test = await selfTest(w).catch((e) => "! " + (e && e.message));
        trace("metin", { ...p.how, raw: undefined, kelime: words.length });
        await saveFiles([[p.id + ":words", new Blob([JSON.stringify(p.poor ? [] : words)], { type: "application/json" })]]);
      }
      if (!doc.fields) doc.fields = readFields(doc.pages.map((p) => p.text || "").join("\n"));
      if (!doc.kindSet && doc.kind === "document" && doc.fields.total !== null && (doc.fields.number || doc.fields.tax !== null)) doc.kind = "invoice";
      await saveDoc(doc); return doc;
    } finally { busy--; rest(); }
  });
  queue = job.catch(() => {}); return job;
}
