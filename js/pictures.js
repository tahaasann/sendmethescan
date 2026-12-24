// Photos in, straightened pages out. The heavy work happens in a worker.
import { saveFiles, readFile, uid } from "./store.js";

const worker = new Worker(new URL("./vision-worker.js", import.meta.url), { type: "module" });
const waiting = new Map(); let count = 0;
worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (w) data.error ? w.no(new Error(data.error)) : w.ok(data); };
worker.onerror = () => { for (const w of waiting.values()) w.no(new Error("worker")); waiting.clear(); };
const ask = (msg, move) => new Promise((ok, no) => { const id = ++count; waiting.set(id, { ok, no }); worker.postMessage({ ...msg, id }, move); });

export const LONGEST = 3000;
export function canvasOf(source, w, h, max = LONGEST) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, c.width, c.height);
  return c;
}
const free = (c) => { c.width = c.height = 1; }; // iPhones run out of canvas memory otherwise
export const toBlob = (c, type = "image/jpeg", q = 0.86) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("picture"))), type, q));

export async function openPicture(blob, max = LONGEST) {
  const url = URL.createObjectURL(blob), img = new Image();
  try { img.src = url; await img.decode(); return canvasOf(img, img.naturalWidth, img.naturalHeight, max); }
  finally { URL.revokeObjectURL(url); }
}

const pixels = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer;
export async function findIn(canvas, fine) {
  const small = fine ? canvasOf(canvas, canvas.width, canvas.height, 1100) : canvas, buf = pixels(small);
  const { page } = await ask({ op: "find", buf, w: small.width, h: small.height, fine }, [buf]);
  if (small !== canvas) free(small);
  return page;
}

export const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]];

/** Cuts, straightens, cleans and turns the photo, then stores the result. */
export async function renderPage(page, canvas) {
  const src = canvas || (await openPicture(await readFile(page.id + ":src"))), buf = pixels(src);
  const r = await ask({ op: "flat", buf, w: src.width, h: src.height, quad: page.quad, filter: page.filter, max: 2600 }, [buf]);
  if (!canvas) free(src);
  let c = document.createElement("canvas"); c.width = r.w; c.height = r.h;
  c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(r.buf), r.w, r.h), 0, 0);
  if (page.turn) {
    const t = document.createElement("canvas"), side = page.turn % 2; t.width = side ? r.h : r.w; t.height = side ? r.w : r.h;
    const x = t.getContext("2d"); x.translate(t.width / 2, t.height / 2); x.rotate((page.turn * Math.PI) / 2); x.drawImage(c, -r.w / 2, -r.h / 2); free(c); c = t;
  }
  page.w = c.width; page.h = c.height; page.read = false; page.text = null; page.rev = (page.rev || 0) + 1;
  const thumb = canvasOf(c, c.width, c.height, 360);
  await saveFiles([[page.id + ":out", await toBlob(c)], [page.id + ":thumb", await toBlob(thumb, "image/jpeg", 0.8)]]);
  free(c); free(thumb);
  return page;
}

export async function newPage(canvas, quad, filter) {
  const page = { id: uid(), quad: quad || WHOLE, filter, turn: 0 };
  await saveFiles([[page.id + ":src", await toBlob(canvas, "image/jpeg", 0.9)]]);
  return renderPage(page, canvas);
}
