// Sabre GDS adapter: Bargain Finder Max (REST v4) against the CERT (sandbox) or PROD environment.
// Docs: https://developer.sabre.com  (free Developer Hub account -> CERT test credentials)

import { carrierName } from '../carriers.js';

const CABIN_CODE = { economy: 'Y', premium_economy: 'S', business: 'C', first: 'F' };
const CABIN_NAME = { Y: 'Economy', S: 'Premium Economy', W: 'Premium Economy', C: 'Business', J: 'Business', F: 'First', P: 'First' };

const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');

// Sabre's classic credential format: base64( base64(clientId) + ":" + base64(clientSecret) ).
// v3 tokens use plain Basic base64(clientId:clientSecret).
export function sabreTokenCredentials(clientId, clientSecret, mode = 'v2') {
  return mode === 'v3' ? b64(`${clientId}:${clientSecret}`) : b64(`${b64(clientId)}:${b64(clientSecret)}`);
}

export function buildBfmRequest(q, { pcc, numItins = 50 } = {}) {
  const odi = [
    { RPH: '1', DepartureDateTime: `${q.date}T00:00:00`, OriginLocation: { LocationCode: q.origin }, DestinationLocation: { LocationCode: q.destination } },
  ];
  if (q.returnDate) {
    odi.push({ RPH: '2', DepartureDateTime: `${q.returnDate}T00:00:00`, OriginLocation: { LocationCode: q.destination }, DestinationLocation: { LocationCode: q.origin } });
  }
  const adults = q.adults || 1;
  return {
    OTA_AirLowFareSearchRQ: {
      Version: '4',
      POS: { Source: [{ PseudoCityCode: pcc || 'XXXX', RequestorID: { Type: '1', ID: '1', CompanyName: { Code: 'TN' } } }] },
      OriginDestinationInformation: odi,
      TravelPreferences: {
        CabinPref: [{ Cabin: CABIN_CODE[q.cabin] || 'Y', PreferLevel: 'Preferred' }],
        TPA_Extensions: { NumTrips: { Number: 25 } },
      },
      TravelerInfoSummary: {
        SeatsRequested: [adults],
        AirTravelerAvail: [{ PassengerTypeQuantity: [{ Code: 'ADT', Quantity: adults }] }],
      },
      TPA_Extensions: { IntelliSellTransaction: { RequestType: { Name: `${numItins}ITINS` } } },
    },
  };
}

const hhmm = (t) => (/(\d{2}):(\d{2})/.exec(String(t || '')) || []).slice(1, 3).join(':');
function addDays(isoDate, n) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (n || 0));
  return d.toISOString().slice(0, 10);
}
const byId = (list) => new Map((list || []).map((x) => [x.id, x]));

// Turn a groupedItineraryResponse into Wingwise offers.
export function parseBfmResponse(json, q) {
  const gir = json?.groupedItineraryResponse;
  if (!gir) {
    const msg = json?.message || json?.errorCode || (json?.groupedItineraryResponse === undefined && JSON.stringify(json).slice(0, 200));
    throw new Error(`Sabre: unexpected response ${msg || ''}`.trim());
  }
  const schedules = byId(gir.scheduleDescs);
  const legs = byId(gir.legDescs);
  const fareComps = byId(gir.fareComponentDescs);
  const bagDescs = byId(gir.baggageAllowanceDescs);
  const offers = [];

  for (const group of gir.itineraryGroups || []) {
    const legDates = (group.groupDescription?.legDescriptions || []).map((l) => l.departureDate);
    for (const it of group.itineraries || []) {
      const pricing = it.pricingInformation?.[0];
      const fare = pricing?.fare;
      const total = fare?.totalFare;
      if (!total?.totalPrice) continue;

      const slices = (it.legs || []).map((legRef, li) => {
        const leg = legs.get(legRef.ref) || {};
        const baseDate = legDates[li] || q.date;
        const segs = (leg.schedules || []).map((sRef) => {
          const s = schedules.get(sRef.ref) || {};
          const depDate = addDays(baseDate, sRef.departureDateAdjustment || 0);
          const arrDate = addDays(depDate, s.arrival?.dateAdjustment || 0);
          return {
            carrier: carrierName(s.carrier?.marketing),
            carrierCode: s.carrier?.marketing || null,
            flight: `${s.carrier?.marketing || ''}${s.carrier?.marketingFlightNumber || ''}`,
            from: s.departure?.airport,
            to: s.arrival?.airport,
            departAt: `${depDate}T${hhmm(s.departure?.time)}`,
            arriveAt: `${arrDate}T${hhmm(s.arrival?.time)}`,
            aircraft: s.carrier?.equipment?.code || null,
          };
        });
        return {
          origin: segs[0]?.from,
          destination: segs[segs.length - 1]?.to,
          departAt: segs[0]?.departAt,
          arriveAt: segs[segs.length - 1]?.arriveAt,
          durationMin: leg.elapsedTime ?? null,
          stops: Math.max(0, segs.length - 1),
          segments: segs,
        };
      });

      const pax = fare.passengerInfoList?.[0]?.passengerInfo || {};
      const firstSeg = pax.fareComponents?.[0]?.segments?.[0]?.segment || {};
      const fc = fareComps.get(pax.fareComponents?.[0]?.ref) || {};
      const bagRef = pax.baggageInformation?.[0]?.allowance?.ref;
      const bags = bagDescs.get(bagRef)?.pieceCount;
      const validating = fare.validatingCarrierCode || slices[0]?.segments?.[0]?.carrierCode;

      offers.push({
        id: `sabre:${group.groupDescription?.legDescriptions?.map((l) => l.departureDate).join('_')}:${it.id}`,
        source: 'sabre',
        airline: { name: carrierName(validating), code: validating || null, logo: null },
        price: { amount: Number(total.totalPrice), currency: total.currency || 'USD' },
        cabin: CABIN_NAME[firstSeg.cabinCode] || 'Economy',
        fareBrand: fc.brand?.brandName || null,
        fareBasis: fc.fareBasisCode || null,
        bookingClass: firstSeg.bookingCode || null,
        seatsAvailable: firstSeg.seatsAvailable ?? null,
        checkedBags: Number.isFinite(bags) ? bags : null,
        refundable: typeof pax.nonRefundable === 'boolean' ? !pax.nonRefundable : null,
        slices,
        bookable: false, // booking (PNR + ticketing) needs Sabre production access
        bookingUrl: null,
        gdsRef: { itineraryId: it.id, offerId: pricing?.offer?.offerId || null },
      });
    }
  }
  return offers.sort((a, b) => a.price.amount - b.price.amount).slice(0, 30);
}

export function createSabreProvider({ clientId, clientSecret, pcc, baseUrl = 'https://api.cert.platform.sabre.com', authMode = 'v2', env: envOverride }) {
  let token = null;
  let tokenExpires = 0;
  const env = envOverride || (/cert|crt|tsts|test/i.test(baseUrl) ? 'sandbox' : 'live');

  async function getToken() {
    if (token && Date.now() < tokenExpires - 60000) return token;
    const res = await fetch(`${baseUrl}/${authMode === 'v3' ? 'v3' : 'v2'}/auth/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${sabreTokenCredentials(clientId, clientSecret, authMode)}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(20000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) throw new Error(`Sabre auth failed (HTTP ${res.status}): ${json.error_description || json.message || 'check SABRE_CLIENT_ID / SABRE_CLIENT_SECRET'}`);
    token = json.access_token;
    tokenExpires = Date.now() + (json.expires_in || 600) * 1000;
    return token;
  }

  return {
    id: 'sabre',
    label: 'Sabre GDS',
    mode: env,
    enabled: Boolean(clientId && clientSecret),
    async search(q) {
      const res = await fetch(`${baseUrl}/v4/offers/shop`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await getToken()}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        // Free Dev Studio test keys shop under Sabre's shared developer PCC F9CE.
        body: JSON.stringify(buildBfmRequest(q, { pcc: pcc || (env === 'sandbox' ? 'F9CE' : undefined) })),
        signal: AbortSignal.timeout(40000),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`Sabre BFM HTTP ${res.status}: ${json.message || json.errorCode || ''}`.trim());
      const messages = json.groupedItineraryResponse?.messages || [];
      const err = messages.find((m) => m.severity === 'Error');
      if (err && !json.groupedItineraryResponse?.itineraryGroups?.length) throw new Error(`Sabre: ${err.text || err.code}`);
      return parseBfmResponse(json, q);
    },
    async ping() {
      await getToken();
      return { ok: true, detail: `Token issued by ${new URL(baseUrl).host}` };
    },
  };
}
