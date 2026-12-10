import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { sabreTokenCredentials, buildBfmRequest, parseBfmResponse } from '../lib/providers/sabre.js';
import { normalizeVisaOffers } from '../lib/offers/visa.js';
import { mastercardAuthHeader, oauthSignatureBaseString, normalizeMastercardOffers, pct } from '../lib/offers/mastercard.js';
import { parseDiscount, isTravelOffer, isActive } from '../lib/offers/common.js';
import { evaluateOffer, bestNetworkOffer } from '../lib/optimizer.js';

const q = { origin: 'LHR', destination: 'JFK', date: '2026-12-21', returnDate: null, adults: 1, cabin: 'economy' };

// ---------- Sabre ----------
test('builds Sabre token credentials in both formats', () => {
  const v2 = Buffer.from(sabreTokenCredentials('V1:abc:DEVCENTER:EXT', 'secret'), 'base64').toString();
  assert.equal(v2, `${Buffer.from('V1:abc:DEVCENTER:EXT').toString('base64')}:${Buffer.from('secret').toString('base64')}`);
  assert.equal(Buffer.from(sabreTokenCredentials('id', 'pw', 'v3'), 'base64').toString(), 'id:pw');
});

test('builds a Bargain Finder Max v4 request', () => {
  const body = buildBfmRequest({ ...q, returnDate: '2026-12-28', adults: 2, cabin: 'business' }, { pcc: 'F9CE' });
  const rq = body.OTA_AirLowFareSearchRQ;
  assert.equal(rq.Version, '4');
  assert.equal(rq.POS.Source[0].PseudoCityCode, 'F9CE');
  assert.equal(rq.OriginDestinationInformation.length, 2);
  assert.equal(rq.OriginDestinationInformation[1].OriginLocation.LocationCode, 'JFK');
  assert.equal(rq.TravelPreferences.CabinPref[0].Cabin, 'C');
  assert.equal(rq.TravelerInfoSummary.AirTravelerAvail[0].PassengerTypeQuantity[0].Quantity, 2);
});

const BFM = {
  groupedItineraryResponse: {
    version: '4.3.0',
    messages: [{ severity: 'Info', type: 'SCHEDULES', code: 'GCV', text: '27' }],
    scheduleDescs: [
      { id: 1, departure: { airport: 'LHR', city: 'LON', time: '08:25:00+00:00' }, arrival: { airport: 'JFK', city: 'NYC', time: '11:20:00-05:00' }, carrier: { marketing: 'BA', marketingFlightNumber: 117, equipment: { code: '351' } }, elapsedTime: 475 },
      { id: 2, departure: { airport: 'LHR', time: '20:10:00+00:00' }, arrival: { airport: 'DUB', time: '21:30:00+00:00' }, carrier: { marketing: 'EI', marketingFlightNumber: 177 }, elapsedTime: 80 },
      { id: 3, departure: { airport: 'DUB', time: '11:00:00+00:00' }, arrival: { airport: 'JFK', time: '13:20:00-05:00' }, carrier: { marketing: 'EI', marketingFlightNumber: 105 }, elapsedTime: 500 },
    ],
    legDescs: [
      { id: 1, elapsedTime: 475, schedules: [{ ref: 1 }] },
      { id: 2, elapsedTime: 1150, schedules: [{ ref: 2 }, { ref: 3, departureDateAdjustment: 1 }] },
    ],
    fareComponentDescs: [{ id: 1, fareBasisCode: 'OLN0S7S1', brand: { brandName: 'Economy Standard' } }],
    baggageAllowanceDescs: [{ id: 1, pieceCount: 1 }],
    itineraryGroups: [{
      groupDescription: { legDescriptions: [{ departureDate: '2026-12-21', departureLocation: 'LHR', arrivalLocation: 'JFK' }] },
      itineraries: [
        { id: 1, legs: [{ ref: 2 }], pricingInformation: [{ fare: { validatingCarrierCode: 'EI', totalFare: { totalPrice: 512.3, currency: 'GBP' }, passengerInfoList: [{ passengerInfo: { nonRefundable: true, fareComponents: [{ ref: 1, segments: [{ segment: { bookingCode: 'O', cabinCode: 'Y', seatsAvailable: 9 } }] }] } }] } }] },
        { id: 2, legs: [{ ref: 1 }], pricingInformation: [{ offer: { offerId: 'abc-1' }, fare: { validatingCarrierCode: 'BA', totalFare: { totalPrice: 688.1, currency: 'GBP' }, passengerInfoList: [{ passengerInfo: { nonRefundable: false, baggageInformation: [{ allowance: { ref: 1 } }], fareComponents: [{ ref: 1, segments: [{ segment: { bookingCode: 'O', cabinCode: 'Y', seatsAvailable: 4 } }] }] } }] } }] },
      ],
    }],
  },
};

test('parses a Sabre groupedItineraryResponse', () => {
  const offers = parseBfmResponse(BFM, q);
  assert.equal(offers.length, 2);
  const [cheap, ba] = offers; // sorted by price
  assert.equal(cheap.airline.name, 'Aer Lingus');
  assert.equal(cheap.source, 'sabre');
  assert.deepEqual(cheap.price, { amount: 512.3, currency: 'GBP' });
  assert.equal(cheap.slices[0].stops, 1);
  assert.equal(cheap.slices[0].durationMin, 1150);
  assert.equal(cheap.slices[0].departAt, '2026-12-21T20:10');
  assert.equal(cheap.slices[0].segments[1].departAt, '2026-12-22T11:00');
  assert.equal(cheap.slices[0].arriveAt, '2026-12-22T13:20');
  assert.equal(cheap.refundable, false);
  assert.equal(cheap.fareBrand, 'Economy Standard');
  assert.equal(ba.airline.code, 'BA');
  assert.equal(ba.slices[0].segments[0].flight, 'BA117');
  assert.equal(ba.checkedBags, 1);
  assert.equal(ba.refundable, true);
  assert.equal(ba.gdsRef.offerId, 'abc-1');
});

test('reports a Sabre error response clearly', () => {
  assert.throws(() => parseBfmResponse({ errorCode: 'ERR.2SG.SEC.INVALID_CREDENTIALS', message: 'Wrong clientID' }, q), /Sabre/);
});

// ---------- Visa ----------
test('normalizes Visa VMORC offers', () => {
  const json = {
    ReturnedResults: 2,
    Offers: [
      { offerId: 101, offerTitle: '15% off flights with Merchant One Air', offerShortDescription: { text: 'Book by Dec 31' }, merchantList: [{ merchant: 'Merchant One Air' }], categorySubcategoryList: [{ value: 'Travel' }], validityFromDate: '2026-01-01', validityToDate: '2027-01-31', cardProductList: [{ value: 'Visa Signature' }] },
      { offerId: 102, offerTitle: 'Free dessert', merchantList: [{ merchant: 'Merchant Two' }], categorySubcategoryList: [{ value: 'Dining' }], validityToDate: '2027-01-31' },
    ],
  };
  const offers = normalizeVisaOffers(json);
  assert.equal(offers.length, 2);
  assert.equal(offers[0].network, 'Visa');
  assert.equal(offers[0].merchant, 'Merchant One Air');
  assert.deepEqual(offers[0].discount, { kind: 'percent', value: 0.15 });
  assert.equal(isTravelOffer(offers[0]), true);
  assert.equal(isTravelOffer(offers[1]), false);
  assert.equal(offers[0].cardProducts[0], 'Visa Signature');
});

// ---------- Mastercard ----------
test('signs Mastercard requests with OAuth 1.0a RSA-SHA256 (verifiable)', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const url = 'https://sandbox.api.mastercard.com/loyalty/offers/platform-admin/offers?limit=10&category=Travel';
  const header = mastercardAuthHeader({ method: 'GET', url, consumerKey: 'ck!abc', privateKey, nonce: 'n1', timestamp: 1700000000 });
  assert.match(header, /^OAuth /);
  const params = Object.fromEntries(header.slice(6).split(',').map((kv) => { const [k, v] = kv.split('='); return [k, decodeURIComponent(v.slice(1, -1))]; }));
  assert.equal(params.oauth_signature_method, 'RSA-SHA256');
  assert.equal(params.oauth_consumer_key, 'ck!abc');
  assert.equal(params.oauth_body_hash, crypto.createHash('sha256').update('').digest('base64'));
  const { oauth_signature: sig, ...rest } = params;
  const base = oauthSignatureBaseString('GET', url, rest);
  assert.ok(base.startsWith('GET&https%3A%2F%2Fsandbox.api.mastercard.com%2Floyalty%2Foffers%2Fplatform-admin%2Foffers&'));
  assert.ok(base.includes(pct('category=Travel&limit=10')), 'query params are sorted into the base string');
  assert.equal(crypto.verify('RSA-SHA256', Buffer.from(base), publicKey, Buffer.from(sig, 'base64')), true);
});

test('normalizes Mastercard offers', () => {
  const offers = normalizeMastercardOffers({ items: [{ id: 'o-1', title: 'Save $40 on airline tickets', merchantName: 'SkyLink Air', category: 'Airlines', endDate: '2027-02-01' }] });
  assert.equal(offers[0].network, 'Mastercard');
  assert.deepEqual(offers[0].discount, { kind: 'amount', value: 40, currency: 'USD' });
  assert.equal(isTravelOffer(offers[0]), true);
});

test('parses discounts and validity', () => {
  assert.deepEqual(parseDiscount('Get 10% cash back on travel'), { kind: 'percent', value: 0.1 });
  assert.deepEqual(parseDiscount('Save $25 at checkout'), { kind: 'amount', value: 25, currency: 'USD' });
  assert.equal(parseDiscount('Free coffee'), null);
  assert.equal(isActive({ validTo: '2020-01-01' }, '2026-11-21'), false);
  assert.equal(isActive({ validTo: '2027-01-01' }, '2026-11-21'), true);
});

// ---------- Optimizer uses live network offers ----------
test('a live Visa travel offer lowers the true cost on a Visa card only', () => {
  const wallet = { cards: [
    { id: 'v', name: 'My Visa', network: 'Visa', kind: 'points', rate: 2, pointValueCents: null },
    { id: 'm', name: 'My Mastercard', network: 'Mastercard', kind: 'cashback', rate: 1 },
  ], miles: [] };
  const offer = { id: 'x', source: 'sabre', airline: { name: 'British Airways' }, price: { amount: 1000, currency: 'USD' }, slices: [{ durationMin: 480, stops: 0 }] };
  const visaOffer = { id: 'visa:1', network: 'Visa', travel: true, title: '10% off flights', merchant: null, discount: { kind: 'percent', value: 0.1 } };
  const otherAirline = { id: 'visa:2', network: 'Visa', travel: true, title: '30% off Merchant One Air', merchant: 'Merchant One Air', discount: { kind: 'percent', value: 0.3 } };
  const ev = evaluateOffer(offer, q, { wallet, networkOffers: [visaOffer, otherAirline], fx: { rates: { USD: 1 } } });
  const visa = ev.cardOptions.find((c) => c.cardId === 'v');
  assert.equal(visa.networkOffer.id, 'visa:1', 'an offer for a different airline is not applied');
  assert.equal(visa.netUsd, 900, 'points without a value the traveller set are not counted as money');
  assert.equal(visa.rewardsLabel, '1,800 points');
  const mc = ev.cardOptions.find((c) => c.cardId === 'm');
  assert.equal(mc.networkOffer, null, 'Visa offers never apply to a Mastercard');
  assert.equal(mc.netUsd, 990);
  assert.equal(ev.trueCostUsd, 900);
  assert.equal(bestNetworkOffer(wallet.cards[0], offer, 1000, [{ ...visaOffer, travel: false }]), null);
});
