// A request link carries its own content after the "#". That part of an address
// is never sent to a server, so nobody but the two people sees the request.

const MAX_ITEMS = 20;
const tidy = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function cleanRequest(r) {
  return { from: tidy(r.from, 60), note: tidy(r.note, 240), items: (Array.isArray(r.items) ? r.items : []).map((i) => tidy(i, 60)).filter(Boolean).slice(0, MAX_ITEMS) };
}

export function encodeRequest(r) {
  const c = cleanRequest(r), bytes = new TextEncoder().encode(JSON.stringify([1, c.from, c.items, c.note]));
  let s = ""; for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Returns the request, or null when the link is damaged. */
export function decodeRequest(code) {
  try {
    if (typeof code !== "string" || !code || code.length > 9000) return null;
    const s = atob(code.replace(/-/g, "+").replace(/_/g, "/")), bytes = Uint8Array.from(s, (c) => c.charCodeAt(0));
    const [v, from, items, note] = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (v !== 1) return null;
    const r = cleanRequest({ from, items, note });
    return r.from && r.items.length ? r : null;
  } catch { return null; }
}
