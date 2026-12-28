// The sight that stands for each place, by its Wikipedia article title. The photo comes from that
// article and is labelled with its name, so what you see is always in the place you're looking at.
export const LANDMARKS = {
  CMB: 'Lotus Tower', DXB: 'Burj Khalifa', AUH: 'Sheikh Zayed Grand Mosque', DOH: 'Museum of Islamic Art, Doha',
  LHR: 'Tower Bridge', CDG: 'Eiffel Tower', AMS: 'Rijksmuseum', FRA: 'Römer', MUC: 'Nymphenburg Palace', ZRH: 'Grossmünster',
  FCO: 'Colosseum', MXP: 'Milan Cathedral', MAD: 'Royal Palace of Madrid', BCN: 'Sagrada Família', LIS: 'Belém Tower',
  IST: 'Hagia Sophia', ATH: 'Parthenon', JFK: 'Statue of Liberty', EWR: 'Cathedral Basilica of the Sacred Heart (Newark, New Jersey)',
  LAX: 'Griffith Observatory', SFO: 'Golden Gate Bridge', MIA: 'Vizcaya Museum and Gardens', FLL: 'Bonnet House', ORD: 'Cloud Gate',
  ATL: 'Piedmont Park', DFW: 'Reunion Tower', SEA: 'Space Needle', BOS: 'Acorn Street, Boston', LAS: 'Las Vegas Strip', HNL: 'Diamond Head, Hawaii',
  YYZ: 'CN Tower', IAD: 'Lincoln Memorial', BWI: 'Inner Harbor', PHL: 'Independence Hall', CLT: 'Bank of America Stadium', IAH: 'Space Center Houston',
  DEN: 'Red Rocks Amphitheatre', DTW: 'Detroit Institute of Arts', MSP: 'Stone Arch Bridge (Minneapolis)', YUL: 'Notre-Dame Basilica (Montreal)',
  YYC: 'Calgary Tower', MAN: 'John Rylands Library', EDI: 'Edinburgh Castle', DUB: "Ha'penny Bridge", YVR: 'Stanley Park',
  CUN: 'El Rey archaeological site', MEX: 'Palacio de Bellas Artes', GRU: 'São Paulo Museum of Art', EZE: 'Obelisco de Buenos Aires',
  BOG: 'Monserrate', LIM: 'Cathedral Basilica of Lima', SIN: 'Marina Bay Sands', BKK: 'Wat Arun', HKT: 'The Big Buddha (Phuket)', KUL: 'Petronas Towers',
  DPS: 'Tanah Lot', MLE: 'Malé Friday Mosque', DEL: 'India Gate', BOM: 'Gateway of India', MAA: 'Kapaleeshwarar Temple', HND: 'Sensō-ji',
  KIX: 'Osaka Castle', ICN: 'Gyeongbokgung', HKG: 'Victoria Harbour', PVG: 'Oriental Pearl Tower', SYD: 'Sydney Opera House',
  MEL: 'Flinders Street railway station', AKL: 'Sky Tower (Auckland)', JNB: 'Constitution Hill, Johannesburg', CPT: 'Table Mountain', CAI: 'Giza pyramid complex',
  NBO: 'Nairobi National Park', RAK: 'Koutoubia Mosque', KEF: 'Hallgrímskirkja',
};
// Lead images that aren't a photo of one place.
export const NOT_A_PHOTO = /montage|collage|\bmap\b|_map|flag[_ ]of|coat[_ ]of|logo|seal[_ ]of|locator|\.svg$/i;
