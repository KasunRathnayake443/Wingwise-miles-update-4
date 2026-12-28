// A compact airport list for autocomplete, route arcs and destination styling.
// [iata, city, country, lat, lon]
const RAW = [
  ['CMB', 'Colombo', 'Sri Lanka', 7.18, 79.88],
  ['DXB', 'Dubai', 'United Arab Emirates', 25.25, 55.36],
  ['AUH', 'Abu Dhabi', 'United Arab Emirates', 24.43, 54.65],
  ['DOH', 'Doha', 'Qatar', 25.27, 51.61],
  ['LHR', 'London', 'United Kingdom', 51.47, -0.45],
  ['LGW', 'London Gatwick', 'United Kingdom', 51.15, -0.18],
  ['CDG', 'Paris', 'France', 49.01, 2.55],
  ['AMS', 'Amsterdam', 'Netherlands', 52.31, 4.76],
  ['FRA', 'Frankfurt', 'Germany', 50.03, 8.57],
  ['MUC', 'Munich', 'Germany', 48.35, 11.79],
  ['ZRH', 'Zurich', 'Switzerland', 47.46, 8.55],
  ['FCO', 'Rome', 'Italy', 41.8, 12.25],
  ['MXP', 'Milan', 'Italy', 45.63, 8.72],
  ['MAD', 'Madrid', 'Spain', 40.47, -3.57],
  ['BCN', 'Barcelona', 'Spain', 41.3, 2.08],
  ['LIS', 'Lisbon', 'Portugal', 38.77, -9.13],
  ['IST', 'Istanbul', 'Türkiye', 41.26, 28.74],
  ['ATH', 'Athens', 'Greece', 37.94, 23.94],
  ['JFK', 'New York', 'United States', 40.64, -73.78],
  ['EWR', 'Newark', 'United States', 40.69, -74.17],
  ['LAX', 'Los Angeles', 'United States', 33.94, -118.41],
  ['SFO', 'San Francisco', 'United States', 37.62, -122.38],
  ['MIA', 'Miami', 'United States', 25.79, -80.29],
  ['FLL', 'Fort Lauderdale', 'United States', 26.07, -80.15],
  ['ORD', 'Chicago', 'United States', 41.98, -87.9],
  ['ATL', 'Atlanta', 'United States', 33.64, -84.43],
  ['DFW', 'Dallas', 'United States', 32.9, -97.04],
  ['SEA', 'Seattle', 'United States', 47.45, -122.31],
  ['BOS', 'Boston', 'United States', 42.36, -71.01],
  ['LAS', 'Las Vegas', 'United States', 36.08, -115.15],
  ['HNL', 'Honolulu', 'United States', 21.32, -157.92],
  ['YYZ', 'Toronto', 'Canada', 43.68, -79.63],
  ['IAD', 'Washington Dulles', 'United States', 38.95, -77.46],
  ['DCA', 'Washington National', 'United States', 38.85, -77.04],
  ['BWI', 'Baltimore', 'United States', 39.18, -76.67],
  ['LGA', 'New York LaGuardia', 'United States', 40.78, -73.87],
  ['PHL', 'Philadelphia', 'United States', 39.87, -75.24],
  ['CLT', 'Charlotte', 'United States', 35.21, -80.94],
  ['IAH', 'Houston', 'United States', 29.98, -95.34],
  ['DEN', 'Denver', 'United States', 39.86, -104.67],
  ['DTW', 'Detroit', 'United States', 42.21, -83.35],
  ['MSP', 'Minneapolis', 'United States', 44.88, -93.22],
  ['YTZ', 'Toronto City', 'Canada', 43.63, -79.4],
  ['YUL', 'Montreal', 'Canada', 45.47, -73.74],
  ['YYC', 'Calgary', 'Canada', 51.13, -114.01],
  ['LCY', 'London City', 'United Kingdom', 51.5, 0.05],
  ['MAN', 'Manchester', 'United Kingdom', 53.35, -2.27],
  ['EDI', 'Edinburgh', 'United Kingdom', 55.95, -3.36],
  ['DUB', 'Dublin', 'Ireland', 53.42, -6.27],
  ['YVR', 'Vancouver', 'Canada', 49.19, -123.18],
  ['CUN', 'Cancún', 'Mexico', 21.04, -86.87],
  ['MEX', 'Mexico City', 'Mexico', 19.44, -99.07],
  ['GRU', 'São Paulo', 'Brazil', -23.43, -46.47],
  ['EZE', 'Buenos Aires', 'Argentina', -34.82, -58.54],
  ['BOG', 'Bogotá', 'Colombia', 4.7, -74.15],
  ['LIM', 'Lima', 'Peru', -12.02, -77.11],
  ['SIN', 'Singapore', 'Singapore', 1.36, 103.99],
  ['BKK', 'Bangkok', 'Thailand', 13.69, 100.75],
  ['HKT', 'Phuket', 'Thailand', 8.11, 98.31],
  ['KUL', 'Kuala Lumpur', 'Malaysia', 2.75, 101.71],
  ['DPS', 'Bali', 'Indonesia', -8.75, 115.17],
  ['MLE', 'Malé', 'Maldives', 4.19, 73.53],
  ['DEL', 'Delhi', 'India', 28.56, 77.1],
  ['BOM', 'Mumbai', 'India', 19.09, 72.87],
  ['MAA', 'Chennai', 'India', 12.99, 80.17],
  ['HND', 'Tokyo', 'Japan', 35.55, 139.78],
  ['NRT', 'Tokyo Narita', 'Japan', 35.77, 140.39],
  ['KIX', 'Osaka', 'Japan', 34.43, 135.24],
  ['ICN', 'Seoul', 'South Korea', 37.46, 126.44],
  ['HKG', 'Hong Kong', 'Hong Kong', 22.31, 113.91],
  ['PVG', 'Shanghai', 'China', 31.14, 121.81],
  ['SYD', 'Sydney', 'Australia', -33.95, 151.18],
  ['MEL', 'Melbourne', 'Australia', -37.67, 144.84],
  ['AKL', 'Auckland', 'New Zealand', -37.01, 174.79],
  ['JNB', 'Johannesburg', 'South Africa', -26.14, 28.25],
  ['CPT', 'Cape Town', 'South Africa', -33.97, 18.6],
  ['CAI', 'Cairo', 'Egypt', 30.12, 31.41],
  ['NBO', 'Nairobi', 'Kenya', -1.32, 36.93],
  ['RAK', 'Marrakesh', 'Morocco', 31.61, -8.04],
  ['KEF', 'Reykjavík', 'Iceland', 63.99, -22.62],
];

export const AIRPORTS = RAW.map(([iata, city, country, lat, lon]) => ({ iata, city, country, lat, lon }));

const BY_CODE = new Map(AIRPORTS.map((a) => [a.iata, a]));

export function airport(code) {
  return BY_CODE.get(String(code || '').toUpperCase()) || null;
}

const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function searchAirports(q, limit = 8) {
  const s = fold(q).trim();
  if (!s) return AIRPORTS.slice(0, limit);
  const scored = [];
  for (const a of AIRPORTS) {
    const code = a.iata.toLowerCase();
    const city = fold(a.city);
    let score = -1;
    if (code === s) score = 100;
    else if (city.startsWith(s)) score = 80;
    else if (code.startsWith(s)) score = 70;
    else if (city.includes(s)) score = 50;
    else if (fold(a.country).includes(s)) score = 30;
    if (score >= 0) scored.push([score, a]);
  }
  return scored.sort((x, y) => y[0] - x[0]).slice(0, limit).map(([, a]) => a);
}

// Great-circle distance in km.
export function distanceKm(a, b) {
  if (!a || !b) return null;
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}
