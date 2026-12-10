// Visa Merchant Offers Resource Center (VMORC), sandbox or production.
// Auth: two-way (mutual) TLS with a Visa-issued certificate + Basic user ID / password.
// Docs: https://developer.visa.com/capabilities/vmorc

import https from 'node:https';
import { readFileSync } from 'node:fs';
import { parseDiscount, strings, textOf, findOfferArray } from './common.js';

export function normalizeVisaOffers(json) {
  return findOfferArray(json).map((o) => {
    const title = textOf(o.offerTitle) || textOf(o.title) || 'Visa offer';
    const description = textOf(o.offerShortDescription) || textOf(o.offerCopy) || textOf(o.description) || '';
    const categories = strings([o.categorySubcategoryList, o.categories, o.businessSegmentList]);
    return {
      id: `visa:${o.offerId ?? o.id ?? title}`,
      network: 'Visa',
      title,
      description,
      merchant: strings(o.merchantList?.map?.((m) => m.merchant) || o.merchant)[0] || null,
      categories,
      cardProducts: strings(o.cardProductList),
      validFrom: o.validityFromDate || null,
      validTo: o.validityToDate || null,
      discount: parseDiscount(`${title} ${description}`),
      url: o.redemptionUrl || o.merchantUrl || null,
    };
  });
}

export function createVisaOffers({ userId, password, certPath, keyPath, caPath, pfxPath, pfxPassphrase, baseUrl = 'https://sandbox.api.visa.com', env: envOverride }) {
  const enabled = Boolean(userId && password && ((certPath && keyPath) || pfxPath));
  const env = envOverride || (/sandbox/.test(baseUrl) ? 'sandbox' : 'live');

  function get(path) {
    const tls = pfxPath
      ? { pfx: readFileSync(pfxPath), passphrase: pfxPassphrase }
      : { cert: readFileSync(certPath), key: readFileSync(keyPath), ...(caPath ? { ca: readFileSync(caPath) } : {}) };
    const url = new URL(path, baseUrl);
    return new Promise((resolve, reject) => {
      const req = https.request(url, {
        method: 'GET',
        ...tls,
        headers: { Accept: 'application/json', Authorization: `Basic ${Buffer.from(`${userId}:${password}`).toString('base64')}` },
        timeout: 20000,
      }, (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error(`Visa HTTP ${res.statusCode}: ${body.slice(0, 160)}`));
          try { resolve(JSON.parse(body)); } catch { reject(new Error('Visa: response was not JSON')); }
        });
      });
      req.on('timeout', () => req.destroy(new Error('Visa: timed out')));
      req.on('error', reject);
      req.end();
    });
  }

  return {
    id: 'visa',
    label: 'Visa Offers',
    mode: env,
    enabled,
    async fetchOffers({ max = 50 } = {}) {
      return normalizeVisaOffers(await get(`/vmorc/offers/v1/all?max_offers=${max}`));
    },
  };
}
