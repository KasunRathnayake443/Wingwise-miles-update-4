// Places: regions, distances and ordering for the Explore pages.
// Distances are great-circle, worked out from airport coordinates.

const REGION = {
  Asia: ['Sri Lanka', 'India', 'Maldives', 'Singapore', 'Thailand', 'Malaysia', 'Indonesia', 'Japan', 'South Korea', 'Hong Kong', 'China'],
  Europe: ['United Kingdom', 'Ireland', 'France', 'Netherlands', 'Germany', 'Switzerland', 'Italy', 'Spain', 'Portugal', 'Greece', 'Türkiye', 'Iceland'],
  'Middle East': ['United Arab Emirates', 'Qatar'],
  Africa: ['South Africa', 'Egypt', 'Kenya', 'Morocco'],
  'North America': ['United States', 'Canada', 'Mexico'],
  'South America': ['Brazil', 'Argentina', 'Colombia', 'Peru'],
  Oceania: ['Australia', 'New Zealand'],
};
const BY_COUNTRY = new Map(Object.entries(REGION).flatMap(([r, cs]) => cs.map((c) => [c, r])));
export const REGIONS = Object.keys(REGION);
export const regionOf = (country) => BY_COUNTRY.get(country) || null;

export function distanceKm(a, b) {
  if (![a?.lat, a?.lon, b?.lat, b?.lon].every(Number.isFinite)) return null;
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)));
}

// Take one place from each region in turn, so a page of "everywhere" feels like the whole world.
export function mixRegions(places) {
  const lanes = new Map();
  for (const p of places) {
    const r = regionOf(p.country) || 'Other';
    if (!lanes.has(r)) lanes.set(r, []);
    lanes.get(r).push(p);
  }
  const out = [];
  while (out.length < places.length) for (const l of lanes.values()) if (l.length) out.push(l.shift());
  return out;
}

const plain = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function filterPlaces(places, { region = '', text = '' } = {}) {
  const t = plain(text).trim();
  return places.filter((p) => (!region || regionOf(p.country) === region) && (!t || [p.name, p.country, p.code, p.description].some((v) => plain(v).includes(t))));
}
