// Live exchange rates from the European Central Bank via Frankfurter (free, no key).
// Rates are "units of currency per 1 USD". Nothing is hard-coded: if rates can't be
// fetched, prices stay in their own currency and aren't compared across currencies.

const SOURCES = [
  (base) => `https://api.frankfurter.dev/v1/latest?base=${base}`,
  (base) => `https://api.frankfurter.app/latest?from=${base}`,
];

export function createFx({ ttlMs = 6 * 60 * 60 * 1000, sources = SOURCES, fetchImpl = (...a) => fetch(...a) } = {}) {
  let cache = null;
  let fetchedAt = 0;
  let lastError = null;

  async function load() {
    for (const make of sources) {
      try {
        const res = await fetchImpl(make('USD'), { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!json?.rates || typeof json.rates !== 'object') throw new Error('no rates in response');
        cache = { base: 'USD', date: json.date || null, rates: { ...json.rates, USD: 1 }, source: 'European Central Bank (Frankfurter)' };
        fetchedAt = Date.now();
        lastError = null;
        return cache;
      } catch (err) {
        lastError = err.message;
      }
    }
    return cache; // last good rates, or null
  }

  return {
    async get() {
      if (cache && Date.now() - fetchedAt < ttlMs) return cache;
      return load();
    },
    status: () => ({ ok: Boolean(cache), date: cache?.date || null, error: lastError }),
  };
}

// amount in `currency` -> USD, or null when we have no real rate for it.
export function toUsd(price, fx) {
  if (!price || !Number.isFinite(price.amount)) return null;
  if (price.currency === 'USD') return price.amount;
  const rate = fx?.rates?.[price.currency];
  return rate ? price.amount / rate : null;
}
