// Everything the person scans stays here, in this phone's own database.
let opening;
function open() {
  return (opening ||= new Promise((ok, no) => {
    const r = indexedDB.open("sendmethescan", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("docs", { keyPath: "id" }); r.result.createObjectStore("files"); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; r.result.onclose = () => (opening = null); ok(r.result); };
    r.onerror = () => { opening = null; no(r.error); };
  }));
}
async function run(stores, mode, work) {
  const db = await open();
  return new Promise((ok, no) => {
    const tx = db.transaction(stores, mode), out = work(...stores.map((s) => tx.objectStore(s)));
    tx.oncomplete = () => ok(out && "result" in out ? out.result : undefined);
    tx.onerror = tx.onabort = () => no(tx.error || new Error("storage"));
  });
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
export const listDocs = async () => (await run(["docs"], "readonly", (d) => d.getAll())).sort((a, b) => b.updated - a.updated);
export const getDoc = (id) => run(["docs"], "readonly", (d) => d.get(id));
export const saveDoc = (doc) => { doc.updated = Date.now(); return run(["docs"], "readwrite", (d) => { d.put(JSON.parse(JSON.stringify(doc))); }); };
const keys = (p) => [p.id + ":src", p.id + ":base", p.id + ":view", p.id + ":out", p.id + ":thumb", p.id + ":words"];
export const removeDoc = (doc) => run(["docs", "files"], "readwrite", (d, f) => { d.delete(doc.id); for (const p of doc.pages) for (const k of keys(p)) f.delete(k); });
export const removePage = (p) => run(["files"], "readwrite", (f) => { for (const k of keys(p)) f.delete(k); });
// Stored as bytes: older iPhones lose track of stored Blob objects.
export async function saveFiles(entries) {
  const rows = await Promise.all(entries.map(async ([k, blob]) => [k, { type: blob.type, buf: await blob.arrayBuffer() }]));
  return run(["files"], "readwrite", (f) => { for (const [k, v] of rows) f.put(v, k); });
}
export async function readFile(key) { const v = await run(["files"], "readonly", (f) => f.get(key)); return v ? new Blob([v.buf], { type: v.type }) : null; }
