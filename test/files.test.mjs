import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCsv, rowsFromWords, makeZip, makeXlsx, makeDocx } from "../js/office.js";
import { makePdf } from "../js/pdf.js";
import { readFields, parseAmount } from "../js/fields.js";
import { encodeRequest, decodeRequest } from "../js/request.js";

test("reads amounts in both number styles", () => {
  for (const [s, v] of [["1.234,56", 1234.56], ["$1,234.56", 1234.56], ["1.250", 1250], ["12,50 TL", 12.5], ["12.345.678,90", 12345678.9], ["7", 7], ["1,234", 1234], ["abc", null]]) assert.equal(parseAmount(s), v, s);
});

test("reads a Turkish invoice", () => {
  const f = readFields(`e-ARŞİV FATURA
GÜNEŞ KIRTASİYE LTD. ŞTİ.
Atatürk Cad. No: 12 Kadıköy / İSTANBUL Tel: 0216 555 12 34
Vergi Dairesi: Kadıköy VKN: 1234567890
Fatura No: GNS2026000000123
Fatura Tarihi: 03.12.2026
Son Ödeme Tarihi: 15.12.2026
A4 Kağıt 5 paket 180,00 900,00
Mal Hizmet Toplam Tutarı 1.500,00 TL
Hesaplanan KDV (%20) 300,00 TL
Vergiler Dahil Toplam Tutar 1.800,00 TL
Ödenecek Tutar 1.800,00 TL`);
  assert.deepEqual(f, { currency: "TRY", date: "2026-12-03", number: "GNS2026000000123", total: 1800, tax: 300, taxId: "1234567890", seller: "GÜNEŞ KIRTASİYE LTD. ŞTİ." });
});

test("reads a US invoice", () => {
  const f = readFields(`Harbor & Pine Plumbing LLC
88 Dock Street, Portland, ME 04101
INVOICE
Invoice # HP-20418
Date: 03/07/2026
Due Date: 04/06/2026
Labor 4 hrs $95.00 $380.00
Subtotal $612.40
Sales Tax (5.5%) $33.68
Total Due $646.08`);
  assert.deepEqual(f, { currency: "USD", date: "2026-03-07", number: "HP-20418", total: 646.08, tax: 33.68, taxId: "", seller: "Harbor & Pine Plumbing LLC" });
});

test("reads a UK receipt with a written date", () => {
  const f = readFields("Marlow Books\nVAT No: GB 123456789\n14 March 2026\nTotal £23.50\nVAT £3.92");
  assert.equal(f.date, "2026-03-14"); assert.equal(f.total, 23.5); assert.equal(f.tax, 3.92); assert.equal(f.currency, "GBP"); assert.equal(f.seller, "Marlow Books");
});

test("invents nothing on a page without numbers", () => {
  const f = readFields("Dear neighbours\nThe lift will be repaired this week.\nThank you for your patience.");
  assert.equal(f.total, null); assert.equal(f.tax, null); assert.equal(f.date, ""); assert.equal(f.number, ""); assert.equal(f.currency, "");
});

test("a request survives the trip through a link", () => {
  const r = { from: "Yıldız Muhasebe", items: ["Kimlik (ön ve arka)", "Kira sözleşmesi", "📄 Son fatura"], note: "Cuma'ya kadar lütfen" };
  const code = encodeRequest(r); assert.match(code, /^[\w-]+$/); assert.deepEqual(decodeRequest(code), r);
});

test("damaged or hostile links are refused or trimmed", () => {
  for (const bad of ["", "%%%", "abc", "x".repeat(10000), btoa("[2,\"a\",[\"b\"],\"\"]"), btoa("{}"), btoa("[1,\"\",[\"b\"],\"\"]"), btoa("[1,\"a\",[],\"\"]"), btoa("[1,\"a\",\"b\",\"\"]")]) assert.equal(decodeRequest(bad), null, bad.slice(0, 20));
  const r = decodeRequest(encodeRequest({ from: "a\u202egnp" + "x".repeat(500), items: Array(100).fill("y".repeat(500)), note: "n" }));
  assert.equal(r.items.length, 20); assert.equal(r.items[0].length, 60); assert.equal(r.from.length, 60); assert.ok(!r.from.includes("\u202e"));
});

test("table rows come from word positions", () => {
  const w = (t, x, y) => ({ t, x, y, w: t.length * 10, h: 20 });
  assert.deepEqual(rowsFromWords([w("Total", 0, 52), w("9.00", 300, 50), w("Blue", 0, 0), w("pen", 48, 2), w("3.00", 300, 1)]), [["Blue pen", "3.00"], ["Total", "9.00"]]);
});

test("spreadsheet formulas from paper are defused in CSV", () => {
  const c = makeCsv([["=HYPERLINK(1)", "-12,50", 'a "b"', "@x", 5]]);
  assert.equal(c, '\ufeff\'=HYPERLINK(1),"-12,50","a ""b""",\'@x,5\r\n');
});

// `node test/files.test.mjs <folder>` also writes samples for outside readers.
const dir = process.env.SAMPLES;
test("writes sample files", { skip: !dir }, async () => {
  const { writeFileSync, readFileSync } = await import("node:fs");
  const jpeg = new Uint8Array(readFileSync(dir + "/page.jpg")), words = [["Ödenecek", 100, 100, 260, 40], ["Tutar", 380, 100, 150, 40], ["1.800,00", 560, 100, 220, 40], ["₺", 800, 100, 30, 40], ["İğne", 100, 200, 120, 40], ["Şişli", 240, 200, 130, 40], ["ağır", 400, 200, 110, 40], ["“€9”", 100, 300, 110, 40]].map(([t, x, y, w, h]) => ({ t, x, y, w, h }));
  const p = { jpeg, w: 1240, h: 1754, words };
  writeFileSync(dir + "/a.pdf", makePdf([p, p], { title: "Fatura şubat ığ" }));
  writeFileSync(dir + "/card.pdf", makePdf([{ ...p, words: [], w: 1240, h: 1754 }, { ...p, words: [] }, { ...p, words: [] }], { card: true, size: "letter" }));
  writeFileSync(dir + "/a.docx", makeDocx(["Birinci satır\nA & B <c>", "İkinci sayfa\n\nson"]));
  writeFileSync(dir + "/a.xlsx", makeXlsx([{ name: "Invoices", rows: [["Seller", "Total"], ["Güneş & Co", 1800.5], ["=1+1", ""]] }, { name: "Page: 1/2", rows: [["a", "b"]], head: false }]));
  writeFileSync(dir + "/a.zip", makeZip([{ name: "şubat/fatura.txt", data: "merhaba" }, { name: "b.bin", data: jpeg }]));
});
