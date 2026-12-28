import test from 'node:test';
import assert from 'node:assert/strict';
import { pickHubs, pairUp, onwardDate, findSplits } from '../lib/splits.js';
import { pickOffers } from '../lib/providers/duffel.js';

const sl = (origin, destination, departAt, arriveAt, stops = 0) => ({ origin, destination, departAt, arriveAt, stops });
const of = (usd, ...slices) => ({ id: `${usd}`, source: 't', airline: { name: 'X' }, eval: { stickerUsd: usd }, slices });

test('stops lie on the way, never at the ends, and short hops have none', () => {
  const h = pickHubs('IAD', 'LHR');
  assert.ok(h.length >= 2 && h.length <= 4 && !h.includes('IAD') && !h.includes('LHR') && !h.includes('SIN'), h.join());
  assert.deepEqual(pickHubs('DCA', 'YYZ'), []);
});
test('connections need 3 to 12 hours at the same airport', () => {
  const first = [of(100, sl('IAD', 'DUB', '2027-03-15T18:00', '2027-03-16T06:00'))];
  const at = (h, from = 'DUB') => [of(50, sl(from, 'LHR', `2027-03-16T${h}`, '2027-03-16T23:00'))];
  const o = { hub: 'DUB', isReturn: false };
  assert.equal(pairUp(first, at('08:59'), o), null);
  assert.equal(pairUp(first, at('09:00'), o).usd, 150);
  assert.equal(pairUp(first, at('10:00', 'LGW'), o), null);
  assert.equal(pairUp(first, at('18:01'), o), null);
});
test('a cheaper pair that cannot connect is skipped for one that can', () => {
  const first = [of(100, sl('A', 'DUB', '2027-03-15T06:00', '2027-03-15T08:00'))];
  const second = [of(20, sl('DUB', 'B', '2027-03-15T09:00', '2027-03-15T10:00')), of(70, sl('DUB', 'B', '2027-03-15T12:00', '2027-03-15T13:00'))];
  assert.equal(pairUp(first, second, { hub: 'DUB', isReturn: false }).usd, 170);
});
test('return trips must connect on the way home too', () => {
  const x = [of(300, sl('A', 'DUB', '2027-03-15T06:00', '2027-03-15T08:00'), sl('DUB', 'A', '2027-03-22T12:00', '2027-03-22T15:00'))];
  const y = (home) => [of(80, sl('DUB', 'B', '2027-03-15T12:00', '2027-03-15T13:00'), sl('B', 'DUB', '2027-03-22T06:00', home))];
  const o = { hub: 'DUB', isReturn: true };
  assert.equal(pairUp(x, y('2027-03-22T10:00'), o), null);
  assert.equal(pairUp(x, y('2027-03-22T08:00'), o).waitBack, 240);
});
test('an evening arrival means travelling on the next day', () => {
  assert.equal(onwardDate([of(1, sl('A', 'B', 'x', '2027-03-15T20:30'))]), '2027-03-16');
  assert.equal(onwardDate([of(1, sl('A', 'B', 'x', '2027-03-15T10:30'))]), '2027-03-15');
});
test('compares direct, one ticket with stops, and two tickets; a failing stop is ignored', async () => {
  const fares = async (q) => {
    if (q.origin === 'IAD' && q.destination === 'LHR') return [of(900, sl('IAD', 'LHR', '2027-03-15T18:00', '2027-03-16T06:00')), of(700, sl('IAD', 'LHR', '2027-03-15T16:00', '2027-03-16T09:00', 2))];
    if (q.destination === 'DUB') return [of(300, sl('IAD', 'DUB', '2027-03-15T18:00', '2027-03-16T06:00'))];
    if (q.origin === 'DUB') { assert.equal(q.date, '2027-03-16'); return [of(60, sl('DUB', 'LHR', '2027-03-16T11:00', '2027-03-16T12:20'))]; }
    throw new Error('down');
  };
  const r = await findSplits({ origin: 'IAD', destination: 'LHR', date: '2027-03-15', returnDate: null, adults: 1, cabin: 'economy' }, fares);
  assert.deepEqual([r.direct.usd, r.withStops.usd, r.split.usd, r.split.hub], [900, 700, 360, 'DUB']);
  assert.deepEqual([r.stopsSave, r.splitSave, r.splitSaveOnDirect], [200, 340, 540]);
  assert.deepEqual(r.tried, ['Dublin']);
});
test('Duffel offers: cheapest kept whatever order they arrive in, plus direct ones', () => {
  const o = (n, segs) => ({ total_amount: String(n), slices: [{ segments: Array(segs).fill({}) }] });
  const kept = pickOffers([...Array.from({ length: 60 }, (_, i) => o(500 + i, 2)), o(90, 3), o(2000, 1)]);
  assert.equal(kept[0].total_amount, '90');
  assert.ok(kept.some((x) => x.total_amount === '2000'));
});
