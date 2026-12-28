// Airline alliances and bank-points transfer partners.
// Facts, not estimates: each table names its source and the date it was checked.
// Used by the browser and by the server (Node imports this same file).

export const ALLIANCE_SOURCE = {
  checked: '2026-12-22',
  note: 'Membership as of December 2026: ITA Airways joined Star Alliance on 1 April 2026; Hawaiian Airlines joined oneworld in April 2026; Asiana left Star Alliance on 16 December 2026 on merging into Korean Air.',
  links: ['https://www.staralliance.com', 'https://www.oneworld.com', 'https://www.skyteam.com'],
};

// IATA airline code -> alliance
export const ALLIANCE_OF = {
  // Star Alliance
  A3: 'star', AC: 'star', CA: 'star', AI: 'star', NZ: 'star', NH: 'star', OS: 'star', AV: 'star', SN: 'star', CM: 'star',
  OU: 'star', MS: 'star', ET: 'star', BR: 'star', AZ: 'star', LO: 'star', LH: 'star', ZH: 'star', SQ: 'star', SA: 'star',
  LX: 'star', TP: 'star', TG: 'star', TK: 'star', UA: 'star',
  // oneworld
  AS: 'oneworld', AA: 'oneworld', BA: 'oneworld', CX: 'oneworld', FJ: 'oneworld', AY: 'oneworld', HA: 'oneworld', IB: 'oneworld',
  JL: 'oneworld', MH: 'oneworld', WY: 'oneworld', QF: 'oneworld', QR: 'oneworld', AT: 'oneworld', RJ: 'oneworld', UL: 'oneworld',
  // SkyTeam
  AR: 'skyteam', AM: 'skyteam', UX: 'skyteam', AF: 'skyteam', CI: 'skyteam', MU: 'skyteam', DL: 'skyteam', GA: 'skyteam',
  KQ: 'skyteam', KL: 'skyteam', KE: 'skyteam', ME: 'skyteam', SK: 'skyteam', SV: 'skyteam', RO: 'skyteam', VN: 'skyteam',
  VS: 'skyteam', MF: 'skyteam',
};
export const ALLIANCE_NAME = { star: 'Star Alliance', oneworld: 'oneworld', skyteam: 'SkyTeam', none: 'No alliance' };
export const allianceOf = (code) => ALLIANCE_OF[String(code || '').toUpperCase()] || 'none';

// Mileage programme (Seats.aero source code) -> alliance of the airline that runs it
export const PROGRAM_ALLIANCE = {
  aeroplan: 'star', united: 'star', lufthansa: 'star', singapore: 'star', turkish: 'star', ethiopian: 'star', connectmiles: 'star', lifemiles: 'star',
  american: 'oneworld', alaska: 'oneworld', qantas: 'oneworld', qatar: 'oneworld', finnair: 'oneworld', british: 'oneworld', cathay: 'oneworld',
  delta: 'skyteam', flyingblue: 'skyteam', virginatlantic: 'skyteam', eurobonus: 'skyteam', aeromexico: 'skyteam', saudia: 'skyteam',
  emirates: 'none', etihad: 'none', jetblue: 'none', velocity: 'none', smiles: 'none', azul: 'none',
};

// Avios: one currency shared by seven airlines. Balances move between their programmes at 1:1,
// so together they count as one pot. Not an alliance: Aer Lingus, Vueling and Loganair are in none.
export const AVIOS = { british: 'British Airways Club', qatar: 'Qatar Privilege Club', finnair: 'Finnair Plus', iberia: 'Iberia Club', aerlingus: 'Aer Lingus AerClub', vueling: 'Vueling Club', loganair: 'Loganair Loyalty' };
export const AVIOS_AIRLINES = new Set(['BA', 'QR', 'AY', 'IB', 'EI', 'VY', 'LM']);
export const isAvios = (program) => Object.hasOwn(AVIOS, String(program || ''));
export const AVIOS_SOURCE = {
  checked: '2026-12-27',
  members: 'https://mediacentre.britishairways.com/news/11022026/british-airways-announces-the-latest-release-of-avios-only-flights-to-two-of-europes-summer-holiday-hotspots',
  rules: 'https://frequentmiler.com/avios-complete-guide-british-airways-qatar-iberia-aer-lingus-finnair/',
};
// Filter keys: an alliance, or the Avios airlines.
export const GROUP_NAME = { star: 'Star Alliance', oneworld: 'oneworld', skyteam: 'SkyTeam', avios: 'Avios' };
export const inGroup = (code, key) => (key === 'avios' ? AVIOS_AIRLINES.has(String(code || '').toUpperCase()) : allianceOf(code) === key);

export const TRANSFER_SOURCE = {
  name: 'NerdWallet, credit card transfer partners table',
  url: 'https://www.nerdwallet.com/article/travel/looking-to-transfer-credit-card-points-target-these-partners',
  updated: '2026-11-18',
  note: 'Ratios are bank points to airline miles (1:0.8 means 1,000 points become 800 miles). Banks change partners and run bonuses; check the bank before moving points, as transfers cannot be undone.',
};
export const BANKS = { chase: 'Chase Ultimate Rewards', amex: 'Amex Membership Rewards', capitalone: 'Capital One Miles', citi: 'Citi ThankYou Points', bilt: 'Bilt Rewards' };

// programme -> { bank: [bankPoints, airlineMiles] }, from the table above (US cardholders)
export const TRANSFERS = {
  aeromexico: { amex: [1, 1.6], capitalone: [1, 1] },
  aeroplan: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], bilt: [1, 1] },
  american: { citi: [1, 1] },
  alaska: { bilt: [1, 1] },
  lifemiles: { amex: [1, 1], capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
  british: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], bilt: [1, 1] },
  cathay: { chase: [1, 1], amex: [1, 0.8], capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
  connectmiles: { capitalone: [2, 1.5], citi: [1, 1] },
  delta: { amex: [1, 1] },
  emirates: { amex: [1, 0.8], capitalone: [2, 1.5], citi: [1, 0.8], bilt: [1, 1] },
  etihad: { capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
  finnair: { capitalone: [1, 1] },
  flyingblue: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
  jetblue: { chase: [1, 1], amex: [1, 0.8], capitalone: [5, 3], citi: [1, 1], bilt: [1, 1] },
  qantas: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], citi: [1, 1] },
  qatar: { amex: [1, 1], capitalone: [1, 1], citi: [1, 1] },
  singapore: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], citi: [1, 1] },
  turkish: { capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
  united: { chase: [1, 1], bilt: [1, 1] },
  virginatlantic: { chase: [1, 1], amex: [1, 1], capitalone: [1, 1], citi: [1, 1], bilt: [1, 1] },
};

// Every bank that can reach `program`: { bank: { rate, via } }. An Avios programme can also be
// reached through another one (Citi has no British Airways link, but does have Qatar).
export function bankRoutes(program) {
  const out = {};
  for (const [bank, rate] of Object.entries(TRANSFERS[program] || {})) out[bank] = { rate, via: null };
  if (isAvios(program)) {
    for (const other of Object.keys(AVIOS)) {
      for (const [bank, rate] of Object.entries(TRANSFERS[other] || {})) out[bank] ||= { rate, via: other };
    }
  }
  return out;
}

// Bank points needed to get `miles` into `program` through each bank (rounded up to whole 1,000s, the usual transfer step).
export function transferOptions(program, miles) {
  if (!Number.isFinite(miles)) return [];
  return Object.entries(bankRoutes(program))
    .map(([bank, { rate: [pts, mi], via }]) => ({ bank, via, name: BANKS[bank], ratio: `${pts}:${mi}`, points: Math.ceil((miles * pts) / mi / 1000) * 1000 }))
    .sort((a, b) => a.points - b.points || Boolean(a.via) - Boolean(b.via));
}
