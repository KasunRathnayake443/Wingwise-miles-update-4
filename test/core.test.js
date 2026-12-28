import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mapArgs, parsePrice, parseMarkdownTables, parseToolResult } from '../lib/providers/mcp-flights.js';
import { pickSseMessage } from '../lib/mcp-client.js';
import { mapDuffelOffer, isoDurationToMinutes } from '../lib/providers/duffel.js';
import { rankOffers } from '../lib/optimizer.js';
import { sampleOffers } from '../lib/providers/sample.js';
import { validQuery } from '../server.js';

const q = { origin: 'LHR', destination: 'JFK', date: '2026-12-12', returnDate: null, adults: 1, cabin: 'economy', currency: 'USD' };

test('maps our query onto a lastminute.com-style schema', () => {
  const schema = {
    properties: {
      departure: { type: 'string' }, arrival: { type: 'string' }, start_date: { type: 'string' },
      end_date: { type: 'string' }, adults: { type: 'integer' }, flight_class: { type: 'string' }, max_results: { type: 'integer', maximum: 20 },
    },
    required: ['departure', 'arrival', 'start_date'],
  };
  const { args, unmapped } = mapArgs(schema, q);
  assert.deepEqual(unmapped, []);
  assert.equal(args.departure, 'LHR');
  assert.equal(args.arrival, 'JFK');
  assert.equal(args.start_date, '2026-12-12');
  assert.equal(args.end_date, undefined);
  assert.equal(args.flight_class, 'ECONOMY');
  assert.equal(args.max_results, 15);
});

test('maps onto an origin/destination/departure_date schema with enums', () => {
  const schema = {
    properties: {
      origin: { type: 'string' }, destination: { type: 'string' }, departure_date: { type: 'string' },
      return_date: { type: 'string' }, cabin_class: { type: 'string', enum: ['COACH', 'BUSINESS', 'FIRST'] },
      trip_type: { type: 'string', enum: ['one_way', 'round_trip'] },
    },
    required: ['origin', 'destination', 'departure_date'],
  };
  const { args } = mapArgs(schema, { ...q, returnDate: '2026-12-20' });
  assert.equal(args.origin, 'LHR');
  assert.equal(args.departure_date, '2026-12-12');
  assert.equal(args.return_date, '2026-12-20');
  assert.equal(args.cabin_class, 'COACH');
  assert.equal(args.trip_type, 'round_trip');
});

test('reports required fields it cannot fill', () => {
  const { unmapped } = mapArgs({ properties: { mystery: { type: 'string' } }, required: ['mystery'] }, q);
  assert.deepEqual(unmapped, ['mystery']);
});

test('parses prices in many formats', () => {
  assert.deepEqual(parsePrice('€1.234,56'), { amount: 1234.56, currency: 'EUR' });
  assert.deepEqual(parsePrice('$1,234'), { amount: 1234, currency: 'USD' });
  assert.deepEqual(parsePrice('USD 250.10'), { amount: 250.1, currency: 'USD' });
  assert.deepEqual(parsePrice('123,45 €'), { amount: 123.45, currency: 'EUR' });
  assert.deepEqual(parsePrice('A$ 899'), { amount: 899, currency: 'AUD' });
  assert.deepEqual(parsePrice({ amount: '99.5', currency: 'GBP' }), { amount: 99.5, currency: 'GBP' });
  assert.equal(parsePrice('free'), null);
});

test('parses a markdown flights table into offers', () => {
  const text = [
    'Here are flights:',
    '| Airline | Route | Times | Duration | Stops | Price | Book |',
    '|---|---|---|---|---|---|---|',
    '| British Airways | LHR → JFK | 08:15 → 11:05 | 7h 50m | Direct | €412,30 | [Book](https://www.lastminute.com/flights/abc) |',
    '| Virgin Atlantic | LHR → JFK | 13:00 → 16:10 | 8h 10m | 1 stop | €389 | [Book](https://www.lastminute.com/flights/def) |',
  ].join('\n');
  assert.equal(parseMarkdownTables(text).length, 2);
  const offers = parseToolResult({ content: [{ type: 'text', text }] }, { source: 'lastminute', q });
  assert.equal(offers.length, 2);
  assert.equal(offers[0].airline.name, 'British Airways');
  assert.deepEqual(offers[0].price, { amount: 412.3, currency: 'EUR' });
  assert.equal(offers[0].slices[0].departAt, '2026-12-12T08:15');
  assert.equal(offers[0].slices[0].arriveAt, '2026-12-12T11:05');
  assert.equal(offers[0].slices[0].durationMin, 470);
  assert.equal(offers[0].slices[0].stops, 0);
  assert.equal(offers[1].slices[0].stops, 1);
  assert.equal(offers[0].bookingUrl, 'https://www.lastminute.com/flights/abc');
});

test('parses structured JSON results', () => {
  const result = {
    structuredContent: {
      flights: [
        { airline: 'Delta', price: { amount: 520, currency: 'USD' }, departure_time: '2026-12-12T09:00', arrival_time: '2026-12-12T12:10', duration: 'PT8H10M', stops: 0, booking_url: 'https://www.expedia.com/x' },
      ],
    },
  };
  const [o] = parseToolResult(result, { source: 'expedia', q });
  assert.equal(o.airline.name, 'Delta');
  assert.equal(o.price.amount, 520);
  assert.equal(o.slices[0].durationMin, 490);
  assert.equal(o.bookingUrl, 'https://www.expedia.com/x');
});

test('parses a real lastminute.com search_flights response (shape captured Nov 2026)', () => {
  const payload = {
    success: true,
    currency: 'GBP',
    flights: [
      { flight_number: 1, airline: 'Aer Lingus', outbound: null, return: null, departure: 'LHR 09:50', arrival: 'JFK 16:30', duration: '11 hours and 40 min', stops: '1 stop', price: '643.01 £', price_format: 'single', price_amount: 64301, carrier_id: 'EI', deeplink: 'https://www.lastminute.com/msr/route/searching.do?a=1', booking_link: '[Book](https://www.lastminute.com/msr/route/searching.do?a=1)' },
      { flight_number: 4, airline: 'Aer Lingus', outbound: null, return: null, departure: 'LHR 20:45', arrival: 'JFK 16:30+1', duration: '24 hours and 45 min', stops: '1 stop', price: '649.90 £', price_format: 'single', price_amount: 64990, carrier_id: 'EI', deeplink: 'https://www.lastminute.com/msr/route/searching.do?a=4' },
    ],
  };
  const lq = { ...q, date: '2026-12-21' };
  const offers = parseToolResult({ content: [{ type: 'text', text: JSON.stringify(payload) }] }, { source: 'lastminute', q: lq });
  assert.equal(offers.length, 2);
  const [a, b] = offers;
  assert.equal(a.airline.name, 'Aer Lingus');
  assert.equal(a.airline.code, 'EI');
  assert.deepEqual(a.price, { amount: 643.01, currency: 'GBP' });
  assert.equal(a.slices[0].departAt, '2026-12-21T09:50');
  assert.equal(a.slices[0].arriveAt, '2026-12-21T16:30');
  assert.equal(a.slices[0].durationMin, 700);
  assert.equal(a.slices[0].stops, 1);
  assert.deepEqual(a.slices[0].segments, []); // flight_number is a row index, not a flight
  assert.ok(a.bookingUrl.startsWith('https://www.lastminute.com/'));
  assert.equal(b.slices[0].arriveAt, '2026-12-22T16:30'); // "+1" means next day
  assert.equal(b.slices[0].durationMin, 1485);
});

test('maps onto the Expedia search_flights schema (nullable enums)', () => {
  const schema = {
    properties: {
      origin: { type: 'string' }, destination: { type: 'string' },
      departure_date: { type: ['string', 'null'] }, return_date: { type: ['string', 'null'] },
      adult_count: { type: ['integer', 'null'], maximum: 6 },
      cabin_class: { anyOf: [{ type: 'null' }, { type: 'string', enum: ['ECONOMY', 'FIRST', 'BUSINESS', 'PREMIUMECONOMY'] }] },
      limit: { type: ['integer', 'null'], minimum: 1 },
    },
    required: ['origin', 'destination'],
  };
  const { args, unmapped } = mapArgs(schema, { ...q, cabin: 'premium_economy', adults: 2 });
  assert.deepEqual(unmapped, []);
  assert.equal(args.origin, 'LHR');
  assert.equal(args.departure_date, '2026-12-12');
  assert.equal(args.adult_count, 2);
  assert.equal(args.cabin_class, 'PREMIUMECONOMY');
  assert.equal(args.limit, 15);
  assert.equal(args.return_date, undefined);
});

test('picks the right JSON-RPC message from an SSE body', () => {
  const raw = 'event: message\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\n\nevent: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"ok":true}}\n\n';
  assert.deepEqual(pickSseMessage(raw, 3).result, { ok: true });
});

test('maps a Duffel offer', () => {
  assert.equal(isoDurationToMinutes('PT13H25M'), 805);
  assert.equal(isoDurationToMinutes('P1DT2H'), 1560);
  const o = mapDuffelOffer({
    id: 'off_123', total_amount: '345.10', total_currency: 'GBP', expires_at: '2026-12-01T10:00:00Z',
    owner: { name: 'Duffel Airways', iata_code: 'ZZ', logo_symbol_url: 'https://x/zz.svg' },
    conditions: { refund_before_departure: { allowed: true }, change_before_departure: { allowed: false } },
    passengers: [{ id: 'pas_1' }],
    slices: [{
      origin: { iata_code: 'LHR' }, destination: { iata_code: 'JFK' }, duration: 'PT8H',
      segments: [{
        origin: { iata_code: 'LHR' }, destination: { iata_code: 'JFK' }, departing_at: '2026-12-12T09:00:00', arriving_at: '2026-12-12T12:00:00',
        marketing_carrier: { name: 'Duffel Airways', iata_code: 'ZZ' }, marketing_carrier_flight_number: '0101',
        passengers: [{ cabin_class_marketing_name: 'Economy', fare_brand_name: 'Basic', baggages: [{ type: 'checked', quantity: 1 }] }],
      }],
    }],
  });
  assert.equal(o.id, 'duffel:off_123');
  assert.equal(o.price.amount, 345.1);
  assert.equal(o.slices[0].durationMin, 480);
  assert.equal(o.slices[0].stops, 0);
  assert.equal(o.checkedBags, 1);
  assert.equal(o.refundable, true);
  assert.equal(o.bookable, true);
});

test('ranking tags the best offer and spots the same flight on two sites', () => {
  const base = sampleOffers(q)[0];
  const twin = { ...base, id: 'lastminute:0', source: 'lastminute', price: { amount: base.price.amount - 20, currency: 'USD' } };
  const { offers, tags } = rankOffers([base, twin, ...sampleOffers(q).slice(1)], q, {});
  assert.ok(tags.best && tags.cheapest && tags.fastest);
  const cheaperTwin = offers.find((o) => o.id === 'lastminute:0');
  assert.equal(cheaperTwin.cheapestAcrossSources, true);
  assert.equal(offers.find((o) => o.id === base.id).compare[0].source, 'lastminute');
});

test('validates search input', () => {
  assert.throws(() => validQuery({ origin: 'LH', destination: 'JFK', date: '2099-12-12' }));
  assert.throws(() => validQuery({ origin: 'LHR', destination: 'LHR', date: '2099-12-12' }));
  assert.throws(() => validQuery({ origin: 'LHR', destination: 'JFK', date: '2099-12-12', returnDate: '2099-12-01' }));
  assert.equal(validQuery({ origin: 'lhr', destination: 'jfk', date: '2099-12-12', adults: 40 }).adults, 9);
  assert.throws(() => validQuery({ origin: 'LHR', destination: 'JFK', date: '2020-01-01' }), /passed/);
});
