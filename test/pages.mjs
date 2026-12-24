// Printed pages as pictures, and hand-held photos of them. Needs Chrome and ffmpeg.
import { execFileSync } from "node:child_process"; import { existsSync, writeFileSync } from "node:fs"; import path from "node:path";
import { browser, OUT } from "./browser.mjs"; import { handScene } from "./hand.mjs";
export const LETTER = `Sayın Yetkili, Kadıköy Şubesi Müdürlüğü'ne 14 Aralık 2026 tarihinde yaptığım başvuruya ilişkin açıklamalarımı aşağıda bilgilerinize sunuyorum. Bina yönetimiyle imzaladığımız sözleşme gereği aylık aidat 1.250,00 TL olarak belirlenmiş, ödemelerin her ayın beşinci gününe kadar yapılması kararlaştırılmıştır. Buna karşın kasım ayında gönderilen bildirimde tutar 1.475,50 TL olarak yazılmıştır. Aradaki farkın hangi hizmetten kaynaklandığı belirtilmemiş, tarafımıza yazılı bir açıklama da ulaşmamıştır. Asansör bakımı, bahçe düzenlemesi ve ortak alan aydınlatması için ayrılan bütçenin ayrıntılı dökümünü istiyoruz. Ayrıca çatı onarımı sırasında üçüncü kattaki dairede oluşan su sızıntısı hâlâ giderilmemiştir. Duvardaki nem ölçümü yüzde yetmiş sekiz çıkmış, boya kabarmış ve elektrik tesisatı kullanılamaz hâle gelmiştir. Konunun ivedilikle incelenmesini, yanlış hesaplanan tutarın düzeltilmesini ve onarım takviminin tarafımıza bildirilmesini rica ederim. Gereğini bilgilerinize arz eder, iyi çalışmalar dilerim.`;
export const LETTER_WORDS = [...new Set(LETTER.split(/\s+/).map((x) => x.replace(/[.,']+$/g, "").toLocaleLowerCase("tr")).filter((x) => x.length > 2))];
export async function letterPage() {
  const jpg = path.join(OUT, "mektup.png");
  if (!existsSync(jpg)) { const b = await browser(), p = await b.page({ w: 794, h: 1123, scale: 2.0834, mobile: false }); const s = LETTER.split(/(?<=\.) /), para = [s.slice(0, 1), s.slice(1, 5), s.slice(5, 8), s.slice(8)].map((x) => `<p>${x.join(" ")}</p>`).join("");
    await p.js(`document.open();document.write(${JSON.stringify(`<!doctype html><meta charset=utf-8><style>body{margin:0;background:#fff;color:#1b1c22;font:15px/1.55 'Times New Roman';padding:88px 80px;width:634px}h1{font:700 19px Arial;text-align:center;margin:0 0 26px}p{margin:0 0 14px;text-align:justify;text-indent:32px}</style><h1>DİLEKÇE</h1>${para}${para}<div style="text-align:right">Ayşe Yılmaz<br>0532 000 00 00</div>`)});document.close()`); await p.sleep(200); writeFileSync(jpg, Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64")); await b.close(); }
  return pixels(jpg);
}
export function pixels(file) { const [w, h] = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", file]).toString().trim().split(",").map(Number); return { d: execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 30 }), w, h }; }
export function savePicture(file, px, w, h, filter = "null") { execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-i", "-", "-vf", filter, "-q:v", "3", file], { input: Buffer.from(px.buffer) }); }
/** Photos as a phone camera would deliver them: soft lens, grain, JPEG. */
export async function heldPhotos(list) {
  const page = await letterPage(), made = [];
  for (const [name, w, h, o] of list) { const file = path.join(OUT, `el-${name}.jpg`); made.push(file); if (existsSync(file)) continue; const s = handScene({ page, w, h, fill: 0.86, room: "room", thumbs: [["bottom", 0.8]], yaw: 0.12, pitch: 0.15, roll: 0.05, bend: 0.025, light: 0.85, side: 0.25, noise: 7, blur: 3, seed: 3, ...o }); savePicture(file, s.px, w, h, "gblur=sigma=0.7"); }
  return made;
}
/**
 * The same shaded sheet twice: a frame from the browser's live camera (few dots,
 * a little shake, smeared grain) and a photo from the phone's own camera.
 */
export const CAMERAS = { kare: [1080, 1440, "gblur=sigma=1.0,avgblur=sizeX=2:sizeY=1,hqdn3d=3", 9], foto: [2250, 3000, "gblur=sigma=0.8", 6] };
export async function shadedPhoto(shade, camera) {
  const { SHADES } = await import("./hand.mjs"), file = path.join(OUT, `golge-${shade}-${camera}.jpg`), [w, h, lens, noise] = CAMERAS[camera], o = { w, h, room: "table", fill: 0.9, thumbs: [], yaw: 0.03, pitch: -0.1, roll: 0.03, bend: 0.004, light: 0.86, side: 0.18, noise, blur: 1, seed: 4, shadows: SHADES[shade] };
  if (!existsSync(file)) { const s = handScene({ page: await letterPage(), ...o }); savePicture(file, s.px, w, h, lens); writeFileSync(file + ".json", JSON.stringify(s.quad)); } return file;
}
