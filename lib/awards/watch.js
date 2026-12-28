// Miles Watch: saved award searches that Wingwise re-checks every day.
// Each check stores the lowest real miles price Seats.aero returned, so you can see
// a price history and get an alert when it falls (e.g. 800,000 -> 25,000 miles).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const CABINS = ['economy', 'premium_economy', 'business', 'first'];
const IATA = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_WATCHES = 25; // per browser
const MAX_TOTAL = 200; // across everyone, so daily checks stay inside the Seats.aero allowance
const MAX_HISTORY = 120;

export function cleanWatch(input = {}) {
  const origin = String(input.origin || '').toUpperCase();
  const destination = String(input.destination || '').toUpperCase();
  if (!IATA.test(origin) || !IATA.test(destination) || origin === destination) throw new Error('Pick two different airports.');
  const from = String(input.from || '');
  const to = String(input.to || from);
  if (!DATE.test(from) || !DATE.test(to) || to < from) throw new Error('Pick a valid date range.');
  const span = (Date.parse(to) - Date.parse(from)) / 864e5;
  if (span > 365) throw new Error('A watch can cover up to a year.');
  const cabin = CABINS.includes(input.cabin) ? input.cabin : 'any';
  const program = /^[a-z]{2,20}$/.test(String(input.program || '')) ? String(input.program) : '';
  const target = Number(input.targetMiles);
  return {
    origin, destination, from, to, cabin, program,
    direct: Boolean(input.direct),
    includeDynamic: input.includeDynamic !== false,
    targetMiles: Number.isFinite(target) && target > 0 ? Math.round(target) : null,
    label: String(input.label || '').replace(/[<>]/g, '').slice(0, 80),
  };
}

// Lowest matching award in a Seats.aero result list.
export function lowestFor(awards, w) {
  const hits = awards.filter((a) => (w.cabin === 'any' || a.cabin === w.cabin) && (!w.direct || a.direct) && (!w.program || a.program === w.program));
  if (!hits.length) return null;
  const best = hits.reduce((m, a) => (a.miles < m.miles ? a : m));
  const byDate = new Map();
  for (const a of hits) if (!byDate.has(a.date) || a.miles < byDate.get(a.date)) byDate.set(a.date, a.miles);
  return {
    miles: best.miles, date: best.date, program: best.program, airlines: best.airlines, cabin: best.cabin,
    direct: best.direct, taxes: best.taxes, seats: best.seats, options: hits.length,
    cheapestDates: [...byDate].sort((x, y) => x[1] - y[1]).slice(0, 5).map(([date, miles]) => ({ date, miles })),
  };
}

// Decide whether a new check deserves an alert.
export function alertFor(watch, prev, now) {
  if (!now) return null;
  if (watch.targetMiles && now.miles <= watch.targetMiles && (!prev || prev.miles > watch.targetMiles)) {
    return { kind: 'target', text: `${now.miles.toLocaleString('en-US')} miles is at or below your target of ${watch.targetMiles.toLocaleString('en-US')}.` };
  }
  if (prev && now.miles <= prev.miles * 0.8) {
    const pct = Math.round((1 - now.miles / prev.miles) * 100);
    return { kind: 'drop', text: `Down ${pct}%: ${prev.miles.toLocaleString('en-US')} to ${now.miles.toLocaleString('en-US')} miles.` };
  }
  return null;
}

export function createWatchStore({ dir, search, now = () => new Date() }) {
  const file = path.join(dir, 'miles-watches.json');
  let watches = [];
  try { if (existsSync(file)) watches = JSON.parse(readFileSync(file, 'utf8')).watches || []; } catch { watches = []; }
  const save = () => {
    try { mkdirSync(dir, { recursive: true }); writeFileSync(file, JSON.stringify({ watches }, null, 1)); } catch { /* read-only host: keep in memory */ }
  };
  // Each watch belongs to the browser that made it. `who` is { id, local }: watches saved before
  // this existed have no owner and are shown only on the computer Wingwise runs on.
  const mine = (w, who) => !who || (w.owner ? w.owner === who.id : who.local);
  const find = (id, who) => watches.find((w) => w.id === id && mine(w, who));

  async function check(w) {
    const at = now().toISOString();
    // Dates already in the past are skipped; a watch never searches backwards.
    const today = at.slice(0, 10);
    const from = w.from < today ? today : w.from;
    if (w.to < today) {
      w.lastError = 'All dates in this watch have passed.';
      w.lastCheckedAt = at;
      save();
      return w;
    }
    try {
      const awards = await search({ origin: w.origin, destination: w.destination, start: from, end: w.to, direct: w.direct, programs: w.program ? [w.program] : [], includeDynamic: w.includeDynamic });
      const low = lowestFor(awards, w);
      const prev = [...w.history].reverse().find((h) => h.miles != null) || null;
      const entry = { at, ...(low || { miles: null, options: 0 }) };
      w.history.push(entry);
      if (w.history.length > MAX_HISTORY) w.history = w.history.slice(-MAX_HISTORY);
      const alert = alertFor(w, prev, low);
      if (alert) w.alerts.unshift({ at, ...alert, seen: false });
      w.alerts = w.alerts.slice(0, 20);
      w.lastError = null;
    } catch (err) {
      w.lastError = String(err.message || err).slice(0, 200);
    }
    w.lastCheckedAt = at;
    save();
    return w;
  }

  return {
    list: (who) => watches.filter((w) => mine(w, who)).map(({ owner, ...w }) => w),
    get: find,
    async add(input, who) {
      if (watches.length >= MAX_TOTAL) throw new Error('Miles Watch is full right now. Try again later.');
      if (watches.filter((w) => mine(w, who)).length >= MAX_WATCHES) throw new Error(`You can keep up to ${MAX_WATCHES} watches. Remove one first.`);
      const w = { id: randomUUID(), createdAt: now().toISOString(), ...(who?.id ? { owner: who.id } : {}), ...cleanWatch(input), history: [], alerts: [], lastCheckedAt: null, lastError: null };
      watches.push(w);
      save();
      return check(w);
    },
    async checkNow(id, who) {
      const w = find(id, who);
      if (!w) throw new Error('Watch not found.');
      return check(w);
    },
    update(id, patch, who) {
      const w = find(id, who);
      if (!w) throw new Error('Watch not found.');
      if ('targetMiles' in patch) { const t = Number(patch.targetMiles); w.targetMiles = Number.isFinite(t) && t > 0 ? Math.round(t) : null; }
      if (patch.markSeen) w.alerts.forEach((a) => { a.seen = true; });
      save();
      return w;
    },
    remove(id, who) {
      const w = find(id, who);
      watches = watches.filter((x) => x !== w);
      if (!w) throw new Error('Watch not found.');
      save();
    },
    // Re-check every watch whose last check is older than `everyHours`.
    async runDue(everyHours = 24) {
      const due = watches.filter((w) => !w.lastCheckedAt || now() - new Date(w.lastCheckedAt) >= everyHours * 3600e3);
      for (const w of due) await check(w); // one at a time: kind to the 1,000 calls/day limit
      return due.length;
    },
  };
}
