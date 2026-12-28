import test from 'node:test';
import assert from 'node:assert/strict';
import { walletPlan, cashOrMiles, myPointValue, bookingSteps } from '../public/plan.js';

test('wallet plan: enough miles already', () => {
  const p = walletPlan('virginatlantic', 50000, { cards: [], miles: [{ source: 'virginatlantic', balance: 60000 }] });
  assert.equal(p.status, 'have');
});

test('wallet plan: covers the gap with the cheapest bank transfer', () => {
  const wallet = {
    miles: [{ source: 'jetblue', balance: 2000 }],
    cards: [
      { bank: 'amex', pointsBalance: 20000 }, // 1:0.8 -> 8,000 miles needs 10,000 points
      { bank: 'capitalone', pointsBalance: 50000 }, // 5:3 -> needs 14,000 points
    ],
  };
  const p = walletPlan('jetblue', 10000, wallet);
  assert.equal(p.status, 'transfer');
  assert.equal(p.use.bank, 'amex');
  assert.equal(p.use.points, 10000);
});

test('wallet plan: reports how short the traveller is', () => {
  const p = walletPlan('united', 80000, { miles: [{ source: 'united', balance: 30000 }], cards: [{ bank: 'chase', pointsBalance: 20500 }] });
  assert.equal(p.status, 'short');
  assert.equal(p.short, 30000); // 30k own + 20k movable (whole thousands) = 50k of 80k
});

test('wallet plan: banks that do not partner with the programme are ignored', () => {
  assert.equal(walletPlan('american', 30000, { miles: [], cards: [{ bank: 'chase', pointsBalance: 900000 }] }).status, 'unknown');
});

test('cash or miles: value per mile and verdict against the traveller’s own value', () => {
  const v = cashOrMiles({ cashUsd: 1070, miles: 50000, taxesUsd: 70, myCents: 1.5 });
  assert.equal(v.cents, 2);
  assert.equal(v.verdict, 'miles');
  assert.equal(cashOrMiles({ cashUsd: 400, miles: 50000, taxesUsd: 100, myCents: 1.5 }).verdict, 'cash');
  assert.equal(cashOrMiles({ cashUsd: 400, miles: 50000, taxesUsd: 100 }).verdict, null);
  assert.equal(cashOrMiles({ cashUsd: 90, miles: 10000, taxesUsd: 120 }).verdict, 'cash');
  assert.equal(cashOrMiles({ cashUsd: 400, miles: 50000, taxesUsd: null }), null);
});

test('my point value is the highest the traveller set', () => {
  assert.equal(myPointValue({ cards: [{ pointValueCents: 1.2 }, { pointValueCents: null }, { pointValueCents: 1.6 }] }), 1.6);
  assert.equal(myPointValue({ cards: [] }), null);
});

test('booking steps say to check the seat before transferring', () => {
  const plan = walletPlan('virginatlantic', 50000, { miles: [], cards: [{ bank: 'chase', pointsBalance: 60000 }] });
  const s = bookingSteps({ programName: 'Virgin Atlantic', miles: 50000, taxesText: '$70', plan, date: 'Fri 22 Jan', cabinText: 'Economy' });
  assert.match(s[0], /Check the seat/);
  assert.match(s[1], /transfer 50,000 points to Virgin Atlantic/);
  assert.match(s[2], /\$70/);
});
