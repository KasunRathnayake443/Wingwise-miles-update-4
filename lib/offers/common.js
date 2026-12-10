// Shared helpers for card-network offers (Visa, Mastercard).

const TRAVEL_WORDS = /\b(air|airline|airlines|airfare|flight|flights|travel|trip|holiday|vacation|hotel|lounge|airport)\b/i;

// Pull a usable discount out of offer text: "15% off", "Save $50", "USD 40 off".
export function parseDiscount(text) {
  const s = String(text || '');
  const pct = /(\d{1,2}(?:\.\d)?)\s?%\s*(?:off|discount|back|cash\s?back|savings?)/i.exec(s) || /(?:save|get)\s+(\d{1,2})\s?%/i.exec(s);
  if (pct) return { kind: 'percent', value: Number(pct[1]) / 100 };
  const amt = /(?:\$|usd\s?|us\$)\s?(\d{1,4})(?:\.\d{2})?\s*(?:off|discount|back|statement credit)/i.exec(s) || /save\s+(?:\$|usd\s?)(\d{1,4})/i.exec(s);
  if (amt) return { kind: 'amount', value: Number(amt[1]), currency: 'USD' };
  return null;
}

export function isTravelOffer(offer) {
  return TRAVEL_WORDS.test([offer.title, offer.description, offer.merchant, ...(offer.categories || [])].join(' '));
}

export function isActive(offer, today = new Date().toISOString().slice(0, 10)) {
  if (offer.validTo && String(offer.validTo).slice(0, 10) < today) return false;
  if (offer.validFrom && String(offer.validFrom).slice(0, 10) > today) return false;
  return true;
}

// Collect plain strings from the nested reference-data shapes networks use.
export function strings(v, out = []) {
  if (v == null) return out;
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) v.forEach((x) => strings(x, out));
  else if (typeof v === 'object') ['value', 'name', 'text', 'description', 'categoryName', 'subcategoryName'].forEach((k) => strings(v[k], out));
  return out;
}

export const textOf = (v) => (typeof v === 'string' ? v : v?.text || v?.value || '');

// Pick the first array of offer-like objects anywhere in a response.
export function findOfferArray(json) {
  const queue = [json];
  while (queue.length) {
    const v = queue.shift();
    if (Array.isArray(v) && v.length && typeof v[0] === 'object' && Object.keys(v[0]).some((k) => /offer|title|headline|merchant/i.test(k))) return v;
    if (v && typeof v === 'object') queue.push(...Object.values(v));
  }
  return [];
}
