// Mr Wing's reading and planning. Pure functions: a message goes in, a structured trip comes out.
// He only turns words into a search. Every price he later quotes comes from the page he opens.
import { BANKS, AVIOS } from './loyalty.js';
import { suggestFor } from './moods.js';

const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'").toLowerCase();
const DAY = 864e5;
export const iso = (d) => new Date(d).toISOString().slice(0, 10);
export const plusDays = (s, n) => iso(Date.parse(`${s}T00:00:00Z`) + n * DAY);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && iso(`${s}T00:00:00Z`) === s;

export const emptyTrip = () => ({ mode: 'flights', origin: null, destination: null, date: null, returnDate: null, oneWay: null, nights: null, flexUntil: null, adults: null, cabin: null, direct: null, group: null, sort: null });

const ALIASES = {
  dulles: 'IAD', reagan: 'DCA', 'washington national': 'DCA', 'national airport': 'DCA', 'washington dc': 'IAD', 'washington d.c.': 'IAD', washington: 'IAD', heathrow: 'LHR', gatwick: 'LGW', 'london city airport': 'LCY',
  nyc: 'JFK', 'new york city': 'JFK', laguardia: 'LGA', 'los angeles': 'LAX', 'san fran': 'SFO', vegas: 'LAS', philly: 'PHL', haneda: 'HND', narita: 'NRT', kyoto: 'KIX', kansai: 'KIX',
  maldives: 'MLE', male: 'MLE', hawaii: 'HNL', bombay: 'BOM', madras: 'MAA', marrakech: 'RAK', denpasar: 'DPS', iceland: 'KEF', ella: 'CMB', kandy: 'CMB', galle: 'CMB', england: 'LHR', uk: 'LHR', britain: 'LHR', scotland: 'EDI', korea: 'ICN', turkey: 'IST', holland: 'AMS', uae: 'DXB', mexico: 'MEX',
};
const COUNTRY_ALIASES = { usa: 'United States', america: 'United States', 'the states': 'United States' };
const NOT_CODES = new Set(['sea', 'mad', 'sin', 'den', 'las', 'del', 'bom', 'can']);
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const M = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const NUM = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2 };
const N = '(\\d{1,3}|a couple of|an?|one|two|three|four|five|six|seven|eight|nine|ten)';
const toN = (s) => (/couple/.test(s) ? 2 : NUM[s] ?? Number(s));
const monthNo = (s) => MONTHS.findIndex((m) => m.startsWith(s.slice(0, 3)));
const nextOf = (m, d, today, y) => {
  let year = y ? (y < 100 ? 2000 + y : y) : Number(today.slice(0, 4));
  const make = () => `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!y && make() < today) year += 1;
  return isDate(make()) ? make() : null;
};

const PROGRAMS = { 'british airways': 'british', avios: 'british', qatar: 'qatar', finnair: 'finnair', iberia: 'iberia', 'aer lingus': 'aerlingus', united: 'united', mileageplus: 'united', delta: 'delta', skymiles: 'delta', american: 'american', aadvantage: 'american', alaska: 'alaska', virgin: 'virginatlantic', 'flying blue': 'flyingblue', 'air france': 'flyingblue', klm: 'flyingblue', emirates: 'emirates', skywards: 'emirates', etihad: 'etihad', singapore: 'singapore', krisflyer: 'singapore', aeroplan: 'aeroplan', 'air canada': 'aeroplan', qantas: 'qantas', jetblue: 'jetblue', turkish: 'turkish', cathay: 'cathay', avianca: 'lifemiles', lifemiles: 'lifemiles' };
const BANK_WORDS = { chase: 'chase', amex: 'amex', 'american express': 'amex', 'capital one': 'capitalone', citi: 'citi', bilt: 'bilt' };

// Reads one message. `awaiting` is the slot Mr Wing just asked for. Returns { patch, intent, holdings, choices, note }.
export function readMessage(text, { trip = emptyTrip(), awaiting = null, airports = [], today }) {
  const raw = String(text || '').slice(0, 500);
  let t = ` ${fold(raw).replace(/\s+/g, ' ')} `;
  const patch = {}, notes = [], holdings = [];
  let choices = null, intent = null;
  const eat = (re, fn) => { t = t.replace(re, (...a) => { const keep = fn(...a); return keep === false ? a[0] : ' '.repeat(a[0].length); }); };

  if (/^\s*(start (again|over)|reset|new (trip|search)|clear)\b/.test(t)) return { patch: {}, intent: 'reset', holdings, choices, note: '' };

  // "I have 80,000 Amex points"
  const words = [...Object.keys(BANK_WORDS), ...Object.keys(PROGRAMS)].sort((a, b) => b.length - a.length).join('|');
  eat(new RegExp(`\\b(\\d[\\d,. ]*)\\s*(k)?\\s*(?:of )?(?:my )?(${words})\\b(?: (?:membership rewards|rewards|thankyou|miles|points|avios|airways|atlantic|airlines))*`, 'g'), (all, n, k, who) => {
    const amount = Math.round(Number(n.replace(/[, ]/g, '')) * (k ? 1000 : 1));
    if (!(amount >= 500) || amount > 1e8) return false;
    holdings.push(BANK_WORDS[who] ? { bank: BANK_WORDS[who], amount, name: BANKS[BANK_WORDS[who]] } : { program: PROGRAMS[who], amount, name: AVIOS[PROGRAMS[who]] || who.replace(/\b\w/g, (c) => c.toUpperCase()) });
    return true;
  });

  // ----- dates
  const dates = [];
  const add = (d, at, back) => { if (d) dates.push({ d, at, back }); return Boolean(d); };
  const isBack = (at) => /\b(return(ing)?|back|until|till|home)( home)?( on| by)?( the)?\s*$/.test(t.slice(Math.max(0, at - 24), at));
  eat(/\b(\d{4}-\d{2}-\d{2})\b/g, (all, d, at) => add(isDate(d) ? d : null, at, isBack(at)));
  eat(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${M}\\b(?: (\\d{4}))?`, 'g'), (all, a, b, m, y, at) => { const d = nextOf(monthNo(m), +a, today, +y || 0); return add(d, at) && add(nextOf(monthNo(m), +b, d, +y || 0), at + 1, true); });
  eat(new RegExp(`\\b${M} (\\d{1,2})(?:st|nd|rd|th)?\\s*(?:-|–|to|until|till)\\s*(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`, 'g'), (all, m, a, b, y, at) => { const d = nextOf(monthNo(m), +a, today, +y || 0); return add(d, at) && add(nextOf(monthNo(m), +b, d, +y || 0), at + 1, true); });
  eat(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${M}\\b(?:,? (\\d{4}))?`, 'g'), (all, d, m, y, at) => add(nextOf(monthNo(m), +d, today, +y || 0), at, isBack(at)));
  eat(new RegExp(`\\b${M} (\\d{1,2})(?:st|nd|rd|th)?\\b(?:,? (\\d{4}))?`, 'g'), (all, m, d, y, at) => add(nextOf(monthNo(m), +d, today, +y || 0), at, isBack(at)));
  eat(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/g, (all, a, b, y, at) => {
    const dm = +b <= 12 ? nextOf(+b - 1, +a, today, +y || 0) : null, md = +a <= 12 ? nextOf(+a - 1, +b, today, +y || 0) : null;
    if (dm && md && dm !== md) { choices = { slot: awaiting === 'return' ? 'returnDate' : 'date', options: [dm, md] }; return true; }
    return add(dm || md, at, isBack(at));
  });
  eat(/\b(christmas( eve| day)?|new year'?s?( eve| day)?|valentine'?s?( day)?)\b/g, (all, x1, x2, x3, x4, at) => add(/christmas/.test(all) ? nextOf(11, /eve/.test(all) ? 24 : 25, today) : /valentine/.test(all) ? nextOf(1, 14, today) : nextOf(...(/eve/.test(all) ? [11, 31] : [0, 1]), today), at, isBack(at)));

  const complete = Boolean(trip.date);
  // "a week later", "2 days earlier": moves the trip, or answers "when do you come back?"
  eat(new RegExp(`\\b${N} (day|week)s? (later|earlier|after)\\b`, 'g'), (all, n, unit, dir, at) => {
    if (!complete) return false;
    const k = toN(n) * (unit === 'week' ? 7 : 1) * (dir === 'earlier' ? -1 : 1);
    if (awaiting === 'return') return add(plusDays(trip.date, k), at, true);
    patch.date = plusDays(trip.date, k);
    if (trip.returnDate) patch.returnDate = plusDays(trip.returnDate, k);
    if (trip.flexUntil) patch.flexUntil = plusDays(trip.flexUntil, k);
    return true;
  });
  eat(new RegExp(`\\bin ${N} (day|week|month)s?\\b|\\b${N} (day|week|month)s? from (?:now|today)\\b`, 'g'), (all, a, u, b, v, at) => add(plusDays(today, toN(a || b) * ({ day: 1, week: 7, month: 30 })[u || v]), at));
  eat(/\b(today|tonight|tomorrow|next week)\b/g, (w, x, at) => add(plusDays(today, { tomorrow: 1, 'next week': 7 }[x] || 0), at, isBack(at)));
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  eat(/\b(?:(this|next) )?weekend\b/g, (all, w, at) => { const sat = plusDays(today, ((6 - wd + 7) % 7) + (w === 'next' ? 7 : 0)); return add(sat, at) && add(plusDays(sat, 1), at + 1, true); });
  eat(new RegExp(`\\b(?:(this|next|on) )?(${WD.join('|')})\\b`, 'g'), (all, w, name, at) => {
    const from = isBack(at) && (dates[0]?.d || trip.date) ? (dates[0]?.d || trip.date) : today;
    const base = new Date(`${from}T00:00:00Z`).getUTCDay();
    let gap = (WD.indexOf(name) - base + 7) % 7 || 7;
    if (w === 'next' && from === today && WD.indexOf(name) > wd && wd !== 0) gap += 7; // "next Friday" is next week's
    return add(plusDays(from, gap), at, isBack(at));
  });

  // How long: "for 10 days", "5 nights"
  eat(new RegExp(`\\b(?:for )?${N} (night|day|week)s?\\b`, 'g'), (all, n, unit) => { const v = toN(n) * (unit === 'week' ? 7 : 1); if (!(v > 0 && v < 120)) return false; patch.nights = v; return true; });

  // Whole months: search the first two weeks unless they say early, mid or late
  let window = null;
  eat(new RegExp(`\\b(?:(early|start of|beginning of|mid|middle of|late|end of) )?(?:in )?(next month|this month|${M})\\b`, 'g'), (all, part, which, m) => {
    if (which === 'may' && !/\b(in|early|mid|late|of|next) may\b/.test(all) && !/^\s*may\s*$/.test(fold(raw))) return false;
    if (which === 'mar' && !/\bin mar\b/.test(all)) return false;
    let first;
    if (/month/.test(which)) { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); if (/next/.test(which)) d.setUTCMonth(d.getUTCMonth() + 1); first = iso(d); } else {
      const mn = monthNo(m); first = `${today.slice(0, 4)}-${String(mn + 1).padStart(2, '0')}-01`;
      if (first.slice(0, 7) < today.slice(0, 7)) first = `${Number(today.slice(0, 4)) + 1}${first.slice(4)}`;
    }
    const start = plusDays(first, /mid/.test(part || '') ? 7 : /late|end/.test(part || '') ? 14 : 0);
    window = { from: start <= today ? plusDays(today, 1) : start };
    window.to = plusDays(window.from, 13);
    return true;
  });

  const outs = dates.filter((x) => !x.back).sort((a, b) => a.at - b.at), backs = dates.filter((x) => x.back);
  if (awaiting === 'return' && outs.length === 1 && !backs.length) backs.push(outs.pop());
  if (outs.length) { patch.date = outs[0].d; patch.flexUntil = null; if (outs[1] && !backs.length) backs.push(outs[1]); }
  if (backs.length) { patch.returnDate = backs[0].d; patch.oneWay = false; }
  if (!outs.length && window) {
    if (awaiting === 'return' && trip.date) patch.returnDate = window.from; else { patch.date = window.from; patch.flexUntil = window.to; }
  }
  if (/\bone[- ]?way\b|\bno return\b|\bnot coming back\b/.test(t)) { patch.oneWay = true; patch.returnDate = null; patch.nights = null; } else if (/\b(round[- ]?trip|return (ticket|flight|trip)|both ways)\b/.test(t)) patch.oneWay = false;
  if (/\b(flexible|any ?time|cheapest (day|date|time)|whenever)\b/.test(t)) patch.flexible = true;

  // ----- people, cabin, filters
  const pax = /\b(\d|one|two|three|four|five|six)\s+(?:of us|people|adults?|travell?ers?|passengers?|persons?|tickets|seats)\b/.exec(t) || /\bfamily of (\d|three|four|five|six)\b/.exec(t) || /\b(?:we are|we're|for) (\d|two|three|four|five|six)\b(?! ?(night|day|week|k\b|,\d))/.exec(t);
  if (pax) patch.adults = toN(pax[1]);
  else if (/\b(just me|only me|solo|by myself|alone)\b/.test(t)) patch.adults = 1;
  else if (/\b(me and my|my) (wife|husband|partner|girlfriend|boyfriend|friend|mum|mom|dad)( and (i|me))?\b/.test(t)) patch.adults = 2;
  if (patch.adults > 4) { patch.adults = 4; notes.push('I can search for up to 4 travellers at a time, so I’ve used 4.'); }
  if (/\b(kids?|child(ren)?|baby|infant|toddler)\b/.test(t)) notes.push('I can only price adult seats for now, so children are counted as adults.');
  if (/\bpremium( economy)?\b/.test(t)) patch.cabin = 'premium_economy';
  else if (/\b(business( class)?|biz)\b/.test(t)) patch.cabin = 'business';
  else if (/\bfirst class\b|\b(in|fly|make it|try|switch to) first\b(?! (week|of|half))/.test(t)) patch.cabin = 'first';
  else if (/\b(economy|coach)\b/.test(t)) patch.cabin = 'economy';
  if (/\b(non[- ]?stop|direct)\b/.test(t)) patch.direct = !/\b(not|don't need|doesn't have to be) (a )?(direct|non[- ]?stop)\b/.test(t);
  else if (/\b(any stops|stops? (are|is) (fine|ok)|with (a )?(stops?|layovers?|connections?|touch ?downs?)|break (it|the (flight|trip|journey)) up|(multiple|two|2) (stops|touch ?downs?))\b/.test(t)) patch.direct = false;
  if (/\bstar alliance\b/.test(t)) patch.group = 'star'; else if (/\bone ?world\b/.test(t)) patch.group = 'oneworld'; else if (/\bsky ?team\b/.test(t)) patch.group = 'skyteam'; else if (/\bavios\b/.test(t)) patch.group = 'avios'; else if (/\bany (airline|alliance)\b/.test(t)) patch.group = 'all';
  if (/\b(fastest|quickest|shortest)\b/.test(t)) patch.sort = 'fastest'; else if (/\b(cheapest|lowest|cheap)\b/.test(t)) patch.sort = 'cheapest';

  // ----- places: longest names first
  const names = new Map();
  for (const a of airports) names.set(fold(a.city), { code: a.iata });
  for (const [k, code] of Object.entries(ALIASES)) names.set(k, { code });
  const countries = new Map();
  for (const a of airports) { const c = fold(a.country); if (!countries.has(c)) countries.set(c, []); countries.get(c).push(a.iata); }
  for (const [k, c] of Object.entries(COUNTRY_ALIASES)) if (countries.has(fold(c))) countries.set(k, countries.get(fold(c)));
  for (const [c, codes] of countries) if (!names.has(c)) names.set(c, codes.length === 1 ? { code: codes[0] } : { many: codes, label: c });
  const hits = [];
  const before = t; // roles are read from the text around each name
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  eat(new RegExp(`(?<![a-z])(${[...names.keys()].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![a-z])`, 'g'), (all, name, at) => { hits.push({ ...names.get(name), at, end: at + all.length }); return true; });
  const byCode = new Set(airports.map((a) => a.iata));
  eat(/(?<![a-z])([a-z]{3})(?![a-z])/g, (all, c, at) => {
    const up = c.toUpperCase();
    if (!byCode.has(up) || (NOT_CODES.has(c) && !new RegExp(`\\b${up}\\b`).test(raw))) return false;
    hits.push({ code: up, at, end: at + 3 }); return true;
  });
  hits.sort((a, b) => a.at - b.at);
  for (const h of hits) {
    const pre = before.slice(0, h.at), post = before.slice(h.end);
    if (/\b(from|leaving|departing|out of|starting in|live in|based in|i'm in|i am in|flying out of|home is)( the)?\s*$/.test(pre)) h.role = 'origin';
    else if (/\b(to|visit(ing)?|see|for|into|towards|about|around)( the)?\s*$/.test(pre)) h.role = 'destination';
    else if (/^\s*(to|-|–|→|>)\s/.test(post) && hits.length > 1 && h !== hits.at(-1)) h.role = 'origin';
  }
  for (const h of hits.filter((x) => !x.role)) {
    const has = (r) => hits.some((x) => x.role === r);
    h.role = awaiting === 'origin' && !has('origin') ? 'origin' : !has('destination') ? 'destination' : !has('origin') ? 'origin' : 'destination';
  }
  for (const role of ['origin', 'destination']) {
    const mine = hits.filter((h) => h.role === role);
    if (!mine.length) continue;
    const codes = [...new Set(mine.flatMap((h) => h.many || [h.code]))];
    if (codes.length === 1) patch[role] = codes[0]; else choices = { slot: role, options: codes.slice(0, 5) };
  }
  // A place we don't cover: say so rather than guess.
  if (!hits.some((h) => h.role === 'destination')) {
    const unk = /\b(?:[Ff]ly(?:ing)?|[Gg]o(?:ing)?|[Tt]rip|[Tt]ravel(?:ling)?|[Ff]lights?|[Vv]isit)\s+(?:to\s+)?([A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+)?)/u.exec(raw) || /\bto ([A-Z][\p{L}'-]+)/u.exec(raw);
    if (unk && !MONTHS.includes(fold(unk[1])) && !WD.includes(fold(unk[1])) && !hits.length) notes.push(`I don’t cover ${unk[1]} yet.`);
  }

  // ----- what they want
  const l = fold(raw);
  // "open the second one", "which is fastest?" is about the flights already on screen
  const pk = /\b(?:open|show( me)?|pick|choose|see|details (?:of|for)|tell me about|more about|which(?: one| flight)?(?: is|'s)?|what(?:'s| is)) (?:the )?(first|second|third|fourth|1st|2nd|3rd|4th|cheapest|lowest|fastest|quickest|shortest|best|top)\b(?: (?:one|flight|option|fare|deal|overall))?\s*[?.!]*\s*$/.exec(l);
  if (pk && !hits.length && !patch.date) return { patch: {}, intent: 'pick', pick: { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, cheapest: 'cheapest', lowest: 'cheapest', fastest: 'fastest', quickest: 'fastest', shortest: 'fastest', best: 'best', top: 'best' }[pk[2]], holdings, choices: null, note: '' };
  const ideas = !patch.destination && !choices && !trip.destination ? suggestFor(l) : (!hits.length && !choices && /\b(somewhere|ideas?|instead|suggest|recommend)\b/.test(l) ? suggestFor(l) : null);
  if (/\b(way back|other way|swap|reverse)\b/.test(l)) intent = 'swap';
  else if (ideas) intent = 'suggest';
  else if (/\b(in|on|with|using|use|by|for)( my)?( \w+)? ?(miles|points|avios)\b|\baward (seats?|flights?)\b|\bmiles (price|cost|needed)\b|\bsee it in miles\b|\bhow many (miles|points)\b|^\s*miles\s*$/.test(l) && !holdings.length) { intent = 'search'; patch.mode = 'miles'; }
  else if (/\b(in|with|pay) cash\b|\bcash (price|fare)/.test(l)) { intent = 'search'; patch.mode = 'flights'; }
  else if (/\b(show me|tell me about|what can i see|what is there|what's there|what's in|look around|things to (do|see))\b/.test(l) && patch.destination && !patch.date && !/\bflights?\b/.test(l)) intent = 'place';
  else if (/\b(where (should|can|could) (i|we) go|inspire|surprise me|somewhere|not sure where|explore|ideas)\b/.test(l) && !patch.destination && !choices) intent = 'explore';
  else if (/\b(book it|book this|buy it|pay for)\b/.test(l)) intent = 'book';
  else if (/^\s*(hi|hello|hey|good (morning|afternoon|evening)|help|what can you do|who are you)\b/.test(l) && !hits.length && !patch.date) intent = 'hello';
  else if (/^\s*(thanks?|thank you|great|perfect|cool)\b/.test(l) && !Object.keys(patch).length) intent = 'thanks';
  else if (Object.keys(patch).length || choices) intent = 'search';
  else if (holdings.length) intent = 'wallet';
  return { patch, intent, holdings, choices, note: notes.join(' '), ...(intent === 'suggest' ? ideas : {}) };
}

// Checks anything (his own reading, or an AI model's) before it becomes a search.
export function cleanPatch(p, { airports, today }) {
  const out = {};
  const codes = new Set(airports.map((a) => a.iata));
  for (const k of ['origin', 'destination']) if (codes.has(String(p?.[k] || '').toUpperCase())) out[k] = String(p[k]).toUpperCase();
  for (const k of ['date', 'returnDate', 'flexUntil']) if (isDate(p?.[k])) out[k] = p[k]; else if (p?.[k] === null && Object.hasOwn(p, k)) out[k] = null;
  if (typeof p?.oneWay === 'boolean') out.oneWay = p.oneWay;
  if (typeof p?.direct === 'boolean') out.direct = p.direct;
  if (p?.flexible === true) out.flexible = true;
  if (Number.isInteger(p?.nights) && p.nights > 0 && p.nights < 120) out.nights = p.nights;
  if (Number.isInteger(p?.adults) && p.adults > 0) out.adults = Math.min(p.adults, 4);
  if (['economy', 'premium_economy', 'business', 'first'].includes(p?.cabin)) out.cabin = p.cabin;
  if (['star', 'oneworld', 'skyteam', 'avios', 'all'].includes(p?.group)) out.group = p.group;
  if (['cheapest', 'fastest', 'best'].includes(p?.sort)) out.sort = p.sort;
  if (['flights', 'miles'].includes(p?.mode)) out.mode = p.mode;
  return out;
}

export function applyPatch(trip, patch) {
  // Both cities and a date in one message is a new trip, so old choices (miles, cabin, direct) don't linger.
  const fresh = trip.origin && trip.destination && patch.origin && patch.destination && patch.date && (patch.origin !== trip.origin || patch.destination !== trip.destination);
  if (fresh) trip = emptyTrip();
  const t = { ...trip, ...patch };
  delete t.flexible;
  if (patch.date && !patch.returnDate && trip.returnDate && trip.date && !patch.nights) t.returnDate = plusDays(patch.date, Math.max(0, (Date.parse(trip.returnDate) - Date.parse(trip.date)) / DAY)); // keep the length of the trip
  if (patch.date && !Object.hasOwn(patch, 'flexUntil')) t.flexUntil = null;
  if (patch.flexible && t.date) t.flexUntil = plusDays(t.date, 13);
  if (t.flexUntil && t.date) { const max = plusDays(t.date, 13); if (t.flexUntil > max) t.flexUntil = max; if (t.flexUntil <= t.date) t.flexUntil = null; }
  if (t.nights && t.date && (patch.nights || !t.returnDate) && t.oneWay !== true) { t.returnDate = plusDays(t.date, t.nights); t.oneWay = false; }
  if (t.oneWay) t.returnDate = null;
  return t;
}

// What to do next: ask one short question, or go.
export function nextStep(trip, { today, home = null }) {
  const miles = trip.mode === 'miles';
  if (!trip.destination) return { ask: 'destination', chips: [] };
  if (!trip.origin) return { ask: 'origin', chips: home ? [home] : [] };
  if (trip.origin === trip.destination) return { ask: 'destination', problem: 'same', chips: [] };
  if (trip.date && trip.date < today) return { ask: 'date', problem: 'past', chips: [] };
  if (!trip.date) return miles ? { go: 'miles' } : { ask: 'date', chips: [] };
  if (trip.returnDate && trip.returnDate < trip.date) return { ask: 'return', problem: 'order', chips: [] };
  if (!miles && !trip.returnDate && trip.oneWay !== true) return { ask: 'return', chips: [] };
  return { go: miles ? 'miles' : 'flights' };
}
