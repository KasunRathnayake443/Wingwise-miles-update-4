# Wingwise prototype

Wingwise finds the **true cheapest way to fly**. It compares fares from several sources at once, then applies the traveller's own credit cards and miles to show what each flight really costs. It also shows the traveller's best chance at an upgrade.

This prototype is a scaled-down version of the Flight Rewards Optimizer proposal. It covers one complete happy path:

**Search → live search across sources → ranked results → savings breakdown → checkout → booking confirmation**

## Connections

| System | Type | What it proves | Sandbox access |
| --- | --- | --- | --- |
| **Sabre** | Global distribution system (GDS) | Real GDS shopping with Bargain Finder Max: OAuth token, then live fare search | Free Developer Hub account at [developer.sabre.com](https://developer.sabre.com) |
| **Duffel** | Airline API (NDC + GDS content) | Search **and booking**, returning a real Duffel order and booking reference | Free test key at [app.duffel.com](https://app.duffel.com) |
| **lastminute.com** | Travel site (official MCP server) | Live public fares compared side by side | No key needed |
| **Expedia** | Travel site (official MCP server) | Live public fares compared side by side | No key needed |
| **Visa** | Card network offers (VMORC) | Card promotions pulled over mutual TLS and applied to the savings maths | Free project at [developer.visa.com](https://developer.visa.com) |
| **Mastercard** | Card network offers | Card promotions pulled with OAuth 1.0a request signing | Free project at [developer.mastercard.com](https://developer.mastercard.com) |
| **Seats.aero** | Award seats and miles prices | Real Business/First award seats for "upgrade with points" | Seats.aero Pro, then Settings → API |
| **European Central Bank** (Frankfurter) | Exchange rates | Fares in different currencies compared at today's official rates | No key needed |
| Sample fares | Preview only | Shown **only** when the visitor presses *Preview with sample fares* (or `DEMO_MODE=sample`), with a banner on every screen | None |

Open **Live connections** (top right of the site) to test every system live and show the client the results. `npm run check` does the same from the terminal.

**What "sandbox" means (say this to the client):** each provider's official test environment, with the real API, real authentication and real response formats, but test data. Visa's sandbox offers use placeholder merchants such as "Merchant One"; Sabre's test system returns test-environment fares. Production keys come with the commercial agreements in Phase 1. The code doesn't change, only the keys.

### How card offers affect the price

A live Visa or Mastercard offer lowers a flight's true cost only when **all** of these are true:
- it's on the same network as the card (Visa offers apply to the Visa card only),
- it's a travel or airline offer and still valid,
- it states a clear discount ("8% off", "Save $30"),
- it names this airline, or no specific merchant.

Applied offers are marked **(applied)** in the flight details. The rest are listed but not counted.

## Nothing is made up

Every number on screen comes from a live source or from the traveller's own wallet:

| What you see | Where it comes from |
| --- | --- |
| Fares, stops, times, cabins | Sabre, Duffel, lastminute.com, Expedia |
| Card promotions | Visa and Mastercard offers APIs |
| Card rewards | **The traveller's own cards**, entered in *Your wallet* (earn rate, and optionally their own value per point). Points with no value set are shown but not counted as money. |
| Miles balances | **The traveller's own balances**, entered in *Your wallet* |
| Award seats and miles prices | Seats.aero |
| Currency conversion | European Central Bank rates (Frankfurter). If rates are unavailable, fares in other currencies are listed but not compared. |
| Upgrade prices | The live fare in the higher cabin on the same airline minus this fare, less any live card offer |

When an input is missing, the related saving or option is simply not shown. No estimates, no default card perks, no guessed upgrade odds. The wallet is kept in the visitor's browser only.

**Features built on this:**
- **Direct flights:** filter *All / Direct only / Up to 1 stop*, with counts, and a *Cheapest direct* tag.
- **Flexible dates:** tick *My dates are flexible* and set a latest day (up to 14 days). Wingwise searches every day, jumps to the cheapest, and shows the whole period as a strip. Normal searches show ±3 nearby days.
- **Every cabin:** the cheapest live fare in Economy, Premium Economy, Business and First for the same trip. Tap one to switch.
- **Upgrade options** (in each flight's details): pay the real fare difference for a higher cabin on the same airline (with any live card offer applied), or fly Business/First with points, using real award seats checked against the traveller's miles.

## Get the sandbox keys (about 30 minutes in total)

1. **Sabre (GDS).** Sign up at developer.sabre.com. Under *My Account → Applications*, copy the **Client ID** and **Client Secret** into `SABRE_CLIENT_ID` / `SABRE_CLIENT_SECRET`. Your test credentials also show a **PCC** (pseudo city code); put it in `SABRE_PCC`. If the token call is refused, try `SABRE_AUTH_MODE=v3`.
2. **Duffel.** Sign up at app.duffel.com → *Developers → Access tokens* → create a **test** token → `DUFFEL_TOKEN`.
3. **Visa.** Sign up at developer.visa.com → *Create project* → add **Visa Merchant Offers Resource Center**. Create the project's two-way SSL certificate (Visa's guide walks you through it) and download the certificate and your private key into a `keys/` folder. Copy the project's **user ID and password**. Fill in the `VISA_*` values.
4. **Mastercard.** Sign up at developer.mastercard.com → *Create project* → add an **Offers** API → download the sandbox signing key (`.p12`) and copy the **consumer key**. Convert the key once: `openssl pkcs12 -in key.p12 -nocerts -nodes -out keys/mc-signing-key.pem`. Fill in the `MC_*` values.
5. **Seats.aero.** Subscribe to Seats.aero Pro, open *Settings → API*, create a key → `SEATS_AERO_API_KEY`. Run `npm run probe:awards -- LHR JFK 2026-12-21` once to confirm the response fields.
6. Run `npm run check`. Every line should say **OK**. Then `npm start` and open **Live connections**.

The `keys/` folder, `.pem`/`.p12` files and `.env` are git-ignored, so secrets never reach GitHub.

## Easiest: keys in a text file + double-click

1. Download the repo (Code → Download ZIP) and unzip it.
2. Double-click **Start Wingwise** (Windows) or **start-wingwise.command** (Mac). The first run creates `keys.txt` and opens it.
3. Paste your keys into `keys.txt` after each `=`, save, and double-click the launcher again.
4. Your browser opens Wingwise at http://localhost:3000 with every connection that has a key. Keep the black window open; close it to stop.

On Windows, if Node.js isn't installed, the launcher downloads a private copy into `runtime/` (verified against nodejs.org's SHA-256). On a Mac, install Node.js LTS once. Certificate and key files go in the `keys/` folder. `keys.txt`, `keys/` and `runtime/` never reach GitHub. Full steps: `START-HERE.txt`.

## Just open it (no install)

`dist/wingwise.html` is the whole app in one file. Double-click it to open in any browser. It tries lastminute.com live from the browser (browsers usually block this from a local file) and uses live ECB exchange rates. If no fares come back, it says so and offers a clearly labelled sample preview. Sabre, Duffel, Visa, Mastercard and Seats.aero need the server version, because API keys must never sit inside a web page. Rebuild the file after changes with `npm run build:html`.

## Run it (2 minutes)

You need Node.js 20 or newer. There are no packages to install.

```bash
git clone <this repo>
cd wingwise
cp .env.example .env        # then paste your Duffel test key into .env
npm start                   # open http://localhost:3000
```

Other commands:

```bash
npm test                    # 34 tests: connectors, real-data rules, upgrades, and end-to-end stand-ins (incl. mutual TLS)
npm run check               # test every configured connection live
npm run probe -- LHR JFK 2026-12-12   # shows exactly what lastminute.com and Expedia return
DEMO_MODE=sample npm start  # offline demo with sample fares only
DEBUG=1 npm start           # adds /api/debug/raw to inspect the last raw responses
```

## Put it online for the client (web version, no install)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/DrPraveend/wingwise)

1. Click **Deploy to Render**, sign in with GitHub, and allow Render to read the `wingwise` repo. Press **Apply**. After 2–3 minutes you get a link like `https://wingwise-xxxx.onrender.com`.
2. In Render, open the service → **Environment** and copy the generated **ADMIN_PASSWORD**.
3. Open your Wingwise link → **Live connections** → **Add or update keys**. Enter the admin password, choose your **keys.txt** (or paste its lines), add any certificate files, and press **Save keys and reconnect**. Done.

**Keeping keys after a restart:** Render's free servers restart from time to time, and files uploaded through the website are lost when that happens. For keys that stay put:
- in Render → **Environment** → **Add from .env**, paste the contents of your `keys.txt`;
- for Visa/Mastercard files, use Render → **Secret Files** (they appear at `/etc/secrets/<name>`), and set `VISA_CERT_PATH=/etc/secrets/visa-cert.pem` and so on.

**Before the client meeting:** free Render servers sleep after 15 minutes without visitors and take about a minute to wake. Open the link a couple of minutes before the meeting (or use a paid instance).

**Security:** keys are stored only on your server, are never sent back to the browser, and can only be changed with the admin password. Password attempts are limited. Running locally with no `ADMIN_PASSWORD`, keys can be added only from the same computer.

## Demo script for the client meeting (8 minutes)

0. **Start with proof.** Open **Live connections** and press *Test all connections*. Sabre (GDS), Duffel, Visa, Mastercard, Seats.aero and the ECB each answer live, with response times and real sample data. This answers "can you connect to a GDS and to the card networks?"
1. **Her own wallet.** Open *Your wallet* and add one or two of her real cards (earn rate on flights) and a miles balance. Explain that it stays in her browser and nothing is invented.
2. **Flexible dates.** Search London → New York, tick *My dates are flexible*, and pick a 10-day period. Wingwise searches every day and lands on the cheapest; the strip shows the whole period, with direct prices and Business award seats per day.
3. **Every cabin.** The cabin strip shows the cheapest live fare in Economy, Premium Economy, Business and First. Tap Business to switch.
4. **Direct flights.** Use *Direct only* and watch the best deal and list update. Note the *Cheapest direct* tag.
5. **The answer.** The ticket shows her true cost: the ticket price, minus any live Visa or Mastercard offer, minus the rewards on her own card.
6. **Upgrades.** Open a flight. *Upgrade options* shows the real price difference to Premium Economy, Business and First on the same flight (and with a card offer applied), plus Business award seats she can book with her own miles, with taxes and seats left.
7. **The close.** Book a Duffel fare. A **real sandbox booking reference** comes back from Duffel's system, and the boarding pass shows the saving.

## Photography

The window slideshow and the "Everyone has a reason to go" mosaic use real photographs of people and places: Holi in India, Kyoto, the Ella train in Sri Lanka, the Maldives, Bali, Marrakesh, Día de Muertos, Lisbon and Iceland. They are free to use under the [Unsplash License](https://unsplash.com/license), including commercially. Each photographer is credited on the image. The list lives in `public/photos.js`, so swapping or adding photos is a one-line change. Images load from images.unsplash.com in the visitor's browser.

## How it's built

```
server.js                     Node http server, API routes, static files (no frameworks)
lib/mcp-client.js             Minimal MCP (Streamable HTTP) client, JSON + SSE
lib/providers/sabre.js        Sabre GDS: OAuth token + Bargain Finder Max v4 shopping
lib/providers/duffel.js       Duffel offer requests, offers, orders
lib/offers/visa.js            Visa Merchant Offers Resource Center over mutual TLS
lib/offers/mastercard.js      Mastercard offers with OAuth 1.0a RSA-SHA256 signing
lib/offers/index.js           Collects and caches card-network offers
lib/awards/seatsaero.js       Seats.aero award seats and miles prices
lib/fx.js                     Live ECB exchange rates (Frankfurter)
lib/providers/mcp-flights.js  Schema-aware adapter for any search_flights MCP server
lib/providers/sample.js       Deterministic sample fares for offline demos
lib/optimizer.js              True-cost engine: wallet cards, live card offers, ranking, cabins, upgrade options
lib/airports.js               Airport list, search, distances
public/                       The web app: index.html, styles.css, app.js, photos.js (vanilla JS)
test/                         node:test unit tests
scripts/probe.js              Inspect live source schemas and responses
```

API:

- `GET  /api/config`: enabled sources, demo wallet, airports
- `POST /api/search` `{ origin, destination, date, returnDate?, adults, cabin }`: ranked offers, plus a status for each source
- `POST /api/book` `{ offerId, passenger }`: Duffel order (sandbox), sample booking, or a hand-off link
- `GET  /api/integrations`: live test of every connection (powers the Live connections page)
- `GET  /api/offers`: current Visa and Mastercard offers
- `POST /api/cabins`: cheapest live fare in each cabin for a trip
- `POST /api/calendar` `{ ..., from, to }`: cheapest live fare per day (max 14), plus award seats per day
- `POST /api/upgrades` `{ ..., offerId }`: paid upgrades and award seats for one flight

Search-type requests also carry `wallet` (the traveller's own cards and miles) and optional `sample: true`.

## Prototype limits (honest list for the client)

- Sandbox sources return **test data** (for example Visa's placeholder merchants). The connections and logic are real; production data comes with the commercial agreements.
- Sabre fares can be searched but not booked in the prototype. Booking (PNR and ticketing) needs Sabre production access.
- *Best overall* ranks by true cost plus a stated rule ($18 per extra hour, $35 per stop). It's a ranking preference, not a price.
- Flexible-date searches run one search per day, so a 14-day period makes 14 calls to each source.
- lastminute.com and Expedia fares are for comparison and hand-off. Using their data commercially needs their agreement before launch.
