// The live camera. One stream is kept for the whole visit: installed iPhone
// apps may ask for permission again each time a new one is opened.
import { h, icon, iconButton, button, toast, fail } from "./ui.js";
import { t } from "./i18n.js";
import { canvasOf, findIn, openPicture } from "./pictures.js";

let stream = null, asking = null;
async function getStream() {
  const track = stream?.getVideoTracks()[0];
  if (track && track.readyState === "live") { track.enabled = true; return stream; }
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
  asking ||= navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } } }).finally(() => (asking = null));
  return (stream = await asking);
}
export function releaseCamera() { stream?.getTracks().forEach((k) => k.stop()); stream = null; }

const inTime = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]);

/** Lets the person pick or take photos with the phone's own screens. */
export function pickPhotos(useCamera, onfiles) {
  const input = h("input", { type: "file", accept: "image/*", hidden: true, tabindex: "-1" });
  if (useCamera) input.setAttribute("capture", "environment"); else input.multiple = true;
  input.addEventListener("change", () => { const f = [...input.files]; input.remove(); if (f.length) onfiles(f); });
  document.body.append(input); input.click();
}

/**
 * take(canvas, quad|null) is called for every picture and may return a promise.
 * Returns { el, stop }.
 */
export function cameraScreen({ take, done, back, title }) {
  const video = h("video", { muted: true, autoplay: true, playsInline: true, playsinline: "", "aria-hidden": "true" }), lines = h("canvas.found", { "aria-hidden": "true" });
  const hint = h("p.camera-hint", { role: "status" }, t("Point at the paper")), strip = h("button.camera-done", { type: "button", hidden: true, onclick: () => finish() });
  const shutter = h("button.shutter", { type: "button", "aria-label": t("Take the picture"), disabled: true, onclick: () => shoot() }, h("span"));
  const lamp = iconButton("light", t("Light"), () => setLamp(!lit), ".on-dark"); lamp.hidden = true;
  const trouble = h("div.camera-trouble", { hidden: true }, h("h2", null, t("The camera did not open.")), h("p", null, t("Allow the camera in your browser settings, or use one of these.")), button(t("Take a photo"), () => pickPhotos(true, files), ".primary", "camera"), button(t("Choose photos"), () => pickPhotos(false, files), "", "photo"));
  const el = h("section.camera", { "aria-label": title }, video, lines, h("div.flash"),
    h("header", null, iconButton("back", t("Back"), () => back(), ".on-dark"), h("h1", null, title), lamp), trouble, hint,
    h("footer", null, h("div.camera-side", null, h("button.camera-pick", { type: "button", onclick: () => pickPhotos(false, files) }, icon("photo"), h("span", null, t("From gallery"))), h("button.camera-pick", { type: "button", onclick: () => pickPhotos(true, files) }, icon("camera"), h("span", null, t("Phone camera")))), shutter, h("div.camera-side.end", null, strip)));

  let alive = true, live = null, seen = 0, busy = 0, count = 0, lit = false, timer = 0, shooting = false, pending = Promise.resolve();
  const probe = document.createElement("canvas");

  async function start() {
    try {
      const s = await getStream(); if (!alive) return;
      trouble.hidden = true; el.classList.remove("no-camera"); video.srcObject = s; await video.play().catch(() => {});
      lamp.hidden = !s.getVideoTracks()[0].getCapabilities?.().torch; shutter.disabled = false; loop();
    } catch (e) { if (alive) { trouble.hidden = false; hint.hidden = true; shutter.disabled = true; el.classList.add("no-camera"); } }
  }
  async function setLamp(on) { try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); lit = on; lamp.classList.toggle("lit", on); } catch { lamp.hidden = true; } }

  async function loop() {
    if (!alive) return;
    if (video.videoWidth && !document.hidden && !shooting) try {
      const k = 240 / Math.max(video.videoWidth, video.videoHeight); probe.width = Math.round(video.videoWidth * k); probe.height = Math.round(video.videoHeight * k);
      probe.getContext("2d", { willReadFrequently: true }).drawImage(video, 0, 0, probe.width, probe.height);
      const page = await findIn(probe), now = performance.now();
      if (page) { live = live ? live.map((p, i) => { const q = page.quad[i], far = Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.06, m = far ? 1 : 0.6; return [p[0] + (q[0] - p[0]) * m, p[1] + (q[1] - p[1]) * m]; }) : page.quad; seen = now; }
      else if (now - seen > 700) live = null;
      draw();
    } catch (e) { console.error(e); }
    if (alive) timer = setTimeout(loop, 130);
  }
  function draw() {
    const W = el.clientWidth, H = el.clientHeight, r = Math.min(2, devicePixelRatio || 1);
    if (lines.width !== Math.round(W * r) || lines.height !== Math.round(H * r)) { lines.width = Math.round(W * r); lines.height = Math.round(H * r); }
    const x = lines.getContext("2d"); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, W, H);
    const label = t(live ? "Paper found" : "Point at the paper"); if (hint.textContent !== label && !busy) hint.textContent = label;
    if (!live) return;
    // The video fills the screen, so part of it is cut off at the sides.
    const k = Math.max(W / video.videoWidth, H / video.videoHeight), w = video.videoWidth * k, v = video.videoHeight * k;
    const p = live.map(([a, b]) => [a * w + (W - w) / 2, b * v + (H - v) / 2]);
    x.beginPath(); p.forEach((q, i) => (i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]))); x.closePath();
    x.fillStyle = "rgba(255,213,49,.16)"; x.fill(); x.lineWidth = 2; x.strokeStyle = "rgba(255,213,49,.7)"; x.stroke();
    x.lineWidth = 6; x.lineCap = x.lineJoin = "round"; x.strokeStyle = "#ffd531";
    p.forEach((c, i) => { const a = p[(i + 3) % 4], b = p[(i + 1) % 4], arm = (q) => { const d = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1, l = Math.min(30, d * 0.3); return [c[0] + ((q[0] - c[0]) * l) / d, c[1] + ((q[1] - c[1]) * l) / d]; }; const s = arm(a), e = arm(b); x.beginPath(); x.moveTo(s[0], s[1]); x.lineTo(c[0], c[1]); x.lineTo(e[0], e[1]); x.stroke(); });
  }

  // A real photo is sharper than a video frame, where the browser offers one.
  async function photo() {
    const track = stream.getVideoTracks()[0];
    if (window.ImageCapture && ImageCapture.prototype.takePhoto) try { return { canvas: await openPicture(await inTime(new ImageCapture(track).takePhoto(), 2500)), hint: null }; } catch {}
    return { canvas: canvasOf(video, video.videoWidth, video.videoHeight), hint: live };
  }
  async function shoot() {
    if (shooting || shutter.disabled) return;
    shooting = true; shutter.disabled = true; el.classList.remove("flashing"); void el.offsetWidth; el.classList.add("flashing"); navigator.vibrate?.(15);
    try { const shot = await photo(); handle(shot.canvas, shot.hint); } catch (e) { fail(e); }
    shooting = false; shutter.disabled = false;
  }
  async function files(list) {
    for (const f of list) try { const c = await openPicture(f); handle(c, null); await pending; } catch (e) { fail(e); }
    if (alive && list.length && !el.contains(document.activeElement)) shutter.focus();
  }
  function handle(canvas, near) {
    busy++; hint.hidden = false; hint.textContent = t("Working on it"); el.classList.add("busy");
    pending = pending.then(async () => {
      const page = await findIn(canvas, true), ok = await take(canvas, page ? page.quad : near); canvas.width = canvas.height = 1;
      if (ok) { count++; strip.hidden = false; strip.replaceChildren(ok.thumb ? h("img", { src: ok.thumb, alt: "" }) : "", h("b", null, String(count)), h("span", null, t("Done"))); }
    }).catch(fail).finally(() => { busy--; if (!busy) { el.classList.remove("busy"); hint.textContent = t(live ? "Paper found" : "Point at the paper"); hint.hidden = !trouble.hidden; } });
  }
  async function finish() { strip.disabled = true; await pending; strip.disabled = false; if (count) done(); }
  function stop() { alive = false; clearTimeout(timer); if (lit) setLamp(false); video.srcObject = null; stream?.getVideoTracks().forEach((k) => (k.enabled = false)); }
  const wake = () => { if (alive && !document.hidden) { if (stream?.getVideoTracks()[0]?.readyState !== "live") start(); else video.play().catch(() => {}); } };
  document.addEventListener("visibilitychange", wake);
  start();
  return { el, stop: () => { document.removeEventListener("visibilitychange", wake); stop(); } };
}
