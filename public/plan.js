// "Cash or miles?" and "Can I book it with what I have?"
// Pure functions over real inputs only: the fare from a fare source, award seats from
// Seats.aero, transfer ratios from loyalty.js, and the balances the traveller typed in.
// Nothing here estimates a price. Used by the browser and by the tests.

import { bankRoutes, BANKS, AVIOS, isAvios } from './loyalty.js';

const step1000 = (n) => Math.ceil(n / 1000) * 1000;

// How the traveller can pay `miles` in `program` from their own wallet.
// Returns { status, have, use, short, note }:
//   status 'have'     already holds enough miles in that programme
//          'combine'  has enough once Avios held with sister airlines are moved in (moves = [{ source, name, amount }])
//          'transfer' can cover it by moving bank points (use = { bank, name, points, ratio, balance })
//          'short'    holds some but not enough; `short` is the gap in airline miles
//          'unknown'  wallet has nothing relevant (no balances for this programme or its banks)
export function walletPlan(program, miles, wallet = { cards: [], miles: [] }) {
  if (!program || !Number.isFinite(miles) || miles <= 0) return { status: 'unknown' };
  const own = (wallet.miles || []).filter((m) => m.source === program).reduce((t, m) => t + (Number(m.balance) || 0), 0);
  if (own >= miles) return { status: 'have', have: own };

  // Avios held with the other Avios airlines. Biggest balance first; Iberia last, as it has extra rules.
  const moves = [];
  let need = miles - own; // airline miles still to find
  if (isAvios(program)) {
    const held = new Map();
    for (const m of wallet.miles || []) if (m.source !== program && isAvios(m.source) && Number(m.balance) > 0) held.set(m.source, (held.get(m.source) || 0) + Number(m.balance));
    for (const [source, bal] of [...held].sort((a, b) => (a[0] === 'iberia') - (b[0] === 'iberia') || b[1] - a[1])) {
      if (need <= 0) break;
      const amount = Math.min(bal, need);
      moves.push({ source, name: AVIOS[source], amount });
      need -= amount;
    }
    if (need <= 0) return { status: 'combine', have: own, moves };
  }
  const partners = bankRoutes(program);
  const banks = new Map();
  for (const c of wallet.cards || []) {
    if (!c.bank || !partners[c.bank] || !(Number(c.pointsBalance) > 0)) continue;
    banks.set(c.bank, (banks.get(c.bank) || 0) + Number(c.pointsBalance));
  }
  const options = [...banks].map(([bank, balance]) => {
    const { rate: [pts, mi], via } = partners[bank];
    const points = step1000((need * pts) / mi);
    return { bank, name: BANKS[bank], via, viaName: via ? AVIOS[via] : null, ratio: `${pts}:${mi}`, points, balance, milesFromBalance: Math.floor(((balance - (balance % 1000)) * mi) / pts) };
  });
  const enough = options.filter((o) => o.balance >= o.points).sort((a, b) => a.points - b.points || Boolean(a.via) - Boolean(b.via));
  if (enough.length) return { status: 'transfer', have: own, moves, use: enough[0] };

  const moved = moves.reduce((t, m) => t + m.amount, 0);
  const reach = own + moved + options.reduce((t, o) => t + o.milesFromBalance, 0);
  if (own > 0 || moved || options.length) return { status: 'short', have: own, moves, short: Math.max(miles - reach, 0), options };
  return { status: 'unknown' };
}

// Value the traveller gets per mile by using an award instead of paying cash.
// cashUsd: what the same trip costs in cash per traveller. taxesUsd: the award's cash part.
// myCents: the traveller's own value per point (optional). Returns { cents, verdict, saveUsd }.
export function cashOrMiles({ cashUsd, miles, taxesUsd = 0, myCents = null }) {
  if (!(cashUsd > 0) || !(miles > 0) || taxesUsd == null) return null;
  const saveUsd = cashUsd - taxesUsd;
  const cents = (saveUsd / miles) * 100;
  let verdict = null;
  if (saveUsd <= 0) verdict = 'cash';
  else if (myCents != null && myCents !== '' && Number.isFinite(Number(myCents))) verdict = cents >= Number(myCents) ? 'miles' : 'cash';
  return { cents: Math.round(cents * 100) / 100, verdict, saveUsd: Math.round(saveUsd * 100) / 100 };
}

// The traveller's own value per point: the highest they set on a card that earns
// transferable points (that is what they would give up). Null if they never set one.
export function myPointValue(wallet = { cards: [] }) {
  const v = (wallet.cards || []).map((c) => Number(c.pointValueCents)).filter((n) => Number.isFinite(n) && n > 0);
  return v.length ? Math.max(...v) : null;
}

// Plain booking steps for one award. `programName` is the display name; `plan` from walletPlan.
export function bookingSteps({ program, programName, miles, taxesText, plan, travellers = 1, date, cabinText }) {
  const total = miles * travellers;
  const steps = [];
  steps.push(`Sign in to ${programName} and search ${cabinText} on ${date}. Check the seat is still there before you move any points.`);
  if (plan?.moves?.length && plan.status !== 'short') {
    steps.push(`Move your Avios into ${programName}: ${plan.moves.map((m) => `${m.amount.toLocaleString('en-US')} from ${m.name}`).join(', ')}. You need an account with each airline, and your name, email and other details must match on all of them.`);
    if (program === 'iberia' || plan.moves.some((m) => m.source === 'iberia')) steps.push('Iberia only lets you move Avios once the account is 90 days old and has had activity in the last 36 months.');
  }
  if (plan?.status === 'transfer') {
    steps.push(`In ${plan.use.name}, transfer ${plan.use.points.toLocaleString('en-US')} points to ${plan.use.via ? `${plan.use.viaName}, then move the Avios to ${programName}` : programName}${plan.use.ratio !== '1:1' ? ` (they convert at ${plan.use.ratio})` : ''}. Transfers can't be undone.`);
  } else if (plan?.status === 'short') {
    steps.push(`You need ${plan.short.toLocaleString('en-US')} more ${programName} miles than your wallet holds. Top up first or pick another option.`);
  } else if (plan?.status !== 'have' && plan?.status !== 'combine') {
    steps.push(`Make sure you have ${total.toLocaleString('en-US')} ${programName} miles, or move them in from a bank that partners with ${programName}.`);
  }
  steps.push(`Book ${travellers > 1 ? `${travellers} seats (${total.toLocaleString('en-US')} miles)` : `for ${miles.toLocaleString('en-US')} miles`} and pay ${taxesText || 'the taxes and fees'} by card.`);
  return steps;
}
