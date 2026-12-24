// Page finding, straightening and cleaning. Pure functions on RGBA arrays:
// they run in a worker in the browser and in Node for the tests.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Area-averaged shrink so the longest side is at most `max`. */
export function shrink(src, w, h, max) {
  const s = Math.max(w, h) / max;
  if (s <= 1) return { data: src, w, h };
  const W = Math.max(1, Math.round(w / s)), H = Math.max(1, Math.round(h / s));
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    const sy = Math.max(1, Math.floor((y1 - y0) / 4));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W));
      const sx = Math.max(1, Math.floor((x1 - x0) / 4));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy += sy) for (let xx = x0; xx < x1; xx += sx) {
        const i = (yy * w + xx) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; n++;
      }
      const o = (y * W + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { data: out, w: W, h: H };
}

function luminance(d, w, h) {
  const o = new Float32Array(w * h);
  for (let i = 0, j = 0; i < o.length; i++, j += 4) o[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  return o;
}

// Paper has little colour. On a bright wooden table it hardly differs in
// brightness, but it does in this map.
function paleness(d, w, h) {
  const o = new Float32Array(w * h);
  for (let i = 0, j = 0; i < o.length; i++, j += 4) {
    const hi = Math.max(d[j], d[j + 1], d[j + 2]), lo = Math.min(d[j], d[j + 1], d[j + 2]);
    o[i] = 255 - Math.min(255, (hi - lo) * 2);
  }
  return o;
}

function blur(a, w, h, passes = 2) {
  let src = a, tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const r = y * w, g = (k) => src[r + clamp(x + k, 0, w - 1)];
      tmp[r + x] = (g(-2) + 4 * g(-1) + 6 * g(0) + 4 * g(1) + g(2)) / 16;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const g = (k) => tmp[clamp(y + k, 0, h - 1) * w + x];
      dst[y * w + x] = (g(-2) + 4 * g(-1) + 6 * g(0) + 4 * g(1) + g(2)) / 16;
    }
    src = dst; if (p < passes - 1) dst = new Float32Array(w * h);
  }
  return src;
}

// Fills anything dark and thin, so print and ruled lines vanish and only the
// sheet itself is left to look at.
function dropPrint(a, w, h, rad) {
  let src = a;
  for (const pick of [Math.max, Math.min]) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = src[y * w + x];
      for (let k = -rad; k <= rad; k++) v = pick(v, src[clamp(y + k * dy, 0, h - 1) * w + clamp(x + k * dx, 0, w - 1)]);
      out[y * w + x] = v;
    }
    src = out;
  }
  return src;
}

const TURN = Math.PI * 2;
const COS = new Float32Array(180), SIN = new Float32Array(180);
for (let t = 0; t < 180; t++) { COS[t] = Math.cos((t * TURN) / 180); SIN[t] = Math.sin((t * TURN) / 180); }

const meet = (a, b) => {
  const d = a.c * b.s - b.c * a.s;
  if (Math.abs(d) < 0.2) return null;
  return [(a.r * b.s - b.r * a.s) / d, (a.c * b.r - b.c * a.r) / d];
};

// Every edge votes with the direction its brightness rises in. A sheet that is
// brighter than the table has a left edge pointing right, a top edge pointing
// down and so on, so each line already knows which side of the page it can be.
function findQuad(map, w, h) {
  const g = blur(dropPrint(map, w, h, 3), w, h);
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h), mag = new Float32Array(w * h);
  const hist = new Uint32Array(1025);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const a = g[i - w - 1], b = g[i - w], c = g[i - w + 1], d = g[i - 1], e = g[i + 1], f = g[i + w - 1], k = g[i + w], l = g[i + w + 1];
    gx[i] = c + 2 * e + l - a - 2 * d - f; gy[i] = f + 2 * k + l - a - 2 * b - c;
    mag[i] = Math.hypot(gx[i], gy[i]); hist[Math.min(1024, mag[i] | 0)]++;
  }
  let left = w * h * 0.16, cut = 1024;
  while (cut > 9 && left > 0) left -= hist[cut--];

  const diag = Math.ceil(Math.hypot(w, h)), R = diag * 2 + 1;
  const votes = new Float32Array(180 * R), sides = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x, m = mag[i];
    if (m <= cut) continue;
    const ux = gx[i] / m, uy = gy[i] / m, dx = Math.round(ux), dy = Math.round(uy);
    if (mag[i + dy * w + dx] > m || mag[i - dy * w - dx] >= m) continue;
    const t = Math.round((Math.atan2(uy, ux) / TURN) * 180 + 180) % 180;
    const weight = Math.min(m, 160);
    for (let k = -3; k <= 3; k++) {
      const tt = (t + k + 180) % 180, r = Math.round(x * COS[tt] + y * SIN[tt]) + diag;
      votes[tt * R + r] += weight;
    }
    let bits = 0;
    for (let q = 0; q < 4; q++) { const off = Math.abs(((t - q * 45 + 270) % 180) - 90); if (off <= 24) bits |= 1 << q; }
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) sides[yy * w + xx] |= bits;
  }

  const lines = [[], [], [], []];
  for (let q = 0; q < 4; q++) {
    const cand = [];
    for (let k = -21; k <= 21; k++) {
      const t = (q * 45 + k + 180) % 180;
      for (let r = 1; r < R - 1; r++) {
        const v = votes[t * R + r];
        if (v > 700 && v >= votes[t * R + r - 1] && v >= votes[t * R + r + 1]) cand.push({ v, t, r: r - diag, c: COS[t], s: SIN[t] });
      }
    }
    cand.sort((a, b) => b.v - a.v);
    for (const c of cand) {
      if (lines[q].length >= 7) break;
      if (!lines[q].some((l) => Math.min(Math.abs(l.t - c.t), 180 - Math.abs(l.t - c.t)) <= 5 && Math.abs(l.r - c.r) <= 5)) lines[q].push(c);
    }
  }

  const inside = (p) => p && p[0] > -w * 0.06 && p[0] < w * 1.06 && p[1] > -h * 0.06 && p[1] < h * 1.06;
  const support = (a, b, q) => {
    let hit = 0; const n = 28;
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1), x = Math.round(a[0] + (b[0] - a[0]) * f), y = Math.round(a[1] + (b[1] - a[1]) * f);
      if (x >= 0 && y >= 0 && x < w && y < h && sides[y * w + x] & (1 << q)) hit++;
    }
    return hit / n;
  };
  // A printed frame is white on both sides; the edge of a sheet is not.
  const step = (a, b, line) => {
    let sum = 0, n = 0; const off = 5;
    for (let k = 1; k <= 10; k++) {
      const f = k / 11, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      const xi = Math.round(x + line.c * off), yi = Math.round(y + line.s * off), xo = Math.round(x - line.c * off), yo = Math.round(y - line.s * off);
      if (xi < 0 || yi < 0 || xi >= w || yi >= h || xo < 0 || yo < 0 || xo >= w || yo >= h) continue;
      sum += g[yi * w + xi] - g[yo * w + xo]; n++;
    }
    return n ? sum / n : 0;
  };

  let best = null;
  const [L, T, RR, B] = lines;
  for (const l of L) for (const t of T) {
    const tl = meet(l, t); if (!inside(tl)) continue;
    for (const r of RR) {
      const tr = meet(r, t); if (!inside(tr) || tr[0] - tl[0] < w * 0.15) continue;
      const sTop = support(tl, tr, 1); if (sTop < 0.35) continue;
      for (const b of B) {
        const br = meet(r, b), bl = meet(l, b);
        if (!inside(br) || !inside(bl) || bl[1] - tl[1] < h * 0.1 || br[1] - tr[1] < h * 0.1 || br[0] - bl[0] < w * 0.15) continue;
        const area = Math.abs((tl[0] - br[0]) * (tr[1] - bl[1]) - (tr[0] - bl[0]) * (tl[1] - br[1])) / 2 / (w * h);
        if (area < 0.08) continue;
        const s = [support(tl, bl, 0), sTop, support(tr, br, 2), support(bl, br, 3)];
        const min = Math.min(...s); if (min < 0.35) continue;
        const contrast = Math.min(step(tl, bl, l), step(tl, tr, t), step(tr, br, r), step(bl, br, b));
        const score = ((s[0] + s[1] + s[2] + s[3]) / 4) * (0.55 + 0.45 * Math.sqrt(area)) * clamp(contrast / 14, 0.35, 1);
        if (!best || score > best.score) best = { score, quad: [tl, tr, br, bl] };
      }
    }
  }
  return best;
}

// Slides each side onto the strongest edge in a sharper copy of the picture.
function refine(map, w, h, quad, reach) {
  const at = (x, y) => map[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
  const lines = [];
  for (let q = 0; q < 4; q++) {
    const a = quad[q], b = quad[(q + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; // points into the page
    let pts = [];
    for (let k = 1; k < 48; k++) {
      const f = k / 48, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      let top = 0, pos = 0;
      for (let o = -reach; o <= reach; o++) {
        const d = at(x + nx * (o + 1.5), y + ny * (o + 1.5)) + at(x + nx * (o + 2.5), y + ny * (o + 2.5)) - at(x + nx * (o - 1.5), y + ny * (o - 1.5)) - at(x + nx * (o - 2.5), y + ny * (o - 2.5));
        const v = d * (1 - (0.35 * Math.abs(o)) / reach);
        if (v > top) { top = v; pos = o; }
      }
      if (top > 14) pts.push([f * len, pos]);
    }
    let m = 0, c = 0;
    for (let pass = 0; pass < 4 && pts.length > 8; pass++) {
      let sx = 0, sy = 0, sxx = 0, sxy = 0; const n = pts.length;
      for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
      const den = n * sxx - sx * sx; if (!den) break;
      m = (n * sxy - sx * sy) / den; c = (sy - m * sx) / n;
      const e = pts.map(([x, y]) => Math.abs(y - m * x - c)).sort((p, r) => p - r), lim = Math.max(1, e[n >> 1] * 2.2);
      const keep = pts.filter(([x, y]) => Math.abs(y - m * x - c) <= lim); if (keep.length === n) break; pts = keep;
    }
    if (pts.length <= 8) { m = 0; c = 0; }
    const p = [a[0] + nx * c, a[1] + ny * c], r = [b[0] + nx * (c + m * len), b[1] + ny * (c + m * len)];
    const L = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1, cs = -(r[1] - p[1]) / L, sn = (r[0] - p[0]) / L;
    lines.push({ c: cs, s: sn, r: cs * p[0] + sn * p[1] });
  }
  const out = [0, 1, 2, 3].map((q) => meet(lines[(q + 3) % 4], lines[q]));
  return out.every((p, i) => p && Math.hypot(p[0] - quad[i][0], p[1] - quad[i][1]) < reach * 4) ? out : quad;
}

/**
 * Finds the sheet of paper. Returns { quad: [tl, tr, br, bl], score } with the
 * corners as fractions of the picture, or null.
 */
export function findPage(rgba, w, h, { fine = false } = {}) {
  const s = shrink(rgba, w, h, 240);
  const lum = luminance(s.data, s.w, s.h);
  let used = "lum", best = findQuad(lum, s.w, s.h);
  if (!best || best.score < 0.62) {
    const pale = findQuad(paleness(s.data, s.w, s.h), s.w, s.h), dark = findQuad(lum.map((v) => 255 - v), s.w, s.h);
    if (pale && (!best || pale.score > best.score * 1.05)) { best = pale; used = "pale"; }
    if (dark && (!best || dark.score > best.score * 1.05)) { best = dark; used = "dark"; }
  }
  if (!best || best.score < 0.36) return null;
  let quad = best.quad.map(([x, y]) => [(x + 0.5) / s.w, (y + 0.5) / s.h]);
  if (fine) {
    const f = shrink(rgba, w, h, 1100);
    let map = used === "pale" ? paleness(f.data, f.w, f.h) : luminance(f.data, f.w, f.h);
    if (used === "dark") map = map.map((v) => 255 - v);
    map = blur(map, f.w, f.h, 1);
    const reach = Math.max(4, Math.round((Math.max(f.w, f.h) / 240) * 2));
    quad = refine(map, f.w, f.h, quad.map(([x, y]) => [x * f.w, y * f.h]), reach).map(([x, y]) => [x / f.w, y / f.h]);
  }
  return { quad: quad.map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]), score: best.score };
}

const SHEETS = [210 / 297, 8.5 / 11, 85.6 / 54, 148 / 210];

/** True width / height of a flat sheet seen at an angle (Zhang & He). */
export function sheetRatio(quad, w, h) {
  const [a, b, d, c] = quad.map(([x, y]) => [x * w - w / 2, y * h - h / 2, 1]); // a tl, b tr, c bl, d br
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const plain = (dist(a, b) + dist(c, d)) / (dist(a, c) + dist(b, d) || 1);
  let ratio = plain;
  const k2 = dot(cross(a, d), c) / dot(cross(b, d), c), k3 = dot(cross(a, d), b) / dot(cross(c, d), b);
  if (isFinite(k2) && isFinite(k3) && Math.abs(k2 - 1) + Math.abs(k3 - 1) > 0.04) {
    const n2 = [k2 * b[0] - a[0], k2 * b[1] - a[1], k2 - 1], n3 = [k3 * c[0] - a[0], k3 * c[1] - a[1], k3 - 1];
    // Tilted one way only, the corners do not reveal the lens. Phone cameras
    // sit close to 0.8 times the long side, so assume that.
    const big = Math.max(w, h), z = n2[2] * n3[2];
    let f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / z;
    if (!(Math.abs(z) > 1e-3 && f2 > (big * 0.6) ** 2 && f2 < (big * 1.25) ** 2)) f2 = (big * 0.8) ** 2;
    const r = Math.sqrt(((n2[0] ** 2 + n2[1] ** 2) / f2 + n2[2] ** 2) / ((n3[0] ** 2 + n3[1] ** 2) / f2 + n3[2] ** 2));
    if (r / plain > 0.6 && r / plain < 1.7) ratio = r;
  }
  for (const s of SHEETS) for (const v of [s, 1 / s]) if (Math.abs(ratio / v - 1) < 0.04) return v;
  return ratio;
}

/** Pixel size for the straightened page. */
export function pageSize(quad, w, h, max = 2600) {
  const p = quad.map(([x, y]) => [x * w, y * h]), d = (i, j) => Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]);
  const ratio = sheetRatio(quad, w, h), area = Math.max(d(0, 1), d(3, 2)) * Math.max(d(0, 3), d(1, 2));
  let H = Math.sqrt(area / ratio), W = H * ratio;
  const k = Math.min(1, max / Math.max(W, H)); W *= k; H *= k;
  return { W: Math.max(16, Math.round(W)), H: Math.max(16, Math.round(H)) };
}

/** Straightens the area inside `quad` into a W x H picture. */
export function warp(src, w, h, quad, W, H) {
  const [p0, p1, p2, p3] = quad.map(([x, y]) => [x * w, y * h]);
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0];
  const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1];
  const den = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / den, k = (dx1 * sy - sx * dy1) / den;
  const a = p1[0] - p0[0] + g * p1[0], b = p3[0] - p0[0] + k * p3[0], c = p0[0];
  const d = p1[1] - p0[1] + g * p1[1], e = p3[1] - p0[1] + k * p3[1], f = p0[1];
  const out = new Uint8ClampedArray(W * H * 4), mx = w - 1.001, my = h - 1.001;
  for (let y = 0, o = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x++, o += 4) {
      const u = (x + 0.5) / W, z = g * u + k * v + 1;
      const X = clamp((a * u + b * v + c) / z - 0.5, 0, mx), Y = clamp((d * u + e * v + f) / z - 0.5, 0, my);
      const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, i = (yi * w + xi) * 4, j = i + w * 4;
      const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
      out[o] = src[i] * w00 + src[i + 4] * w10 + src[j] * w01 + src[j + 4] * w11;
      out[o + 1] = src[i + 1] * w00 + src[i + 5] * w10 + src[j + 1] * w01 + src[j + 5] * w11;
      out[o + 2] = src[i + 2] * w00 + src[i + 6] * w10 + src[j + 2] * w01 + src[j + 6] * w11;
      out[o + 3] = 255;
    }
  }
  return out;
}

// What the bare paper looks like in each part of the page, shadows included.
function paperLight(d, w, h) {
  const cell = Math.max(12, Math.round(Math.min(w, h) / 36)), cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
  let grid = [new Float32Array(cw * ch), new Float32Array(cw * ch), new Float32Array(cw * ch)];
  const hist = [new Uint16Array(256), new Uint16Array(256), new Uint16Array(256)], stride = Math.max(1, cell >> 4);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    let n = 0; hist.forEach((q) => q.fill(0));
    for (let y = cy * cell; y < Math.min(h, (cy + 1) * cell); y += stride) for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += stride) {
      const i = (y * w + x) * 4; hist[0][d[i]]++; hist[1][d[i + 1]]++; hist[2][d[i + 2]]++; n++;
    }
    for (let c = 0; c < 3; c++) { let v = 255, left = n * 0.12; while (v > 0 && (left -= hist[c][v]) > 0) v--; grid[c][cy * cw + cx] = v; }
  }
  return { cell, cw, ch, grid: grid.map((g) => {
    const paper = Float32Array.from(g).sort()[Math.floor(g.length * 0.85)], floor = paper * 0.5;
    const grown = g.map((_, i) => {
      const cx = i % cw, cy = (i / cw) | 0; let m = 0;
      for (let y = Math.max(0, cy - 1); y <= Math.min(ch - 1, cy + 1); y++) for (let x = Math.max(0, cx - 1); x <= Math.min(cw - 1, cx + 1); x++) m = Math.max(m, g[y * cw + x]);
      return Math.max(floor, m);
    });
    return blur(grown, cw, ch, 1);
  }) };
}

/** `clean` whitens the paper and keeps colour, `bw` leaves ink on white. */
export function applyFilter(d, w, h, mode) {
  if (mode !== "clean" && mode !== "bw") return d;
  const { cell, cw, ch, grid } = paperLight(d, w, h), [gr, gg, gb] = grid;
  for (let y = 0, o = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / cell - 0.5, 0, ch - 1), y0 = fy | 0, y1 = Math.min(ch - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++, o += 4) {
      const fx = clamp((x + 0.5) / cell - 0.5, 0, cw - 1), x0 = fx | 0, x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0;
      const a = y0 * cw + x0, b = y0 * cw + x1, c = y1 * cw + x0, e = y1 * cw + x1;
      const wa = (1 - tx) * (1 - ty), wb = tx * (1 - ty), wc = (1 - tx) * ty, we = tx * ty;
      const r = d[o] / (gr[a] * wa + gr[b] * wb + gr[c] * wc + gr[e] * we);
      const g = d[o + 1] / (gg[a] * wa + gg[b] * wb + gg[c] * wc + gg[e] * we);
      const u = d[o + 2] / (gb[a] * wa + gb[b] * wb + gb[c] * wc + gb[e] * we);
      if (mode === "bw") {
        const l = 0.299 * r + 0.587 * g + 0.114 * u; d[o] = d[o + 1] = d[o + 2] = ((l - 0.56) / 0.26) * 255;
      } else {
        d[o] = ((r - 0.1) / 0.8) * 255; d[o + 1] = ((g - 0.1) / 0.8) * 255; d[o + 2] = ((u - 0.1) / 0.8) * 255;
      }
    }
  }
  return d;
}
