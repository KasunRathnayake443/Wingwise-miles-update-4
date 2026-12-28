// End-to-end tests against local stand-ins: a Sabre-like token + shop server,
// and a real mutual-TLS server that only accepts our client certificate (like Visa's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createSabreProvider, sabreTokenCredentials } from '../lib/providers/sabre.js';
import { createVisaOffers } from '../lib/offers/visa.js';

const q = { origin: 'LHR', destination: 'JFK', date: '2026-12-21', returnDate: null, adults: 1, cabin: 'economy' };

test('Sabre: gets a token, then shops, and parses the result', async () => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    seen.push({ path: req.url, auth: req.headers.authorization, body });
    if (req.url === '/v2/auth/token') {
      if (req.headers.authorization !== `Basic ${sabreTokenCredentials('V1:user:PCC:AA', 'pw')}`) { res.writeHead(401); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ access_token: 'T-123', token_type: 'bearer', expires_in: 604800 }));
    }
    if (req.url === '/v4/offers/shop') {
      if (req.headers.authorization !== 'Bearer T-123') { res.writeHead(401); return res.end('{}'); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ groupedItineraryResponse: {
        scheduleDescs: [{ id: 1, departure: { airport: 'LHR', time: '09:00:00+00:00' }, arrival: { airport: 'JFK', time: '12:00:00-05:00' }, carrier: { marketing: 'VS', marketingFlightNumber: 3 } }],
        legDescs: [{ id: 1, elapsedTime: 480, schedules: [{ ref: 1 }] }],
        itineraryGroups: [{ groupDescription: { legDescriptions: [{ departureDate: '2026-12-21' }] }, itineraries: [{ id: 1, legs: [{ ref: 1 }], pricingInformation: [{ fare: { validatingCarrierCode: 'VS', totalFare: { totalPrice: 455, currency: 'USD' }, passengerInfoList: [{ passengerInfo: { fareComponents: [{ segments: [{ segment: { cabinCode: 'Y' } }] }] } }] } }] }] }],
      } }));
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, r));
  try {
    const sabre = createSabreProvider({ clientId: 'V1:user:PCC:AA', clientSecret: 'pw', pcc: 'PCC', baseUrl: `http://127.0.0.1:${server.address().port}` });
    const offers = await sabre.search(q);
    assert.equal(offers.length, 1);
    assert.equal(offers[0].airline.name, 'Virgin Atlantic');
    assert.equal(offers[0].price.amount, 455);
    assert.equal(seen[0].path, '/v2/auth/token');
    assert.equal(seen[0].body, 'grant_type=client_credentials');
    assert.equal(JSON.parse(seen[1].body).OTA_AirLowFareSearchRQ.POS.Source[0].PseudoCityCode, 'PCC');
    await sabre.search(q);
    assert.equal(seen.filter((s) => s.path === '/v2/auth/token').length, 1, 'token is cached between searches');
  } finally {
    server.close();
  }
});

function makeCerts() {
  const dir = mkdtempSync(path.join(tmpdir(), 'ww-mtls-'));
  const ssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
  ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Test CA');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=localhost');
  writeFileSync(path.join(dir, 'san.ext'), 'subjectAltName=DNS:localhost,IP:127.0.0.1\n');
  ssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'server.crt', '-days', '2', '-extfile', 'san.ext');
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'client.key', '-out', 'client.csr', '-subj', '/CN=wingwise-client');
  ssl('x509', '-req', '-in', 'client.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'client.crt', '-days', '2');
  return dir;
}

const hasOpenssl = (() => { try { execFileSync('openssl', ['version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

test('Visa: connects over mutual TLS with a client certificate and Basic auth', { skip: !hasOpenssl && 'openssl not installed' }, async () => {
  const dir = makeCerts();
  const seen = [];
  const f = (n) => path.join(dir, n);
  const server = https.createServer({ key: readFileSync(f('server.key')), cert: readFileSync(f('server.crt')), ca: readFileSync(f('ca.crt')), requestCert: true, rejectUnauthorized: true }, (req, res) => {
    const cn = req.socket.getPeerCertificate()?.subject?.CN;
    if (cn !== 'wingwise-client' || req.headers.authorization !== `Basic ${Buffer.from('uid:pw').toString('base64')}`) { res.writeHead(401); return res.end(); }
    seen.push(req.url);
    // First call uses "byfilter"; pretend it isn't allowed so the fallback to "all" is tested too.
    if (req.url.startsWith('/vmorc/offers/v1/byfilter')) { res.writeHead(400); return res.end('{"error":"filter not allowed"}'); }
    assert.equal(req.url, '/vmorc/offers/v1/all?max_offers=200');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ReturnedResults: 1, Offers: [{ offerId: 7, offerTitle: '12% off airfare', merchantList: [{ merchant: 'Merchant One' }], categorySubcategoryList: [{ value: 'Travel' }], validityToDate: '2099-01-01' }] }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `https://127.0.0.1:${server.address().port}`;
  try {
    const visa = createVisaOffers({ userId: 'uid', password: 'pw', certPath: f('client.crt'), keyPath: f('client.key'), caPath: f('ca.crt'), baseUrl });
    const offers = await visa.fetchOffers();
    assert.equal(offers.length, 1);
    assert.deepEqual(offers[0].discount, { kind: 'percent', value: 0.12 });
    assert.match(seen[0], /^\/vmorc\/offers\/v1\/byfilter\?validfrom=\d{8}&expired=false&max_offers=200$/);

    // Without the client certificate the server refuses the TLS handshake.
    const noCert = createVisaOffers({ userId: 'uid', password: 'pw', certPath: f('server.crt'), keyPath: f('server.key'), caPath: f('ca.crt'), baseUrl });
    await assert.rejects(noCert.fetchOffers());
  } finally {
    server.close();
  }
  assert.ok(existsSync(f('client.crt')));
});
