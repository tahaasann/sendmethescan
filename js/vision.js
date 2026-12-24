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
// brightness, but it does in this map. Measured against its own brightness, so
// a shadow does not change it.
const paler = (r, g, b) => { const hi = Math.max(r, g, b); return 255 - Math.min(255, ((hi - Math.min(r, g, b)) * 420) / Math.max(hi, 60)); };
function paleness(d, w, h) {
  const o = new Float32Array(w * h);
  for (let i = 0, j = 0; i < o.length; i++, j += 4) o[i] = paler(d[j], d[j + 1], d[j + 2]);
  return o;
}

// A small map made of the brightest spot in each cell instead of the average.
// Between lines of print that spot is bare paper; averaging would turn a full
// page of text into a grey slab that looks like a sheet of its own.
function paperMaps(d, w, h, max) {
  const s = Math.max(1, Math.max(w, h) / max), W = Math.max(8, Math.round(w / s)), H = Math.max(8, Math.round(h / s)), lum = new Float32Array(W * H), pale = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const y0 = Math.floor((y * h) / H), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * h) / H));
    for (let x = 0; x < W; x++) {
      const x0 = Math.floor((x * w) / W), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * w) / W)); let top = -1, at = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * w + xx) * 4, v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; if (v > top) { top = v; at = i; } }
      lum[y * W + x] = top; pale[y * W + x] = paler(d[at], d[at + 1], d[at + 2]);
    }
  }
  return { lum, pale, W, H };
}

function blur(a, w, h, passes = 2) {
  let src = a; const line = new Float32Array(w + 4);
  for (let p = 0; p < passes; p++) {
    const tmp = new Float32Array(w * h), dst = new Float32Array(w * h);
    for (let y = 0, r = 0; y < h; y++, r += w) {
      for (let x = 0; x < w; x++) line[x + 2] = src[r + x];
      line[0] = line[1] = src[r]; line[w + 2] = line[w + 3] = src[r + w - 1];
      for (let x = 0; x < w; x++) tmp[r + x] = (line[x] + line[x + 4] + 4 * (line[x + 1] + line[x + 3]) + 6 * line[x + 2]) / 16;
    }
    for (let y = 0, r = 0; y < h; y++, r += w) {
      const a2 = Math.max(0, y - 2) * w, a1 = Math.max(0, y - 1) * w, b1 = Math.min(h - 1, y + 1) * w, b2 = Math.min(h - 1, y + 2) * w;
      for (let x = 0; x < w; x++) dst[r + x] = (tmp[a2 + x] + tmp[b2 + x] + 4 * (tmp[a1 + x] + tmp[b1 + x]) + 6 * tmp[r + x]) / 16;
    }
    src = dst;
  }
  return src;
}

// Fills anything dark and thin, so print and ruled lines vanish and only the
// sheet itself is left to look at. The colour map follows along: every cell
// takes the colour of the spot its brightness came from.
function dropPrint(lum, pale, w, h) {
  let a = lum, b = pale; const la = new Float32Array(w + 6), lb = new Float32Array(w + 6);
  for (const up of [1, -1]) {
    const ma = new Float32Array(w * h), mb = new Float32Array(w * h), oa = new Float32Array(w * h), ob = new Float32Array(w * h);
    for (let y = 0, r = 0; y < h; y++, r += w) {
      for (let x = -3; x < w + 3; x++) { const i = r + clamp(x, 0, w - 1); la[x + 3] = a[i] * up; lb[x + 3] = b[i]; }
      for (let s = 1; s < 4; s++) for (let x = 0, n = w + 6 - s; x < n; x++) if (la[x + s] > la[x]) { la[x] = la[x + s]; lb[x] = lb[x + s]; }
      for (let x = 0; x < w; x++) { ma[r + x] = la[x]; mb[r + x] = lb[x]; }
    }
    for (let y = 0; y < h; y++) {
      const r = y * w; oa.set(ma.subarray(r, r + w), r); ob.set(mb.subarray(r, r + w), r);
      for (let k = -3; k <= 3; k++) { const q = clamp(y + k, 0, h - 1) * w; for (let x = 0; x < w; x++) if (ma[q + x] > oa[r + x]) { oa[r + x] = ma[q + x]; ob[r + x] = mb[q + x]; } }
    }
    if (up < 0) for (let i = 0; i < oa.length; i++) oa[i] = -oa[i];
    a = oa; b = ob;
  }
  return [a, b];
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
function straightQuads(g, w, h) {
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

  const found = [];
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
        found.push({ score, quad: [tl, tr, br, bl] });
      }
    }
  }
  return apart(found.sort((a, b) => b.score - a.score), w, h, 4);
}

function apart(list, w, h, n) {
  const kept = [];
  for (const c of list) { if (kept.length >= n) break; if (!kept.some((k) => k.quad.every((p, i) => Math.hypot(p[0] - c.quad[i][0], p[1] - c.quad[i][1]) < 5))) kept.push(c); }
  return kept;
}

// The four-sided shape that wraps a patch most tightly. Fingers bite into the
// patch and curled paper bends its sides; the wrap ignores both.
function wrap(lo, hi, h) {
  const pts = [], turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let y = 0; y < h; y++) if (hi[y] >= lo[y]) { pts.push([lo[y], y]); if (hi[y] > lo[y]) pts.push([hi[y], y]); }
  if (pts.length < 8) return null;
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => { const o = []; for (const p of list) { while (o.length > 1 && turn(o[o.length - 2], o[o.length - 1], p) <= 0) o.pop(); o.push(p); } o.pop(); return o; };
  let hull = [...half(pts), ...half(pts.slice().reverse())];
  while (hull.length > 4) {
    let pick = -1, least = Infinity, at = null; const n = hull.length;
    for (let i = 0; i < n; i++) {
      // Drop side i-(i+1) and let its neighbours run on until they meet.
      const a = hull[(i + n - 1) % n], b = hull[i], c = hull[(i + 1) % n], d = hull[(i + 2) % n];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - d[0], vy = c[1] - d[1], den = ux * vy - uy * vx; if (Math.abs(den) < 1e-6) continue;
      const t = ((c[0] - b[0]) * vy - (c[1] - b[1]) * vx) / den, s = ((c[0] - b[0]) * uy - (c[1] - b[1]) * ux) / den; if (t < 0 || s < 0) continue;
      const p = [b[0] + ux * t, b[1] + uy * t], add = Math.abs(turn(b, p, c)); if (add < least) { least = add; pick = i; at = p; }
    }
    if (pick < 0) return null;
    hull[pick] = at; hull.splice((pick + 1) % n, 1);
  }
  if (hull.length < 4) return null;
  let first = 0; hull.forEach((p, i) => { if (p[0] + p[1] < hull[first][0] + hull[first][1]) first = i; });
  return [0, 1, 2, 3].map((i) => hull[(first + i) % 4]);
}

// Grows an even patch outwards from the middle until something stops it.
function patchQuads(lum, pale, w, h) {
  const soft = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    soft[i] = Math.max(Math.hypot(lum[i + 1] - lum[i - 1], lum[i + w] - lum[i - w]), 0.8 * Math.hypot(pale[i + 1] - pale[i - 1], pale[i + w] - pale[i - w]));
  }
  const found = [], stack = new Int32Array(w * h), seen = new Uint8Array(w * h), lo = new Int32Array(h), hi = new Int32Array(h);
  const grow = (open) => {
    seen.fill(0);
    for (const [fx, fy] of [[0.5, 0.5], [0.5, 0.36], [0.5, 0.64], [0.34, 0.5], [0.66, 0.5]]) {
      const from = Math.round(fy * h) * w + Math.round(fx * w); if (seen[from] || !open(from)) continue;
      let n = 0, area = 0; stack[n++] = from; seen[from] = 1; lo.fill(w); hi.fill(-1);
      while (n) {
        const i = stack[--n], y = (i / w) | 0, x = i - y * w; area++; if (x < lo[y]) lo[y] = x; if (x > hi[y]) hi[y] = x;
        if (x > 1 && !seen[i - 1] && open(i - 1)) { seen[i - 1] = 1; stack[n++] = i - 1; } if (x < w - 2 && !seen[i + 1] && open(i + 1)) { seen[i + 1] = 1; stack[n++] = i + 1; }
        if (y > 1 && !seen[i - w] && open(i - w)) { seen[i - w] = 1; stack[n++] = i - w; } if (y < h - 2 && !seen[i + w] && open(i + w)) { seen[i + w] = 1; stack[n++] = i + w; }
      }
      if (area < w * h * 0.06 || area > w * h * 0.93) continue;
      const quad = wrap(lo, hi, h); if (quad) found.push({ quad, score: 0 });
    }
  };
  for (const cut of [2.5, 5, 9, 16]) grow((i) => soft[i] < cut);
  const mid = []; for (let y = h * 0.35; y < h * 0.65; y += 4) for (let x = w * 0.35; x < w * 0.65; x += 4) mid.push(lum[(y | 0) * w + (x | 0)]);
  const paper = mid.sort((a, b) => a - b)[mid.length >> 1];
  for (const k of [0.62, 0.74, 0.84, 0.91]) grow((i) => lum[i] > paper * k);
  return found;
}

// Judges a shape by its sides alone, with the print already removed: paper just
// inside, something else just outside. A block of text has paper on both sides
// and fails, however sharp its outline is.
function judge(quad, lum, pale, w, h) {
  const at = (m, x, y) => m[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)], L = [], C = [], [a, b, c, d] = quad;
  for (let j = 1; j < 12; j++) for (let i = 1; i < 12; i++) {
    const u = i / 12, v = j / 12, x = (a[0] * (1 - u) + b[0] * u) * (1 - v) + (d[0] * (1 - u) + c[0] * u) * v, y = (a[1] * (1 - u) + b[1] * u) * (1 - v) + (d[1] * (1 - u) + c[1] * u) * v;
    L.push(at(lum, x, y)); C.push(at(pale, x, y));
  }
  const middle = (l) => Float32Array.from(l).sort()[l.length >> 1], ml = middle(L), mc = middle(C); let even = 0;
  for (let i = 0; i < L.length; i++) if (Math.abs(L[i] - ml) < 14 + ml * 0.3 && Math.abs(C[i] - mc) < 42) even++;
  even /= L.length;
  const sides = [], n = 26;
  for (let q = 0; q < 4; q++) {
    const p = quad[q], r = quad[(q + 1) % 4], len = Math.hypot(r[0] - p[0], r[1] - p[1]) || 1, nx = -(r[1] - p[1]) / len, ny = (r[0] - p[0]) / len;
    let hits = 0, dl = 0, dc = 0;
    for (let k = 1; k <= n; k++) {
      const f = k / (n + 1), x = p[0] + (r[0] - p[0]) * f, y = p[1] + (r[1] - p[1]) * f; let top = 0, tl = 0, tc = 0;
      for (let o = -3; o <= 3; o++) {
        const ox = x + nx * (o - 3), oy = y + ny * (o - 3), ix = x + nx * (o + 3), iy = y + ny * (o + 3);
        if (ox < 1 || oy < 1 || ox > w - 2 || oy > h - 2) { top = Math.max(top, 0.3); continue; }
        const il = at(lum, ix, iy), ic = at(pale, ix, iy); if (Math.abs(il - ml) > 16 + ml * 0.34 || Math.abs(ic - mc) > 48) continue;
        const el = il - at(lum, ox, oy), ec = ic - at(pale, ox, oy), e = clamp((Math.max(Math.abs(el), 0.8 * Math.abs(ec)) - 2.5) / 9, 0, 1) * (1 - Math.abs(o) * 0.05);
        if (e > top) { top = e; tl = el; tc = ec; }
      }
      hits += top; dl += tl; dc += tc;
    }
    sides.push({ hits: hits / n, dl: dl / n, dc: dc / n });
  }
  const s = sides.map((x) => x.hits).sort((x, y) => x - y), area = Math.abs((a[0] - c[0]) * (b[1] - d[1]) - (b[0] - d[0]) * (a[1] - c[1])) / 2 / (w * h);
  return { sides, score: ((s[0] + s[1] + s[2] + s[3]) / 4) * (0.45 + 0.3 * s[0] + 0.25 * s[1]) * Math.min(1, even * 1.12) * (0.62 + 0.38 * Math.sqrt(Math.min(1, area))) };
}

const sane = (q, w, h) => {
  const side = (i) => Math.hypot(q[i][0] - q[(i + 1) % 4][0], q[i][1] - q[(i + 1) % 4][1]), s = [0, 1, 2, 3].map(side);
  if (Math.min(...s) < Math.max(w, h) * 0.12 || s[0] / s[2] > 2.4 || s[2] / s[0] > 2.4 || s[1] / s[3] > 2.4 || s[3] / s[1] > 2.4) return false;
  if (!q.every(([x, y]) => x > -w * 0.1 && x < w * 1.1 && y > -h * 0.1 && y < h * 1.1)) return false;
  return q.every((p, i) => { const a = q[(i + 3) % 4], b = q[(i + 1) % 4], ux = a[0] - p[0], uy = a[1] - p[1], vx = b[0] - p[0], vy = b[1] - p[1]; return ux * vy - uy * vx < 0 && Math.abs((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy))) < 0.64; });
};

// Slides each side onto the strongest edge in a sharper copy of the picture.
function refine(maps, w, h, quad, reach) {
  const lines = [];
  for (let q = 0; q < 4; q++) {
    const a = quad[q], b = quad[(q + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; // points into the page
    const { map, sign } = maps[q], at = (x, y) => sign * map[clamp(Math.round(y), 0, h - 1) * w + clamp(Math.round(x), 0, w - 1)];
    let pts = [];
    for (let k = 1; k < 48; k++) {
      const f = k / 48, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
      let top = 0, pos = 0;
      for (let o = -reach; o <= reach; o++) {
        const d = at(x + nx * (o + 1.5), y + ny * (o + 1.5)) + at(x + nx * (o + 2.5), y + ny * (o + 2.5)) - at(x + nx * (o - 1.5), y + ny * (o - 1.5)) - at(x + nx * (o - 2.5), y + ny * (o - 2.5));
        const v = d * (1 - (0.35 * Math.abs(o)) / reach);
        if (v > top) { top = v; pos = o; }
      }
      if (top > 7) pts.push([f * len, pos]);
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

/** The most page-like shape in the picture, however weak, or null. */
export function lookForPage(rgba, w, h, { fine = false } = {}) {
  const s = shrink(rgba, w, h, fine ? 960 : 480), m = paperMaps(s.data, s.w, s.h, 240), { W, H } = m;
  const [bare, tone] = dropPrint(m.lum, m.pale, W, H), lum = blur(bare, W, H), pale = blur(tone, W, H);
  const list = [...straightQuads(lum, W, H), ...straightQuads(pale, W, H), ...patchQuads(lum, pale, W, H)];
  let best = null; const weigh = () => { for (const c of list) { if (!sane(c.quad, W, H)) continue; const j = judge(c.quad, lum, pale, W, H); if (!best || j.score > best.score) best = { quad: c.quad, ...j }; } };
  weigh();
  if (!best || best.score < 0.5) { list.length = 0; list.push(...straightQuads(lum.map((v) => 255 - v), W, H)); weigh(); }
  if (!best) return null;
  // One shape may have three good sides and lose the fourth to a hand, while
  // another has just that one right: put the best sides together.
  const line = (q, i) => { const a = q[i], b = q[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, c = -(b[1] - a[1]) / l, t = (b[0] - a[0]) / l; return { c, s: t, r: c * a[0] + t * a[1] }; };
  const all = list.filter((c) => sane(c.quad, W, H));
  for (let round = 0; round < 2; round++) for (let q = 0; q < 4; q++) for (const other of all) {
    const sides = [0, 1, 2, 3].map((i) => line(i === q ? other.quad : best.quad, i)), quad = [0, 1, 2, 3].map((i) => meet(sides[(i + 3) % 4], sides[i])); if (!quad.every(Boolean) || !sane(quad, W, H)) continue;
    const j = judge(quad, lum, pale, W, H); if (j.score > best.score * 1.01) best = { quad, ...j };
  }
  const cues = (l, p) => best.sides.map((e) => (Math.abs(e.dl) >= 0.8 * Math.abs(e.dc) ? { map: l, sign: Math.sign(e.dl) || 1 } : { map: p, sign: Math.sign(e.dc) || 1 }));
  // Settle the sides on the small copy first; the wrap of a bent sheet sits a little wide.
  for (let k = 0; k < 2; k++) { const quad = refine(cues(lum, pale), W, H, best.quad, 5 - k * 2); if (!sane(quad, W, H)) break; const j = judge(quad, lum, pale, W, H); if (j.score < best.score * 0.97) break; best = { quad, ...j }; }
  let quad = best.quad.map(([x, y]) => [(x + 0.5) / W, (y + 0.5) / H]);
  if (fine) {
    const f = shrink(rgba, w, h, 1100), maps = cues(blur(luminance(f.data, f.w, f.h), f.w, f.h, 1), blur(paleness(f.data, f.w, f.h), f.w, f.h, 1));
    quad = refine(maps, f.w, f.h, quad.map(([x, y]) => [x * f.w, y * f.h]), Math.max(4, Math.round((Math.max(f.w, f.h) / 240) * 2))).map(([x, y]) => [x / f.w, y / f.h]);
  }
  return { quad: quad.map(([x, y]) => [clamp(x, 0, 1), clamp(y, 0, 1)]), score: best.score };
}

export const SURE = 0.45;
/**
 * Finds the sheet of paper. Returns { quad: [tl, tr, br, bl], score } with the
 * corners as fractions of the picture, or null.
 */
export function findPage(rgba, w, h, options) { const p = lookForPage(rgba, w, h, options); return p && p.score >= SURE ? p : null; }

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

// Brightness against bare paper: 1 is paper, 0 is black. Stored as 0-250.
function inkMap(d, w, h, light) {
  const { cell, cw, ch, grid } = light, g = new Float32Array(cw * ch), out = new Uint8ClampedArray(w * h);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * grid[0][i] + 0.587 * grid[1][i] + 0.114 * grid[2][i];
  for (let y = 0, o = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / cell - 0.5, 0, ch - 1), y0 = fy | 0, ty = fy - y0, a = y0 * cw, b = Math.min(ch - 1, y0 + 1) * cw;
    for (let x = 0; x < w; x++, o++) {
      const fx = clamp((x + 0.5) / cell - 0.5, 0, cw - 1), x0 = fx | 0, x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0, i = o * 4;
      const p = (g[a + x0] * (1 - tx) + g[a + x1] * tx) * (1 - ty) + (g[b + x0] * (1 - tx) + g[b + x1] * tx) * ty;
      out[o] = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / p) * 200;
    }
  }
  return out;
}

// Running average over a square, for sharpening.
function average(a, w, h, rad) {
  const mid = new Uint8ClampedArray(w * h), out = new Uint8ClampedArray(w * h), n = 2 * rad + 1;
  for (let y = 0; y < h; y++) { const r = y * w; let s = a[r] * (rad + 1); for (let k = 1; k <= rad; k++) s += a[r + Math.min(w - 1, k)]; for (let x = 0; x < w; x++) { mid[r + x] = s / n; s += a[r + Math.min(w - 1, x + rad + 1)] - a[r + Math.max(0, x - rad)]; } }
  const sum = new Float32Array(w); for (let k = -rad; k <= rad; k++) { const r = clamp(k, 0, h - 1) * w; for (let x = 0; x < w; x++) sum[x] += mid[r + x]; }
  for (let y = 0; y < h; y++) { const r = y * w, p = Math.min(h - 1, y + rad + 1) * w, q = Math.max(0, y - rad) * w; for (let x = 0; x < w; x++) { out[r + x] = sum[x] / n; sum[x] += mid[p + x] - mid[q + x]; } }
  return out;
}

/** `clean` whitens the paper and keeps colour, `bw` leaves ink on white. */
export function applyFilter(d, w, h, mode) {
  if (mode !== "clean" && mode !== "bw") return d;
  const light = paperLight(d, w, h), { cell, cw, ch, grid } = light, [gr, gg, gb] = grid, ink = inkMap(d, w, h, light);
  const soft = average(ink, w, h, Math.max(1, Math.round(Math.max(w, h) / 1000))), push = mode === "bw" ? 2.2 : 1.5, core = 5;
  // Soft lenses leave thin letters grey. See how dark the ink really gets on
  // this page and stretch from there, instead of using one fixed level.
  const hist = new Uint32Array(256); let marks = 0; const edge = (o) => { const e = ink[o] - soft[o]; return e > core ? (e - core) * push : e < -core ? (e + core) * push : 0; };
  for (let o = 0; o < ink.length; o += 3) { const v = clamp((ink[o] + edge(o)) | 0, 0, 255); if (v < 150) { hist[v]++; marks++; } }
  let black = 24; if (marks > ink.length / 3000) { let left = marks * 0.4; black = 0; while (left > 0) left -= hist[black++]; black = clamp(black, 24, 110); }
  if (mode === "bw") {
    const mid = black + (186 - black) * 0.66, wide = 17;
    for (let o = 0, i = 0; o < ink.length; o++, i += 4) d[i] = d[i + 1] = d[i + 2] = ((ink[o] + edge(o) - mid + wide) / (2 * wide)) * 255;
    return d;
  }
  const from = black * 0.72, k = 255 / (178 - from);
  for (let y = 0, o = 0, i = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / cell - 0.5, 0, ch - 1), y0 = fy | 0, ty = fy - y0, p = y0 * cw, q = Math.min(ch - 1, y0 + 1) * cw;
    for (let x = 0; x < w; x++, o++, i += 4) {
      const fx = clamp((x + 0.5) / cell - 0.5, 0, cw - 1), x0 = fx | 0, x1 = Math.min(cw - 1, x0 + 1), tx = fx - x0, wa = (1 - tx) * (1 - ty), wb = tx * (1 - ty), wc = (1 - tx) * ty, we = tx * ty, add = edge(o) - from;
      d[i] = ((d[i] * 200) / (gr[p + x0] * wa + gr[p + x1] * wb + gr[q + x0] * wc + gr[q + x1] * we) + add) * k;
      d[i + 1] = ((d[i + 1] * 200) / (gg[p + x0] * wa + gg[p + x1] * wb + gg[q + x0] * wc + gg[q + x1] * we) + add) * k;
      d[i + 2] = ((d[i + 2] * 200) / (gb[p + x0] * wa + gb[p + x1] * wb + gb[q + x0] * wc + gb[q + x1] * we) + add) * k;
    }
  }
  return d;
}

/**
 * Which way up is the writing? Returns { turn, sure }: quarter turns clockwise
 * that put it upright. Lines of text give the direction; letters that rise
 * above the line (b, d, k, capitals) outnumber the ones that hang below it.
 */
export function uprightTurn(d, w, h) {
  const s = shrink(d, w, h, 1000), W = s.w, H = s.h, ink = inkMap(s.data, W, H, paperLight(s.data, W, H)), mark = new Uint8Array(W * H);
  const mx = Math.round(W * 0.04), my = Math.round(H * 0.04); let total = 0;
  for (let y = my; y < H - my; y++) for (let x = mx; x < W - mx; x++) if (ink[y * W + x] < 140) { mark[y * W + x] = 1; total++; }
  if (total < W * H * 0.004) return { turn: 0, sure: false };
  // Strips, so that a slightly crooked or curled page still lines up.
  const profile = (flip) => {
    const n = flip ? H : W, m = flip ? W : H, strips = 8, rows = []; let rough = 0;
    for (let k = 0; k < strips; k++) {
      const p = new Float32Array(m), a = Math.floor((k * n) / strips), b = Math.floor(((k + 1) * n) / strips);
      for (let v = 0; v < m; v++) { let c = 0; if (flip) for (let u = a; u < b; u++) c += mark[u * W + v]; else { const r = v * W; for (let u = a; u < b; u++) c += mark[r + u]; } p[v] = c / (b - a); }
      let sum = 0, step = 0; for (let v = 2; v < m; v++) { sum += p[v]; step += (p[v] - p[v - 2]) ** 2; } if (sum > 1) rough += step / sum; rows.push(p);
    }
    return { rows, rough: rough / strips };
  };
  const across = profile(false), down = profile(true), side = down.rough > across.rough * 1.25, plain = across.rough > down.rough * 1.25;
  let over = 0, under = 0;
  for (const p of (side ? down : across).rows) for (let v = 1; v < p.length - 1; v++) {
    // A band of letters: the dense middle, then what sticks out on each side.
    if (p[v] < 0.12) continue; let e = v; while (e < p.length && p[e] >= 0.12) e++;
    let top = 0; for (let q = v; q < e; q++) top = Math.max(top, p[q]); let a = v, b = e - 1; while (p[a] < top * 0.55) a++; while (p[b] < top * 0.55) b--;
    const tall = b - a + 1; if (tall >= 3 && tall < 40) { const reach = Math.max(2, Math.round(tall * 0.7)); for (let q = 1; q <= reach; q++) { over += p[a - q] || 0; under += p[b + q] || 0; } }
    v = e;
  }
  // Seen from the side, "above" is the left edge: that page needs a turn clockwise.
  const lean = (over - under) / (over + under || 1), up = lean >= 0, sure = (side || plain) && Math.abs(lean) > 0.08;
  return { turn: side ? (up ? 1 : 3) : plain && lean < -0.08 ? 2 : 0, sure, lean };
}
