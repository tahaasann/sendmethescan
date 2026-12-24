import { t } from "./i18n.js";

/** Small element builder. Text always goes in as text, never as HTML. */
export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split("."), el = document.createElement(name || "div");
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && !["list", "role", "type"].includes(k) && typeof v !== "string") el[k] = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids); return el;
}
const add = (el, kids) => { for (const k of kids.flat(9)) if (k != null && k !== false) el.append(k instanceof Node ? k : String(k)); };

const PATHS = {
  back: "M15 5l-7 7 7 7", close: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14", check: "M5 12.5l4.5 4.5L19 7.5", next: "M9 5l7 7-7 7",
  gear: "M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4", send: "M12 15V4M8 7.5L12 3.5l4 4M5 13v6.5h14V13", save: "M12 4v11M8 11.5l4 4 4-4M5 19.5h14",
  bin: "M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7", turn: "M19 12a7 7 0 1 1-2.3-5.2M19 4v4.2h-4.2", crop: "M7 3v14h14M3 7h14v14", photo: "M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9h.01",
  camera: "M4 8h3.5L9 5.5h6L16.5 8H20v11H4zM12 16.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z", light: "M13 3L6 13.5h5L10.5 21 18 10h-5.5z", left: "M19 12H5M10 7l-5 5 5 5", right: "M5 12h14M14 7l5 5-5 5", copy: "M9 9h11v11H9zM5 15H4V4h11v1",
};
export function icon(name) {
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "icon"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", PATHS[name]); s.append(p); return s;
}
export const iconButton = (name, label, onclick, cls = "") => h("button.icon-button" + cls, { type: "button", "aria-label": label, title: label, onclick }, icon(name));
export const button = (label, onclick, cls = "", ic) => h("button.button" + cls, { type: "button", onclick }, ic && icon(ic), h("span", null, label));

let toastTimer;
export function toast(text, action) {
  const box = document.getElementById("toast"); clearTimeout(toastTimer);
  box.replaceChildren(h("span", null, text), action ? h("button", { type: "button", onclick: () => { box.classList.remove("on"); action.run(); } }, action.label) : "");
  box.classList.add("on"); if (!action) toastTimer = setTimeout(() => box.classList.remove("on"), 4200);
}
export function fail(e) {
  console.error(e);
  toast(t(e && (e.name === "QuotaExceededError" || /quota/i.test(e.message || "")) ? "The phone is out of space. Delete some papers and try again." : "Something went wrong. Try again."));
}

let openSheet = null;
/** A panel from the bottom. Returns close(). */
export function sheet(title, build, onclosed) {
  openSheet?.();
  const before = document.activeElement, layer = document.getElementById("layer");
  const close = () => { if (openSheet !== close) return; openSheet = null; layer.replaceChildren(); layer.hidden = true; document.removeEventListener("keydown", keys, true); before?.focus?.(); onclosed?.(); };
  const panel = h("section.sheet", { role: "dialog", "aria-modal": "true", "aria-label": title, tabindex: "-1" }, h("header.sheet-head", null, h("h2", null, title), iconButton("close", t("Close"), () => close())), h("div.sheet-body"));
  const keys = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key !== "Tab") return;
    const f = [...panel.querySelectorAll("button,input,textarea,select,a[href]")].filter((x) => !x.disabled && x.offsetParent), a = f[0], z = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === a || document.activeElement === panel)) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
  layer.replaceChildren(h("div.shade", { onclick: () => close() }), panel); layer.hidden = false; openSheet = close;
  document.addEventListener("keydown", keys, true); add(panel.lastChild, [build(close, panel.lastChild)]); panel.focus();
  return close;
}
export const closeSheet = () => { if (!openSheet) return false; openSheet(); return true; };

export const confirmDelete = (title, text, run) => sheet(title, (close) => [text && h("p.muted", null, text), h("div.row", null, button(t("Cancel"), () => close(), ".quiet"), button(t("Delete"), () => { close(); run(); }, ".danger", "bin"))]);

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const a = h("textarea", { "aria-hidden": "true" }); a.value = text; document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
  toast(t("Copied"));
}
