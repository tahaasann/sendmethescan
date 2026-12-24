import { lookForPage, SURE, pageSize, warp, applyFilter, uprightTurn } from "./vision.js";

onmessage = ({ data: m }) => {
  try {
    const px = new Uint8ClampedArray(m.buf), t0 = Date.now();
    if (m.op === "find") {
      const p = lookForPage(px, m.w, m.h, { fine: m.fine });
      postMessage({ id: m.id, page: p && { quad: p.quad, score: p.score, sure: p.score >= SURE }, ms: Date.now() - t0 });
    } else if (m.op === "look") {
      applyFilter(px, m.w, m.h, m.filter); postMessage({ id: m.id, buf: px.buffer, ms: Date.now() - t0 }, [px.buffer]);
    } else {
      const { W, H } = pageSize(m.quad, m.w, m.h, m.max), flat = warp(px, m.w, m.h, m.quad, W, H), up = m.upright ? uprightTurn(flat, W, H) : null;
      // The untouched copy stays around, so another look can be tried at once.
      const base = m.base ? flat.slice() : null, out = applyFilter(flat, W, H, m.filter);
      postMessage({ id: m.id, w: W, h: H, up, buf: out.buffer, base: base && base.buffer, ms: Date.now() - t0 }, base ? [out.buffer, base.buffer] : [out.buffer]);
    }
  } catch (e) {
    postMessage({ id: m.id, error: String((e && e.message) || e) });
  }
};
