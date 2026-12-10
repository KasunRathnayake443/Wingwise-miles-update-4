// The "nothing made up" rules: every number comes from a source or the traveller's wallet.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createFx, toUsd } from '../lib/fx.js';
import { normalizeAwards } from '../lib/awards/seatsaero.js';
import { sanitizeWallet, evaluateOffer, rankOffers, summarizeCabin, upgradeOptions } from '../lib/optimizer.js';

const q = { origin: 'LHR', destination: 'JFK', date: '2026-12-21', returnDate: null, adults: 1, cabin: 'economy' };
const fx = { rates: { USD: 1, GBP: 0.8, EUR: 0.9 } };
const offer = (id, airline, code, amount, cur, dep, stops = 0, cabin = 'Economy') => ({
  id, source: 'sabre', airline: { name: airline, code }, price: { amount, currency: cur }, cabin,
  slices: [{ origin: 'LHR', destination: 'JFK', departAt: `2026-12-21T${dep}`, arriveAt: `2026-12-21T${dep}`, durationMin: 480 + stops * 120, stops, segments: [] }],
});

test('exchange rates come from the ECB feed, with a fallback source and no hard-coded rates', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (url.includes('frankfurter.dev')) return { ok: false, status: 503, json: async () => ({}) };
    return { ok: true, json: async () => ({ base: 'USD', date: '2026-11-20', rates: { GBP: 0.8, EUR: 0.9 } }) };
  };
  const rates = await createFx({ fetchImpl: fake }).get();
  assert.equal(calls.length, 2, 'falls back to the second ECB mirror');
  assert.equal(rates.date, '2026-11-20');
  assert.equal(toUsd({ amount: 80, currency: 'GBP' }, rates), 100);
  assert.equal(toUsd({ amount: 50, currency: 'JPY' }, rates), null, 'no rate means no conversion, never a guess');
  const none = await createFx({ fetchImpl: async () => { throw new Error('offline'); } }).get();
  assert.equal(none, null);
});

test('fares in a currency without a live rate are listed but never compared', () => {
  const { offers, tags, summary } = rankOffers([offer('a', 'British Airways', 'BA', 400, 'GBP', '08:00'), offer('b', 'Thai', 'TG', 30000, 'THB', '09:00')], q, { fx });
  assert.equal(summary.comparable, 1);
  assert.equal(tags.best, 'a');
  assert.equal(offers.find((o) => o.id === 'b').eval.comparable, false);
});

test('with an empty wallet the true cost is simply the ticket price', () => {
  const ev = evaluateOffer(offer('a', 'British Airways', 'BA', 400, 'GBP', '08:00'), q, { wallet: { cards: [], miles: [] }, fx });
  assert.equal(ev.stickerUsd, 500);
  assert.equal(ev.trueCostUsd, 500);
  assert.equal(ev.savingsUsd, 0);
});

test('only the traveller’s own card data creates savings', () => {
  const wallet = sanitizeWallet({ cards: [{ name: 'My Card', network: 'Visa', kind: 'points', rate: '3', pointValueCents: '1.5' }, { name: '<b>x</b>', network: 'Bogus', kind: 'cashback', rate: 99 }], miles: [{ programme: 'United', source: 'United', balance: '82000' }] });
  assert.equal(wallet.cards[1].network, 'Other');
  assert.equal(wallet.cards[1].rate, 30, 'rates are clamped to sane limits');
  assert.equal(wallet.cards[1].name.includes('<'), false);
  assert.equal(wallet.miles[0].source, 'united');
  const ev = evaluateOffer(offer('a', 'British Airways', 'BA', 1000, 'USD', '08:00'), q, { wallet, fx });
  const mine = ev.cardOptions.find((c) => c.cardName === 'My Card');
  assert.equal(mine.rewardsUsd, 45); // 3,000 points x 1.5¢, the traveller's own value
});

test('direct-flight counts and the cheapest direct flight are reported', () => {
  const { tags, summary } = rankOffers([offer('d', 'Virgin Atlantic', 'VS', 600, 'USD', '09:00', 0), offer('s', 'Aer Lingus', 'EI', 450, 'USD', '07:00', 1)], q, { fx });
  assert.equal(summary.direct, 1);
  assert.equal(summary.oneStop, 1);
  assert.equal(tags.cheapestDirect, 'd');
  assert.equal(tags.cheapest, 's');
});

test('cabin summary uses the cheapest live fare per cabin and per airline', () => {
  const { offers } = rankOffers([offer('b1', 'British Airways', 'BA', 3000, 'USD', '08:00'), offer('b2', 'British Airways', 'BA', 2800, 'USD', '13:00'), offer('v1', 'Virgin Atlantic', 'VS', 2600, 'USD', '09:00')], { ...q, cabin: 'business' }, { fx });
  const s = summarizeCabin(offers);
  assert.equal(s.cheapest.offerId, 'v1');
  assert.equal(s.byAirline.BA.stickerUsd, 2800);
});

test('upgrade options use real higher-cabin fares, live card offers and real award seats only', () => {
  const eco = rankOffers([offer('e', 'British Airways', 'BA', 700, 'USD', '08:25')], q, { fx }).offers[0];
  const bizRanked = rankOffers([offer('b-same', 'British Airways', 'BA', 2900, 'USD', '08:25'), offer('b-later', 'British Airways', 'BA', 2500, 'USD', '18:00'), offer('b-vs', 'Virgin Atlantic', 'VS', 2000, 'USD', '09:00')], { ...q, cabin: 'business' }, { fx }).offers;
  const wallet = { cards: [{ id: 'v', name: 'My Visa', network: 'Visa', kind: 'points', rate: 1, pointValueCents: null }], miles: [{ source: 'united', balance: 82000 }, { source: 'aeroplan', balance: 10000 }] };
  const networkOffers = [{ id: 'visa:1', network: 'Visa', travel: true, title: '10% off flights', merchant: null, discount: { kind: 'percent', value: 0.1 } }];
  const awards = normalizeAwards({ data: [
    { ID: 'a1', Date: '2026-12-21', Source: 'united', Route: { OriginAirport: 'LHR', DestinationAirport: 'JFK' }, JAvailable: true, JMileageCost: '70000', JRemainingSeats: 2, JAirlines: 'UA, BA', JDirect: true, JTotalTaxes: 5610, TaxesCurrency: 'USD', YAvailable: true, YMileageCost: '30000' },
    { ID: 'a2', Date: '2026-12-21', Source: 'aeroplan', JAvailable: true, JMileageCost: '60000', JAirlines: 'AC', JDirect: false, FAvailable: false },
    { ID: 'a3', Date: '2026-12-22', Source: 'united', JAvailable: true, JMileageCost: '40000' },
  ] });
  const u = upgradeOptions(eco, q, { cabinOffers: { business: bizRanked }, awards, wallet, networkOffers, fx });
  assert.equal(u.paid.length, 1);
  assert.equal(u.paid[0].offerId, 'b-same', 'prefers the same flight on the same airline');
  assert.equal(u.paid[0].upgradeUsd, 2200);
  assert.equal(u.paid[0].withCardOffer.upgradeUsd, 1910, '10% Visa offer on the $2,900 fare');
  assert.equal(u.points.length, 2, 'economy awards and other days are excluded');
  assert.equal(u.points[0].program, 'united');
  assert.equal(u.points[0].affordable, true);
  assert.equal(u.points[0].taxesUsd, 56.1);
  assert.equal(u.points[0].sameAirline, true);
  assert.equal(u.points[1].affordable, false);
  const noAwards = upgradeOptions(eco, q, { cabinOffers: {}, awards: null, wallet, fx });
  assert.deepEqual(noAwards, { paid: [], points: null }, 'with no data there is nothing to show, not an estimate');
});

test('Seats.aero availability is normalized per cabin', () => {
  const a = normalizeAwards({ data: [{ ID: 'x', Date: '2026-12-21T00:00:00Z', Source: 'flyingblue', YAvailable: true, YMileageCost: '25000', FAvailable: true, FMileageCost: 180000, FAirlines: 'AF', FTotalTaxes: 12000, TaxesCurrency: 'EUR' }] });
  assert.equal(a.length, 2);
  const first = a.find((x) => x.cabin === 'first');
  assert.equal(first.miles, 180000);
  assert.deepEqual(first.taxes, { amount: 120, currency: 'EUR' });
  assert.equal(first.date, '2026-12-21');
});

test('offer ids stay unique across cabins and dates (no cache collisions)', async () => {
  process.env.DEMO_MODE = 'sample';
  const { search, cabins } = await import(`../server.js?nocache=${Date.now()}`);
  const body = { origin: 'LHR', destination: 'JFK', date: '2026-12-21', cabin: 'economy', adults: 1 };
  const eco = await search(body);
  await cabins(body);
  const again = await search(body);
  assert.deepEqual(again.offers.map((o) => o.id), eco.offers.map((o) => o.id));
  assert.ok(eco.offers.every((o) => o.id.includes('|economy|2026-12-21')));
  delete process.env.DEMO_MODE;
});

test('keys.txt from the website accepts only known key names', async () => {
  const { parseKeysText } = await import(`../server.js?keys=${Date.now()}`);
  const keys = parseKeysText('﻿# comment\nduffel_token = duffel_test_1\nSABRE_PCC="ABCD"\nNODE_OPTIONS=--inspect\nPATH=/evil\nSEATS_AERO_API_KEY=\n');
  assert.deepEqual(keys, { DUFFEL_TOKEN: 'duffel_test_1', SABRE_PCC: 'ABCD', SEATS_AERO_API_KEY: '' });
});
