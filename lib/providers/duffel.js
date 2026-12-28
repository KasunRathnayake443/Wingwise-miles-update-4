// Duffel flights API adapter (works with a duffel_test_ sandbox token or a live token).
// Docs: https://duffel.com/docs/api

const BASE = 'https://api.duffel.com';

function headers(token) {
  return {
    Authorization: `Bearer ${token}`,
    'Duffel-Version': 'v2',
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

async function duffelFetch(token, path, body, timeoutMs = 30000) {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: headers(token),
    body: body ? JSON.stringify({ data: body }) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.errors?.map((e) => e.message || e.title).join('; ') || `HTTP ${res.status}`;
    const err = new Error(`Duffel: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return json.data;
}

// ISO 8601 duration (PT13H25M / P1DT2H) -> minutes
export function isoDurationToMinutes(iso) {
  if (!iso) return null;
  const m = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/.exec(iso);
  if (!m) return null;
  return (+m[1] || 0) * 1440 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

// Duffel can send hundreds of offers in no useful order. Keep the cheapest, and always some direct ones.
export function pickOffers(offers, max = 40, directs = 10) {
  const byPrice = [...offers].sort((a, b) => Number(a.total_amount) - Number(b.total_amount));
  const isDirect = (o) => (o.slices || []).every((s) => (s.segments || []).length === 1);
  return [...new Set([...byPrice.slice(0, max), ...byPrice.filter(isDirect).slice(0, directs)])];
}

export function mapDuffelOffer(o) {
  const owner = o.owner || {};
  const slices = (o.slices || []).map((s) => {
    const segs = s.segments || [];
    const first = segs[0] || {};
    const last = segs[segs.length - 1] || {};
    return {
      origin: s.origin?.iata_code || first.origin?.iata_code,
      destination: s.destination?.iata_code || last.destination?.iata_code,
      departAt: first.departing_at,
      arriveAt: last.arriving_at,
      durationMin: isoDurationToMinutes(s.duration),
      stops: Math.max(0, segs.length - 1),
      segments: segs.map((g) => ({
        carrier: g.marketing_carrier?.name,
        carrierCode: g.marketing_carrier?.iata_code,
        flight: `${g.marketing_carrier?.iata_code || ''}${g.marketing_carrier_flight_number || ''}`,
        from: g.origin?.iata_code,
        to: g.destination?.iata_code,
        departAt: g.departing_at,
        arriveAt: g.arriving_at,
        aircraft: g.aircraft?.name || null,
      })),
    };
  });
  const firstPax = o.slices?.[0]?.segments?.[0]?.passengers?.[0] || {};
  const bags = (firstPax.baggages || []).filter((b) => b.type === 'checked').reduce((n, b) => n + (b.quantity || 0), 0);
  return {
    id: `duffel:${o.id}`,
    providerOfferId: o.id,
    source: 'duffel',
    airline: { name: owner.name, code: owner.iata_code, logo: owner.logo_symbol_url || null },
    price: { amount: Number(o.total_amount), currency: o.total_currency },
    cabin: firstPax.cabin_class_marketing_name || firstPax.cabin_class || 'Economy',
    fareBrand: firstPax.fare_brand_name || o.slices?.[0]?.fare_brand_name || null,
    fareBasis: firstPax.fare_basis_code || null,
    checkedBags: bags,
    refundable: Boolean(o.conditions?.refund_before_departure?.allowed),
    changeable: Boolean(o.conditions?.change_before_departure?.allowed),
    slices,
    passengerIds: (o.passengers || []).map((p) => p.id),
    bookable: true,
    bookingUrl: null,
    expiresAt: o.expires_at || null,
  };
}

export function createDuffelProvider({ token }) {
  return {
    id: 'duffel',
    label: 'Duffel',
    mode: token?.startsWith('duffel_test_') ? 'sandbox' : 'live',
    enabled: Boolean(token),

    async search(q) {
      const slices = [{ origin: q.origin, destination: q.destination, departure_date: q.date }];
      if (q.returnDate) slices.push({ origin: q.destination, destination: q.origin, departure_date: q.returnDate });
      const data = await duffelFetch(token, '/air/offer_requests?return_offers=true&supplier_timeout=15000', {
        slices,
        passengers: Array.from({ length: q.adults || 1 }, () => ({ type: 'adult' })),
        cabin_class: q.cabin || 'economy',
        max_connections: 2,
      });
      return pickOffers(data.offers || []).map(mapDuffelOffer);
    },

    async ping() {
      const data = await duffelFetch(token, '/air/airlines?limit=3', null, 15000);
      return { ok: true, detail: `API answered (${token.startsWith('duffel_test_') ? 'test mode' : 'live mode'})`, sample: (data || []).map((a) => a.name).filter(Boolean) };
    },

    async book({ providerOfferId, passenger }) {
      // Re-fetch the offer so we pay the current price and get passenger ids.
      const offer = await duffelFetch(token, `/air/offers/${providerOfferId}`);
      const paxIds = (offer.passengers || []).map((p) => p.id);
      const order = await duffelFetch(token, '/air/orders', {
        type: 'instant',
        selected_offers: [providerOfferId],
        payments: [{ type: 'balance', currency: offer.total_currency, amount: offer.total_amount }],
        passengers: paxIds.map((id) => ({
          id,
          title: passenger.title || 'mr',
          gender: passenger.gender || 'm',
          given_name: passenger.givenName,
          family_name: passenger.familyName,
          born_on: passenger.bornOn,
          email: passenger.email,
          phone_number: passenger.phone,
        })),
      });
      return {
        bookingReference: order.booking_reference,
        orderId: order.id,
        total: { amount: Number(order.total_amount), currency: order.total_currency },
        liveMode: order.live_mode,
      };
    },
  };
}
