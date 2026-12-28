import test from 'node:test';
import assert from 'node:assert/strict';
import { createCabinPhotos, pickCabinPhotos } from '../lib/cabins.js';

const page = (title, desc = '', w = 1600) => ({ title: `File:${title}`, imageinfo: [{ thumburl: `https://upload.wikimedia.org/${encodeURIComponent(title)}`, width: w, descriptionurl: `https://commons.wikimedia.org/wiki/File:${title}`, extmetadata: { Artist: { value: '<a href="x">Ann Lee</a>' }, LicenseShortName: { value: 'CC BY 2.0' }, ImageDescription: { value: desc } } }] });

test('keeps cabin photos of the right class, drops liveries, logos and tiny images', () => {
  const out = pickCabinPhotos([
    page('Emirates A380 business class seats.jpg'),
    page('Emirates A380 taking off.jpg', 'business class'),
    page('Emirates logo.png', 'business class'),
    page('Emirates business class small.jpg', '', 300),
    page('Lufthansa Business Class cabin.jpg'),
  ], { cabin: 'business', airline: 'Emirates' });
  assert.deepEqual(out.map((x) => x.title), ['Emirates A380 business class seats', 'Lufthansa Business Class cabin']);
  assert.equal(out[0].author, 'Ann Lee');
  assert.equal(out[0].matchesAirline, true);
});

test('says when photos are of other airlines', async () => {
  const fetchImpl = async (url) => {
    const q = decodeURIComponent(new URL(url).searchParams.get('gsrsearch'));
    const pages = q.startsWith('aircraft') ? [page('Lufthansa First Class cabin.jpg')] : [page('Some other airline first class.jpg')];
    return new Response(JSON.stringify({ query: { pages } }));
  };
  const d = await createCabinPhotos({ fetchImpl }).photos({ airline: 'SriLankan Airlines', cabin: 'first' });
  assert.equal(d.ofAirline, false);
  assert.equal(d.photos[0].title, 'Lufthansa First Class cabin');
});
