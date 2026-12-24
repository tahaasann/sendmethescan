// Checks a published copy the way a phone uses it: node test/live.mjs https://address/
import { browser, ok, failures, sleep } from "./browser.mjs"; import { makeSamples, photos } from "./samples.mjs";
const url = process.argv[2]; await makeSamples();
const b = await browser(["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${photos.video}`, ...(process.argv.includes("--local") ? ["--ignore-certificate-errors"] : [])]);
try {
  const p = await b.page({ before: "try{localStorage['smts.lang']='tr'}catch{}" }); await p.open(url); await p.until("document.querySelector('.scan-card')", "ana ekran"); ok("güvenli adres", await p.js("isSecureContext"));
  await p.tap(".scan-card"); await p.until("document.querySelector('.camera-hint')?.textContent==='Kâğıt bulundu'", "kâğıt bulundu"); await p.tap(".shutter"); await p.until("document.querySelector('.rail img')?.naturalWidth"); ok("tarama", true);
  await p.tap("text=Metin ve veri"); await p.tap("text=Metni oku"); await p.until("document.querySelector('.page-text textarea')", "metin okuma", 60000); ok("metin ve toplam okundu", (await p.js("import('./js/store.js').then(s=>s.listDocs()).then(d=>d[0].fields.total)")) === 1800);
  if (!process.argv.includes("--local")) {
    await p.until("navigator.serviceWorker.ready.then(()=>true)"); await p.send("Page.reload"); await p.until("navigator.serviceWorker.controller&&document.querySelector('.paper')"); const inst = await p.send("Page.getInstallabilityErrors"); ok("telefona yüklenebilir", !inst.installabilityErrors.length, inst.installabilityErrors.map((e) => e.errorId).join(", "));
    await p.send("Network.enable"); await p.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); await p.send("Page.reload"); await p.until("document.querySelector('.paper')", "çevrimdışı açılış"); ok("çevrimdışı açılıyor", true); await p.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
  const c = await b.page({ before: "try{localStorage['smts.lang']='tr'}catch{}" }); const code = await p.js("import('./js/request.js').then(m=>m.encodeRequest({from:'Deneme',items:['Fatura','Sözleşme'],note:''}))"); await c.open(url + "#r=" + code); await c.until("document.querySelectorAll('.form li').length===2", "istek linki"); ok("istek linki açılıyor", true); await sleep(200);
  ok("hata yok", !p.errors.length && !c.errors.length, [...p.errors, ...c.errors].join(" | "));
} catch (e) { ok("deneme", false, e.message.slice(0, 400)); }
await b.close(); process.exit(failures() ? 1 : 0);
