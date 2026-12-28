import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createSeatsAero, normalizeTrips } from '../lib/awards/seatsaero.js';
import { createWatchStore, lowestFor, alertFor, cleanWatch } from '../lib/awards/watch.js';

const row = (o) => ({ ID: 'av1', Date: '2027-03-10', Source: 'virginatlantic', Route: { OriginAirport: 'LHR', DestinationAirport: 'JFK' }, TaxesCurrency: 'USD', ...o });

test('Seats.aero search pages through results and passes filters', async () => {
  const calls = [];
  const pages = [
    { data: [row({ ID: 'a', JAvailable: true, JMileageCost: '800000', JTotalTaxes: 52000, JAirlines: 'VS', JDirect: true })], hasMore: true, cursor: 99 },
    { data: [row({ ID: 'b', Date: '2027-03-11', JAvailable: true, JMileageCost: '25000', JTotalTaxes: 52000, JAirlines: 'VS', JDirect: true })], hasMore: false },
  ];
  const sa = createSeatsAero({ apiKey: 'k', fetchImpl: async (url) => { calls.push(url); return new Response(JSON.stringify(pages[calls.length - 1])); } });
  const awards = await sa.search({ origin: 'LHR', destination: 'JFK', start: '2027-03-10', end: '2027-03-20', direct: true, programs: ['virginatlantic'], includeDynamic: true });
  assert.equal(awards.length, 2);
  assert.equal(awards[1].miles, 25000);
  assert.equal(awards[1].availabilityId, 'b');
  assert.deepEqual(awards[1].taxes, { amount: 520, currency: 'USD' });
  assert.match(calls[0], /only_direct_flights=true/);
  assert.match(calls[0], /sources=virginatlantic/);
  assert.match(calls[0], /include_filtered=true/);
  assert.match(calls[1], /cursor=99/);
  assert.equal(sa.usage().n, 2);
});

test('trip details keep flights and only https booking links', () => {
  const out = normalizeTrips({
    data: [{ ID: 't1', Cabin: 'business', MileageCost: 25000, TotalTaxes: 52000, TaxesCurrency: 'USD', Stops: 0, Carriers: 'VS', FlightNumbers: 'VS3', DepartsAt: '2027-03-11T08:00:00Z', ArrivesAt: '2027-03-11T11:00:00Z', AvailabilitySegments: [{ FlightNumber: 'VS3', OriginAirport: 'LHR', DestinationAirport: 'JFK', AircraftName: 'A350' }] }],
    booking_links: [{ label: 'Virgin Atlantic', link: 'https://www.virginatlantic.com/', primary: true }, { label: 'bad', link: 'javascript:alert(1)' }],
  }, 'business');
  assert.equal(out.trips[0].flightNumbers[0], 'VS3');
  assert.equal(out.trips[0].segments[0].aircraft, 'A350');
  assert.equal(out.bookingLinks.length, 1);
});

test('lowestFor respects cabin, direct and programme', () => {
  const awards = [
    { date: '2027-03-10', cabin: 'business', miles: 800000, direct: true, program: 'virginatlantic' },
    { date: '2027-03-11', cabin: 'business', miles: 60000, direct: false, program: 'virginatlantic' },
    { date: '2027-03-12', cabin: 'economy', miles: 10000, direct: true, program: 'virginatlantic' },
  ];
  const w = cleanWatch({ origin: 'LHR', destination: 'JFK', from: '2027-03-10', to: '2027-03-20', cabin: 'business', direct: true });
  assert.equal(lowestFor(awards, w).miles, 800000);
  assert.equal(lowestFor(awards, { ...w, direct: false }).miles, 60000);
});

test('alerts fire on target and on a 20% drop', () => {
  assert.equal(alertFor({ targetMiles: 30000 }, { miles: 800000 }, { miles: 25000 }).kind, 'target');
  assert.equal(alertFor({ targetMiles: null }, { miles: 800000 }, { miles: 25000 }).kind, 'drop');
  assert.equal(alertFor({ targetMiles: null }, { miles: 30000 }, { miles: 28000 }), null);
});

test('watch store keeps history across checks and saves to disk', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ww-'));
  let price = 800000;
  let clock = new Date('2027-01-01T00:00:00Z');
  const search = async () => [{ date: '2027-03-11', cabin: 'business', miles: price, direct: true, program: 'virginatlantic', airlines: ['VS'] }];
  const store = createWatchStore({ dir, search, now: () => clock });
  const w = await store.add({ origin: 'LHR', destination: 'JFK', from: '2027-03-10', to: '2027-03-20', cabin: 'business', direct: true });
  assert.equal(w.history.length, 1);
  price = 25000;
  clock = new Date('2027-01-02T01:00:00Z');
  assert.equal(await store.runDue(24), 1);
  const again = store.get(w.id);
  assert.equal(again.history.at(-1).miles, 25000);
  assert.equal(again.alerts[0].kind, 'drop');
  const reloaded = createWatchStore({ dir, search, now: () => clock });
  assert.equal(reloaded.list()[0].history.length, 2);
});

test('each browser sees and changes only its own watches', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ww-'));
  const store = createWatchStore({ dir, search: async () => [] });
  const paul = { id: 'paul-browser-0001', local: false }, other = { id: 'other-browser-001', local: false }, desk = { id: 'desk-browser-0001', local: true };
  const trip = { origin: 'IAD', destination: 'LHR', from: '2027-03-10', to: '2027-03-20' };
  const old = await store.add(trip); // saved before watches had owners
  const w = await store.add(trip, paul);
  assert.deepEqual(store.list(paul).map((x) => x.id), [w.id]);
  assert.equal('owner' in store.list(paul)[0], false);
  assert.equal(store.list(other).length, 0);
  assert.deepEqual(store.list(desk).map((x) => x.id), [old.id]);
  assert.throws(() => store.remove(w.id, other));
  assert.throws(() => store.update(w.id, { targetMiles: 1 }, other));
  store.remove(w.id, paul);
  assert.equal(store.list(paul).length, 0);
});
