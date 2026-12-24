import { h, icon, iconButton, button, toast, fail, sheet, closeSheet, confirmDelete, copy } from "./ui.js";
import { t, lang, setLang, pagesText, dateText } from "./i18n.js";
import { uid, listDocs, getDoc, saveDoc, removeDoc, removePage, readFile } from "./store.js";
import { newPage, cutPage, lookAgain, fullPage, openPicture, findIn, free } from "./pictures.js";
import { cameraScreen, releaseCamera, pickPhotos, usePhoneCamera } from "./camera.js";
import { cropScreen } from "./crop.js";
import { needsText, readText, warmUp } from "./ocr.js";
import { readingReport } from "./report.js";
import { FORMATS, FIELD_NAMES, usesText, settings, saveSettings, filesFor, invoicesFile, backupFile, canShare, share, download, sendToSystem, isApple } from "./send.js";
import { parseAmount } from "./fields.js";
import { encodeRequest, decodeRequest, cleanRequest } from "./request.js";

const app = document.getElementById("app");
const KINDS = { document: ["Document", "Documents"], invoice: ["Invoice or receipt", "Invoices"], card: ["Card", "Cards"], picture: ["Picture", "Pictures"] };
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const pretty = (e) => { if (/Failed to fetch|import|NetworkError|Load failed|network/i.test(String(e?.message || e))) toast(t("The text reader could not be loaded. Check your connection.")); else fail(e); };

/* Moving between screens. The address never changes, because installed iPhone
   apps ask for the camera again when it does. */
const stack = []; let turn = 0;
async function show(entry) {
  const mine = ++turn, made = await entry.make(); if (mine !== turn) { made.stop?.(); return; }
  current?.stop?.(); current = made; app.replaceChildren(made.el); scrollTo(0, entry.y || 0);
  if (!entry.y) (made.el.querySelector("h1[tabindex]") || made.el).focus?.({ preventScroll: true });
}
let current = null;
const run = (entry) => show(entry).catch(fail);
function go(make) { const top = stack[stack.length - 1]; if (top) top.y = scrollY; stack.push({ make }); history.pushState({ n: stack.length }, ""); return run(stack[stack.length - 1]); }
function swap(make) { stack[stack.length - 1] = { make }; return run(stack[stack.length - 1]); }
const back = () => (stack.length > 1 ? history.back() : null);
const redraw = () => { const top = stack[stack.length - 1]; top.y = scrollY; return run(top); };
/** Lays a screen over the current one, which keeps running underneath. */
function over(build) {
  return new Promise((ok) => {
    let made; const entry = { over: true, value: null, close() { made.stop?.(); made.el.remove(); ok(entry.value); } };
    made = build((v) => { entry.value = v; history.back(); }); stack.push(entry); history.pushState({ n: stack.length }, ""); app.append(made.el);
  });
}
addEventListener("popstate", () => {
  if (closeSheet()) { history.pushState({ n: stack.length }, ""); return; }
  if (stack.length < 2) return;
  const gone = stack.pop(); if (gone.over) gone.close(); else run(stack[stack.length - 1]);
});

const urls = () => { const made = []; return { async get(key) { const b = await readFile(key); if (!b) return ""; const u = URL.createObjectURL(b); made.push(u); return u; }, clear: () => made.splice(0).forEach((u) => URL.revokeObjectURL(u)) }; };
const askCorners = (canvas, quad, missed) => over((done) => cropScreen({ canvas, quad, missed, back: () => done(null), use: (q) => done(q) }));
// Shows what is there at once and swaps in the full-size page when it is ready.
const zoom = (src, alt, page) => over((done) => {
  let url = ""; const img = h("img", { src, alt }), el = h("section.zoom", { tabindex: "-1", "aria-label": alt }, img, iconButton("close", t("Close"), () => done(null)));
  requestAnimationFrame(() => el.focus()); el.addEventListener("keydown", (e) => e.key === "Escape" && done(null));
  fullPage(page).then((b) => { if (!el.isConnected) return; url = URL.createObjectURL(b); const big = new Image(); big.src = url; return big.decode().then(() => { img.src = url; }); }).catch(() => {});
  return { el, stop: () => url && setTimeout(() => URL.revokeObjectURL(url), 500) };
});
const lookFor = (kind) => (kind === "picture" || kind === "card" ? "none" : "clean");
const freshDoc = (o = {}) => ({ id: uid(), name: o.name || t("Scan {date}", { date: dateText(Date.now()) }), kind: o.kind || "document", kindSet: !!o.kind, created: Date.now(), updated: 0, pages: [], fields: null });

/* Scanning. One picture, then straight to the result with the camera off. */
const scan = (job) => (usePhoneCamera() ? pickPhotos(true, (photos) => work(job, photos)) : work(job));
function work({ doc, name, kind, created, after, instead }, photos) {
  let d = doc;
  return go(() => cameraScreen({
    title: name || t("Scan a paper"), back, photos,
    async take(canvas, quad, guess, file) {
      const q = quad || (await askCorners(canvas, guess, true)); if (!q) return false;
      const page = await newPage(canvas, q, lookFor(kind || d?.kind), file);
      if (!d) { d = freshDoc({ name, kind }); created?.(d); }
      const at = instead ? d.pages.findIndex((p) => p.id === instead.id) : -1; if (at >= 0) { const [old] = d.pages.splice(at, 1, page); instead = null; await saveDoc(d); removePage(old).catch(() => {}); } else d.pages.push(page);
      if (!d.fieldsEdited) d.fields = null; await saveDoc(d); navigator.storage?.persist?.().catch(() => {});
      return true;
    },
    done: () => (after ? after(d) : swap(() => docScreen(d.id))),
  }));
}

/* Home */
let filter = "all", query = "", installEvent = null;
async function homeScreen() {
  const pics = urls(), docs = await listDocs(), list = h("ul.papers"), empty = h("p.empty"), extra = h("div.papers-extra");
  const chips = h("div.chips", { role: "group", "aria-label": t("What is it?") });
  const present = Object.keys(KINDS).filter((k) => docs.some((d) => d.kind === k)); if (filter !== "all" && !present.includes(filter)) filter = "all";
  const fold = (s) => s.toLocaleLowerCase(lang).normalize("NFC");
  function fill() {
    const q = fold(query.trim()), hits = docs.filter((d) => (filter === "all" || d.kind === filter) && (!q || fold(d.name + " " + d.pages.map((p) => p.text || "").join(" ")).includes(q)));
    list.replaceChildren(...hits.map((d) => {
      const img = h("img", { alt: "", loading: "lazy" }); if (d.pages[0]) pics.get(d.pages[0].id + ":thumb").then((u) => u && (img.src = u));
      const total = d.kind === "invoice" && d.fields?.total != null ? new Intl.NumberFormat(lang, { minimumFractionDigits: 2 }).format(d.fields.total) + " " + (d.fields.currency || "") : "";
      return h("li", null, h("button.paper", { type: "button", onclick: () => go(() => docScreen(d.id)) }, h("span.paper-thumb", null, img), h("span.paper-text", null, h("b", null, d.name), h("span", null, [t(KINDS[d.kind][0]), pagesText(d.pages.length), dateText(d.updated)].join(" · "))), total && h("span.paper-total", null, total)));
    }));
    empty.textContent = docs.length ? t("No paper matches “{q}”.", { q: query.trim() }) : t("Nothing here yet. Scan your first paper and it stays on this phone."); empty.hidden = hits.length > 0;
    chips.replaceChildren(...(present.length > 1 ? ["all", ...present].map((k) => h("button.chip", { type: "button", "aria-pressed": String(filter === k), onclick: () => { filter = k; fill(); } }, t(k === "all" ? "All" : KINDS[k][1]))) : []));
    const bills = docs.filter((d) => d.kind === "invoice" && d.fields);
    extra.replaceChildren(bills.length > 1 && (filter === "invoice" || filter === "all") ? button(t("All invoices to Excel"), () => give([invoicesFile(bills)], t("Invoices")), ".quiet", "save") : "");
  }
  fill();
  const search = h("input.search", { type: "search", value: query, placeholder: t("Search names and text"), "aria-label": t("Search names and text"), enterkeyhint: "search", oninput: (e) => { query = e.target.value; fill(); } });
  const el = h("section.screen.home", null,
    h("header.top", null, h("h1.mark", null, h("img", { src: "icons/icon.svg", alt: "", width: "30", height: "30" }), "Send Me The Scan"), iconButton("gear", t("Settings"), () => go(settingsScreen))),
    h("button.scan-card", { type: "button", onclick: () => { filter = "all"; query = ""; scan({}); } }, h("i.corner"), h("i.corner"), h("i.corner"), h("i.corner"), h("strong", null, t("Scan a paper")), h("span", null, t(usePhoneCamera() ? "Get the whole sheet in the picture. Its corners and shadows are taken care of." : "Invoices, contracts, ID cards, anything printed."))),
    usePhoneCamera() ? button(t("From gallery"), () => pickPhotos(false, (photos) => { filter = "all"; query = ""; work({}, photos); }), ".quiet.wide.from-gallery", "photo") : "",
    h("button.ask-card", { type: "button", onclick: () => go(requestScreen) }, h("span.ask-text", null, h("strong", null, t("Ask for papers")), h("span", null, t("Send a link. They scan on their own phone, with nothing to install."))), icon("next")),
    installStrip(),
    h("div.papers-head", null, h("h2", null, t("Your papers")), docs.length > 3 && search), docs.length > 0 && chips, list, empty, extra);
  return { el, stop: pics.clear };
}

function installStrip() {
  let off = false; try { off = localStorage["smts.noinstall"] === "1"; } catch {}
  if (installed() || off) return null;
  const strip = h("aside.install", null, h("div", null, h("b", null, t("Put it on your home screen")), h("span", null, t("Opens like an app and works without internet."))),
    button(t(installEvent ? "Install" : "How?"), async () => { if (installEvent) { const e = installEvent; installEvent = null; e.prompt(); if ((await e.userChoice).outcome === "accepted") strip.remove(); } else installHelp(); }, ".small"),
    iconButton("close", t("Close"), () => { try { localStorage["smts.noinstall"] = "1"; } catch {} strip.remove(); }));
  return strip;
}
const installHelp = () => sheet(t("Put it on your home screen"), () => (isApple ? h("ol.steps", null, h("li", null, t("Open this page in Safari.")), h("li", null, t("Tap the Share button."), icon("send")), h("li", null, t("Choose “Add to Home Screen”."))) : h("p", null, t("In your browser menu, choose “Install app” or “Add to Home screen”."))));

/** Offers finished files: share where the phone allows it, otherwise save. */
async function give(files, title) {
  try { if (canShare(files)) { await share(files, title); return; } await download(files); toast(t("Saved.")); } catch (e) { fail(e); }
}

/* One paper */
async function docScreen(id, opts = {}) {
  const doc = await getDoc(id); if (!doc) { queueMicrotask(back); return { el: h("section.screen") }; }
  const pics = urls(); let at = opts.at || 0, tab = "pages", dead = false; const shot = async (p) => (await pics.get(p.id + ":view")) || pics.get(p.id + ":out");
  const more = () => scan({ doc, name: doc.name, after: () => { opts.at = doc.pages.length - 1; back(); } }), again = () => scan({ doc, name: doc.name, instead: doc.pages[at], after: () => { opts.at = at; back(); } });
  const pane = h("div.pane");
  const name = h("input.doc-name", { value: doc.name, "aria-label": t("Name"), maxlength: "80", enterkeyhint: "done", onkeydown: (e) => e.key === "Enter" && e.target.blur(), onchange: (e) => { doc.name = e.target.value.trim() || doc.name; e.target.value = doc.name; saveDoc(doc).catch(fail); } });
  const tabs = h("div.tabs", { role: "tablist" }, [["pages", "Pages"], ["text", "Text and data"]].map(([k, l]) => h("button", { type: "button", role: "tab", "data-tab": k, onclick: () => { tab = k; draw(); } }, t(l))));
  const el = h("section.screen.doc", { "aria-label": doc.name }, h("header.bar", null, iconButton("back", t("Back"), back), name, iconButton("bin", t("Delete this paper"), () => confirmDelete(t("Delete “{name}”?", { name: doc.name }), t("It will be removed from this phone. This cannot be undone."), async () => { await removeDoc(doc).catch(fail); back(); }))),
    tabs, pane, h("footer.dock", null, h("div.row", null, button(t("Add page"), more, ".quiet", "plus"), opts.form ? button(t("Back to the list"), back, ".primary", "check") : button(t("Send"), () => sendSheet(doc), ".primary", "send"))));

  function draw() { for (const b of tabs.children) { const on = b.dataset.tab === tab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; } pane.className = "pane " + tab; tab === "pages" ? drawPages() : drawText(); }
  tabs.addEventListener("keydown", (e) => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; tab = tab === "pages" ? "text" : "pages"; draw(); tabs.querySelector("[aria-selected=true]").focus(); });

  function drawPages() {
    at = Math.min(at, doc.pages.length - 1);
    const rail = h("div.rail", { tabindex: "0", role: "group", "aria-label": t("Pages") }), tools = h("div.tools");
    const figures = doc.pages.map((p, i) => { const img = h("img", { alt: t("Page {n}", { n: i + 1 }) }); shot(p).then((u) => (img.src = u)); return h("figure", null, h("button", { type: "button", "aria-label": t("Look closer"), onclick: () => img.src && zoom(img.src, img.alt, p) }, img), doc.pages.length > 1 && h("figcaption", null, `${i + 1} / ${doc.pages.length}`)); });
    rail.append(...figures);
    // The newest wish wins: tapping through the looks never queues up work.
    let wish = 0, line = Promise.resolve();
    const change = (p, work, words) => {
      const mine = ++wish, f = figures[doc.pages.indexOf(p)]; drawTools(); f.classList.add("busy");
      line = line.then(async () => { if (mine !== wish) return; await work(p, (view) => { if (dead) return; const u = URL.createObjectURL(view), img = f.querySelector("img"), old = img.src; img.src = u; f.classList.remove("busy"); setTimeout(() => URL.revokeObjectURL(old), 1000); }); if (words && !doc.fieldsEdited) doc.fields = null; await saveDoc(doc); }).catch(fail).finally(() => { if (mine === wish) f.classList.remove("busy"); });
    };
    const shift = async (d) => { const [p] = doc.pages.splice(at, 1); at += d; doc.pages.splice(at, 0, p); await saveDoc(doc).catch(fail); drawPages(); };
    const tool = (ic, label, fn, off) => h("button.tool", { type: "button", onclick: fn, disabled: !!off }, icon(ic), h("span", null, t(label)));
    function drawTools() {
      const p = doc.pages[at];
      tools.replaceChildren(
        h("div.looks", { role: "group", "aria-label": t("Look") }, [["clean", "Clean"], ["bw", "Black and white"], ["none", "Original"]].map(([k, l]) => h("button", { type: "button", "aria-pressed": String(p.filter === k), onclick: () => { if (p.filter === k) return; p.filter = k; change(p, lookAgain); } }, t(l)))),
        h("div.tool-row", null,
          tool("crop", "Corners", async () => { try { const c = await openPicture(await readFile(p.id + ":src")), q = await askCorners(c, p.quad); if (!q) return free(c); p.quad = q; change(p, (x, show) => cutPage(x, show, c).finally(() => free(c)), true); } catch (e) { fail(e); } }),
          tool("turn", "Turn", () => { p.turn = (p.turn + 1) % 4; p.sure = true; change(p, (x, show) => lookAgain(x, show, true), true); }), tool("camera", "Retake", again),
          doc.pages.length > 1 && tool("left", "Earlier", () => shift(-1), at === 0), doc.pages.length > 1 && tool("right", "Later", () => shift(1), at === doc.pages.length - 1),
          doc.pages.length > 1 && tool("bin", "Delete", () => confirmDelete(t("Delete this page?"), t("It will be removed from this phone. This cannot be undone."), async () => { const [gone] = doc.pages.splice(at, 1); if (!doc.fieldsEdited) doc.fields = null; await saveDoc(doc).then(() => removePage(gone)).catch(fail); drawPages(); }))));
    }
    rail.addEventListener("scroll", () => { const i = Math.round(rail.scrollLeft / (rail.scrollWidth / doc.pages.length || 1)); if (i !== at && doc.pages[i]) { at = i; drawTools(); } }, { passive: true });
    pane.replaceChildren(rail, tools); drawTools(); requestAnimationFrame(() => (rail.scrollLeft = (rail.scrollWidth / doc.pages.length) * at));
  }

  const retake = (p) => pickPhotos(true, async (f) => {
    try {
      toast(t("Working on it")); const c = await openPicture(f[0]), found = await findIn(c, true), q = found && found.sure ? found.quad : await askCorners(c, found && found.quad, true); if (!q) return;
      const page = await newPage(c, q, p.filter, f[0]); free(c); doc.pages.splice(doc.pages.indexOf(p), 1, page); if (!doc.fieldsEdited) doc.fields = null;
      await saveDoc(doc); removePage(p).catch(() => {}); if (!dead) drawText();
    } catch (e) { fail(e); }
  });

  function drawText() {
    if (needsText(doc)) warmUp(lang);
    const kinds = h("div.chips", { role: "group", "aria-label": t("What is it?") }, Object.entries(KINDS).map(([k, [l]]) => h("button.chip", { type: "button", "aria-pressed": String(doc.kind === k), onclick: async () => { doc.kind = k; doc.kindSet = true; await saveDoc(doc).catch(fail); drawText(); } }, t(l))));
    if (needsText(doc)) {
      const go = button(t("Read the text"), async () => {
        go.disabled = true; const label = go.querySelector("span");
        try { await readText(doc, lang, (v) => (label.textContent = t("Reading {n}%", { n: Math.round(v * 100) }))); if (!dead && tab === "text") drawText(); } catch (e) { pretty(e); go.disabled = false; label.textContent = t("Read the text"); }
      }, ".primary.wide");
      pane.replaceChildren(kinds, h("div.read-box", null, go, h("p.muted", null, t("The text is read on this phone and is not uploaded. The first time, about 6 MB is downloaded.")))); return;
    }
    const facts = doc.kind === "invoice" && h("form.facts", { onsubmit: (e) => e.preventDefault() }, h("p.muted", null, t("Read from the paper. Check before you use it.")),
      Object.entries(FIELD_NAMES).map(([k, l]) => { const num = k === "total" || k === "tax"; return h("label", null, h("span", null, t(l)), h("input", { value: doc.fields?.[k] ?? "", ...(num ? { inputmode: "decimal" } : k === "date" ? { type: "date" } : {}), onchange: (e) => { const v = e.target.value.trim(); doc.fields = { ...(doc.fields || {}), [k]: num ? parseAmount(v) : v }; doc.fieldsEdited = true; saveDoc(doc).catch(fail); } })); }));
    pane.replaceChildren(kinds, facts || "", ...doc.pages.map((p, i) => h("section.page-read", null,
      p.poor && h("div.poor", null, h("p", null, t("No printed text could be read on this page. Handwriting mostly cannot be read. If it is print, take the picture again from a little closer.")), button(t(usePhoneCamera() ? "Retake" : "Take it with the phone camera"), () => retake(p), ".primary.wide", "camera")),
      h("label.page-text", null, h("span", null, doc.pages.length > 1 ? t("Page {n}", { n: i + 1 }) : t("Text")),
        p.shaky ? h("p.muted", null, t("Some words were hard to read. Check them.")) : p.text || p.poor ? "" : h("p.muted", null, t("No text was found on this page.")),
        h("textarea", { value: p.text, rows: String(Math.min(16, Math.max(p.poor ? 2 : 4, p.text.split("\n").length + 1))), spellcheck: "false", placeholder: p.poor ? t("You can type the text here yourself.") : "", onchange: (e) => { p.text = e.target.value; if (p.text.trim()) p.poor = false; saveDoc(doc).catch(fail); } })),
      (p.poor || p.shaky) && p.how && button(t("Share a reading report"), () => reportSheet(p), ".quiet.wide", "send"))),
      settings().hook ? button(t("Send to my system"), () => toSystem(doc), ".quiet.wide", "send") : "");
  }
  draw();
  return { el, stop: () => { dead = true; pics.clear(); if (document.activeElement === name) name.blur(); } };
}

function reportSheet(page) {
  let files = null;
  sheet(t("Reading report"), () => {
    const note = h("p.muted", { role: "status" }, t("Preparing")), go = button(t(isApple ? "Send or save" : "Send"), async () => { try { if (!canShare(files)) { await download(files); toast(t("Saved.")); } else if (await share(files, t("Reading report"))) closeSheet(); } catch (e) { fail(e); } }, ".primary.wide", "send"); go.disabled = true;
    // Made ahead of the tap: phones only share files right after a touch.
    readingReport(page).then((f) => { files = f; note.textContent = (f.reduce((s, x) => s + x.size, 0) / 1e6).toFixed(1) + " MB"; go.disabled = false; }, (e) => { note.textContent = ""; fail(e); });
    return [h("p", null, t("It holds the photo of this page, the picture the reader saw, what it made of it, and your phone's model and browser. Leave it if the paper is private.")), h("p", null, t("Nothing is sent by itself. You choose who gets it.")), note, go];
  });
}

async function toSystem(doc) { toast(t("Preparing")); try { if (doc && needsText(doc)) await readText(doc, lang); toast(await sendToSystem(doc)); } catch (e) { pretty(e); } }

function sendSheet(doc) {
  let format = "pdf", mine = 0, files = null;
  sheet(t("Send as"), () => {
    const note = h("p.muted", { role: "status" }), send = button(t(isApple ? "Send or save" : "Send"), async () => { try { if (await share(files, doc.name)) closeSheet(); } catch (e) { fail(e); } }, ".primary.wide", "send"), save = button(t("Save to phone"), async () => { await download(files); toast(t("Saved.")); }, ".quiet.wide", "save");
    const grid = h("div.formats", { role: "group", "aria-label": t("Send as") });
    async function choose(f) {
      format = f; files = null; const me = ++mine; for (const b of grid.children) b.setAttribute("aria-pressed", String(b.dataset.f === f));
      send.disabled = save.disabled = true; note.textContent = t("Preparing");
      try {
        // Made ahead of the tap: phones only share files right after a touch.
        const made = await filesFor(doc, f, (v) => { if (me === mine) note.textContent = t("Reading {n}%", { n: Math.round(v * 100) }); }); if (me !== mine) return;
        files = made; const ok = canShare(files), bytes = files.reduce((s, x) => s + x.size, 0), size = bytes > 1e6 ? (bytes / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1e3)) + " KB";
        send.hidden = !ok; save.hidden = ok && isApple; send.disabled = save.disabled = false; save.classList.toggle("primary", !ok); save.classList.toggle("quiet", ok);
        note.textContent = [size, usesText(f) ? t("Text from photos can have mistakes. Check the numbers.") : f === "pdf" && doc.pages.every((p) => p.read) ? t("Searchable PDF") : "", ok ? "" : t("This phone can only save this type. Save it, then attach it where you need it.")].filter(Boolean).join(" · ");
      } catch (e) { if (me === mine) { note.textContent = ""; pretty(e); } }
    }
    grid.append(...FORMATS.map(([f, l]) => h("button.format", { type: "button", "data-f": f, onclick: () => choose(f) }, t(l)))); choose(format);
    return [grid, note, send, save, settings().hook ? button(t("Send to my system"), () => toSystem(doc), ".quiet.wide", "next") : null];
  }, () => { mine = -1; });
}

/* Asking for papers */
const IDEAS = ["ID card, front and back", "Invoice", "Receipt", "Contract", "Bank statement", "Proof of address", "Payslip"];
const pastRequests = () => { try { const v = JSON.parse(localStorage["smts.asked"] || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const linkFor = (code) => location.origin + location.pathname.replace(/index\.html$/, "") + "#r=" + code;
let draft = null;
function requestScreen() {
  draft ||= { from: settings().from, items: [], note: "" };
  const picked = h("ol.wanted"), ideas = h("div.chips"), other = h("input", { "aria-label": t("Another paper"), placeholder: t("Another paper"), maxlength: "60", enterkeyhint: "done", onkeydown: (e) => { if (e.key === "Enter") { e.preventDefault(); addOther(); } } });
  const addOther = () => { const v = other.value.trim(); if (v && draft.items.length < 20) { draft.items.push(v); other.value = ""; draw(); } };
  function draw() {
    picked.replaceChildren(...draft.items.map((x, i) => h("li", null, h("span", null, x), iconButton("close", t("Remove {x}", { x }), () => { draft.items.splice(i, 1); draw(); })))); picked.hidden = !draft.items.length;
    ideas.replaceChildren(...IDEAS.map((x) => t(x)).filter((x) => !draft.items.includes(x)).map((x) => h("button.chip", { type: "button", onclick: () => { if (draft.items.length < 20) { draft.items.push(x); draw(); } } }, icon("plus"), x)));
  }
  draw();
  const from = h("input", { value: draft.from, maxlength: "60", autocomplete: "organization", oninput: (e) => (draft.from = e.target.value) }), past = pastRequests();
  const el = h("section.screen.ask", null, h("header.bar", null, iconButton("back", t("Back"), back), h("h1", { tabindex: "-1" }, t("Ask for papers"))),
    h("div.pane", null,
      h("label.field", null, h("span", null, t("Your name or business")), from, h("small", null, t("They will see this name."))),
      h("div.field", { role: "group", "aria-label": t("Which papers do you need?") }, h("span", null, t("Which papers do you need?")), picked, ideas, h("div.add-row", null, other, button(t("Add"), addOther, ".quiet.small"))),
      h("label.field", null, h("span", null, t("Note (optional)")), h("textarea", { value: draft.note, rows: "2", maxlength: "240", placeholder: t("For example: by Friday, please"), oninput: (e) => (draft.note = e.target.value) })),
      past.length > 0 && h("div.field", null, h("span", null, t("Earlier requests")), h("ul.past", null, past.map((p) => { const r = decodeRequest(p.code); return r && h("li", null, h("button", { type: "button", onclick: () => linkSheet(p.code) }, h("b", null, r.items.join(", ")), h("small", null, dateText(p.at)))); })))),
    h("footer.dock", null, button(t("Make the link"), () => {
      if (other.value.trim()) addOther(); const r = cleanRequest(draft);
      if (!r.from) { toast(t("Write your name first.")); from.focus(); return; } if (!r.items.length) { toast(t("Add at least one paper.")); other.focus(); return; }
      saveSettings({ from: r.from }); const code = encodeRequest(r);
      try { localStorage["smts.asked"] = JSON.stringify([{ code, at: Date.now() }, ...pastRequests().filter((p) => p.code !== code)].slice(0, 20)); } catch {}
      linkSheet(code, () => { draft = null; });
    }, ".primary.wide", "next")));
  return { el };
}
function linkSheet(code, after) {
  const url = linkFor(code), r = decodeRequest(code), text = t("{from} asks you for these papers", { from: r.from }) + ": " + r.items.join(", ");
  sheet(t("The link is ready"), () => [h("p", null, t("They open it, scan each paper and send you the PDFs in the chat where you sent the link.")), h("p.link", null, url), navigator.share && button(t("Send the link"), () => navigator.share({ text, url }).catch((e) => e.name !== "AbortError" && fail(e)), ".primary.wide", "send"), button(t("Copy the link"), () => copy(url), navigator.share ? ".quiet.wide" : ".primary.wide", "copy"), h("p.muted", null, t("The papers never pass through our servers."))], after);
}

/* Answering a request */
function fillScreen(code) {
  const ask = decodeRequest(code), key = "smts.fill." + code.slice(-24) + code.length;
  if (!ask) return { el: h("section.screen.home", null, h("p.empty", null, t("This link is damaged. Ask for a new one.")), button(t("Go to the scanner"), leave, ".primary.wide")) };
  const load = () => { try { return JSON.parse(localStorage[key] || "{}") || {}; } catch { return {}; } }, keep = (s) => { try { localStorage[key] = JSON.stringify(s); } catch {} };
  return (async () => {
    const state = load(), docs = await Promise.all(ask.items.map((_, i) => (state[i] ? getDoc(state[i]) : null))), have = docs.filter((d) => d && d.pages.length), pics = urls(); let files = null;
    const kindOf = (s) => (/\b(id|identity|licen[cs]e|card)\b|kimlik|ehliyet|kart/i.test(s) ? "card" : /invoice|receipt|fatura|fiş/i.test(s) ? "invoice" : undefined);
    const rows = ask.items.map((item, i) => {
      const d = docs[i]?.pages.length ? docs[i] : null, thumb = d && h("img", { alt: "" }); if (d) pics.get(d.pages[0].id + ":thumb").then((u) => (thumb.src = u));
      return h("li" + (d ? ".got" : ""), null, h("button", { type: "button", onclick: () => (d ? go(() => docScreen(d.id, { form: true })) : scan({ name: item, kind: kindOf(item), created: (n) => keep({ ...load(), [i]: n.id }), after: (n) => swap(() => docScreen(n.id, { form: true })) })) }, h("span.form-no", null, d ? icon("check") : String(i + 1)), h("span.form-name", null, h("b", null, item), d && h("small", null, t("Scanned") + " · " + pagesText(d.pages.length))), thumb || h("span.form-go", null, t("Scan"), icon("camera"))));
    });
    const status = h("p.muted", { role: "status" }), all = have.length === ask.items.length;
    const send = button(all ? t("Send the papers") : t("Send {n} of {m} papers", { n: have.length, m: ask.items.length }), async () => {
      try {
        if (canShare(files)) { if (!(await share(files, ask.from))) return; } else await download(files);
        status.textContent = t("Handed over. Check in that chat that the files arrived."); wipe.hidden = false;
      } catch (e) { fail(e); }
    }, ".primary.wide", "send");
    const wipe = button(t("Delete them from this phone"), () => confirmDelete(t("Delete them from this phone") + "?", t("It will be removed from this phone. This cannot be undone."), async () => { try { for (const d of have) await removeDoc(d); keep({}); toast(t("Deleted from this phone.")); redraw(); } catch (e) { fail(e); } }), ".quiet.wide", "bin"); wipe.hidden = true;
    send.disabled = true; send.hidden = !have.length;
    if (have.length) { status.textContent = t("Preparing"); Promise.all(have.map((d) => filesFor(d, "pdf"))).then((f) => { files = f.flat(); send.disabled = false; status.textContent = t(canShare(files) ? "Choose the chat where you got the link." : "This phone can only save this type. Save it, then attach it where you need it."); }).catch(fail); }
    const el = h("section.screen.fill", null, h("div.form", null, h("h1", { tabindex: "-1" }, t("{from} asks you for these papers", { from: ask.from })), ask.note && h("p.form-note", null, ask.note), h("ol", null, rows)),
      h("div.fill-foot", null, send, status, wipe, h("p.muted", null, t("Anyone can put any name in a link. Send only if you know who sent it to you."), " ", t("The papers never pass through our servers.")), h("button.plain", { type: "button", onclick: leave }, t("Go to the scanner"))));
    return { el, stop: pics.clear };
  })();
}
function leave() { history.replaceState(history.state, "", location.pathname); stack.splice(0, stack.length, { make: homeScreen }); run(stack[0]); }

/* Settings */
function settingsScreen() {
  const s = settings(), text = (key, props) => h("input", { value: s[key], onchange: (e) => saveSettings({ [key]: e.target.value.trim() }), ...props });
  const pick = (value, options, onpick) => h("div.looks", { role: "group" }, options.map(([k, l]) => h("button", { type: "button", "aria-pressed": String(k === value), onclick: () => onpick(k) }, l)));
  const el = h("section.screen.settings", null, h("header.bar", null, iconButton("back", t("Back"), back), h("h1", { tabindex: "-1" }, t("Settings"))), h("div.pane", null,
    h("div.field", null, h("span", null, t("Language")), pick(lang, [["en", "English"], ["tr", "Türkçe"]], (l) => { setLang(l); draft = null; redraw(); })),
    h("div.field", null, h("span", null, t("Paper size") + " (PDF)"), pick(s.size, [["auto", t("Match the scan")], ["a4", "A4"], ["letter", "Letter"]], (v) => { saveSettings({ size: v }); redraw(); })),
    h("div.field", null, h("span", null, t("Backup")), h("small", null, t("Your papers are only on this phone. If you lose the phone or clear the browser, they are gone.")), button(t("Save everything as a ZIP"), async (e) => { const b = e.currentTarget; b.disabled = true; try { const docs = await listDocs(); if (!docs.length) toast(t("There is nothing to back up yet.")); else { toast(t("Preparing")); await download([await backupFile(docs)]); toast(t("Saved.")); } } catch (x) { fail(x); } b.disabled = false; }, ".quiet.wide", "save")),
    h("div.field", null, h("span", null, t("Your own system")), h("small", null, t("The data of a paper is sent here as JSON when you press “Send to my system”. Works with Google Sheets scripts, Zapier, Make and your own server.")),
      h("label.sub", null, t("Address (webhook)"), text("hook", { type: "url", inputmode: "url", placeholder: "https://", autocapitalize: "off", autocomplete: "off" })), h("label.sub", null, t("Secret word (optional)"), text("key", { autocapitalize: "off", autocomplete: "off" })),
      h("label.tick", null, h("input", { type: "checkbox", checked: s.hookPdf, onchange: (e) => saveSettings({ hookPdf: e.target.checked }) }), h("span", null, t("Add the PDF too"))), button(t("Send a test"), () => toSystem(null), ".quiet.wide", "send")),
    !installed() && button(t("Put it on your home screen"), installHelp, ".quiet.wide", "plus")));
  return { el };
}

/* Start */
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvent = e; if (stack.length === 1 && !stack[0].fill) redraw(); });
addEventListener("pagehide", releaseCamera);
function start() {
  const code = (location.hash.match(/^#r=([\w-]+)/) || [])[1];
  stack.splice(0, stack.length, location.hash.startsWith("#r=") ? { make: () => fillScreen(code || ""), fill: true } : { make: homeScreen });
  history.replaceState({ n: 1 }, ""); run(stack[0]);
}
addEventListener("hashchange", () => location.hash.startsWith("#r=") && start());
start();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").then((reg) => {
  const offer = (w) => toast(t("A new version is ready."), { label: t("Update"), run: () => w.postMessage("now") });
  if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
  reg.addEventListener("updatefound", () => { const w = reg.installing; w.addEventListener("statechange", () => w.state === "installed" && navigator.serviceWorker.controller && offer(w)); });
  let once = !navigator.serviceWorker.controller; navigator.serviceWorker.addEventListener("controllerchange", () => { if (once) { once = false; return; } location.reload(); });
}).catch(() => {});
