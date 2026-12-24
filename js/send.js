// Turns a stored paper into files, and hands them to other apps or systems.
import { readFile } from "./store.js";
import { openPicture, toBlob } from "./pictures.js";
import { needsText, readText } from "./ocr.js";
import { makePdf } from "./pdf.js";
import { makeDocx, makeXlsx, makeCsv, makeZip, rowsFromWords } from "./office.js";
import { t, lang } from "./i18n.js";

export const FORMATS = [["pdf", "PDF"], ["jpg", "JPG"], ["png", "PNG"], ["docx", "Word"], ["xlsx", "Excel"], ["csv", "CSV"], ["txt", "Text"], ["json", "Data (JSON)"]];
const MIME = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", txt: "text/plain", csv: "text/csv", json: "application/json", zip: "application/zip", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
export const usesText = (f) => ["docx", "xlsx", "csv", "txt", "json"].includes(f);
export const FIELD_NAMES = { seller: "Seller", date: "Date", number: "Number", total: "Total", tax: "Tax", currency: "Currency", taxId: "Tax ID" };

const defaults = { size: "auto", hook: "", key: "", hookPdf: false, from: "" };
export function settings() { try { return { ...defaults, ...JSON.parse(localStorage["smts.set"] || "{}") }; } catch { return { ...defaults }; } }
export function saveSettings(change) { const s = { ...settings(), ...change }; try { localStorage["smts.set"] = JSON.stringify(s); } catch {} return s; }

export const safeName = (s) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 80) || "scan";
const file = (name, ext, data) => new File([data], `${safeName(name)}.${ext}`, { type: MIME[ext] });

export async function pageWords(p) { if (!p.read) return []; const b = await readFile(p.id + ":words"); return b ? JSON.parse(await b.text()) : []; }

export async function pdfOf(doc) {
  const pages = [];
  for (const p of doc.pages) pages.push({ jpeg: new Uint8Array(await (await readFile(p.id + ":out")).arrayBuffer()), w: p.w, h: p.h, words: await pageWords(p) });
  return makePdf(pages, { size: settings().size, title: doc.name, card: doc.kind === "card" });
}

const isInvoice = (d) => d.kind === "invoice" && d.fields;
async function rowsOf(doc) { const all = []; for (const p of doc.pages) all.push(rowsFromWords(await pageWords(p))); return all; }
export async function dataOf(doc) {
  return { name: doc.name, type: doc.kind, scanned: new Date(doc.created).toISOString(), ...(isInvoice(doc) ? { fields: doc.fields } : {}), text: doc.pages.map((p) => p.text || "").join("\n\n"), rows: await rowsOf(doc) };
}

/** Makes the files for one format, reading the text first when it is needed. */
export async function filesFor(doc, format, tell) {
  if (usesText(format) && needsText(doc)) await readText(doc, lang, tell);
  const many = doc.pages.length > 1;
  if (format === "pdf") return [file(doc.name, "pdf", await pdfOf(doc))];
  if (format === "jpg" || format === "png") {
    const out = [];
    for (const [i, p] of doc.pages.entries()) {
      let b = await readFile(p.id + ":out");
      if (format === "png") { const c = await openPicture(b); b = await toBlob(c, "image/png"); c.width = c.height = 1; }
      out.push(file(doc.name + (many ? " " + (i + 1) : ""), format, b));
    }
    return out;
  }
  if (format === "txt") return [file(doc.name, "txt", doc.pages.map((p) => p.text).join("\n\n"))];
  if (format === "docx") return [file(doc.name, "docx", makeDocx(doc.pages.map((p) => p.text)))];
  if (format === "json") return [file(doc.name, "json", JSON.stringify(await dataOf(doc), null, 2))];
  const rows = await rowsOf(doc), facts = isInvoice(doc) ? Object.entries(FIELD_NAMES).map(([k, n]) => [t(n), doc.fields[k] ?? ""]) : null;
  if (format === "csv") return [file(doc.name, "csv", makeCsv([...(facts ? [...facts, []] : []), ...rows.flat()]))];
  return [file(doc.name, "xlsx", makeXlsx([...(facts ? [{ name: t("Invoice or receipt"), rows: facts, head: false }] : []), ...rows.map((r, i) => ({ name: t("Page {n}", { n: i + 1 }), rows: r, head: false }))]))];
}

export function invoicesFile(docs) {
  const keys = Object.keys(FIELD_NAMES), list = docs.filter(isInvoice);
  return file(t("Invoices"), "xlsx", makeXlsx([{ name: t("Invoices"), rows: [[...keys.map((k) => t(FIELD_NAMES[k])), t("Name")], ...list.map((d) => [...keys.map((k) => d.fields[k] ?? ""), d.name])] }]));
}

export async function backupFile(docs) {
  const files = [], used = new Set(), index = [];
  for (const d of docs) { let n = safeName(d.name), k = 2; const b = n; while (used.has(n.toLowerCase())) n = `${b} ${k++}`; used.add(n.toLowerCase()); files.push({ name: n + ".pdf", data: await pdfOf(d) }); index.push({ file: n + ".pdf", ...(await dataOf(d)) }); }
  files.push({ name: "papers.json", data: JSON.stringify(index, null, 2) });
  return file("Send Me The Scan " + new Date().toISOString().slice(0, 10), "zip", makeZip(files));
}

export const canShare = (files) => { try { return !!navigator.canShare && navigator.canShare({ files }); } catch { return false; } };
/** true: handed over, false: the person changed their mind. */
export async function share(files, title) { try { await navigator.share({ files, title }); return true; } catch (e) { if (e.name === "AbortError") return false; throw e; } }
export async function download(files) {
  for (const f of files) { const url = URL.createObjectURL(f), a = document.createElement("a"); a.href = url; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); if (files.length > 1) await new Promise((r) => setTimeout(r, 300)); }
}
export const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const base64 = (b) => { let s = ""; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
/** Returns a message for the person. Sent once only: a second try could store it twice. */
export async function sendToSystem(doc) {
  const s = settings();
  if (!/^https:\/\/[^\s/]+/i.test(s.hook)) return t("The address must start with https://");
  if (!navigator.onLine) return t("You are offline.");
  const body = { source: "sendmethescan", ...(s.key ? { secret: s.key } : {}), ...(doc ? { id: doc.id, ...(await dataOf(doc)), ...(s.hookPdf ? { pdf: base64(await pdfOf(doc)) } : {}) } : { test: true, name: "Test" }) };
  try {
    // text/plain keeps this a simple request, which spreadsheet scripts and
    // automation tools accept without extra setup.
    const r = await fetch(s.hook, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, body: JSON.stringify(body), credentials: "omit", referrerPolicy: "no-referrer" });
    return r.ok ? t("Sent.") : t("The system answered with an error ({n}).", { n: r.status });
  } catch { return t("No answer came back. Check whether the data arrived before you send again."); }
}
