// Reads the usual facts off an invoice or receipt. These are guesses made from
// recognised text, so the app always shows them for checking.

const MONTHS = { jan: 1, oca: 1, feb: 2, şub: 2, sub: 2, mar: 3, apr: 4, nis: 4, may: 5, jun: 6, haz: 6, jul: 7, tem: 7, aug: 8, ağu: 8, agu: 8, sep: 9, eyl: 9, oct: 10, eki: 10, nov: 11, kas: 11, dec: 12, ara: 12 };
const lower = (s) => s.replace(/İ/g, "i").replace(/I(?=[ıİŞĞşğ])/g, "ı").toLowerCase();

/** "1.234,56" and "1,234.56" both become 1234.56. */
export function parseAmount(s) {
  let v = s.replace(/[^\d.,]/g, "").replace(/^[.,]+|[.,]+$/g, "");
  if (!v) return null;
  const c = v.lastIndexOf(","), d = v.lastIndexOf("."), last = Math.max(c, d);
  if (c >= 0 && d >= 0) v = v.slice(0, last).replace(/[.,]/g, "") + "." + v.slice(last + 1);
  else if (last >= 0) { const tail = v.length - last - 1, many = v.split(/[.,]/).length > 2; v = tail === 3 || many ? v.replace(/[.,]/g, "") : v.slice(0, last) + "." + v.slice(last + 1); }
  const n = Number(v); return isFinite(n) ? n : null;
}

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => { y = y < 100 ? 2000 + y : y; const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && t.getUTCDate() === d && y > 1970 && y < 2100 ? `${y}-${pad(m)}-${pad(d)}` : null; };

function readDate(s, dayFirst) {
  let m = s.match(/\b(20\d\d|19\d\d)[-./](\d{1,2})[-./](\d{1,2})\b/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/\b(\d{1,2})\s?([-./])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})\b/);
  if (m) { const a = +m[1], b = +m[3], first = a > 12 ? true : b > 12 ? false : m[2] === "." || dayFirst; return first ? iso(+m[4], b, a) : iso(+m[4], a, b); }
  const l = lower(s);
  m = l.match(/(?:^|[^\d])(\d{1,2})(?:st|nd|rd|th)?[\s.-]+([a-zçğıöşü]{3,9})\.?,?[\s-]+(\d{4})/);
  if (m && MONTHS[m[2].slice(0, 3)]) return iso(+m[3], MONTHS[m[2].slice(0, 3)], +m[1]);
  m = l.match(/(?:^|[^a-zçğıöşü])([a-zçğıöşü]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m && MONTHS[m[1].slice(0, 3)]) return iso(+m[3], MONTHS[m[1].slice(0, 3)], +m[2]);
  return null;
}

// Money has two decimals or a currency sign; this keeps out dates and phone numbers.
const MONEY = /(?:[$€£₺]\s?|\b(?:usd|eur|gbp|try|tl)\s?)?\d{1,3}(?:[.,\s]\d{3})*[.,]\d{2}(?!\d)(?!\s?%)|(?:[$€£₺]\s?)\d[\d.,]*/gi;
const amounts = (s) => (s.replace(/[%]\s?\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s?%/g, " ").match(MONEY) || []).map(parseAmount).filter((v) => v !== null);

const TOTALS = [
  /(genel\s*toplam|ödenecek|odenecek|vergiler\s*dahil|grand\s*total|amount\s*due|total\s*due|balance\s*due|total\s*amount|amount\s*payable)/,
  /^(?!.*(ara\s*toplam|sub\s*-?\s*total|mal\s*hizmet|mal\s*\/\s*hizmet|iskonto|discount|toplam\s*kdv|kdv\s*toplam|total\s*(?:tax|vat|items|qty))).*(\btoplam|\btotal)\b/,
];
const TAXES = /\b(kdv|vat|gst|hst|sales\s*tax|tax)\b/, NOT_TAX = /(no\b|numara|number|\bid\b|\breg|dahil|included|matrah|hariç|excl|vergi\s*dairesi|invoice)/;

export function readFields(text) {
  const lines = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean), low = lines.map(lower), all = low.join("\n");
  const turkish = /[₺ğış]|\b(fatura|toplam|kdv|tarih|tl)\b/.test(all);
  const out = {};

  out.currency = /₺|\b(tl|try)\b/.test(all) ? "TRY" : /€|\beur\b/.test(all) ? "EUR" : /£|\bgbp\b/.test(all) ? "GBP" : /\$|\busd\b/.test(all) ? "USD" : turkish && /toplam/.test(all) ? "TRY" : "";
  const dayFirst = out.currency !== "USD";

  const dateLine = low.findIndex((l) => /(tarih|date)/.test(l) && !/(due|vade|son ödeme|delivery|sevk)/.test(l) && readDate(l, dayFirst));
  out.date = dateLine >= 0 ? readDate(lines[dateLine], dayFirst) : lines.map((l) => readDate(l, dayFirst)).find(Boolean) || "";

  const NO = /(?:fatura|fiş|fis|belge|invoice|receipt|bill)\s*(?:no|nr|numarası|numarasi|number|num|#)\s*[.:#]*\s*([a-z0-9][a-z0-9/-]{2,})/i;
  for (const l of lines) { const m = l.match(NO); if (m && /\d/.test(m[1])) { out.number = m[1]; break; } }
  if (!out.number) { const m = text.match(/\binvoice\s*#?\s*:?\s*([A-Z]*-?\d[\w-]{2,})/i); out.number = m ? m[1] : ""; }

  const pick = (test) => {
    for (let i = low.length - 1; i >= 0; i--) if (test(low[i])) { const a = amounts(lines[i]); if (a.length) return a[a.length - 1]; const b = lines[i + 1] && !/[a-zçğıöşü]{3}/.test(low[i + 1]) ? amounts(lines[i + 1]) : []; if (b.length) return b[b.length - 1]; }
    return null;
  };
  let total = null; for (const t of TOTALS) if ((total = pick((l) => t.test(l))) !== null) break;
  out.total = total; out.tax = pick((l) => TAXES.test(l) && !NOT_TAX.test(l));
  if (out.tax !== null && total !== null && out.tax >= total) out.tax = null;

  const id = text.match(/(?:vkn|vergi\s*(?:kimlik)?\s*no|v\.?\s?d\.?\s?no|tckn|tax\s*id|ein|vat\s*(?:no|number|reg[a-z. ]*))\s*[.:#]*\s*([A-Z]{0,2}\s?\d[\d-]{7,11})/i);
  out.taxId = id ? id[1].replace(/\s/g, "") : "";
  out.seller = lines.slice(0, 8).find((l) => (l.match(/\p{L}/gu) || []).length >= 4 && !/^(e-?\s?)?(fatura|arşiv|arsiv|invoice|receipt|fiş|tax invoice|bill|date|tarih|page|sayfa)\b/i.test(lower(l)) && !readDate(l, dayFirst)) || "";
  return out;
}
