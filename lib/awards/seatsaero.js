// Seats.aero Partner API: real award-seat availability and mileage prices.
// GET https://seats.aero/partnerapi/search  (header: Partner-Authorization)
// Docs: https://developers.seats.aero/reference/cached-search
//
// Field names follow Seats.aero's availability objects (Y/W/J/F = economy, premium,
// business, first). Run `npm run probe:awards` with your key to confirm them.

const CABINS = { Y: 'economy', W: 'premium_economy', J: 'business', F: 'first' };

const num = (v) => {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Taxes come in minor units (cents) with TaxesCurrency.
function taxes(item, letter) {
  const raw = num(item[`${letter}TotalTaxes`]);
  if (raw == null) return null;
  const cur = item.TaxesCurrency || 'USD';
  const zeroDecimal = ['JPY', 'KRW'].includes(cur);
  return { amount: zeroDecimal ? raw : raw / 100, currency: cur };
}

export function normalizeAwards(json) {
  const items = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : [];
  const out = [];
  for (const it of items) {
    for (const [letter, cabin] of Object.entries(CABINS)) {
      if (!it[`${letter}Available`]) continue;
      const miles = num(it[`${letter}MileageCost`]);
      if (!miles) continue;
      out.push({
        id: `${it.ID || it.id || ''}:${letter}`,
        availabilityId: it.ID || it.id || null,
        date: String(it.Date || it.ParsedDate || '').slice(0, 10),
        origin: it.Route?.OriginAirport || null,
        destination: it.Route?.DestinationAirport || null,
        program: it.Source || it.Route?.Source || null,
        cabin,
        miles,
        taxes: taxes(it, letter),
        seats: num(it[`${letter}RemainingSeats`]),
        airlines: String(it[`${letter}Airlines`] || '').split(/[,\s]+/).filter(Boolean),
        direct: Boolean(it[`${letter}Direct`]),
        seenAt: it.ComputedLastSeen || it.UpdatedAt || null,
      });
    }
  }
  return out;
}

// Trip details for one availability: flights, times, aircraft and the airline booking link.
export function normalizeTrips(json, cabin) {
  const trips = Array.isArray(json?.data) ? json.data : [];
  const links = (Array.isArray(json?.booking_links) ? json.booking_links : [])
    .filter((l) => /^https:\/\//.test(String(l?.link || '')))
    .map((l) => ({ label: String(l.label || 'Book').slice(0, 60), url: String(l.link), primary: Boolean(l.primary) }));
  const out = trips
    .filter((t) => !cabin || !t.Cabin || String(t.Cabin).toLowerCase().replace(/\s+/g, '_') === cabin)
    .map((t) => ({
      id: t.ID || null,
      cabin: String(t.Cabin || cabin || '').toLowerCase(),
      miles: num(t.MileageCost),
      taxes: num(t.TotalTaxes) != null ? { amount: ['JPY', 'KRW'].includes(t.TaxesCurrency) ? num(t.TotalTaxes) : num(t.TotalTaxes) / 100, currency: t.TaxesCurrency || 'USD' } : null,
      seats: num(t.RemainingSeats),
      stops: Number.isFinite(Number(t.Stops)) ? Number(t.Stops) : null,
      durationMin: num(t.TotalDuration),
      carriers: String(t.Carriers || '').split(/[,\s]+/).filter(Boolean),
      flightNumbers: String(t.FlightNumbers || '').split(/[,\s]+/).filter(Boolean),
      departAt: t.DepartsAt || null,
      arriveAt: t.ArrivesAt || null,
      segments: (Array.isArray(t.AvailabilitySegments) ? t.AvailabilitySegments : []).map((g) => ({
        flight: g.FlightNumber || null,
        from: g.OriginAirport || null,
        to: g.DestinationAirport || null,
        departAt: g.DepartsAt || null,
        arriveAt: g.ArrivesAt || null,
        aircraft: g.AircraftName || g.AircraftCode || null,
        fareClass: g.FareClass || null,
        cabin: g.Cabin || null,
      })),
    }))
    .sort((a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity));
  return { trips: out, bookingLinks: links };
}

export function createSeatsAero({ apiKey, baseUrl = 'https://seats.aero/partnerapi', fetchImpl = (...a) => fetch(...a) }) {
  const cache = new Map();
  let callsToday = { day: '', n: 0 };
  const count = () => {
    const day = new Date().toISOString().slice(0, 10);
    if (callsToday.day !== day) callsToday = { day, n: 0 };
    callsToday.n += 1;
  };
  async function get(path) {
    count();
    const res = await fetchImpl(`${baseUrl}${path}`, { headers: { 'Partner-Authorization': apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`Seats.aero HTTP ${res.status}: ${text.slice(0, 160)}`);
    return JSON.parse(text);
  }
  return {
    id: 'seatsaero',
    label: 'Seats.aero',
    mode: 'live',
    enabled: Boolean(apiKey),
    usage: () => ({ ...callsToday, limit: 1000 }),
    // Cached award availability for a route and a date range (Seats.aero Pro allows up to a year ahead).
    async search({ origin, destination, start, end, direct = false, programs = [], includeDynamic = false, maxPages = 3 }) {
      const key = JSON.stringify([origin, destination, start, end, direct, programs, includeDynamic]);
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < 15 * 60 * 1000) return hit.awards;
      const params = new URLSearchParams({ origin_airport: origin, destination_airport: destination, start_date: start, end_date: end || start, take: '1000', order_by: 'lowest_mileage' });
      if (direct) params.set('only_direct_flights', 'true');
      if (programs.length) params.set('sources', programs.join(','));
      if (includeDynamic) params.set('include_filtered', 'true');
      let awards = [];
      let cursor = null, skip = 0;
      for (let page = 0; page < maxPages; page++) {
        if (cursor) { params.set('cursor', String(cursor)); params.set('skip', String(skip)); }
        const json = await get(`/search?${params}`);
        const rows = Array.isArray(json?.data) ? json.data : [];
        awards = awards.concat(normalizeAwards(json));
        skip += rows.length;
        cursor = json?.cursor ?? null;
        if (!json?.hasMore || !cursor || !rows.length) break;
      }
      cache.set(key, { at: Date.now(), awards });
      return awards;
    },
    async trips(availabilityId, cabin) {
      if (!/^[\w-]{4,80}$/.test(String(availabilityId || ''))) throw new Error('Unknown award seat.');
      return normalizeTrips(await get(`/trips/${encodeURIComponent(availabilityId)}`), cabin);
    },
    async ping() {
      const d = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
      const awards = await this.search({ origin: 'LHR', destination: 'JFK', start: d, end: d });
      return { ok: true, detail: `${awards.length} award seats found (LHR to JFK, ${d})`, sample: awards.slice(0, 3).map((a) => `${a.program} ${a.cabin} ${a.miles.toLocaleString('en-US')} miles`) };
    },
  };
}
