// What Mr Wing suggests when someone names a mood instead of a place. Hand-picked, no prices or rankings.
const WHY = {
  MLE: 'Lagoons and coral reefs', DPS: 'Temples, rice terraces and surf', HKT: 'Bays and island boat trips', HNL: 'Volcanic coast and Waikiki', CUN: 'Caribbean sand and Maya ruins', MIA: 'Beach days and Art Deco streets',
  CMB: 'Tea country, elephants and coast', BKK: 'Street food and river temples', BCN: 'Gaudí, tapas and the sea', FCO: 'Ancient Rome and long lunches', MEX: 'Markets, tacos and murals', SIN: 'Hawker food and garden towers', HND: 'Sushi counters and old Asakusa',
  ATH: 'The Acropolis above the city', CAI: 'The pyramids of Giza', IST: 'Mosques and bazaars on the Bosphorus', KIX: 'Osaka food, with Kyoto close by', LIM: 'Ceviche, and the way to Machu Picchu', RAK: 'Souks and courtyard riads',
  KEF: 'Waterfalls, and northern lights in winter', AKL: 'Harbour islands and green hills', CPT: 'Table Mountain and vineyards', NBO: 'A national park beside the city', JNB: 'The gateway to safari country', YVR: 'Mountains right behind the sea', DEN: 'The door to the Rockies', ZRH: 'Lakes, with the Alps close by',
  JFK: 'Broadway and the skyline', LAS: 'Shows and desert canyons', CDG: 'Art, cafés and the Seine', LIS: 'Trams, tiles and custard tarts', SYD: 'Harbour ferries and Bondi', LAX: 'Studios, theme parks and beaches', DXB: 'Desert, malls and Burj Khalifa', LHR: 'Museums, theatre and markets',
};
const MOODS = [
  [/\b(beach(es)?|sea|sun|sunny|warm|hot|tropical|island|snorkel\w*|dive|diving)\b/, 'For sun and sea, I’d look at these.', ['MLE', 'DPS', 'CUN', 'HKT', 'HNL']],
  [/\b(food|foodie|eat|eating|restaurants?|cuisine)\b/, 'For a trip built around eating, try these.', ['BKK', 'HND', 'FCO', 'MEX', 'SIN']],
  [/\b(history|historic|culture|cultural|ancient|temples?|museums?|architecture)\b/, 'For history and culture, these stand out.', ['FCO', 'CAI', 'ATH', 'IST', 'KIX']],
  [/\b(safari|wildlife|animals?|elephants?)\b/, 'For wildlife, start with these.', ['NBO', 'CMB', 'JNB', 'CPT']],
  [/\b(nature|hik(e|ing)|mountains?|outdoors?|adventure|scenery|waterfalls?|northern lights)\b/, 'For big scenery, look at these.', ['KEF', 'CPT', 'AKL', 'YVR', 'DEN']],
  [/\b(ski(ing)?|snow)\b/, 'For snow and mountains, these are good gateways.', ['ZRH', 'DEN', 'YVR']],
  [/\b(romantic|honeymoon|anniversary|couples?)\b/, 'For the two of you, how about these?', ['CDG', 'MLE', 'LIS', 'DPS', 'FCO']],
  [/\b(family|kids?|children)\b.*\b(trip|holiday|vacation|go|somewhere|ideas?)\b/, 'With the family along, these have plenty to do.', ['LAX', 'SIN', 'SYD', 'LHR']],
  [/\b(nightlife|party|shows?|clubs?|city break)\b/, 'For a lively city, try these.', ['JFK', 'BCN', 'LAS', 'BKK']],
  [/\b(shopping|luxury)\b/, 'For shopping and comfort, look at these.', ['DXB', 'SIN', 'JFK', 'CDG']],
];
export const whyGo = (code) => WHY[code] || '';
export function suggestFor(text, { not = [] } = {}) {
  const l = String(text).toLowerCase();
  const hit = MOODS.find(([re]) => re.test(l));
  if (!hit) return null;
  return { say: hit[1], places: hit[2].filter((c) => !not.includes(c)).slice(0, 4).map((code) => ({ code, why: WHY[code] })) };
}
