// Photos in, straightened pages out. The heavy work happens in a worker.
//
// Each page keeps its photo (:src), a screen-sized flat copy without any look
// (:base) and what is shown (:view, :thumb). The full-size page (:out) is made
// only when it is sent, so changing the look stays quick on old phones.
import { saveFiles, readFile, uid } from "./store.js";
import { pageSize } from "./vision.js";
import { trace } from "./trace.js";

const worker = new Worker(new URL("./vision-worker.js", import.meta.url), { type: "module" });
const waiting = new Map(); let count = 0;
worker.onmessage = ({ data }) => { const w = waiting.get(data.id); waiting.delete(data.id); if (w) data.error ? w.no(new Error(data.error)) : w.ok(data); };
worker.onerror = () => { for (const w of waiting.values()) w.no(new Error("worker")); waiting.clear(); };
const ask = (msg, move) => new Promise((ok, no) => { const id = ++count; waiting.set(id, { ok, no }); worker.postMessage({ ...msg, id }, move); });

export const LONGEST = 3000, VIEW = 1280, FULL = 2600, READ = 1700;
export function canvasOf(source, w, h, max = LONGEST) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext("2d", { willReadFrequently: true }).drawImage(source, 0, 0, c.width, c.height);
  return c;
}
export const free = (c) => { c.width = c.height = 1; }; // iPhones run out of canvas memory otherwise
export const toBlob = (c, type = "image/jpeg", q = 0.86) => new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("picture"))), type, q));

// For small pictures: toBlob waits for a quiet moment in some browsers, up to a second.
function quickJpeg(c, q) { const s = atob(c.toDataURL("image/jpeg", q).split(",")[1]), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return new Blob([b], { type: "image/jpeg" }); }

export async function openPicture(blob, max = LONGEST) {
  const url = URL.createObjectURL(blob), img = new Image();
  try { img.src = url; await img.decode(); return canvasOf(img, img.naturalWidth, img.naturalHeight, max); }
  finally { URL.revokeObjectURL(url); }
}

const pixels = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data.buffer;
// Only as many dots as the flat page needs: a phone photo has many times more, and
// the graphics chip averages them down far quicker than the worker could.
function dots(c, quad, max) {
  const { H } = pageSize(quad, c.width, c.height, max), side = (i, j) => Math.hypot((quad[i][0] - quad[j][0]) * c.width, (quad[i][1] - quad[j][1]) * c.height), over = Math.max(side(0, 3), side(1, 2)) / H;
  if (over < 1.35) return { buf: pixels(c), w: c.width, h: c.height };
  const k = 1.2 / over, s = document.createElement("canvas"); s.width = Math.round(c.width * k); s.height = Math.round(c.height * k); const x = s.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, s.width, s.height);
  const out = { buf: pixels(s), w: s.width, h: s.height }; free(s); return out;
}
/** { quad, score, sure } or null. Without `sure` it is only a guess to start from. */
export async function findIn(canvas, fine) {
  const small = fine ? canvasOf(canvas, canvas.width, canvas.height, 1100) : canvas, buf = pixels(small);
  const { page } = await ask({ op: "find", buf, w: small.width, h: small.height, fine }, [buf]);
  if (small !== canvas) free(small);
  return page;
}

export const WHOLE = [[0, 0], [1, 0], [1, 1], [0, 1]];

export function turned(source, w, h, turn) {
  const c = document.createElement("canvas"), side = turn % 2; c.width = side ? h : w; c.height = side ? w : h;
  const x = c.getContext("2d"); x.translate(c.width / 2, c.height / 2); x.rotate((turn * Math.PI) / 2); x.drawImage(source, -w / 2, -h / 2); return c;
}
function paint(buf, w, h, turn) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").putImageData(new ImageData(new Uint8ClampedArray(buf), w, h), 0, 0);
  if (!turn) return c; const t = turned(c, w, h, turn); free(c); return t;
}
async function keepView(page, c, show, base) {
  const view = quickJpeg(c, 0.88); show?.(view); // on screen first, stored after
  const thumb = canvasOf(c, c.width, c.height, 360), files = [[page.id + ":view", view], [page.id + ":thumb", quickJpeg(thumb, 0.8)]]; free(c); free(thumb);
  if (base) { const b = paint(base.buf, base.w, base.h, 0); files.push([page.id + ":base", quickJpeg(b, 0.92)]); free(b); }
  await saveFiles(files);
}
function measure(page) { const { W, H } = pageSize(page.quad, page.sw, page.sh, FULL), side = page.turn % 2; page.w = side ? H : W; page.h = side ? W : H; }
const forget = (page) => { page.read = page.poor = page.shaky = false; page.text = null; page.how = null; };

let last = { id: "", rev: 0, buf: null, w: 0, h: 0 }; // the flat copy of the page being looked at
const keepBase = (page, buf, w, h) => (last = { id: page.id, buf, w, h });

/** Cuts and straightens the photo again, after new corners. show(view) comes before storing. */
export async function cutPage(page, show, canvas, upright = false) {
  const src = canvas || (await openPicture(await readFile(page.id + ":src"))), t0 = performance.now(); page.sw = src.width; page.sh = src.height;
  const px = dots(src, page.quad, VIEW), r = await ask({ op: "flat", ...px, quad: page.quad, filter: page.filter, max: VIEW, base: true, upright }, [px.buf]);
  if (!canvas) free(src);
  if (r.up) { page.turn = r.up.turn; page.sure = r.up.sure; }
  forget(page); measure(page); keepBase(page, r.base, r.w, r.h);
  const c = paint(r.buf, r.w, r.h, page.turn), ms = Math.round(performance.now() - t0); await keepView(page, c, show, { buf: r.base, w: r.w, h: r.h });
  trace("sayfa", { ms, kayit: Math.round(performance.now() - t0), isci: r.ms, foto: page.sw + "x" + page.sh, sayfa: page.w + "x" + page.h, yon: r.up });
}

/** Applies page.filter and page.turn to the screen-sized copy. */
export async function lookAgain(page, show, turnedNow) {
  const t0 = performance.now();
  if (last.id !== page.id) {
    const b = await readFile(page.id + ":base"); if (!b) return cutPage(page, show); // saved by an earlier version
    const c = await openPicture(b); keepBase(page, pixels(c), c.width, c.height); free(c);
  }
  const { buf, w, h } = last, copy = buf.slice(0), r = await ask({ op: "look", buf: copy, w, h, filter: page.filter }, [copy]);
  if (turnedNow) forget(page); if (page.sw) measure(page);
  let ms = 0; await keepView(page, paint(r.buf, w, h, page.turn), (v) => { show?.(v); ms = performance.now() - t0; }); trace("gorunum", { ms: Math.round(ms), kayit: Math.round(performance.now() - t0), isci: r.ms, tur: page.filter });
}

/** `file` is the photo as it came from the phone; kept as it is, nothing gets lost. */
export async function newPage(canvas, quad, filter, file) {
  const page = { id: uid(), quad: quad || WHOLE, filter, turn: 0 }, photo = file && file.size < 9e6 && /jpe?g|png/.test(file.type) ? file.arrayBuffer().then((b) => new Blob([b], { type: file.type })) : toBlob(canvas, "image/jpeg", 0.9);
  await Promise.all([photo.then((b) => saveFiles([[page.id + ":src", b]])), cutPage(page, null, canvas, filter === "clean")]);
  return page;
}

async function render(page, filter, max) {
  const src = await openPicture(await readFile(page.id + ":src")), px = dots(src, page.quad, max); free(src);
  const r = await ask({ op: "flat", ...px, quad: page.quad, filter, max }, [px.buf]); return paint(r.buf, r.w, r.h, page.turn);
}
/** The page at full size, as a JPEG. */
export async function fullPage(page) {
  const mark = [page.filter, page.turn, page.quad.flat().map((v) => v.toFixed(4))].join("|");
  if (page.outFor === mark) { const b = await readFile(page.id + ":out"); if (b) return b; }
  const t0 = performance.now(), c = await render(page, page.filter, FULL), b = await toBlob(c); page.w = c.width; page.h = c.height; free(c);
  await saveFiles([[page.id + ":out", b]]); page.outFor = mark; trace("tamboy", { ms: Math.round(performance.now() - t0), kb: Math.round(b.size / 1024) }); return b;
}
/** The page as the text reader likes it. */
export const readable = (page) => render(page, "clean", READ);
