// Opens the app to phones on the same Wi-Fi: node test/phone.mjs
// Phones give the camera only to https pages, so this makes its own certificate.
import https from "node:https"; import os from "node:os"; import path from "node:path";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { fileURLToPath } from "node:url";
const ROOT = fileURLToPath(new URL("..", import.meta.url)), DIR = path.join(ROOT, ".phone"), PORT = Number(process.env.PORT || 8444);
const ips = Object.entries(os.networkInterfaces()).filter(([n]) => !/vEthernet|WSL|Virtual|VMware|Loopback/i.test(n)).flatMap(([, a]) => a).filter((a) => a.family === "IPv4" && !a.internal && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address)).map((a) => a.address);
const names = ["DNS:localhost", "IP:127.0.0.1", ...ips.map((i) => "IP:" + i)].join(","), key = path.join(DIR, "key.pem"), cert = path.join(DIR, "cert.pem"), made = path.join(DIR, "names.txt");
mkdirSync(DIR, { recursive: true });
// A phone trusts one exact certificate, and a home screen app cannot even ask
// about a new one. So the old one stays while any address in it is still ours.
const covered = () => (existsSync(cert) && existsSync(made) ? ips.filter((i) => readFileSync(made, "utf8").split(",").includes("IP:" + i)) : []);
if (!covered().length || Date.now() - statSync(cert).mtimeMs > 80 * 864e5) {
  const tool = ["C:/Program Files/Git/mingw64/bin/openssl.exe", "C:/Program Files/Git/usr/bin/openssl.exe"].find(existsSync) || "openssl";
  // Relative names: openssl cannot open paths with Turkish letters.
  writeFileSync(path.join(DIR, "openssl.cnf"), `[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=Send Me The Scan (local test)\n[ext]\nsubjectAltName=${names}\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`);
  execFileSync(tool, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "90", "-config", "openssl.cnf", "-keyout", "key.pem", "-out", "cert.pem"], { stdio: "ignore", cwd: DIR }); writeFileSync(made, names); console.log("Yeni sertifika üretildi: telefonda adresi Safari'de bir kez açıp izin vermek gerekiyor.");
}
// Changes whenever a file of the app changes, so the phone never keeps an old copy.
const newest = (at) => { const s = statSync(at); return s.isDirectory() ? Math.max(...readdirSync(at).map((f) => newest(path.join(at, f)))) : s.mtimeMs; };
const stamp = () => Math.round(Math.max(...["index.html", "sw.js", "manifest.webmanifest", "css", "js", "icons"].map((f) => newest(path.join(ROOT, f)))) / 1000).toString(36);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".gz": "application/gzip" };
// Only the app itself is served; nothing else in the folder.
const OPEN = /^\/(index\.html|sw\.js|manifest\.webmanifest|(css|js|icons|fonts|vendor)\/[\w./-]+)$/;
// Tells this window what goes wrong on the phone and how long things take. A
// photo is sent only when the person presses the button for it; it is kept in
// .phone/photos on this computer and never leaves it.
const REPORT = `const mine=(document.currentScript.src.split("?")[1]||"");const say=(o)=>fetch("/phone-log",{method:"POST",body:JSON.stringify(o)}).catch(()=>{});
addEventListener("error",(e)=>say({hata:String(e.message||"yüklenemedi: "+(e.target&&(e.target.src||e.target.href))),yer:(e.filename||"").split("/").pop()+":"+(e.lineno||"")}),true);
addEventListener("unhandledrejection",(e)=>say({hata:String((e.reason&&(e.reason.stack||e.reason.message))||e.reason).slice(0,600)}));
const old=console.error;console.error=(...a)=>{say({hata:a.map((x)=>String((x&&(x.stack||x.message))||x)).join(" ").slice(0,600)});old.apply(console,a)};
window.smtsTrace=say;
setInterval(()=>{const on=document.querySelector(".screen.doc"),b=document.getElementById("to-pc");if(!on){if(b)b.remove();return}if(b)return;
const n=document.createElement("button");n.id="to-pc";n.type="button";n.textContent="Deneme: fotoğrafı bilgisayara gönder";n.style.cssText="position:fixed;left:50%;top:104px;transform:translateX(-50%);z-index:9;padding:8px 14px;border-radius:18px;background:#16233f;color:#fff;font-size:13px;white-space:nowrap;opacity:.92";
n.onclick=async()=>{n.disabled=true;try{const s=await import("/js/store.js"),d=(await s.listDocs())[0];let k=0;for(const p of d.pages){const f=await s.readFile(p.id+":src");if(!f)continue;const a=await fetch("/phone-photo?"+p.id,{method:"POST",body:f});if(a.ok)k++;say({gonderilen:p.id,kose:p.quad.flat().map((v)=>+v.toFixed(3)),yon:p.turn,kotu:!!p.poor})}n.textContent=k+" fotoğraf bilgisayarda"}catch(e){n.textContent="Gönderilemedi";say({hata:"foto "+e})}setTimeout(()=>n.remove(),2500)};
document.body.append(n)},800);
let pdf=false;try{pdf=!!navigator.canShare&&navigator.canShare({files:[new File(["x"],"a.pdf",{type:"application/pdf"})]})}catch{}
say({acildi:navigator.userAgent,surum:mine,ekran:innerWidth+"x"+innerHeight,guvenli:isSecureContext,kamera:!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia),pdfPaylasma:pdf,ekranaEklenmis:navigator.standalone===true});`;
const time = () => new Date().toLocaleTimeString("tr-TR");
const server = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (q, r) => {
  let u; try { u = decodeURIComponent(q.url.split("?")[0]); } catch { u = "?"; } if (u === "/") u = "/index.html"; const head = { "cache-control": u.startsWith("/vendor/") ? "max-age=604800" : "no-store", "x-content-type-options": "nosniff" };
  if (u === "/phone-photo" && q.method === "POST") {
    const id = (q.url.split("?")[1] || "").replace(/[^a-z0-9]/gi, "").slice(0, 24), parts = []; let n = 0; q.on("data", (d) => { n += d.length; if (n < 3e7) parts.push(d); });
    q.on("end", () => { if (!id || n >= 3e7) { r.writeHead(400, head); return r.end(); } mkdirSync(path.join(DIR, "photos"), { recursive: true }); writeFileSync(path.join(DIR, "photos", id + ".jpg"), Buffer.concat(parts)); console.log(time(), "fotoğraf geldi:", id + ".jpg", Math.round(n / 1024) + " KB"); r.writeHead(204, head); r.end(); }); return;
  }
  if (u === "/phone-log" && q.method === "POST") { let s = ""; q.on("data", (d) => { if (s.length < 4000) s += d; }); q.on("end", () => { console.log(time(), q.socket.remoteAddress, s.replace(/[\u0000-\u001f]/g, " ")); r.writeHead(204, head); r.end(); }); return; }
  if (u === "/phone-report.js") { r.writeHead(200, { ...head, "content-type": TYPES[".js"] }); return r.end(REPORT); }
  const file = path.join(ROOT, u); if (q.method !== "GET" || !OPEN.test(u) || u.includes("..") || !existsSync(file) || !statSync(file).isFile()) { r.writeHead(404, head); return r.end(); }
  let body = readFileSync(file); if (u === "/index.html") body = body.toString().replace("<script type=\"module\"", `<script src="phone-report.js?${stamp()}"></script>\n<script type="module"`);
  if (u === "/sw.js") body = body.toString().replace(/VERSION = "([^"]+)"/, (_, v) => `VERSION = "${v}-${stamp()}"`);
  r.writeHead(200, { ...head, "content-type": TYPES[path.extname(file)] || "application/octet-stream" }); r.end(body);
});
// A phone that refuses the certificate connects again and again and never asks for a
// page. One line per device every few seconds tells that apart from a quiet network.
const seen = new Map(), count = (who, what) => { if (!who) return; let c = seen.get(who); if (!c) { seen.set(who, (c = { opened: 0, safe: 0, pages: 0 })); setTimeout(() => { seen.delete(who); if (!c.pages || c.opened > 40) console.log(time(), who, `${c.opened} bağlantı, ${c.safe} güvenli, ${c.pages} istek` + (c.pages ? "" : ": sertifika kabul edilmedi")); }, 4000); } c[what]++; };
server.on("connection", (s) => count(s.remoteAddress, "opened")); server.on("secureConnection", (s) => count(s.remoteAddress, "safe")); server.on("request", (q) => count(q.socket.remoteAddress, "pages"));
server.on("tlsClientError", () => {});
server.on("error", (e) => { console.log(e.code === "EADDRINUSE" ? `${PORT} numaralı kapı dolu; sunucu zaten açık olabilir.` : String(e)); process.exit(1); });
server.listen(PORT, () => { console.log("Telefonda aç (aynı Wi-Fi):"); for (const i of covered()) console.log(`  https://${i}:${PORT}`); console.log("Durdurmak için Ctrl+C."); });
