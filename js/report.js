// When print could not be read, the person can hand over what the reader saw.
// Nothing is sent from here: the phone's own share panel asks who gets it.
import { readFile } from "./store.js";
import { openPicture, toBlob, free } from "./pictures.js";
import { readerView } from "./ocr.js";

export async function readingReport(page) {
  const src = await readFile(page.id + ":src"), files = [], add = async (name, c) => { files.push(new File([await toBlob(c, "image/jpeg", 0.9)], name, { type: "image/jpeg" })); free(c); };
  const facts = { app: page.reader, page: { quad: page.quad && page.quad.map((p) => p.map((v) => +v.toFixed(4))), sw: page.sw, sh: page.sh, w: page.w, h: page.h, turn: page.turn, sure: !!page.sure, poor: !!page.poor }, reading: page.how, photo: src && { type: src.type, bytes: src.size }, phone: { agent: navigator.userAgent, screen: innerWidth + "x" + innerHeight + " @" + devicePixelRatio, cores: navigator.hardwareConcurrency, installed: !!navigator.standalone || matchMedia("(display-mode: standalone)").matches } };
  await add("reader.jpg", await readerView(page));
  // Drawn afresh, so the place and time a phone writes into its photos stay out.
  if (src) await add("photo.jpg", await openPicture(src));
  files.push(new File([JSON.stringify(facts, null, 1)], "reading.txt", { type: "text/plain" }));
  return files;
}
