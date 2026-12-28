import test from 'node:test';
import assert from 'node:assert/strict';
import { transferOptions, inGroup, isAvios } from '../public/loyalty.js';
import { walletPlan, bookingSteps } from '../public/plan.js';

test('Avios airlines are a group of their own, across alliances', () => {
  assert.ok(inGroup('BA', 'avios') && inGroup('BA', 'oneworld'));
  assert.ok(inGroup('EI', 'avios') && !inGroup('EI', 'oneworld'));
  assert.ok(!inGroup('CX', 'avios'));
  assert.ok(isAvios('qatar') && !isAvios('united') && !isAvios('constructor'));
});
test('Qatar Avios pay for a British Airways award', () => {
  const p = walletPlan('british', 50000, { cards: [], miles: [{ source: 'british', balance: 10000 }, { source: 'iberia', balance: 90000 }, { source: 'qatar', balance: 45000 }] });
  assert.equal(p.status, 'combine');
  assert.deepEqual(p.moves.map((m) => [m.source, m.amount]), [['qatar', 40000]]); // Iberia is left alone when not needed
  const steps = bookingSteps({ program: 'british', programName: 'British Airways Club', miles: 50000, plan: p, date: 'x', cabinText: 'Business' });
  assert.match(steps[1], /40,000 from Qatar Privilege Club/);
  assert.ok(!steps.some((s) => /Iberia only|Make sure you have/.test(s)));
});
test('Avios first, then bank points for the rest', () => {
  const p = walletPlan('british', 50000, { miles: [{ source: 'finnair', balance: 20500 }], cards: [{ bank: 'citi', pointsBalance: 60000 }] });
  assert.equal(p.status, 'transfer');
  assert.equal(p.use.points, 30000); // 29,500 rounded up
  assert.equal(p.use.via, 'qatar');  // Citi has no direct British Airways link
});
test('still short counts every Avios, and other programmes never pool', () => {
  assert.equal(walletPlan('qatar', 50000, { cards: [], miles: [{ source: 'british', balance: 20000 }, { source: 'finnair', balance: 5000 }] }).short, 25000);
  assert.equal(walletPlan('united', 50000, { cards: [], miles: [{ source: 'british', balance: 90000 }] }).status, 'unknown');
});
test('direct bank routes are preferred over going through another airline', () => {
  const t = transferOptions('british', 10000);
  assert.equal(t.find((x) => x.bank === 'chase').via, null);
  assert.equal(t.find((x) => x.bank === 'citi').via, 'qatar');
  assert.equal(t.at(-1).bank, 'citi');
});
