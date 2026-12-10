// IATA airline codes -> display names (GDS responses carry codes only).
export const CARRIERS = {
  AA: 'American Airlines', AC: 'Air Canada', AF: 'Air France', AI: 'Air India', AM: 'Aeroméxico', AS: 'Alaska Airlines',
  AY: 'Finnair', AZ: 'ITA Airways', B6: 'JetBlue', BA: 'British Airways', BR: 'EVA Air', CA: 'Air China',
  CI: 'China Airlines', CX: 'Cathay Pacific', CZ: 'China Southern', DL: 'Delta Air Lines', EI: 'Aer Lingus',
  EK: 'Emirates', ET: 'Ethiopian Airlines', EY: 'Etihad Airways', FI: 'Icelandair', FJ: 'Fiji Airways',
  FZ: 'flydubai', G3: 'GOL', GA: 'Garuda Indonesia', GF: 'Gulf Air', HA: 'Hawaiian Airlines', IB: 'Iberia',
  JL: 'Japan Airlines', KE: 'Korean Air', KL: 'KLM', KQ: 'Kenya Airways', LA: 'LATAM', LH: 'Lufthansa',
  LO: 'LOT Polish Airlines', LX: 'SWISS', MH: 'Malaysia Airlines', MS: 'EgyptAir', MU: 'China Eastern',
  NH: 'ANA', NZ: 'Air New Zealand', OS: 'Austrian Airlines', OZ: 'Asiana Airlines', PR: 'Philippine Airlines',
  QF: 'Qantas', QR: 'Qatar Airways', RJ: 'Royal Jordanian', SA: 'South African Airways', SK: 'SAS',
  SN: 'Brussels Airlines', SQ: 'Singapore Airlines', SV: 'Saudia', TG: 'Thai Airways', TK: 'Turkish Airlines',
  TP: 'TAP Air Portugal', UA: 'United Airlines', UL: 'SriLankan Airlines', UX: 'Air Europa', VA: 'Virgin Australia',
  VN: 'Vietnam Airlines', VS: 'Virgin Atlantic', WN: 'Southwest Airlines', WY: 'Oman Air', '6E': 'IndiGo',
  ZZ: 'Duffel Airways',
};

export const carrierName = (code) => CARRIERS[String(code || '').toUpperCase()] || (code ? `Airline ${code}` : 'Airline');
