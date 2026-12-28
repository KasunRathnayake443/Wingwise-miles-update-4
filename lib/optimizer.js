// The Wingwise optimizer. It only uses real inputs:
//  - fares from the connected sources,
//  - the traveller's own cards and miles (entered by them in the wallet),
//  - live card-network offers (Visa / Mastercard),
//  - live exchange rates (ECB),
//  - live fares in other cabins and real award seats (Seats.aero) for upgrades.
// When an input is missing, the related saving is simply not shown.

import { walletPlan } from '../public/plan.js';
import { toUsd } from './fx.js';

const round2 = (n) => Math.round(n * 100) / 100;
const simple = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const CABIN_ORDER = ['economy', 'premium_economy', 'business', 'first'];

// ---------- wallet ----------
const clampNum = (v, min, max) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : null;
};
const cleanText = (v, max = 60) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);

// Accept only well-formed wallet data from the browser.
export function sanitizeWallet(w) {
  const cards = (Array.isArray(w?.cards) ? w.cards : []).slice(0, 8).map((c, i) => ({
    id: cleanText(c.id || `card${i}`, 40),
    name: cleanText(c.name) || 'My card',
    network: ['Visa', 'Mastercard', 'Amex', 'Other'].includes(c.network) ? c.network : 'Other',
    kind: c.kind === 'cashback' ? 'cashback' : 'points',
    rate: clampNum(c.rate, 0, 30) ?? 0,
    pointValueCents: clampNum(c.pointValueCents, 0, 10),
    pointsBalance: clampNum(c.pointsBalance, 0, 1e8),
    bank: ['chase', 'amex', 'capitalone', 'citi', 'bilt'].includes(c.bank) ? c.bank : null,
  }));
  const miles = (Array.isArray(w?.miles) ? w.miles : []).slice(0, 8).map((m, i) => ({
    id: cleanText(m.id || `miles${i}`, 40),
    programme: cleanText(m.programme) || 'Miles',
    source: cleanText(m.source, 30).toLowerCase(),
    balance: clampNum(m.balance, 0, 1e8) ?? 0,
  }));
  return { cards, miles };
}

// ---------- card-network offers ----------
// Best live offer (Visa / Mastercard) that applies to this card and airline:
// same network, travel-related, a clear discount, and either this airline or no specific merchant.
export function bestNetworkOffer(card, offer, usd, networkOffers = []) {
  let best = null;
  for (const n of networkOffers) {
    if (!n.travel || !n.discount || n.network !== card.network) continue;
    const airline = simple(offer.airline?.name);
    const merchant = simple(n.merchant);
    const merchantOk = !merchant || (airline && (merchant.includes(airline) || airline.includes(merchant)));
    if (!merchantOk) continue;
    if (n.discount.kind === 'amount' && n.discount.currency && n.discount.currency !== 'USD') continue;
    const value = n.discount.kind === 'percent' ? usd * n.discount.value : Math.min(n.discount.value, usd);
    if (!best || value > best.usd) best = { id: n.id, title: n.title, network: n.network, usd: round2(value) };
  }
  return best;
}

function cardValue(card, usd, offer, networkOffers) {
  const network = bestNetworkOffer(card, offer, usd, networkOffers);
  const promo = network?.usd || 0;
  const charged = usd - promo;
  let rewardsUsd = null;
  let rewardsLabel = '';
  if (card.kind === 'points') {
    const points = Math.round(charged * card.rate);
    rewardsLabel = points ? `${points.toLocaleString('en-US')} points` : '';
    if (card.pointValueCents != null) rewardsUsd = round2((points * card.pointValueCents) / 100);
  } else {
    rewardsLabel = card.rate ? `${card.rate}% cashback` : '';
    rewardsUsd = round2((charged * card.rate) / 100);
  }
  return {
    cardId: card.id,
    cardName: card.name,
    network: card.network,
    networkOffer: network,
    promoUsd: round2(promo),
    chargedUsd: round2(charged),
    rewardsUsd,
    rewardsLabel,
    netUsd: round2(charged - (rewardsUsd || 0)),
  };
}

export function evaluateOffer(offer, q, { wallet = { cards: [], miles: [] }, networkOffers = [], fx = null } = {}) {
  const usd = toUsd(offer.price, fx);
  if (usd == null) {
    return { comparable: false, stickerUsd: null, trueCostUsd: null, savingsUsd: 0, cardOptions: [], bestCard: null };
  }
  const cardOptions = wallet.cards.map((c) => cardValue(c, usd, offer, networkOffers));
  const bestCard = cardOptions.length ? cardOptions.reduce((a, b) => (b.netUsd < a.netUsd ? b : a)) : null;
  const trueCostUsd = bestCard ? Math.min(bestCard.netUsd, usd) : usd;
  return {
    comparable: true,
    stickerUsd: round2(usd),
    cardOptions,
    bestCard,
    trueCostUsd: round2(trueCostUsd),
    savingsUsd: round2(usd - trueCostUsd),
  };
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 8);
const hhmm = (iso) => (iso ? String(iso).slice(11, 16) : '');

// Rank offers and mark the same flight found on several sources.
export function rankOffers(offers, q, ctx = {}) {
  const enriched = offers
    .filter((o) => o?.price?.amount > 0)
    .map((o) => ({ ...o, eval: evaluateOffer(o, q, ctx) }));

  const groups = new Map();
  for (const o of enriched) {
    if (!o.eval.comparable || !hhmm(o.slices?.[0]?.departAt)) continue;
    // Same flights means every leg matches, the way back included.
    const key = `${norm(o.airline?.name)}|${o.slices.map((s) => String(s.departAt).slice(0, 16)).join('|')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  for (const list of groups.values()) {
    if (new Set(list.map((o) => o.source)).size < 2) continue;
    const cheapest = list.reduce((a, b) => (b.eval.stickerUsd < a.eval.stickerUsd ? b : a));
    for (const o of list) {
      o.compare = list.filter((x) => x !== o).map((x) => ({ source: x.source, usd: x.eval.stickerUsd, id: x.id }));
      o.cheapestAcrossSources = o === cheapest;
    }
  }

  const comparable = enriched.filter((o) => o.eval.comparable);
  const durations = comparable.map((o) => o.slices?.[0]?.durationMin).filter(Boolean);
  const fastest = durations.length ? Math.min(...durations) : null;
  // "Best overall" ranking: true cost, plus $18 per extra hour and $35 per stop (a stated ranking rule, not a price).
  for (const o of enriched) {
    const d = o.slices?.[0]?.durationMin;
    const extraHours = d && fastest ? (d - fastest) / 60 : 0;
    o.smartScore = o.eval.comparable ? o.eval.trueCostUsd + extraHours * 18 + (o.slices?.[0]?.stops || 0) * 35 : Infinity;
  }
  enriched.sort((a, b) => a.smartScore - b.smartScore);

  const tags = {};
  if (comparable.length) {
    tags.best = enriched[0].id;
    tags.cheapest = comparable.reduce((a, b) => (b.eval.trueCostUsd < a.eval.trueCostUsd ? b : a)).id;
    const withDur = comparable.filter((o) => o.slices?.[0]?.durationMin);
    if (withDur.length) tags.fastest = withDur.reduce((a, b) => (b.slices[0].durationMin < a.slices[0].durationMin ? b : a)).id;
    const direct = comparable.filter((o) => o.slices?.every((s) => s.stops === 0));
    if (direct.length) tags.cheapestDirect = direct.reduce((a, b) => (b.eval.trueCostUsd < a.eval.trueCostUsd ? b : a)).id;
  }
  const stopsOf = (o) => Math.max(...(o.slices || [{ stops: null }]).map((s) => s.stops ?? 9));
  const summary = {
    count: enriched.length,
    comparable: comparable.length,
    direct: enriched.filter((o) => stopsOf(o) === 0).length,
    oneStop: enriched.filter((o) => stopsOf(o) === 1).length,
    lowestStickerUsd: comparable.length ? Math.min(...comparable.map((o) => o.eval.stickerUsd)) : null,
    maxSavingsUsd: comparable.length ? Math.max(...comparable.map((o) => o.eval.savingsUsd)) : 0,
  };
  return { offers: enriched, tags, summary };
}

// Cheapest real fare per cabin (and per airline) from live searches in each cabin.
export function summarizeCabin(rankedOffers) {
  const comparable = rankedOffers.filter((o) => o.eval?.comparable);
  if (!comparable.length) return { count: rankedOffers.length, cheapest: null, byAirline: {} };
  const cheapest = comparable.reduce((a, b) => (b.eval.trueCostUsd < a.eval.trueCostUsd ? b : a));
  const byAirline = {};
  for (const o of comparable) {
    const k = o.airline?.code || simple(o.airline?.name);
    if (!byAirline[k] || o.eval.stickerUsd < byAirline[k].stickerUsd) {
      byAirline[k] = { offerId: o.id, airline: o.airline?.name, stickerUsd: o.eval.stickerUsd, trueCostUsd: o.eval.trueCostUsd, departAt: o.slices?.[0]?.departAt, source: o.source };
    }
  }
  return {
    count: rankedOffers.length,
    cheapest: { offerId: cheapest.id, airline: cheapest.airline?.name, stickerUsd: cheapest.eval.stickerUsd, trueCostUsd: cheapest.eval.trueCostUsd, stops: cheapest.slices?.[0]?.stops, source: cheapest.source },
    byAirline,
  };
}

// Upgrade options for one offer, built only from real data:
//  paid   = live fare in a higher cabin on the same airline minus this fare (less any live card offer)
//  points = real award seats in a higher cabin on the same day (Seats.aero), checked against the traveller's balances.
export function upgradeOptions(offer, q, { cabinOffers = {}, awards = null, wallet = { cards: [], miles: [] }, networkOffers = [], fx = null } = {}) {
  const usd = toUsd(offer.price, fx);
  const fromIdx = CABIN_ORDER.indexOf(q.cabin || 'economy');
  const code = offer.airline?.code || null;
  const name = simple(offer.airline?.name);
  const dep = hhmm(offer.slices?.[0]?.departAt);
  const paid = [];

  for (const cabin of CABIN_ORDER.slice(fromIdx + 1)) {
    const list = (cabinOffers[cabin] || []).filter((o) => o.eval?.comparable);
    const same = list.filter((o) => (code && o.airline?.code === code) || (name && simple(o.airline?.name) === name));
    if (!same.length || usd == null) continue;
    const sameFlight = same.filter((o) => hhmm(o.slices?.[0]?.departAt) === dep);
    const pick = (sameFlight.length ? sameFlight : same).reduce((a, b) => (b.eval.stickerUsd < a.eval.stickerUsd ? b : a));
    const diff = round2(pick.eval.stickerUsd - usd);
    // Best live card offer the traveller could use on the higher-cabin fare.
    let discount = null;
    for (const card of wallet.cards) {
      const n = bestNetworkOffer(card, pick, pick.eval.stickerUsd, networkOffers);
      if (n && (!discount || n.usd > discount.usd)) discount = { ...n, cardName: card.name };
    }
    paid.push({
      cabin,
      offerId: pick.id,
      sameFlight: sameFlight.length > 0,
      departAt: pick.slices?.[0]?.departAt,
      cabinFareUsd: pick.eval.stickerUsd,
      upgradeUsd: diff,
      withCardOffer: discount ? { ...discount, upgradeUsd: round2(diff - discount.usd) } : null,
      source: pick.source,
    });
  }

  let points = null;
  if (Array.isArray(awards)) {
    const day = String(offer.slices?.[0]?.departAt || q.date).slice(0, 10);
    points = awards
      .filter((a) => a.date === day && CABIN_ORDER.indexOf(a.cabin) > fromIdx)
      .map((a) => {
        const plan = walletPlan(String(a.program || '').toLowerCase(), a.miles, { miles: wallet.miles, cards: [] });
        const held = plan.status === 'unknown' ? null : plan.have + (plan.moves || []).reduce((t, m) => t + m.amount, 0);
        const taxesUsd = a.taxes ? toUsd(a.taxes, fx) : null;
        return {
          ...a,
          taxesUsd: taxesUsd == null ? null : round2(taxesUsd),
          sameAirline: Boolean(code && a.airlines.includes(code)),
          yourBalance: held,
          affordable: ['have', 'combine'].includes(plan.status), // Avios held with sister airlines count
          centsPerMile: usd != null && taxesUsd != null ? round2(((usd - taxesUsd) / a.miles) * 100) : null,
        };
      })
      .sort((a, b) => (b.affordable - a.affordable) || (b.sameAirline - a.sameAirline) || (a.miles - b.miles))
      .slice(0, 8);
  }
  return { paid, points };
}
