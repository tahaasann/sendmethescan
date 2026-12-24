// Draws the PNG icons from icons/icon.svg. Run after changing the drawing.
import { readFileSync, writeFileSync } from "node:fs"; import { browser, ROOT } from "./browser.mjs";
const svg = readFileSync(ROOT + "icons/icon.svg", "utf8"), b = await browser();
for (const [name, px, pad, round] of [["icon-192", 192, 0, 1], ["icon-512", 512, 0, 1], ["icon-180", 180, 0, 0], ["mask-512", 512, 0.12, 0]]) {
  const p = await b.page({ w: px, h: px, scale: 1, mobile: false }), art = round ? svg : svg.replace('rx="14"', 'rx="0"');
  await p.js(`document.open();document.write(${JSON.stringify(`<style>body{margin:0;background:${round ? "transparent" : "#16233f"}}svg{display:block;width:${px * (1 - 2 * pad)}px;margin:${px * pad}px}</style>${art}`)});document.close()`);
  await p.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  writeFileSync(`${ROOT}icons/${name}.png`, Buffer.from((await p.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}
await b.close();
