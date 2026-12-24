// End to end, in a phone-sized Chrome with a fake camera: node test/e2e.mjs [scan|request|rest]
import { writeFileSync } from "node:fs"; import path from "node:path";
import { browser, serve, ok, failures, sleep, OUT } from "./browser.mjs";
import { makeSamples, photos } from "./samples.mjs";

const only = process.argv[2]; await makeSamples();
const CAMERA = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-video-capture=${photos.video}`];
// Stands in for Android's share panel, which accepts PDFs and pictures but no Word files.
const SHARE = `window.__shared=[];navigator.canShare=(d)=>(d.files||[]).every(f=>/pdf|image|text/.test(f.type));navigator.share=async(d)=>{window.__shared.push({title:d.title,url:d.url,text:d.text,files:await Promise.all((d.files||[]).map(async f=>({name:f.name,type:f.type,size:f.size,data:btoa(String.fromCharCode(...new Uint8Array(await f.slice(0,8).arrayBuffer())))})))})};`;
const lang = (l) => `try{localStorage['smts.lang']='${l}';localStorage['smts.noinstall']='1'}catch{}`;
const grabFile = (i = 0) => `(async()=>{const m=await import('./js/send.js'),s=await import('./js/store.js');const d=(await s.listDocs())[${i}];return d})()`;
const exportDoc = (format, i = 0) => `(async()=>{const m=await import('./js/send.js'),s=await import('./js/store.js');const d=(await s.listDocs())[${i}],[f]=await m.filesFor(d,'${format}');const b=new Uint8Array(await f.arrayBuffer());let t='';for(let k=0;k<b.length;k+=8192)t+=String.fromCharCode(...b.subarray(k,k+8192));return btoa(t)})()`;

async function scanning(site) {
  const b = await browser(CAMERA), p = await b.page({ before: SHARE + lang("tr") }); await p.open(site.url);
  await p.until("document.querySelector('.scan-card')"); await sleep(300); await p.shot("01-ana");
  ok("başlangıçta metin okuyucu indirilmiyor", !site.hits.some((u) => u.includes("vendor")));
  await p.tap(".scan-card"); await p.until("document.querySelector('.camera-hint')?.textContent==='Kâğıt bulundu'", "kâğıt bulundu yazısı"); await sleep(500); await p.shot("02-kamera");
  await p.tap(".shutter"); await p.until("document.querySelector('.camera-done b')?.textContent==='1'", "ilk sayfa"); await p.tap(".shutter"); await p.until("document.querySelector('.camera-done b')?.textContent==='2'", "ikinci sayfa"); await p.shot("03-iki-sayfa");
  await p.tap(".camera-done"); await p.until("document.querySelectorAll('.rail img').length===2&&[...document.querySelectorAll('.rail img')].every(i=>i.complete&&i.naturalWidth)", "belge ekranı"); await sleep(200); await p.shot("04-belge");
  await p.tap(".rail figure button"); await p.until("document.querySelector('.zoom')"); await sleep(100); await p.shot("04b-yakin"); await p.tap(".zoom .icon-button"); await p.until("!document.querySelector('.zoom')");
  const d = await p.js(grabFile()), r = d.pages[0].w / d.pages[0].h;
  ok("düzleştirilmiş sayfa A4 oranında", Math.abs(r / (210 / 297) - 1) < 0.01, `${d.pages[0].w}×${d.pages[0].h}`);
  ok("kamera belge ekranında kapalı", await p.js("!document.querySelector('video')"));
  await p.tap("text=Siyah beyaz"); await p.until("document.querySelector('.looks [aria-pressed=true]').textContent==='Siyah beyaz'&&!document.querySelector('figure.busy')"); await p.shot("05-siyah-beyaz");
  await p.tap("text=Döndür"); await p.until("(()=>{const i=document.querySelector('.rail img');return i.complete&&i.naturalWidth>i.naturalHeight})()", "döndürme"); for (let i = 0; i < 3; i++) { await p.until("!document.querySelector('figure.busy')"); await p.tap("text=Döndür"); await sleep(80); } await p.until("!document.querySelector('figure.busy')&&(()=>{const i=document.querySelector('.rail img');return i.complete&&i.naturalWidth&&i.naturalWidth<i.naturalHeight})()", "geri döndürme");
  await p.tap("text=Temiz"); await p.until("document.querySelector('.looks [aria-pressed=true]').textContent==='Temiz'&&!document.querySelector('figure.busy')");
  await p.tap("text=Köşeler"); await p.until("document.querySelector('.crop-dot')"); await sleep(250); await p.shot("06-koseler");
  const c = await p.spot("[aria-label='Sol üst köşe']"); await p.touch("touchStart", c.x, c.y); for (let i = 1; i <= 6; i++) await p.touch("touchMove", c.x + i * 4, c.y + i * 5); await sleep(80); await p.shot("07-buyutec"); await p.touch("touchEnd");
  const moved = await p.spot("[aria-label='Sol üst köşe']"); ok("köşe parmağı izliyor", Math.abs(moved.x - c.x - 24) < 2 && Math.abs(moved.y - c.y - 30) < 2, `${(moved.x - c.x).toFixed(1)}, ${(moved.y - c.y).toFixed(1)}`);
  await p.js("history.back()"); await p.until("!document.querySelector('.crop')", "geri tuşu köşe ekranını kapatır"); ok("geri tuşu belgede bırakır", await p.js("!!document.querySelector('.rail')"));
  await p.tap("text=Metin ve veri"); await p.tap("text=Metni oku"); await p.until("document.querySelector('.page-text textarea')", "metin okuma", 60000); await sleep(150); await p.shot("08-veri");
  const f = (await p.js(grabFile())).fields; ok("fatura kendiliğinden tanındı", (await p.js(grabFile())).kind === "invoice");
  for (const [k, v] of Object.entries({ total: 1800, tax: 300, date: "2026-12-03", number: "GNS2026000000123", currency: "TRY", taxId: "1234567890" })) ok("alan okundu: " + k, f[k] === v, JSON.stringify(f[k])); ok("satıcı okundu", /G[ÜU]NE[ŞS] KIRTAS/.test(f.seller), f.seller);
  await p.tap("text=Gönder"); await p.until("document.querySelector('.formats')"); await p.until("[...document.querySelectorAll('.sheet .button')].some(b=>b.textContent==='Gönder'&&!b.disabled)", "PDF hazır"); await p.shot("09-gonder");
  await p.tap(".sheet .button.primary"); await p.until("window.__shared.length===1"); const s = (await p.js("window.__shared"))[0].files[0]; ok("PDF paylaşıldı", s.type === "application/pdf" && Buffer.from(s.data, "base64").toString().startsWith("%PDF-1.4"), `${s.name}, ${Math.round(s.size / 1024)} KB`);
  await p.tap("text=Gönder"); await p.tap("text=Word"); await p.until("[...document.querySelectorAll('.sheet .button')].some(b=>b.textContent==='Telefona kaydet'&&!b.disabled&&b.classList.contains('primary'))", "Word yalnız kaydedilir"); ok("paylaşılamayan türde Gönder gizli", await p.js("[...document.querySelectorAll('.sheet .button')].find(b=>b.textContent==='Gönder').hidden")); await p.js("history.back()"); await p.until("!document.querySelector('.sheet')"); ok("geri tuşu önce paneli kapatır", await p.js("!!document.querySelector('.doc')"));
  for (const x of ["pdf", "docx", "xlsx", "csv", "txt", "json"]) writeFileSync(path.join(OUT, "cikti." + x), Buffer.from(await p.js(exportDoc(x)), "base64"));
  await p.tap("[aria-label='Geri']"); await p.until("document.querySelector('.paper')"); await sleep(250); await p.shot("10-arsiv");
  await p.send("Page.reload"); await p.until("document.querySelector('.paper')"); ok("yenileyince belge duruyor", (await p.js("document.querySelector('.paper-total')?.textContent||''")).includes("1.800,00"));
  ok("adres hiç değişmedi", (await p.js("location.href")) === site.url); ok("tarayıcıda hata yok", !p.errors.length, p.errors.join(" | ")); await b.close();
}

async function requesting(site) {
  const b = await browser(CAMERA), a = await b.page({ before: SHARE + lang("en") }); await a.open(site.url);
  await a.tap(".ask-card"); await a.type(".ask input", "Harbor Homes <b>"); await a.tap("text=ID card, front and back"); await a.tap("text=Contract"); await a.type(".add-row input", "Last electricity bill"); await sleep(50); await a.shot("20-iste");
  await a.tap("text=Make the link"); await a.until("document.querySelector('.link')"); await a.shot("21-link"); const link = await a.js("document.querySelector('.link').textContent"); ok("link bilgileri # sonrasında", link.startsWith(site.url + "#r="), link.length + " karakter");
  await a.tap("text=Send the link"); ok("link paylaşıldı", (await a.js("window.__shared[0].url")) === link);
  const c = await b.page({ before: SHARE + lang("en") }); await c.open(link); await c.until("document.querySelector('.form li')"); await sleep(200); await c.shot("22-musteri");
  ok("isim düz yazı olarak görünüyor", (await c.js("document.querySelector('.form h1').textContent")).startsWith("Harbor Homes <b> asks") && !(await c.js("!!document.querySelector('.form h1 b')"))); ok("üç belge listede", (await c.js("document.querySelectorAll('.form li').length")) === 3);
  await c.tap(".form li:nth-child(1) button"); await c.until("document.querySelector('.camera')"); await c.files("text=From gallery", [photos.card]); await c.until("document.querySelector('.camera-done b')?.textContent==='1'", "kart eklendi"); await c.tap(".camera-done"); await c.until("document.querySelectorAll('.form li.got').length===1", "liste işaretlendi");
  await c.tap(".form li:nth-child(2) button"); await c.until("document.querySelector('.camera')"); await c.files("text=From gallery", [photos.letter]); await c.until("document.querySelector('.camera-done b')?.textContent==='1'"); await c.tap(".camera-done"); await c.until("document.querySelectorAll('.form li.got').length===2"); await sleep(300); await c.shot("23-iki-belge");
  await c.send("Page.reload"); await c.until("document.querySelectorAll('.form li.got').length===2", "yenileyince ilerleme durur"); ok("yenileyince ilerleme duruyor", true);
  await c.tap("text=Send 2 of 3 papers"); await c.until("window.__shared.length===1"); const f = (await c.js("window.__shared"))[0].files; ok("iki ayrı PDF paylaşıldı", f.length === 2 && f.every((x) => x.type === "application/pdf"), f.map((x) => x.name).join(", "));
  await c.tap("text=Delete them from this phone"); await c.tap(".sheet .danger"); await c.until("document.querySelectorAll('.form li.got').length===0", "silindi"); ok("müşteri telefonundan silindi", (await c.js("import('./js/store.js').then(s=>s.listDocs()).then(d=>d.filter(x=>/ID card|Contract/.test(x.name)).length)")) === 0);
  ok("belge sunucuya gitmedi", !site.hits.some((u) => /r=|\.pdf|\.jpg/.test(u))); await c.open("about:blank"); await c.open(site.url + "#r=bozuk"); await c.until("document.querySelector('.empty')"); ok("bozuk link anlaşılır uyarı veriyor", (await c.js("document.querySelector('.empty').textContent")).includes("damaged")); ok("hata yok", !a.errors.length && !c.errors.length, [...a.errors, ...c.errors].join(" | ")); await b.close();
}

async function rest(site) {
  const b = await browser([]), p = await b.page({ w: 320, h: 568, dark: true, before: SHARE + lang("tr") }); await p.open(site.url);
  await p.tap(".scan-card"); await p.until("!document.querySelector('.camera-trouble').hidden", "kamerasız durum"); await p.shot("30-kamera-yok"); ok("kamera yokken çekim düğmesi kapalı", await p.js("document.querySelector('.shutter').disabled"));
  await p.files("text=Fotoğraf seç", [photos.blank]); await p.until("document.querySelector('.crop')", "köşe ekranı açılır"); await sleep(200); await p.shot("31-kenar-yok"); await p.tap("text=Bu köşeleri kullan"); await p.until("document.querySelector('.camera-done b')?.textContent==='1'");
  await p.files("text=Fotoğraf seç", [photos.letter]); await p.until("document.querySelector('.camera-done b')?.textContent==='2'"); await p.tap(".camera-done"); await p.until("document.querySelectorAll('.rail img').length===2"); await sleep(300); await p.shot("32-dar-karanlik");
  await p.js("document.querySelector('.rail').scrollLeft=9999"); await sleep(200); await p.tap("text=Öne al"); await sleep(300); const order = await p.js(grabFile()); ok("sayfa sırası değişti", order.pages.length === 2 && order.pages[0].w / order.pages[0].h < 0.8 && Math.abs(order.pages[0].w / order.pages[0].h - 8.5 / 11) < 0.01, order.pages.map((x) => x.w + "×" + x.h).join(" "));
  await p.js("document.querySelector('.rail').scrollLeft=9999"); await sleep(200); await p.tap("text=Sil"); await p.tap(".sheet .danger"); await p.until("document.querySelectorAll('.rail img').length===1"); ok("sayfa silindi", true);
  const wide = async (n) => ok("320 px'te taşma yok: " + n, await p.js("document.documentElement.scrollWidth<=320"), await p.js("document.documentElement.scrollWidth")); await wide("belge"); await p.tap("text=Metin ve veri"); await wide("metin"); await p.tap("[aria-label='Geri']"); await p.until("document.querySelector('.home')"); await wide("ana"); await p.shot("33-ana-karanlik");
  await p.tap("[aria-label='Ayarlar']"); await p.until("document.querySelector('.settings')"); await wide("ayarlar"); await p.shot("34-ayarlar");
  // Its own system: the page talks to an address of the person's choosing.
  const got = []; await p.send("Fetch.enable", { patterns: [{ urlPattern: "https://hook.test/*" }] });
  let status = 200; p.on["Fetch.requestPaused"] = (e) => { got.push({ method: e.request.method, body: e.request.postData, referrer: e.request.headers.Referer }); status ? p.send("Fetch.fulfillRequest", { requestId: e.requestId, responseCode: status, responseHeaders: [{ name: "Access-Control-Allow-Origin", value: "*" }], body: "b2s=" }) : p.send("Fetch.failRequest", { requestId: e.requestId, errorReason: "ConnectionReset" }); };
  const post = (setup) => p.js(`(async()=>{const m=await import('./js/send.js'),s=await import('./js/store.js'),o=await import('./js/ocr.js');${setup};const [d]=await s.listDocs();await o.readText(d,'en');return m.sendToSystem(d)})()`);
  const no = await post("m.saveSettings({hook:'http://x.test'})"), yes = await post("m.saveSettings({hook:'https://hook.test/in',key:'sır',hookPdf:false})"); status = 500; const err = await post("0"); status = 0; const lost = await post("0"); await p.send("Fetch.disable");
  const body = got[0] && JSON.parse(got[0].body); ok("kendi sistemine gitti", yes === "Gönderildi." && got[0].method === "POST" && body.secret === "sır" && /RENTAL AGREEMENT/.test(body.text) && !got[0].referrer, yes); ok("https olmayan adres hiç denenmedi", got.length === 3 && no.includes("https://"), no); ok("sunucu hatası söyleniyor", err.includes("500"), err); ok("yanıt yoksa yeniden göndermiyor, uyarıyor", lost.includes("Yanıt gelmedi"));
  const zip = await p.js("(async()=>{const m=await import('./js/send.js'),s=await import('./js/store.js');const f=await m.backupFile(await s.listDocs());const b=new Uint8Array(await f.arrayBuffer());let t='';for(let k=0;k<b.length;k+=8192)t+=String.fromCharCode(...b.subarray(k,k+8192));return btoa(t)})()"); writeFileSync(path.join(OUT, "yedek.zip"), Buffer.from(zip, "base64"));
  await p.until("navigator.serviceWorker.ready.then(()=>caches.keys()).then(k=>k.length>0)"); await p.send("Page.reload"); await p.until("navigator.serviceWorker.controller"); site.close(); await sleep(200); await p.send("Page.reload"); await p.until("document.querySelector('.paper')", "çevrimdışı açılış"); ok("sunucu kapalıyken açılıyor", true);
  await p.tap(".paper"); await p.until("document.querySelector('.rail img')?.naturalWidth"); ok("çevrimdışı belge açılıyor", true); await p.tap("text=Metin ve veri"); ok("metin çevrimdışı duruyor", (await p.js("document.querySelector('.page-text textarea')?.value||''")).includes("RENTAL"));
  const noise = p.errors.filter((e) => !/net::ERR|Failed to load|favicon/.test(e)); ok("hata yok", !noise.length, noise.join(" | ")); await b.close();
}

for (const [name, run] of Object.entries({ scan: scanning, request: requesting, rest })) if (!only || only === name) { const site = await serve(); try { await run(site); } catch (e) { ok(name, false, e.message.split("\n").slice(0, 4).join(" / ")); } finally { try { site.close(); } catch {} } }
process.exit(failures() ? 1 : 0);
