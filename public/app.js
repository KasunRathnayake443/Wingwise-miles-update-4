// Wingwise prototype front end. Vanilla JS, no build step.
import { WINDOW_PHOTOS, POPULAR, REASONS, photoFor } from './photos.js';
import { allianceOf, ALLIANCE_NAME, PROGRAM_ALLIANCE, transferOptions, TRANSFER_SOURCE, ALLIANCE_SOURCE, BANKS, AVIOS, isAvios, GROUP_NAME, inGroup } from './loyalty.js';
import { createWing } from './wing-ui.js';
import { REGIONS, distanceKm, mixRegions, filterPlaces } from './places.js';
import { walletPlan, cashOrMiles, myPointValue, bookingSteps } from './plan.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = { config: null, airports: [], byCode: new Map(), from: null, to: null, data: null, q: null, sort: 'best', stops: 'all', offer: null, payWith: null, wallet: { cards: [], miles: [] }, cabins: null, calendar: null, period: null, sample: false };

const SOURCE_COLORS = { sabre: '#d6001c', duffel: '#2b4fa8', lastminute: '#b0306a', expedia: '#c99700', visa: '#1a1f71', mastercard: '#eb001b', seatsaero: '#0f766e', fx: '#475569', wing: '#2b2f36', sample: '#8a8a95' };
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
// Every page has its own address (#results, #place/LIS), so the browser's Back button always works.
const TAB_OF = { home: 'flights', loading: 'flights', results: 'flights', checkout: 'flights', done: 'flights', miles: 'miles', explore: 'explore', place: 'explore', connections: '' };
const PAGE_TITLE = { home: 'Wingwise', loading: 'Finding flights', results: 'Your flights', checkout: 'Traveller details', done: 'You’re going', miles: 'Miles', explore: 'Explore', place: 'Explore', connections: 'Data sources' };
let currentView = 'home';
function show(view, { push = true, hash = view, replace = false } = {}) {
  currentView = view;
  document.body.classList.remove('sheet-on');
  document.body.dataset.view = view;
  queueMicrotask(() => wingChat?.page(view));
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view${view[0].toUpperCase()}${view.slice(1)}`));
  document.body.classList.toggle('on-light', view !== 'home');
  document.body.classList.toggle('on-photo', view === 'home' || view === 'place');
  $$('[data-tab]').forEach((t) => (t.dataset.tab === TAB_OF[view] ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
  document.title = view === 'home' ? 'Wingwise: the smartest way to fly' : `${PAGE_TITLE[view]} · Wingwise`;
  if (push && view !== 'loading' && location.hash.slice(1) !== hash) history[replace ? 'replaceState' : 'pushState'](null, '', view === 'home' ? '#flights' : `#${hash}`);
  window.scrollTo({ top: 0, behavior: 'auto' });
}
// Open a page by name. "flights" goes back to your results if you have some, or to the search.
function go(to, opts = {}) {
  if (to === 'flights') return show(state.data && !['home', 'results', 'checkout', 'done'].includes(currentView) ? 'results' : 'home', opts);
  if (to === 'miles') enterMiles();
  if (to === 'connections') loadConnections();
  if (to === 'explore') renderExplore();
  return show(to, opts);
}
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  closeDrawers();
  const place = /^place\/([A-Z]{3})$/.exec(h);
  if (place) return openPlace(place[1], { push: false });
  if (h === 'results') return show(state.data ? 'results' : 'home', { push: false });
  if (h === 'checkout') return show(state.data && state.offer ? 'checkout' : 'home', { push: false });
  if (['miles', 'explore', 'connections'].includes(h)) return go(h, { push: false });
  if (h === '' || h === 'flights' || h === 'home') return show('home', { push: false });
  return undefined; // an in-page link such as "Skip to content"
}
window.addEventListener('popstate', route);
document.addEventListener('click', (e) => {
  const to = e.target.closest('[data-go]');
  if (to) return go(to.dataset.go);
  const pl = e.target.closest('[data-place]');
  if (pl) return openPlace(pl.dataset.place);
  const fly = e.target.closest('[data-fly]');
  if (fly) return flyTo(fly.dataset.fly);
  const mi = e.target.closest('[data-miles-to]');
  if (mi) { setPlace('milesTo', state.byCode.get(mi.dataset.milesTo)); return go('miles'); }
  const j = e.target.closest('[data-jump]');
  if (j) document.getElementById(j.dataset.jump)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  return undefined;
});
// Fill in the destination and take the traveller to the dates.
function flyTo(code, { keepScene = false } = {}) {
  setPlace('to', state.byCode.get(code), { keepScene });
  if (currentView !== 'home') show('home');
  if (phone.matches) return openSheet('date');
  $('#searchForm').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  return $('#date').focus({ preventScroll: true });
}

// ---------- phone home ----------
const phone = matchMedia('(max-width: 640px)');
const sheetOpen = () => document.body.classList.contains('sheet-on');
let sheetFrom = null;
function openSheet(preset) {
  sheetFrom = document.activeElement;
  if (preset === 'return' || preset === 'oneway') $(`input[name="trip"][value="${preset}"]`).click();
  if (preset === 'flexible' && !$('#flexible').checked) $('#flexible').click();
  document.body.classList.add('sheet-on');
  $(preset === 'date' || state.to ? '#date' : '#to').focus({ preventScroll: true });
}
function closeSheet() { if (!sheetOpen()) return; document.body.classList.remove('sheet-on'); sheetFrom?.focus?.({ preventScroll: true }); }
document.addEventListener('click', (e) => {
  const o = e.target.closest('[data-sheet]');
  if (o) openSheet(o.dataset.sheet);
  if (e.target.closest('[data-sheet-close]')) closeSheet();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
function phoneQuery() {
  $('#mhQuery').textContent = state.to ? `${state.from ? `${state.from.city} to ` : ''}${state.to.city}` : 'Where to?';
  if (phoneReady) phonePrices();
}
let phoneReady = false, pricedFor = null;
function renderPhoneHome() {
  $('#mhPhoto').style.backgroundImage = `url("${WINDOW_PHOTOS.find((p) => p.code === 'MLE').src.replace(/w=\d+/, 'w=1000')}")`;
  $('#mhBannerImg').src = REASONS.find((r) => r.code === 'KEF').src;
  $('#mhCards').innerHTML = POPULAR.map((p) => `<button type="button" class="mh-card" data-place="${p.code}"><img src="${esc(p.src.replace(/w=\d+/, 'w=500'))}" alt="" loading="lazy" onerror="this.remove()" /><span><strong>${esc(p.name)}</strong><small>${esc(p.where)}</small><b data-from="${p.code}"></b></span></button>`).join('');
  phoneReady = true;
  phonePrices();
  phone.addEventListener('change', phonePrices);
}
// The cheapest real return fare to each card, a month from now for a week. No fare, no price.
async function phonePrices() {
  const from = state.from?.iata;
  if (!phone.matches || !from || pricedFor === from) return;
  pricedFor = from;
  const date = isoDay(30), returnDate = isoDay(37);
  $$('[data-from]').forEach((el) => { el.textContent = ''; el.classList.add('wait'); });
  let d = null;
  try { d = await apiPost('/api/from-prices', { origin: from, codes: POPULAR.map((p) => p.code), date, returnDate }); } catch { /* the cards stand on their own */ }
  if (state.from?.iata !== from) return;
  $$('[data-from]').forEach((el) => { const v = d?.prices?.[el.dataset.from]; el.classList.remove('wait'); el.textContent = v != null ? `from ${usd(v)}` : ''; });
  const any = d && Object.keys(d.prices).length;
  $('#mhNote').textContent = any ? `${d.usedSample ? 'Sample prices for a demo: ' : d.testFares ? 'Prices from airline test systems: ' : ''}${d.usedSample || d.testFares ? 'r' : 'R'}eturn from ${state.from.city}, ${niceDate(date, { day: 'numeric', month: 'short' })} to ${niceDate(returnDate, { day: 'numeric', month: 'short' })}.` : '';
}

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

// The hero is one place at a time, full screen. The rail offers the next ones, and the
// scene follows whatever the traveller puts in "To".
const hero = { index: 0, timer: null, pinned: false, paused: reduceMotion, busy: false };
const thumb = (src) => src.replace(/w=\d+/, 'w=360');

function renderHeroWindow() {
  $('#heroPhotos').innerHTML = WINDOW_PHOTOS.map((p, i) => `<img src="${esc(p.src)}" alt="" data-scene="${i}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async" onerror="this.classList.add('broken')" />`).join('');
  $('#rail').innerHTML = WINDOW_PHOTOS.map((p, i) => `<button type="button" class="rail-card" data-rail="${i}"><img src="${esc(thumb(p.src))}" alt="" onerror="this.classList.add('broken')" /><span>${esc(p.name)}</span><i></i></button>`).join('');
  $('#rail').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rail]');
    if (b) { setPlace('to', null); showScene(+b.dataset.rail); }
  });
  $('#sceneAct').addEventListener('click', (e) => {
    const b = e.target.closest('[data-scene-fly]');
    if (b) flyTo(b.dataset.sceneFly, { keepScene: true });
  });
  const pause = $('#railPause');
  const label = () => { pause.textContent = hero.paused ? 'Play photos' : 'Pause photos'; pause.setAttribute('aria-pressed', String(hero.paused)); $('#hero').classList.toggle('paused', hero.paused || hero.pinned); };
  pause.addEventListener('click', () => { hero.paused = !hero.paused; label(); });
  label();
  // Don't change the picture while someone is filling in the form.
  $('#searchForm').addEventListener('focusin', () => { hero.busy = true; });
  $('#searchForm').addEventListener('focusout', () => { hero.busy = false; });
  showScene(0);
  hero.timer = setInterval(() => {
    if (hero.pinned || hero.paused || hero.busy || document.hidden || currentView !== 'home') return;
    showScene((hero.index + 1) % WINDOW_PHOTOS.length);
  }, 7000);
}

function sceneText({ code, name, where, action, credit }) {
  $('#sceneCode').textContent = code;
  $('#sceneWhere').textContent = where;
  const n = $('#sceneName');
  n.textContent = name;
  n.style.setProperty('--len', Math.max(name.length, 5));
  n.classList.remove('in'); void n.offsetWidth; n.classList.add('in');
  $('#sceneAct').innerHTML = action;
  $('#windowCredit').innerHTML = credit;
}
const heroImages = () => $$('#heroPhotos img');

function showScene(i) {
  hero.index = i;
  hero.pinned = false;
  $('#hero').classList.toggle('paused', hero.paused);
  $$('#heroPhotos .extra').forEach((x) => x.remove());
  heroImages().forEach((x) => { const on = x.dataset.scene === String(i); if (on) x.loading = 'eager'; x.classList.toggle('on', on); });
  $$('.rail-card').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', String(k === i)); });
  const p = WINDOW_PHOTOS[i];
  const a = state.byCode.get(p.code);
  sceneText({ code: p.code, name: p.name, where: p.where, credit: creditHtml(p.credit),
    action: `<button type="button" class="cta" data-scene-fly="${p.code}">Fly to ${esc(p.name)}</button>${a && a.city !== p.name ? `<span>You’ll land in ${esc(a.city)}</span>` : ''}` });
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
    if (!t) return undefined;
    const r = REASONS[+t.dataset.reason];
    if (r.code) return openPlace(r.code);
    if (r.adults) $('#adults').value = String(r.adults);
    if (phone.matches) return openSheet('to');
    $('#searchForm').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    $('#to').focus({ preventScroll: true });
    return undefined;
  });
}

// ---------- autocomplete ----------
function setPlace(which, a, { keepScene = false } = {}) {
  state[which] = a || null;
  const input = $(`#${which}`);
  input.value = a ? `${a.city} (${a.iata})` : '';
  if (which === 'from' || which === 'to') phoneQuery();
  if (which === 'milesTo') milesScenery(a);
  if (which === 'to' && !keepScene) sceneryFor(a);
  if (which === 'to' && keepScene) hero.pinned = true;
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

// ---------- search ----------
const isoDay = (offset) => {
  const d = new Date(Date.now() + offset * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
// Return trips: every screen shows both directions.
const legLabel = (o, i) => (o.slices.length > 1 ? (i === 0 ? 'Going' : i === o.slices.length - 1 ? 'Coming back' : `Flight ${i + 1}`) : '');
const totalDuration = (o) => o.slices.reduce((t, s) => t + (s.durationMin || 0), 0) || null;
const plus = (s) => (dayShift(s.departAt, s.arriveAt) > 0 ? `<sup>+${dayShift(s.departAt, s.arriveAt)}</sup>` : '');
function sliceItin(s) {
  const segs = s.segments?.length ? s.segments : [];
  return [
    `<li><div class="when">${hhmm(s.departAt)} ${esc(cityOf(s.origin))} (${esc(s.origin)})</div><div class="what">${niceDate(s.departAt)}${segs[0]?.flight ? `, flight ${esc(segs[0].flight)}` : ''}${segs[0]?.aircraft ? `, aircraft ${esc(segs[0].aircraft)}` : ''}</div></li>`,
    ...segs.slice(1).map((g) => `<li><div class="when">Change in ${esc(cityOf(g.from))}</div><div class="what">Departs ${hhmm(g.departAt)}${g.flight ? `, flight ${esc(g.flight)}` : ''}</div></li>`),
    `<li><div class="when">${hhmm(s.arriveAt)} ${esc(cityOf(s.destination))} (${esc(s.destination)})</div><div class="what">${niceDate(s.arriveAt)}${s.durationMin ? `, ${dur(s.durationMin)} in total` : ''}</div></li>`,
  ].join('');
}

function wireSearch() {
  $('#date').value = isoDay(30);
  $('#date').min = isoDay(1);
  $('#returnDate').min = isoDay(2);
  $('#returnDate').value = isoDay(37); // return trips are the default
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
      : q.date < isoDay(0) ? 'That departure date has passed. Choose a later one.'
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

// The last search is kept for this tab, so a refresh on the results page brings the flights back.
const LAST_KEY = 'wingwise.last';
function lastSearch() {
  try {
    const q = JSON.parse(sessionStorage.getItem(LAST_KEY) || 'null');
    return q && state.byCode.has(q.origin) && state.byCode.has(q.destination) && q.date >= isoDay(0) ? q : null;
  } catch { return null; }
}
function fillSearch(q) {
  setPlace('from', state.byCode.get(q.origin));
  setPlace('to', state.byCode.get(q.destination));
  $(`input[name="trip"][value="${q.returnDate ? 'return' : 'oneway'}"]`)?.click();
  $('#date').value = q.date;
  if (q.returnDate) $('#returnDate').value = q.returnDate;
  $('#adults').value = String(q.adults || 1);
  $('#cabin').value = q.cabin || 'economy';
}
// Miles Watch belongs to this browser: a random id, with no name or login attached.
let browserId = null;
function watchFetch(url, opts = {}) {
  if (!browserId) {
    try { browserId = localStorage.getItem('wingwise.browser'); } catch { /* storage unavailable */ }
    if (!browserId) {
      browserId = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem('wingwise.browser', browserId); } catch { /* lasts until the page closes */ }
    }
  }
  return fetch(url, { ...opts, headers: { ...opts.headers, 'X-Wingwise-Browser': browserId } });
}
async function runSearch(q, { findCheapestDay = false } = {}) {
  document.body.classList.remove('sheet-on');
  show('loading');
  state.q = q;
  try { sessionStorage.setItem(LAST_KEY, JSON.stringify(q)); } catch { /* storage unavailable */ }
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
    state.cmLoad = loadMilesTeaser(q);
    renderRouteBanner(q);
    loadDestination(q);
    loadOneWays(q);
    state.splitLoad = loadSplits(q);
    if (!state.calendar) loadCalendar();
    else renderDateStrip();
  } catch (err) {
    clearInterval(timer);
    show('home');
    const e = $('#formError');
    e.hidden = false;
    e.textContent = `${err.message}. Check the airports and dates, then search again.`;
    if (phone.matches) openSheet('date');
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
  let all = state.data.offers;
  if (state.alliance && state.alliance !== 'all') all = all.filter((o) => inGroup(o.airline?.code, state.alliance));
  if (state.stops === 'direct') return all.filter((o) => maxStops(o) === 0);
  if (state.stops === 'one') return all.filter((o) => maxStops(o) <= 1);
  return all;
}
function renderAllianceFilter() {
  const offers = state.data.offers;
  const count = (k) => offers.filter((o) => inGroup(o.airline?.code, k)).length;
  const opts = [['all', 'Any airline', offers.length], ['star', 'Star Alliance', count('star')], ['oneworld', 'oneworld', count('oneworld')], ['skyteam', 'SkyTeam', count('skyteam')], ['avios', 'Avios airlines', count('avios')]];
  if (!['all', 'star', 'oneworld', 'skyteam', 'avios'].includes(state.alliance)) state.alliance = 'all';
  $('#allianceFilter').innerHTML = opts.map(([k, label, n]) => `<button type="button" role="tab" data-alliance="${k}" aria-selected="${(state.alliance || 'all') === k}" ${n || k === 'all' ? '' : 'disabled'}>${label} <span class="n">${n}</span></button>`).join('');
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

  renderAllianceFilter();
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
  queueMicrotask(renderCashOrMiles);
  const ev = best.eval;
  $('#bestDeal').innerHTML = `
    <article class="ticket" aria-label="Best way to fly">
      <div class="ticket-main">
        <p class="ticket-label">Your best way to fly${state.stops === 'direct' ? ', direct' : ''}</p>
        ${best.slices.map((sl, i) => `${legLabel(best, i) ? `<p class="leg-label">${legLabel(best, i)} · ${niceDate(sl.departAt, { weekday: 'short', day: 'numeric', month: 'short' })}</p>` : ''}
        <div class="ticket-route${best.slices.length > 1 ? ' two' : ''}">
          <div><div class="t">${hhmm(sl.departAt)}</div><div class="c">${esc(cityOf(sl.origin))}</div></div>
          <div class="path">${PLANE}</div>
          <div><div class="t">${hhmm(sl.arriveAt)}${plus(sl)}</div><div class="c">${esc(cityOf(sl.destination))}</div></div>
        </div>
        <p class="ticket-meta">${stopsText(sl.stops)}${sl.durationMin ? `, ${dur(sl.durationMin)}` : ''}</p>`).join('')}
        <p class="ticket-meta">${esc(best.airline.name)}${best.slices.length > 1 ? ', return fare for both flights' : ''}. Found on ${esc(SOURCE_LABEL(best.source))}.</p>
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
  if (state.sort === 'fastest') list.sort((a, b) => (totalDuration(a) || 1e9) - (totalDuration(b) || 1e9));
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
    const al = allianceOf(o.airline?.code);
    if (al !== 'none') t.push(`<span class="tag al-${al}">${ALLIANCE_NAME[al]}</span>`);
    if (inGroup(o.airline?.code, 'avios')) t.push('<span class="tag al-avios">Avios</span>');
    t.push(`<span class="tag src-${esc(o.source)}">${esc(SOURCE_LABEL(o.source))}</span>`);
    if (o.fareBrand) t.push(`<span class="tag">${esc(o.fareBrand)}</span>`);
    if (o.eval.bestCard?.networkOffer) t.push(`<span class="tag good">${esc(o.eval.bestCard.network)} offer applied</span>`);
    const dots = (sl) => (sl.stops ? Array.from({ length: sl.stops }, (_, i) => `<i style="left:${((i + 1) / (sl.stops + 1)) * 100}%"></i>`).join('') : '');
    const legs = o.slices.map((sl, i) => `<div class="leg">${legLabel(o, i) ? `<span class="leg-tag">${legLabel(o, i)} ${niceDate(sl.departAt, { day: 'numeric', month: 'short' })}</span>` : ''}
          <div class="times"><span>${hhmm(sl.departAt)}</span><span class="line">${dots(sl)}</span><span>${hhmm(sl.arriveAt)}${plus(sl)}</span></div>
          <div class="meta">${o.slices.length > 1 ? `${esc(sl.origin)} to ${esc(sl.destination)}, ` : `${esc(o.airline.name)}, `}${stopsText(sl.stops)}${sl.durationMin ? `, ${dur(sl.durationMin)}` : ''}</div></div>`).join('');
    // One line per source, its lowest price for these flights.
    const low = new Map();
    for (const c of o.compare || []) if (!low.has(c.source) || c.usd < low.get(c.source)) low.set(c.source, c.usd);
    const cmp = low.size ? `<div class="compare">${[...low].sort((a, b) => a[1] - b[1]).map(([src, amount]) => `<div>${usd(amount)} on ${esc(SOURCE_LABEL(src))}</div>`).join('')}</div>` : '';
    const biz = businessFor(o);
    return `<li class="flight" tabindex="0" data-open="${esc(o.id)}" aria-label="${esc(o.airline.name)}, ${o.slices.map((sl, i) => `${legLabel(o, i)} ${hhmm(sl.departAt)} to ${hhmm(sl.arriveAt)}`).join(', ')}">
      ${monogram(o)}
      <div>
        ${o.slices.length > 1 ? `<div class="meta airline-line">${esc(o.airline.name)}, return</div>` : ''}${legs}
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
  const sorts = $$('#viewResults [data-sort]');
  sorts[0].parentElement.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    state.sort = b.dataset.sort;
    sorts.forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderList();
  });
  $('#allianceFilter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-alliance]');
    if (!b || b.disabled) return;
    state.alliance = b.dataset.alliance;
    $$('#allianceFilter button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    renderTicketAndList();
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
  const itin = o.slices.length > 1
    ? o.slices.map((sl, i) => `<li class="leg-head">${legLabel(o, i)}: ${esc(cityOf(sl.origin))} to ${esc(cityOf(sl.destination))}, ${niceDate(sl.departAt, { weekday: 'long', day: 'numeric', month: 'long' })}</li>${sliceItin(sl)}`).join('')
    : sliceItin(s);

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
    <div class="drawer-photo" id="drawerPhoto" hidden></div>
    <h3 id="drawerTitle">${esc(o.airline.name)} to ${esc(cityOf(s.destination))}${o.slices.length > 1 ? ' and back' : ''}</h3>
    <p class="sub">${esc(o.cabin)}${o.fareBrand ? `, ${esc(o.fareBrand)} fare` : ''}${o.bookingClass ? `, booking class ${esc(o.bookingClass)}` : ''}. Found on ${esc(SOURCE_LABEL(o.source))}.</p>
    <h4>Your journey</h4>
    <ol class="itin">${itin}</ol>
    ${money_}
    ${renderNetworkOffers(ev)}
    <h4>Inside the plane</h4>
    <div id="cabinBox" class="cabin-box"></div>
    <h4>Upgrade options</h4>
    <div id="upgradeBox"><p class="estimate">Checking live fares in higher cabins${state.config.awards?.enabled ? ' and award seats' : ''}…</p></div>
    <h4>Fare details</h4>
    <div class="facts">
      <div class="fact"><b>${o.checkedBags == null ? 'Not stated by source' : o.checkedBags ? `${o.checkedBags} checked bag${o.checkedBags > 1 ? 's' : ''}` : 'Cabin bag only'}</b>Baggage</div>
      <div class="fact"><b>${o.refundable == null ? 'Not stated by source' : o.refundable ? 'Refundable' : 'Non-refundable'}</b>Refunds</div>
      <div class="fact"><b>${esc(o.slices.map((sl) => stopsText(sl.stops) || '–').join(' / '))}</b>Stops${o.slices.length > 1 ? ' (going / back)' : ''}</div>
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
  drawerScenery(o);
  renderCabinBox(o, state.q.cabin);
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
  const back = o.slices.length > 1 ? o.slices[o.slices.length - 1] : null;
  $('#checkoutSub').textContent = `${o.airline.name}, ${cityOf(s.origin)} to ${cityOf(s.destination)}, ${niceDate(s.departAt)}${back ? `, back ${niceDate(back.departAt)}` : ''}`;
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
  if (o.source === 'sample' || sandbox) $('#bookNote').textContent += ' The traveller filled in is a made-up test person.';
  if (state.q.adults > 1) $('#bookNote').textContent += ` This prototype asks for one traveller, and uses the same details for the other${state.q.adults > 2 ? 's' : ''}.`;
  renderSummary();
  show('checkout');
}

const isTestFare = (o) => state.config.providers.find((p) => p.id === o.source)?.mode === 'sandbox';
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
    <h3>${esc(cityOf(s.origin))} to ${esc(cityOf(s.destination))}${o.slices.length > 1 ? ' and back' : ''}</h3>
    <p class="sub" style="margin-bottom:14px">${o.slices.map((sl, i) => `${legLabel(o, i) ? `${legLabel(o, i)}: ` : ''}${hhmm(sl.departAt)} to ${hhmm(sl.arriveAt)}, ${niceDate(sl.departAt)}`).join('<br/>')}<br/>${esc(o.airline.name)}, ${esc(o.cabin)}</p>
    ${lines.map(([k, v, cls]) => `<div class="line-item ${cls || ''}"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
    <div class="line-item total"><span>${o.source === 'sample' || isTestFare(o) ? 'Would be due today' : 'Due today'}</span><span>${due != null ? usd(due, 2) : money(o.price)}</span></div>
    <div class="trust">
      <div>${SHIELD}<span>Wingwise never asks for or stores your card number in this prototype.</span></div>
      <div>${SHIELD}<span>${o.source === 'duffel' ? 'Booked through Duffel with the airline. Your reference comes from their system.' : 'Booked with the source shown on the fare.'}</span></div>
      <div>${SHIELD}<span>${o.source === 'sample' ? 'Sample fare: this price is made up to show how it works.' : isTestFare(o) ? 'Test fare from Duffel’s sandbox, not a price you can buy today.' : 'Every number above comes from a live source or your own wallet.'}</span></div>
    </div>`;
  $('#bookBtn').textContent = `${o.source === 'sample' ? 'See the sample confirmation' : isTestFare(o) ? 'Make a test booking' : 'Confirm and book'}${due != null ? `, ${usd(due, 2)}` : ''}`;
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
    btn.textContent = state.offer.source === 'duffel' ? 'Booking with the airline…' : 'One moment…';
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
  // Only a live order is a real booking. Test and sample orders say so, in the headline too.
  const real1 = data.source === 'duffel' && data.liveMode === true;
  $('#doneTitle').textContent = real1 ? 'You’re going.' : data.source === 'duffel' ? 'Test booking complete.' : 'This is how it would look.';
  $('#doneSub').textContent = real1
    ? `${cityOf(s.destination)} is booked. Keep your booking reference: ${data.bookingReference}.`
    : data.source === 'duffel'
      ? `Duffel’s test system created an order for ${cityOf(s.destination)}. No ticket was issued, no money was taken and no email is sent.`
      : `A preview of your trip to ${cityOf(s.destination)} with a sample fare. Nothing was booked.`;
  const photo = photoFor(s.destination);
  const real = destCache.get(s.destination);
  real?.then((d) => { if (!d?.hero?.src) return; const box = $('.pass-photo'); if (!box) return; const img = box.querySelector('img'); if (img) { img.src = d.hero.src; img.alt = d.city; } const sm = box.querySelector('.pass-photo-line small'); if (sm) sm.textContent = 'Photo from Wikipedia'; });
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
          <div><div class="k">${o.slices.length > 1 ? 'Going' : 'Date'}</div><div class="v">${niceDate(s.departAt)}</div></div>
          <div><div class="k">Departs</div><div class="v">${hhmm(s.departAt)}</div></div>
          ${o.slices.length > 1 ? `<div><div class="k">Coming back</div><div class="v">${niceDate(o.slices.at(-1).departAt)}, ${hhmm(o.slices.at(-1).departAt)}</div></div>` : ''}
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
  show('done', { replace: true });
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
    const perk = (c.bank ? `${BANKS[c.bank]}. ` : '') + (c.kind === 'cashback' ? `${c.rate}% cashback on flights` : `${c.rate} points per $1 on flights${c.pointValueCents != null && c.pointValueCents !== '' ? `, you value a point at ${c.pointValueCents}¢` : ''}`);
    return `<div class="wcard" style="background:linear-gradient(135deg,${col[0]},${col[1]})"><div><div class="n">${esc(c.name)}</div><div class="perk">${esc(perk)}</div></div>
      <div style="display:flex;justify-content:space-between;align-items:end"><span>${c.pointsBalance ? `${Number(c.pointsBalance).toLocaleString('en-US')} points` : ''}</span><span>${esc(c.network)} <button class="wremove" type="button" data-remove-card="${i}" aria-label="Remove ${esc(c.name)}">Remove</button></span></div></div>`;
  }).join('');
  const miles = w.miles.map((m, i) => `<div class="wcard" style="background:#2b2f36"><div><div class="n">${esc(m.programme)}</div><div class="perk">${isAvios(m.source) ? 'Counts towards your Avios' : ''}</div></div>
      <div style="display:flex;justify-content:space-between;align-items:end"><span class="num" style="font-size:24px;letter-spacing:0">${Number(m.balance || 0).toLocaleString('en-US')} miles</span><button class="wremove" type="button" data-remove-miles="${i}">Remove</button></div></div>`).join('');
  const aviosHeld = w.miles.filter((m) => isAvios(m.source));
  $('#walletBody').innerHTML = `
    <h3 id="walletTitle">Your wallet</h3>
    <p class="sub">Add the cards and miles you actually hold. Wingwise uses only what you enter here, plus Visa and Mastercard offers when those are connected. It stays in this browser and is never stored on our server.</p>
    <h4>Cards</h4>
    ${cards || '<p class="estimate">No cards yet.</p>'}
    <form class="wform" id="cardForm">
      <div class="row2"><div class="field"><label for="wcName">Card name</label><input id="wcName" required placeholder="e.g. Sapphire Preferred" /></div>
      <div class="field"><label for="wcNet">Network</label><select id="wcNet"><option>Visa</option><option>Mastercard</option><option>Amex</option><option>Other</option></select></div></div>
      <div class="row2"><div class="field"><label for="wcKind">Rewards on flights</label><select id="wcKind"><option value="points">Points per $1</option><option value="cashback">Cashback %</option></select></div>
      <div class="field"><label for="wcRate">Rate on flights</label><input id="wcRate" type="number" step="0.1" min="0" max="30" required placeholder="e.g. 3" /></div></div>
      <div class="field"><label for="wcBank">Points it earns (for transfers to airlines)</label><select id="wcBank"><option value="">None, or not a transfer card</option>${Object.entries(BANKS).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
      <div class="row2"><div class="field"><label for="wcValue">Your value per point, ¢ (optional)</label><input id="wcValue" type="number" step="0.1" min="0" max="10" placeholder="Optional" /></div>
      <div class="field"><label for="wcBal">Points balance (optional)</label><input id="wcBal" type="number" min="0" step="1" /></div></div>
      <button class="cta ghost" type="submit">Add card</button>
    </form>
    <h4>Miles</h4>
    ${miles || '<p class="estimate">No miles yet.</p>'}
    ${aviosHeld.length > 1 ? `<p class="cm-w ok"><b>${aviosHeld.reduce((t, m) => t + Number(m.balance || 0), 0).toLocaleString('en-US')} Avios in all.</b> They move 1:1 between these airlines, so Wingwise counts them together.</p>` : ''}
    <form class="wform" id="walletMilesForm">
      <div class="field"><label for="wmSrc">Programme</label><select id="wmSrc" required><option value="">Choose one</option>${Object.entries(WALLET_PROGRAMS).sort((a, b) => a[1].localeCompare(b[1])).map(([k, n]) => `<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
      <div class="field"><label for="wmBal">Balance</label><input id="wmBal" type="number" min="0" step="1" required /></div>
      <button class="cta ghost" type="submit">Add miles</button>
    </form>
    <h4>Live offers from your card networks</h4>
    <div class="net-offers" id="walletOffers"><p class="estimate">Loading offers…</p></div>`;
  $('#cardForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.wallet.cards.push({ id: `c${Date.now()}`, name: $('#wcName').value.trim(), network: $('#wcNet').value, kind: $('#wcKind').value, rate: Number($('#wcRate').value), pointValueCents: $('#wcValue').value === '' ? null : Number($('#wcValue').value), pointsBalance: $('#wcBal').value === '' ? null : Number($('#wcBal').value), bank: $('#wcBank').value || null });
    saveWallet(); renderWallet(); walletChanged();
  });
  $('#walletMilesForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.wallet.miles.push({ id: `m${Date.now()}`, programme: WALLET_PROGRAMS[$('#wmSrc').value], source: $('#wmSrc').value, balance: Number($('#wmBal').value) });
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
  if (milesState.data) renderMilesDetail();
  if (!state.data || !state.q) return;
  clearTimeout(walletTimer);
  walletTimer = setTimeout(async () => {
    try {
      state.data = await apiPost('/api/search', state.q);
      renderResults();
      loadCabins();
      renderCashOrMiles();
    } catch { /* keep current results */ }
  }, 300);
}
document.addEventListener('click', (e) => { if (e.target.closest('[data-wallet]')) { renderWallet(); openDrawer('walletDrawer'); } });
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
  { title: 'Mr Wing', line: 'He reads messages with his own rules. An AI key is optional and helps with looser wording.', ids: ['wing'] },
];
const MONO = { sabre: 'SB', duffel: 'DF', lastminute: 'LM', expedia: 'EX', visa: 'VI', mastercard: 'MC', seatsaero: 'SA', fx: '€$', wing: 'MW' };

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
      ? (i.needs?.length ? `Add ${i.needs.map((n) => `<code>${esc(n)}</code>`).join(' ')} to keys.txt` : (i.note ? esc(i.note) : 'Turned off'))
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
  let usual = null;
  try { usual = localStorage.getItem(HOME_KEY); } catch { /* storage unavailable */ }
  setPlace('from', state.byCode.get(usual) || state.byCode.get('LHR'));
  renderPhoneHome();
  const again = ['#results', '#checkout'].includes(location.hash) && lastSearch();
  if (again) { fillSearch(again); runSearch(again); } else route();
  startWing();
})();

// ---------- miles: real award seats from Seats.aero ----------
const PROGRAM_NAMES = {
  aeroplan: 'Air Canada Aeroplan', alaska: 'Alaska Atmos Rewards', american: 'American AAdvantage', azul: 'Azul Fidelidade',
  connectmiles: 'Copa ConnectMiles', delta: 'Delta SkyMiles', emirates: 'Emirates Skywards', ethiopian: 'Ethiopian ShebaMiles',
  etihad: 'Etihad Guest', eurobonus: 'SAS EuroBonus', finnair: 'Finnair Plus', flyingblue: 'Air France-KLM Flying Blue',
  jetblue: 'JetBlue TrueBlue', lufthansa: 'Lufthansa Miles & More', qantas: 'Qantas Frequent Flyer', qatar: 'Qatar Privilege Club',
  saudia: 'Saudia AlFursan', singapore: 'Singapore KrisFlyer', smiles: 'GOL Smiles', turkish: 'Turkish Miles&Smiles',
  united: 'United MileagePlus', velocity: 'Virgin Australia Velocity', virginatlantic: 'Virgin Atlantic Flying Club', aeromexico: 'Aeromexico Club Premier',
  british: 'British Airways Club (Avios)', cathay: 'Cathay Asia Miles', lifemiles: 'Avianca LifeMiles',
};
const programName = (p) => PROGRAM_NAMES[p] || AVIOS[p] || p;
const WALLET_PROGRAMS = { ...Object.fromEntries(Object.entries(AVIOS).map(([k, n]) => [k, `${n} (Avios)`])), ...PROGRAM_NAMES, qatar: 'Qatar Privilege Club (Avios)', finnair: 'Finnair Plus (Avios)' };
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

function enterMiles() {
  if (!state.milesFrom && state.from) setPlace('milesFrom', state.from);
  if (!state.milesTo) { if (state.to) setPlace('milesTo', state.to); else milesScenery(null); }
  loadWatches();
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
    milesState.prog = '';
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

// Alliances filter by the airline you fly; Avios filters by the programme you pay with.
const rowInGroup = (r, key) => key === 'all' || (key === 'avios' ? isAvios(r.program) : (r.airlines || []).some((c) => allianceOf(c) === key));

// Rows after the alliance and programme filters, with the grid and best-per-cabin rebuilt from them.
function milesView() {
  const d = milesState.data;
  const al = milesState.alliance || 'all';
  const prog = milesState.prog || '';
  const rows = d.rows.filter((r) => rowInGroup(r, al) && (!prog || r.program === prog));
  const grid = {};
  for (const a of rows) {
    const day = (grid[a.date] ||= {});
    if (!day[a.cabin] || a.miles < day[a.cabin].miles) day[a.cabin] = a;
  }
  const best = Object.fromEntries(AWARD_CABINS.map(([c]) => {
    const l = rows.filter((a) => a.cabin === c);
    return [c, l.length ? l.reduce((m, a) => (a.miles < m.miles ? a : m)) : null];
  }));
  return { rows, grid, best };
}

function programTable(allRows) {
  const al = milesState.alliance || 'all';
  const rows = allRows.filter((r) => rowInGroup(r, al));
  const progs = [...new Set(rows.map((r) => r.program))];
  const low = (p, c) => rows.filter((r) => r.program === p && r.cabin === c).reduce((m, r) => (!m || r.miles < m.miles ? r : m), null);
  const order = progs.map((p) => ({ p, min: Math.min(...rows.filter((r) => r.program === p).map((r) => r.miles)) })).sort((a, b) => a.min - b.min);
  const colLow = Object.fromEntries(AWARD_CABINS.map(([c]) => [c, Math.min(...progs.map((p) => low(p, c)?.miles ?? Infinity))]));
  return `<div class="ptable-wrap"><table class="ptable">
    <caption>Lowest one-way miles by programme, ${al === 'all' ? 'all airlines' : al === 'avios' ? 'payable with Avios' : GROUP_NAME[al] + ' airlines'}. Tap a programme to filter.</caption>
    <thead><tr><th scope="col">Programme</th>${AWARD_CABINS.map(([, l]) => `<th scope="col">${l}</th>`).join('')}<th scope="col">Move bank points in from</th></tr></thead>
    <tbody>${order.map(({ p }) => {
      const pal = PROGRAM_ALLIANCE[p] || 'none';
      const tr = transferOptions(p, 1000).map((t) => t.name.split(' ')[0] + (t.via ? ` (via ${AVIOS[t.via].split(' ')[0]})` : '') + (t.ratio !== '1:1' ? ` ${t.ratio}` : ''));
      return `<tr class="${milesState.prog === p ? 'on' : ''}"><th scope="row"><button type="button" class="linkish prog-btn" data-mprog="${esc(p)}">${esc(programName(p))}</button>${pal !== 'none' ? `<span class="tag al-${pal}">${ALLIANCE_NAME[pal]}</span>` : ''}${isAvios(p) ? '<span class="tag al-avios">Avios</span>' : ''}</th>
        ${AWARD_CABINS.map(([c]) => { const r = low(p, c); return r ? `<td class="${r.miles === colLow[c] ? 'lowest' : ''}"><button type="button" class="pcell" data-pick="${r.date}" data-cabin="${c}" data-mprog-pick="${esc(p)}">${milesShort(r.miles)}<small>${esc(taxText(r.taxes)).replace(' + ', '+')} · ${niceDate(r.date, { day: 'numeric', month: 'short' })}</small></button></td>` : '<td class="none">–</td>'; }).join('')}
        <td class="banks">${tr.length ? esc(tr.join(', ')) : '<span class="sub">None of the 5 big banks</span>'}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="fine">Transfer partners from ${esc(TRANSFER_SOURCE.name)}, updated ${niceDate(TRANSFER_SOURCE.updated)}. ${esc(TRANSFER_SOURCE.note)}</p>`;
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
  const v = milesView();
  const dates = Object.keys(d.grid).sort();
  const lows = Object.fromEntries(AWARD_CABINS.map(([c]) => [c, Math.min(...dates.map((x) => v.grid[x]?.[c]?.miles ?? Infinity))]));
  if (milesState.sel && !v.rows.some((r) => r.date === milesState.sel.date && r.cabin === milesState.sel.cabin)) {
    const c = ['business', 'first', 'premium_economy', 'economy'].find((k) => v.best[k]);
    milesState.sel = c ? { date: v.best[c].date, cabin: c } : null;
  }
  const best = AWARD_CABINS.map(([c, label]) => {
    const b = v.best[c];
    return `<button class="mcabin${milesState.sel?.cabin === c ? ' on' : ''}" type="button" data-pick="${b ? b.date : ''}" data-cabin="${c}" ${b ? '' : 'disabled'}>
      <span class="k">${label}</span>
      <span class="v">${b ? milesText(b.miles) : 'No seats'}</span>
      <span class="a">${b ? `${esc(programName(b.program))} · ${niceDate(b.date)}${b.direct ? ' · direct' : ''}` : 'with these filters'}</span>
    </button>`;
  }).join('');
  const alCount = (k) => d.rows.filter((r) => rowInGroup(r, k)).length;
  const alChips = [['all', 'Any airline', d.rows.length], ['star', 'Star Alliance', alCount('star')], ['oneworld', 'oneworld', alCount('oneworld')], ['skyteam', 'SkyTeam', alCount('skyteam')], ['avios', 'Pay with Avios', alCount('avios')]]
    .map(([k, l, n]) => `<button type="button" role="tab" data-malliance="${k}" aria-selected="${(milesState.alliance || 'all') === k}" ${n || k === 'all' ? '' : 'disabled'}>${l} <span class="n">${n}</span></button>`).join('');
  const head = dates.map((x) => `<th scope="col"><span>${niceDate(x, { weekday: 'short' })}</span>${niceDate(x, { day: 'numeric', month: 'short' })}</th>`).join('');
  const rows = AWARD_CABINS.map(([c, label]) => `<tr><th scope="row">${label}</th>${dates.map((x) => {
    const cell = v.grid[x]?.[c];
    if (!cell) return '<td class="none" aria-label="No seats">·</td>';
    const ratio = lows[c] / cell.miles; // 1 = cheapest in this cabin
    const tier = ratio > 0.92 ? 't1' : ratio > 0.6 ? 't2' : ratio > 0.3 ? 't3' : 't4';
    const on = milesState.sel?.date === x && milesState.sel?.cabin === c ? ' on' : '';
    return `<td><button type="button" class="mcell ${tier}${on}" data-pick="${x}" data-cabin="${c}" aria-label="${label}, ${niceDate(x)}: ${milesText(cell.miles)}, ${esc(programName(cell.program))}">${milesShort(cell.miles)}${cell.direct ? '<i title="Direct">•</i>' : ''}</button></td>`;
  }).join('')}</tr>`).join('');
  box.innerHTML = `
    <div class="miles-summary">
      <div class="miles-route"><h3>${esc(from)} to ${esc(to)}</h3><p class="sub">${d.count.toLocaleString('en-US')} award seats across ${d.programs.length} programme${d.programs.length === 1 ? '' : 's'}, ${niceDate(q.from)} to ${niceDate(q.to)}. Prices are one-way. Checked ${ago(d.fetchedAt)}.</p></div>
      <button class="cta ghost" type="button" data-watch-route>Watch this route</button>
    </div>
    <div class="filter-row miles-filters">
      <div class="sort-tabs" role="tablist" aria-label="Airline alliance">${alChips}</div>
      ${milesState.prog ? `<button type="button" class="back" data-mprog="">${esc(programName(milesState.prog))} only ✕</button>` : ''}
    </div>
    <div class="mcabins">${best}</div>
    <h3 class="strip-head">Miles table: every programme side by side</h3>
    ${programTable(d.rows)}
    <h3 class="strip-head">Lowest miles by day and cabin <span class="legend"><i class="t1"></i>lowest <i class="t2"></i><i class="t3"></i><i class="t4"></i>highest · • direct</span></h3>
    <div class="mgrid-wrap"><table class="mgrid"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <div id="milesDetail"></div>`;
  renderMilesDetail();
}

function transferLine(a) {
  const t = transferOptions(a.program, a.miles);
  if (!t.length) return `<p class="xfer sub">No Chase, Amex, Capital One, Citi or Bilt transfer into ${esc(programName(a.program))}; earn these miles directly.</p>`;
  return `<p class="xfer">Move bank points in: ${t.slice(0, 5).map((x) => `<b>${esc(x.name.split(' ').slice(0, 2).join(' '))}</b> ${x.points.toLocaleString('en-US')} pts${x.via ? ` via ${esc(AVIOS[x.via])}` : ''}${x.ratio !== '1:1' ? ` (${x.ratio})` : ''}`).join(' · ')}${isAvios(a.program) ? `. Avios held with ${esc(Object.entries(AVIOS).filter(([k]) => k !== a.program).map(([, n]) => n.split(' ')[0] === 'Aer' ? 'Aer Lingus' : n.split(' ')[0] === 'British' ? 'British Airways' : n.split(' ')[0]).join(', '))} can be moved in too.` : ''}</p>`;
}

function renderMilesDetail() {
  const d = milesState.data, sel = milesState.sel, box = $('#milesDetail');
  if (!sel || !box) return;
  const list = milesView().rows.filter((r) => r.date === sel.date && r.cabin === sel.cabin).sort((a, b) => a.miles - b.miles);
  box.innerHTML = `<h3 class="strip-head">${cabinLabel(sel.cabin)} on ${niceDate(sel.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${list.length} option${list.length === 1 ? '' : 's'}</h3>
    <ol class="award-list">${list.map((a) => `<li class="award">
      <div class="award-main">
        <div class="prog"><span class="pdot" style="background:hsl(${hue(a.program)} 55% 42%)"></span><b>${esc(programName(a.program))}</b><span class="sub">${a.airlines.length ? `on ${esc(airlinesText(a.airlines))}` : ''}</span></div>
        <div class="mil">${milesText(a.miles)}<span class="tax">${esc(taxText(a.taxes))}</span></div>
        <div class="meta">
          <span class="tag ${a.direct ? 'good' : ''}">${a.direct ? 'Direct' : 'With connections'}</span>
          ${a.seats ? `<span class="tag">${a.seats} seat${a.seats === 1 ? '' : 's'} left</span>` : ''}
          ${planTag(walletPlan(a.program, a.miles, state.wallet), programName(a.program))}
          <span class="seen">Seen ${ago(a.seenAt)}</span>
        </div>
        ${transferLine(a)}
        <details class="cm-steps"><summary>How to book it</summary><ol>${bookingSteps({ program: a.program, programName: programName(a.program), miles: a.miles, taxesText: a.taxesUsd != null ? usd(a.taxesUsd) : taxText(a.taxes).replace(' + ', ''), plan: walletPlan(a.program, a.miles, state.wallet), date: niceDate(a.date), cabinText: cabinLabel(a.cabin) }).map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>
      </div>
      <div class="award-act">
        <button class="back" type="button" data-trip="${esc(a.availabilityId || '')}" data-cabin="${a.cabin}" data-date="${a.date}" aria-expanded="${milesState.open === a.id}">Flights and booking</button>
        <button class="back" type="button" data-watch-award="${esc(a.id)}">Watch</button>
      </div>
      <div class="trip-box" id="trip-${esc(a.id).replace(/[^\w-]/g, '_')}" ${milesState.open === a.id ? '' : 'hidden'}></div>
    </li>`).join('')}</ol>`;
}

async function onMilesClick(e) {
  const mpp = e.target.closest('[data-mprog-pick]');
  if (mpp) { milesState.prog = mpp.dataset.mprogPick; milesState.sel = { date: mpp.dataset.pick, cabin: mpp.dataset.cabin }; renderMiles(); $('#milesDetail').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); return; }
  const pick = e.target.closest('[data-pick]');
  if (pick && pick.dataset.pick) {
    milesState.sel = { date: pick.dataset.pick, cabin: pick.dataset.cabin };
    $$('.mcell.on, .mcabin.on', $('#milesResults')).forEach((x) => x.classList.remove('on'));
    $$(`.mcell[data-pick="${pick.dataset.pick}"][data-cabin="${pick.dataset.cabin}"], .mcabin[data-cabin="${pick.dataset.cabin}"]`, $('#milesResults')).forEach((x) => x.classList.add('on'));
    renderMilesDetail();
    $('#milesDetail').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  const mal = e.target.closest('[data-malliance]');
  if (mal) { milesState.alliance = mal.dataset.malliance; return renderMiles(); }
  const mp = e.target.closest('[data-mprog]');
  if (mp) { milesState.prog = mp.dataset.mprog === milesState.prog ? '' : mp.dataset.mprog; return renderMiles(); }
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
    const res = await watchFetch('/api/watches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ origin: q.origin, destination: q.destination, from: q.from, to: q.to, includeDynamic: q.includeDynamic, ...extra }) });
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
    const data = await (await watchFetch('/api/watches')).json();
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
  $$('[data-alert]').forEach((badge) => { badge.hidden = !unseen; badge.textContent = String(unseen); });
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
    await watchFetch(`/api/watches/${id}/check`, { method: 'POST' }).catch(() => {});
    return loadWatches();
  }
  if (e.target.closest('[data-remove]')) {
    await watchFetch(`/api/watches/${id}`, { method: 'DELETE' }).catch(() => {});
    return loadWatches();
  }
  if (e.target.closest('[data-seen]')) {
    await watchFetch(`/api/watches/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ markSeen: true }) }).catch(() => {});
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
  await watchFetch(`/api/watches/${card.dataset.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetMiles: v || null }) }).catch(() => {});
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
// ---------- cash or miles: one answer for this search ----------
// Real fare (fare sources) vs real award seats (Seats.aero), valued per mile, plus
// what the traveller's own wallet can cover. Every number on the card comes from a source.
const cents = (n) => `${Number(n.toFixed(2))}¢`;
const nearestAward = (rows, date, cabin) => {
  const same = rows.filter((r) => r.cabin === cabin && r.taxesUsd != null);
  const exact = same.filter((r) => r.date === date).sort((x, y) => x.miles - y.miles)[0];
  if (exact) return exact;
  return same.filter((r) => Math.abs(daysBetween(date, r.date)) <= 3)
    .sort((x, y) => Math.abs(daysBetween(date, x.date)) - Math.abs(daysBetween(date, y.date)) || x.miles - y.miles)[0] || null;
};
const planTag = (p, programText) => {
  if (!p || p.status === 'unknown') return '';
  if (p.status === 'have') return `<span class="tag good">You have enough ${esc(programText)} miles</span>`;
  if (p.status === 'combine') return `<span class="tag good">Enough once you move ${p.moves.reduce((t, m) => t + m.amount, 0).toLocaleString('en-US')} Avios</span>`;
  if (p.status === 'transfer') return `<span class="tag good">Move ${p.use.points.toLocaleString('en-US')} ${esc(p.use.name.split(' ')[0])} points</span>`;
  return `<span class="tag warn">${p.short ? `${p.short.toLocaleString('en-US')} miles short` : 'Not enough in one place'}</span>`;
};

async function loadMilesTeaser(q) {
  const box = $('#milesTeaser');
  box.innerHTML = '';
  state.cm = null;
  if (!state.config.awards?.enabled) return;
  const today = new Date().toISOString().slice(0, 10);
  const around = (d) => (addDays(d, -3) < today ? today : addDays(d, -3));
  try {
    const [out, back] = await Promise.all([
      apiPost('/api/miles', { origin: q.origin, destination: q.destination, from: around(q.date), days: 7, includeDynamic: true }),
      q.returnDate ? apiPost('/api/miles', { origin: q.destination, destination: q.origin, from: around(q.returnDate), days: 7, includeDynamic: true }) : null,
    ]);
    if (state.q !== q) return;
    state.cm = { q, out, back };
    renderCashOrMiles();
  } catch { /* optional: the fare results stand on their own */ }
}

function renderCashOrMiles() {
  const box = $('#milesTeaser');
  const cm = state.cm;
  if (!box || !cm || state.q !== cm.q) return;
  const q = cm.q;
  const cabin = q.cabin;
  const legs = [nearestAward(cm.out.rows, q.date, cabin)];
  if (q.returnDate) legs.push(cm.back ? nearestAward(cm.back.rows, q.returnDate, cabin) : null);
  const goSee = `<button class="back" type="button" id="teaserGo">See every programme and date</button>`;
  const wire = () => $('#teaserGo')?.addEventListener('click', () => {
    setPlace('milesFrom', state.byCode.get(q.origin)); setPlace('milesTo', state.byCode.get(q.destination));
    $('#milesStart').value = cm.out.query.from; $('#milesDays').value = '14';
    show('miles'); loadWatches(); runMiles();
  });
  if (legs.some((l) => !l)) {
    const missing = !legs[0] ? `going out around ${niceDate(q.date)}` : `coming back around ${niceDate(q.returnDate)}`;
    box.innerHTML = `<section class="cm cm-none"><div class="cm-head"><b>Cash or miles?</b></div>
      <p>No ${esc(CABIN_LABEL[cabin])} award seats ${missing}, so paying cash is the way to book these dates. ${cm.out.count ? 'Other dates and cabins do have award seats.' : ''}</p>${cm.out.count ? goSee : ''}</section>`;
    wire();
    return;
  }
  const best = filteredOffers().find((o) => o.eval.comparable);
  if (!best) return;
  const pax = q.adults || 1;
  const cashUsd = best.eval.trueCostUsd / pax;
  const myCents = myPointValue(state.wallet);
  const hasWallet = state.wallet.cards.some((c) => c.bank && c.pointsBalance) || state.wallet.miles.some((m) => m.balance);
  const canPay = (pl) => ['have', 'combine', 'transfer'].includes(pl.status);
  // Every programme that has seats on these exact dates, both ways, priced and planned against the wallet.
  const pools = legs.map((l, i) => (i ? cm.back : cm.out).rows.filter((r) => r.cabin === cabin && r.date === l.date && r.taxesUsd != null));
  const progs = [...new Set(pools[0].map((r) => r.program))].filter((pg) => pools.every((pool) => pool.some((r) => r.program === pg)));
  const options = progs.map((pg) => {
    const ls = pools.map((pool) => pool.filter((r) => r.program === pg).sort((x, y) => x.miles - y.miles)[0]);
    const miles = ls.reduce((t, l) => t + l.miles, 0);
    const taxesUsd = ls.reduce((t, l) => t + l.taxesUsd, 0);
    const plan = walletPlan(pg, miles * pax, state.wallet);
    // What the traveller actually gives up per seat: airline miles, or bank points where they move them in.
    const spent = plan.status === 'transfer' ? (Math.min(plan.have, miles * pax) + (plan.moves || []).reduce((t, m) => t + m.amount, 0) + plan.use.points) / pax : miles;
    return { pg, ls, miles, taxesUsd, plan, spent, unit: plan.status === 'transfer' ? 'point' : 'mile', value: cashOrMiles({ cashUsd, miles: spent, taxesUsd, myCents }) };
  }).sort((x, y) => x.miles - y.miles || x.taxesUsd - y.taxesUsd);
  // Mixed programmes (no single one flies both ways on these dates): fall back to the cheapest per flight.
  const cheapest = options[0] || (() => {
    const miles = legs.reduce((t, l) => t + l.miles, 0), taxesUsd = legs.reduce((t, l) => t + (l.taxesUsd || 0), 0);
    return { pg: null, ls: legs, miles, taxesUsd, plan: { status: 'unknown' }, unit: 'mile', value: cashOrMiles({ cashUsd, miles, taxesUsd, myCents }), mixed: true };
  })();
  const payable = options.find((o) => canPay(o.plan)) || null;
  const pick = hasWallet && payable ? payable : cheapest; // what the card is about
  const v = pick.value;
  const progOf = (o) => (o.mixed ? legs.map((l) => programName(l.program)).join(' + ') : programName(o.pg));
  const legLine = (l, i) => `<li><span class="sub">${legs.length > 1 ? (i ? 'Coming back' : 'Going') : 'One way'} · ${niceDate(l.date)}${l.date !== (i ? q.returnDate : q.date) ? ' (nearest date with seats)' : ''}</span>
    <b>${milesText(l.miles)}</b> + ${usd(l.taxesUsd || 0)} with ${esc(programName(l.program))}${l.airlines?.length ? ` on ${esc(airlinesText(l.airlines))}` : ''}${l.direct ? ', direct' : ''}</li>`;
  const pname = esc(progOf(pick));
  let verdictText;
  if (hasWallet && !payable) verdictText = `Pay cash, or top up your miles. The cheapest award, ${esc(progOf(cheapest))} at ${cents(cheapest.value?.cents ?? 0)} a mile, needs miles your wallet can't cover.`;
  else if (!v) verdictText = 'Compare the two prices below.';
  else if (v.verdict === 'miles') verdictText = `Use miles here. ${pname} gets you ${cents(v.cents)} for each ${pick.unit} you spend, more than the ${cents(myCents)} you value a point at.`;
  else if (v.verdict === 'cash' && v.saveUsd <= 0) verdictText = 'Pay cash here. The taxes on the award cost more than the ticket itself.';
  else if (v.verdict === 'cash') verdictText = `Pay cash here. ${pname} only gets you ${cents(v.cents)} for each ${pick.unit} you spend, less than the ${cents(myCents)} you value a point at.`;
  else verdictText = `${pname} gets you ${cents(v.cents)} for each ${pick.unit} you spend on this trip. Add what a point is worth to you in your wallet, and Wingwise will tell you which to use.`;
  const planHtml = (o) => {
    const prog = esc(progOf(o));
    const total = o.miles * pax;
    if (o.plan.status === 'have') return `<p class="cm-w ok">You already hold enough ${prog} miles (${o.plan.have.toLocaleString('en-US')}) for ${total.toLocaleString('en-US')}.</p>`;
    const mv = (o.plan.moves || []).map((m) => `${m.amount.toLocaleString('en-US')} Avios from ${esc(m.name)}`).join(' and ');
    if (o.plan.status === 'combine') return `<p class="cm-w ok">You can cover ${total.toLocaleString('en-US')} ${prog} miles by moving ${mv}. Avios move 1:1.</p>`;
    if (o.plan.status === 'transfer') return `<p class="cm-w ok">You can cover ${total.toLocaleString('en-US')} ${prog} miles by moving ${mv ? `${mv}, plus ` : ''}${o.plan.use.points.toLocaleString('en-US')} of your ${o.plan.use.balance.toLocaleString('en-US')} ${esc(o.plan.use.name)} points${o.plan.use.ratio !== '1:1' ? ` at ${o.plan.use.ratio}` : ''}${o.plan.use.via ? `, through ${esc(o.plan.use.viaName)}` : ''}.</p>`;
    if (o.plan.status === 'short') return `<p class="cm-w warn">For ${total.toLocaleString('en-US')} ${prog} miles you're ${o.plan.short.toLocaleString('en-US')} short, counting ${isAvios(o.pg) ? 'all your Avios and ' : ''}the bank points you can move in.</p>`;
    if (o.mixed) return '<p class="cm-w">No single programme has seats both ways on these dates, so this would be two separate award bookings.</p>';
    const banks = transferOptions(o.pg, total).map((t) => t.name.split(' ')[0]);
    const from = banks.length ? `They come from ${esc(banks.join(', '))} points.` : "The big banks don't transfer to it.";
    return `<p class="cm-w">${hasWallet ? `Your wallet has no ${prog} miles or partner bank points.` : 'Add your balances in the wallet to see if you can book this.'} ${from}</p>`;
  };
  const altHtml = hasWallet && payable && payable !== cheapest
    ? `<p class="cm-w">Lowest on these dates is ${milesText(cheapest.miles)} with ${esc(progOf(cheapest))}, but your wallet can't pay for it.</p>` : '';
  const miles = pick.miles, taxesUsd = pick.taxesUsd;
  const uniq = bookingSteps({
    program: pick.pg, programName: progOf(pick), miles, travellers: pax, taxesText: usd(taxesUsd * pax), plan: pick.plan,
    date: pick.ls.map((l) => niceDate(l.date)).join(' and '), cabinText: CABIN_LABEL[cabin],
  });
  const walletHtml = planHtml(pick) + altHtml;
  box.innerHTML = `<section class="cm cm-${hasWallet && !payable ? 'cash' : v?.verdict || 'open'}" aria-label="Cash or miles">
    <div class="cm-head"><b>Cash or miles?</b><span class="sub">${esc(CABIN_LABEL[cabin])}, per traveller${legs.length > 1 ? ', both flights' : ''}</span></div>
    <p class="cm-verdict">${verdictText}</p>
    <div class="cm-cols">
      <div class="cm-col"><span class="k">Pay cash</span><span class="v">${usd(cashUsd)}</span><span class="sub">${esc(best.airline.name)} on ${esc(SOURCE_LABEL(best.source))}${best.eval.savingsUsd > 0.5 ? ', after your card rewards' : ''}${state.sample ? '. Sample fare, so this is a preview' : ''}</span></div>
      <div class="cm-col"><span class="k">Use miles</span><span class="v">${milesText(miles)}</span><span class="sub">+ ${usd(taxesUsd)} taxes and fees${v ? ` · ${cents(v.cents)} a ${pick.unit}${pick.unit === 'point' ? `, as you'd spend ${Math.round(pick.spent).toLocaleString('en-US')} ${pick.plan.have || pick.plan.moves?.length ? 'miles and bank points' : 'bank points'}` : ''}` : ''}</span></div>
    </div>
    <ul class="cm-legs">${pick.ls.map(legLine).join('')}</ul>
    ${walletHtml}
    <details class="cm-steps"><summary>How to book it with miles</summary><ol>${uniq.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></details>
    <p class="fine">Value is the cash fare minus the award's taxes, divided by the miles, or by the bank points you'd move in. Award seats from Seats.aero, seen ${ago(pick.ls[0].seenAt)}; taxes converted at ECB rates. Transfer ratios: ${esc(TRANSFER_SOURCE.name)}.</p>
    ${goSee}
  </section>`;
  wire();
}
wireMiles();


// ---------- destination: where you're going and what you'll see (Wikipedia) ----------
const destCache = new Map();
// One fetch per destination, shared by every screen that shows it.
function getDest(code) {
  if (!code) return Promise.resolve(null);
  if (!destCache.has(code)) {
    destCache.set(code, fetch(`/api/destination?code=${encodeURIComponent(code)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  }
  return destCache.get(code);
}
async function loadDestination(q) {
  const box = $('#destPanel');
  if (box.dataset.code !== q.destination) { box.hidden = true; box.innerHTML = ''; }
  box.dataset.code = q.destination;
  const d = await getDest(q.destination);
  if (!d) return;
  if (state.q !== q) return;
  const intro = (d.intro || '').split(/(?<=\.)\s+/).slice(0, 3).join(' ');
  const stay = q.returnDate ? daysBetween(q.date, q.returnDate) : null;
  box.innerHTML = `
    <div class="dest-top">
      ${d.hero?.src || d.image ? `<img class="dest-photo" src="${esc(d.hero?.src || d.image)}" alt="${esc(d.city)}" loading="lazy" />` : ''}
      <div class="dest-text">
        <p class="dest-kicker">Where you’re going${stay ? `, for ${stay} night${stay === 1 ? '' : 's'}` : ''}</p>
        <h3>${esc(d.city)}<span>${esc(d.country)}</span></h3>
        <p>${esc(intro)}</p>
        <a href="${esc(d.url)}" target="_blank" rel="noopener">Read more about ${esc(d.city)} on Wikipedia</a>
      </div>
    </div>
    ${d.sights?.length ? `<h4 class="dest-h">What you’ll see</h4>
    <ul class="sights">${d.sights.map((x) => `<li class="sight">
      <a href="${esc(x.url)}" target="_blank" rel="noopener">
        <img src="${esc(x.image)}" alt="" loading="lazy" />
        <span class="sight-name">${esc(x.title)}</span>
        ${x.description ? `<span class="sight-desc">${esc(x.description)}</span>` : ''}
        ${x.extract ? `<span class="sight-ex">${esc(x.extract)}</span>` : ''}
      </a></li>`).join('')}</ul>` : ''}
    <p class="dest-credit">Text and photos from Wikipedia and Wikimedia Commons (CC BY-SA). Sights are Wikipedia articles within 10 km of the city centre.</p>`;
  box.hidden = false;
}


// ---------- return ticket vs two one-way tickets ----------
// Is it cheaper to touch down on the way? Direct, one ticket with stops, and two tickets through a city en route.
const waitText = (m) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
async function loadSplits(q) {
  const box = $('#splitBox');
  box.innerHTML = '<div class="oneway checking"><span class="sub">Checking whether stopping on the way is cheaper…</span></div>';
  let d;
  try { d = await apiPost('/api/splits', q); } catch { box.innerHTML = ''; return null; }
  if (state.q !== q) return null;
  const s = d.split;
  const splitWins = d.splitSave > 0.5;
  const stopsWin = !splitWins && d.stopsSave > 0.5;
  if (!s && !d.withStops) { box.innerHTML = ''; return d; }
  const title = splitWins ? `Stop in ${s.city} on two tickets and save ${usd(d.splitSave)}`
    : stopsWin ? `Touching down on the way saves ${usd(d.stopsSave)}`
      : d.direct ? 'Flying direct is already the cheapest' : 'One ticket is the cheapest way';
  const who = q.adults > 1 ? ` for ${q.adults} travellers` : '';
  const col = (k, o, sub, on) => (o ? `<div class="sp-col ${on ? 'on' : ''}"><span class="k">${k}</span><b class="big">${usd(o.usd)}</b><span class="sub">${sub}</span></div>` : `<div class="sp-col none"><span class="k">${k}</span><span class="sub">None found on these dates</span></div>`);
  const t = (x) => String(x).slice(11, 16);
  const leg = (x, i) => `<li><b>Ticket ${i + 1}: ${esc(cityOf(x.query.origin))} to ${esc(cityOf(x.query.destination))}</b> ${usd(x.usd)} with ${esc(x.airline || '')}
      ${x.slices.map((l) => `<span class="sub">${niceDate(l.departAt)} ${t(l.departAt)} ${esc(l.origin)} to ${esc(l.destination)} ${t(l.arriveAt)}${day10(l.arriveAt) !== day10(l.departAt) ? `, ${niceDate(l.arriveAt)}` : ''}, ${stopsText(l.stops).toLowerCase()}</span>`).join('')}
      <button type="button" class="linkish" data-split="${esc(JSON.stringify(x.query))}">Open this ticket</button></li>`;
  box.innerHTML = `<section class="oneway ${splitWins || stopsWin ? 'win' : ''}" aria-label="Direct compared with stopping on the way">
    <div class="ow-head"><h3>${title}</h3><p class="sub">Prices are totals${who}${q.returnDate ? ', both ways' : ''}${d.usedSample ? ' (sample preview)' : ''}.</p></div>
    <div class="sp-grid">
      ${col('Direct', d.direct, esc(d.direct?.airline || ''), !splitWins && !stopsWin && d.direct)}
      ${col('One ticket with stops', d.withStops, `${esc(d.withStops?.airline || '')}, ${stopsText(d.withStops?.stops).toLowerCase()}`, stopsWin)}
      ${s ? col(`Two tickets via ${esc(s.city)}`, s, `${esc([...new Set(s.tickets.map((x) => x.airline))].join(' and '))}`, splitWins) : ''}
    </div>
    ${s ? `<details class="cm-steps" ${splitWins ? 'open' : ''}><summary>${splitWins ? 'The two tickets' : `See the two tickets via ${esc(s.city)}`}</summary>
      <ol class="sp-legs">${s.tickets.map(leg).join('')}</ol>
      <p class="cm-w">You’d have ${waitText(s.waitOut)} in ${esc(s.city)} going${s.waitBack != null ? ` and ${waitText(s.waitBack)} coming back` : ''}.${[s.waitOut, s.waitBack].some((w, k) => w != null && day10(k ? s.tickets[1].slices[1].arriveAt : s.tickets[0].slices[0].arriveAt) !== day10(k ? s.tickets[0].slices[1].departAt : s.tickets[1].slices[0].departAt)) ? ' That includes a night, so allow for a hotel.' : ''}${s.waitBack != null && day10(s.tickets[0].slices[1].departAt) > q.returnDate ? ` You’d fly the last part home on ${niceDate(s.tickets[0].slices[1].departAt)}.` : ''}</p>
      <p class="cm-w warn"><b>Before you choose this:</b> these are separate bookings. If the first flight is late, the second airline doesn’t have to help. You collect and check in your bags again, pay for bags on each ticket, and may need a visa to enter ${esc(s.country)}.</p></details>` : ''}
    <p class="fine">${d.tried.length ? `We priced separate tickets through ${esc(d.tried.join(', '))}, with 3 to 12 hours between flights.` : ''}${d.testFares ? ' Some of these fares come from airline test systems, so treat the saving as a demonstration, not a real price.' : ''}</p>
  </section>`;
  return d;
}
const day10 = (x) => String(x || '').slice(0, 10);
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-split]');
  if (!b) return;
  const q = JSON.parse(b.dataset.split);
  setPlace('from', state.byCode.get(q.origin)); setPlace('to', state.byCode.get(q.destination));
  state.period = null;
  runSearch(q);
});

async function loadOneWays(q) {
  const box = $('#oneWayBox');
  box.innerHTML = '';
  if (!q.returnDate) return;
  box.innerHTML = '<div class="oneway checking"><span class="sub">Also pricing each direction as a separate one-way ticket…</span></div>';
  let d;
  try { d = await apiPost('/api/oneways', q); } catch { box.innerHTML = ''; return; }
  if (state.q !== q) return;
  if (!d.returnFare || d.twoOneWays == null) { box.innerHTML = ''; return; }
  const cheaper = d.saving > 0.5;
  const fare = (o, label) => `<div class="ow-leg"><span class="k">${label}</span><b>${usd(o.usd)}</b><span class="sub">${esc(o.airline || '')}, ${stopsText(o.stops)}, ${niceDate(o.departAt)}</span></div>`;
  const same = d.sameAirline && d.sameAirline.returnFareSameAirline
    ? `<p class="ow-same">Same airline both ways (${esc(d.sameAirline.out.airline)}): two one-ways ${usd(d.sameAirline.total)} vs its return fare ${usd(d.sameAirline.returnFareSameAirline.usd)}${d.sameAirline.returnFareSameAirline.usd - d.sameAirline.total > 0.5 ? `, so one-ways save ${usd(d.sameAirline.returnFareSameAirline.usd - d.sameAirline.total)}` : d.sameAirline.total - d.sameAirline.returnFareSameAirline.usd > 0.5 ? `, so the return fare saves ${usd(d.sameAirline.total - d.sameAirline.returnFareSameAirline.usd)}` : ', the same'}.</p>`
    : '';
  box.innerHTML = `<section class="oneway ${cheaper ? 'win' : ''}" aria-label="Return ticket compared with two one-way tickets">
    <div class="ow-head">
      <h3>${cheaper ? `Two one-way tickets save ${usd(d.saving)}` : d.saving < -0.5 ? `The return ticket is ${usd(-d.saving)} cheaper than two one-ways` : 'Return and two one-ways cost the same'}</h3>
      <p class="sub">Each direction priced on its own from the same live sources${d.usedSample ? ' (sample preview)' : ''}.</p>
    </div>
    <div class="ow-grid">
      <div class="ow-col"><span class="k">Best return ticket</span><b class="big">${usd(d.returnFare.usd)}</b><span class="sub">${esc(d.returnFare.airline || '')}, both ways</span></div>
      <div class="ow-col">${fare(d.oneWayOut, 'One-way going')}${fare(d.oneWayBack, 'One-way coming back')}<div class="ow-total"><span class="k">Two one-ways</span><b>${usd(d.twoOneWays)}</b></div></div>
    </div>
    ${same}
    ${cheaper ? '<p class="fine">Two separate tickets aren’t protected as one trip: if the first flight is cancelled, the airline on the return isn’t obliged to rebook you.</p>' : ''}
  </section>`;
}


// ---------- scenery: the pictures follow what the traveller picks ----------
async function sceneryFor(a) {
  if (!a) { if (hero.pinned) showScene(hero.index); return; }
  hero.pinned = true;
  $('#hero').classList.add('paused');
  $$('.rail-card').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
  const action = `<button type="button" class="cta light" data-place="${a.iata}">Look around ${esc(a.city)}</button>`;
  sceneText({ code: a.iata, name: a.city, where: a.country || '', action, credit: '' });
  heroImages().forEach((x) => x.classList.remove('on')); // never leave another place's photo behind this name
  $$('#heroPhotos .extra').forEach((x) => x.remove());
  const d = await getDest(a.iata);
  if (state.to?.iata !== a.iata) return;
  const own = photoFor(a.iata);
  const src = d?.hero?.src || own?.src;
  if (!src) return;
  const img = new Image();
  img.className = 'extra';
  img.alt = '';
  img.onload = () => {
    if (state.to?.iata !== a.iata) return;
    $('#heroPhotos').append(img);
    requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('on')));
    $('#windowCredit').innerHTML = d?.hero?.src ? `${d.hero.shows ? `${esc(d.hero.shows)}. ` : ''}Photo from <a href="${esc(d.hero.file || d.url)}" target="_blank" rel="noopener">Wikipedia</a>` : creditHtml(own.credit);
  };
  img.src = src;
}

// The Miles page wears the photo of the place you're flying to.
async function milesScenery(a) {
  const code = a?.iata || '';
  $('#milesTitle').textContent = a ? `Fly to ${a.city} on miles` : 'Fly on miles';
  const d = code ? await getDest(code) : null;
  if ((state.milesTo?.iata || '') !== code) return;
  const own = photoFor(code) || (code ? null : WINDOW_PHOTOS.at(-1));
  const src = d?.hero?.src || own?.src;
  const box = $('#milesPhoto');
  box.classList.toggle('on', Boolean(src));
  box.style.backgroundImage = src ? `url("${src.replace(/"/g, '%22')}")` : '';
  $('#milesCredit').innerHTML = d?.hero?.src ? `${d.hero.shows ? `${esc(d.hero.shows)}. ` : ''}Photo from <a href="${esc(d.hero.file || d.url)}" target="_blank" rel="noopener">Wikipedia</a>` : own ? creditHtml(own.credit) : '';
}

// ---------- explore: every place Wingwise flies to ----------
const explore = { places: null, region: '', loading: null };
const fetchPlaces = () => (explore.loading ||= fetch('/api/scenes').then((r) => { if (!r.ok) throw new Error(); return r.json(); }).then((d) => (explore.places = d.places)).catch(() => { explore.loading = null; return null; }));
const awayText = (p) => {
  const km = state.from ? distanceKm(state.from, p) : null;
  return km ? `${km.toLocaleString('en-US')} km from ${state.from.city}` : '';
};
function exploreList() {
  const list = filterPlaces((explore.places || []).filter((p) => p.code !== state.from?.iata), { region: explore.region, text: $('#exText').value });
  const sort = $('#exSort').value;
  if (sort === 'mix') return mixRegions(list);
  const km = (p) => distanceKm(state.from, p) ?? 0;
  return [...list].sort((x, y) => (sort === 'near' ? km(x) - km(y) : km(y) - km(x)));
}
async function renderExplore() {
  $('#exRegions').innerHTML = ['', ...REGIONS].map((r) => `<button type="button" data-region="${r}" aria-pressed="${explore.region === r}">${r || 'Everywhere'}</button>`).join('');
  if (!explore.places) {
    $('#exGrid').innerHTML = Array.from({ length: 8 }, () => '<div class="xcard wait"></div>').join('');
    await fetchPlaces();
  }
  if (!explore.places) { $('#exGrid').innerHTML = '<div class="empty-state"><h3>The places didn’t load</h3><p>Check the internet connection, then open Explore again.</p></div>'; return; }
  const list = exploreList();
  $('#exCount').textContent = list.length ? `${list.length} place${list.length === 1 ? '' : 's'}` : '';
  $('#exGrid').innerHTML = list.map((p) => `<button type="button" class="xcard" data-place="${p.code}">
      ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : ''}
      <span class="code">${p.code}</span>
      <span class="xt"><strong>${esc(p.name)}</strong><span>${esc(p.country !== p.name ? p.country : p.description || '')}</span><small>${esc([p.shows && `Photo: ${p.shows}`, awayText(p)].filter(Boolean).join('. '))}</small></span>
    </button>`).join('') || '<div class="empty-state"><h3>No place matches that</h3><p>Try a country name, or choose Everywhere.</p></div>';
}
$('#exRegions').addEventListener('click', (e) => { const b = e.target.closest('[data-region]'); if (b) { explore.region = b.dataset.region; renderExplore(); } });
$('#exText').addEventListener('input', () => renderExplore());
$('#exSort').addEventListener('change', () => renderExplore());

// One place, full screen: what it is, what you'll see, and the two ways to get there.
async function openPlace(code, { push = true } = {}) {
  const a = state.byCode.get(code);
  if (!a) return;
  const box = $('#placeBody');
  box.dataset.code = code;
  const own = photoFor(code);
  box.innerHTML = `<div class="pl-hero"><div class="pl-photo"></div><div class="pl-in">
      <button type="button" class="back pl-back" data-go="explore">All places</button>
      <p class="scene-where"><span class="code">${a.iata}</span><span>${esc(a.country)}</span></p>
      <h2 class="scene-name" style="--len:${Math.max(a.city.length, 5)}">${esc(a.city)}</h2>
      <p class="pl-lead"></p>
      <div class="scene-act"><button type="button" class="cta" data-fly="${a.iata}">Find flights to ${esc(a.city)}</button><button type="button" class="cta light" data-miles-to="${a.iata}">See prices in miles</button></div>
      <p class="credit"></p></div></div>
    <div class="pl-body"></div>`;
  show('place', { push, hash: `place/${code}` });
  document.title = `${a.city} · Wingwise`;
  const setPhoto = (src, credit) => {
    const img = new Image();
    img.onload = () => { if (box.dataset.code !== code) return; const ph = $('.pl-photo', box); ph.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`; ph.classList.add('on'); $('.pl-hero .credit', box).innerHTML = credit; };
    img.src = src;
  };
  const [d] = await Promise.all([getDest(code), fetchPlaces()]);
  if (box.dataset.code !== code) return;
  if (d?.hero?.src) setPhoto(d.hero.src, `${d.hero.shows ? `${esc(d.hero.shows)}. ` : ''}Photo from <a href="${esc(d.hero.file || d.url)}" target="_blank" rel="noopener">Wikipedia</a>`);
  else if (own) setPhoto(own.src, creditHtml(own.credit));
  const away = awayText(a);
  $('.pl-lead', box).textContent = [d?.description, away].filter(Boolean).join('. ');
  const intro = (d?.intro || '').split(/(?<=\.)\s+/).slice(0, 4).join(' ');
  const all = mixRegions(explore.places || []);
  const at = all.findIndex((p) => p.code === code);
  const next = all.length > 3 ? [1, 2, 3].map((n) => all[(at + n + all.length) % all.length]) : [];
  $('.pl-body', box).innerHTML = `
    ${d ? `<p class="pl-intro">${esc(intro)} <a href="${esc(d.url)}" target="_blank" rel="noopener">Read more on Wikipedia</a></p>` : '<p class="pl-intro">Wikipedia didn’t answer just now, so there’s no introduction to show. You can still search flights.</p>'}
    ${d?.sights?.length ? `<h3>What you’ll see</h3><div class="pl-sights">${d.sights.map((x, i) => `<a class="pl-sight${i % 5 === 0 ? ' wide' : ''}" href="${esc(x.url)}" target="_blank" rel="noopener"><img src="${esc(x.image)}" alt="" loading="lazy" /><span><strong>${esc(x.title)}</strong>${x.extract || x.description ? `<span>${esc(x.extract || x.description)}</span>` : ''}</span></a>`).join('')}</div>
    <p class="fine">Text and photos from Wikipedia and Wikimedia Commons (CC BY-SA). Sights are within 10 km of the city centre.</p>` : ''}
    <div class="pl-cta"><p>Ready to go to ${esc(a.city)}?</p><button type="button" class="cta" data-fly="${a.iata}">Find flights</button></div>
    ${next.length ? `<h3>Keep looking around</h3><div class="ex-grid three">${next.map((p) => `<button type="button" class="xcard" data-place="${p.code}">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy" onerror="this.remove()" />` : ''}<span class="code">${p.code}</span><span class="xt"><strong>${esc(p.name)}</strong><span>${esc(p.country !== p.name ? p.country : '')}</span></span></button>`).join('')}</div>` : ''}`;
}

// ---------- results: section menu that follows the scroll ----------
const jumpSeen = new IntersectionObserver((es) => {
  for (const x of es) x.target.dataset.seen = x.isIntersecting ? '1' : '';
  const cur = $$('.view-results .sec').find((el) => el.dataset.seen);
  if (cur) $$('[data-jump]').forEach((b) => (b.dataset.jump === cur.id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
}, { rootMargin: '-140px 0px -55% 0px' });
$$('.view-results .sec').forEach((el) => jumpSeen.observe(el));

async function renderRouteBanner(q) {
  $('#jumpPlace').textContent = cityOf(q.destination);
  const box = $('#routeBanner');
  const o = state.byCode.get(q.origin), t = state.byCode.get(q.destination);
  $('#viewResults').classList.add('has-banner');
  box.innerHTML = `<div class="rb-photo"></div><div class="rb-text">
      <p class="rb-route"><span>${esc(q.origin)}</span><svg viewBox="0 0 48 24" aria-hidden="true"><path d="M2 12h40M34 4l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3"/></svg><span>${esc(q.destination)}</span>${q.returnDate ? '<em>and back</em>' : ''}</p>
      <h2>${esc(t?.city || q.destination)}</h2>
      <p class="rb-sub">From ${esc(o?.city || q.origin)}, ${niceDate(q.date, { weekday: 'short', day: 'numeric', month: 'short' })}${q.returnDate ? ` to ${niceDate(q.returnDate, { weekday: 'short', day: 'numeric', month: 'short' })}` : ''}. ${q.adults} traveller${q.adults > 1 ? 's' : ''}, ${(CABIN_LABEL[q.cabin] || q.cabin).toLowerCase()}.</p>
    </div><p class="rb-credit"></p>`;
  const d = await getDest(q.destination);
  if (state.q !== q || !d?.hero?.src) return;
  box.querySelector('.rb-photo').style.backgroundImage = `url("${d.hero.src.replace(/"/g, '%22')}")`;
  box.querySelector('.rb-photo').classList.add('on');
  box.querySelector('.rb-credit').innerHTML = `${d.hero.shows ? `${esc(d.hero.shows)}, ${esc(d.city)}. Photo` : `Photo of ${esc(d.city)}`} from <a href="${esc(d.hero.file || d.url)}" target="_blank" rel="noopener">Wikipedia</a>`;
  $('#viewResults').style.setProperty('--dest-photo', `url("${d.hero.src.replace(/"/g, '%22')}")`);
}

async function drawerScenery(o) {
  const code = o.slices[0].destination;
  const d = await getDest(code);
  const box = $('#drawerPhoto');
  if (!box || state.offer !== o || !d) return;
  const pics = [d.hero?.src, ...(d.sights || []).map((x) => x.image)].filter(Boolean);
  if (!pics.length) return;
  // A different view of the destination for each flight you open.
  const n = [...String(o.id)].reduce((t, c) => t + c.charCodeAt(0), 0);
  const pick = pics[n % pics.length];
  const sight = (d.sights || []).find((x) => x.image === pick);
  box.innerHTML = `<img src="${esc(pick)}" alt="${esc(sight ? sight.title : d.city)}" /><span>${esc(sight ? `${sight.title}, ${d.city}` : d.city)}<small>Photo from Wikipedia</small></span>`;
  box.hidden = false;
}

// ---------- inside the plane: real cabin photos per airline and class ----------
const cabinCache = new Map();
function renderCabinBox(o, cabin) {
  const box = $('#cabinBox');
  if (!box) return;
  const tabs = [['economy', 'Economy'], ['premium_economy', 'Premium'], ['business', 'Business'], ['first', 'First']];
  box.innerHTML = `<div class="sort-tabs cabin-tabs" role="tablist" aria-label="Cabin">${tabs.map(([k, l]) => `<button type="button" role="tab" data-cabin-tab="${k}" aria-selected="${k === cabin}">${l}</button>`).join('')}</div><div class="cabin-gallery" aria-live="polite"><span class="shimmer"></span></div>`;
  box.onclick = (e) => {
    const b = e.target.closest('[data-cabin-tab]');
    if (!b) return;
    $$('[data-cabin-tab]', box).forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    loadCabinPhotos(o, b.dataset.cabinTab);
  };
  loadCabinPhotos(o, cabin);
}
async function loadCabinPhotos(o, cabin) {
  const gal = $('#cabinBox .cabin-gallery');
  gal.innerHTML = '<span class="shimmer"></span>';
  const key = `${o.airline.name}|${cabin}`;
  if (!cabinCache.has(key)) cabinCache.set(key, fetch(`/api/cabin-photos?airline=${encodeURIComponent(o.airline.name)}&cabin=${cabin}`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const d = await cabinCache.get(key);
  if (state.offer !== o || !$('#cabinBox')) return;
  const cur = $('#cabinBox [aria-selected="true"]')?.dataset.cabinTab;
  if (cur !== cabin) return;
  if (!d || !d.photos?.length) { gal.innerHTML = `<p class="estimate">Wikimedia Commons has no ${CABIN_LABEL[cabin] || cabin} cabin photos to show right now.</p>`; return; }
  gal.innerHTML = `${d.ofAirline ? '' : `<p class="estimate">No ${esc(CABIN_LABEL[cabin] || cabin)} photos of ${esc(o.airline.name)} on Wikimedia Commons, so these show ${esc(CABIN_LABEL[cabin] || cabin)} cabins on other airlines.</p>`}
    <div class="cabin-strip">${d.photos.map((p) => `<figure><a href="${esc(p.page)}" target="_blank" rel="noopener"><img src="${esc(p.src)}" alt="${esc(p.title)}" loading="lazy" /></a><figcaption>${esc(p.title)}<small>${esc(p.author)} · ${esc(p.license)}</small></figcaption></figure>`).join('')}</div>`;
}


// ---------- Mr Wing: opens pages from a message and reads back what they show ----------
const HOME_KEY = 'wingwise.home';
let wingChat = null;
function startWing() {
  wingChat = createWing({
    esc, niceDate, aiName: state.config.wing?.ai || null,
    city: (c) => cityOf(c), cabin: (k) => CABIN_LABEL[k] || k,
    cityHome: () => { try { const c = localStorage.getItem(HOME_KEY); return state.byCode.has(c) ? c : null; } catch { return null; } },
    place: (c) => openPlace(c), explore: () => go('explore'),
    hold: addHolding, run: runForWing,
    placeOpen: () => (currentView === 'place' ? $('#placeBody').dataset.code : null),
    sights: async (c) => ((await getDest(c))?.sights || []).slice(0, 3).map((x) => x.title),
    pictures: async () => new Map(((await fetchPlaces()) || explore.places || []).map((p) => [p.code, p.image])),
    prices: wingPrices, screen: wingScreen, openFlight: (id) => openDetails(id), pick: wingPick,
  });
  wingChat.page(currentView);
}
// Real "from" fares for suggested places: on the trip's dates, or a month from now for a week.
async function wingPrices(from, codes, t) {
  const date = t.date || isoDay(30);
  const returnDate = t.oneWay ? null : t.returnDate || addDays(date, 7);
  try {
    const d = await apiPost('/api/from-prices', { origin: from, codes, date, returnDate });
    if (!Object.keys(d.prices).length) return null;
    const day = (x) => niceDate(x, { day: 'numeric', month: 'short' });
    return { prices: Object.fromEntries(Object.entries(d.prices).map(([k, v]) => [k, usd(v)])), note: `${d.usedSample ? 'Sample prices. ' : d.testFares ? 'Prices from airline test systems. ' : ''}Per person from ${cityOf(from)}, ${day(date)}${returnDate ? ` to ${day(returnDate)}` : ', one way'}.` };
  } catch { return null; }
}
const flightLine = (o, n = 1) => `${o.airline.name}, ${usd(o.eval.trueCostUsd / n)} per person, ${stopsText(maxStops(o)).toLowerCase()}${totalDuration(o) ? `, ${dur(totalDuration(o))} ${o.slices.length > 1 ? 'in total for both ways' : 'in total'}` : ''}. ${o.slices.map((s, i) => `${legLabel(o, i) || 'leaves'} ${hhmm(s.departAt)} to ${hhmm(s.arriveAt)}`).join('; ')}`;
const comparable = () => filteredOffers().filter((o) => o.eval.comparable);
// What the traveller can see, as text. It's all Mr Wing's AI is allowed to quote figures from.
function wingScreen() {
  const clean = (sel) => ($(sel)?.innerText || '').replace(/\s+/g, ' ').trim();
  if (currentView === 'results' && state.data) {
    const q = state.q;
    return [`Flight results: ${cityOf(q.origin)} to ${cityOf(q.destination)}, ${q.date}${q.returnDate ? ` to ${q.returnDate}` : ', one way'}, ${q.adults} traveller(s), ${CABIN_LABEL[q.cabin]}.${state.sample ? ' These are sample fares, not real prices.' : ''}`,
      ...comparable().slice(0, 8).map((o, i) => `${i + 1}. ${flightLine(o, q.adults)}`),
      `Cash or miles: ${clean('#milesTeaser .cm-verdict')} ${clean('#milesTeaser .cm-legs')}`.slice(0, 700),
      `Stopping on the way: ${clean('#splitBox h3')} ${clean('#splitBox .sp-grid')}`.slice(0, 500)].join('\n').slice(0, 3900);
  }
  if (currentView === 'miles' && milesState.data) {
    const { rows } = milesView();
    return [`Award seats, one way per person: ${cityOf(milesState.data.query.origin)} to ${cityOf(milesState.data.query.destination)}.`, ...[...rows].sort((a, b) => a.miles - b.miles).slice(0, 14).map((r) => `${CABIN_LABEL[r.cabin]}, ${milesText(r.miles)}${r.taxesUsd != null ? ` plus ${usd(r.taxesUsd)}` : ''}, ${programName(r.program)}, ${r.date}${r.direct ? ', direct' : ''}`)].join('\n').slice(0, 3900);
  }
  if (currentView === 'place') return `Destination page for ${cityOf($('#placeBody').dataset.code)}: ${clean('.pl-lead')} ${clean('.pl-intro')} Sights shown: ${$$('.pl-sight strong').map((x) => x.textContent).join(', ')}`.slice(0, 2500);
  return `The ${currentView} page.`;
}
function wingPick(which) {
  const list = currentView === 'results' && state.data ? comparable() : [];
  if (!list.length) return null;
  const by = (f) => [...list].sort((a, b) => f(a) - f(b))[0];
  const o = which === 'cheapest' ? by((x) => x.eval.trueCostUsd) : which === 'fastest' ? by((x) => totalDuration(x) || 1e9) : which === 'best' ? list[0] : list[Math.min(which, list.length) - 1];
  openDetails(o.id);
  const name = typeof which === 'string' ? `The ${which} is` : `Number ${Math.min(which, list.length)} is`;
  return { text: `${name} ${flightLine(o, state.q.adults)}. I’ve opened it for you, with the cabin photos.`, chips: ['Which is cheapest?', 'Which is fastest?', 'See it in miles'].filter((c) => !c.includes(String(which))) };
}
// Best, cheapest and fastest as cards, without repeating a flight that wins twice.
function wingFlightCards(list, adults) {
  const by = (f) => [...list].sort((a, b) => f(a) - f(b))[0];
  const picks = new Map();
  for (const [tag, o] of [['Best overall', list[0]], ['Cheapest', by((x) => x.eval.trueCostUsd)], ['Fastest', by((x) => totalDuration(x) || 1e9)]]) picks.set(o.id, { o, tags: [...(picks.get(o.id)?.tags || []), tag] });
  return [...picks.values()].map(({ o, tags }) => ({ kind: 'flight', id: o.id, tag: tags.map((t, i) => (i ? t.toLowerCase() : t)).join(' and '), price: usd(o.eval.trueCostUsd / adults), airline: o.airline.name, times: `${hhmm(o.slices[0].departAt)} to ${hhmm(o.slices[0].arriveAt)}`, sub: `${stopsText(maxStops(o))}${o.slices[0].durationMin ? `, ${dur(o.slices[0].durationMin)}` : ''}` }));
}
function addHolding(h) {
  const id = `w${Date.now()}`;
  if (h.bank) {
    const mine = state.wallet.cards.find((c) => c.bank === h.bank);
    // Only the balance is known, so the card earns nothing until its rate is filled in.
    if (mine) mine.pointsBalance = h.amount; else state.wallet.cards.push({ id, name: `${BANKS[h.bank]} balance`, network: h.bank === 'amex' ? 'Amex' : 'Other', kind: 'points', rate: 0, pointValueCents: null, pointsBalance: h.amount, bank: h.bank });
  } else {
    const mine = state.wallet.miles.find((m) => m.source === h.program);
    if (mine) mine.balance = h.amount; else state.wallet.miles.push({ id, programme: WALLET_PROGRAMS[h.program] || h.name, source: h.program, balance: h.amount });
  }
  saveWallet(); walletChanged();
}
async function runForWing(t) {
  try { localStorage.setItem(HOME_KEY, t.origin); } catch { /* storage unavailable */ }
  return t.mode === 'miles' ? wingMiles(t) : wingFlights(t);
}
async function wingFlights(t) {
  setPlace('from', state.byCode.get(t.origin)); setPlace('to', state.byCode.get(t.destination));
  const q = { origin: t.origin, destination: t.destination, date: t.date, returnDate: t.returnDate, adults: t.adults || 1, cabin: t.cabin || 'economy' };
  // Keep the search form in step, so "New search" starts from this trip.
  $(`input[name="trip"][value="${q.returnDate ? 'return' : 'oneway'}"]`).click();
  $('#date').value = q.date; if (q.returnDate) $('#returnDate').value = q.returnDate;
  $('#adults').value = String(q.adults); $('#cabin').value = q.cabin;
  state.period = t.flexUntil ? { from: t.date, to: t.flexUntil } : null;
  state.data = null;
  await runSearch(q, { findCheapestDay: Boolean(t.flexUntil) });
  if (!state.data) return { text: `That search didn’t go through. ${$('#formError').textContent}`, chips: ['Try again'] };
  const found = { date: state.q.date, returnDate: state.q.returnDate, flexUntil: null };
  if (t.direct) state.stops = 'direct';
  state.alliance = t.group || 'all';
  if (t.sort) state.sort = t.sort;
  renderResults();
  if (state.alliance !== (t.group || 'all')) state.alliance = 'all';
  await state.cmLoad;
  const list = filteredOffers().filter((o) => o.eval.comparable);
  const back = q.returnDate ? 'return' : 'one way';
  if (!list.length) {
    const why = !state.data.offers.length ? 'No fares came back for those dates.' : `There are flights, but none that are ${[t.direct && 'direct', t.group && t.group !== 'all' && `with ${GROUP_NAME[t.group]}`].filter(Boolean).join(' and ') || 'priced in a currency I can compare'}.`;
    return { text: why, trip: found, chips: [...(t.direct ? ['Any stops'] : []), ...(t.group && t.group !== 'all' ? ['Any airline'] : []), 'A week later', 'See it in miles'] };
  }
  const low = [...list].sort((a, b) => a.eval.trueCostUsd - b.eval.trueCostUsd)[0];
  const each = low.eval.trueCostUsd / q.adults;
  const stops = maxStops(low);
  const lines = [];
  if (state.sample) lines.push('These are sample fares for a demo, not real prices.');
  if (t.flexUntil) lines.push(`The cheapest day is ${niceDate(state.q.date)}.`);
  const top = list[0]; // the one the page shows as "Your best way to fly"
  if (top !== low && top.eval.trueCostUsd > low.eval.trueCostUsd) lines.push(`Best overall is ${usd(top.eval.trueCostUsd / q.adults)} with ${top.airline.name}, ${maxStops(top) ? `${maxStops(top)} stop${maxStops(top) > 1 ? 's' : ''}` : 'direct'}.`);
  lines.push(`Lowest is ${usd(each)} ${back}${q.adults > 1 ? ' per person' : ''} with ${low.airline.name}, ${stops ? `${stops} stop${stops > 1 ? 's' : ''}` : 'direct'}${low.eval.savingsUsd > 0.5 ? ', after your card rewards' : ''}.`);
  const cm = $('#milesTeaser .cm-verdict')?.textContent || $('#milesTeaser .cm-none p')?.textContent;
  if (cm) lines.push(cm.trim().replace(/ Add what a point is worth.*$/, ''));
  const sp = t.direct ? null : await state.splitLoad;
  if (sp?.splitSave > 0.5) lines.push(`Two separate tickets through ${sp.split.city} would save ${usd(sp.splitSave)}${q.adults > 1 ? ' in all' : ''}, but you’d carry the risk of a missed connection. It’s under “Ways to save”.`);
  else if (sp?.stopsSave > 0.5) lines.push(`Touching down on the way saves ${usd(sp.stopsSave)}${q.adults > 1 ? ' in all' : ''} compared with flying direct.`);
  else if (sp?.direct) lines.push('Stopping on the way isn’t cheaper on these dates.');
  const chips = ['See it in miles'];
  if (!t.direct && list.some((o) => maxStops(o) === 0)) chips.push('Direct only');
  if ((t.cabin || 'economy') !== 'business') chips.push('Business class');
  if (!t.flexUntil) chips.push('Cheapest day');
  return { text: lines.join(' '), chips, trip: found, cards: wingFlightCards(list, q.adults) };
}
async function wingMiles(t) {
  setPlace('milesFrom', state.byCode.get(t.origin)); setPlace('milesTo', state.byCode.get(t.destination));
  const from = t.date || new Date().toISOString().slice(0, 10);
  $('#milesStart').value = from; $('#milesDays').value = t.date ? '14' : '30'; $('#milesProgram').value = ''; $('#milesDirect').checked = Boolean(t.direct);
  milesState.alliance = t.group || 'all'; milesState.data = null;
  go('miles');
  await runMiles();
  if (!milesState.data) return { text: $('#milesError').textContent || 'I couldn’t get award seats just now.', chips: ['Show cash fares'] };
  const { best, rows } = milesView();
  const order = t.cabin ? [t.cabin] : ['economy', 'business', 'first', 'premium_economy'];
  const c = order.find((k) => best[k]);
  if (!c) return { text: `No ${t.cabin ? `${CABIN_LABEL[t.cabin].toLowerCase()} ` : ''}award seats${t.group && t.group !== 'all' ? ` for ${GROUP_NAME[t.group]}` : ''} from ${niceDate(from)} for the next ${t.date ? 'two weeks' : 'month'}.`, chips: ['A month later', 'Show cash fares'].filter((x) => t.date || x !== 'A month later').map((x) => (x === 'A month later' ? { label: x, say: '4 weeks later' } : x)) };
  milesState.sel = { date: best[c].date, cabin: c };
  renderMiles();
  const line = (k) => `${CABIN_LABEL[k]} from ${milesText(best[k].miles)}${best[k].taxesUsd != null ? ` plus ${usd(best[k].taxesUsd)}` : ''} with ${programName(best[k].program)} on ${niceDate(best[k].date)}`;
  const lines = [`${line(c)}.`];
  if (!t.cabin && c !== 'business' && best.business) lines.push(`${line('business')}.`);
  // What the wallet can pay for, cheapest first
  const can = rows.filter((r) => r.cabin === c).sort((a, b) => a.miles - b.miles).map((r) => ({ r, p: walletPlan(r.program, r.miles * (t.adults || 1), state.wallet) })).find((x) => ['have', 'combine', 'transfer'].includes(x.p.status));
  if (can) lines.push(`Your wallet can cover ${milesText(can.r.miles * (t.adults || 1))} with ${programName(can.r.program)} on ${niceDate(can.r.date)}.`);
  else if (state.wallet.cards.some((x) => x.pointsBalance) || state.wallet.miles.length) lines.push('Your wallet doesn’t cover any of these yet.');
  lines.push('Prices are one way, per person. Press “Watch this route” and Wingwise will track it.');
  return { text: lines.join(' '), chips: [{ label: 'The way back', say: 'the way back' }, 'Direct only', 'Show cash fares'].filter((x) => x !== 'Direct only' || !t.direct) };
}
