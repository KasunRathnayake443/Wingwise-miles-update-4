// End-to-end test of the MCP adapter against a local stand-in server that
// replays the shape of a real lastminute.com search_flights response.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createMcpFlightProvider } from '../lib/providers/mcp-flights.js';
import { rankOffers } from '../lib/optimizer.js';

const FLIGHTS = {
  success: true,
  currency: 'GBP',
  flights: [
    { flight_number: 1, airline: 'Aer Lingus', departure: 'LHR 09:50', arrival: 'JFK 16:30', duration: '11 hours and 40 min', stops: '1 stop', price: '643.01 £', price_amount: 64301, carrier_id: 'EI', deeplink: 'https://www.lastminute.com/x1' },
    { flight_number: 2, airline: 'British Airways', departure: 'LHR 11:20', arrival: 'JFK 14:15', duration: '7 hours and 55 min', stops: 'Direct', price: '702.40 £', price_amount: 70240, carrier_id: 'BA', deeplink: 'https://www.lastminute.com/x2' },
  ],
};

function startServer({ sse }) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const msg = JSON.parse(body);
    calls.push({ method: msg.method, session: req.headers['mcp-session-id'] || null, params: msg.params });
    if (!('id' in msg)) { res.writeHead(202); return res.end(); }
    let result;
    if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'stand-in', version: '1' } };
    else if (msg.method === 'tools/list') result = { tools: [{ name: 'search_flights', inputSchema: { type: 'object', properties: { departure: { type: 'string' }, arrival: { type: 'string' }, start_date: { type: 'string' }, end_date: { type: 'string', default: '' }, adults: { type: 'integer' }, flight_class: { type: 'string' }, max_results: { type: 'integer' }, language: { type: 'string' } }, required: ['departure', 'arrival', 'start_date'] } }] };
    else if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: JSON.stringify(FLIGHTS) }] };
    const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
    const headers = { 'Mcp-Session-Id': 'sess-123' };
    if (sse) {
      res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream' });
      res.end(`event: message\ndata: ${payload}\n\n`);
    } else {
      res.writeHead(200, { ...headers, 'Content-Type': 'application/json' });
      res.end(payload);
    }
  });
  return new Promise((resolve) => server.listen(0, () => resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}/mcp` })));
}

for (const sse of [false, true]) {
  test(`searches through a live MCP handshake (${sse ? 'SSE' : 'JSON'} responses)`, async () => {
    const { server, calls, url } = await startServer({ sse });
    try {
      const provider = createMcpFlightProvider({ id: 'lastminute', label: 'lastminute.com', url, overrides: () => ({ language: 'en' }) });
      const q = { origin: 'LHR', destination: 'JFK', date: '2026-12-21', returnDate: null, adults: 1, cabin: 'economy', currency: 'USD' };
      const offers = await provider.search(q);

      assert.deepEqual(calls.map((c) => c.method), ['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
      assert.equal(calls[3].session, 'sess-123', 'session id is sent back after initialize');
      assert.deepEqual(calls[3].params.arguments, { departure: 'LHR', arrival: 'JFK', start_date: '2026-12-21', adults: 1, flight_class: 'ECONOMY', max_results: 15, language: 'en' });

      assert.equal(offers.length, 2);
      const ranked = rankOffers(offers, q, { fx: { rates: { USD: 1, GBP: 0.79 } } });
      assert.equal(ranked.offers.length, 2);
      assert.ok(ranked.offers.every((o) => o.eval.trueCostUsd > 0 && o.eval.trueCostUsd <= o.eval.stickerUsd));
      assert.equal(ranked.tags.fastest, ranked.offers.find((o) => o.airline.code === 'BA').id);
    } finally {
      server.close();
    }
  });
}
