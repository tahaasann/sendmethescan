// Browsers that offer no real photos (every iPhone) hand out video frames: few
// dots, smeared grain, too soft to read print from. There the phone's own camera
// app takes the picture. Elsewhere the live camera below does.
//
// The live camera is on only while this screen is looking for a paper: the
// phone shows a camera sign for as long as a stream exists, even a paused one.
import { h, icon, iconButton, button, fail } from "./ui.js";
import { t } from "./i18n.js";
import { canvasOf, findIn, openPicture, free } from "./pictures.js";
import { trace } from "./trace.js";

let stream = null, asking = null;
async function getStream() {
  if (stream?.getVideoTracks()[0]?.readyState === "live") return stream;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
  // Four by three is close to the shape of a sheet, so more of the picture is paper.
  asking ||= navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } } }).finally(() => (asking = null));
  return (stream = await asking);
}
export function releaseCamera() { stream?.getTracks().forEach((k) => k.stop()); stream = null; }

const realPhotos = () => !!(window.ImageCapture && ImageCapture.prototype.takePhoto);
export const usePhoneCamera = () => !realPhotos() && (navigator.maxTouchPoints || 0) > 1;

const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Lets the person pick or take photos with the phone's own screens. */
export function pickPhotos(useCamera, onfiles) {
  const input = h("input", { type: "file", accept: "image/*", hidden: true, tabindex: "-1" });
  if (useCamera) input.setAttribute("capture", "environment"); else input.multiple = true;
  input.addEventListener("change", () => { const f = [...input.files]; input.remove(); if (f.length) onfiles(f); });
  document.body.append(input); input.click();
}

// How crisp the middle of the picture is: a shaking hand smears fine detail.
function crispness(c) {
  const n = 256, d = c.getContext("2d").getImageData((c.width - n) >> 1, (c.height - n) >> 1, n, n).data; let s = 0;
  for (let y = 2; y < n - 2; y += 2) for (let x = 2; x < n - 2; x += 2) { const i = (y * n + x) * 4 + 1, v = 4 * d[i] - d[i - 8] - d[i + 8] - d[i - n * 8] - d[i + n * 8]; s += v * v; }
  return s;
}

/**
 * With `photos` (files) there is nothing to aim at: they are worked on at once.
 * take(canvas, quad|null, guess|null, file|null) stores one picture and resolves to true,
 * or to false when the person went back. done() follows once all are stored.
 * Returns { el, stop }.
 */
export function cameraScreen({ take, done, back, title, photos }) {
  const video = h("video", { muted: true, autoplay: true, playsInline: true, playsinline: "", "aria-hidden": "true" }), lines = h("canvas.found", { "aria-hidden": "true" }), still = h("canvas.still", { hidden: true, "aria-hidden": "true" });
  const hint = h("p.camera-hint", { role: "status" }, t("Point at the paper"));
  const shutter = h("button.shutter", { type: "button", "aria-label": t("Take the picture"), disabled: true, onclick: () => shoot() }, h("span"));
  const lamp = iconButton("light", t("Light"), () => setLamp(!lit), ".on-dark"); lamp.hidden = true;
  const trouble = h("div.camera-trouble", { hidden: true }, h("h2", null, t("The camera did not open.")), h("p", null, t("Allow the camera in your browser settings, or use one of these.")), button(t("Take a photo"), () => pickPhotos(true, files), ".primary", "camera"), button(t("Choose photos"), () => pickPhotos(false, files), "", "photo"));
  const finder = h("div.finder", null, video, lines, still, h("div.flash"), hint, trouble);
  const el = h("section.camera", { "aria-label": title }, h("header", null, iconButton("back", t("Back"), () => back(), ".on-dark"), h("h1", null, title), lamp), finder,
    h("footer", null, h("button.camera-pick", { type: "button", onclick: () => pickPhotos(false, files) }, icon("photo"), h("span", null, t("From gallery"))), shutter, h("button.camera-pick", { type: "button", onclick: () => pickPhotos(true, files) }, icon("camera"), h("span", null, t("Phone camera")))));

  let alive = true, live = null, seen = 0, working = false, lit = false, timer = 0, told = false;
  const probe = document.createElement("canvas");

  async function start() {
    try {
      const s = await getStream(); if (!alive || working) { releaseCamera(); return; }
      trouble.hidden = true; el.classList.remove("no-camera"); still.hidden = true; hint.hidden = false; hint.textContent = t("Point at the paper"); video.srcObject = s; await video.play().catch(() => {});
      lamp.hidden = !s.getVideoTracks()[0].getCapabilities?.().torch; shutter.disabled = false; clearTimeout(timer); loop();
    } catch (e) { trace("kamera", { hata: String(e && e.name) }); if (alive && !working) { trouble.hidden = false; hint.hidden = true; shutter.disabled = true; el.classList.add("no-camera"); } }
  }
  /** Turns the camera off for good; the last picture may stay on screen. */
  function off() { clearTimeout(timer); lit = false; lamp.classList.remove("lit"); lamp.hidden = true; shutter.disabled = true; video.srcObject = null; releaseCamera(); live = null; lines.getContext("2d").clearRect(0, 0, lines.width, lines.height); }
  async function setLamp(on) { try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); lit = on; lamp.classList.toggle("lit", on); } catch { lamp.hidden = true; } }

  async function loop() {
    if (!alive || working) return; const t0 = performance.now();
    if (video.videoWidth && !document.hidden) try {
      const k = 480 / Math.max(video.videoWidth, video.videoHeight), w = Math.round(video.videoWidth * k), v = Math.round(video.videoHeight * k); if (probe.width !== w || probe.height !== v) { probe.width = w; probe.height = v; }
      probe.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, w, v); const t1 = performance.now();
      const page = await findIn(probe), now = performance.now(); if (!alive || working) return;
      if (page && page.sure) { live = live ? live.map((p, i) => { const q = page.quad[i], far = Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.06, m = far ? 1 : 0.6; return [p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m]; }) : page.quad; seen = now; }
      else if (now - seen > 700) live = null;
      draw(); if (!told) { told = true; trace("kamera", { video: video.videoWidth + "x" + video.videoHeight, kare: Math.round(t1 - t0), bulma: Math.round(now - t1), puan: page && +page.score.toFixed(2), enCok: (() => { const c = stream?.getVideoTracks()[0]?.getCapabilities?.(); return c && c.width ? c.width.max + "x" + c.height.max : "?"; })() }); }
    } catch (e) { console.error(e); }
    // A slow phone gets breathing room between looks, so the picture stays smooth.
    if (alive && !working) timer = setTimeout(loop, Math.min(450, Math.max(110, (performance.now() - t0) * 1.3)));
  }
  function draw() {
    const W = finder.clientWidth, H = finder.clientHeight, r = Math.min(2, devicePixelRatio || 1);
    if (lines.width !== Math.round(W * r) || lines.height !== Math.round(H * r)) { lines.width = Math.round(W * r); lines.height = Math.round(H * r); }
    const x = lines.getContext("2d"); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    const k = Math.min(W / video.videoWidth, H / video.videoHeight), w = video.videoWidth * k, v = video.videoHeight * k;
    const p = live && live.map(([a, b]) => [a * w + (W - w) / 2, b * v + (H - v) / 2]);
    // Small in the picture means few dots per letter, and blurred print.
    const size = live ? Math.abs((live[0][0] - live[2][0]) * (live[1][1] - live[3][1]) - (live[1][0] - live[3][0]) * (live[0][1] - live[2][1])) / 2 : 0;
    const label = t(!live ? "Point at the paper" : size < 0.3 ? "Come a little closer" : "Paper found"); if (hint.textContent !== label) hint.textContent = label;
    if (!p) return;
    x.beginPath(); p.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath();
    x.fillStyle = "rgba(255,213,49,.16)"; x.fill(); x.lineWidth = 2; x.strokeStyle = "rgba(255,213,49,.7)"; x.stroke();
    x.lineWidth = 6; x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#ffd531";
    p.forEach((c, i) => { const a = p[(i + 3) % 4], b = p[(i + 1) % 4], arm = (q) => { const d = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, l = Math.min(30, d * 0.3); return [c[0] + ((q[0] - c[0]) * l) / d, c[1] + ((q[1] - c[1]) * l) / d]; }; const s = arm(a), e = arm(b); x.beginPath(); x.moveTo(s[0], s[1]); x.lineTo(c[0], c[1]); x.lineTo(e[0], e[1]); x.stroke(); });
  }

  // A real photo is sharper than a video frame, where the browser offers one.
  // Otherwise the crispest of a few frames is kept, against a shaking hand.
  async function photo() {
    const track = stream.getVideoTracks()[0], w = video.videoWidth, v = video.videoHeight;
    if (realPhotos()) try { return await openPicture(await inTime(new ImageCapture(track).takePhoto(), 2500)); } catch {}
    let best = null, top = -1; const end = performance.now() + 420, seenAt = [];
    for (let i = 0; i < 5 && (i < 2 || performance.now() < end); i++) { if (i) await wait(45); const c = canvasOf(video, w, v), s = Math.min(w, v) > 300 ? crispness(c) : 0; seenAt.push(Math.round(s / 1e4)); if (s > top) { if (best) free(best); best = c; top = s; } else free(c); }
    trace("kareler", seenAt); return best;
  }
  async function shoot() {
    if (working || shutter.disabled) return;
    working = true; shutter.disabled = true; clearTimeout(timer); el.classList.remove("flashing"); void el.offsetWidth; el.classList.add("flashing"); navigator.vibrate?.(15);
    const near = live; try { const c = await photo(); hold(c); off(); await keep([[async () => c]], near); } catch (e) { working = false; fail(e); if (alive) start(); }
  }
  function files(list) { working = true; off(); keep(list.map((f) => [() => openPicture(f), f]), null).catch((e) => { working = false; fail(e); if (alive) photos ? back() : start(); }); }
  function hold(c) { const s = canvasOf(c, c.width, c.height, 1000); still.width = s.width; still.height = s.height; still.getContext("2d").drawImage(s, 0, 0); free(s); still.hidden = false; }
  async function keep(list, near) {
    el.classList.remove("no-camera"); trouble.hidden = true; hint.hidden = false; hint.textContent = t("Working on it"); el.classList.add("busy"); let stored = 0;
    for (const [i, [open, file]] of list.entries()) {
      if (list.length > 1) hint.textContent = t("Working on it") + ` ${i + 1}/${list.length}`;
      const c = await open(); if (!near) hold(c); const page = await findIn(c, true), sure = page && page.sure ? page.quad : near; trace("cekim", { boy: c.width + "x" + c.height, puan: page && +page.score.toFixed(2), kose: page && page.quad.flat().map((v) => +v.toFixed(3)) });
      if (await take(c, sure, page && page.quad, file)) stored++; free(c);
    }
    el.classList.remove("busy"); working = false; if (!alive) return; if (stored) done(); else if (photos) back(); else start();
  }
  const wake = () => { if (!alive || working || photos) return; if (document.hidden) { off(); hint.textContent = t("Point at the paper"); } else start(); };
  document.addEventListener("visibilitychange", wake);
  if (photos) files(photos); else start();
  return { el, stop: () => { document.removeEventListener("visibilitychange", wake); alive = false; off(); } };
}
