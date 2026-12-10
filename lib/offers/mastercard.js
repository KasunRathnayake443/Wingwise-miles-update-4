// Mastercard offers (sandbox or production), signed with OAuth 1.0a RSA-SHA256
// exactly as Mastercard Developers requires. No SDK needed.
// Docs: https://developer.mastercard.com  (sandbox has rich mocked data)

import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseDiscount, strings, textOf, findOfferArray } from './common.js';

// RFC 3986 percent-encoding, as OAuth 1.0a requires.
export const pct = (s) => encodeURIComponent(String(s)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export function oauthSignatureBaseString(method, url, oauthParams) {
  const u = new URL(url);
  const baseUri = `${u.protocol}//${u.host.toLowerCase()}${u.pathname}`;
  const params = [];
  for (const [k, v] of u.searchParams) params.push([pct(k), pct(v)]);
  for (const [k, v] of Object.entries(oauthParams)) params.push([pct(k), pct(v)]);
  params.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1));
  const paramString = params.map(([k, v]) => `${k}=${v}`).join('&');
  return `${method.toUpperCase()}&${pct(baseUri)}&${pct(paramString)}`;
}

export function mastercardAuthHeader({ method, url, body = '', consumerKey, privateKey, nonce, timestamp }) {
  const oauth = {
    oauth_body_hash: crypto.createHash('sha256').update(body || '', 'utf8').digest('base64'),
    oauth_consumer_key: consumerKey,
    oauth_nonce: nonce || crypto.randomBytes(12).toString('hex'),
    oauth_signature_method: 'RSA-SHA256',
    oauth_timestamp: String(timestamp || Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
  };
  const base = oauthSignatureBaseString(method, url, oauth);
  oauth.oauth_signature = crypto.sign('RSA-SHA256', Buffer.from(base, 'utf8'), privateKey).toString('base64');
  return `OAuth ${Object.entries(oauth).map(([k, v]) => `${k}="${pct(v)}"`).join(',')}`;
}

export function normalizeMastercardOffers(json) {
  return findOfferArray(json).map((o, i) => {
    const title = textOf(o.offerTitle) || textOf(o.title) || textOf(o.headline) || textOf(o.name) || 'Mastercard offer';
    const description = textOf(o.description) || textOf(o.offerDescription) || textOf(o.shortDescription) || textOf(o.marketingContent?.description) || '';
    return {
      id: `mastercard:${o.offerId ?? o.id ?? i}`,
      network: 'Mastercard',
      title,
      description,
      merchant: textOf(o.merchantName) || textOf(o.merchant?.name) || textOf(o.merchant) || null,
      categories: strings([o.categories, o.category, o.categoryName, o.merchantCategory]),
      cardProducts: [],
      validFrom: o.startDate || o.offerStartDate || o.validFrom || null,
      validTo: o.endDate || o.offerEndDate || o.expirationDate || o.validTo || null,
      discount: parseDiscount(`${title} ${description} ${textOf(o.rewardText) || ''}`),
      url: o.url || o.redemptionUrl || null,
    };
  });
}

export function createMastercardOffers({ consumerKey, signingKeyPath, baseUrl = 'https://sandbox.api.mastercard.com', offersPath = '/loyalty/offers/platform-admin/offers', env: envOverride }) {
  const enabled = Boolean(consumerKey && signingKeyPath);
  const env = envOverride || (/sandbox/.test(baseUrl) ? 'sandbox' : 'live');
  let key = null;

  return {
    id: 'mastercard',
    label: 'Mastercard Offers',
    mode: env,
    enabled,
    async fetchOffers() {
      key ||= crypto.createPrivateKey(readFileSync(signingKeyPath));
      const url = `${baseUrl}${offersPath}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', Authorization: mastercardAuthHeader({ method: 'GET', url, consumerKey, privateKey: key }) },
        signal: AbortSignal.timeout(20000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`Mastercard HTTP ${res.status}: ${text.slice(0, 160)}`);
      return normalizeMastercardOffers(JSON.parse(text));
    },
  };
}
