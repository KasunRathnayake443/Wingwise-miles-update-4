// "Where you're going and what you'll see": real content from Wikipedia (CC BY-SA), never written by Wingwise.
// 1. The city's Wikipedia summary: introduction, main photo and city-centre coordinates.
// 2. Wikipedia articles geotagged within 10 km of the centre, kept only if they are sights
//    (museums, towers, mosques, parks, beaches...) with a photo, ranked by article size.

import { LANDMARKS, NOT_A_PHOTO } from './landmarks.js';

const UA = 'Wingwise/0.1 (travel prototype; https://beesmart.ltd)';
const WIKI = 'https://en.wikipedia.org';
// Airport city names that aren't the city's Wikipedia title.
const TITLES = {
  'New York': 'New York City', 'London Gatwick': 'London', Male: 'Malé', Newark: 'Newark, New Jersey',
  'Washington': 'Washington, D.C.', 'Washington Dulles': 'Washington, D.C.', 'Washington National': 'Washington, D.C.',
  'New York LaGuardia': 'New York City', 'Toronto City': 'Toronto', 'London City': 'London', Houston: 'Houston', Baltimore: 'Baltimore', 'Fort Lauderdale': 'Fort Lauderdale, Florida', Kandy: 'Kandy',
  'Tokyo Narita': 'Tokyo', Charlotte: 'Charlotte, North Carolina',
};
// Second airports share their city's landmark.
const SAME_CITY = { LGW: 'LHR', LCY: 'LHR', LGA: 'JFK', DCA: 'IAD', YTZ: 'YYZ', NRT: 'HND' };
const SIGHT = /\b(museum|gallery|park|garden|gardens|tower|skyscraper|mosque|temple|kovil|stupa|dagoba|shrine|church|cathedral|basilica|abbey|palace|castle|fort|fortress|citadel|bridge|market|souk|bazaar|square|plaza|beach|monument|memorial|zoo|aquarium|opera|theatre|theater|landmark|lighthouse|harbour|harbor|waterfront|promenade|canal|lake|island|statue|fountain|old town|historic|heritage site|world heritage|observation|amusement|theme park|botanical|wildlife|nature reserve|mausoleum|tomb|ruins|archaeological)\b/i;
const NOT_SIGHT = /\b(station|airport|school|college|university|hospital|hotel|company|corporation|road|street|avenue|highway|motorway|ward|electoral|constituency|neighbourhood|neighborhood|suburb|district of|metro|bus|embassy|bank|office|headquarters|residential|apartment|business|consulate|stock exchange|ministry|council|court|police|prison|cemetery|power station|interchange|junction)\b/i;

export function pickSights(pages, max = 8) {
  return (pages || [])
    .filter((p) => p?.thumbnail?.source && p.title && !/^List of /i.test(p.title))
    .map((p) => ({ p, text: `${p.title} ${p.description || ''}` }))
    .filter(({ p, text }) => SIGHT.test(text) && !NOT_SIGHT.test(p.description || ''))
    .sort((a, b) => (b.p.length || 0) - (a.p.length || 0))
    .slice(0, max)
    .map(({ p }) => ({
      title: p.title,
      description: p.description || null,
      image: p.thumbnail.source,
      url: `${WIKI}/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`,
    }));
}

export function createDestinations({ fetchImpl = (...a) => fetch(...a), ttlMs = 24 * 3600e3 } = {}) {
  const cache = new Map();
  const get = async (url) => {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Wikipedia HTTP ${res.status}`);
    return res.json();
  };
  async function summary(title) {
    const j = await get(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}?redirect=true`);
    if (j.type === 'disambiguation' || !j.extract) return null;
    return j;
  }
  // Lead photos for a list of article titles: title -> { image, file, description }.
  async function photos(titles, width) {
    const found = new Map();
    let failed = null;
    for (let i = 0; i < titles.length; i += 50) {
      const batch = titles.slice(i, i + 50);
      try {
        const j = await get(`${WIKI}/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageimages|description&piprop=thumbnail|name&pithumbsize=${width}&pilimit=50&titles=${encodeURIComponent(batch.join('|'))}&origin=*`);
        const hops = new Map([...(j?.query?.normalized || []), ...(j?.query?.redirects || [])].map((r) => [r.from, r.to]));
        const pages = new Map((j?.query?.pages || []).map((pg) => [pg.title, pg]));
        for (const t of batch) {
          let end = t;
          for (let n = 0; n < 4 && hops.has(end); n++) end = hops.get(end);
          const pg = pages.get(end);
          if (!pg) continue;
          const usable = pg.thumbnail?.source && !NOT_A_PHOTO.test(pg.pageimage || '');
          found.set(t, { description: pg.description || null, image: usable ? pg.thumbnail.source : null, file: usable && pg.pageimage ? `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(pg.pageimage)}` : null });
        }
      } catch (err) { failed = err; }
    }
    return { found, failed };
  }
  const sightName = (t) => t.replace(/ \(.*\)$/, '').split(',')[0];
  let scenesCache = null;
  return {
    // One photo and a one-line description for every place, for the Explore page.
    // Wikipedia allows 50 titles per request, so the whole list takes a couple of calls.
    async scenes(airports) {
      if (scenesCache && Date.now() - scenesCache.at < ttlMs) return scenesCache.data;
      const byTitle = new Map(); // the first airport listed stands for its city
      for (const a of airports) { const t = TITLES[a.city] || a.city; if (!byTitle.has(t)) byTitle.set(t, a); }
      const titles = [...byTitle.keys()];
      const marks = titles.map((t) => LANDMARKS[byTitle.get(t).iata]).filter(Boolean);
      const { found, failed } = await photos([...titles, ...marks], 1000);
      const data = titles.map((t) => {
        const a = byTitle.get(t), city = found.get(t), mark = LANDMARKS[a.iata], m = found.get(mark);
        const pic = m?.image ? m : city;
        return {
          code: a.iata, name: t.split(',')[0], country: a.country, lat: a.lat, lon: a.lon,
          description: city?.description || null,
          image: pic?.image || null, credit: pic?.file || null,
          shows: m?.image ? sightName(mark) : null, // what the photo is of
        };
      });
      if (!failed) scenesCache = { at: Date.now(), data }; // a partial answer is retried next time
      return data;
    },
    async about(airport) {
      if (!airport?.city) throw new Error('Unknown destination');
      const key = airport.iata;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return hit.data;
      const title = TITLES[airport.city] || airport.city;
      let s = await summary(title).catch(() => null);
      if (!s || /\b(state|county|province|region) of\b/i.test(s.description || '')) s = (await summary(`${title}, ${airport.country}`).catch(() => null)) || s;
      if (!s) throw new Error(`Wikipedia has no article for ${airport.city}`);
      // A large photo of the city for full-width banners (Wikipedia's lead image, 1600 px wide).
      const mark = LANDMARKS[airport.iata] || LANDMARKS[SAME_CITY[airport.iata]];
      const { found } = await photos([mark, s.title].filter(Boolean), 1600);
      const m = found.get(mark), c = found.get(s.title);
      const hero = m?.image ? { src: m.image, file: m.file, shows: sightName(mark) } : c?.image ? { src: c.image, file: c.file, shows: null } : null;
      const lat = s.coordinates?.lat ?? airport.lat;
      const lon = s.coordinates?.lon ?? airport.lon;
      let sights = [];
      try {
        const geo = await get(`${WIKI}/w/api.php?action=query&format=json&formatversion=2&generator=geosearch&ggscoord=${lat}|${lon}&ggsradius=10000&ggslimit=80&prop=pageimages|description|info&piprop=thumbnail&pithumbsize=640&pilimit=max&origin=*`);
        sights = pickSights(geo?.query?.pages);
        if (sights.length) {
          const ex = await get(`${WIKI}/w/api.php?action=query&format=json&formatversion=2&prop=extracts&exintro=1&explaintext=1&exsentences=2&exlimit=max&titles=${encodeURIComponent(sights.map((x) => x.title).join('|'))}&origin=*`);
          const byTitle = new Map((ex?.query?.pages || []).map((p) => [p.title, p.extract]));
          sights = sights.map((x) => ({ ...x, extract: byTitle.get(x.title) || null }));
        }
      } catch { /* sights are optional; the city intro still shows */ }
      const data = {
        city: airport.city,
        country: airport.country,
        title: s.title,
        description: s.description || null,
        intro: s.extract,
        image: s.thumbnail?.source || s.originalimage?.source || null,
        hero,
        url: s.content_urls?.desktop?.page || `${WIKI}/wiki/${encodeURIComponent(s.title)}`,
        sights,
        source: 'Wikipedia',
        license: 'CC BY-SA 4.0',
        fetchedAt: new Date().toISOString(),
      };
      cache.set(key, { at: Date.now(), data });
      return data;
    },
  };
}
