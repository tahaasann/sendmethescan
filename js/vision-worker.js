import { findPage, pageSize, warp, applyFilter } from "./vision.js";

onmessage = ({ data: m }) => {
  try {
    const px = new Uint8ClampedArray(m.buf);
    if (m.op === "find") {
      const page = findPage(px, m.w, m.h, { fine: m.fine });
      postMessage({ id: m.id, page });
    } else {
      const { W, H } = pageSize(m.quad, m.w, m.h, m.max);
      const out = applyFilter(warp(px, m.w, m.h, m.quad, W, H), W, H, m.filter);
      postMessage({ id: m.id, w: W, h: H, buf: out.buffer }, [out.buffer]);
    }
  } catch (e) {
    postMessage({ id: m.id, error: String((e && e.message) || e) });
  }
};
