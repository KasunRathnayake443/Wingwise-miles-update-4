// "Inside the plane": real cabin photos from Wikimedia Commons, credited to the photographer.
// Searched per airline and cabin; if Commons has none for that airline, the answer says so and
// shows that cabin on other airlines, labelled as such. Wingwise never invents a picture.

const UA = 'Wingwise/0.1 (travel prototype; https://beesmart.ltd)';
const COMMONS = 'https://commons.wikimedia.org';
export const CABIN_WORDS = {
  economy: { search: 'economy class cabin', must: /economy|coach|main cabin|y class/i },
  premium_economy: { search: 'premium economy cabin', must: /premium/i },
  business: { search: 'business class', must: /business|upper class|polaris|delta one|club world|club suite|flagship|signature|qsuite/i },
  first: { search: 'first class', must: /first|la premi|residence|the suite/i },
};
const NOT_CABIN = /logo|livery|exterior|take-?off|taking off|landing|landed|parked|taxiing|in flight|departing|arriving|airport|lounge|terminal|tail|engine|cockpit|menu|meal|food|ticket|boarding pass|map/i;
const strip = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function pickCabinPhotos(pages, { cabin, airline, max = 6 }) {
  const word = CABIN_WORDS[cabin];
  const air = String(airline || '').toLowerCase().split(/\s+/)[0];
  return (pages || [])
    .map((p) => ({ p, info: p.imageinfo?.[0], title: String(p.title || '').replace(/^File:/, '') }))
    .filter(({ info, title }) => info?.thumburl && (info.width || 0) >= 640 && /\.(jpe?g|png|webp)$/i.test(title))
    .filter(({ title, info }) => {
      const text = `${title} ${strip(info.extmetadata?.ImageDescription?.value)}`;
      return word.must.test(text) && !NOT_CABIN.test(title);
    })
    .map(({ p, info, title }) => ({
      title: title.replace(/\.[a-z]+$/i, '').replace(/_/g, ' '),
      src: info.thumburl,
      page: info.descriptionurl || `${COMMONS}/wiki/${encodeURIComponent(p.title)}`,
      author: strip(info.extmetadata?.Artist?.value).slice(0, 80) || 'Unknown author',
      license: strip(info.extmetadata?.LicenseShortName?.value) || 'see file page',
      matchesAirline: air ? title.toLowerCase().includes(air) || strip(info.extmetadata?.ImageDescription?.value).toLowerCase().includes(air) : false,
    }))
    .sort((a, b) => Number(b.matchesAirline) - Number(a.matchesAirline))
    .slice(0, max);
}

export function createCabinPhotos({ fetchImpl = (...a) => fetch(...a), ttlMs = 24 * 3600e3 } = {}) {
  const cache = new Map();
  async function search(q) {
    const url = `${COMMONS}/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=30&gsrsearch=${encodeURIComponent(q)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=960&iiextmetadatafilter=Artist|LicenseShortName|ImageDescription&origin=*`;
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) throw new Error(`Wikimedia Commons HTTP ${res.status}`);
    return (await res.json())?.query?.pages || [];
  }
  return {
    async photos({ airline, cabin }) {
      if (!CABIN_WORDS[cabin]) throw new Error('Unknown cabin');
      const name = String(airline || '').replace(/[^\p{L}\p{N} &.-]/gu, '').trim().slice(0, 60);
      const key = `${name}|${cabin}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < ttlMs) return hit.data;
      let photos = [];
      let ofAirline = false;
      if (name) {
        photos = pickCabinPhotos(await search(`${name} ${CABIN_WORDS[cabin].search}`), { cabin, airline: name }).filter((x) => x.matchesAirline);
        ofAirline = photos.length > 0;
      }
      if (!photos.length) photos = pickCabinPhotos(await search(`aircraft ${CABIN_WORDS[cabin].search}`), { cabin, airline: '' });
      const data = { airline: name, cabin, ofAirline, photos, source: 'Wikimedia Commons' };
      cache.set(key, { at: Date.now(), data });
      return data;
    },
  };
}
