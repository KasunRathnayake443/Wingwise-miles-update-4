// Collects card-network offers from every configured source, with a short cache.
import { isActive, isTravelOffer } from './common.js';

export function createOffersHub(sources, { ttlMs = 15 * 60 * 1000 } = {}) {
  let cache = null;
  let cachedAt = 0;

  async function refresh() {
    const results = await Promise.all(sources.filter((s) => s.enabled).map(async (s) => {
      const t = Date.now();
      try {
        const offers = (await s.fetchOffers()).filter((o) => isActive(o));
        return { id: s.id, label: s.label, mode: s.mode, ok: true, count: offers.length, ms: Date.now() - t, offers };
      } catch (err) {
        console.warn(`[${s.id}] ${err.message}`);
        return { id: s.id, label: s.label, mode: s.mode, ok: false, count: 0, ms: Date.now() - t, error: err.message, offers: [] };
      }
    }));
    cache = {
      fetchedAt: new Date().toISOString(),
      sources: results.map(({ offers: _o, ...r }) => r),
      offers: results.flatMap((r) => r.offers).map((o) => ({ ...o, travel: isTravelOffer(o) })),
    };
    cachedAt = Date.now();
    return cache;
  }

  return {
    sources,
    async get({ force = false } = {}) {
      if (!force && cache && Date.now() - cachedAt < ttlMs) return cache;
      return refresh();
    },
  };
}
