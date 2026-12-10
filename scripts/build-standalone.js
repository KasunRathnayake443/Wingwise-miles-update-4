// Builds dist/wingwise.html: the whole app in one file that runs by double-click.
// Usage: npm run build:html
//
// The standalone page has no server, so:
//  - Duffel is left out (a secret API key must never sit in a web page).
//  - lastminute.com is tried live from the browser; if the browser blocks it,
//    the page falls back to clearly labelled sample fares.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

// Modules in dependency order. Each is wrapped in its own scope.
const MODULES = [
  ['airports', 'lib/airports.js'],
  ['fx', 'lib/fx.js'],
  ['optimizer', 'lib/optimizer.js'],
  ['sample', 'lib/providers/sample.js'],
  ['mcpClient', 'lib/mcp-client.js'],
  ['mcpFlights', 'lib/providers/mcp-flights.js'],
  ['photos', 'public/photos.js'],
];
const IMPORT_MAP = {
  './airports.js': 'airports', '../airports.js': 'airports',
  './optimizer.js': 'optimizer',
  './fx.js': 'fx',
  '../mcp-client.js': 'mcpClient', './mcp-client.js': 'mcpClient',
  './photos.js': 'photos',
};

function wrapModule(name, src) {
  const exported = [];
  let code = src.replace(/^import\s*\{([^}]+)\}\s*from\s*'([^']+)';?\s*$/gm, (_, names, from) => {
    const mod = IMPORT_MAP[from];
    if (!mod) throw new Error(`Unknown import ${from} in ${name}`);
    return `const {${names}} = __mods.${mod};`;
  });
  code = code.replace(/^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z0-9_$]+)/gm, (_, kind, id) => {
    exported.push(id);
    return `${kind} ${id}`;
  });
  if (/^\s*export\s/m.test(code)) throw new Error(`Unhandled export form in ${name}`);
  return `__mods.${name} = (() => {\n${code}\nreturn { ${exported.join(', ')} };\n})();\n`;
}

// Browser stand-in for the server's /api routes (same rules: no made-up data unless
// the visitor presses "Preview with sample fares", which is labelled everywhere).
const SHIM = `
const __api = (() => {
  const { AIRPORTS, airport } = __mods.airports;
  const { createFx } = __mods.fx;
  const { rankOffers, sanitizeWallet, summarizeCabin, upgradeOptions, CABIN_ORDER } = __mods.optimizer;
  const { sampleOffers } = __mods.sample;
  const { createMcpFlightProvider } = __mods.mcpFlights;
  const providers = [
    createMcpFlightProvider({ id: 'lastminute', label: 'lastminute.com', url: 'https://mcp.lastminute.com/mcp', overrides: (q, s) => (s?.properties?.language ? { language: 'en' } : {}) }),
  ];
  const fx = createFx();
  const cache = new Map();
  const fares = new Map();
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  async function run(p, q) {
    const t = Date.now();
    try {
      const offers = await Promise.race([p.search(q), new Promise((_, r) => setTimeout(() => r(new Error('timed out')), 12000))]);
      return { id: p.id, label: p.label, mode: p.mode, ok: true, count: offers.length, ms: Date.now() - t, offers };
    } catch (e) {
      return { id: p.id, label: p.label, mode: p.mode, ok: false, count: 0, ms: Date.now() - t, error: 'Blocked from a local file. Use the server version.', offers: [] };
    }
  }
  function fetchFares(q, sample) {
    const key = JSON.stringify([q.origin, q.destination, q.date, q.returnDate, q.adults, q.cabin, sample]);
    if (fares.has(key)) return fares.get(key);
    const p = (async () => {
      let results;
      if (sample) { const t = Date.now(); await new Promise((r) => setTimeout(r, 400)); const o = sampleOffers(q); results = [{ id: 'sample', label: 'Sample fares', mode: 'sample', ok: true, count: o.length, ms: Date.now() - t, offers: o }]; }
      else results = await Promise.all(providers.map((pr) => run(pr, q)));
      const scope = q.cabin + '|' + q.date + '|' + (q.returnDate || '') + '|' + q.adults;
      return { results: results.map(({ offers: _o, ...r }) => r), offers: results.flatMap((r) => r.offers).map((o) => ({ ...o, id: o.id + '|' + scope })), usedSample: sample };
    })();
    fares.set(key, p);
    return p;
  }
  const remember = (list) => { for (const o of list) cache.set(o.id, o); };
  const query = (b) => ({ origin: String(b.origin).toUpperCase(), destination: String(b.destination).toUpperCase(), date: b.date, returnDate: b.returnDate || null, adults: Math.min(Math.max(+b.adults || 1, 1), 9), cabin: CABIN_ORDER.includes(b.cabin) ? b.cabin : 'economy', currency: 'USD' });
  const ctxOf = async (b) => ({ wallet: sanitizeWallet(b.wallet), networkOffers: [], fx: await fx.get().catch(() => null) });
  async function search(b) {
    const q = query(b); const [f, ctx] = await Promise.all([fetchFares(q, !!b.sample), ctxOf(b)]);
    const ranked = rankOffers(f.offers, q, ctx); remember(ranked.offers);
    return { searchId: String(Date.now()), query: { ...q, originAirport: airport(q.origin), destinationAirport: airport(q.destination) }, sources: f.results, liveSourcesConfigured: false, usedSample: f.usedSample, fx: ctx.fx ? { date: ctx.fx.date, source: ctx.fx.source } : null, cardOffers: { sources: [], offers: [] }, ...ranked };
  }
  async function cabins(b) {
    const q = query(b); const ctx = await ctxOf(b); const out = {};
    await Promise.all(CABIN_ORDER.map(async (c) => { const cq = { ...q, cabin: c }; const f = await fetchFares(cq, !!b.sample); const r = rankOffers(f.offers, cq, ctx); remember(r.offers); out[c] = summarizeCabin(r.offers); }));
    return { cabins: out };
  }
  async function calendar(b) {
    const q = query(b); const ctx = await ctxOf(b);
    const from = b.from || q.date; let to = b.to || addDays(from, 6); if (daysBetween(from, to) > 13) to = addDays(from, 13);
    const tripLen = q.returnDate ? daysBetween(q.date, q.returnDate) : null; const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const dq = { ...q, date: d, returnDate: tripLen != null ? addDays(d, tripLen) : null };
      const f = await fetchFares(dq, !!b.sample); const r = rankOffers(f.offers, dq, ctx); remember(r.offers);
      const comp = r.offers.filter((o) => o.eval.comparable); const direct = comp.filter((o) => o.slices.every((s) => s.stops === 0));
      const min = (l, k) => (l.length ? Math.min(...l.map((o) => o.eval[k])) : null);
      days.push({ date: d, count: r.offers.length, stickerUsd: min(comp, 'stickerUsd'), trueCostUsd: min(comp, 'trueCostUsd'), directUsd: min(direct, 'trueCostUsd') });
    }
    return { from, to, days, awardsConnected: false, awardsError: null };
  }
  async function upgrades(b) {
    const q = query(b); const offer = cache.get(String(b.offerId || '')); if (!offer) return null;
    const ctx = await ctxOf(b); const cabinOffers = {};
    for (const c of CABIN_ORDER.slice(CABIN_ORDER.indexOf(q.cabin) + 1)) { const cq = { ...q, cabin: c }; const f = await fetchFares(cq, !!b.sample || offer.source === 'sample'); const r = rankOffers(f.offers, cq, ctx); remember(r.offers); cabinOffers[c] = r.offers; }
    return { ...upgradeOptions(offer, q, { ...ctx, cabinOffers, awards: null }), awardsConnected: false, awardsError: null };
  }
  async function book(b) {
    const offer = cache.get(String(b.offerId || ''));
    if (!offer) return json({ error: 'This fare has expired. Please search again.' }, 410);
    if (offer.source === 'sample') { await new Promise((r) => setTimeout(r, 900)); const ref = Math.random().toString(36).slice(2, 8).toUpperCase(); return json({ status: 'confirmed', source: 'sample', bookingReference: ref, orderId: 'sample_' + ref, total: offer.price, liveMode: false, offer }); }
    return json({ status: 'handoff', source: offer.source, bookingUrl: offer.bookingUrl, offer });
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    const u = typeof url === 'string' ? url : url.url;
    if (!u.startsWith('/api/')) return realFetch(url, opts);
    const body = opts.body ? JSON.parse(opts.body) : {};
    try {
      if (u === '/api/config') return json({ providers: providers.map((p) => ({ id: p.id, label: p.label, mode: p.mode, enabled: true })), awards: { enabled: false }, forceSample: false, airports: AIRPORTS });
      if (u === '/api/search') return json(await search(body));
      if (u === '/api/cabins') return json(await cabins(body));
      if (u === '/api/calendar') return json(await calendar(body));
      if (u === '/api/upgrades') { const r = await upgrades(body); return r ? json(r) : json({ error: 'This fare has expired. Please search again.' }, 410); }
      if (u === '/api/book') return book(body);
      if (u === '/api/offers') return json({ sources: [], offers: [] });
      if (u === '/api/admin/status') return json({ standalone: true, canUseHere: false });
      if (u === '/api/integrations') {
        const note = 'To connect this, put your key in keys.txt and double-click Start Wingwise (see START-HERE.txt). A web page opened on its own can’t hold secret keys.';
        const off = (id, label, kind) => ({ id, label, kind, configured: false, note, needs: [] });
        const t = Date.now(); let lm;
        try { const r = await providers[0].ping(); lm = { configured: true, mode: 'live', ok: true, ms: Date.now() - t, ...r }; }
        catch (e) { lm = { configured: true, mode: 'live', ok: false, ms: Date.now() - t, error: 'Your browser blocked the call from a local file. It works from the server version.' }; }
        const fxr = await fx.get().catch(() => null);
        return json({ checkedAt: new Date().toISOString(), items: [
          off('sabre', 'Sabre GDS', 'GDS'), off('duffel', 'Duffel', 'Airline API (NDC + GDS)'),
          { id: 'lastminute', label: 'lastminute.com', kind: 'Travel site', ...lm }, off('expedia', 'Expedia', 'Travel site'),
          off('visa', 'Visa Offers', 'Card network'), off('mastercard', 'Mastercard Offers', 'Card network'),
          off('seatsaero', 'Seats.aero', 'Award seats and miles prices'),
          fxr ? { id: 'fx', label: 'European Central Bank rates', kind: 'Exchange rates', configured: true, mode: 'live', ok: true, ms: 0, detail: 'Rates for ' + fxr.date } : { id: 'fx', label: 'European Central Bank rates', kind: 'Exchange rates', configured: true, mode: 'live', ok: false, error: 'Offline' },
        ] });
      }
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ error: String(e.message || e) }, 500);
    }
  };
})();
`;

const html = read('public/index.html');
const css = read('public/styles.css');
const favicon = `data:image/svg+xml,${encodeURIComponent(read('public/favicon.svg').trim())}`;
let app = read('public/app.js').replace(/^import\s*\{([^}]+)\}\s*from\s*'\.\/photos\.js';?\s*$/m, (_, names) => `const {${names}} = __mods.photos;`);

const bundle = [
  '// Wingwise standalone build. Generated by scripts/build-standalone.js. Do not edit by hand.',
  'const __mods = {};',
  ...MODULES.map(([name, file]) => wrapModule(name, read(file))),
  SHIM,
  `(() => {\n${app}\n})();`,
].join('\n');

if (bundle.includes('</script')) throw new Error('Bundle contains a closing script tag');

let out = html
  .replace(/\s*<!--file-guard-->[\s\S]*?<!--\/file-guard-->/, '')
  .replace('<link rel="stylesheet" href="/styles.css" />', () => `<style>\n${css}\n</style>`)
  .replace('href="/favicon.svg" type="image/svg+xml"', () => `href="${favicon}" type="image/svg+xml"`)
  .replace('<a class="brand" href="/"', '<a class="brand" href="#"')
  // Function replacements: the bundle contains "$" sequences that String.replace would treat as patterns.
  .replace('<script type="module" src="/app.js"></script>', () => `<script>\n${bundle}\n</script>`);
if (out.includes('src="/app.js"') || out.includes('href="/styles.css"') || out.includes('file-guard')) throw new Error('Inlining failed');

mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const dest = path.join(ROOT, 'dist', 'wingwise.html');
writeFileSync(dest, out);
console.log(`Built ${path.relative(ROOT, dest)} (${(out.length / 1024).toFixed(0)} KB)`);
