// Turns any public "search_flights"-style MCP server into a Wingwise provider.
// The tool's input schema is read at runtime and our query is mapped onto it,
// so small changes on the partner's side don't break the integration.

import { McpClient, toolText } from '../mcp-client.js';

// ---------- argument mapping ----------

const CABIN_WORDS = {
  economy: ['economy', 'coach', 'eco', 'y', '1'],
  premium_economy: ['premium_economy', 'premiumeconomy', 'premium economy', 'premium', 'w', '2'],
  business: ['business', 'c', 'j', '3'],
  first: ['first', 'first_class', 'f', '4'],
};

// Enums can sit directly on the property or inside anyOf/oneOf (e.g. nullable enums).
function enumOf(prop) {
  if (Array.isArray(prop?.enum)) return prop.enum;
  for (const alt of [...(prop?.anyOf || []), ...(prop?.oneOf || [])]) if (Array.isArray(alt?.enum)) return alt.enum;
  return null;
}
const typeIs = (prop, t) => prop?.type === t || (Array.isArray(prop?.type) && prop.type.includes(t));

function pickEnum(prop, wanted) {
  const options = enumOf(prop)?.filter((o) => o != null);
  if (!Array.isArray(options) || !options.length) return null;
  const words = CABIN_WORDS[wanted] || [wanted];
  return options.find((o) => words.includes(String(o).toLowerCase().replace(/-/g, '_'))) ?? options[0];
}

function classify(key) {
  const k = key.toLowerCase().replace(/[-\s]/g, '_');
  if (/(return|inbound|end)_?date$|^return$|^returndate$|^inbound$/.test(k)) return 'returnDate';
  if (/(depart(ure)?|outbound|start|travel|flight)_?date$|^date$|^depart$|^departuredate$|^outbounddate$/.test(k)) return 'date';
  if (/^(origin|from|departure|departure_id|departure_airport|departure_code|origin_airport|origin_code|from_airport|source|fly_from)$/.test(k)) return 'origin';
  if (/^(destination|to|arrival|arrival_id|arrival_airport|arrival_code|destination_airport|destination_code|to_airport|fly_to)$/.test(k)) return 'destination';
  if (/^(adults|adult|num_adults|adult_count|adultcount|passengers|travelers|travellers|pax)$/.test(k)) return 'adults';
  if (/(cabin|flight_class|travel_class|cabinclass|class_of_service|seat_class)/.test(k)) return 'cabin';
  if (/trip_?type|^type$|journey_type/.test(k)) return 'tripType';
  if (/^(max_results|limit|maxresults|num_results|count)$/.test(k)) return 'limit';
  if (/^currency$/.test(k)) return 'currency';
  return null;
}

export function mapArgs(inputSchema, q) {
  const props = inputSchema?.properties || {};
  const required = new Set(inputSchema?.required || []);
  const args = {};
  const unmapped = [];
  for (const [key, prop] of Object.entries(props)) {
    const kind = classify(key);
    const isNum = typeIs(prop, 'integer') || typeIs(prop, 'number');
    let value;
    switch (kind) {
      case 'origin': value = q.origin; break;
      case 'destination': value = q.destination; break;
      case 'date': value = q.date; break;
      case 'returnDate': value = q.returnDate || undefined; break;
      case 'adults': value = q.adults || 1; break;
      case 'cabin': {
        const c = q.cabin || 'economy';
        value = pickEnum(prop, c) ?? (isNum ? { economy: 1, premium_economy: 2, business: 3, first: 4 }[c] : c.toUpperCase() === 'FIRST' ? 'FIRST_CLASS' : c.toUpperCase());
        break;
      }
      case 'tripType': {
        const want = q.returnDate ? 'round' : 'one';
        const opts = enumOf(prop) || [];
        value = opts.find((o) => String(o).toLowerCase().includes(want)) ?? (q.returnDate ? 'round_trip' : 'one_way');
        break;
      }
      case 'limit': value = Math.min(prop?.maximum ?? 15, 15); break;
      case 'currency': value = q.currency || undefined; break;
      default: value = undefined;
    }
    if (value === undefined) {
      if (required.has(key)) unmapped.push(key);
      continue;
    }
    if (isNum && typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
    if (typeIs(prop, 'string') && !isNum && typeof value === 'number') value = String(value);
    args[key] = value;
  }
  return { args, unmapped };
}

// ---------- result parsing ----------

// Multi-character symbols first so "A$" is not read as "$".
const CURRENCY_SYMBOLS = { 'A$': 'AUD', 'C$': 'CAD', 'US$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', $: 'USD' };

export function parsePrice(input, fallbackCurrency = 'USD') {
  if (input == null) return null;
  if (typeof input === 'number') return { amount: input, currency: fallbackCurrency };
  if (typeof input === 'object') {
    const amt = input.amount ?? input.value ?? input.total ?? input.price;
    const cur = input.currency ?? input.currency_code ?? input.currencyCode ?? fallbackCurrency;
    const p = parsePrice(amt, cur);
    return p ? { ...p, currency: cur } : null;
  }
  const s = String(input).trim();
  let currency = fallbackCurrency;
  const code = /\b([A-Z]{3})\b/.exec(s);
  if (code && !/^(AND|THE|FOR)$/.test(code[1])) currency = code[1];
  for (const [sym, cur] of Object.entries(CURRENCY_SYMBOLS)) if (s.includes(sym)) { currency = cur; break; }
  const num = /(\d{1,3}(?:[.,\s]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/.exec(s.replace(/[A-Z]{3}/, ''));
  if (!num) return null;
  let n = num[1].replace(/\s/g, '');
  // "1.234,56" -> 1234.56 ; "1,234.56" -> 1234.56 ; "123,45" -> 123.45
  if (/,\d{1,2}$/.test(n)) n = n.replace(/\./g, '').replace(',', '.');
  else n = n.replace(/,/g, '');
  const amount = Number(n);
  return Number.isFinite(amount) && amount > 0 ? { amount, currency } : null;
}

function firstKey(obj, patterns) {
  for (const p of patterns) {
    for (const [k, v] of Object.entries(obj)) {
      if (v == null || v === '') continue;
      if (p.test(k)) return v;
    }
  }
  return undefined;
}

function parseDurationText(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v > 2000 ? Math.round(v / 60) : v; // seconds vs minutes
  const s = String(v);
  if (/^P/.test(s)) {
    const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(s);
    return m ? (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0) : null;
  }
  const h = /(\d+)\s*h/i.exec(s);
  const m = /(\d+)\s*m/i.exec(s);
  const hm = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (hm) return +hm[1] * 60 + +hm[2];
  if (h || m) return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0);
  return null;
}

function parseStops(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  if (Array.isArray(v)) return v.length;
  const s = String(v).toLowerCase();
  if (/direct|non-?stop|^0/.test(s)) return 0;
  const n = /(\d+)/.exec(s);
  return n ? +n[1] : null;
}

function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Accepts "2026-12-21T09:50", "LHR 09:50", "16:30+1" (next day) and similar.
function toIso(v, date) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s;
  const t = /(\d{1,2}):(\d{2})/.exec(s);
  const d = /(\d{4}-\d{2}-\d{2})/.exec(s);
  const plus = /\+\s*(\d)\b/.exec(s.slice(t ? t.index : 0));
  if (t) return `${addDays(d ? d[1] : date, plus ? +plus[1] : 0)}T${t[1].padStart(2, '0')}:${t[2]}`;
  return null;
}

function linkFrom(v) {
  if (!v) return null;
  const s = String(v);
  const md = /\]\((https?:[^)\s]+)\)/.exec(s);
  if (md) return md[1];
  const raw = /(https?:\/\/[^\s)"'<>]+)/.exec(s);
  return raw ? raw[1] : null;
}

const stripMd = (s) => String(s ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim();

export function normalizeItem(item, { source, q, index }) {
  const priceRaw = firstKey(item, [/^(total_)?price(_total)?$/i, /total_?amount|totalprice|price_amount|^amount$/i, /price/i, /fare/i, /cost/i]);
  let price = parsePrice(priceRaw, q.currency || 'USD');
  const cents = firstKey(item, [/price_?cents|amount_?cents/i]);
  if (!price && cents != null) price = { amount: Number(cents) / 100, currency: q.currency || 'EUR' };
  if (!price) return null;

  let airline = firstKey(item, [/^airline(_name)?s?$/i, /carrier(_name)?$/i, /^operator$/i, /airline/i, /carrier/i]);
  if (Array.isArray(airline)) airline = airline.map((a) => (typeof a === 'object' ? a.name || a.code : a)).join(' + ');
  if (airline && typeof airline === 'object') airline = airline.name || airline.code;

  const dep = firstKey(item, [/^depart(ure)?_?(time|at|datetime|date_time)$/i, /^departure$/i, /^depart$/i, /departure.*time|depart.*at/i, /^(outbound_)?departs?$/i]);
  const arr = firstKey(item, [/^arriv(al|e)_?(time|at|datetime|date_time)$/i, /^arrival$/i, /arriv.*time|arriv.*at/i]);
  const dur = firstKey(item, [/duration/i, /travel_?time/i, /flight_?time/i]);
  const stops = firstKey(item, [/^stops$/i, /stop/i, /connections?/i, /layovers?/i]);
  const link = firstKey(item, [/book(ing)?_?(link|url)/i, /deep_?link/i, /^url$/i, /^link$/i, /href/i, /book/i]);
  let flightNo = firstKey(item, [/flight_?(number|no|code)s?$/i]);
  if (typeof flightNo === 'number' || /^\d{1,2}$/.test(String(flightNo ?? ''))) flightNo = null; // a row number, not a flight
  const carrierCode = firstKey(item, [/^(carrier|airline)_?(id|code|iata)$/i]);

  const depIso = toIso(typeof dep === 'object' ? dep?.time || dep?.datetime || dep?.at : dep, q.date);
  let arrIso = toIso(typeof arr === 'object' ? arr?.time || arr?.datetime || arr?.at : arr, q.date);
  // An arrival clock time earlier than departure with no day marker means the next day.
  if (depIso && arrIso && arrIso < depIso && !/\+\d/.test(String(arr))) arrIso = `${addDays(arrIso.slice(0, 10), 1)}${arrIso.slice(10)}`;
  const airlineName = stripMd(airline || 'Airline');
  return {
    id: `${source}:${index}:${Math.round(price.amount * 100)}`,
    source,
    airline: { name: airlineName, code: typeof carrierCode === 'string' && /^[A-Z0-9]{2}$/.test(carrierCode) ? carrierCode : null, logo: null },
    price,
    cabin: q.cabin ? q.cabin.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Economy',
    fareBrand: null,
    checkedBags: null,
    refundable: null,
    slices: [
      {
        origin: q.origin,
        destination: q.destination,
        departAt: depIso,
        arriveAt: arrIso,
        durationMin: parseDurationText(dur),
        stops: parseStops(stops),
        segments: flightNo ? [{ flight: stripMd(flightNo), carrierCode: carrierCode || null }] : [],
      },
    ],
    bookable: false,
    bookingUrl: linkFrom(link) || linkFrom(JSON.stringify(item)),
  };
}

// Find the largest array of objects that look like flights inside any JSON value.
export function findFlightArrays(value, out = [], depth = 0) {
  if (depth > 6 || value == null) return out;
  if (Array.isArray(value)) {
    if (value.length && value.every((v) => v && typeof v === 'object' && !Array.isArray(v))) {
      const looksLikeFlight = value.some((v) => Object.keys(v).some((k) => /price|fare|amount|cost/i.test(k)));
      if (looksLikeFlight) out.push(value);
    }
    for (const v of value) findFlightArrays(v, out, depth + 1);
  } else if (typeof value === 'object') {
    for (const v of Object.values(value)) findFlightArrays(v, out, depth + 1);
  }
  return out;
}

// Parse a markdown table into row objects keyed by header text.
export function parseMarkdownTables(text) {
  const rows = [];
  const lines = String(text || '').split(/\r?\n/);
  let header = null;
  for (const line of lines) {
    const t = line.trim();
    if (!t.startsWith('|')) { header = null; continue; }
    const cells = t.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue; // separator row
    if (!header) { header = cells.map((c) => stripMd(c).toLowerCase()); continue; }
    const row = {};
    header.forEach((h, i) => { row[h || `col${i}`] = cells[i] ?? ''; });
    rows.push(row);
  }
  return rows;
}

// Map loose table headers (any language-ish) onto the keys normalizeItem understands.
function renameTableRow(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    let key = k;
    if (/airline|carrier|compagnia|aerol|compagnie|airline/.test(k)) key = 'airline';
    else if (/price|prezzo|precio|prix|preis|total|fare/.test(k)) key = 'price';
    else if (/^(depart|departure|dep|partenza|salida|départ|abflug)|outbound/.test(k)) key = 'departure_time';
    else if (/^(arriv|arr|arrivo|llegada|ankunft)/.test(k)) key = 'arrival_time';
    else if (/duration|durata|duración|durée|dauer|time/.test(k)) key = 'duration';
    else if (/stop|scal|escala|escale|umstieg/.test(k)) key = 'stops';
    else if (/book|link|prenota|reservar|réserver|buchen/.test(k)) key = 'booking_link';
    else if (/flight|volo|vuelo|vol|flug/.test(k)) key = 'flight_number';
    out[key] = v;
    // A combined "times" column like "08:15 → 12:40"
    if (/time|orari|horario|horaire|zeit/.test(k) && /\d{1,2}:\d{2}.*\d{1,2}:\d{2}/.test(v)) {
      const [a, b] = v.match(/\d{1,2}:\d{2}/g);
      out.departure_time = a;
      out.arrival_time = b;
    }
  }
  return out;
}

export function parseToolResult(result, { source, q }) {
  const candidates = [];
  if (result?.structuredContent) candidates.push(...findFlightArrays(result.structuredContent));
  const text = toolText(result);
  if (!candidates.length && text) {
    try { candidates.push(...findFlightArrays(JSON.parse(text))); } catch { /* not JSON */ }
  }
  if (!candidates.length && text) {
    const rows = parseMarkdownTables(text).map(renameTableRow);
    if (rows.length) candidates.push(rows);
  }
  const best = candidates.sort((a, b) => b.length - a.length)[0] || [];
  return best
    .map((item, index) => normalizeItem(item, { source, q, index }))
    .filter(Boolean)
    .slice(0, 20);
}

export function createMcpFlightProvider({ id, label, url, toolName = 'search_flights', overrides = () => ({}) }) {
  const client = new McpClient(url, { name: 'wingwise-prototype' });
  let lastRaw = null;
  return {
    id,
    label,
    mode: 'live',
    enabled: Boolean(url),
    get lastRaw() { return lastRaw; },

    async ping() {
      const tools = await client.listTools();
      return { ok: true, detail: `MCP handshake OK, ${tools.length} tools`, sample: tools.map((t) => t.name).slice(0, 5) };
    },

    async search(q) {
      const tools = await client.listTools();
      const tool = tools.find((t) => t.name === toolName) || tools.find((t) => /flight/i.test(t.name) && /search/i.test(t.name));
      if (!tool) throw new Error(`${label}: no flight search tool found (tools: ${tools.map((t) => t.name).join(', ')})`);
      const { args, unmapped } = mapArgs(tool.inputSchema, q);
      Object.assign(args, overrides(q, tool.inputSchema));
      if (unmapped.length) throw new Error(`${label}: cannot fill required fields ${unmapped.join(', ')}`);
      const result = await client.callTool(tool.name, args);
      lastRaw = { tool: tool.name, args, result };
      return parseToolResult(result, { source: id, q });
    },
  };
}
