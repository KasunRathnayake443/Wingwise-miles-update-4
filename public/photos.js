// Real photography of people and places, under the Unsplash License
// (free for commercial use; we credit every photographer anyway).
// Images load directly from images.unsplash.com in the visitor's browser.

const U = (id, w = 1200) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=72`;
const credit = (name) => ({ name, url: 'https://unsplash.com/?utm_source=wingwise&utm_medium=referral' });

// Shown inside the hero window, one after another.
export const WINDOW_PHOTOS = [
  { code: 'KIX', name: 'Kyoto', where: 'Japan', src: U('photo-1586434722766-b46308f072ed', 2000), alt: 'Two women in kimono walking along a Kyoto street', credit: credit('Damian Hutter') },
  { code: 'CMB', name: 'Ella', where: 'Sri Lanka', src: U('photo-1566296314736-6eaac1ca0cb9', 2000), alt: 'A blue train crossing the Nine Arches Bridge in Ella', credit: credit('Hendrik Cornelissen') },
  { code: 'MLE', name: 'Maldives', where: 'Noonu Atoll', src: U('photo-1514282401047-d79a71a590e8', 2000), alt: 'Overwater villas linked by winding walkways above a turquoise lagoon', credit: credit('Ishan @seefromthesky') },
  { code: 'DPS', name: 'Bali', where: 'Indonesia', src: U('photo-1542897644-e04428948020', 2000), alt: 'Women in traditional dress carrying offerings on their heads', credit: credit('Ruben Hutabarat') },
  { code: 'DEL', name: 'India', where: 'Holi, every March', src: U('photo-1603228254119-e6a4d095dc59', 2000), alt: 'A crowd throwing coloured powder into the air during Holi', credit: credit('John Thomas') },
  { code: 'KEF', name: 'Iceland', where: 'Under the northern lights', src: U('photo-1537136102161-ea2262437412', 2000), alt: 'A person standing under the northern lights', credit: credit('Jonatan Pie') },
];

// "Everyone has a reason to go": one tile per reason. The first tile is the large one.
export const REASONS = [
  { reason: 'To celebrate', line: 'Holi in India, every March', code: 'DEL', src: U('photo-1774160481090-42d8c33f0c9f'), alt: 'A crowd celebrating Holi with coloured powder', credit: credit('Dibakar Roy') },
  { reason: 'To be together', line: 'Plan one trip for the whole group', adults: 4, src: U('photo-1529156069898-49953e39b3ac', 800), alt: 'Friends sitting on a wall with their arms around each other', credit: credit('Duy Pham') },
  { reason: 'To taste', line: 'The souks of Marrakesh', code: 'RAK', src: U('photo-1570135460237-510ca82c6781', 800), alt: 'People shopping at a busy market stall', credit: credit('Alex Azabache') },
  { reason: 'To slow down', line: 'A lagoon in the Maldives', code: 'MLE', src: U('photo-1595184979141-090792f6b578', 800), alt: 'Overwater villas arranged in a circle on a turquoise lagoon', credit: credit('Hawk Hassaan') },
  { reason: 'To wonder', line: 'Northern lights in Iceland', code: 'KEF', src: U('photo-1549138144-42ff3cdd2bf8', 800), alt: 'A person standing beneath green aurora lights', credit: credit('Jonatan Pie') },
  { reason: 'To honour', line: 'Temple ceremonies in Bali', code: 'DPS', src: U('photo-1542897643-cfccd88c7127', 800), alt: 'A procession of people in traditional dress on a street in Bali', credit: credit('Ruben Hutabarat') },
  { reason: 'To remember', line: 'Día de Muertos in Mexico', code: 'MEX', src: U('photo-1729798601654-b84b150dc9fe', 800), alt: 'Families gathered around candles at night', credit: credit('Caleb Hernandez Belmonte') },
  { reason: 'To wander', line: 'Lisbon’s yellow trams', code: 'LIS', src: U('photo-1585208798174-6cedd86e019a', 800), alt: 'A yellow tram on a street lined with historic buildings in Lisbon', credit: credit('Aayush Gupta') },
  { reason: 'To learn', line: 'Pagodas and tea houses of Kyoto', code: 'KIX', src: U('photo-1712009566080-6aa22fafc89b', 800), alt: 'A group of women in kimono in front of a pagoda', credit: credit('Elena Di Lecce') },
];

// Cards on the phone home page, in a mix of regions. The price shown is for flights to `code`.
const pick = (list, code) => list.find((p) => p.code === code);
export const POPULAR = [
  { ...pick(WINDOW_PHOTOS, 'DPS'), name: 'Bali', where: 'Indonesia' },
  { ...pick(WINDOW_PHOTOS, 'MLE'), name: 'Maldives', where: 'Lagoon villas' },
  { ...pick(REASONS, 'LIS'), name: 'Lisbon', where: 'Portugal' },
  { ...pick(WINDOW_PHOTOS, 'KIX'), name: 'Kyoto', where: 'Fly to Osaka' },
  { ...pick(WINDOW_PHOTOS, 'CMB'), name: 'Sri Lanka', where: 'Fly to Colombo' },
  { ...pick(WINDOW_PHOTOS, 'KEF'), name: 'Iceland', where: 'Northern lights' },
];

// Best photo for a destination airport, if we have one.
export function photoFor(code) {
  return WINDOW_PHOTOS.find((p) => p.code === code) || REASONS.find((p) => p.code === code) || null;
}
