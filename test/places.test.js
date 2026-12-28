import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRPORTS, airport } from '../lib/airports.js';
import { createDestinations } from '../lib/destination.js';
import { LANDMARKS } from '../lib/landmarks.js';
import { regionOf, distanceKm, mixRegions, filterPlaces } from '../public/places.js';

test('every airport belongs to a region', () => {
  assert.deepEqual(AIRPORTS.filter((a) => !regionOf(a.country)).map((a) => a.iata), []);
});
test('distance is great-circle between airports', () => {
  const km = distanceKm(airport('LHR'), airport('JFK'));
  assert.ok(km > 5500 && km < 5580, String(km));
  assert.equal(distanceKm(null, airport('JFK')), null);
});
test('mixing keeps every place once and alternates regions', () => {
  const m = mixRegions(AIRPORTS);
  assert.equal(new Set(m.map((a) => a.iata)).size, AIRPORTS.length);
  assert.notEqual(regionOf(m[0].country), regionOf(m[1].country));
});
test('filters ignore accents', () => {
  assert.deepEqual(filterPlaces([{ name: 'Malé', country: 'Maldives', code: 'MLE' }, { name: 'Rome', country: 'Italy', code: 'FCO' }], { text: 'male' }).map((p) => p.code), ['MLE']);
});
test('every place has a landmark, and its photo is used and named', async () => {
  const other = new Set(['LGW', 'LCY', 'LGA', 'DCA', 'YTZ', 'NRT']);
  assert.deepEqual(AIRPORTS.filter((a) => !LANDMARKS[a.iata] && !other.has(a.iata)).map((a) => a.iata), []);
  const page = (title, file) => ({ title, pageimage: file, thumbnail: { source: `https://x/${file}` } });
  const mk = (tower) => createDestinations({ fetchImpl: async () => new Response(JSON.stringify({ query: { pages: [page('Colombo', 'Skyline.jpg'), page('Lotus Tower', tower)] } })) });
  const [c] = await mk('Tower.jpg').scenes([airport('CMB')]);
  assert.equal(c.shows, 'Lotus Tower');
  assert.equal(c.image, 'https://x/Tower.jpg');
  const [d] = await mk('Tower_montage.jpg').scenes([airport('CMB')]);
  assert.equal(d.shows, null);
  assert.equal(d.image, 'https://x/Skyline.jpg');
});
test('scenes: one entry per city, redirects followed, failures not cached', async () => {
  let calls = 0, down = true;
  const d = createDestinations({ fetchImpl: async () => {
    calls++;
    if (down) return new Response('', { status: 500 });
    return new Response(JSON.stringify({ query: { redirects: [{ from: 'London', to: 'London (city)' }], pages: [{ title: 'London (city)', description: 'Capital of England', thumbnail: { source: 'x.jpg' }, pageimage: 'X.jpg' }] } }));
  } });
  const list = [airport('LHR'), airport('LGW'), airport('LCY')];
  assert.equal((await d.scenes(list))[0].image, null);
  down = false;
  const s = await d.scenes(list);
  assert.equal(s.length, 1);
  assert.equal(s[0].image, 'x.jpg');
  await d.scenes(list);
  assert.equal(calls, 2);
});
