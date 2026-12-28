// Sample fares, used only when no live source answers (e.g. offline demo).
// Every offer is tagged source "sample" and the UI labels it clearly.

import { airport, distanceKm } from '../airports.js';

const CARRIERS = [
  ['Emirates', 'EK'], ['Qatar Airways', 'QR'], ['Singapore Airlines', 'SQ'], ['Turkish Airlines', 'TK'],
  ['British Airways', 'BA'], ['Lufthansa', 'LH'], ['Etihad Airways', 'EY'], ['SriLankan Airlines', 'UL'],
  ['Air France', 'AF'], ['KLM', 'KL'], ['Delta Air Lines', 'DL'], ['United Airlines', 'UA'],
];

// Small deterministic PRNG so the same search shows the same sample fares.
function rng(seedStr) {
  let h = 2166136261;
  for (const c of seedStr) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function sampleOffers(q) {
  const a = airport(q.origin);
  const b = airport(q.destination);
  const km = distanceKm(a, b) || 3000;
  const rand = rng(`${q.origin}${q.destination}${q.date}${q.cabin}`);
  const cabinMult = { economy: 1, premium_economy: 1.7, business: 3.6, first: 6 }[q.cabin || 'economy'] || 1;
  const base = (60 + km * 0.085) * cabinMult * (q.returnDate ? 1.8 : 1);
  const offers = [];
  // Arrival times are local: a rough clock difference from longitude is enough for a sample.
  const shift = (Math.round(b.lon / 15) - Math.round(a.lon / 15)) * 60000 * 60;
  for (let i = 0; i < 9; i++) {
    const [name, code] = CARRIERS[Math.floor(rand() * CARRIERS.length)];
    const stops = km > 6000 ? (rand() < 0.4 ? 0 : 1) : rand() < 0.65 ? 0 : 1;
    const flyMin = Math.round(km / 13.5 + 40 + stops * (70 + rand() * 160));
    const depH = 6 + Math.floor(rand() * 16);
    const depM = [0, 15, 25, 40, 55][Math.floor(rand() * 5)];
    const dep = new Date(`${q.date}T${String(depH).padStart(2, '0')}:${String(depM).padStart(2, '0')}:00`);
    const arr = new Date(dep.getTime() + flyMin * 60000 + shift);
    const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    const price = Math.round(base * (0.78 + rand() * 0.6) * (stops ? 0.88 : 1.08));
    const flex = i % 3 === 1; // a third of sample fares are flexible, so upgrade paths show
    offers.push({
      id: `sample:${i}`,
      source: 'sample',
      airline: { name, code, logo: null },
      price: { amount: price, currency: 'USD' },
      cabin: (q.cabin || 'economy').replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      fareBrand: flex ? 'Flex' : 'Classic',
      checkedBags: flex ? 2 : 1,
      refundable: flex,
      changeable: true,
      slices: [{
        origin: q.origin,
        destination: q.destination,
        departAt: iso(dep),
        arriveAt: iso(arr),
        durationMin: flyMin,
        stops,
        segments: [{ flight: `${code}${100 + Math.floor(rand() * 800)}`, carrier: name, carrierCode: code }],
      }, ...(q.returnDate ? [(() => {
        const rDep = new Date(`${q.returnDate}T${String(8 + Math.floor(rand() * 13)).padStart(2, '0')}:${String([5, 20, 35, 50][Math.floor(rand() * 4)]).padStart(2, "0")}:00`);
        const rArr = new Date(rDep.getTime() + flyMin * 60000 - shift);
        return { origin: q.destination, destination: q.origin, departAt: iso(rDep), arriveAt: iso(rArr), durationMin: flyMin, stops, segments: [{ flight: `${code}${100 + Math.floor(rand() * 800)}`, carrier: name, carrierCode: code }] };
      })()] : [])],
      bookable: true,
      bookingUrl: null,
    });
  }
  return offers;
}

export function createSampleProvider() {
  return {
    id: 'sample',
    label: 'Sample fares',
    mode: 'sample',
    enabled: true,
    async search(q) {
      await new Promise((r) => setTimeout(r, 900));
      return sampleOffers(q);
    },
    async book({ offer }) {
      const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
      return { bookingReference: ref, orderId: `sample_${ref}`, total: offer?.price, liveMode: false };
    },
  };
}
