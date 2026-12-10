// Shows the raw Seats.aero response for one route/day so field names can be confirmed.
// Usage: SEATS_AERO_API_KEY=... npm run probe:awards -- LHR JFK 2026-12-21
import { normalizeAwards } from '../lib/awards/seatsaero.js';

const [origin = 'LHR', destination = 'JFK', date = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10)] = process.argv.slice(2);
const key = process.env.SEATS_AERO_API_KEY;
if (!key) { console.log('Set SEATS_AERO_API_KEY first (Seats.aero Pro -> Settings -> API).'); process.exit(1); }
const params = new URLSearchParams({ origin_airport: origin, destination_airport: destination, start_date: date, end_date: date, take: '10' });
const res = await fetch(`https://seats.aero/partnerapi/search?${params}`, { headers: { 'Partner-Authorization': key, Accept: 'application/json' } });
const json = await res.json().catch(() => ({}));
console.log('HTTP', res.status);
console.log('First raw item:', JSON.stringify(json.data?.[0] ?? json, null, 2).slice(0, 3000));
console.log('Normalized:', normalizeAwards(json).slice(0, 5));
