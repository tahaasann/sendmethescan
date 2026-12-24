// Drives a real Chrome with a phone-sized screen. No packages needed.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import http from "node:http"; import path from "node:path"; import os from "node:os"; import { fileURLToPath } from "node:url";
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const OUT = process.env.OUT || path.join(os.tmpdir(), "smts-e2e"); mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".gz": "application/gzip" };
export async function serve(root = ROOT, prefix = "/app", swap = {}) {
  const hits = [];
  const s = http.createServer((q, r) => {
    let u = decodeURIComponent(q.url.split("?")[0]); hits.push(u); for (const k in swap) u = u.replace(k, swap[k]);
    let p = path.join(root, u.startsWith(prefix) ? u.slice(prefix.length) || "/" : u); if (p.endsWith(path.sep)) p += "index.html";
    if (!u.startsWith(prefix) || !existsSync(p)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); r.end(readFileSync(p));
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${s.address().port}${prefix}/`, hits, close: () => { s.closeAllConnections(); s.close(); } };
}
export async function browser(flags = []) {
  const profile = mkdtempSync(path.join(os.tmpdir(), "smts-chrome-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--hide-scrollbars", ...flags, "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort"); for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100); await sleep(150);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const page = async ({ w = 375, h = 667, scale = 2, dark = false, mobile = true, before = "" } = {}) => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0; const wait = new Map(), errors = [], on = {};
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); return; }
      if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") errors.push("console: " + d.params.args.map((a) => a.description || a.value).join(" "));
      // The text reader mutters about specks too small to be letters; that is no error.
      if (d.method === "Log.entryAdded" && d.params.entry.level === "error" && !/Image too small to scale|Line cannot be recognized|Estimating resolution as|Detected \d+ diacritics/.test(d.params.entry.text)) errors.push("log: " + d.params.entry.text + " " + (d.params.entry.url || "")); on[d.method]?.(d.params); };
    const send = async (method, params = {}) => { const r = await new Promise((ok) => { const i = ++id; wait.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); }); if (r.error) throw new Error(method + ": " + r.error.message); return r.result; };
    const js = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
    await send("Page.enable"); await send("Runtime.enable"); await send("Log.enable");
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile }); if (mobile) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] }); if (before) await send("Page.addScriptToEvaluateOnNewDocument", { source: before });
    const until = async (e, what, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await js(e).catch(() => null); if (v) return v; if (Date.now() > end) { await shot("hata"); throw new Error("beklenen olmadı: " + (what || e) + "\n" + errors.join("\n")); } await sleep(60); } };
    const spot = (sel) => js(`(()=>{const e=${sel.startsWith("text=") ? `[...document.querySelectorAll('button,a,label')].filter(e=>e.offsetParent||e.getClientRects().length).reverse().find(e=>e.textContent.trim()===${JSON.stringify(sel.slice(5))}||e.getAttribute('aria-label')===${JSON.stringify(sel.slice(5))})` : `document.querySelector(${JSON.stringify(sel)})`};if(!e||e.disabled||!e.getClientRects().length)return null;let r=e.getBoundingClientRect();if(r.top<0||r.bottom>innerHeight){e.scrollIntoView({block:'center'});r=e.getBoundingClientRect()}const x=r.left+r.width/2,y=r.top+r.height/2,o=document.elementFromPoint(x,y);return e===o||e.contains(o)?{x,y}:null})()`);
    const touch = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    const tap = async (sel, ms = 10000) => { const end = Date.now() + ms; let p; while (!(p = await spot(sel))) { if (Date.now() > end) { await shot("hata"); throw new Error("dokunulamadı: " + sel + "\n" + errors.join("\n")); } await sleep(60); } await touch("touchStart", p.x, p.y); await touch("touchEnd"); await sleep(60); };
    const shot = async (n) => writeFileSync(path.join(OUT, n + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    const type = async (sel, text) => { await js(`document.querySelector(${JSON.stringify(sel)}).focus()`); await send("Input.insertText", { text }); };
    const open = async (u) => { await send("Page.navigate", { url: u }); await until("document.readyState==='complete'"); };
    const files = async (sel, list) => { await send("Page.setInterceptFileChooserDialog", { enabled: true }); const got = new Promise((r) => (on["Page.fileChooserOpened"] = r)); await tap(sel); const { backendNodeId } = await got; await send("DOM.setFileInputFiles", { files: list, backendNodeId }); };
    return { on, send, js, until, tap, touch, spot, shot, type, open, files, errors, sleep };
  };
  return { page, close: async () => { proc.kill(); await new Promise((r) => (proc.exitCode !== null ? r() : proc.once("exit", r))); await sleep(300); try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); } catch {} } };
}
let bad = 0; export const ok = (name, pass, extra = "") => { if (!pass) bad++; console.log((pass ? "GEÇTİ " : "KALDI ") + name + (extra !== "" ? "  → " + extra : "")); };
export const failures = () => bad;
