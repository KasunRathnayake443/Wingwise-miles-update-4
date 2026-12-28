import test from 'node:test';
import assert from 'node:assert/strict';
import { allianceOf, transferOptions, PROGRAM_ALLIANCE } from '../public/loyalty.js';
import { oneWays } from '../server.js';

test('alliances reflect 2026 membership', () => {
  assert.equal(allianceOf('AZ'), 'star');      // ITA joined Star Alliance, April 2026
  assert.equal(allianceOf('HA'), 'oneworld');  // Hawaiian joined oneworld, April 2026
  assert.equal(allianceOf('OZ'), 'none');      // Asiana left Star Alliance, 16 Dec 2026
  assert.equal(allianceOf('VS'), 'skyteam');
  assert.equal(allianceOf('ua'), 'star');
  assert.equal(PROGRAM_ALLIANCE.virginatlantic, 'skyteam');
});

test('transfer options round up to whole 1,000-point transfers and sort cheapest first', () => {
  const t = transferOptions('jetblue', 10000);
  assert.equal(t[0].points, 10000);                       // 1:1 banks
  assert.equal(t.find((x) => x.bank === 'amex').points, 13000); // 1:0.8 -> 12,500 rounded up
  assert.equal(t.find((x) => x.bank === 'capitalone').points, 17000); // 5:3 -> 16,667 rounded up
  assert.deepEqual(transferOptions('azul', 10000), []);
});

test('one-way vs return compares both directions priced separately', async () => {
  const d = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  const r = new Date(Date.now() + 47 * 864e5).toISOString().slice(0, 10);
  const out = await oneWays({ origin: 'IAD', destination: 'LHR', date: d, returnDate: r, adults: 1, cabin: 'economy', sample: true });
  assert.ok(out.returnFare && out.oneWayOut && out.oneWayBack);
  assert.equal(Math.round(out.twoOneWays * 100), Math.round((out.oneWayOut.usd + out.oneWayBack.usd) * 100));
  assert.equal(out.saving, Math.round((out.returnFare.usd - out.twoOneWays) * 100) / 100);
});
