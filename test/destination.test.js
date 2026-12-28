import test from 'node:test';
import assert from 'node:assert/strict';
import { createDestinations, pickSights } from '../lib/destination.js';

const pages = [
  { title: 'Burj Khalifa', description: 'Skyscraper in Dubai', length: 90000, thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' } },
  { title: 'Dubai Museum', description: 'Museum in Al Fahidi Fort', length: 20000, thumbnail: { source: 'https://upload.wikimedia.org/b.jpg' } },
  { title: 'Dubai Metro', description: 'Rapid transit system', length: 80000, thumbnail: { source: 'https://upload.wikimedia.org/c.jpg' } },
  { title: 'Jumeirah Mosque', description: 'Mosque in Dubai', length: 5000 },
  { title: 'Emirates Towers metro station', description: 'Metro station in Dubai', length: 7000, thumbnail: { source: 'https://upload.wikimedia.org/d.jpg' } },
  { title: 'List of tallest buildings in Dubai', description: 'Wikimedia list article', length: 99000, thumbnail: { source: 'https://upload.wikimedia.org/e.jpg' } },
];

test('pickSights keeps photographed sights, drops transport, lists and photo-less pages', () => {
  const s = pickSights(pages);
  assert.deepEqual(s.map((x) => x.title), ['Burj Khalifa', 'Dubai Museum']);
  assert.equal(s[0].url, 'https://en.wikipedia.org/wiki/Burj_Khalifa');
});

test('destination combines the city summary with nearby sights and caches it', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes('/page/summary/New_York_City')) return new Response(JSON.stringify({ type: 'standard', title: 'New York City', description: 'Most populous city in the United States', extract: 'New York is a big city. It has many people. More text.', originalimage: { source: 'https://upload.wikimedia.org/nyc.jpg' }, coordinates: { lat: 40.71, lon: -74.0 }, content_urls: { desktop: { page: 'https://en.wikipedia.org/wiki/New_York_City' } } }));
    if (url.includes('generator=geosearch')) { assert.match(url, /ggscoord=40\.71\|-74/); return new Response(JSON.stringify({ query: { pages } })); }
    if (url.includes('prop=extracts')) return new Response(JSON.stringify({ query: { pages: [{ title: 'Burj Khalifa', extract: 'Tallest building.' }] } }));
    return new Response('{}', { status: 404 });
  };
  const d = createDestinations({ fetchImpl });
  const a = { iata: 'JFK', city: 'New York', country: 'United States', lat: 40.64, lon: -73.78 };
  const out = await d.about(a);
  assert.equal(out.title, 'New York City');
  assert.equal(out.image, 'https://upload.wikimedia.org/nyc.jpg');
  assert.equal(out.sights[0].extract, 'Tallest building.');
  const n = calls.length;
  await d.about(a);
  assert.equal(calls.length, n, 'second call is served from cache');
});
