import test from 'node:test';
import assert from 'node:assert/strict';
import { AIRPORTS } from '../lib/airports.js';
import { readMessage, applyPatch, nextStep, emptyTrip, cleanPatch } from '../public/wing.js';
import { createWingAi, grounded } from '../lib/wing-ai.js';

const today = '2026-12-27'; // a Sunday
const read = (text, o = {}) => readMessage(text, { airports: AIRPORTS, today, ...o });
const trip = (text) => applyPatch(emptyTrip(), read(text).patch);
const has = (text, want) => { const t = trip(text); for (const [k, v] of Object.entries(want)) assert.equal(t[k], v, `"${text}" ${k}`); };

test('reads whole trips', () => {
  has('Business class from Dulles to London on 15 March, back 22 March for two people', { origin: 'IAD', destination: 'LHR', date: '2027-03-15', returnDate: '2027-03-22', adults: 2, cabin: 'business' });
  has('London to Paris tomorrow one way direct', { origin: 'LHR', destination: 'CDG', date: '2026-12-28', oneWay: true, direct: true });
  has('fly me to Tokyo from New York next month for 10 days', { origin: 'JFK', destination: 'HND', date: '2027-01-01', flexUntil: '2027-01-14', returnDate: '2027-01-11', nights: 10 });
  has('colombo to singapore 12-19 feb', { origin: 'CMB', destination: 'SIN', date: '2027-02-12', returnDate: '2027-02-19' });
  has('DCA to YYZ March 5 to 9', { origin: 'DCA', destination: 'YYZ', date: '2027-03-05', returnDate: '2027-03-09' });
  has('my wife and I want to go to Bali in late June for two weeks', { destination: 'DPS', date: '2027-06-15', adults: 2, nights: 14, returnDate: '2027-06-29' });
  has('first week of march to rome', { destination: 'FCO', cabin: null });
});
test('ordinary words are not airports, months or cabins', () => {
  has('can we fly to rome, it may be cold', { destination: 'FCO', origin: null, date: null });
  has('I am mad about Lisbon', { destination: 'LIS' });
});
test('miles, alliances and places', () => {
  assert.equal(read('Dulles to London in miles').patch.mode, 'miles');
  assert.equal(read('star alliance only').patch.group, 'star');
  assert.equal(read('what is there to see, show me Lisbon').intent, 'place');
  assert.equal(read('where should I go?').intent, 'explore');
  assert.deepEqual(read('I have 80,000 Amex points and 45k Qatar Avios').holdings.map((h) => [h.bank || h.program, h.amount]), [['amex', 80000], ['qatar', 45000]]);
});
test('asks when a message could mean two things', () => {
  assert.deepEqual(read('to paris 3/4').choices, { slot: 'date', options: ['2027-04-03', '2027-03-04'] });
  assert.equal(read('flights to Japan').choices.slot, 'destination');
  assert.match(read('flights to Fiji').note, /Fiji/);
});
test('follow-ups change one thing and keep the rest', () => {
  let t = trip('London to Paris 10 March back 14 March');
  t = applyPatch(t, read('a week later', { trip: t }).patch);
  assert.deepEqual([t.date, t.returnDate], ['2027-03-17', '2027-03-21']);
  t = applyPatch(t, read('what about Rome instead, in business', { trip: t }).patch);
  assert.deepEqual([t.origin, t.destination, t.cabin, t.date], ['LHR', 'FCO', 'business', '2027-03-17']);
  t = applyPatch(t, read('go on 1 April', { trip: t }).patch);
  assert.equal(t.returnDate, '2027-04-05'); // same length of stay
});
test('asks for one missing thing at a time', () => {
  let t = trip('take me to Paris');
  assert.equal(nextStep(t, { today }).ask, 'origin');
  t = applyPatch(t, read('Manchester', { trip: t, awaiting: 'origin' }).patch);
  assert.deepEqual([t.origin, t.destination], ['MAN', 'CDG']);
  assert.equal(nextStep(t, { today }).ask, 'date');
  t = applyPatch(t, read('next Friday', { trip: t, awaiting: 'date' }).patch);
  assert.equal(t.date, '2027-01-01');
  assert.equal(nextStep(t, { today }).ask, 'return');
  assert.equal(applyPatch(t, read('a week later', { trip: t, awaiting: 'return' }).patch).returnDate, '2027-01-08');
  assert.equal(nextStep(applyPatch(t, read('one way', { trip: t, awaiting: 'return' }).patch), { today }).go, 'flights');
});
test('a model’s answer is checked before it is used', () => {
  assert.deepEqual(cleanPatch({ origin: 'XXX', destination: 'lhr', date: '2027-02-31', adults: 9, cabin: 'throne', price: 5 }, { airports: AIRPORTS, today }), { destination: 'LHR', adults: 4 });
});
test('AI: uses the key you have, falls through on failure, and stops at the cap', async () => {
  const saved = { ...process.env };
  process.env.ANTHROPIC_API_KEY = 'a'; process.env.GEMINI_API_KEY = 'g'; delete process.env.OPENAI_API_KEY;
  try {
    const urls = [];
    const ai = createWingAi({ perMinute: 2, fetchImpl: async (u) => { urls.push(u); return u.includes('anthropic') ? new Response('no credit', { status: 400 }) : new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"intent":"search","destination":"LIS"}\n```' } }] })); } });
    const ctx = { trip: emptyTrip(), airports: AIRPORTS, today };
    const r = await ai.read('x', ctx);
    assert.deepEqual([r.destination, r.by, urls.length], ['LIS', 'Gemini', 2]);
    await ai.read('x', ctx);
    assert.equal(await ai.read('x', ctx), null);
  } finally { process.env = saved; }
});
test('a whole new trip does not inherit the last one\u2019s choices', () => {
  let t = trip('Dulles to London in miles on 3 March, business');
  assert.equal(t.mode, 'miles');
  t = applyPatch(t, read('New York to Rome on 9 April one way', { trip: t }).patch);
  assert.deepEqual([t.mode, t.cabin, t.origin, t.destination], ['flights', null, 'JFK', 'FCO']);
});
test('the key check only passes when the model really reads the message, and is not repeated', async () => {
  const saved = process.env.ANTHROPIC_API_KEY, g = process.env.GEMINI_API_KEY, o = process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY; delete process.env.OPENAI_API_KEY;
  const ctx = { airports: AIRPORTS, today };
  const claude = (o2) => async () => new Response(JSON.stringify({ content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: JSON.stringify(o2) }] }));
  try {
    delete process.env.ANTHROPIC_API_KEY;
    assert.equal(await createWingAi().ping(ctx), null);
    process.env.ANTHROPIC_API_KEY = 'k';
    let n = 0;
    const good = createWingAi({ fetchImpl: async (...a) => { n++; return claude({ intent: 'search', origin: 'IAD', destination: 'LHR', adults: 2 })(...a); } });
    assert.equal((await good.ping(ctx)).ok, true);
    await good.ping(ctx);
    assert.equal(n, 1);
    assert.equal((await createWingAi({ fetchImpl: claude({ destination: 'CDG' }) }).ping(ctx)).ok, false);
    const fail = (status, message) => createWingAi({ fetchImpl: async () => new Response(JSON.stringify({ error: { message } }), { status }) }).ping(ctx);
    assert.match((await fail(401, 'invalid x-api-key')).error, /rejected the key/);
    assert.match((await fail(400, 'Your credit balance is too low')).error, /credit balance is too low.*own rules/);
  } finally { for (const [k, v] of [['ANTHROPIC_API_KEY', saved], ['GEMINI_API_KEY', g], ['OPENAI_API_KEY', o]]) if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});
test('moods and picking from the page work without any AI', () => {
  const s = read('somewhere warm by the sea in February for two of us from Dulles');
  assert.equal(s.intent === 'suggest' || s.patch.origin === 'IAD', true);
  assert.equal(read('somewhere warm by the sea').intent, 'suggest');
  assert.ok(read('Food and old streets').places.length >= 3);
  assert.equal(read('open the second one').pick, 2);
  assert.equal(read('Which is fastest?').pick, 'fastest');
  assert.equal(read('the cheapest day').intent, 'search'); // still a date request
  assert.equal(read('fly to Rome with the family').patch.destination, 'FCO');
});
test('he may only quote figures that are on the screen', () => {
  const screen = '1. Delta, $853 per person, direct, 7h 10m. United 6,000 miles plus $99';
  assert.ok(grounded('Take the Delta at $853, it is direct.', screen));
  assert.ok(grounded('6,000 miles plus $99 is a good deal, and the tower opened in 1889.', screen));
  assert.ok(!grounded('You could get it for $799.', screen));
  assert.ok(!grounded('That is only 5,500 miles.', screen));
  assert.ok(!grounded('You save 20% that way.', screen));
});
