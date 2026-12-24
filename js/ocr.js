// Reads print on the phone itself. The reader is large, so it is fetched only
// when somebody first asks for text.
import { saveFiles, saveDoc } from "./store.js";
import { readable, turned, lookAgain, free } from "./pictures.js";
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
    // White on black print is rare; looking for it doubles the time on a poor photo.
    await w.setParameters({ tessedit_do_invert: "0" }); try { localStorage["smts.reader"] = "1"; } catch {}
    trace("okuyucu", { ms: Math.round(performance.now() - t0), dil: want }); return w;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
const rest = () => { clearTimeout(idle); idle = setTimeout(async () => { const w = ready; ready = null; if (w) (await w).terminate(); }, 45000); };
const model = (lang) => (lang === "tr" ? "tur" : "eng");
/** Gets the reader going early, once it has been used on this phone before. */
export function warmUp(lang) { try { if (localStorage["smts.reader"]) reader(model(lang)).then(rest, () => {}); } catch {} }

export const needsText = (doc) => doc.pages.some((p) => p.text == null);

// The strip of the page with the most print on it, for a quick first look. Cut
// out as a picture: the reader's own rectangle option misreads turned pages.
function densest(c) {
  const s = document.createElement("canvas"); s.width = 60; s.height = 100; const x = s.getContext("2d"); x.drawImage(c, 0, 0, 60, 100); const d = x.getImageData(0, 0, 60, 100).data, row = new Float32Array(100);
  for (let i = 0; i < d.length; i += 4) row[(i / 240) | 0] += 255 - d[i + 1]; let best = 0, at = 0; for (let y = 0; y <= 84; y++) { let v = 0; for (let k = 0; k < 16; k++) v += row[y + k]; if (v > best) { best = v; at = y; } }
  const cut = document.createElement("canvas"); cut.width = c.width; cut.height = Math.round(c.height * 0.16); cut.getContext("2d").drawImage(c, 0, -Math.round((at / 100) * c.height)); return cut;
}

const GOOD = 62, POOR = 48;
let queue = Promise.resolve();
/** Fills in text, words and fields. Calls tell(0..1) along the way. */
export function readText(doc, lang, tell = () => {}) {
  const job = queue.then(async () => {
    const todo = doc.pages.filter((p) => p.text == null); if (!todo.length) return doc;
    let i = 0, from = 0, span = 1; report = (m) => { if (m.status === "recognizing text") tell(0.1 + (0.9 * (i + from + span * m.progress)) / todo.length); };
    tell(0.03); const w = await reader(model(lang)); tell(0.1);
    for (const p of todo) {
      const t0 = performance.now(); let c = await readable(p), first = null;
      if (!p.sure) {
        // Not certain which way is up: try a strip each way and keep the best.
        from = 0; span = 0.1; let best = { conf: -1, turn: 0 };
        for (const turn of [0, 2, 1, 3]) { const r = turn ? turned(c, c.width, c.height, turn) : c, cut = densest(r), { data } = await w.recognize(cut, {}, { text: true }), conf = data.text.trim().length > 8 ? data.confidence : 0; free(cut); if (turn) free(r); if (conf > best.conf) best = { conf, turn }; if (conf >= 78) break; }
        first = best; if (best.turn && best.conf >= GOOD) { const r = turned(c, c.width, c.height, best.turn); free(c); c = r; p.turn = (p.turn + best.turn) % 4; await lookAgain(p, null, true); }
        if (best.conf >= GOOD) p.sure = true;
      }
      let words = [], text = "", conf = first ? first.conf : 100;
      if (conf >= POOR) {
        from = first ? 0.1 : 0; span = 1 - from; const { data } = await w.recognize(c, {}, { text: true, blocks: true }); conf = data.confidence;
        if (conf >= POOR) {
          text = data.text.replace(/\n{3,}/g, "\n\n").trim(); const kx = p.w / c.width, ky = p.h / c.height;
          for (const b of data.blocks || []) for (const g of b.paragraphs) for (const l of g.lines) for (const x of l.words) if (x.confidence > 25 && x.text.trim()) words.push({ t: x.text.trim(), x: x.bbox.x0 * kx, y: x.bbox.y0 * ky, w: (x.bbox.x1 - x.bbox.x0) * kx, h: (x.bbox.y1 - x.bbox.y0) * ky });
        }
      }
      trace("metin", { ms: Math.round(performance.now() - t0), guven: Math.round(conf), ilk: first && Math.round(first.conf), kelime: words.length, resim: c.width + "x" + c.height }); free(c);
      // Guesses from a page too blurred to read would only mislead.
      p.poor = conf < POOR; p.text = text; p.read = true; i++;
      await saveFiles([[p.id + ":words", new Blob([JSON.stringify(words)], { type: "application/json" })]]);
    }
    if (!doc.fields) doc.fields = readFields(doc.pages.map((p) => p.text).join("\n"));
    if (!doc.kindSet && doc.kind === "document" && doc.fields.total !== null && (doc.fields.number || doc.fields.tax !== null)) doc.kind = "invoice";
    await saveDoc(doc); rest(); return doc;
  });
  queue = job.catch(() => {}); return job;
}
