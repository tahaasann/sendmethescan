// Reads print on the phone itself. The reader is large, so it is fetched only
// when somebody first asks for text.
import { readFile, saveFiles, saveDoc } from "./store.js";
import { readFields } from "./fields.js";

let ready = null, langs = "", idle = 0, report = () => {};
async function reader(want) {
  clearTimeout(idle);
  if (ready && langs === want) return ready;
  if (ready) (await ready).terminate();
  langs = want;
  ready = (async () => {
    const { default: T } = await import("../vendor/tesseract/tesseract.esm.min.js"), at = new URL("../vendor/tesseract/", import.meta.url).href;
    return T.createWorker(want.split("+"), 1, { workerPath: at + "worker.min.js", corePath: at, langPath: at.slice(0, -1), workerBlobURL: false, cacheMethod: "none", gzip: true, logger: (m) => report(m), errorHandler: () => {} });
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
const rest = () => { clearTimeout(idle); idle = setTimeout(async () => { const w = ready; ready = null; if (w) (await w).terminate(); }, 45000); };

export const needsText = (doc) => doc.pages.some((p) => p.text == null);
let queue = Promise.resolve();
/** Fills in text, words and fields. Calls tell(0..1) along the way. */
export function readText(doc, lang, tell = () => {}) {
  const job = queue.then(async () => {
    const todo = doc.pages.filter((p) => p.text == null); if (!todo.length) return doc;
    let i = 0; report = (m) => { if (m.status === "recognizing text") tell(0.12 + (0.88 * (i + m.progress)) / todo.length); };
    tell(0.03); const w = await reader(lang === "tr" ? "tur+eng" : "eng"); tell(0.12);
    for (const p of todo) {
      const { data } = await w.recognize(await readFile(p.id + ":out"), {}, { text: true, blocks: true });
      const words = [];
      for (const b of data.blocks || []) for (const g of b.paragraphs) for (const l of g.lines) for (const x of l.words) if (x.confidence > 25 && x.text.trim()) words.push({ t: x.text.trim(), x: x.bbox.x0, y: x.bbox.y0, w: x.bbox.x1 - x.bbox.x0, h: x.bbox.y1 - x.bbox.y0 });
      await saveFiles([[p.id + ":words", new Blob([JSON.stringify(words)], { type: "application/json" })]]); p.read = true; p.text = data.text.replace(/\n{3,}/g, "\n\n").trim(); i++;
    }
    if (!doc.fields) doc.fields = readFields(doc.pages.map((p) => p.text).join("\n"));
    if (!doc.kindSet && doc.kind === "document" && doc.fields.total !== null && (doc.fields.number || doc.fields.tax !== null)) doc.kind = "invoice";
    await saveDoc(doc); rest(); return doc;
  });
  queue = job.catch(() => {}); return job;
}
