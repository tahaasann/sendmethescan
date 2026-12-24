// Draws a sheet of paper held up in a room: curled, partly covered by fingers,
// in front of clutter. The hard case that a page on a table never shows.
export function rng(seed) { return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296); }
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function rect(p, w, h, x0, y0, x1, y1, c) { for (let y = Math.max(0, y0 | 0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(w, x1); x++) { const i = (y * w + x) * 3; p[i] = c[0]; p[i + 1] = c[1]; p[i + 2] = c[2]; } }
function soften(p, w, h, r) {
  if (r < 1) return p; let a = p;
  for (const [dx, dy, n, m] of [[1, 0, w, h], [0, 1, h, w], [1, 0, w, h], [0, 1, h, w]]) { const o = new Float32Array(a.length);
    for (let j = 0; j < m; j++) for (let c = 0; c < 3; c++) { let s = 0; const at = (k) => { k = clamp(k, 0, n - 1); return a[(dx ? j * w + k : k * w + j) * 3 + c]; }; for (let k = -r; k <= r; k++) s += at(k); for (let k = 0; k < n; k++) { o[(dx ? j * w + k : k * w + j) * 3 + c] = s / (2 * r + 1); s += at(k + r + 1) - at(k - r); } } a = o; } return a;
}
const ROOMS = {
  room(p, w, h, r) { rect(p, w, h, 0, 0, w, h, [176, 168, 154]); rect(p, w, h, w * 0.56, h * 0.04, w * 1.1, h * 0.42, [246, 248, 250]); rect(p, w, h, w * 0.78, h * 0.04, w * 0.8, h * 0.42, [150, 146, 140]); let x = 0; while (x < w * 0.5) { const b = w * (0.02 + r() * 0.035); rect(p, w, h, x, h * (0.16 + r() * 0.05), x + b, h * 0.34, [r() * 200, r() * 170, r() * 190]); x += b + 1; } rect(p, w, h, 0, h * 0.34, w * 0.52, h * 0.355, [92, 66, 44]); rect(p, w, h, 0, h * 0.74, w, h, [104, 74, 50]); rect(p, w, h, w * 0.08, h * 0.5, w * 0.62, h * 0.72, [28, 30, 36]); rect(p, w, h, w * 0.1, h * 0.515, w * 0.6, h * 0.7, [70, 110, 170]); },
  desk(p, w, h, r) { rect(p, w, h, 0, 0, w, h, [198, 200, 202]); rect(p, w, h, w * 0.02, h * 0.55, w * 0.98, h * 0.93, [44, 46, 50]); for (let j = 0; j < 6; j++) for (let i = 0; i < 14; i++) rect(p, w, h, w * (0.04 + i * 0.066), h * (0.565 + j * 0.06), w * (0.097 + i * 0.066), h * (0.615 + j * 0.06), [78, 80, 86]); rect(p, w, h, w * 0.05, h * 0.02, w * 0.95, h * 0.45, [18, 20, 26]); for (let j = 0; j < 14; j++) rect(p, w, h, w * 0.1, h * (0.05 + j * 0.028), w * (0.25 + r() * 0.6), h * (0.06 + j * 0.028), [150 + r() * 80, 180, 200 * r()]); },
  carpet(p, w, h, r) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, u = x / w * 9, v = y / w * 9, d = (Math.floor(u) + Math.floor(v)) % 2, n = (r() - 0.5) * 26, c = d ? [138, 52, 44] : [196, 170, 128]; if (Math.hypot(u % 1 - 0.5, v % 1 - 0.5) < 0.22) { p[i] = 40 + n; p[i + 1] = 52 + n; p[i + 2] = 88 + n; } else { p[i] = c[0] + n; p[i + 1] = c[1] + n; p[i + 2] = c[2] + n; } } },
  wall(p, w, h) { rect(p, w, h, 0, 0, w, h, [206, 202, 192]); rect(p, w, h, 0, h * 0.82, w, h * 0.85, [236, 234, 230]); rect(p, w, h, 0, h * 0.85, w, h, [150, 116, 82]); rect(p, w, h, w * 0.84, h * 0.3, w * 0.94, h * 0.36, [240, 240, 238]); },
  table(p, w, h, r) { for (let y = 0; y < h; y++) { const g = Math.sin(y / h * 90) * 5 + (r() - 0.5) * 8; for (let x = 0; x < w; x++) { const i = (y * w + x) * 3, v = g + Math.sin(x / w * 7 + y / h * 40) * 4; p[i] = 142 + v; p[i + 1] = 104 + v; p[i + 2] = 72 + v; } } },
  grey(p, w, h, r) { for (let i = 0; i < w * h * 3; i += 3) { const n = (r() - 0.5) * 10; p[i] = 172 + n; p[i + 1] = 172 + n; p[i + 2] = 170 + n; } },
  window(p, w, h) { rect(p, w, h, 0, 0, w, h, [250, 251, 252]); rect(p, w, h, 0, 0, w * 0.1, h, [120, 112, 104]); rect(p, w, h, w * 0.47, 0, w * 0.52, h, [168, 162, 156]); rect(p, w, h, 0, h * 0.66, w, h, [112, 106, 98]); },
  shirt(p, w, h) { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = Math.sin((x + y * 0.12) / w * 120) > 0.3, i = (y * w + x) * 3; p[i] = s ? 60 : 150; p[i + 1] = s ? 78 : 168; p[i + 2] = s ? 120 : 200; } },
};
// Rows of word-like marks, when no real page is given.
function words(u, v, land) { const n = land ? 34 : 50, row = Math.floor(v * n), f = (v * n) % 1; if (u < 0.09 || u > 0.9 || row < 3 || row > n - 5 || row % 6 === 0 || f < 0.28 || f > 0.72) return 1; return Math.sin(u * 240 + row * 9) > -0.15 ? 0.2 : 1; }

// Something between the lamp and the paper: { x, y, w, h, turn, soft, deep } in
// parts of the picture. `deep` is the light that is left; shade is a little blue.
function shade(list, w, h) {
  return (x, y) => { let l = 1; for (const s of list) { const c = Math.cos(s.turn || 0), n = Math.sin(s.turn || 0), dx = x - s.x * w, dy = y - s.y * h, a = Math.abs(dx * c + dy * n) - s.w * w * 0.5, b = Math.abs(-dx * n + dy * c) - s.h * h * 0.5, r = s.round ? Math.hypot((dx * c + dy * n) / (s.w * w * 0.5), (-dx * n + dy * c) / (s.h * h * 0.5)) - 1 : 0, d = s.round ? r * Math.min(s.w * w, s.h * h) * 0.5 : Math.max(a, b), e = Math.max(1, s.soft * w), t = clamp(0.5 - d / e, 0, 1); l *= 1 - (1 - s.deep) * t * t * (3 - 2 * t); } return l; };
}

export const ROOM_NAMES = Object.keys(ROOMS).filter((n) => n !== "table" && n !== "grey");
export function handScene({ w = 540, h = 960, ratio = 210 / 297, room = "room", fill = 0.78, yaw = 0, pitch = 0, roll = 0, bend = 0, sag = 0, shift = [0, 0], thumbs = [["bottom", 0.5]], light = 1, side = 0.2, warm = [1, 0.97, 0.9], blur = 3, noise = 5, page = null, upright = 0, seed = 1, shadows = [], tint = [0.22, 0, -0.26] }) {
  const r = rng(seed * 7919 + 13); let bg = new Float32Array(w * h * 3); ROOMS[room](bg, w, h, r); bg = soften(bg, w, h, Math.round((blur * w) / 540));
  const f = Math.max(w, h) * 0.8, tall = Math.min(h, w / ratio) * fill, z0 = f / tall, hx = ratio / 2, hy = 0.5;
  const place = (u, v) => {
    let x = (u - 0.5) * ratio, y = v - 0.5, z = bend * (1 - (2 * u - 1) ** 2) + sag * (1 - v) ** 2;
    [x, y] = [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)];
    [y, z] = [y * Math.cos(pitch) - z * Math.sin(pitch), y * Math.sin(pitch) + z * Math.cos(pitch)]; [x, z] = [x * Math.cos(yaw) + z * Math.sin(yaw), -x * Math.sin(yaw) + z * Math.cos(yaw)];
    return [w / 2 + shift[0] * w + (f * x) / (z + z0), h / 2 + shift[1] * h + (f * y) / (z + z0)];
  };
  const out = bg, skin = [198, 146, 116], unit = tall * Math.min(1, ratio) * 0.075;
  const blob = (cx, cy, a, b, turn, tone, soft = 0.22) => { const c = Math.cos(turn), s = Math.sin(turn), R = Math.max(a, b) * 1.1; for (let y = Math.max(0, (cy - R) | 0); y < Math.min(h, cy + R); y++) for (let x = Math.max(0, (cx - R) | 0); x < Math.min(w, cx + R); x++) { const p = ((x - cx) * c + (y - cy) * s) / a, q = (-(x - cx) * s + (y - cy) * c) / b, d = Math.sqrt(p * p + q * q); if (d > 1) continue; const k = tone * (1 - soft * q - 0.1 * d), i = (y * w + x) * 3; out[i] = skin[0] * k; out[i + 1] = skin[1] * k; out[i + 2] = skin[2] * k; } };
  const spots = thumbs.map(([where, at]) => { const [u, v] = { bottom: [at, 1], top: [at, 0], left: [0, at], right: [1, at] }[where], p = place(u, v), q = place(mix(u, 0.5, 0.12), mix(v, 0.5, 0.12)); return { p, dir: Math.atan2(q[1] - p[1], q[0] - p[0]) }; });
  for (const { p, dir } of spots) { const c = Math.cos(dir), s = Math.sin(dir); blob(p[0] - c * unit * 3.4, p[1] - s * unit * 3.4, unit * 3.4, unit * 2.4, dir, 0.86); for (let k = -1.5; k <= 1.5; k++) blob(p[0] - s * k * unit * 1.2 - c * unit * 0.6, p[1] + c * k * unit * 1.2 - s * unit * 0.6, unit * 1.6, unit * 0.58, dir, 0.9); }
  // The sheet, as a mesh of small tiles.
  const N = 90, M = 120, white = [246, 245, 240];
  const look = (u, v) => { for (let k = 0; k < upright; k++) [u, v] = [v, 1 - u]; if (!page) { const m = words(u, v, false); return [white[0] * m, white[1] * m, white[2] * m]; } const X = clamp(u * page.w - 0.5, 0, page.w - 1.01), Y = clamp(v * page.h - 0.5, 0, page.h - 1.01), x = X | 0, y = Y | 0, fx = X - x, fy = Y - y, i = (y * page.w + x) * 4, j = i + page.w * 4, g = (c) => mix(mix(page.d[i + c], page.d[i + 4 + c], fx), mix(page.d[j + c], page.d[j + 4 + c], fx), fy); return [g(0) * 0.965, g(1) * 0.96, g(2) * 0.94]; };
  const over = Math.max(1, Math.round(page ? page.h / (tall * 1.2) : 1));
  for (let b = 0; b < M; b++) for (let a = 0; a < N; a++) {
    const q = [place(a / N, b / M), place((a + 1) / N, b / M), place((a + 1) / N, (b + 1) / M), place(a / N, (b + 1) / M)], x0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[0])))), x1 = Math.min(w - 1, Math.ceil(Math.max(...q.map((p) => p[0])))), y0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p[1])))), y1 = Math.min(h - 1, Math.ceil(Math.max(...q.map((p) => p[1]))));
    const ex = [q[1][0] - q[0][0], q[1][1] - q[0][1]], ey = [q[3][0] - q[0][0], q[3][1] - q[0][1]], den = ex[0] * ey[1] - ex[1] * ey[0]; if (!den) continue;
    const slope = bend * -4 * (2 * ((a + 0.5) / N) - 1), shade = 1 - Math.max(0, slope) * 0.8 - Math.max(0, -slope) * 0.25 - sag * 0.7 * (1 - b / M);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = x - q[0][0], dy = y - q[0][1], s = (dx * ey[1] - dy * ey[0]) / den, t = (ex[0] * dy - ex[1] * dx) / den; if (s < -0.02 || t < -0.02 || s > 1.02 || t > 1.02) continue;
      let c = [0, 0, 0]; for (let k = 0; k < over; k++) for (let l = 0; l < over; l++) { const g = look(clamp((a + s) / N + ((k + 0.5) / over - 0.5) / (tall * ratio), 0, 1), clamp((b + t) / M + ((l + 0.5) / over - 0.5) / tall, 0, 1)); c[0] += g[0]; c[1] += g[1]; c[2] += g[2]; }
      const i = (y * w + x) * 3, k = shade / (over * over); out[i] = c[0] * k; out[i + 1] = c[1] * k; out[i + 2] = c[2] * k; }
  }
  for (const { p, dir } of spots) { const c = Math.cos(dir), s = Math.sin(dir); blob(p[0] + c * unit * 0.5, p[1] + s * unit * 0.5, unit * 2, unit * 0.82, dir, 1.04); }
  const px = new Uint8ClampedArray(w * h * 4), dim = shade(shadows, w, h), cast = tint;
  for (let y = 0, i = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, i += 3, o += 4) { const m = shadows.length ? dim(x, y) : 1, l = light * (1 - side * (x / w)), n = (r() + r() - 1) * noise; for (let c = 0; c < 3; c++) px[o + c] = out[i + c] * l * (m - (1 - m) * m * cast[c]) * warm[c] + n * (c === 1 ? 0.8 : 1.1); px[o + 3] = 255; }
  let quad = [place(0, 0), place(1, 0), place(1, 1), place(0, 1)].map(([x, y]) => [x / w, y / h]);
  return { px, w, h, quad };
}
/** Many different holds, always the same ones. */
export function holds(n, seed = 5, extra = {}) {
  const r = rng(seed), list = [], grips = [[["bottom", 0.5]], [["left", 0.6], ["right", 0.6]], [["bottom", 0.25], ["bottom", 0.78]], [["right", 0.75]], [["left", 0.35], ["right", 0.4]], [["bottom", 0.85]]];
  for (let i = 0; i < n; i++) { const wide = i % 4 === 3; list.push({ seed: i + 1, room: ROOM_NAMES[i % ROOM_NAMES.length], ratio: wide ? 297 / 210 : 210 / 297, fill: 0.68 + r() * 0.22, yaw: (r() - 0.5) * 0.5, pitch: (r() - 0.5) * 0.6, roll: (r() - 0.5) * 0.3, bend: (r() - 0.35) * 0.09, sag: r() > 0.6 ? r() * 0.14 : 0, shift: [(r() - 0.5) * 0.06, (r() - 0.5) * 0.08], thumbs: grips[(i * 5 + (i >> 2)) % grips.length], light: 0.62 + r() * 0.42, side: r() * 0.45, noise: 3 + r() * 9, blur: 1 + r() * 5, ...extra }); }
  return list;
}
/** A sheet on a table under a ceiling lamp, with the phone, the hand and the head in the way. */
export const SHADES = {
  telefon: [{ x: 0.52, y: 0.55, w: 0.5, h: 0.62, turn: 0.12, soft: 0.12, deep: 0.55 }],
  elvetelefon: [{ x: 0.6, y: 0.62, w: 0.44, h: 0.5, turn: 0.2, soft: 0.05, deep: 0.5 }, { x: 0.86, y: 0.86, w: 0.5, h: 0.24, turn: 0.7, soft: 0.05, deep: 0.62 }],
  keskin: [{ x: 0.3, y: 0.7, w: 0.62, h: 0.44, turn: -0.25, soft: 0.012, deep: 0.6 }],
  koyu: [{ x: 0.45, y: 0.6, w: 0.7, h: 0.7, turn: 0.1, soft: 0.09, deep: 0.36 }],
  bas: [{ x: 0.5, y: 0.92, w: 0.95, h: 0.75, turn: 0, soft: 0.22, deep: 0.45, round: true }],
  capraz: [{ x: 0.15, y: 0.5, w: 0.4, h: 1.6, turn: 0.5, soft: 0.03, deep: 0.66 }, { x: 0.8, y: 0.3, w: 0.5, h: 0.4, turn: 0.1, soft: 0.16, deep: 0.6, round: true }],
};
/** Sheets on a table with something between them and the lamp, always the same ones. */
export function shaded(n, seed = 7) {
  const r = rng(seed), names = Object.keys(SHADES), rooms = ["table", "grey", "carpet", "table", "desk", "shirt"], list = [];
  for (let i = 0; i < n; i++) { const wide = i % 5 === 4, k = r() * 0.24 - 0.12; list.push({ w: 540, h: 720, seed: i + 1, room: rooms[(i * 5 + (i / 6 | 0)) % rooms.length], ratio: wide ? 297 / 210 : 210 / 297, fill: 0.72 + r() * 0.2, yaw: (r() - 0.5) * 0.25, pitch: (r() - 0.6) * 0.35, roll: (r() - 0.5) * 0.3, bend: r() * 0.012, thumbs: [], shift: [(r() - 0.5) * 0.05, (r() - 0.5) * 0.05], light: 0.7 + r() * 0.3, side: r() * 0.35, noise: 3 + r() * 7, blur: 1, shadows: SHADES[names[i % names.length]].map((s) => ({ ...s, x: s.x + k, y: s.y - k, turn: s.turn + k * 2, deep: Math.min(0.8, s.deep * (0.85 + r() * 0.4)) })), name: names[i % names.length] }); }
  return list;
}
