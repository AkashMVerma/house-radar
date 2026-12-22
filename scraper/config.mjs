// Search settings for House Radar. Edit these and the next run picks them up.

export const CRITERIA = {
  maxPrice: 480000,
  minPrice: 50000,
  minBedrooms: 2,
  epcLabels: ['A++', 'A+', 'A', 'B', 'C'], // also accepts energy score <= maxEpcKwh when no label
  maxEpcKwh: 300,
  maxBuildYear: 2024, // "not younger than 2 years": built 2024 or earlier
  minBuildYear: 1970, // older is too old for you, unless renovated (renovation year >= minRenovationYear,
  minRenovationYear: 2015, //   or listed as just renovated / as new). Listings with no build year are kept.
  maxStationKm: 10, // straight-line km to the nearest served train station
  houseNeedsGarden: true, // houses need a garden (any size); apartments don't
  minHousePlot: 250, // if a house's garden flag is unknown, a plot this big counts as having one
};

// Two collections, each with its own area. A listing goes into every collection whose area it is in;
// all other criteria (price, EPC, bedrooms, garden, station...) are the same for both.
//
// "Direction Mol": Leuven towards Diest, not further. Kept: within maxKm of Leuven AND bearing between
// minBearing and maxBearing (0 = north, 90 = east), or anything within nearKm of Leuven,
// or anything inside one of the extraAreas circles (places outside that wedge you asked for).
// excludePostcodes apply to this collection only.
export const AREA = {
  center: [50.8798, 4.7005], // Leuven station
  maxKm: 32, // up to Diest: Diest centre is ~28 km from Leuven station, its outskirts (e.g. Barenbergseweg) ~31.5 km
  nearKm: 6,
  minBearing: -15,
  maxBearing: 100,
  extraAreas: [
    { name: 'Boutersem', center: [50.836, 4.836], km: 4 }, // Vertrijk station; covers Boutersem's villages
  ],
  excludePostcodes: ['3360', '3320', '3800', '3803', '3806', '3300', '3400', '3401', '3404', '3350', '2440', '2400', '2250', '2450', '2490', '2200', '2460', '3580', '3583', '3560'] /* Bierbeek, Hoegaarden (they touch the Boutersem circle), Sint-Truiden, Tienen, Landen, Linter, + Geel, Mol, Olen, Meerhout, Balen, Herentals, Kasterlee, Beringen, Paal, Lummen */,
};

// "Near Leuven": anywhere within about 40 minutes by e-bike from the Grote Markt, in any direction.
// 40 min at 20 km/h is ~13.3 km of road; roads wind ~25% more than a straight line, so ~10.7 km as the crow flies.
export const NEAR_LEUVEN = {
  center: [50.8789, 4.7010], // Grote Markt
  bikeKmh: 20, // e-bike (16 for a normal bike)
  detour: 1.25,
  maxMinutes: 40,
};
NEAR_LEUVEN.maxKm = (NEAR_LEUVEN.bikeKmh * NEAR_LEUVEN.maxMinutes) / 60 / NEAR_LEUVEN.detour;

export const COLLECTIONS = { mol: 'Direction Mol', leuven: 'Near Leuven' };

// Postcodes in the search area, with a town name (used for Immoweb, Century 21 and Realo).
export const POSTCODES = {
  '3000': 'leuven', '3001': 'heverlee', '3010': 'kessel-lo', '3012': 'wilsele', '3018': 'wijgmaal',
  '3020': 'herent', '3110': 'rotselaar', '3111': 'wezemaal', '3118': 'werchter', '3120': 'tremelo',
  '3128': 'baal', '3130': 'begijnendijk', '3200': 'aarschot', '3201': 'langdorp', '3202': 'rillaar',
  '3210': 'lubbeek', '3211': 'binkom', '3212': 'pellenberg', '3220': 'holsbeek', '3221': 'nieuwrode',
  '3270': 'scherpenheuvel', '3271': 'zichem', '3272': 'testelt', '3290': 'diest', '3293': 'kaggevinne',
  '3294': 'molenstede', '3380': 'glabbeek', '3381': 'kapellen', '3384': 'attenrode', '3390': 'tielt-winge',
  '3391': 'meensel-kiezegem', '3460': 'bekkevoort', '3461': 'molenbeek-wersbeek', '3470': 'kortenaken',
  '3471': 'hoeleden', '3472': 'kersbeek-miskom', '3473': 'waanrode', '2220': 'heist-op-den-berg',
  '2221': 'booischot', '2222': 'itegem', '2223': 'schriek', '2230': 'herselt', '2235': 'hulshout',
  '2260': 'westerlo', '2270': 'herenthout', '2430': 'laakdal', '2431': 'veerle', '3545': 'halen',
  '3450': 'geetbets', '3370': 'boutersem',
  // Near Leuven (other directions)
  '3040': 'huldenberg', '3050': 'oud-heverlee', '3051': 'sint-joris-weert', '3052': 'blanden', '3053': 'haasrode',
  '3054': 'vaalbeek', '3060': 'bertem', '3061': 'leefdaal', '3070': 'kortenberg', '3071': 'erps-kwerps',
  '3078': 'everberg', '3150': 'haacht', '3360': 'bierbeek', '3080': 'tervuren', '1910': 'kampenhout',
  '1320': 'beauvechain', '1390': 'grez-doiceau',
};

export const IMMOSCOOP_MUNICIPALITIES = [
  'LEUVEN', 'HERENT', 'ROTSELAAR', 'TREMELO', 'BEGIJNENDIJK', 'AARSCHOT', 'LUBBEEK', 'HOLSBEEK',
  'SCHERPENHEUVEL_ZICHEM', 'DIEST', 'GLABBEEK', 'TIELT_WINGE', 'BEKKEVOORT', 'KORTENAKEN',
  'HEIST_OP_DEN_BERG', 'HERSELT', 'HULSHOUT', 'WESTERLO', 'HERENTHOUT', 'LAAKDAL', 'HALEN',
  'GEETBETS', 'BOUTERSEM',
  'BIERBEEK', 'OUD_HEVERLEE', 'BERTEM', 'KORTENBERG', 'HULDENBERG', 'HAACHT', 'KAMPENHOUT', 'TERVUREN',
];

export const ZIMMO_PROVINCES = ['vlaams-brabant', 'antwerpen', 'limburg'];

// ERA's own municipality ids (only these are known; ERA listings also show up on the portals).
export const ERA_MUNICIPALITIES = [163, 464, 378, 394, 596, 373, 488, 285, 649, 610, 202, 348, 203];

// Each source can be switched off here.
export const SOURCES = {
  immoweb: true,
  zimmo: false, // refuses automated requests (403), from GitHub and from the Mac
  immoscoop: true,
  realo: false, // same: returns no results to automated requests
  century21: true,
  heylen: true,
  era: true,
  janstas: true,
  marnix: true,
  covas: true,
  homies: true,
  bondimmo: true, // formerly Verimass
  weinvest: true,
  immolivit: true,
  ardes: true,
  // Immo 3000 is left out: its listings only load through an API that needs the site's private key.
};
