// Wingwise prototype front end. Vanilla JS, no build step.
import { WINDOW_PHOTOS, REASONS, photoFor } from './photos.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = { config: null, airports: [], byCode: new Map(), from: null, to: null, data: null, q: null, sort: 'best', stops: 'all', offer: null, payWith: null, wallet: { cards: [], miles: [] }, cabins: null, calendar: null, period: null, sample: false };

const SOURCE_COLORS = { sabre: '#d6001c', duffel: '#2b4fa8', lastminute: '#b0306a', expedia: '#c99700', visa: '#1a1f71', mastercard: '#eb001b', seatsaero: '#0f766e', fx: '#475569', sample: '#8a8a95' };
const SOURCE_NOTES = {
  sabre: 'Global distribution system (GDS)',
  duffel: 'Airline content via NDC and GDS',
  lastminute: 'Live fares from lastminute.com',
  expedia: 'Live fares from Expedia',
  sample: 'Sample fares for offline demos',
};

// ---------- formatting ----------
const usd = (n, digits = 0) => (n == null ? '–' : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n));
const money = (p) => (p ? new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency || 'USD', maximumFractionDigits: 0 }).format(p.amount) : '–');
const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : '--:--');
const dur = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '');
const niceDate = (d, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => {
  if (!d) return '';
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-GB', opts);
};
const dayShift = (a, b) => {
  if (!a || !b) return 0;
  return Math.round((Date.parse(String(b).slice(0, 10)) - Date.parse(String(a).slice(0, 10))) / 864e5);
};
const stopsText = (n) => (n == null ? '' : n === 0 ? 'Direct' : n === 1 ? '1 stop' : `${n} stops`);
const cityOf = (code) => state.byCode.get(code)?.city || code;
const hue = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15.5v-2l-8-5V3.8a1.5 1.5 0 0 0-3 0v4.7l-8 5v2l8-2.5v5.2l-2 1.5V21l3.5-1 3.5 1v-1.3l-2-1.5V13z" fill="currentColor" transform="rotate(90 12 12)"/></svg>';
const TICK = '<svg class="tick" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor" opacity=".15"/><path d="M6 10.5l2.6 2.5L14 7.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CROSS = '<svg class="cross" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor" opacity=".15"/><path d="M7 7l6 6M13 7l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const SHIELD = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l6 3v5c0 4-3 7-6 8-3-1-6-4-6-8V5z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 10l2 2 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';

// ---------- views ----------
function show(view) {
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view${view[0].toUpperCase()}${view.slice(1)}`));
  document.body.classList.toggle('on-light', view !== 'home');
  window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]');
  if (go) {
    show(go.dataset.go);
    if (go.dataset.go === 'connections') loadConnections();
  }
});

// ---------- star map inside the window ----------
function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function drawStarmap(svg, { from, to, plane = false } = {}) {
  const W = 360, H = 440;
  // Pick the region to show: around the route, or a default world view.
  let lon0, lat0, span;
  if (from && to) {
    lon0 = (from.lon + to.lon) / 2;
    if (Math.abs(from.lon - to.lon) > 180) lon0 += 180;
    lat0 = (from.lat + to.lat) / 2;
    const dLon = Math.min(Math.abs(from.lon - to.lon), 360 - Math.abs(from.lon - to.lon));
    span = Math.max(dLon * 1.6, Math.abs(from.lat - to.lat) * 2.2, 40);
  } else {
    lon0 = 40; lat0 = 25; span = 150;
  }
  const scale = W / span;
  const proj = (a) => {
    let dl = a.lon - lon0;
    if (dl > 180) dl -= 360;
    if (dl < -180) dl += 360;
    return [W / 2 + dl * scale, H * 0.42 - (a.lat - lat0) * scale];
  };
  const rnd = seeded(42);
  let out = '';
  for (let i = 0; i < 90; i++) {
    const x = rnd() * W, y = rnd() * H * 0.78, r = rnd() * 0.9 + 0.2;
    out += `<circle class="star" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" opacity="${(0.15 + rnd() * 0.35).toFixed(2)}"/>`;
  }
  for (const a of state.airports) {
    const [x, y] = proj(a);
    if (x < -10 || x > W + 10 || y < -10 || y > H * 0.86) continue;
    const lit = a === from || a === to;
    out += `<circle class="star${lit ? ' lit' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${lit ? 3.4 : 1.6}"/>`;
  }
  if (from && to) {
    const [x1, y1] = proj(from);
    const [x2, y2] = proj(to);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const lift = Math.max(40, Math.hypot(x2 - x1, y2 - y1) * 0.35);
    const d = `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${mx.toFixed(1)} ${(my - lift).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    out += `<path class="route-ghost" d="${d}"/>`;
    out += `<path class="route" id="${svg.id}-route" d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" from="1" to="0" dur="${reduceMotion ? '0.01s' : '1.6s'}" fill="freeze" calcMode="spline" keySplines=".2 .7 .2 1" keyTimes="0;1"/></path>`;
    out += `<circle class="halo" cx="${x1}" cy="${y1}" r="9"/><circle class="halo" cx="${x2}" cy="${y2}" r="9"/>`;
    out += `<text class="city" x="${x1}" y="${y1 + 22}" text-anchor="middle">${esc(from.iata)}</text>`;
    out += `<text class="city" x="${x2}" y="${y2 + 22}" text-anchor="middle">${esc(to.iata)}</text>`;
    if (plane && !reduceMotion) {
      out += `<g fill="#fff"><path d="M-7 -1.6h9l4 -5h2.2l-2 5H20c1.4 0 1.4 3.2 0 3.2h-3.8l2 5H16l-4-5H-7z" transform="scale(.75)"/><animateMotion dur="2.6s" repeatCount="indefinite" rotate="auto"><mpath href="#${svg.id}-route"/></animateMotion></g>`;
    }
  }
  svg.innerHTML = out;
}

// ---------- photography ----------
const creditHtml = (c) => `Photo: <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.name)} on Unsplash</a>`;
const imgTag = (p, cls = '') => `<img class="${cls}" src="${esc(p.src)}" alt="${esc(p.alt)}" loading="lazy" decoding="async" onerror="this.classList.add('broken')" />`;

const hero = { photos: [], index: 0, timer: null, pinned: false };

function renderHeroWindow() {
  const stack = $('#heroPhotos');
  stack.innerHTML = WINDOW_PHOTOS.map((p, i) => imgTag({ ...p, src: p.src }, i === 0 ? 'on' : '')).join('');
  hero.photos = $$('img', stack);
  hero.photos[0].loading = 'eager';
  showHeroCaption(WINDOW_PHOTOS[0]);
  if (!reduceMotion) hero.timer = setInterval(() => { if (!hero.pinned) showHeroPhoto((hero.index + 1) % WINDOW_PHOTOS.length); }, 5200);
}

function showHeroCaption(p) {
  $('#windowPlace').textContent = p.place || p.line || '';
  $('#windowCredit').innerHTML = creditHtml(p.credit);
}

function showHeroPhoto(i) {
  hero.photos[hero.index]?.classList.remove('on');
  hero.index = i;
  hero.photos[i].loading = 'eager';
  hero.photos[i].classList.add('on');
  showHeroCaption(WINDOW_PHOTOS[i]);
}

// When a destination is picked, the window shows that place if we have a photo of it.
function pinHeroTo(code) {
  const i = WINDOW_PHOTOS.findIndex((p) => p.code === code);
  if (i >= 0) { hero.pinned = true; showHeroPhoto(i); return; }
  const r = REASONS.find((p) => p.code === code);
  const stack = $('#heroPhotos');
  $('#heroPhotos .extra')?.remove();
  if (r) {
    hero.pinned = true;
    hero.photos[hero.index]?.classList.remove('on');
    stack.insertAdjacentHTML('beforeend', imgTag({ ...r, src: r.src }, 'extra on'));
    $('#windowPlace').textContent = r.line;
    $('#windowCredit').innerHTML = creditHtml(r.credit);
  } else {
    hero.pinned = false;
    hero.photos[hero.index]?.classList.add('on');
    showHeroCaption(WINDOW_PHOTOS[hero.index]);
  }
}

function renderReasons() {
  $('#mosaic').innerHTML = REASONS.map((r, i) => `
    <button class="tile${i === 0 ? ' tile-lg' : ''}" type="button" data-reason="${i}">
      ${imgTag(r)}
      <span class="tile-text">
        <strong>${esc(r.reason)}</strong>
        <span>${esc(r.line)}</span>
      </span>
      <small class="tile-credit">${esc(r.credit.name)}</small>
    </button>`).join('');
  $('#mosaic').addEventListener('click', (e) => {
    const t = e.target.closest('[data-reason]');
    if (!t) return;
    const r = REASONS[+t.dataset.reason];
    if (r.code) setPlace('to', state.byCode.get(r.code));
    if (r.adults) $('#adults').value = String(r.adults);
    $('#searchForm').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    (r.code ? $('#date') : $('#to')).focus({ preventScroll: true });
  });
}

// ---------- autocomplete ----------
function setPlace(which, a) {
  state[which] = a || null;
  const input = $(`#${which}`);
  input.value = a ? `${a.city} (${a.iata})` : '';
  if (which === 'to') pinHeroTo(a?.iata);
}

// Accent-insensitive matching: "Male" finds Malé, "Reykjavik" finds Reykjavík.
const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function matchAirports(q) {
  const s = fold(q).replace(/\(.*\)/, '').trim();
  if (!s) return state.airports.slice(0, 8);
  return state.airports
    .map((a) => {
      const code = a.iata.toLowerCase(), city = fold(a.city), country = fold(a.country);
      const score = code === s ? 100 : city.startsWith(s) ? 80 : code.startsWith(s) ? 70 : city.includes(s) ? 50 : country.includes(s) ? 30 : -1;
      return [score, a];
    })
    .filter(([sc]) => sc >= 0)
    .sort((x, y) => y[0] - x[0])
    .slice(0, 8)
    .map(([, a]) => a);
}

function wireAutocomplete(which) {
  const input = $(`#${which}`);
  const list = $(`#${which}List`);
  let items = [], active = -1;
  const close = () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; };
  const render = () => {
    items = matchAirports(input.value);
    list.innerHTML = items.map((a, i) => `<li role="option" id="${which}-opt-${i}" aria-selected="${i === active}" data-i="${i}"><span class="code">${a.iata}</span><span>${esc(a.city)}</span><span class="country">${esc(a.country)}</span></li>`).join('');
    list.hidden = !items.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (active >= 0) input.setAttribute('aria-activedescendant', `${which}-opt-${active}`);
  };
  input.setAttribute('role', 'combobox');
  input.addEventListener('focus', () => { input.select(); render(); });
  input.addEventListener('input', () => { state[which] = null; active = -1; render(); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden && e.key === 'ArrowDown') render();
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, items.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); setPlace(which, items[Math.max(active, 0)]); close(); }
    else if (e.key === 'Escape') close();
  });
  list.addEventListener('mousedown', (e) => {
    const li = e.target.closest('li');
    if (!li) return;
    e.preventDefault();
    setPlace(which, items[+li.dataset.i]);
    close();
  });
  input.addEventListener('blur', () => {
    setTimeout(close, 120);
    if (!state[which] && input.value.trim()) {
      const best = matchAirports(input.value)[0];
      if (best) setPlace(which, best);
    }
  });
}

// ---------- wallet (the traveller's own cards and miles, kept in this browser) ----------
const WALLET_KEY = 'wingwise.wallet.v2';
function loadWallet() {
  try {
    const w = JSON.parse(localStorage.getItem(WALLET_KEY) || 'null');
    if (w && Array.isArray(w.cards) && Array.isArray(w.miles)) return w;
  } catch { /* storage unavailable */ }
  return { cards: [], miles: [] };
}
function saveWallet() {
  try { localStorage.setItem(WALLET_KEY, JSON.stringify(state.wallet)); } catch { /* storage unavailable */ }
}
const CARD_COLORS = { Visa: ['#1a1f71', '#3b5bdb'], Mastercard: ['#eb001b', '#f79e1b'], Amex: ['#016fd0', '#5ab0ff'], Other: ['#334155', '#64748b'] };
const SEATS_AERO_PROGRAMS = ['aeroplan', 'alaska', 'american', 'azul', 'connectmiles', 'delta', 'emirates', 'ethiopian', 'etihad', 'eurobonus', 'finnair', 'flyingblue', 'jetblue', 'lufthansa', 'qantas', 'qatar', 'saudia', 'singapore', 'smiles', 'turkish', 'united', 'velocity', 'virginatlantic'];

// ---------- search ----------
const isoDay = (offset) => {
  const d = new Date(Date.now() + offset * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function wireSearch() {
  $('#date').value = isoDay(30);
  $('#date').min = isoDay(1);
  $('#returnDate').min = isoDay(2);
  $('#flexUntil').min = isoDay(2);
  $$('input[name="trip"]').forEach((r) => r.addEventListener('change', () => {
    const ret = $('input[name="trip"]:checked').value === 'return';
    $('.field-return').hidden = !ret;
    if (ret && !$('#returnDate').value) $('#returnDate').value = addDays($('#date').value || isoDay(30), 7);
  }));
  $('#flexible').addEventListener('change', () => {
    $('.field-flex').hidden = !$('#flexible').checked;
    if ($('#flexible').checked && !$('#flexUntil').value) $('#flexUntil').value = addDays($('#date').value || isoDay(30), 13);
  });
  $('#swapBtn').addEventListener('click', () => {
    const f = state.from, t = state.to;
    setPlace('from', t);
    setPlace('to', f);
  });
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const err = $('#formError');
    const ret = $('input[name="trip"]:checked').value === 'return';
    const flex = $('#flexible').checked;
    const q = {
      origin: state.from?.iata,
      destination: state.to?.iata,
      date: $('#date').value,
      returnDate: ret ? $('#returnDate').value : null,
      adults: +$('#adults').value,
      cabin: $('#cabin').value,
    };
    const until = $('#flexUntil').value;
    const problem = !q.origin ? 'Choose where you’re flying from.'
      : !q.destination ? 'Choose where you’re flying to.'
      : q.origin === q.destination ? 'Pick two different airports.'
      : !q.date ? 'Choose a departure date.'
      : ret && (!q.returnDate || q.returnDate < q.date) ? 'Choose a return date after your departure.'
      : flex && (!until || until <= q.date) ? 'Choose the last day of your flexible period, after the first.'
      : flex && daysBetween(q.date, until) > 13 ? 'Flexible periods can be up to 14 days.'
      : '';
    err.hidden = !problem;
    err.textContent = problem;
    if (problem) return;
    state.period = flex ? { from: q.date, to: until } : null;
    runSearch(q, { findCheapestDay: flex });
  });
}

const STEPS = [
  'Asking the airlines and travel sites for live seats…',
  'Comparing the same flights across sources…',
  'Converting currencies at today’s official rates…',
  'Applying the cards in your wallet…',
  'Checking live offers from Visa and Mastercard…',
];

const apiPost = async (path, body) => {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, wallet: state.wallet, sample: state.sample }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
};

async function runSearch(q, { findCheapestDay = false } = {}) {
  show('loading');
  state.q = q;
  state.cabins = null;
  state.calendar = null;
  state.stops = 'all';
  const from = state.byCode.get(q.origin), to = state.byCode.get(q.destination);
  drawStarmap($('#loadingMap'), { from, to, plane: true });
  $('#loadingRoute').textContent = findCheapestDay && state.period
    ? `${from.city} to ${to.city}, cheapest day between ${niceDate(state.period.from)} and ${niceDate(state.period.to)}`
    : `${from.city} to ${to.city}, ${niceDate(q.date)}${q.returnDate ? ` to ${niceDate(q.returnDate)}` : ''}`;
  const live = state.sample ? [{ id: 'sample', label: 'Sample fares preview', mode: 'sample' }] : state.config.providers.filter((p) => p.enabled);
  $('#sourceList').innerHTML = live.length
    ? live.map((p) => `<li data-src="${p.id}"><span class="dot" style="width:10px;height:10px;border-radius:50%;background:${SOURCE_COLORS[p.id] || '#999'}"></span><div><div class="name">${esc(p.label)}</div><div class="mode">${esc(p.mode === 'sandbox' ? 'Sandbox connection' : p.mode === 'sample' ? 'Made-up fares, clearly labelled' : SOURCE_NOTES[p.id] || 'Live')}</div></div><span class="state"><span class="spinner" aria-hidden="true"></span>Searching</span></li>`).join('')
    : '<li><div><div class="name">No fare sources are connected</div><div class="mode">Open Live connections to add one</div></div></li>';
  let i = 0;
  const step = $('#loadingStep');
  step.textContent = findCheapestDay ? 'Searching every day in your period…' : STEPS[0];
  const timer = setInterval(() => { i = (i + 1) % STEPS.length; if (!findCheapestDay) step.textContent = STEPS[i]; }, 1500);
  const started = Date.now();
  try {
    if (findCheapestDay) {
      const cal = await apiPost('/api/calendar', { ...q, from: state.period.from, to: state.period.to });
      state.calendar = cal;
      const best = cal.days.filter((d) => d.trueCostUsd != null).sort((a, b) => a.trueCostUsd - b.trueCostUsd)[0];
      if (best) {
        q = { ...q, date: best.date, returnDate: q.returnDate ? addDays(best.date, daysBetween(state.q.date, q.returnDate)) : null };
        state.q = q;
        step.textContent = `Cheapest day: ${niceDate(best.date)}. Loading its flights…`;
      }
    }
    const data = await apiPost('/api/search', q);
    const wait = Math.max(0, 2200 - (Date.now() - started));
    await new Promise((r) => setTimeout(r, reduceMotion ? 0 : wait));
    for (const s of data.sources) {
      const li = $(`#sourceList [data-src="${s.id}"] .state`);
      if (li) li.innerHTML = s.ok ? `${TICK}<span>${s.count} fares in ${(s.ms / 1000).toFixed(1)}s</span>` : `${CROSS}<span>No answer</span>`;
      await new Promise((r) => setTimeout(r, reduceMotion ? 0 : 280));
    }
    step.textContent = data.offers.length ? `Found ${data.offers.length} flights. Ranking by what you’ll really pay…` : 'No flights came back.';
    await new Promise((r) => setTimeout(r, reduceMotion ? 0 : 700));
    clearInterval(timer);
    state.data = data;
    state.sort = 'best';
    renderResults();
    show('results');
    loadCabins();
    loadMilesTeaser(q);
    if (!state.calendar) loadCalendar();
    else renderDateStrip();
  } catch (err) {
    clearInterval(timer);
    show('home');
    const e = $('#formError');
    e.hidden = false;
    e.textContent = `${err.message}. Check the airports and dates, then search again.`;
  }
}

// ---------- results ----------
function monogram(o) {
  const name = o.airline?.name || 'Airline';
  const code = (o.airline?.code || name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2)).toUpperCase();
  const h = hue(name);
  if (o.airline?.logo) return `<span class="monogram" style="background:hsl(${h} 30% 96%)"><img src="${esc(o.airline.logo)}" alt="" loading="lazy" /></span>`;
  return `<span class="monogram" style="background:linear-gradient(135deg,hsl(${h} 55% 38%),hsl(${(h + 40) % 360} 60% 52%))" aria-hidden="true">${esc(code)}</span>`;
}

const SOURCE_LABEL = (id) => (id === 'sample' ? 'Sample fare' : state.config.providers.find((p) => p.id === id)?.label || id);
const CABIN_LABEL = { economy: 'Economy', premium_economy: 'Premium Economy', business: 'Business', first: 'First' };
const maxStops = (o) => Math.max(...o.slices.map((s) => s.stops ?? 9));

function howText(ev) {
  const c = ev.bestCard;
  if (!c) return state.wallet.cards.length ? 'Ticket price. No card offer applies to this flight.' : 'Ticket price. Add your cards in Your wallet to see what you’d really pay.';
  const parts = [];
  if (c.networkOffer) parts.push(`${usd(c.networkOffer.usd)} off with a live ${c.network} offer`);
  if (c.rewardsLabel) parts.push(`earn ${c.rewardsLabel}${c.rewardsUsd != null ? ` (${usd(c.rewardsUsd)})` : ''}`);
  return `Pay with ${c.cardName}${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

function filteredOffers() {
  const all = state.data.offers;
  if (state.stops === 'direct') return all.filter((o) => maxStops(o) === 0);
  if (state.stops === 'one') return all.filter((o) => maxStops(o) <= 1);
  return all;
}

function renderResults() {
  const { query: q, offers, sources, usedSample, summary } = state.data;
  $('#resultsTitle').textContent = `${q.originAirport?.city || q.origin} to ${q.destinationAirport?.city || q.destination}`;
  $('#resultsSub').textContent = `${niceDate(q.date)}${q.returnDate ? ` to ${niceDate(q.returnDate)}` : ', one way'}, ${q.adults} ${q.adults > 1 ? 'travellers' : 'traveller'}, ${CABIN_LABEL[q.cabin]}`;
  $('#sampleBanner').hidden = !usedSample;
  $('#cabinHead').textContent = usedSample ? 'Every cabin, cheapest sample fare' : 'Every cabin, cheapest live fare';

  $('#sourcesBar').innerHTML = sources.map((s) => `<span class="chip"><span class="dot" style="background:${SOURCE_COLORS[s.id] || '#999'}"></span><b>${esc(s.id === 'sample' ? 'Sample preview' : s.label)}</b> ${s.ok ? `${s.count} fares` : 'no answer'}</span>`).join('')
    + (state.data.fx ? `<span class="chip">Rates: <b>ECB</b> ${esc(state.data.fx.date || '')}</span>` : '<span class="chip">Live exchange rates unavailable, so other currencies aren’t compared</span>')
    + (summary.maxSavingsUsd > 0.5 ? `<span class="chip">Up to <b>${usd(summary.maxSavingsUsd)}</b> saved with your wallet</span>` : '');

  $('#stopsFilter').innerHTML = [['all', 'All flights', summary.count], ['direct', 'Direct only', summary.direct], ['one', 'Up to 1 stop', summary.direct + summary.oneStop]]
    .map(([k, label, n]) => `<button type="button" role="tab" data-stops="${k}" aria-selected="${state.stops === k}">${label} <span class="n">${n}</span></button>`).join('');

  if (!offers.length) {
    $('#bestDeal').innerHTML = '';
    $('#flightList').innerHTML = '';
    $('#emptyState').hidden = false;
    $('#emptyState').innerHTML = !state.data.liveSourcesConfigured && !usedSample
      ? `<h3>No fare sources are connected yet</h3><p>Wingwise only shows real fares. Connect Sabre, Duffel or a travel site on the Live connections page, or preview the experience with clearly labelled sample fares.</p><div class="empty-actions"><button class="cta" type="button" data-go="connections">Open Live connections</button><button class="cta ghost" type="button" id="previewSample">Preview with sample fares</button></div>`
      : `<h3>No flights came back for this day</h3><p>${sources.map((s) => `${esc(s.label)}: ${s.ok ? 'no flights' : esc(s.error || 'no answer')}`).join('. ')}.</p><p>Try another day from the strip above, a nearby airport, or a different cabin.</p>`;
    $('#previewSample')?.addEventListener('click', () => { state.sample = true; runSearch(state.q); });
    return;
  }
  $('#emptyState').hidden = true;
  renderTicketAndList();
}

function renderTicketAndList() {
  const list = filteredOffers();
  const best = list.find((o) => o.eval.comparable) || list[0];
  if (!best) {
    $('#bestDeal').innerHTML = '';
    $('#flightList').innerHTML = `<li class="flight" style="cursor:default;display:block">No ${state.stops === 'direct' ? 'direct ' : ''}flights on this day. Try another day, or show all flights.</li>`;
    return;
  }
  const s0 = best.slices[0];
  const ev = best.eval;
  $('#bestDeal').innerHTML = `
    <article class="ticket" aria-label="Best way to fly">
      <div class="ticket-main">
        <p class="ticket-label">Your best way to fly${state.stops === 'direct' ? ', direct' : ''}</p>
        <div class="ticket-route">
          <div><div class="t">${hhmm(s0.departAt)}</div><div class="c">${esc(cityOf(s0.origin))}</div></div>
          <div class="path">${PLANE}</div>
          <div><div class="t">${hhmm(s0.arriveAt)}${dayShift(s0.departAt, s0.arriveAt) > 0 ? `<sup>+${dayShift(s0.departAt, s0.arriveAt)}</sup>` : ''}</div><div class="c">${esc(cityOf(s0.destination))}</div></div>
        </div>
        <p class="ticket-meta">${esc(best.airline.name)}, ${stopsText(s0.stops)}${s0.durationMin ? `, ${dur(s0.durationMin)}` : ''}. Found on ${esc(SOURCE_LABEL(best.source))}.</p>
      </div>
      <div class="ticket-side">
        ${ev.savingsUsd > 0.5 ? `<span class="save-pill">You save ${usd(ev.savingsUsd)}</span>` : ''}
        <div class="big-price">${ev.comparable ? usd(ev.trueCostUsd) : money(best.price)}</div>
        ${ev.savingsUsd > 0.5 ? `<div><span class="was">${usd(ev.stickerUsd)} ticket price</span></div>` : ''}
        <div class="how">${esc(howText(ev))}</div>
        <button class="cta" type="button" data-open="${esc(best.id)}">See details and upgrades</button>
      </div>
    </article>`;
  renderList();
}

function sortedOffers() {
  const list = [...filteredOffers()];
  const cost = (o) => (o.eval.comparable ? o.eval.trueCostUsd : Infinity);
  if (state.sort === 'cheapest') list.sort((a, b) => cost(a) - cost(b));
  if (state.sort === 'fastest') list.sort((a, b) => (a.slices[0].durationMin || 1e9) - (b.slices[0].durationMin || 1e9));
  return list;
}

function businessFor(o) {
  const b = state.cabins?.business?.byAirline;
  if (!b || state.q.cabin !== 'economy') return null;
  const hit = b[o.airline?.code] || Object.values(b).find((x) => x.airline === o.airline?.name);
  return hit && o.eval.comparable ? Math.round(hit.stickerUsd - o.eval.stickerUsd) : null;
}

function renderList() {
  const { tags } = state.data;
  $('#flightList').innerHTML = sortedOffers().map((o) => {
    const s = o.slices[0];
    const t = [];
    if (o.id === tags.best) t.push('<span class="tag good">Best overall</span>');
    if (o.id === tags.cheapest && o.id !== tags.best) t.push('<span class="tag good">Lowest true cost</span>');
    if (o.id === tags.cheapestDirect && o.id !== tags.best) t.push('<span class="tag good">Cheapest direct</span>');
    if (o.id === tags.fastest) t.push('<span class="tag">Fastest</span>');
    if (o.cheapestAcrossSources) t.push('<span class="tag good">Cheapest of all sources</span>');
    t.push(`<span class="tag src-${esc(o.source)}">${esc(SOURCE_LABEL(o.source))}</span>`);
    if (o.fareBrand) t.push(`<span class="tag">${esc(o.fareBrand)}</span>`);
    if (o.eval.bestCard?.networkOffer) t.push(`<span class="tag good">${esc(o.eval.bestCard.network)} offer applied</span>`);
    const stopsDots = s.stops ? Array.from({ length: s.stops }, (_, i) => `<i style="left:${((i + 1) / (s.stops + 1)) * 100}%"></i>`).join('') : '';
    const cmp = o.compare?.length ? `<div class="compare">${o.compare.map((c) => `${usd(c.usd)} on ${esc(SOURCE_LABEL(c.source))}`).join(', ')}</div>` : '';
    const biz = businessFor(o);
    return `<li class="flight" tabindex="0" data-open="${esc(o.id)}" aria-label="${esc(o.airline.name)}, ${hhmm(s.departAt)} to ${hhmm(s.arriveAt)}">
      ${monogram(o)}
      <div>
        <div class="times"><span>${hhmm(s.departAt)}</span><span class="line">${stopsDots}</span><span>${hhmm(s.arriveAt)}${dayShift(s.departAt, s.arriveAt) > 0 ? `<sup>+${dayShift(s.departAt, s.arriveAt)}</sup>` : ''}</span></div>
        <div class="meta">${esc(o.airline.name)}, ${stopsText(s.stops)}${s.durationMin ? `, ${dur(s.durationMin)}` : ''}</div>
        <div class="tags">${t.join('')}</div>
      </div>
      <div class="upgrade-col">${biz != null ? `<div class="upgrade">Business on ${esc(o.airline.name)}</div><div class="upgrade-price">${biz > 0 ? `+${usd(biz)}` : 'Same price or less'}</div>` : ''}</div>
      <div class="price-col">
        <div class="true">${o.eval.comparable ? usd(o.eval.trueCostUsd) : money(o.price)}</div>
        ${o.eval.savingsUsd > 0.5 ? `<div class="sticker">${money(o.price)} ticket</div><div class="saved">Save ${usd(o.eval.savingsUsd)}</div>` : `<div class="sticker">${o.eval.comparable && o.price.currency !== 'USD' ? `${money(o.price)} ticket` : 'Ticket price'}</div>`}
        ${cmp}
      </div>
    </li>`;
  }).join('');
}

// Cabin strip: the cheapest real fare in every cabin for this trip.
async function loadCabins() {
  const el = $('#cabinStrip');
  el.innerHTML = Object.keys(CABIN_LABEL).map((c) => `<div class="cabin-card${c === state.q.cabin ? ' on' : ''}"><span class="k">${CABIN_LABEL[c]}</span><span class="v shimmer">&nbsp;</span></div>`).join('');
  try {
    const { cabins } = await apiPost('/api/cabins', state.q);
    state.cabins = cabins;
    el.innerHTML = Object.keys(CABIN_LABEL).map((c) => {
      const x = cabins[c]?.cheapest;
      return `<button type="button" class="cabin-card${c === state.q.cabin ? ' on' : ''}" data-cabin="${c}" ${x ? '' : 'disabled'}>
        <span class="k">${CABIN_LABEL[c]}</span>
        <span class="v">${x ? `from ${usd(x.trueCostUsd)}` : 'No fares'}</span>
        <span class="a">${x ? esc(x.airline || '') : esc(`${cabins[c]?.count || 0} results`)}</span></button>`;
    }).join('');
    renderList();
  } catch {
    el.innerHTML = '<p class="estimate">Cabin prices are unavailable right now.</p>';
  }
}

// Date strip: the cheapest real fare on each nearby day (or each day of a flexible period).
async function loadCalendar() {
  const q = state.q;
  const today = isoDay(1);
  let from = addDays(q.date, -3);
  if (from < today) from = today;
  const to = addDays(from, 6);
  $('#dateStrip').innerHTML = Array.from({ length: 7 }, (_, i) => `<div class="day-chip"><span class="d">${niceDate(addDays(from, i), { weekday: 'short', day: 'numeric' })}</span><span class="p shimmer">&nbsp;</span></div>`).join('');
  try {
    state.calendar = await apiPost('/api/calendar', { ...q, from, to });
    renderDateStrip();
  } catch {
    $('#dateStrip').innerHTML = '<p class="estimate">Prices for nearby days are unavailable right now.</p>';
  }
}

function renderDateStrip() {
  const cal = state.calendar;
  if (!cal) return;
  const priced = cal.days.filter((d) => d.trueCostUsd != null);
  const low = priced.length ? Math.min(...priced.map((d) => d.trueCostUsd)) : null;
  $('#dateHead').textContent = state.period ? `Cheapest days between ${niceDate(cal.from)} and ${niceDate(cal.to)}` : 'Nearby days';
  $('#dateStrip').innerHTML = cal.days.map((d) => `
    <button type="button" class="day-chip${d.date === state.q.date ? ' on' : ''}${d.trueCostUsd != null && d.trueCostUsd === low ? ' low' : ''}" data-day="${d.date}" ${d.count ? '' : 'disabled'}>
      <span class="d">${niceDate(d.date, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
      <span class="p">${d.trueCostUsd != null ? usd(d.trueCostUsd) : 'No fares'}</span>
      ${d.directUsd != null ? `<span class="x">Direct ${usd(d.directUsd)}</span>` : d.count ? '<span class="x">No direct</span>' : ''}
      ${d.awards?.business ? `<span class="x">Business ${(d.awards.business / 1000).toFixed(0)}k miles</span>` : ''}
    </button>`).join('')
    + (cal.awardsError ? `<p class="estimate">Award seats: ${esc(cal.awardsError)}</p>` : '');
}

function wireResults() {
  $('.sort-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    state.sort = b.dataset.sort;
    $$('.sort-tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderList();
  });
  $('#stopsFilter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-stops]');
    if (!b) return;
    state.stops = b.dataset.stops;
    $$('#stopsFilter button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderTicketAndList();
  });
  $('#cabinStrip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cabin]');
    if (!b || b.dataset.cabin === state.q.cabin) return;
    $('#cabin').value = b.dataset.cabin;
    runSearch({ ...state.q, cabin: b.dataset.cabin });
  });
  $('#dateStrip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]');
    if (!b || b.dataset.day === state.q.date) return;
    const q = state.q;
    const keep = state.calendar;
    runSearch({ ...q, date: b.dataset.day, returnDate: q.returnDate ? addDays(b.dataset.day, daysBetween(q.date, q.returnDate)) : null }).then(() => {
      if (state.period && keep) { state.calendar = keep; renderDateStrip(); }
    });
  });
  $('#sampleOff').addEventListener('click', () => { state.sample = false; runSearch(state.q); });
  const open = (e) => {
    const el = e.target.closest('[data-open]');
    if (el) openDetails(el.dataset.open);
  };
  $('#viewResults').addEventListener('click', open);
  $('#flightList').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e); } });
}

// ---------- details drawer ----------
let lastFocus = null;
function openDrawer(id) {
  lastFocus = document.activeElement;
  $('#scrim').hidden = false;
  $(`#${id}`).hidden = false;
  $(`#${id} .drawer-close`).focus();
}
function closeDrawers() {
  $('#scrim').hidden = true;
  $('#drawer').hidden = true;
  $('#walletDrawer').hidden = true;
  lastFocus?.focus?.();
}
$('#scrim').addEventListener('click', closeDrawers);
$('#drawerClose').addEventListener('click', closeDrawers);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawers(); });

function openDetails(id) {
  const o = state.data.offers.find((x) => x.id === id);
  if (!o) return;
  state.offer = o;
  const ev = o.eval;
  const s = o.slices[0];
  const segs = s.segments?.length ? s.segments : [];
  const itin = [
    `<li><div class="when">${hhmm(s.departAt)} ${esc(cityOf(s.origin))} (${esc(s.origin)})</div><div class="what">${niceDate(s.departAt)}${segs[0]?.flight ? `, flight ${esc(segs[0].flight)}` : ''}${segs[0]?.aircraft ? `, aircraft ${esc(segs[0].aircraft)}` : ''}</div></li>`,
    ...segs.slice(1).map((g) => `<li><div class="when">Change in ${esc(cityOf(g.from))}</div><div class="what">Departs ${hhmm(g.departAt)}${g.flight ? `, flight ${esc(g.flight)}` : ''}</div></li>`),
    `<li><div class="when">${hhmm(s.arriveAt)} ${esc(cityOf(s.destination))} (${esc(s.destination)})</div><div class="what">${niceDate(s.arriveAt)}${s.durationMin ? `, ${dur(s.durationMin)} in total` : ''}</div></li>`,
  ].join('');

  let money_ = '';
  if (ev.comparable) {
    const bc = ev.bestCard;
    const max = ev.stickerUsd || 1;
    const rows = [['Ticket price', ev.stickerUsd, 'var(--navy)']];
    if (bc?.networkOffer) rows.push([`${bc.network} offer (live)`, -bc.networkOffer.usd, '#3ddc97']);
    if (bc?.rewardsUsd) rows.push([`Rewards on ${bc.cardName}`, -bc.rewardsUsd, 'var(--lavender)']);
    const wf = rows.map(([label, v, col]) => `<div class="wf-row"><span>${esc(label)}</span><span class="wf-bar"><i style="left:0;width:${Math.min(100, (Math.abs(v) / max) * 100)}%;background:${col}"></i></span><span class="amt">${v < 0 ? '−' : ''}${usd(Math.abs(v), 2)}</span></div>`).join('')
      + `<div class="wf-row total"><span>What you really pay</span><span class="wf-bar"><i style="left:0;width:${(ev.trueCostUsd / max) * 100}%;background:var(--good)"></i></span><span class="amt">${usd(ev.trueCostUsd, 2)}</span></div>`;
    const cardsHtml = ev.cardOptions.length
      ? ev.cardOptions.map((c) => {
          const card = state.wallet.cards.find((w) => w.id === c.cardId) || { network: 'Other' };
          const col = CARD_COLORS[card.network] || CARD_COLORS.Other;
          const rec = bc && c.cardId === bc.cardId && ev.savingsUsd > 0;
          return `<div class="opt${rec ? ' rec' : ''}"><span class="mini-card" style="background:linear-gradient(135deg,${col[0]},${col[1]})"></span><div><div class="t">${esc(c.cardName)}${rec ? ' (best)' : ''}</div><div class="d">${c.networkOffer ? `${usd(c.networkOffer.usd)} off with “${esc(c.networkOffer.title)}”, ` : ''}${c.rewardsLabel ? `earn ${esc(c.rewardsLabel)}` : 'no rewards entered'}${c.rewardsLabel && c.rewardsUsd == null ? ' (add a value per point to count it)' : ''}</div></div><div class="v">${usd(c.netUsd)}</div></div>`;
        }).join('')
      : `<div class="opt"><div style="flex:1"><div class="t">Add your cards to see your true cost</div><div class="d">Enter each card’s rewards on flights in Your wallet. Wingwise applies them, plus any live Visa or Mastercard offers.</div></div><button class="back" type="button" data-wallet>Open wallet</button></div>`;
    money_ = `<h4>${ev.savingsUsd > 0.5 ? `How you save ${usd(ev.savingsUsd)}` : 'What it costs'}</h4><div class="waterfall">${wf}</div><h4>Ways to pay, compared</h4><div class="option-cards">${cardsHtml}</div>`;
  } else {
    money_ = `<h4>Price</h4><p class="estimate">${money(o.price)}. Live exchange rates are unavailable, so this fare isn’t compared with fares in other currencies.</p>`;
  }

  const canBook = o.bookable;
  $('#drawerBody').innerHTML = `
    <h3 id="drawerTitle">${esc(o.airline.name)} to ${esc(cityOf(s.destination))}</h3>
    <p class="sub">${esc(o.cabin)}${o.fareBrand ? `, ${esc(o.fareBrand)} fare` : ''}${o.bookingClass ? `, booking class ${esc(o.bookingClass)}` : ''}. Found on ${esc(SOURCE_LABEL(o.source))}.</p>
    <h4>Your journey</h4>
    <ol class="itin">${itin}</ol>
    ${money_}
    ${renderNetworkOffers(ev)}
    <h4>Upgrade options</h4>
    <div id="upgradeBox"><p class="estimate">Checking live fares in higher cabins${state.config.awards?.enabled ? ' and award seats' : ''}…</p></div>
    <h4>Fare details</h4>
    <div class="facts">
      <div class="fact"><b>${o.checkedBags == null ? 'Not stated by source' : o.checkedBags ? `${o.checkedBags} checked bag${o.checkedBags > 1 ? 's' : ''}` : 'Cabin bag only'}</b>Baggage</div>
      <div class="fact"><b>${o.refundable == null ? 'Not stated by source' : o.refundable ? 'Refundable' : 'Non-refundable'}</b>Refunds</div>
      <div class="fact"><b>${esc(stopsText(s.stops) || '–')}</b>Stops</div>
      <div class="fact"><b>${o.seatsAvailable != null ? `${o.seatsAvailable} left at this price` : money(o.price)}</b>${o.seatsAvailable != null ? 'Seats (from GDS)' : 'Ticket price from source'}</div>
    </div>
    <div style="margin-top:22px">
      ${canBook
        ? `<button class="cta" type="button" id="toCheckout">Book${ev.comparable ? ` for ${usd(ev.trueCostUsd)} true cost` : ''}</button>`
        : o.bookingUrl
          ? `<a class="cta" style="text-decoration:none" href="${esc(o.bookingUrl)}" target="_blank" rel="noopener">Continue on ${esc(SOURCE_LABEL(o.source))}</a>${ev.bestCard ? `<p class="estimate">Pay with ${esc(ev.bestCard.cardName)} to get these savings.</p>` : ''}`
          : `<p class="estimate">${o.source === 'sabre' ? 'Booking Sabre fares (PNR and ticketing) needs Sabre production access, which comes with the commercial agreement.' : 'Booking for this source opens in the next phase.'}</p>`}
    </div>`;
  openDrawer('drawer');
  $('#toCheckout')?.addEventListener('click', () => { closeDrawers(); startCheckout(); });
  loadUpgrades(o);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-wallet]')) { closeDrawers(); renderWallet(); openDrawer('walletDrawer'); } });

async function loadUpgrades(o) {
  const box = $('#upgradeBox');
  try {
    const u = await apiPost('/api/upgrades', { ...state.q, offerId: o.id });
    if (state.offer !== o) return;
    const rows = [];
    for (const p of u.paid) {
      rows.push(`<div class="opt"><div style="flex:1"><div class="t">${CABIN_LABEL[p.cabin]} on ${esc(o.airline.name)}</div>
        <div class="d">${p.sameFlight ? 'Same flight' : `Departs ${hhmm(p.departAt)}`}, ${p.source === 'sample' ? 'sample' : 'live'} fare ${usd(p.cabinFareUsd)}${p.source === 'sample' ? '' : ` on ${esc(SOURCE_LABEL(p.source))}`}${p.withCardOffer ? `. With “${esc(p.withCardOffer.title)}” on ${esc(p.withCardOffer.cardName)}: ${p.withCardOffer.upgradeUsd > 0 ? `+${usd(p.withCardOffer.upgradeUsd)}` : 'no extra cost'}` : ''}</div></div>
        <div class="v">${p.upgradeUsd > 0 ? `+${usd(p.upgradeUsd)}` : 'Same or less'}</div></div>`);
    }
    if (Array.isArray(u.points)) {
      for (const a of u.points) {
        rows.push(`<div class="opt${a.affordable ? ' rec' : ''}"><div style="flex:1"><div class="t">${CABIN_LABEL[a.cabin]} with ${esc(a.program)} miles${a.sameAirline ? ` on ${esc(o.airline.name)}` : ''}</div>
          <div class="d">${a.miles.toLocaleString('en-US')} miles${a.taxesUsd != null ? ` + ${usd(a.taxesUsd)} taxes` : ''}, ${a.airlines.length ? `flown by ${esc(a.airlines.join(', '))}` : 'airline not stated'}, ${a.direct ? 'direct' : 'with a stop'}${a.seats ? `, ${a.seats} seats` : ''}.
          ${a.yourBalance != null ? (a.affordable ? `You have ${a.yourBalance.toLocaleString('en-US')} miles.` : `You have ${a.yourBalance.toLocaleString('en-US')}, short by ${(a.miles - a.yourBalance).toLocaleString('en-US')}.`) : 'Not in your wallet.'}
          ${a.centsPerMile != null ? `Worth ${a.centsPerMile}¢ a mile against today’s cash fare.` : ''}</div></div>
          <div class="v">${(a.miles / 1000).toFixed(0)}k</div></div>`);
      }
    }
    const notes = [];
    if (!u.paid.length) notes.push('No higher-cabin fare on this airline came back from the connected sources for this trip.');
    if (!u.awardsConnected) notes.push('Connect Seats.aero to see real award seats you can book with points.');
    else if (u.awardsError) notes.push(`Award seats unavailable: ${esc(u.awardsError)}`);
    else if (Array.isArray(u.points) && !u.points.length) notes.push('No Business or First award seats are available on this day.');
    box.innerHTML = `<div class="option-cards">${rows.join('')}</div>${notes.length ? `<p class="estimate">${notes.join(' ')}</p>` : ''}<p class="estimate">${u.usedSample || o.source === 'sample' ? 'Sample preview: these prices are made up.' : 'Prices are live fares and award seats from the sources shown. Airlines confirm upgrades at booking.'}</p>`;
  } catch (err) {
    if (state.offer === o) box.innerHTML = `<p class="estimate">Upgrade options are unavailable right now (${esc(err.message)}).</p>`;
  }
}

// ---------- checkout ----------
function startCheckout() {
  const o = state.offer;
  const ev = o.eval;
  const s = o.slices[0];
  state.payWith = ev.bestCard?.cardId || 'other';
  $('#checkoutSub').textContent = `${o.airline.name}, ${cityOf(s.origin)} to ${cityOf(s.destination)}, ${niceDate(s.departAt)}`;
  // Test traveller for sandbox bookings (Duffel test mode accepts any well-formed details).
  const set = (id, v) => { if (!$(id).value) $(id).value = v; };
  set('#givenName', 'Alex'); set('#familyName', 'Morgan'); set('#bornOn', '1990-04-12');
  set('#email', 'alex.morgan@example.com'); set('#phone', '+442080160508');
  $('#gender').value = 'f';
  const opts = [
    ...ev.cardOptions.map((c) => {
      const card = state.wallet.cards.find((x) => x.id === c.cardId) || { network: 'Other' };
      return { id: c.cardId, color: CARD_COLORS[card.network] || CARD_COLORS.Other, title: c.cardName, desc: [c.networkOffer ? `${usd(c.networkOffer.usd)} off now` : '', c.rewardsLabel ? `earn ${c.rewardsLabel}` : ''].filter(Boolean).join(', ') || 'No rewards entered', total: c.chargedUsd };
    }),
    { id: 'other', color: CARD_COLORS.Other, title: 'Another card', desc: 'Pay the ticket price', total: ev.stickerUsd },
  ];
  $('#payOptions').innerHTML = opts.map((p) => `<label class="pay"><input type="radio" name="pay" value="${esc(p.id)}" ${p.id === state.payWith ? 'checked' : ''}/><span class="mini-card" style="width:46px;height:30px;border-radius:6px;background:linear-gradient(135deg,${p.color[0]},${p.color[1]})"></span><span><b>${esc(p.title)}</b><br/><small style="color:var(--muted)">${esc(p.desc)}</small></span><span style="margin-left:auto;font-weight:600">${p.total != null ? usd(p.total) : money(o.price)}</span></label>`).join('');
  $$('#payOptions input').forEach((r) => r.addEventListener('change', () => { state.payWith = r.value; renderSummary(); }));
  const sandbox = o.source === 'duffel' ? state.config.providers.find((p) => p.id === 'duffel')?.mode === 'sandbox' : o.source === 'sample';
  $('#bookNote').textContent = o.source === 'sample' ? 'Sample preview: nothing is booked.' : sandbox ? 'Duffel test mode: a real sandbox order is created, no money is taken and no ticket is issued.' : 'Your card is charged by the airline when you confirm.';
  renderSummary();
  show('checkout');
}

function renderSummary() {
  const o = state.offer;
  const ev = o.eval;
  const s = o.slices[0];
  const c = ev.cardOptions.find((x) => x.cardId === state.payWith);
  const lines = [['Ticket price', ev.comparable ? usd(ev.stickerUsd, 2) : money(o.price)]];
  if (c?.networkOffer) lines.push([`${c.network} offer (live)`, `−${usd(c.networkOffer.usd, 2)}`, 'green']);
  if (c?.rewardsLabel) lines.push([`You earn ${c.rewardsLabel}`, c.rewardsUsd != null ? `worth ${usd(c.rewardsUsd, 2)}` : '', 'green']);
  const due = c ? c.chargedUsd : ev.stickerUsd;
  $('#checkoutSummary').innerHTML = `
    <h3>${esc(cityOf(s.origin))} to ${esc(cityOf(s.destination))}</h3>
    <p class="sub" style="margin-bottom:14px">${hhmm(s.departAt)} to ${hhmm(s.arriveAt)}, ${niceDate(s.departAt)}<br/>${esc(o.airline.name)}, ${esc(o.cabin)}</p>
    ${lines.map(([k, v, cls]) => `<div class="line-item ${cls || ''}"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
    <div class="line-item total"><span>Due today</span><span>${due != null ? usd(due, 2) : money(o.price)}</span></div>
    <div class="trust">
      <div>${SHIELD}<span>Wingwise never asks for or stores your card number in this prototype.</span></div>
      <div>${SHIELD}<span>${o.source === 'duffel' ? 'Booked through Duffel with the airline. Your reference comes from their system.' : 'Booked with the source shown on the fare.'}</span></div>
      <div>${SHIELD}<span>Every number above comes from a live source or your own wallet.</span></div>
    </div>`;
  $('#bookBtn').textContent = due != null ? `Confirm and book, ${usd(due, 2)} today` : 'Confirm and book';
}

function wireCheckout() {
  $('#paxForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#paxError');
    const p = { givenName: $('#givenName').value.trim(), familyName: $('#familyName').value.trim(), bornOn: $('#bornOn').value, gender: $('#gender').value, title: $('#gender').value === 'f' ? 'ms' : 'mr', email: $('#email').value.trim(), phone: $('#phone').value.replace(/[^\d+]/g, '') };
    const missing = !p.givenName ? 'first name' : !p.familyName ? 'last name' : !p.bornOn ? 'date of birth' : !/^\S+@\S+\.\S+$/.test(p.email) ? 'a valid email' : !/^\+\d{7,15}$/.test(p.phone) ? 'a phone number with country code, like +44…' : '';
    err.hidden = !missing;
    err.textContent = missing ? `Add ${missing}.` : '';
    if (missing) return;
    const btn = $('#bookBtn');
    btn.disabled = true;
    btn.textContent = 'Booking with the airline…';
    try {
      const data = await apiPost('/api/book', { offerId: state.offer.id, passenger: p });
      if (data.status === 'handoff' && data.bookingUrl) {
        window.open(data.bookingUrl, '_blank', 'noopener');
        btn.disabled = false;
        renderSummary();
        return;
      }
      renderDone(data, p);
    } catch (ex) {
      err.hidden = false;
      err.textContent = `${ex.message}. Nothing was charged. Try again, or pick another flight.`;
      btn.disabled = false;
      renderSummary();
    }
  });
}

// ---------- confirmation ----------
function renderDone(data, p) {
  const o = state.offer;
  const s = o.slices[0];
  const ev = o.eval;
  $('#doneSub').textContent = `${cityOf(s.destination)} is booked. Your confirmation is on its way to ${p.email}.`;
  const photo = photoFor(s.destination);
  const top = photo
    ? `<div class="pass-top pass-photo">${imgTag({ ...photo }, '')}<span class="brand">Wingwise</span><span class="pass-photo-line">${esc(cityOf(s.destination))} is waiting<small>${esc(photo.credit.name)} on Unsplash</small></span><span>${esc(o.airline.name)}</span></div>`
    : `<div class="pass-top"><span class="brand">Wingwise</span><span>${esc(o.airline.name)}</span></div>`;
  $('#boardingPass').innerHTML = `
    <article class="pass" aria-label="Booking confirmation">
      ${top}
      <div class="pass-main">
        <div class="pass-route">
          <div><div class="t">${esc(s.origin)}</div><div class="c">${esc(cityOf(s.origin))}</div></div>
          <div class="path">${PLANE}</div>
          <div><div class="t">${esc(s.destination)}</div><div class="c">${esc(cityOf(s.destination))}</div></div>
        </div>
        <div class="pass-grid">
          <div><div class="k">Passenger</div><div class="v">${esc(p.givenName)} ${esc(p.familyName)}</div></div>
          <div><div class="k">Date</div><div class="v">${niceDate(s.departAt)}</div></div>
          <div><div class="k">Departs</div><div class="v">${hhmm(s.departAt)}</div></div>
          <div><div class="k">Flight</div><div class="v">${esc(s.segments?.[0]?.flight || '–')}</div></div>
          <div><div class="k">Cabin</div><div class="v">${esc(o.cabin)}</div></div>
          <div><div class="k">Arrives</div><div class="v">${hhmm(s.arriveAt)}</div></div>
        </div>
      </div>
      <div class="pass-side">
        <div><div class="k" style="font-size:12px;color:var(--muted)">Booking reference</div><div class="pnr">${esc(data.bookingReference || '–')}</div></div>
        <div class="barcode" aria-hidden="true"></div>
        <div style="font-size:12px;color:var(--muted)">${data.source === 'duffel' ? `Duffel order ${esc(data.orderId)}${data.liveMode === false ? ' (test mode)' : ''}` : 'Sample preview, nothing booked'}</div>
      </div>
    </article>
    ${ev.savingsUsd > 0.5 ? `<div class="saved-banner">${TICK}<span>You saved ${usd(ev.savingsUsd)} on this trip</span></div>` : ''}`;
  show('done');
  confetti();
}

function confetti() {
  if (reduceMotion) return;
  const c = $('#confetti');
  const ctx = c.getContext('2d');
  const r = c.getBoundingClientRect();
  c.width = r.width * devicePixelRatio;
  c.height = r.height * devicePixelRatio;
  ctx.scale(devicePixelRatio, devicePixelRatio);
  const colors = ['#f6b48a', '#b9a7e8', '#6fa8dc', '#23885f', '#1b2a4a'];
  const bits = Array.from({ length: 140 }, () => ({ x: r.width / 2 + (Math.random() - 0.5) * 200, y: r.height * 0.3, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 4, s: Math.random() * 6 + 4, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: colors[Math.floor(Math.random() * colors.length)] }));
  let frames = 0;
  (function tick() {
    ctx.clearRect(0, 0, r.width, r.height);
    for (const b of bits) {
      b.vy += 0.32; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.a += b.va;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.c; ctx.fillRect(-b.s / 2, -b.s / 4, b.s, b.s / 2); ctx.restore();
    }
    if (++frames < 220) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, r.width, r.height);
  })();
}

// ---------- wallet editor ----------
function renderWallet() {
  const w = state.wallet;
  const cards = w.cards.map((c, i) => {
    const col = CARD_COLORS[c.network] || CARD_COLORS.Other;
    const perk = c.kind === 'cashback' ? `${c.rate}% cashback on flights` : `${c.rate} points per $1 on flights${c.pointValueCents != null && c.pointValueCents !== '' ? `, you value a point at ${c.pointValueCents}¢` : ''}`;
    return `<div class="wcard" style="background:linear-gradient(135deg,${col[0]},${col[1]})"><div><div class="n">${esc(c.name)}</div><div class="perk">${esc(perk)}</div></div>
      <div style="display:flex;justify-content:space-between;align-items:end"><span>${c.pointsBalance ? `${Number(c.pointsBalance).toLocaleString('en-US')} points` : ''}</span><span>${esc(c.network)} <button class="wremove" type="button" data-remove-card="${i}" aria-label="Remove ${esc(c.name)}">Remove</button></span></div></div>`;
  }).join('');
  const miles = w.miles.map((m, i) => `<div class="wcard" style="background:linear-gradient(135deg,#b45309,#f59e0b)"><div><div class="n">${esc(m.programme)}</div><div class="perk">Seats.aero programme: ${esc(m.source || 'not set')}</div></div>
      <div style="display:flex;justify-content:space-between;align-items:end"><span class="num" style="font-size:24px;letter-spacing:0">${Number(m.balance || 0).toLocaleString('en-US')} miles</span><button class="wremove" type="button" data-remove-miles="${i}">Remove</button></div></div>`).join('');
  $('#walletBody').innerHTML = `
    <h3 id="walletTitle">Your wallet</h3>
    <p class="sub">Add the cards and miles you actually hold. Wingwise uses only what you enter here, plus live offers from Visa and Mastercard. It stays in this browser and is never stored on our server.</p>
    <h4>Cards</h4>
    ${cards || '<p class="estimate">No cards yet.</p>'}
    <form class="wform" id="cardForm">
      <div class="row2"><div class="field"><label for="wcName">Card name</label><input id="wcName" required placeholder="e.g. Sapphire Preferred" /></div>
      <div class="field"><label for="wcNet">Network</label><select id="wcNet"><option>Visa</option><option>Mastercard</option><option>Amex</option><option>Other</option></select></div></div>
      <div class="row2"><div class="field"><label for="wcKind">Rewards on flights</label><select id="wcKind"><option value="points">Points per $1</option><option value="cashback">Cashback %</option></select></div>
      <div class="field"><label for="wcRate">Rate on flights</label><input id="wcRate" type="number" step="0.1" min="0" max="30" required placeholder="e.g. 3" /></div></div>
      <div class="row2"><div class="field"><label for="wcValue">Your value per point, ¢ (optional)</label><input id="wcValue" type="number" step="0.1" min="0" max="10" placeholder="Optional" /></div>
      <div class="field"><label for="wcBal">Points balance (optional)</label><input id="wcBal" type="number" min="0" step="1" /></div></div>
      <button class="cta ghost" type="submit">Add card</button>
    </form>
    <h4>Miles</h4>
    ${miles || '<p class="estimate">No miles yet.</p>'}
    <form class="wform" id="milesForm">
      <div class="row2"><div class="field"><label for="wmName">Programme name</label><input id="wmName" required placeholder="e.g. United MileagePlus" /></div>
      <div class="field"><label for="wmSrc">Seats.aero programme code</label><input id="wmSrc" list="programList" required placeholder="e.g. united" /><datalist id="programList">${SEATS_AERO_PROGRAMS.map((p) => `<option value="${p}">`).join('')}</datalist></div></div>
      <div class="field"><label for="wmBal">Balance</label><input id="wmBal" type="number" min="0" step="1" required /></div>
      <button class="cta ghost" type="submit">Add miles</button>
    </form>
    <h4>Live offers from your card networks</h4>
    <div class="net-offers" id="walletOffers"><p class="estimate">Loading offers…</p></div>`;
  $('#cardForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.wallet.cards.push({ id: `c${Date.now()}`, name: $('#wcName').value.trim(), network: $('#wcNet').value, kind: $('#wcKind').value, rate: Number($('#wcRate').value), pointValueCents: $('#wcValue').value === '' ? null : Number($('#wcValue').value), pointsBalance: $('#wcBal').value === '' ? null : Number($('#wcBal').value) });
    saveWallet(); renderWallet(); walletChanged();
  });
  $('#milesForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.wallet.miles.push({ id: `m${Date.now()}`, programme: $('#wmName').value.trim(), source: $('#wmSrc').value.trim().toLowerCase(), balance: Number($('#wmBal').value) });
    saveWallet(); renderWallet(); walletChanged();
  });
  fetch('/api/offers').then((r) => r.json()).then((co) => {
    const el = $('#walletOffers');
    if (!el) return;
    if (!co.sources?.length) { el.innerHTML = '<p class="estimate">No card networks connected yet. See Live connections.</p>'; return; }
    el.innerHTML = (co.offers || []).slice(0, 6).map((n) => `<div class="net-offer"><span class="net-badge ${esc(n.network)}">${esc(n.network)}</span><div><div class="t">${esc(n.title)}</div><div class="d">${esc(n.merchant || 'Any merchant')}${n.validTo ? `, until ${niceDate(n.validTo, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</div></div></div>`).join('')
      || `<p class="estimate">${co.sources.map((s) => `${esc(s.label)}: ${s.ok ? 'no offers' : esc(s.error || 'no answer')}`).join('. ')}</p>`;
  }).catch(() => { const el = $('#walletOffers'); if (el) el.innerHTML = '<p class="estimate">Offers unavailable right now.</p>'; });
}
document.addEventListener('click', (e) => {
  const rc = e.target.closest('[data-remove-card]');
  const rm = e.target.closest('[data-remove-miles]');
  if (rc) { state.wallet.cards.splice(+rc.dataset.removeCard, 1); saveWallet(); renderWallet(); walletChanged(); }
  if (rm) { state.wallet.miles.splice(+rm.dataset.removeMiles, 1); saveWallet(); renderWallet(); walletChanged(); }
});
// Re-price the current results with the updated wallet (fares come from the server's short cache).
let walletTimer = null;
function walletChanged() {
  $('#walletBtn .wallet-count').textContent = String(state.wallet.cards.length + state.wallet.miles.length);
  if (!state.data || !state.q) return;
  clearTimeout(walletTimer);
  walletTimer = setTimeout(async () => {
    try {
      state.data = await apiPost('/api/search', state.q);
      renderResults();
      loadCabins();
    } catch { /* keep current results */ }
  }, 300);
}
$('#walletBtn').addEventListener('click', () => { renderWallet(); openDrawer('walletDrawer'); });
document.addEventListener('click', (e) => { if (e.target.closest('[data-close-wallet]')) closeDrawers(); });

// ---------- live card-network offers ----------
function renderNetworkOffers(ev) {
  const co = state.data?.cardOffers;
  if (!co || !co.sources?.length) return '';
  const applied = new Set(ev.cardOptions.map((c) => c.networkOffer?.id).filter(Boolean));
  const list = co.offers.slice(0, 4);
  const srcLine = co.sources.map((s) => `${esc(s.label)}${s.mode === 'sandbox' ? ' sandbox' : ''}: ${s.ok ? `${s.count} live offers` : 'no answer'}`).join(', ');
  return `<h4>Live offers on your card networks</h4>
    <p class="estimate" style="margin:-4px 0 10px">${srcLine}. A travel offer with a clear discount is applied when you hold a card on that network.</p>
    <div class="net-offers">${list.length ? list.map((n) => `
      <div class="net-offer${applied.has(n.id) ? ' applied' : ''}">
        <span class="net-badge ${esc(n.network)}">${esc(n.network)}</span>
        <div><div class="t">${esc(n.title)}${applied.has(n.id) ? ' (applied)' : ''}</div>
        <div class="d">${esc(n.merchant || 'Any merchant')}${n.validTo ? `, until ${niceDate(n.validTo, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}${n.travel ? ', travel' : ''}</div></div>
      </div>`).join('') : '<p class="estimate">No offers returned right now.</p>'}</div>`;
}

// ---------- live connections page ----------
const CONN_GROUPS = [
  { title: 'Flights', line: 'Where fares come from. Sabre is a global distribution system used by travel agencies worldwide.', ids: ['sabre', 'duffel', 'lastminute', 'expedia'] },
  { title: 'Card offers', line: 'Where promotions come from. Offers flow straight into the savings maths.', ids: ['visa', 'mastercard'] },
  { title: 'Points and rates', line: 'Real award seats for upgrades with points, and official exchange rates for comparing currencies.', ids: ['seatsaero', 'fx'] },
];
const MONO = { sabre: 'SB', duffel: 'DF', lastminute: 'LM', expedia: 'EX', visa: 'VI', mastercard: 'MC', seatsaero: 'SA', fx: '€$' };

async function loadConnections() {
  const btn = $('#connTest');
  btn.disabled = true;
  btn.textContent = 'Testing connections…';
  $('#connTime').textContent = '';
  if (!$('#connBody').innerHTML) $('#connBody').innerHTML = '<p class="sub">Contacting each system…</p>';
  try {
    const res = await fetch('/api/integrations');
    renderConnections(await res.json());
  } catch {
    $('#connBody').innerHTML = '<p class="form-error">Couldn’t reach the Wingwise server. Start it with npm start and try again.</p>';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Test all connections';
  }
}

function renderConnections(data) {
  const byId = new Map((data.items || []).map((i) => [i.id, i]));
  $('#connTime').textContent = data.checkedAt ? `Checked ${new Date(data.checkedAt).toLocaleTimeString()}` : '';
  const row = (i) => {
    const st = !i.configured ? '<span class="pill off">Not set up</span>' : i.ok ? `<span class="pill ok">${TICK}Connected, ${i.ms} ms</span>` : '<span class="pill err">Error</span>';
    const env = i.configured ? `<span class="pill env">${i.mode === 'sandbox' ? 'Sandbox' : i.mode === 'live' ? 'Live' : esc(i.mode)}</span>` : '';
    const detail = !i.configured
      ? (i.needs?.length ? `Add ${i.needs.map((n) => `<code>${esc(n)}</code>`).join(' ')} to .env` : (i.note ? esc(i.note) : 'Turned off'))
      : i.ok ? esc(i.detail || '') : esc(i.error || 'No answer');
    const sample = i.ok && i.sample?.length ? `<div class="sample">${i.sample.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : '';
    return `<div class="conn-row"><span class="logo" style="background:${SOURCE_COLORS[i.id] || '#555'}">${MONO[i.id] || ''}</span>
      <div><div class="name">${esc(i.label)}</div><div class="kind">${esc(i.kind || '')}</div><div class="detail">${detail}</div>${sample}</div>
      <div class="conn-state">${st}${env}</div></div>`;
  };
  $('#connBody').innerHTML = CONN_GROUPS.map((g) => `<section class="conn-group"><h3>${g.title}</h3><p>${g.line}</p>${g.ids.map((id) => byId.get(id)).filter(Boolean).map(row).join('')}</section>`).join('')
    + '<div class="conn-note">Sandbox connections use each provider’s official test environment: real APIs, real authentication and real response formats, with test data. Production keys come with commercial agreements in Phase 1.</div>';
}
$('#connTest').addEventListener('click', loadConnections);

// ---------- your keys (upload keys.txt and certificates to this server) ----------
const fileToBase64 = (file) => file.arrayBuffer().then((buf) => {
  let bin = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
});

async function setupKeysPanel() {
  const toggle = $('#keysToggle');
  const panel = $('#keysPanel');
  toggle.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (panel.hidden) return;
    try {
      const st = await (await fetch('/api/admin/status')).json();
      if (st.standalone) {
        panel.innerHTML = '<h3>Your keys</h3><p class="sub">This is the single-file version, which can’t hold keys. Open Wingwise from its web address (or the Start Wingwise launcher) to add keys.</p>';
        return;
      }
      $('#adminPassField').hidden = !st.passwordRequired;
      if (!st.canUseHere) {
        $('#keysError').hidden = false;
        $('#keysError').textContent = 'To add keys from the website, set an ADMIN_PASSWORD on the server first (see the README).';
      }
    } catch { /* status unavailable */ }
  });
  $('#keysFile').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 64 * 1024) { $('#keysFileName').textContent = 'That file is too large to be a keys file.'; return; }
    $('#keysText').value = await f.text();
    $('#keysFileName').textContent = `${f.name} loaded. Check the lines below, then save.`;
  });
  $('#certFiles').addEventListener('change', (e) => {
    const names = [...e.target.files].map((f) => f.name);
    $('#certNames').textContent = names.length ? names.join(', ') : 'Visa certificate and key, Mastercard signing key (optional)';
  });
  panel.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#keysError');
    const ok = $('#keysOk');
    err.hidden = true;
    ok.hidden = true;
    const btn = $('#keysSave');
    btn.disabled = true;
    btn.textContent = 'Saving and reconnecting…';
    try {
      const files = await Promise.all([...$('#certFiles').files].map(async (f) => ({ name: f.name, contentBase64: await fileToBase64(f) })));
      const res = await fetch('/api/admin/keys', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#adminPass').value, keysText: $('#keysText').value, files }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save the keys');
      $('#keysText').value = '';
      $('#keysFile').value = '';
      $('#certFiles').value = '';
      $('#keysFileName').textContent = 'or paste below';
      ok.hidden = false;
      ok.textContent = `Saved ${data.keysApplied.length} key${data.keysApplied.length === 1 ? '' : 's'}${data.filesSaved.length ? ` and ${data.filesSaved.length} file${data.filesSaved.length === 1 ? '' : 's'}` : ''}. Connections were tested again below.`;
      renderConnections({ checkedAt: new Date().toISOString(), items: data.items });
      state.config = await (await fetch('/api/config')).json();
    } catch (ex) {
      err.hidden = false;
      err.textContent = ex.message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save keys and reconnect';
    }
  });
}
setupKeysPanel();

// ---------- boot ----------
(async function boot() {
  try {
    state.config = await (await fetch('/api/config')).json();
  } catch {
    state.config = { providers: [], airports: [] };
  }
  state.wallet = loadWallet();
  state.sample = Boolean(state.config.forceSample);
  state.airports = state.config.airports || [];
  state.byCode = new Map(state.airports.map((a) => [a.iata, a]));
  $('#walletBtn .wallet-count').textContent = String(state.wallet.cards.length + state.wallet.miles.length);
  wireAutocomplete('from');
  wireAutocomplete('to');
  wireSearch();
  wireResults();
  wireCheckout();
  renderHeroWindow();
  renderReasons();
  setPlace('from', state.byCode.get('LHR'));
})();

// ---------- miles: real award seats from Seats.aero ----------
const PROGRAM_NAMES = {
  aeroplan: 'Air Canada Aeroplan', alaska: 'Alaska Atmos Rewards', american: 'American AAdvantage', azul: 'Azul Fidelidade',
  connectmiles: 'Copa ConnectMiles', delta: 'Delta SkyMiles', emirates: 'Emirates Skywards', ethiopian: 'Ethiopian ShebaMiles',
  etihad: 'Etihad Guest', eurobonus: 'SAS EuroBonus', finnair: 'Finnair Plus', flyingblue: 'Air France-KLM Flying Blue',
  jetblue: 'JetBlue TrueBlue', lufthansa: 'Lufthansa Miles & More', qantas: 'Qantas Frequent Flyer', qatar: 'Qatar Privilege Club',
  saudia: 'Saudia AlFursan', singapore: 'Singapore KrisFlyer', smiles: 'GOL Smiles', turkish: 'Turkish Miles&Smiles',
  united: 'United MileagePlus', velocity: 'Virgin Australia Velocity', virginatlantic: 'Virgin Atlantic Flying Club', aeromexico: 'Aeromexico Club Premier',
};
const programName = (p) => PROGRAM_NAMES[p] || p;
const AWARD_CABINS = [['economy', 'Economy'], ['premium_economy', 'Premium'], ['business', 'Business'], ['first', 'First']];
const cabinLabel = (c) => (AWARD_CABINS.find(([k]) => k === c) || [c, c === 'any' ? 'Any cabin' : c])[1];
const milesText = (n) => (n == null ? '–' : `${Number(n).toLocaleString('en-US')} miles`);
const milesShort = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}m` : n >= 1000 ? `${Math.round(n / 100) / 10}k`.replace('.0k', 'k') : String(n));
const taxText = (t) => (t ? ` + ${money(t)}` : '');
const ago = (iso) => {
  if (!iso) return 'time unknown';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};
const airlinesText = (codes) => (codes || []).slice(0, 3).join(', ');

const milesState = { data: null, sel: null, open: null, watches: [] };

function milesPlace(which) {
  if (state[which]) return state[which];
  const v = $(`#${which}`).value.trim();
  const code = (/\(([A-Za-z]{3})\)\s*$/.exec(v) || /^([A-Za-z]{3})$/.exec(v) || [])[1];
  return code ? state.byCode.get(code.toUpperCase()) || { iata: code.toUpperCase(), city: code.toUpperCase(), country: '' } : null;
}

function wireMiles() {
  wireAutocomplete('milesFrom');
  wireAutocomplete('milesTo');
  $('#milesStart').value = new Date().toISOString().slice(0, 10);
  $('#milesProgram').insertAdjacentHTML('beforeend', Object.keys(PROGRAM_NAMES).sort((a, b) => programName(a).localeCompare(programName(b))).map((p) => `<option value="${p}">${esc(programName(p))}</option>`).join(''));
  $('#milesSwap').addEventListener('click', () => { const a = state.milesFrom, b = state.milesTo; setPlace('milesFrom', b); setPlace('milesTo', a); });
  $('#milesForm').addEventListener('submit', (e) => { e.preventDefault(); runMiles(); });
  $('#milesNav').addEventListener('click', () => {
    if (!state.milesFrom && state.from) setPlace('milesFrom', state.from);
    if (!state.milesTo && state.to) setPlace('milesTo', state.to);
    loadWatches();
  });
  $('#milesResults').addEventListener('click', onMilesClick);
  $('#watchList').addEventListener('click', onWatchClick);
  $('#watchList').addEventListener('submit', onWatchTarget);
  if ('Notification' in window && Notification.permission === 'default') {
    $('#notifyBtn').hidden = false;
    $('#notifyBtn').addEventListener('click', async () => { await Notification.requestPermission(); $('#notifyBtn').hidden = true; });
  }
  loadWatches();
  setInterval(loadWatches, 15 * 60 * 1000);
}

function milesQuery() {
  const from = milesPlace('milesFrom'), to = milesPlace('milesTo');
  return {
    origin: from?.iata, destination: to?.iata,
    from: $('#milesStart').value, days: Number($('#milesDays').value),
    program: $('#milesProgram').value, direct: $('#milesDirect').checked, includeDynamic: $('#milesDynamic').checked,
  };
}

async function runMiles(preset) {
  const err = $('#milesError');
  err.hidden = true;
  const q = preset || milesQuery();
  if (!q.origin || !q.destination || q.origin === q.destination) { err.hidden = false; err.textContent = 'Pick where you fly from and to.'; return; }
  if (!state.config.awards?.enabled) { err.hidden = false; err.textContent = 'Seats.aero is not connected yet. Add SEATS_AERO_API_KEY on Live connections.'; return; }
  const btn = $('#milesGo');
  btn.disabled = true; btn.textContent = 'Asking 24 mileage programmes…';
  $('#milesResults').innerHTML = `<div class="miles-loading"><span class="shimmer"></span><span class="shimmer"></span><span class="shimmer"></span></div>`;
  try {
    const data = await apiPost('/api/miles', q);
    milesState.data = data;
    milesState.open = null;
    const firstCabin = ['business', 'first', 'premium_economy', 'economy'].find((c) => data.best[c]);
    milesState.sel = firstCabin ? { date: data.best[firstCabin].date, cabin: firstCabin } : null;
    renderMiles();
  } catch (ex) {
    $('#milesResults').innerHTML = '';
    err.hidden = false; err.textContent = ex.message;
  } finally {
    btn.disabled = false; btn.textContent = 'Show award seats';
  }
}

function renderMiles() {
  const d = milesState.data;
  const box = $('#milesResults');
  const q = d.query;
  const from = q.originAirport?.city || q.origin, to = q.destinationAirport?.city || q.destination;
  if (!d.count) {
    box.innerHTML = `<div class="empty-state"><h3>No award seats found</h3><p>No mileage programme showed seats from ${esc(from)} to ${esc(to)} between ${niceDate(q.from)} and ${niceDate(q.to)}${q.direct ? ' on direct flights' : ''}. Try a longer look-ahead, turn off “Direct flights only”, or include dynamic prices.</p></div>`;
    return;
  }
  const dates = Object.keys(d.grid).sort();
  const lows = Object.fromEntries(AWARD_CABINS.map(([c]) => [c, Math.min(...dates.map((x) => d.grid[x][c]?.miles ?? Infinity))]));
  const best = AWARD_CABINS.map(([c, label]) => {
    const b = d.best[c];
    return `<button class="mcabin${milesState.sel?.cabin === c ? ' on' : ''}" type="button" data-pick="${b ? b.date : ''}" data-cabin="${c}" ${b ? '' : 'disabled'}>
      <span class="k">${label}</span>
      <span class="v">${b ? milesText(b.miles) : 'No seats'}</span>
      <span class="a">${b ? `${esc(programName(b.program))} · ${niceDate(b.date)}${b.direct ? ' · direct' : ''}` : 'in this period'}</span>
    </button>`;
  }).join('');
  const head = dates.map((x) => `<th scope="col"><span>${niceDate(x, { weekday: 'short' })}</span>${niceDate(x, { day: 'numeric', month: 'short' })}</th>`).join('');
  const rows = AWARD_CABINS.map(([c, label]) => `<tr><th scope="row">${label}</th>${dates.map((x) => {
    const cell = d.grid[x][c];
    if (!cell) return '<td class="none" aria-label="No seats">·</td>';
    const ratio = lows[c] / cell.miles; // 1 = cheapest in this cabin
    const tier = ratio > 0.92 ? 't1' : ratio > 0.6 ? 't2' : ratio > 0.3 ? 't3' : 't4';
    const on = milesState.sel?.date === x && milesState.sel?.cabin === c ? ' on' : '';
    return `<td><button type="button" class="mcell ${tier}${on}" data-pick="${x}" data-cabin="${c}" aria-label="${label}, ${niceDate(x)}: ${milesText(cell.miles)}, ${esc(programName(cell.program))}">${milesShort(cell.miles)}${cell.direct ? '<i title="Direct">•</i>' : ''}</button></td>`;
  }).join('')}</tr>`).join('');
  box.innerHTML = `
    <div class="miles-summary">
      <div class="miles-route"><h3>${esc(from)} to ${esc(to)}</h3><p class="sub">${d.count.toLocaleString('en-US')} award seats across ${d.programs.length} programme${d.programs.length === 1 ? '' : 's'}, ${niceDate(q.from)} to ${niceDate(q.to)}. Checked ${ago(d.fetchedAt)}.</p></div>
      <button class="cta ghost" type="button" data-watch-route>Watch this route</button>
    </div>
    <div class="mcabins">${best}</div>
    <h3 class="strip-head">Lowest miles by day and cabin <span class="legend"><i class="t1"></i>lowest <i class="t2"></i><i class="t3"></i><i class="t4"></i>highest · • direct</span></h3>
    <div class="mgrid-wrap"><table class="mgrid"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <div id="milesDetail"></div>`;
  renderMilesDetail();
}

function renderMilesDetail() {
  const d = milesState.data, sel = milesState.sel, box = $('#milesDetail');
  if (!sel || !box) return;
  const list = d.rows.filter((r) => r.date === sel.date && r.cabin === sel.cabin).sort((a, b) => a.miles - b.miles);
  box.innerHTML = `<h3 class="strip-head">${cabinLabel(sel.cabin)} on ${niceDate(sel.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${list.length} option${list.length === 1 ? '' : 's'}</h3>
    <ol class="award-list">${list.map((a) => `<li class="award">
      <div class="award-main">
        <div class="prog"><span class="pdot" style="background:hsl(${hue(a.program)} 55% 42%)"></span><b>${esc(programName(a.program))}</b><span class="sub">${a.airlines.length ? `on ${esc(airlinesText(a.airlines))}` : ''}</span></div>
        <div class="mil">${milesText(a.miles)}<span class="tax">${esc(taxText(a.taxes))}</span></div>
        <div class="meta">
          <span class="tag ${a.direct ? 'good' : ''}">${a.direct ? 'Direct' : 'With connections'}</span>
          ${a.seats ? `<span class="tag">${a.seats} seat${a.seats === 1 ? '' : 's'} left</span>` : ''}
          ${a.affordable === true ? `<span class="tag good">You have enough (${a.yourBalance.toLocaleString('en-US')})</span>` : a.affordable === false ? `<span class="tag warn">You have ${a.yourBalance.toLocaleString('en-US')}</span>` : ''}
          <span class="seen">Seen ${ago(a.seenAt)}</span>
        </div>
      </div>
      <div class="award-act">
        <button class="back" type="button" data-trip="${esc(a.availabilityId || '')}" data-cabin="${a.cabin}" data-date="${a.date}" aria-expanded="${milesState.open === a.id}">Flights and booking</button>
        <button class="back" type="button" data-watch-award="${esc(a.id)}">Watch</button>
      </div>
      <div class="trip-box" id="trip-${esc(a.id).replace(/[^\w-]/g, '_')}" ${milesState.open === a.id ? '' : 'hidden'}></div>
    </li>`).join('')}</ol>`;
}

async function onMilesClick(e) {
  const pick = e.target.closest('[data-pick]');
  if (pick && pick.dataset.pick) {
    milesState.sel = { date: pick.dataset.pick, cabin: pick.dataset.cabin };
    $$('.mcell.on, .mcabin.on', $('#milesResults')).forEach((x) => x.classList.remove('on'));
    $$(`.mcell[data-pick="${pick.dataset.pick}"][data-cabin="${pick.dataset.cabin}"], .mcabin[data-cabin="${pick.dataset.cabin}"]`, $('#milesResults')).forEach((x) => x.classList.add('on'));
    renderMilesDetail();
    $('#milesDetail').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  const trip = e.target.closest('[data-trip]');
  if (trip) return toggleTrip(trip);
  const wa = e.target.closest('[data-watch-award]');
  if (wa) {
    const a = milesState.data.rows.find((r) => r.id === wa.dataset.watchAward);
    return addWatch({ cabin: a.cabin, program: a.program, direct: a.direct }, wa);
  }
  const wr = e.target.closest('[data-watch-route]');
  if (wr) return addWatch({ cabin: milesState.sel?.cabin || 'any', program: milesState.data.query.program, direct: milesState.data.query.direct }, wr);
}

async function toggleTrip(btn) {
  const li = btn.closest('.award');
  const box = $('.trip-box', li);
  const open = box.hidden;
  box.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (!open || box.dataset.loaded) return;
  box.innerHTML = '<span class="shimmer"></span>';
  const q = milesState.data.query;
  try {
    const t = await apiPost('/api/miles/trip', { availabilityId: btn.dataset.trip, cabin: btn.dataset.cabin, origin: q.origin, destination: q.destination, date: btn.dataset.date });
    box.dataset.loaded = '1';
    const award = milesState.data.rows.find((r) => r.availabilityId === btn.dataset.trip && r.cabin === btn.dataset.cabin);
    const cpm = t.cash && award ? ((t.cash.usd - (award.taxes?.currency === 'USD' ? award.taxes.amount : 0)) / award.miles) * 100 : null;
    box.innerHTML = `
      ${t.cash ? `<div class="cash-vs"><b>Cash price that day: ${usd(t.cash.usd)}</b> (${esc(t.cash.airline || '')}, ${stopsText(t.cash.stops)}, via ${esc(t.cash.source)}).${cpm != null && cpm > 0 ? ` Using miles here is worth <b>${cpm.toFixed(1)}¢ per mile</b>${cpm >= 1.5 ? ', a good redemption.' : cpm < 1 ? ', below the usual 1–1.5¢ value; paying cash may be better.' : '.'}` : ''}</div>` : ''}
      ${t.trips.length ? t.trips.slice(0, 6).map((x) => `<div class="trip">
        <div class="trip-h"><b>${x.flightNumbers.join(' + ') || 'Flight'}</b> · ${hhmm(x.departAt)} → ${hhmm(x.arriveAt)} · ${stopsText(x.stops)}${x.durationMin ? ` · ${dur(x.durationMin)}` : ''}</div>
        <div class="sub">${milesText(x.miles)}${esc(taxText(x.taxes))}${x.seats ? ` · ${x.seats} seats` : ''}${x.segments.map((g) => g.aircraft).filter(Boolean).length ? ` · ${esc([...new Set(x.segments.map((g) => g.aircraft).filter(Boolean))].join(', '))}` : ''}</div>
      </div>`).join('') : '<p class="sub">The programme didn’t share flight details for this seat.</p>'}
      ${t.bookingLinks.length ? `<div class="book-links">${t.bookingLinks.map((l) => `<a class="cta ghost" href="${esc(l.url)}" target="_blank" rel="noopener">Book with ${esc(l.label)}</a>`).join('')}</div><p class="sub">Award seats are booked on the airline’s own site with your miles. Wingwise doesn’t take a fee.</p>` : ''}`;
  } catch (ex) {
    box.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`;
  }
}

// ----- Miles Watch -----
async function addWatch(extra, btn) {
  const q = milesState.data.query;
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Saving…';
  try {
    const res = await fetch('/api/watches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ origin: q.origin, destination: q.destination, from: q.from, to: q.to, includeDynamic: q.includeDynamic, ...extra }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not save the watch');
    btn.textContent = 'Watching';
    await loadWatches();
    $('#watchHead').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  } catch (ex) {
    btn.disabled = false;
    btn.textContent = label;
    alertInline(ex.message);
  }
}
const alertInline = (msg) => { const err = $('#milesError'); err.hidden = false; err.textContent = msg; };

async function loadWatches() {
  try {
    const data = await (await fetch('/api/watches')).json();
    milesState.watches = data.watches || [];
    milesState.everyHours = data.everyHours;
    renderWatches();
    notifyAlerts();
  } catch { /* offline */ }
}

function sparkline(history) {
  const pts = history.filter((h) => h.miles != null);
  if (pts.length < 2) return '<span class="sub spark-empty">History builds up with each daily check</span>';
  const W = 160, H = 40, xs = pts.map((_, i) => (i / (pts.length - 1)) * (W - 8) + 4);
  const max = Math.max(...pts.map((p) => p.miles)), min = Math.min(...pts.map((p) => p.miles));
  const ys = pts.map((p) => (max === min ? H / 2 : 4 + (1 - (p.miles - min) / (max - min)) * (H - 8)));
  const d = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Lowest miles over ${pts.length} checks, from ${milesText(pts[0].miles)} to ${milesText(pts.at(-1).miles)}"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${xs.at(-1)}" cy="${ys.at(-1)}" r="3.5" fill="currentColor"/></svg>`;
}

function renderWatches() {
  const list = milesState.watches;
  const unseen = list.reduce((n, w) => n + w.alerts.filter((a) => !a.seen).length, 0);
  const badge = $('#milesAlertCount');
  badge.hidden = !unseen;
  badge.textContent = String(unseen);
  $('#watchSub').textContent = list.length
    ? `${list.length} route${list.length === 1 ? '' : 's'} watched. Wingwise re-checks each one every ${milesState.everyHours || 24} hours while it’s running, keeps the price history and flags drops.`
    : 'Save a route and Wingwise re-checks it every day, keeps the price history and tells you when it drops. Search below, then press “Watch”.';
  $('#watchList').innerHTML = list.map((w) => {
    const pts = w.history.filter((h) => h.miles != null);
    const last = pts.at(-1), first = pts[0];
    const change = last && first && pts.length > 1 ? Math.round((last.miles / first.miles - 1) * 100) : null;
    const alert = w.alerts.find((a) => !a.seen);
    return `<article class="watch${alert ? ' hot' : ''}" data-id="${w.id}">
      <div class="watch-info">
        <div class="watch-route"><b>${esc(w.origin)} → ${esc(w.destination)}</b> <span class="sub">${cabinLabel(w.cabin)}${w.direct ? ', direct' : ''}${w.program ? `, ${esc(programName(w.program))}` : ', any programme'} · ${niceDate(w.from)} to ${niceDate(w.to)}</span></div>
        <div class="watch-now">${last ? `${milesText(last.miles)}<span class="sub"> on ${niceDate(last.date)} with ${esc(programName(last.program))}</span>` : w.lastError ? `<span class="form-error">${esc(w.lastError)}</span>` : '<span class="sub">No seats found yet</span>'}
          ${change != null ? `<span class="tag ${change < 0 ? 'good' : change > 0 ? 'warn' : ''}">${change < 0 ? '▼' : change > 0 ? '▲' : ''} ${Math.abs(change)}% since first check</span>` : ''}</div>
        ${alert ? `<div class="watch-alert" role="status">${esc(alert.text)} <button type="button" class="linkish" data-seen>Got it</button></div>` : ''}
        <div class="sub">Checked ${w.history.length} time${w.history.length === 1 ? '' : 's'}, last ${ago(w.lastCheckedAt)}.</div>
      </div>
      <div class="watch-chart">${sparkline(w.history)}</div>
      <form class="watch-actions">
        <label class="sub" for="t-${w.id}">Alert me below</label>
        <input id="t-${w.id}" name="tm" inputmode="numeric" placeholder="e.g. 50000" value="${w.targetMiles ?? ''}" />
        <button class="back" type="submit">Set</button>
        <button class="back" type="button" data-check>Check now</button>
        <button class="back" type="button" data-open>Open</button>
        <button class="back danger" type="button" data-remove>Remove</button>
      </form>
    </article>`;
  }).join('');
}

async function onWatchClick(e) {
  const card = e.target.closest('.watch');
  if (!card) return;
  const id = card.dataset.id;
  const w = milesState.watches.find((x) => x.id === id);
  if (e.target.closest('[data-check]')) {
    e.target.disabled = true; e.target.textContent = 'Checking…';
    await fetch(`/api/watches/${id}/check`, { method: 'POST' }).catch(() => {});
    return loadWatches();
  }
  if (e.target.closest('[data-remove]')) {
    await fetch(`/api/watches/${id}`, { method: 'DELETE' }).catch(() => {});
    return loadWatches();
  }
  if (e.target.closest('[data-seen]')) {
    await fetch(`/api/watches/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markSeen: true }) }).catch(() => {});
    return loadWatches();
  }
  if (e.target.closest('[data-open]') && w) {
    setPlace('milesFrom', state.byCode.get(w.origin) || { iata: w.origin, city: w.origin, country: '' });
    setPlace('milesTo', state.byCode.get(w.destination) || { iata: w.destination, city: w.destination, country: '' });
    $('#milesDirect').checked = w.direct; $('#milesProgram').value = w.program; $('#milesDynamic').checked = w.includeDynamic;
    const today = new Date().toISOString().slice(0, 10);
    const start = w.from < today ? today : w.from;
    $('#milesStart').value = start;
    const span = Math.round((Date.parse(w.to) - Date.parse(start)) / 864e5) + 1;
    $('#milesDays').value = String([14, 30, 60, 90, 180, 365].find((n) => n >= span) || 365);
    runMiles();
  }
}

async function onWatchTarget(e) {
  e.preventDefault();
  const card = e.target.closest('.watch');
  const v = Number(String(e.target.elements.tm.value).replace(/[^\d]/g, ''));
  await fetch(`/api/watches/${card.dataset.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetMiles: v || null }) }).catch(() => {});
  loadWatches();
}

function notifyAlerts() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  let shown = [];
  try { shown = JSON.parse(localStorage.getItem('wingwise.alerts.shown') || '[]'); } catch { /* ignore */ }
  for (const w of milesState.watches) {
    for (const a of w.alerts.filter((x) => !x.seen)) {
      const key = `${w.id}|${a.at}`;
      if (shown.includes(key)) continue;
      new Notification(`Miles drop: ${w.origin} → ${w.destination}`, { body: a.text });
      shown.push(key);
    }
  }
  try { localStorage.setItem('wingwise.alerts.shown', JSON.stringify(shown.slice(-200))); } catch { /* ignore */ }
}

// On the flight results page: what the same trip costs in miles.
async function loadMilesTeaser(q) {
  const box = $('#milesTeaser');
  box.innerHTML = '';
  if (!state.config.awards?.enabled || state.sample) return;
  const start = addDays(q.date, -3) < new Date().toISOString().slice(0, 10) ? new Date().toISOString().slice(0, 10) : addDays(q.date, -3);
  try {
    const data = await apiPost('/api/miles', { origin: q.origin, destination: q.destination, from: start, days: 10, includeDynamic: true });
    if (state.q !== q || !data.count) return;
    const sameDay = data.rows.filter((r) => r.date === q.date);
    const pick = (c) => (sameDay.filter((r) => r.cabin === c).sort((a, b) => a.miles - b.miles)[0]) || null;
    const items = AWARD_CABINS.map(([c, l]) => [l, pick(c) || data.best[c]]).filter(([, a]) => a);
    box.innerHTML = `<div class="miles-teaser">
      <div><b>Or fly on miles</b><span class="sub"> · real award seats around ${niceDate(q.date)}</span></div>
      <div class="mt-items">${items.map(([l, a]) => `<span class="chip"><b>${l}</b> ${milesText(a.miles)}${esc(taxText(a.taxes))} <span>${esc(programName(a.program))}${a.date !== q.date ? `, ${niceDate(a.date)}` : ''}</span></span>`).join('')}</div>
      <button class="back" type="button" id="teaserGo">See every programme and date</button>
    </div>`;
    $('#teaserGo').addEventListener('click', () => {
      setPlace('milesFrom', state.byCode.get(q.origin)); setPlace('milesTo', state.byCode.get(q.destination));
      $('#milesStart').value = start; $('#milesDays').value = '14';
      show('miles'); loadWatches();
      runMiles();
    });
  } catch { /* the teaser is optional */ }
}
wireMiles();
