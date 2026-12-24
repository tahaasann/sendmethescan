// Setting the four corners by hand, with a magnifier under the finger.
import { h, iconButton, button } from "./ui.js";
import { t } from "./i18n.js";
import { canvasOf, findIn, WHOLE } from "./pictures.js";

const NAMES = ["Top left corner", "Top right corner", "Bottom right corner", "Bottom left corner"];
const START = [[0.08, 0.08], [0.92, 0.08], [0.92, 0.92], [0.08, 0.92]];

export function cropScreen({ canvas, quad, missed, back, use }) {
  let q = (quad || START).map((p) => [...p]);
  const view = canvasOf(canvas, canvas.width, canvas.height, 1400); view.className = "crop-photo";
  const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg"), shape = document.createElementNS(NS, "path"), edge = document.createElementNS(NS, "polygon");
  svg.setAttribute("viewBox", "0 0 1000 1000"); svg.setAttribute("preserveAspectRatio", "none"); svg.setAttribute("aria-hidden", "true"); shape.setAttribute("class", "crop-out"); edge.setAttribute("class", "crop-edge"); svg.append(shape, edge);
  const loupe = h("canvas.loupe", { hidden: true, width: 220, height: 220, "aria-hidden": "true" });
  const dots = NAMES.map((n, i) => h("button.crop-dot", { type: "button", "aria-label": t(n), onpointerdown: (e) => grab(e, i), onkeydown: (e) => nudge(e, i) }));
  const stage = h("div.crop-stage", null, view, svg, dots, loupe);
  const el = h("section.screen.crop", { "aria-label": t("Set the corners") },
    h("header.bar", null, iconButton("back", t("Back"), () => back()), h("h1", null, t("Set the corners"))),
    h("p.crop-hint", null, t(missed ? "Edges not found. Drag the corners onto the paper." : "Drag the four corners onto the edges of the paper.")),
    h("div.crop-room", null, stage),
    h("footer.dock", null, h("div.row", null, button(t("Whole photo"), () => { q = WHOLE.map((p) => [...p]); draw(); }, ".quiet"), button(t("Find edges"), async () => { const p = await findIn(canvas, true); if (p && p.sure) { q = p.quad.map((c) => [...c]); draw(); } }, ".quiet")), button(t("Use these corners"), () => use(q), ".primary.wide", "check")));

  function draw() {
    const pts = q.map(([x, y]) => `${x * 1000},${y * 1000}`); edge.setAttribute("points", pts.join(" ")); shape.setAttribute("d", `M0 0H1000V1000H0Z M${pts.join(" L")}Z`);
    dots.forEach((d, i) => { d.style.left = q[i][0] * 100 + "%"; d.style.top = q[i][1] * 100 + "%"; });
  }
  // Corners may not cross: every turn has to go the same way.
  const fine = (n) => n.every((p, i) => { const a = n[(i + 1) % 4], b = n[(i + 2) % 4]; return (a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0]) > 0.002; });
  function move(i, x, y) { const n = q.map((p) => [...p]); n[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))]; if (fine(n)) { q = n; draw(); } }
  function grab(e, i) {
    e.preventDefault(); const dot = dots[i], box = stage.getBoundingClientRect(), ox = q[i][0] * box.width + box.left - e.clientX, oy = q[i][1] * box.height + box.top - e.clientY;
    dot.setPointerCapture(e.pointerId); dot.focus({ preventScroll: true }); dot.classList.add("held"); loupe.hidden = false;
    const zoom = () => {
      const c = loupe.getContext("2d"), s = view.width * 0.16, k = 220 / s; c.fillStyle = "#16233f"; c.fillRect(0, 0, 220, 220); c.drawImage(view, q[i][0] * view.width - s / 2, q[i][1] * view.height - s / 2, s, s, 0, 0, 220, 220);
      c.strokeStyle = "#ffd531"; c.lineWidth = 3; c.lineJoin = "round"; c.beginPath(); for (const j of [(i + 3) % 4, i, (i + 1) % 4]) { const X = 110 + (q[j][0] - q[i][0]) * view.width * k, Y = 110 + (q[j][1] - q[i][1]) * view.height * k; j === (i + 3) % 4 ? c.moveTo(X, Y) : c.lineTo(X, Y); } c.stroke();
      loupe.classList.toggle("right", q[i][0] < 0.5 && q[i][1] < 0.5);
    };
    const go = (m) => { move(i, (m.clientX + ox - box.left) / box.width, (m.clientY + oy - box.top) / box.height); zoom(); };
    const end = () => { dot.removeEventListener("pointermove", go); dot.classList.remove("held"); loupe.hidden = true; };
    dot.addEventListener("pointermove", go); dot.addEventListener("pointerup", end, { once: true }); dot.addEventListener("pointercancel", end, { once: true }); zoom();
  }
  function nudge(e, i) { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); const s = e.shiftKey ? 0.02 : 0.004; move(i, q[i][0] + d[0] * s, q[i][1] + d[1] * s); }

  // Fit the photo into the room that is left on the screen.
  const fit = () => { const r = stage.parentNode.getBoundingClientRect(), k = Math.min((r.width - 32) / view.width, (r.height - 28) / view.height); stage.style.width = view.width * k + "px"; stage.style.height = view.height * k + "px"; };
  addEventListener("resize", fit); draw(); requestAnimationFrame(fit);
  return { el, stop: () => { removeEventListener("resize", fit); view.width = view.height = 1; } };
}
