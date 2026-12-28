// Mr Wing's chat panel. He turns a message into a trip, opens the right page, and reads the result back.
import { emptyTrip, applyPatch, nextStep } from './wing.js';

const FACE = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="2" y="2" width="44" height="44" rx="9" fill="#ffc72c"/><path d="M7 31c10-1 19-6 26-15l4 2-5 9 9-3 2 3-17 8-14 3z" fill="#2b2f36"/><g class="eyes"><circle cx="17" cy="14" r="3" fill="#2b2f36"/><circle cx="27" cy="12" r="3" fill="#2b2f36"/></g></svg>`;
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// api: { esc, city(code), niceDate, cabin(key), cityHome(), run(trip) -> {text, chips}, place(code), explore(), hold(holding), aiName }
export function createWing(api) {
  const root = document.createElement('div');
  root.className = 'wing';
  root.innerHTML = `
    <button type="button" class="wing-open" aria-expanded="false" aria-controls="wingPanel">${FACE}<span>Ask Mr Wing</span></button>
    <section class="wing-panel" id="wingPanel" role="dialog" aria-label="Chat with Mr Wing" hidden>
      <header>${FACE}<div><b>Mr Wing</b><small>Tell me the trip, I’ll find it</small></div><button type="button" class="wing-min">Close</button></header>
      <div class="wing-trip" role="group" aria-label="Your trip. Tap to change." hidden></div>
      <div class="wing-log" role="log" aria-live="polite"></div>
      <form>${Speech ? '<button type="button" class="wing-mic" aria-label="Speak to Mr Wing" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : ''}<input type="text" maxlength="500" autocomplete="off" enterkeyhint="send" aria-label="Message Mr Wing" placeholder="Rome in March, back after a week" /><button type="submit" class="cta">Send</button></form>
      ${api.aiName ? `<p class="wing-fine">Your messages are read by ${api.esc(api.aiName)}. Don’t type card or passport numbers.</p>` : ''}
    </section>`;
  document.body.append(root);
  const $ = (s) => root.querySelector(s);
  const panel = $('.wing-panel'), log = $('.wing-log'), input = $('input'), opener = $('.wing-open');
  let trip = emptyTrip(), awaiting = null, busy = false, begun = false, aloud = false, page = 'home';
  const history = []; // what was said, so follow-up questions make sense
  const remember = (me, text) => { history.push({ me, text }); if (history.length > 8) history.shift(); };

  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const chipHtml = (chips) => (chips?.length ? `<div class="wing-chips">${chips.map((c) => (typeof c === 'string' ? { label: c, say: c } : c)).map((c) => `<button type="button" data-say="${api.esc(c.say || '')}" ${c.hold ? `data-hold="${api.esc(JSON.stringify(c.hold))}"` : ''}>${api.esc(c.label)}</button>`).join('')}</div>` : '');
  const cardHtml = (c) => (c.kind === 'flight'
    ? `<button type="button" class="wing-card fl" data-flight="${api.esc(c.id)}"><span class="tagline">${api.esc(c.tag)}</span><b>${api.esc(c.price)}</b><span>${api.esc(c.airline)}</span><span class="t">${api.esc(c.times)}</span><small>${api.esc(c.sub)}</small></button>`
    : `<button type="button" class="wing-card pl" data-goto="${c.code}">${c.image ? `<img src="${api.esc(c.image)}" alt="" onerror="this.remove()" />` : ''}<span class="pt"><b>${api.esc(c.name)}</b><small>${api.esc(c.why || '')}</small><i data-price="${c.code}"></i></span></button>`);
  function say(text, chips, cards) {
    log.querySelectorAll('.wing-chips, .wing-dates').forEach((x) => x.remove()); // only the latest question has answers to tap
    log.insertAdjacentHTML('beforeend', `<div class="wing-msg him"><p>${api.esc(text)}</p></div>${cards?.length ? `<div class="wing-cards">${cards.map(cardHtml).join('')}</div>` : ''}${chipHtml(chips)}`);
    remember(false, text);
    drawTrip();
    if (aloud && window.speechSynthesis) { aloud = false; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; speechSynthesis.speak(u); }
    // Show the start of a long answer, not its end
    const last = [...log.querySelectorAll('.wing-msg.him')].at(-1);
    if (cards?.length) { log.scrollTop = last.offsetTop - log.offsetTop - 10; return; }
    scroll();
  }
  const heard = (text) => { log.querySelectorAll('.wing-chips, .wing-dates').forEach((x) => x.remove()); log.insertAdjacentHTML('beforeend', `<div class="wing-msg you"><p>${api.esc(text)}</p></div>`); remember(true, text); scroll(); };
  // The trip so far, as buttons. Tap one to change it.
  function drawTrip() {
    const bar = $('.wing-trip');
    const any = trip.origin || trip.destination || trip.date;
    bar.hidden = !any;
    if (!any) return;
    const d = (x) => api.niceDate(x, { day: 'numeric', month: 'short' });
    const dates = trip.date ? (trip.flexUntil ? `${d(trip.date)} to ${d(trip.flexUntil)}, any day` : trip.returnDate ? `${d(trip.date)} to ${d(trip.returnDate)}` : d(trip.date)) : 'When?';
    const pill = (slot, text, set) => `<button type="button" data-change="${slot}" class="${set ? '' : 'open'}">${api.esc(text)}</button>`;
    bar.innerHTML = pill('origin', trip.origin ? api.city(trip.origin) : 'From?', trip.origin) + '<span aria-hidden="true">to</span>' + pill('destination', trip.destination ? api.city(trip.destination) : 'Where?', trip.destination)
      + pill('date', dates, trip.date) + pill('adults', `${trip.adults || 1} ${(trip.adults || 1) > 1 ? 'people' : 'person'}`, true) + pill('cabin', api.cabin(trip.cabin || 'economy'), true);
  }
  const datePicker = () => {
    const t = localToday();
    log.insertAdjacentHTML('beforeend', `<div class="wing-dates"><label>Leave<input type="date" name="d" min="${t}" value="${trip.date || ''}" /></label><label>Come back<input type="date" name="r" min="${trip.date || t}" value="${trip.returnDate || ''}" /></label><button type="button" class="cta" data-dates>Use these dates</button><small>Leave “Come back” empty for one way.</small></div>`);
    scroll();
  };
  const typing = (on) => { root.classList.toggle('is-thinking', on); log.querySelector('.wing-typing')?.remove(); if (on) { log.insertAdjacentHTML('beforeend', '<div class="wing-typing" aria-label="Mr Wing is typing"><i></i><i></i><i></i></div>'); scroll(); } };

  function greet() {
    if (page === 'results') return say('I can see your flights. Ask me about them, or change anything about the trip.', ['Which is fastest?', 'Open the best one', 'See it in miles']);
    if (page === 'place' && api.placeOpen()) { const c = api.city(api.placeOpen()); return say(`${c} is a fine choice. What would you like to know?`, [`What can I see in ${c}?`, `Fly to ${c}`]); }
    return say('Hello, I’m Mr Wing. Tell me where and when, the way you’d text a friend, or just the mood you’re in.', ['Somewhere warm by the sea', 'Food and old streets', 'Dulles to London in March for a week']);
  }
  function open() {
    panel.hidden = false; document.body.classList.add('wing-on'); root.classList.add('is-open'); root.classList.remove('is-peek');
    opener.setAttribute('aria-expanded', 'true');
    if (!begun) {
      begun = true;
greet();
    }
    input.focus({ preventScroll: true }); scroll();
  }
  function close() { panel.hidden = true; document.body.classList.remove('wing-on'); root.classList.remove('is-open', 'is-peek'); opener.setAttribute('aria-expanded', 'false'); opener.focus({ preventScroll: true }); }

  const summary = (t) => {
    const when = t.flexUntil ? `the cheapest day between ${api.niceDate(t.date)} and ${api.niceDate(t.flexUntil)}` : t.date ? api.niceDate(t.date) : 'the next month';
    const stay = t.returnDate ? (t.flexUntil ? `, for ${Math.round((Date.parse(t.returnDate) - Date.parse(t.date)) / 864e5)} nights` : `, back ${api.niceDate(t.returnDate)}`) : t.mode === 'miles' ? '' : ', one way';
    return `${api.city(t.origin)} to ${api.city(t.destination)}, ${when}${stay}${t.cabin ? `, ${api.cabin(t.cabin).toLowerCase()}` : ''}${t.adults > 1 ? `, ${t.adults} travellers` : ''}${t.direct ? ', direct only' : ''}`;
  };
  const QUESTIONS = {
    destination: () => ['Where would you like to go?', ['Where should I go?']],
    origin: (s) => [`${api.city(trip.destination)}, lovely. Where are you flying from?`, s.chips.map((c) => ({ label: api.city(c), say: `from ${api.city(c)}` }))],
    date: () => [`When do you want to leave${trip.origin ? ` ${api.city(trip.origin)}` : ''}? A date or a month is fine.`, ['In 2 weeks', 'Next month', 'This weekend']],
    return: () => ['And when do you come back?', ['A week later', 'Two weeks later', 'One way']],
  };
  const PROBLEMS = { same: 'That’s the same city both ways.', past: 'That date has already passed.', order: 'That’s before you leave.' };

  async function step(lead = '') {
    const s = nextStep(trip, { today: localToday(), home: api.cityHome() });
    const pre = [lead, PROBLEMS[s.problem]].filter(Boolean).join(' ');
    if (s.problem === 'same') trip.destination = null;
    if (s.problem === 'past') trip.date = trip.returnDate = trip.flexUntil = null;
    if (s.problem === 'order') trip.returnDate = null;
    if (s.ask) { awaiting = s.ask; const [q, chips] = QUESTIONS[s.ask](s); say(`${pre} ${q}`.trim(), chips); if (s.ask === 'date' || s.ask === 'return') datePicker(); return undefined; }
    awaiting = null;
    say(`${pre} Looking up ${summary(trip)}.`.trim());
    root.classList.add('is-peek'); // on a phone, make room for the page
    typing(true);
    let out;
    try { out = await api.run({ ...trip }); } catch { out = { text: 'Something went wrong with that search. Try again in a moment.', chips: ['Try again'] }; }
    typing(false);
    if (out.trip) Object.assign(trip, out.trip);
    return say(out.text, out.chips, out.cards);
  }

  // Places as photo cards, each with a real fare when we know where they're flying from.
  async function suggest({ say: text, places, note }) {
    const pics = await api.pictures();
    say([note, text].filter(Boolean).join(' '), ['Something else', 'Where can I go nearby?'].slice(0, 1).map(() => ({ label: 'Look around them all', say: 'explore' })), places.map((p) => ({ kind: 'place', code: p.code, name: api.city(p.code), why: p.why, image: pics.get(p.code) })));
    const from = trip.origin || api.cityHome();
    if (!from) return;
    const at = [...log.querySelectorAll('.wing-cards')].at(-1);
    const p = await api.prices(from, places.map((x) => x.code), trip);
    if (!p || !at) return;
    at.querySelectorAll('[data-price]').forEach((el) => { const v = p.prices[el.dataset.price]; if (v) el.textContent = `from ${v}`; });
    at.insertAdjacentHTML('afterend', `<p class="wing-note">${api.esc(p.note)}</p>`);
  }

  async function send(text) {
    text = text.trim();
    if (!text || busy) return;
    busy = true;
    heard(text); typing(true);
    let r;
    try {
      const res = await fetch('/api/wing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, trip, awaiting, today: localToday(), history: history.slice(0, -1), screen: api.screen() }) });
      r = await res.json();
      if (!res.ok) throw new Error(r.error);
    } catch { typing(false); busy = false; say('I can’t reach Wingwise just now. Check it’s still running, then send that again.'); return; }
    typing(false);
    try {
      const holds = (r.holdings || []).map((h) => ({ label: `Add ${h.amount.toLocaleString('en-US')} ${h.name} to my wallet`, hold: h }));
      if (r.intent === 'pick') {
        const p = api.pick(r.pick);
        if (p) { root.classList.add('is-peek'); say(p.text, p.chips); } else say('There aren’t any flights on the page yet. Tell me the trip and I’ll find some.');
      } else if (r.intent === 'answer') say(r.say, r.chips);
      else if (r.intent === 'suggest') { trip = applyPatch(trip, { ...r.patch, destination: null }); await suggest(r); }
      else if (r.choices && ['origin', 'destination'].includes(r.choices.slot) && r.choices.slot === 'destination') {
        trip = applyPatch(trip, r.patch);
        await suggest({ say: 'Which city?', places: r.choices.options.map((code) => ({ code, why: '' })) });
      } else if (r.choices) {
        trip = applyPatch(trip, r.patch);
        const { slot, options } = r.choices;
        if (slot === 'date' || slot === 'returnDate') say('Which date did you mean?', options.map((d) => ({ label: api.niceDate(d), say: `${slot === 'returnDate' ? 'back ' : ''}${d}` })));
        else say(slot === 'origin' ? 'Which city are you flying from?' : 'Which city?', options.map((c) => ({ label: api.city(c), say: `${slot === 'origin' ? 'from' : 'to'} ${api.city(c)}` })));
      } else if (r.intent === 'reset') { trip = emptyTrip(); awaiting = null; say('Fresh start. Where to?'); }
      else if (r.intent === 'hello') say(r.say || 'Hello! Give me a place and a rough date, for example “Paris in May for 5 nights”. I can also look up prices in miles, or show you around a city.');
      else if (r.intent === 'thanks') say(r.say || 'My pleasure. Change anything you like: the dates, the cabin, the city.');
      else if (r.intent === 'book') say(r.say || 'I can find the trip, but you do the booking. Open the flight you like on the page and carry on from there.');
      else if (r.intent === 'wallet') say('Good to know. Shall I put that in your wallet, so I can tell you what it buys?', holds);
      else if (r.intent === 'explore') { root.classList.add('is-peek'); api.explore(); say('Have a look around. Tap a place that catches your eye, or tell me a city.'); }
      else if (r.intent === 'place' && r.patch.destination) { trip.destination = r.patch.destination; root.classList.add('is-peek'); api.place(trip.destination); const sights = await api.sights(trip.destination); say(`Here’s ${api.city(trip.destination)}. ${sights.length ? `Look for ${sights.length > 1 ? `${sights.slice(0, -1).join(', ')} and ${sights.at(-1)}` : sights[0]}. ` : ''}Shall I find a flight?`, [`Fly to ${api.city(trip.destination)}`]); }
      else if (r.intent === 'swap' && trip.origin && trip.destination) {
        trip = { ...trip, origin: trip.destination, destination: trip.origin, date: trip.returnDate || trip.date, returnDate: null, oneWay: true, nights: null, flexUntil: null };
        await step();
      } else if (r.intent === 'search') {
        trip = applyPatch(trip, r.patch);
        if (holds.length) { say('Shall I add that to your wallet first, so I can tell you if it covers the trip?', [...holds, { label: 'Just search', say: 'search' }]); } else await step(r.note);
      } else if (/^\s*(search|go|yes|ok(ay)?|try again)\b/i.test(text) && trip.destination) await step();
      else say(`${r.note || 'I didn’t follow that.'} Try a place and a date, like “Lisbon on 12 May, back on the 19th”.`.trim());
    } finally { busy = false; }
  }

  opener.addEventListener('click', open);
  $('.wing-min').addEventListener('click', close);
  $('header').addEventListener('click', (e) => { if (root.classList.contains('is-peek') && !e.target.closest('.wing-min')) open(); });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  input.addEventListener('focus', () => root.classList.remove('is-peek'));
  $('form').addEventListener('submit', (e) => { e.preventDefault(); const v = input.value; if (busy) return; input.value = ''; send(v); });
  $('.wing-trip').addEventListener('click', (e) => {
    const b = e.target.closest('[data-change]');
    if (!b || busy) return;
    root.classList.remove('is-peek');
    const slot = b.dataset.change;
    if (slot === 'adults') return say('How many of you are travelling?', ['1 traveller', '2 travellers', '3 travellers', '4 travellers']);
    if (slot === 'cabin') return say('Which cabin?', ['Economy', 'Premium economy', 'Business class', 'First class']);
    if (slot === 'date') { awaiting = 'date'; say('Pick your dates, or type them.', ['Next month', 'Cheapest day']); return datePicker(); }
    awaiting = slot;
    say(slot === 'origin' ? 'Where are you flying from?' : 'Where to instead?', slot === 'destination' ? ['Somewhere warm by the sea', 'Food and old streets'] : []);
    return input.focus({ preventScroll: true });
  });
  log.addEventListener('change', (e) => { if (e.target.name === 'd') { const back = log.querySelector('.wing-dates [name="r"]'); back.min = e.target.value; if (back.value && back.value < e.target.value) back.value = ''; } });
  log.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-flight]');
    if (f) { root.classList.add('is-peek'); return api.openFlight(f.dataset.flight); }
    const g = e.target.closest('[data-goto]');
    if (g && !busy) return send(`to ${api.city(g.dataset.goto)}`);
    if (e.target.closest('[data-dates]') && !busy) {
      const [d, back] = ['d', 'r'].map((n) => log.querySelector(`.wing-dates [name="${n}"]`).value);
      if (!d) { log.querySelector('.wing-dates [name="d"]').focus(); return undefined; }
      heard(back ? `${api.niceDate(d)} to ${api.niceDate(back)}` : `${api.niceDate(d)}, one way`);
      trip = { ...trip, date: d, returnDate: back || null, oneWay: !back, nights: null, flexUntil: null };
      busy = true; try { await step(); } finally { busy = false; }
      return undefined;
    }
    const b = e.target.closest('[data-say]');
    if (!b || busy) return undefined;
    if (b.dataset.hold) {
      api.hold(JSON.parse(b.dataset.hold)); heard(b.textContent);
      if (trip.destination && trip.origin) step('Added.'); else say('Added to your wallet. Where would you like to go?');
    } else send(b.dataset.say);
    return undefined;
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-wing]')) open(); });
  // Speak instead of typing, where the browser can listen. If you spoke, he answers aloud.
  if (Speech) {
    const mic = $('.wing-mic');
    let rec = null;
    const stop = () => { mic.setAttribute('aria-pressed', 'false'); input.placeholder = 'Rome in March, back after a week'; rec = null; };
    mic.addEventListener('click', () => {
      if (rec) return rec.stop();
      window.speechSynthesis?.cancel();
      rec = new Speech();
      rec.lang = 'en-GB'; rec.interimResults = true;
      let final = '';
      rec.onresult = (e) => { const t = [...e.results].map((x) => x[0].transcript).join(''); input.value = t; if (e.results[e.results.length - 1].isFinal) final = t; };
      rec.onerror = (e) => { if (e.error === 'not-allowed') say('I need permission to use the microphone. You can allow it in your browser, or just type.'); };
      rec.onend = () => { stop(); if (final && !busy) { input.value = ''; aloud = true; send(final); } };
      mic.setAttribute('aria-pressed', 'true'); input.placeholder = 'Listening…';
      return rec.start();
    });
  }
  const LABELS = { results: 'Ask about these flights', miles: 'Ask about these miles', explore: 'Help me choose' };
  return { open, send, page(view) { page = view; opener.querySelector('span').textContent = view === 'place' && api.placeOpen() ? `Ask about ${api.city(api.placeOpen())}` : LABELS[view] || 'Ask Mr Wing'; } };
}
