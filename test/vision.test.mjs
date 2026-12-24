import { test } from "node:test";
import assert from "node:assert/strict";
import { findPage, sheetRatio, pageSize, warp, applyFilter } from "../js/vision.js";

// Repeatable noise, so a failure can be reproduced.
function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }

// Draws a printed page lying on a table, seen through a pinhole camera.
function scene({ w = 900, h = 1200, table = [96, 74, 58], paper = [236, 234, 228], ratio = 210 / 297, tilt = 0, spin = 0, pan = 0, scale = 0.72, shade = 0, noise = 6, box = false, shift = [0, 0], seed = 7 }) {
  const f = Math.max(w, h) * 0.8, z0 = f / (h * scale), hx = ratio / 2, hy = 0.5;
  const project = (X, Y) => {
    let x = X * Math.cos(spin) - Y * Math.sin(spin), y = X * Math.sin(spin) + Y * Math.cos(spin), z = 0;
    [y, z] = [y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt)];
    [x, z] = [x * Math.cos(pan) + z * Math.sin(pan), -x * Math.sin(pan) + z * Math.cos(pan)];
    return [w / 2 + shift[0] + (f * x) / (z + z0), h / 2 + shift[1] + (f * y) / (z + z0)];
  };
  const quad = [project(-hx, -hy), project(hx, -hy), project(hx, hy), project(-hx, hy)];
  const px = new Uint8ClampedArray(w * h * 4), r = rng(seed);
  const side = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  // Inverse of the page mapping, by solving the homography once.
  const [p0, p1, p2, p3] = quad, dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0], dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1];
  const den = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const M = [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + k * p3[0], p0[0], p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + k * p3[1], p0[1], g, k, 1];
  const [a, b, c, d, e, ff, gg, hh, i] = M;
  const I = [e * i - ff * hh, c * hh - b * i, b * ff - c * e, ff * gg - d * i, a * i - c * gg, c * d - a * ff, d * hh - e * gg, b * gg - a * hh, a * e - b * d];
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    const on = side(p0, p1, x, y) > 0 && side(p1, p2, x, y) > 0 && side(p2, p3, x, y) > 0 && side(p3, p0, x, y) > 0;
    let col = table, grain = Math.sin(x * 0.05 + Math.sin(y * 0.011) * 3) * 7;
    if (on) {
      const q = I[6] * x + I[7] * y + I[8], u = (I[0] * x + I[1] * y + I[2]) / q, v = (I[3] * x + I[4] * y + I[5]) / q;
      const row = Math.floor(v * 52), inRow = (v * 52) % 1; grain = 0; col = paper;
      if (u > 0.1 && u < 0.88 && row > 4 && row < 46 && row % 5 && inRow > 0.3 && inRow < 0.75 && Math.sin(u * 260 + row * 9) > -0.2) col = [40, 42, 52];
      if (box && ((Math.abs(u - 0.08) < 0.004 || Math.abs(u - 0.92) < 0.004) && v > 0.08 && v < 0.92 || (Math.abs(v - 0.08) < 0.003 || Math.abs(v - 0.92) < 0.003) && u > 0.08 && u < 0.92)) col = [20, 20, 20];
    }
    const light = 1 - shade * (x / w) * 0.9 + (r() - 0.5) * (noise / 100);
    px[o] = (col[0] + grain) * light; px[o + 1] = (col[1] + grain) * light; px[o + 2] = (col[2] + grain * 0.6) * light; px[o + 3] = 255;
  }
  return { px, w, h, quad: quad.map(([x, y]) => [x / w, y / h]) };
}

const worst = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));

const cases = {
  "straight on a dark table": {},
  "tilted away": { tilt: 0.5 },
  "turned 14 degrees": { spin: 0.245 },
  "turned the other way and tilted": { spin: -0.2, tilt: -0.35, pan: 0.2 },
  "strong shadow across the page": { shade: 0.6, tilt: 0.2 },
  "pale wooden table": { table: [214, 184, 140], noise: 5 },
  "light grey desk": { table: [186, 188, 190], noise: 4 },
  "printed frame inside the page": { box: true, tilt: 0.2 },
  "US Letter": { ratio: 8.5 / 11, tilt: 0.3 },
  "small page, off centre": { scale: 0.45, shift: [120, -140] },
  "ID card": { ratio: 85.6 / 54, scale: 0.4, tilt: 0.2 },
  "wide picture": { w: 1280, h: 720, scale: 0.85, tilt: 0.25 },
  "dark cover on a white desk": { paper: [48, 56, 90], table: [226, 226, 224] },
};
for (const [name, opt] of Object.entries(cases)) test("finds the page: " + name, () => {
  const s = scene(opt), live = findPage(s.px, s.w, s.h), fine = findPage(s.px, s.w, s.h, { fine: true });
  assert.ok(live, "no page found (live)"); assert.ok(fine, "no page found");
  assert.ok(worst(live.quad, s.quad) < 0.022, "live corner error " + worst(live.quad, s.quad).toFixed(4));
  assert.ok(worst(fine.quad, s.quad) < 0.008, "corner error " + worst(fine.quad, s.quad).toFixed(4));
});

test("holds up on 60 random scenes", () => {
  const r = rng(41), miss = [];
  for (let i = 0; i < 60; i++) {
    const o = { w: 450, h: 600, seed: i + 1, tilt: (r() - 0.5) * 0.9, pan: (r() - 0.5) * 0.5, spin: (r() - 0.5) * 0.55, scale: 0.5 + r() * 0.22, shade: r() * 0.5, noise: 3 + r() * 6, box: r() > 0.6, ratio: [210 / 297, 8.5 / 11, 297 / 210, 0.45][i % 4], table: [[96, 74, 58], [150, 120, 90], [60, 62, 70], [120, 140, 120]][(i >> 2) % 4] };
    if (o.ratio > 1) o.scale *= 0.62;
    const s = scene(o), p = findPage(s.px, s.w, s.h); if (!p || worst(p.quad, s.quad) > 0.03) miss.push(`#${i} ${p ? worst(p.quad, s.quad).toFixed(3) : "none"}`);
  }
  assert.ok(miss.length <= 1, miss.join("  "));
});

test("reports nothing when there is no page", () => {
  const w = 600, h = 800, px = new Uint8ClampedArray(w * h * 4), r = rng(3);
  for (let i = 0; i < px.length; i += 4) { const v = 120 + Math.sin((i / 4 % w) * 0.05) * 8 + r() * 10; px[i] = v; px[i + 1] = v * 0.8; px[i + 2] = v * 0.6; px[i + 3] = 255; }
  assert.equal(findPage(px, w, h), null);
});

test("recovers the paper shape from an angled photo", () => {
  for (const [ratio, tilt, pan] of [[210 / 297, 0, 0], [210 / 297, 0.5, 0], [210 / 297, 0, 0.4], [210 / 297, 0.45, 0.25], [8.5 / 11, 0.5, 0.1], [85.6 / 54, 0.4, 0.3]]) {
    const s = scene({ ratio, tilt, pan, scale: ratio > 1 ? 0.45 : 0.7 });
    assert.ok(Math.abs(sheetRatio(s.quad, s.w, s.h) / ratio - 1) < 0.02, `${ratio} → ${sheetRatio(s.quad, s.w, s.h)}`);
  }
});

test("straightens and whitens a shaded page", () => {
  const s = scene({ tilt: 0.4, shade: 0.6 }), { W, H } = pageSize(s.quad, s.w, s.h), flat = warp(s.px, s.w, s.h, s.quad, W, H);
  const lum = (d, u, v) => { let t = 0; for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) t += d[((Math.round(v * H) + y) * W + Math.round(u * W) + x) * 4]; return t / 25; };
  assert.ok(lum(flat, 0.05, 0.5) - lum(flat, 0.95, 0.5) > 50, "the test page should be shaded");
  for (const mode of ["clean", "bw"]) {
    const d = applyFilter(flat.slice(), W, H, mode);
    for (const [u, v] of [[0.05, 0.5], [0.95, 0.5], [0.95, 0.95], [0.5, 0.96]]) assert.ok(lum(d, u, v) > 243, `${mode} paper at ${u},${v} is ${lum(d, u, v)}`);
    let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90) ink++;
    assert.ok(ink / (W * H) > 0.05, `${mode} lost the print: ${ink / (W * H)}`);
  }
});

// Paper in a hand: curled, fingers over the edge, a cluttered room behind it.
// A full page of print must not be taken for the sheet itself.
test("finds sheets held in a hand", async () => {
  const { handScene, holds } = await import("./hand.mjs"), miss = [];
  for (const [i, o] of holds(30, 23).entries()) { const s = handScene({ ...o, w: 405, h: 720 }), p = findPage(s.px, s.w, s.h, { fine: true }), e = p ? worst(p.quad, s.quad) : 9; if (e > 0.05) miss.push(`#${i} ${o.room} ${e.toFixed(2)}`); }
  assert.ok(miss.length <= 3, miss.join("  "));
});

// The phone, the hand and the head stand between the lamp and the paper. The rim
// of their shadow must not pass for the edge of the sheet.
test("finds sheets lying in shade", async () => {
  const { handScene, shaded } = await import("./hand.mjs"), miss = [];
  for (const [i, o] of shaded(36, 7).entries()) { const s = handScene(o), p = findPage(s.px, s.w, s.h, { fine: true }), e = p ? worst(p.quad, s.quad) : 9; if (e > 0.05) miss.push(`#${i} ${o.room}/${o.name} ${e.toFixed(2)}`); }
  assert.ok(miss.length <= 6, miss.join("  "));
});

test("shade disappears from the page, print stays", async () => {
  const { handScene, SHADES } = await import("./hand.mjs");
  for (const [name, shadows] of Object.entries(SHADES)) for (const mode of ["clean", "bw"]) {
    const s = handScene({ w: 900, h: 1200, room: "table", fill: 0.9, thumbs: [], pitch: -0.1, light: 0.86, side: 0.18, noise: 6, blur: 1, seed: 4, shadows }), W = 640, H = 905, out = applyFilter(warp(s.px, s.w, s.h, s.quad, W, H), W, H, mode); let grey = 0, all = 0, ink = 0;
    // The left margin and the foot of the sheet are bare paper.
    for (let y = 20; y < H - 20; y++) for (let x = 14; x < W - 14; x++) { const v = out[(y * W + x) * 4 + 1]; if (x < W * 0.07 || y > H * 0.93) { all++; if (v < 235) grey++; } else if (v < 110) ink++; }
    assert.ok(grey / all < 0.012, `${name} ${mode}: ${((grey / all) * 100).toFixed(1)}% of the paper is grey`); assert.ok(ink > W * H * 0.03, `${name} ${mode}: print is gone`);
  }
});
