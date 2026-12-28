// "Would stopping on the way be cheaper?"
// Prices the trip as two separate tickets through a city on the route, and compares that with
// ordinary single tickets (direct, and with stops). Every price is a real search of the same sources.
import { airport, distanceKm } from './airports.js';

// Big connecting airports. A stop only makes sense where many airlines meet.
const HUBS = ['DUB', 'KEF', 'LHR', 'AMS', 'CDG', 'FRA', 'MUC', 'ZRH', 'MAD', 'BCN', 'LIS', 'FCO', 'ATH', 'IST', 'DXB', 'AUH', 'DOH', 'CAI', 'NBO', 'JNB',
  'DEL', 'BOM', 'CMB', 'SIN', 'KUL', 'BKK', 'HKG', 'PVG', 'ICN', 'HND', 'KIX', 'SYD', 'MEL', 'AKL', 'HNL',
  'JFK', 'BOS', 'IAD', 'ATL', 'MIA', 'ORD', 'DFW', 'DEN', 'LAX', 'SFO', 'SEA', 'YYZ', 'YUL', 'YVR', 'MEX', 'BOG', 'LIM', 'GRU', 'EZE'];
export const MIN_WAIT = 180;       // minutes between separate tickets: collect bags, check in again
export const MAX_WAIT = 12 * 60;   // longer than this isn't a fair swap for a direct flight
const MIN_ROUTE_KM = 1500, MIN_LEG_KM = 350, MAX_DETOUR = 1.25;

export function pickHubs(origin, destination, max = 4) {
  const a = airport(origin), b = airport(destination);
  const direct = distanceKm(a, b);
  if (!direct || direct < MIN_ROUTE_KM) return [];
  const list = HUBS.map((code) => {
    const h = airport(code), d1 = distanceKm(a, h), d2 = distanceKm(h, b);
    return { code, h, d1, d2, detour: (d1 + d2) / direct };
  }).filter((x) => x.d1 >= MIN_LEG_KM && x.d2 >= MIN_LEG_KM && x.detour <= MAX_DETOUR).sort((x, y) => x.detour - y.detour);
  const out = []; // spread them along the route rather than taking four neighbours
  for (const x of list) if (out.length < max && out.every((o) => distanceKm(o.h, x.h) > 450)) out.push(x);
  return out.map((x) => x.code);
}

const mins = (from, to) => (Date.parse(`${String(to).slice(0, 16)}Z`) - Date.parse(`${String(from).slice(0, 16)}Z`)) / 6e4; // both are local time at the same airport
const day = (s) => String(s || '').slice(0, 10);
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
const cheapestFirst = (l) => [...l].sort((x, y) => x.eval.stickerUsd - y.eval.stickerUsd);
const okWait = (m) => m >= MIN_WAIT && m <= MAX_WAIT;

// The day most of the cheap first flights let you travel on.
export function onwardDate(offers, slice = 0) {
  const votes = new Map();
  for (const o of cheapestFirst(offers).slice(0, 8)) {
    const at = o.slices?.[slice]?.arriveAt;
    if (!at) continue;
    const late = Number(String(at).slice(11, 13)) >= 19; // no sensible onward flight that night
    const d = late ? nextDay(day(at)) : day(at);
    votes.set(d, (votes.get(d) || 0) + 1);
  }
  return [...votes].sort((x, y) => y[1] - x[1])[0]?.[0] || null;
}

// Cheapest pair of tickets whose connections work at the same airport, in both directions.
export function pairUp(first, second, { hub, isReturn }) {
  let best = null;
  const a = cheapestFirst(first).slice(0, 25), b = cheapestFirst(second).slice(0, 25);
  for (const x of a) for (const y of b) {
    const usd = x.eval.stickerUsd + y.eval.stickerUsd;
    if (best && usd >= best.usd) break;
    const [x1, x2] = x.slices || [], [y1, y2] = y.slices || [];
    if (!x1?.arriveAt || !y1?.departAt || x1.destination !== hub || y1.origin !== hub) continue;
    const waitOut = mins(x1.arriveAt, y1.departAt);
    if (!okWait(waitOut)) continue;
    let waitBack = null;
    if (isReturn) {
      if (!x2?.departAt || !y2?.arriveAt || y2.destination !== hub || x2.origin !== hub) continue;
      waitBack = mins(y2.arriveAt, x2.departAt);
      if (!okWait(waitBack)) continue;
    }
    best = { usd, first: x, second: y, waitOut, waitBack };
  }
  return best;
}

// fares(q) -> ranked offers with eval.stickerUsd in USD for all travellers.
export async function findSplits(q, fares, { maxHubs = 4 } = {}) {
  const isReturn = Boolean(q.returnDate);
  const hubs = pickHubs(q.origin, q.destination, maxHubs);
  const whole = await fares(q);
  const top = cheapestFirst(whole);
  const stopsOf = (o) => Math.max(...(o.slices || []).map((s) => s.stops ?? 9));
  const brief = (o) => o && { id: o.id, usd: o.eval.stickerUsd, airline: o.airline?.name || null, source: o.source, stops: stopsOf(o), departAt: o.slices?.[0]?.departAt };
  const tried = [];
  const found = (await Promise.all(hubs.map(async (hub) => {
    try {
      const leg1 = { ...q, destination: hub };
      let first = await fares(leg1);
      const on = onwardDate(first);
      if (!on || (isReturn && on > q.returnDate)) return null;
      const leg2 = { ...q, origin: hub, date: on };
      const second = await fares(leg2);
      tried.push(hub);
      let q1 = leg1, pair = pairUp(first, second, { hub, isReturn });
      if (isReturn) {
        // Coming home can reach the stop too late for a flight the same day: try leaving it the day after.
        const home = onwardDate(second, 1);
        if (home && home !== q.returnDate) {
          const later = { ...leg1, returnDate: home };
          const alt = pairUp(await fares(later), second, { hub, isReturn });
          if (alt && (!pair || alt.usd < pair.usd)) { pair = alt; q1 = later; }
        }
      }
      if (!pair) return null;
      const ticket = (o, leg) => ({ ...brief(o), query: { origin: leg.origin, destination: leg.destination, date: leg.date, returnDate: leg.returnDate, adults: leg.adults, cabin: leg.cabin }, slices: o.slices.map((s) => ({ origin: s.origin, destination: s.destination, departAt: s.departAt, arriveAt: s.arriveAt, stops: s.stops })) });
      return { hub, city: airport(hub).city, country: airport(hub).country, usd: Math.round(pair.usd * 100) / 100, waitOut: pair.waitOut, waitBack: pair.waitBack, tickets: [ticket(pair.first, q1), ticket(pair.second, leg2)] };
    } catch { return null; } // one stop failing must not hide the others
  }))).filter(Boolean).sort((x, y) => x.usd - y.usd);
  const single = brief(top[0]) || null;
  const direct = brief(top.find((o) => stopsOf(o) === 0)) || null;
  const withStops = brief(top.find((o) => stopsOf(o) > 0)) || null;
  const split = found[0] || null;
  const r = (n) => Math.round(n * 100) / 100;
  return {
    direct, withStops, split, others: found.slice(1, 3).map((x) => ({ hub: x.hub, city: x.city, usd: x.usd })),
    tried: hubs.filter((h) => tried.includes(h)).map((h) => airport(h).city),
    // What each choice saves against the cheapest direct flight, and a split against any single ticket.
    stopsSave: direct && withStops ? r(direct.usd - withStops.usd) : null,
    splitSave: single && split ? r(single.usd - split.usd) : null,
    splitSaveOnDirect: direct && split ? r(direct.usd - split.usd) : null,
  };
}
