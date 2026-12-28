// Wingwise prototype server. Zero dependencies: Node 20+ only.
// Run: node server.js   (then open http://localhost:3000)

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';

import { createDuffelProvider } from './lib/providers/duffel.js';
import { createMcpFlightProvider } from './lib/providers/mcp-flights.js';
import { createSampleProvider } from './lib/providers/sample.js';
import { createSabreProvider } from './lib/providers/sabre.js';
import { createVisaOffers } from './lib/offers/visa.js';
import { createMastercardOffers } from './lib/offers/mastercard.js';
import { createOffersHub } from './lib/offers/index.js';
import { createSeatsAero } from './lib/awards/seatsaero.js';
import { createWatchStore, CABINS as AWARD_CABINS } from './lib/awards/watch.js';
import { createFx, toUsd } from './lib/fx.js';
import { rankOffers, sanitizeWallet, summarizeCabin, upgradeOptions, CABIN_ORDER } from './lib/optimizer.js';
import { findSplits } from './lib/splits.js';
import { readMessage, cleanPatch, emptyTrip } from './public/wing.js';
import { whyGo } from './public/moods.js';
import { createWingAi, wingProviders, grounded } from './lib/wing-ai.js';
import { searchAirports, airport, AIRPORTS } from './lib/airports.js';
import { createDestinations } from './lib/destination.js';
import { createCabinPhotos } from './lib/cabins.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Keys can live in keys.txt (used by the Start Wingwise launcher) or .env. keys.txt wins.
loadDotEnv(path.join(ROOT, 'keys.txt'));
loadDotEnv(path.join(ROOT, '.env'));
// Certificate / key file paths in keys.txt may be relative to the Wingwise folder.
for (const name of ['VISA_CERT_PATH', 'VISA_KEY_PATH', 'VISA_CA_PATH', 'VISA_PFX_PATH', 'MC_SIGNING_KEY_PATH']) {
  if (process.env[name]) process.env[name] = path.resolve(ROOT, process.env[name]);
}

const PORT = Number(process.env.PORT || 3000);
const PROVIDER_TIMEOUT_MS = Number(process.env.PROVIDER_TIMEOUT_MS || 35000);
const DEBUG = process.env.DEBUG === '1';
const flag = (v, d) => (v == null || v === '' ? d : !/^(0|false|no|off)$/i.test(v));

// ---------- providers ----------
const sample = createSampleProvider();
// Connections are rebuilt whenever keys change (e.g. uploaded on the Live connections page).
let providers = [];
let offerSources = [];
let offersHub = null;
let seatsAero = null;

function configureConnections() {
providers = [];
if (process.env.SABRE_CLIENT_ID) {
  providers.push(createSabreProvider({
    clientId: process.env.SABRE_CLIENT_ID.trim(),
    clientSecret: (process.env.SABRE_CLIENT_SECRET || '').trim(),
    pcc: process.env.SABRE_PCC,
    baseUrl: process.env.SABRE_BASE_URL || 'https://api.cert.platform.sabre.com',
    authMode: process.env.SABRE_AUTH_MODE || 'v2',
    env: process.env.SABRE_ENV,
  }));
}
if (process.env.DUFFEL_TOKEN) providers.push(createDuffelProvider({ token: process.env.DUFFEL_TOKEN.trim() }));
if (flag(process.env.ENABLE_LASTMINUTE, true)) {
  providers.push(createMcpFlightProvider({
    id: 'lastminute',
    label: 'lastminute.com',
    url: process.env.LASTMINUTE_MCP_URL || 'https://mcp.lastminute.com/mcp',
    overrides: (q, schema) => (schema?.properties?.language ? { language: 'en' } : {}),
  }));
}
if (flag(process.env.ENABLE_EXPEDIA, true)) {
  providers.push(createMcpFlightProvider({
    id: 'expedia',
    label: 'Expedia',
    url: process.env.EXPEDIA_MCP_URL || 'https://www.expedia.com/mcp',
    // Expedia's tool asks callers to identify the client and locale.
    overrides: (q, schema) => {
      const p = schema?.properties || {};
      const extra = {};
      if (p.client_device_info) extra.client_device_info = { device_type: 'desktop', agent_name: 'Wingwise' };
      if (p.user_locale) extra.user_locale = 'en-US';
      if (p.filter_nearby_airport) extra.filter_nearby_airport = true;
      return extra;
    },
  }));
}
// Card-network offers (Visa, Mastercard sandboxes or production).
offerSources = [
  createVisaOffers({
    userId: process.env.VISA_USER_ID, password: process.env.VISA_PASSWORD,
    certPath: process.env.VISA_CERT_PATH, keyPath: process.env.VISA_KEY_PATH, caPath: process.env.VISA_CA_PATH,
    pfxPath: process.env.VISA_PFX_PATH, pfxPassphrase: process.env.VISA_PFX_PASSPHRASE,
    baseUrl: process.env.VISA_BASE_URL || 'https://sandbox.api.visa.com',
    env: process.env.VISA_ENV,
  }),
  createMastercardOffers({
    consumerKey: process.env.MC_CONSUMER_KEY, signingKeyPath: process.env.MC_SIGNING_KEY_PATH,
    baseUrl: process.env.MC_BASE_URL || 'https://sandbox.api.mastercard.com',
    offersPath: process.env.MC_OFFERS_PATH || '/loyalty/offers/platform-admin/offers',
    env: process.env.MC_ENV,
  }),
];
offersHub = createOffersHub(offerSources);

// Real award seats and mileage prices (Seats.aero), and live exchange rates (ECB).
seatsAero = createSeatsAero({ apiKey: process.env.SEATS_AERO_API_KEY, ...(process.env.SEATS_AERO_BASE_URL ? { baseUrl: process.env.SEATS_AERO_BASE_URL } : {}) });
fareCache?.clear?.();
}

// FX_URL lets you point at a self-hosted Frankfurter instance (it is open source).
const fx = createFx(process.env.FX_URL ? { sources: [(base) => `${process.env.FX_URL}?base=${base}`] } : {});

// Sample fares are never used unless asked for: DEMO_MODE=sample, or the visitor
// presses "Preview with sample fares" (clearly labelled on every screen).
const FORCE_SAMPLE = process.env.DEMO_MODE === 'sample';

// Offers from recent searches, so /api/book and /api/upgrades can find them again.
const offerCache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000;

function remember(offers, q) {
  const now = Date.now();
  for (const [k, v] of offerCache) if (now - v.at > CACHE_TTL_MS) offerCache.delete(k);
  for (const o of offers) offerCache.set(o.id, { offer: o, q, at: now });
}

// ---------- search ----------
function validQuery(body) {
  const q = {
    origin: String(body.origin || '').toUpperCase().trim(),
    destination: String(body.destination || '').toUpperCase().trim(),
    date: String(body.date || '').trim(),
    returnDate: body.returnDate ? String(body.returnDate).trim() : null,
    adults: Math.min(Math.max(parseInt(body.adults || 1, 10) || 1, 1), 9),
    cabin: CABIN_ORDER.includes(body.cabin) ? body.cabin : 'economy',
    currency: 'USD',
  };
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!/^[A-Z]{3}$/.test(q.origin) || !/^[A-Z]{3}$/.test(q.destination)) throw httpError(400, 'Origin and destination must be 3-letter airport codes.');
  if (q.origin === q.destination) throw httpError(400, 'Origin and destination must differ.');
  if (!iso.test(q.date)) throw httpError(400, 'Departure date must be YYYY-MM-DD.');
  if (q.returnDate && !iso.test(q.returnDate)) throw httpError(400, 'Return date must be YYYY-MM-DD.');
  // A day's grace, because it can still be yesterday where the traveller is.
  if (q.date < new Date(Date.now() - 864e5).toISOString().slice(0, 10)) throw httpError(400, 'That departure date has passed.');
  if (q.returnDate && q.returnDate < q.date) throw httpError(400, 'Return date must be after departure.');
  return q;
}

async function runProvider(p, q) {
  const started = Date.now();
  try {
    const offers = await Promise.race([
      p.search(q),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), PROVIDER_TIMEOUT_MS)),
    ]);
    return { id: p.id, label: p.label, mode: p.mode, ok: true, count: offers.length, ms: Date.now() - started, offers };
  } catch (err) {
    console.warn(`[${p.id}] ${err.message}`);
    return { id: p.id, label: p.label, mode: p.mode, ok: false, count: 0, ms: Date.now() - started, error: /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT/i.test(err.message) ? 'could not be reached' : err.message, offers: [] };
  }
}

// Raw fares per exact query, cached briefly so cabins / calendar / upgrades reuse them.
const fareCache = new Map();
const FARE_TTL_MS = 10 * 60 * 1000;
configureConnections();

function fetchFares(q, { sample: useSample = false } = {}) {
  const key = JSON.stringify([q.origin, q.destination, q.date, q.returnDate, q.adults, q.cabin, useSample]);
  const hit = fareCache.get(key);
  if (hit && Date.now() - hit.at < FARE_TTL_MS) return hit.promise;
  const promise = (async () => {
    const active = useSample ? [sample] : providers.filter((p) => p.enabled);
    const results = await Promise.all(active.map((p) => runProvider(p, q)));
    // Sources number their results per search, so make every id unique per cabin and dates.
    const scope = `${q.cabin}|${q.date}|${q.returnDate || ''}|${q.adults}`;
    const offers = results.flatMap((r) => r.offers).map((o) => ({ ...o, id: `${o.id}|${scope}` }));
    return { results: results.map(({ offers: _o, ...r }) => r), offers, usedSample: useSample };
  })();
  fareCache.set(key, { at: Date.now(), promise });
  promise.catch(() => fareCache.delete(key));
  return promise;
}

async function context(wallet) {
  const [cardOffers, rates] = await Promise.all([
    offersHub.get().catch(() => ({ sources: [], offers: [] })),
    fx.get().catch(() => null),
  ]);
  return { wallet, networkOffers: cardOffers.offers, fx: rates, cardOffers };
}

const wantsSample = (body) => FORCE_SAMPLE || body?.sample === true;

async function search(body) {
  const q = validQuery(body);
  const useSample = wantsSample(body);
  const [fares, ctx] = await Promise.all([fetchFares(q, { sample: useSample }), context(sanitizeWallet(body.wallet))]);
  const ranked = rankOffers(fares.offers, q, ctx);
  remember(ranked.offers, q);
  return {
    searchId: randomUUID(),
    query: { ...q, originAirport: airport(q.origin), destinationAirport: airport(q.destination) },
    sources: fares.results,
    liveSourcesConfigured: providers.some((p) => p.enabled),
    usedSample: fares.usedSample,
    fx: ctx.fx ? { date: ctx.fx.date, source: ctx.fx.source } : null,
    cardOffers: { fetchedAt: ctx.cardOffers.fetchedAt || null, sources: ctx.cardOffers.sources, offers: [...ctx.cardOffers.offers].sort((a, b) => b.travel - a.travel).slice(0, 12) },
    ...ranked,
  };
}

// Return ticket vs two one-way tickets (each direction priced on its own, from the same live sources).
async function oneWays(body) {
  const q = validQuery(body);
  if (!q.returnDate) throw httpError(400, 'Pick a return date to compare.');
  const useSample = wantsSample(body);
  const ctx = await context(sanitizeWallet(body.wallet));
  const outQ = { ...q, returnDate: null };
  const backQ = { ...q, origin: q.destination, destination: q.origin, date: q.returnDate, returnDate: null };
  const [outF, backF, retF] = await Promise.all([fetchFares(outQ, { sample: useSample }), fetchFares(backQ, { sample: useSample }), fetchFares(q, { sample: useSample })]);
  const rank = (f, qq) => { const r = rankOffers(f.offers, qq, ctx); remember(r.offers, qq); return r.offers.filter((o) => o.eval?.stickerUsd != null); };
  const out = rank(outF, outQ), back = rank(backF, backQ), ret = rank(retF, q);
  const cheapest = (l) => l.reduce((m, o) => (!m || o.eval.stickerUsd < m.eval.stickerUsd ? o : m), null);
  const brief = (o) => (o ? { id: o.id, usd: o.eval.stickerUsd, airline: o.airline?.name, code: o.airline?.code, source: o.source, stops: o.slices?.[0]?.stops ?? null, departAt: o.slices?.[0]?.departAt } : null);
  const bestOut = cheapest(out), bestBack = cheapest(back), bestRet = cheapest(ret);
  // Same airline both ways, bought as two one-ways.
  let sameAirline = null;
  for (const o of out) {
    const b = cheapest(back.filter((x) => x.airline?.code && x.airline.code === o.airline?.code));
    if (b && (!sameAirline || o.eval.stickerUsd + b.eval.stickerUsd < sameAirline.total)) sameAirline = { out: brief(o), back: brief(b), total: o.eval.stickerUsd + b.eval.stickerUsd };
  }
  const twoOneWays = bestOut && bestBack ? bestOut.eval.stickerUsd + bestBack.eval.stickerUsd : null;
  const sameRet = sameAirline ? cheapest(ret.filter((o) => o.airline?.code === sameAirline.out.code)) : null;
  return {
    usedSample: outF.usedSample || backF.usedSample,
    returnFare: brief(bestRet),
    oneWayOut: brief(bestOut),
    oneWayBack: brief(bestBack),
    twoOneWays,
    sameAirline: sameAirline ? { ...sameAirline, returnFareSameAirline: brief(sameRet) } : null,
    saving: twoOneWays != null && bestRet ? Math.round((bestRet.eval.stickerUsd - twoOneWays) * 100) / 100 : null,
    counts: { out: out.length, back: back.length, ret: ret.length },
  };
}

// "From" prices on the phone home page: the cheapest real fare to each place, kept for 6 hours.
const fromCache = new Map();
async function fromPrices(body) {
  const useSample = wantsSample(body);
  const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((c) => String(c).toUpperCase()))].filter((c) => airport(c) && c !== body.origin).slice(0, 6);
  if (!codes.length) throw httpError(400, 'No places to price.');
  const base = validQuery({ origin: body.origin, destination: codes[0], date: body.date, returnDate: body.returnDate });
  const ctx = await context(sanitizeWallet(null));
  const prices = {};
  let test = false;
  await Promise.all(codes.map(async (code) => {
    const q = { ...base, destination: code };
    const key = JSON.stringify([q.origin, code, q.date, q.returnDate, useSample]);
    let hit = fromCache.get(key);
    if (!hit || Date.now() - hit.at > 6 * 3600e3) {
      const offers = rankOffers((await fetchFares(q, { sample: useSample })).offers, q, ctx).offers.filter((o) => o.eval?.stickerUsd != null);
      const low = offers.reduce((m, o) => (!m || o.eval.stickerUsd < m.eval.stickerUsd ? o : m), null);
      if (!low) return;
      hit = { at: Date.now(), usd: low.eval.stickerUsd, source: low.source };
      if (fromCache.size > 500) fromCache.clear();
      fromCache.set(key, hit);
    }
    prices[code] = hit.usd;
    if (providers.some((p) => p.id === hit.source && p.mode === 'sandbox')) test = true;
  }));
  return { prices, usedSample: useSample, testFares: test };
}

// Direct vs stopping on the way, including two separate tickets through a city en route.
async function splits(body) {
  const q = validQuery(body);
  const useSample = wantsSample(body);
  const ctx = await context(sanitizeWallet(body.wallet));
  const out = await findSplits(q, async (qq) => rankOffers((await fetchFares(qq, { sample: useSample })).offers, qq, ctx).offers.filter((o) => o.eval?.stickerUsd != null));
  const used = new Set([out.direct, out.withStops, ...(out.split?.tickets || [])].filter(Boolean).map((o) => o.source));
  return { ...out, usedSample: useSample, testFares: providers.some((p) => used.has(p.id) && p.mode === 'sandbox') };
}

// Cheapest real fare in every cabin for the same trip.
async function cabins(body) {
  const q = validQuery(body);
  const useSample = wantsSample(body);
  const ctx = await context(sanitizeWallet(body.wallet));
  const out = {};
  await Promise.all(CABIN_ORDER.map(async (cabin) => {
    const cq = { ...q, cabin };
    const fares = await fetchFares(cq, { sample: useSample });
    const ranked = rankOffers(fares.offers, cq, ctx);
    remember(ranked.offers, cq);
    out[cabin] = summarizeCabin(ranked.offers);
  }));
  return { cabins: out };
}

const addDaysIso = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

// Cheapest real fare for each day in a period (max 14 days), plus real award seats if connected.
async function calendar(body) {
  const q = validQuery(body);
  const useSample = wantsSample(body);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : q.date;
  let to = /^\d{4}-\d{2}-\d{2}$/.test(body.to || '') ? body.to : addDaysIso(from, 6);
  if (to < from) throw httpError(400, 'The period must end after it starts.');
  if (daysBetween(from, to) > 13) to = addDaysIso(from, 13);
  const today = new Date().toISOString().slice(0, 10);
  const tripLen = q.returnDate ? daysBetween(q.date, q.returnDate) : null;
  const dates = [];
  for (let d = from; d <= to; d = addDaysIso(d, 1)) if (d > today) dates.push(d);

  const ctx = await context(sanitizeWallet(body.wallet));
  const days = new Array(dates.length);
  let next = 0;
  const worker = async () => {
    while (next < dates.length) {
      const i = next++;
      const dq = { ...q, date: dates[i], returnDate: tripLen != null ? addDaysIso(dates[i], tripLen) : null };
      const fares = await fetchFares(dq, { sample: useSample });
      const ranked = rankOffers(fares.offers, dq, ctx);
      remember(ranked.offers, dq);
      const comp = ranked.offers.filter((o) => o.eval.comparable);
      const direct = comp.filter((o) => o.slices.every((s) => s.stops === 0));
      const min = (list, k) => (list.length ? Math.min(...list.map((o) => o.eval[k])) : null);
      days[i] = { date: dates[i], count: ranked.offers.length, stickerUsd: min(comp, 'stickerUsd'), trueCostUsd: min(comp, 'trueCostUsd'), directUsd: min(direct, 'trueCostUsd') };
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  let awardsError = null;
  if (seatsAero.enabled && !useSample && dates.length) {
    try {
      const awards = await seatsAero.search({ origin: q.origin, destination: q.destination, start: dates[0], end: dates[dates.length - 1] });
      for (const d of days) {
        const on = awards.filter((a) => a.date === d.date);
        const lowest = (cabin) => { const l = on.filter((a) => a.cabin === cabin); return l.length ? Math.min(...l.map((a) => a.miles)) : null; };
        d.awards = { business: lowest('business'), first: lowest('first') };
      }
    } catch (err) { awardsError = err.message; }
  }
  return { from: dates[0] || from, to: dates[dates.length - 1] || to, days, awardsConnected: seatsAero.enabled, awardsError };
}

// Upgrade options for one flight: real higher-cabin fares, real card offers, real award seats.
async function upgrades(body) {
  const q = validQuery(body);
  const hit = offerCache.get(String(body.offerId || ''));
  if (!hit) throw httpError(410, 'This fare has expired. Please search again.');
  const useSample = wantsSample(body) || hit.offer.source === 'sample';
  const ctx = await context(sanitizeWallet(body.wallet));
  const cabinOffers = {};
  const fromIdx = CABIN_ORDER.indexOf(q.cabin);
  await Promise.all(CABIN_ORDER.slice(fromIdx + 1).map(async (cabin) => {
    const cq = { ...q, cabin };
    const fares = await fetchFares(cq, { sample: useSample });
    const ranked = rankOffers(fares.offers, cq, ctx);
    remember(ranked.offers, cq);
    cabinOffers[cabin] = ranked.offers;
  }));
  let awards = null;
  let awardsError = null;
  if (seatsAero.enabled && !useSample) {
    const day = String(hit.offer.slices?.[0]?.departAt || q.date).slice(0, 10);
    try { awards = await seatsAero.search({ origin: q.origin, destination: q.destination, start: day, end: day }); }
    catch (err) { awardsError = err.message; }
  }
  const options = upgradeOptions(hit.offer, q, { ...ctx, cabinOffers, awards });
  return { ...options, awardsConnected: seatsAero.enabled, awardsError, usedSample: useSample };
}

// ---------- integrations status (the "Live connections" page) ----------

// ---------- miles (Seats.aero) ----------
const RUNTIME_DIR = process.env.RUNTIME_DIR || (process.env.VERCEL ? '/tmp/wingwise' : path.join(ROOT, 'runtime'));
const milesError = (err) => httpError(424, String(err.message || err).replace(/^Error:\s*/, ''));
function needAwards() {
  if (!seatsAero.enabled) throw httpError(424, 'Seats.aero is not connected. Add SEATS_AERO_API_KEY on Live connections.');
}

// Real award seats for a route over a date range: every programme, cabin, date and airline.
async function miles(body) {
  needAwards();
  const origin = String(body.origin || '').toUpperCase();
  const destination = String(body.destination || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination) || origin === destination) throw httpError(400, 'Pick two different airports.');
  const today = new Date().toISOString().slice(0, 10);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') && body.from >= today ? body.from : today;
  const days = Math.min(Math.max(parseInt(body.days || 30, 10) || 30, 1), 365);
  const to = addDaysIso(from, days - 1);
  const program = /^[a-z]{2,20}$/.test(String(body.program || '')) ? body.program : '';
  let awards;
  try {
    awards = await seatsAero.search({ origin, destination, start: from, end: to, direct: Boolean(body.direct), programs: program ? [program] : [], includeDynamic: body.includeDynamic !== false });
  } catch (err) { throw milesError(err); }
  const wallet = sanitizeWallet(body.wallet);
  const balances = new Map(wallet.miles.map((m) => [m.source, m.balance]));
  const rates = await fx.get().catch(() => null);
  const rows = awards.map((a) => ({
    ...a,
    taxesUsd: a.taxes ? toUsd(a.taxes, rates) : 0, // null when the currency can't be converted
    yourBalance: balances.get(a.program) ?? null,
    affordable: balances.has(a.program) ? balances.get(a.program) >= a.miles : null,
  }));
  // Lowest miles per date and cabin, for the calendar grid.
  const grid = {};
  for (const a of rows) {
    const day = (grid[a.date] ||= {});
    if (!day[a.cabin] || a.miles < day[a.cabin].miles) day[a.cabin] = { miles: a.miles, program: a.program, direct: a.direct, airlines: a.airlines };
  }
  const best = Object.fromEntries(AWARD_CABINS.map((c) => {
    const l = rows.filter((a) => a.cabin === c);
    return [c, l.length ? l.reduce((m, a) => (a.miles < m.miles ? a : m)) : null];
  }));
  return {
    query: { origin, destination, from, to, days, program, direct: Boolean(body.direct), includeDynamic: body.includeDynamic !== false, originAirport: airport(origin), destinationAirport: airport(destination) },
    count: rows.length,
    programs: [...new Set(rows.map((a) => a.program))].sort(),
    best,
    grid,
    rows: rows.sort((a, b) => a.date.localeCompare(b.date) || a.miles - b.miles).slice(0, 1500),
    usage: seatsAero.usage(),
    fetchedAt: new Date().toISOString(),
  };
}

// Flights behind one award, the airline's booking link, and the cash price for the same day.
async function milesTrip(body) {
  needAwards();
  const cabin = AWARD_CABINS.includes(body.cabin) ? body.cabin : null;
  let detail;
  try { detail = await seatsAero.trips(body.availabilityId, cabin); } catch (err) { throw milesError(err); }
  let cash = null;
  if (body.origin && body.destination && body.date && cabin) {
    try {
      const q = validQuery({ origin: body.origin, destination: body.destination, date: body.date, cabin, adults: 1 });
      const fares = await fetchFares(q);
      const ctx = await context(sanitizeWallet({}));
      const ranked = rankOffers(fares.offers, q, ctx);
      const priced = ranked.offers.filter((o) => o.eval?.stickerUsd != null);
      const cheapest = priced.reduce((m, o) => (m == null || o.eval.stickerUsd < m.eval.stickerUsd ? o : m), null);
      if (cheapest) cash = { usd: cheapest.eval.stickerUsd, airline: cheapest.airline?.name, source: cheapest.source, stops: cheapest.slices?.[0]?.stops ?? null };
    } catch { /* cash comparison is optional */ }
  }
  return { ...detail, cash };
}

const watchStore = createWatchStore({ dir: RUNTIME_DIR, search: (args) => seatsAero.search(args) });
const WATCH_EVERY_HOURS = Math.max(1, Number(process.env.MILES_WATCH_HOURS || 24));
async function runWatches() {
  if (!seatsAero.enabled) return 0;
  return watchStore.runDue(WATCH_EVERY_HOURS).catch((e) => { console.error('Miles Watch:', e.message); return 0; });
}

async function watchesRoute(req, url) {
  const id = url.pathname.split('/')[3] || '';
  const token = String(req.headers['x-wingwise-browser'] || '');
  const who = { id: /^[\w-]{16,64}$/.test(token) ? token : '', local: isLoopback(req) };
  const own = ({ owner, ...w }) => w;
  if (req.method === 'GET' && !id) return { watches: watchStore.list(who), everyHours: WATCH_EVERY_HOURS, connected: seatsAero.enabled, usage: seatsAero.usage() };
  if (req.method === 'POST' && !id) {
    needAwards();
    try { return { watch: own(await watchStore.add(await readJson(req), who)) }; } catch (err) { throw httpError(400, err.message); }
  }
  if (req.method === 'POST' && url.pathname.endsWith('/check')) { needAwards(); return { watch: own(await watchStore.checkNow(id, who)) }; }
  if (req.method === 'PATCH' && id) return { watch: own(watchStore.update(id, await readJson(req), who)) };
  if (req.method === 'DELETE' && id) { watchStore.remove(id, who); return { ok: true }; }
  throw httpError(404, 'Not found');
}

// ---------- destination (Wikipedia) ----------
const destinations = createDestinations({ fetchImpl: process.env.WIKIPEDIA_FETCH_BASE ? (url, o) => fetch(url.replace('https://en.wikipedia.org', process.env.WIKIPEDIA_FETCH_BASE), o) : undefined });
const cabinPhotos = createCabinPhotos({ fetchImpl: process.env.COMMONS_FETCH_BASE ? (url, o) => fetch(url.replace('https://commons.wikimedia.org', process.env.COMMONS_FETCH_BASE), o) : undefined });
async function cabinPics(url) {
  try { return await cabinPhotos.photos({ airline: url.searchParams.get('airline'), cabin: url.searchParams.get('cabin') }); }
  catch (err) { throw httpError(424, err.message); }
}
async function destination(code) {
  const a = airport(String(code || '').toUpperCase());
  if (!a) throw httpError(400, 'Unknown airport');
  try { return await destinations.about(a); } catch (err) { throw httpError(424, err.message); }
}

// ---------- Mr Wing: a message in, a checked search out ----------
const wingAi = createWingAi();
async function wing(body) {
  const text = String(body?.text || '').trim().slice(0, 500);
  if (!text) throw httpError(400, 'Type a message first');
  const today = /^\d{4}-\d{2}-\d{2}$/.test(body?.today || '') ? body.today : new Date().toISOString().slice(0, 10);
  const ctx = { airports: AIRPORTS, today };
  const trip = { ...emptyTrip(), ...cleanPatch(body?.trip, ctx) };
  const awaiting = ['origin', 'destination', 'date', 'return'].includes(body?.awaiting) ? body.awaiting : null;
  const own = readMessage(text, { trip, awaiting, ...ctx });
  const history = (Array.isArray(body?.history) ? body.history : []).slice(-8).map((h) => ({ me: h?.me === true, text: String(h?.text || '').slice(0, 300) }));
  const screen = String(body?.screen || '').slice(0, 4000);
  const ai = own.choices || own.intent === 'reset' ? null : await wingAi.read(text, { trip, awaiting, history, screen, ...ctx });
  if (!ai) return { ...own, by: null };
  // Figures he may repeat: what's on screen, what the traveller wrote, and his own earlier (checked) words.
  const seen = `${screen} ${text} ${history.map((h) => h.text).join(' ')}`;
  const safe = (v, max) => (typeof v === 'string' && v.trim() && grounded(v, seen) ? v.trim().slice(0, max) : '');
  const sayText = safe(ai.say, 600);
  const chips = (Array.isArray(ai.chips) ? ai.chips : []).map((c) => safe(c, 48)).filter(Boolean).slice(0, 3);
  const places = [...new Map((Array.isArray(ai.places) ? ai.places : []).filter((p) => airport(p?.code)).map((p) => [String(p.code).toUpperCase(), { code: String(p.code).toUpperCase(), why: safe(p.why, 80) || whyGo(String(p.code).toUpperCase()) }])).values()].slice(0, 4);
  const patch = cleanPatch(ai, ctx);
  const unknown = typeof ai.unknownPlace === 'string' && !patch.destination ? `I don’t cover ${ai.unknownPlace.slice(0, 40)} yet.` : '';
  const talkOnly = { patch, holdings: own.holdings, choices: null, note: unknown, by: ai.by, chips };
  if (ai.intent === 'suggest' && places.length) return { ...talkOnly, intent: 'suggest', say: sayText || 'Here are a few to look at.', places };
  if (ai.intent === 'answer' || ai.intent === 'unclear') {
    if (sayText) return { ...talkOnly, patch: {}, intent: 'answer', say: sayText };
    return ai.intent === 'answer' ? { ...talkOnly, patch: {}, intent: 'answer', say: 'I don’t have a figure for that on the page, so I won’t guess. Tell me the trip and I’ll look it up.' } : { ...own, by: null };
  }
  if (ai.intent === 'pick') return { ...talkOnly, patch: {}, intent: 'pick', pick: ['cheapest', 'fastest', 'best'].includes(ai.pick) ? ai.pick : Math.min(Math.max(Math.trunc(Number(ai.pick)) || 1, 1), 10) };
  if (ai.intent === 'suggest') return { ...own, by: null };
  const intents = ['search', 'place', 'explore', 'swap', 'book', 'hello', 'thanks', 'reset'];
  return { patch, intent: own.intent === 'wallet' ? 'wallet' : intents.includes(ai.intent) ? ai.intent : own.intent, holdings: own.holdings, choices: null, note: unknown || own.note.replace(/I don’t cover .* yet\./, '').trim(), by: ai.by, say: ['hello', 'thanks', 'book'].includes(ai.intent) ? sayText : '', chips };
}

const KINDS = { sabre: 'GDS', duffel: 'Airline API (NDC + GDS)', lastminute: 'Travel site', expedia: 'Travel site', visa: 'Card network', mastercard: 'Card network', seatsaero: 'Award seats and miles prices', fx: 'Exchange rates', wing: 'Understands and answers messages; never sets prices' };
const ALL_INTEGRATIONS = [
  { id: 'sabre', label: 'Sabre GDS', env: ['SABRE_CLIENT_ID', 'SABRE_CLIENT_SECRET'] },
  { id: 'duffel', label: 'Duffel', env: ['DUFFEL_TOKEN'] },
  { id: 'lastminute', label: 'lastminute.com', env: [] },
  { id: 'expedia', label: 'Expedia', env: [] },
  { id: 'visa', label: 'Visa Offers', env: ['VISA_USER_ID', 'VISA_PASSWORD', 'VISA_CERT_PATH | VISA_PFX_PATH'] },
  { id: 'mastercard', label: 'Mastercard Offers', env: ['MC_CONSUMER_KEY', 'MC_SIGNING_KEY_PATH'] },
  { id: 'seatsaero', label: 'Seats.aero', env: ['SEATS_AERO_API_KEY'] },
  { id: 'wing', label: 'Mr Wing’s AI', env: ['ANTHROPIC_API_KEY | OPENAI_API_KEY | GEMINI_API_KEY'] },
  { id: 'fx', label: 'European Central Bank rates', env: [] },
];
const fxProvider = {
  id: 'fx', mode: 'live', enabled: true,
  async ping() {
    const r = await fx.get();
    if (!r) throw new Error(fx.status().error || 'No rates');
    return { ok: true, detail: `Rates for ${r.date} from ${r.source}`, sample: ['EUR', 'GBP', 'LKR'].filter((c) => r.rates[c]).map((c) => `1 USD = ${r.rates[c]} ${c}`) };
  },
};

const wingProvider = {
  id: 'wing', mode: 'live',
  get enabled() { return wingProviders().length > 0; },
  ping: () => wingAi.ping({ airports: AIRPORTS, today: new Date().toISOString().slice(0, 10) }),
};

async function integrations() {
  const timed = async (fn) => {
    const t = Date.now();
    try { return { ...(await Promise.race([fn(), new Promise((_, r) => setTimeout(() => r(new Error('timed out')), 25000))])), ms: Date.now() - t }; }
    catch (err) { return { ok: false, error: err.message, ms: Date.now() - t }; }
  };
  return Promise.all(ALL_INTEGRATIONS.map(async (i) => {
    const p = providers.find((x) => x.id === i.id) || offerSources.find((x) => x.id === i.id) || (i.id === 'seatsaero' ? seatsAero : null) || (i.id === 'fx' ? fxProvider : null) || (i.id === 'wing' ? wingProvider : null);
    const base = { id: i.id, label: i.label, kind: KINDS[i.id], needs: i.env };
    if (!p || !p.enabled) return { ...base, configured: false, mode: null, ok: false };
    const check = p.fetchOffers
      ? await timed(async () => { const o = await p.fetchOffers(); return { ok: true, detail: `${o.length} offers returned`, sample: o.slice(0, 3).map((x) => x.title) }; })
      : await timed(() => p.ping());
    return { ...base, configured: true, mode: p.mode, ...check };
  }));
}

// ---------- keys from the website (Live connections -> Your keys) ----------
const KEY_NAMES = new Set([
  'DUFFEL_TOKEN', 'SABRE_CLIENT_ID', 'SABRE_CLIENT_SECRET', 'SABRE_PCC', 'SABRE_AUTH_MODE', 'SABRE_BASE_URL',
  'VISA_USER_ID', 'VISA_PASSWORD', 'VISA_CERT_PATH', 'VISA_KEY_PATH', 'VISA_CA_PATH', 'VISA_PFX_PATH', 'VISA_PFX_PASSPHRASE', 'VISA_BASE_URL',
  'MC_CONSUMER_KEY', 'MC_SIGNING_KEY_PATH', 'MC_OFFERS_PATH', 'MC_BASE_URL',
  'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'GEMINI_API_KEY', 'GEMINI_MODEL',
  'SEATS_AERO_API_KEY', 'ENABLE_LASTMINUTE', 'ENABLE_EXPEDIA',
]);
const PATH_KEYS = ['VISA_CERT_PATH', 'VISA_KEY_PATH', 'VISA_CA_PATH', 'VISA_PFX_PATH', 'MC_SIGNING_KEY_PATH'];
// Serverless hosts (Vercel) only allow writing to /tmp.
const KEYS_DIR = process.env.KEYS_DIR || (process.env.VERCEL ? '/tmp/wingwise-keys' : path.join(ROOT, 'keys'));
// Certificates can also be given as base64 text in host settings, e.g. VISA_CERT_B64 for VISA_CERT_PATH.
// Hosts without file uploads (Vercel, Hugging Face) keep them this way across restarts.
let certsFromEnv = 0;
for (const k of PATH_KEYS) {
  const b64 = process.env[k.replace(/_PATH$/, '_B64')];
  if (!b64 || process.env[k]) continue;
  try {
    mkdirSync(KEYS_DIR, { recursive: true });
    const file = path.join(KEYS_DIR, k.toLowerCase().replace(/_path$/, '') + (k === 'VISA_PFX_PATH' ? '.p12' : '.pem'));
    writeFileSync(file, Buffer.from(b64.replace(/\s+/g, ''), 'base64'), { mode: 0o600 });
    process.env[k] = file;
    certsFromEnv += 1;
  } catch (e) { console.error(`Could not write ${k}: ${e.message}`); }
}
if (certsFromEnv) configureConnections();
const attempts = new Map();

function parseKeysText(text) {
  const out = {};
  for (const line of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    const key = m[1].toUpperCase();
    if (KEY_NAMES.has(key)) out[key] = m[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function isLoopback(req) {
  // When shared through a public tunnel, every visitor looks local, so never trust the address.
  if (process.env.PUBLIC_SHARE === '1') return false;
  const a = req.socket.remoteAddress || '';
  // Anything that came through a proxy or Cloudflare tunnel is a remote visitor, whatever the socket says.
  const h = req.headers;
  if (h['x-forwarded-for'] || h['cf-connecting-ip'] || h['cf-ray'] || h['x-real-ip'] || h.forwarded) return false;
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function adminAllowed(req, password) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return isLoopback(req); // no password set: only from this computer
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now();
  const rec = attempts.get(ip) || { n: 0, since: now };
  if (now - rec.since > 15 * 60 * 1000) { rec.n = 0; rec.since = now; }
  if (rec.n >= 10) throw httpError(429, 'Too many attempts. Try again in 15 minutes.');
  const h = (v) => createHash('sha256').update(String(v || '')).digest();
  const ok = timingSafeEqual(h(password), h(expected));
  if (!ok) { rec.n += 1; attempts.set(ip, rec); }
  return ok;
}

async function saveKeys(req, body) {
  if (!adminAllowed(req, body.password)) throw httpError(403, process.env.ADMIN_PASSWORD ? 'Wrong admin password.' : 'Set ADMIN_PASSWORD on the server to add keys from the website.');
  const keys = parseKeysText(body.keysText);
  const saved = [];
  // Certificate / key files, saved into the private keys folder.
  for (const f of (Array.isArray(body.files) ? body.files : []).slice(0, 6)) {
    const name = path.basename(String(f.name || ''));
    if (!/^[\w.-]{1,80}\.(pem|crt|cer|key|p12|pfx)$/i.test(name)) throw httpError(400, `Not a certificate or key file: ${name}`);
    const buf = Buffer.from(String(f.contentBase64 || ''), 'base64');
    if (!buf.length || buf.length > 64 * 1024) throw httpError(400, `File too large or empty: ${name}`);
    mkdirSync(KEYS_DIR, { recursive: true });
    writeFileSync(path.join(KEYS_DIR, name), buf, { mode: 0o600 });
    saved.push(name);
  }
  if (!Object.keys(keys).length && !saved.length) throw httpError(400, 'No keys found. Use lines like DUFFEL_TOKEN=duffel_test_...');
  for (const [k, v] of Object.entries(keys)) {
    if (v === '') { delete process.env[k]; continue; }
    // "keys/visa-cert.pem" or just "visa-cert.pem" both point into the private keys folder.
    process.env[k] = PATH_KEYS.includes(k) ? path.join(KEYS_DIR, path.basename(v)) : v;
  }
  // Keep them for the next restart (best effort: some hosts have read-only or temporary disks).
  try {
    const lines = [...KEY_NAMES].filter((k) => process.env[k]).map((k) => `${k}=${PATH_KEYS.includes(k) ? `keys/${path.basename(process.env[k])}` : process.env[k]}`);
    writeFileSync(path.join(ROOT, 'keys.txt'), `# Saved by Wingwise ${new Date().toISOString()}\n${lines.join('\n')}\n`, { mode: 0o600 });
  } catch { /* not fatal */ }
  configureConnections();
  return { ok: true, keysApplied: Object.keys(keys).filter((k) => keys[k] !== ''), filesSaved: saved, items: await integrations() };
}

// ---------- booking ----------
async function book(body) {
  const hit = offerCache.get(String(body.offerId || ''));
  if (!hit) throw httpError(410, 'This fare has expired. Please search again.');
  const { offer } = hit;
  const p = body.passenger || {};
  for (const f of ['givenName', 'familyName', 'email', 'bornOn', 'phone']) {
    if (!p[f]) throw httpError(400, `Missing passenger field: ${f}`);
  }
  if (offer.source === 'duffel') {
    const duffel = providers.find((x) => x.id === 'duffel');
    const res = await duffel.book({ providerOfferId: offer.providerOfferId, passenger: p });
    return { status: 'confirmed', source: 'duffel', ...res, offer };
  }
  if (offer.source === 'sample') {
    const res = await sample.book({ offer });
    return { status: 'confirmed', source: 'sample', ...res, offer };
  }
  return { status: 'handoff', source: offer.source, bookingUrl: offer.bookingUrl, offer };
}

// ---------- http ----------
function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : headers['Content-Type'] || 'text/plain',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 64 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw httpError(413, 'Request too large');
    chunks.push(c);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw httpError(400, 'Invalid JSON');
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

async function serveStatic(req, res, urlPath) {
  const pub = path.join(ROOT, 'public');
  let file = path.normalize(path.join(pub, decodeURIComponent(urlPath)));
  if (!file.startsWith(pub)) return send(res, 403, 'Forbidden');
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(pub, 'index.html'); // single-page app fallback
  }
  const data = await readFile(file);
  send(res, 200, data, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('User-agent: *\nDisallow: /api/admin/\n'); }
    if (url.pathname === '/api/health') return send(res, 200, { ok: true });
    if (url.pathname === '/api/config' && req.method === 'GET') {
      return send(res, 200, {
        providers: providers.map((p) => ({ id: p.id, label: p.label, mode: p.mode, enabled: p.enabled })),
        awards: { id: 'seatsaero', label: 'Seats.aero', enabled: seatsAero.enabled },
        wing: { ai: wingProviders()[0]?.label || null },
        forceSample: FORCE_SAMPLE,
        airports: AIRPORTS,
      });
    }
    if (url.pathname === '/api/admin/status') return send(res, 200, { passwordRequired: Boolean(process.env.ADMIN_PASSWORD), localOnly: !process.env.ADMIN_PASSWORD, canUseHere: Boolean(process.env.ADMIN_PASSWORD) || isLoopback(req) });
    if (url.pathname === '/api/admin/keys' && req.method === 'POST') return send(res, 200, await saveKeys(req, await readJson(req, 600 * 1024)));
    if (url.pathname === '/api/integrations') return send(res, 200, { checkedAt: new Date().toISOString(), items: await integrations() });
    if (url.pathname === '/api/offers') return send(res, 200, await offersHub.get({ force: url.searchParams.get('refresh') === '1' }));
    if (url.pathname === '/api/airports') return send(res, 200, searchAirports(url.searchParams.get('q')));
    if (url.pathname === '/api/search' && req.method === 'POST') return send(res, 200, await search(await readJson(req)));
    if (url.pathname === '/api/cabins' && req.method === 'POST') return send(res, 200, await cabins(await readJson(req)));
    if (url.pathname === '/api/calendar' && req.method === 'POST') return send(res, 200, await calendar(await readJson(req)));
    if (url.pathname === '/api/upgrades' && req.method === 'POST') return send(res, 200, await upgrades(await readJson(req)));
    if (url.pathname === '/api/cabin-photos' && req.method === 'GET') return send(res, 200, await cabinPics(url));
    if (url.pathname === '/api/wing' && req.method === 'POST') return send(res, 200, await wing(await readJson(req, 32 * 1024)));
    if (url.pathname === '/api/scenes' && req.method === 'GET') return send(res, 200, { places: await destinations.scenes(AIRPORTS) });
    if (url.pathname === '/api/destination' && req.method === 'GET') return send(res, 200, await destination(url.searchParams.get('code')));
    if (url.pathname === '/api/oneways' && req.method === 'POST') return send(res, 200, await oneWays(await readJson(req)));
    if (url.pathname === '/api/from-prices' && req.method === 'POST') return send(res, 200, await fromPrices(await readJson(req)));
    if (url.pathname === '/api/splits' && req.method === 'POST') return send(res, 200, await splits(await readJson(req)));
    if (url.pathname === '/api/miles' && req.method === 'POST') return send(res, 200, await miles(await readJson(req)));
    if (url.pathname === '/api/miles/trip' && req.method === 'POST') return send(res, 200, await milesTrip(await readJson(req)));
    if (url.pathname === '/api/watches' || url.pathname.startsWith('/api/watches/')) return send(res, 200, await watchesRoute(req, url));
    if (url.pathname === '/api/book' && req.method === 'POST') return send(res, 200, await book(await readJson(req)));
    if (DEBUG && url.pathname === '/api/debug/raw') {
      return send(res, 200, Object.fromEntries(providers.map((p) => [p.id, p.lastRaw ?? null])));
    }
    if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    return send(res, status, { error: status >= 500 && !err.message?.startsWith('Duffel') ? 'Something went wrong. Please try again.' : err.message });
  }
});

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const fallback = () => console.log(`  Open ${url} in your browser.`);
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', fallback); // e.g. no xdg-open on a server
    child.unref();
  } catch { fallback(); }
}

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const key = m[1].toUpperCase();
    const value = m[2].replace(/^["']|["']$/g, '').trim();
    if (value !== '' && process.env[key] === undefined) process.env[key] = value;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Miles Watch: check due watches shortly after start, then every hour.
  setTimeout(runWatches, 20000).unref();
  setInterval(runWatches, 3600e3).unref();
  server.listen(PORT, () => {
    const live = providers.filter((p) => p.enabled).map((p) => `${p.label} (${p.mode})`).join(', ') || 'none';
    console.log(`\n  ✈  Wingwise prototype on http://localhost:${PORT}`);
    console.log(`     Sources: ${FORCE_SAMPLE ? 'sample fares only (DEMO_MODE=sample)' : live}`);
    console.log(`     Award seats: ${seatsAero.enabled ? 'Seats.aero connected' : 'not connected (add SEATS_AERO_API_KEY)'}`);
    if (wingProviders().length) wingProvider.ping().then((r) => console.log(`     Mr Wing: ${r.ok ? r.detail : `AI not working. ${r.error}`}`));
    else console.log('     Mr Wing: using his own rules (no AI key)');
    if (!process.env.DUFFEL_TOKEN) console.log('     Tip: add DUFFEL_TOKEN=duffel_test_... to keys.txt to enable the Duffel sandbox.');
    console.log('\n     Keep this window open while you use Wingwise. Close it to stop.\n');
    if (process.env.OPEN_BROWSER === '1') openBrowser(`http://localhost:${PORT}`);
  });
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  Port ${PORT} is already in use. Wingwise may already be running: open http://localhost:${PORT}`);
      console.error('  Or set PORT=3001 in keys.txt and start again.\n');
      if (process.env.OPEN_BROWSER === '1') openBrowser(`http://localhost:${PORT}`);
    } else console.error(err);
  });
}

export { server, miles, milesTrip, watchStore, runWatches, oneWays, search, cabins, calendar, upgrades, book, validQuery, integrations, parseKeysText };
