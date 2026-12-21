import { CRITERIA, POSTCODES } from '../config.mjs';
import { pool, slug, geoInfo, normEpc } from '../lib.mjs';

const BASE = 'https://www.immoweb.be';
const TYPES = { house: 'huis', apartment: 'appartement' };

export default async function immoweb({ http, cache, log }) {
  const out = [];
  const pcs = Object.keys(POSTCODES).join(',');
  for (const [type, nl] of Object.entries(TYPES)) {
    const q = `countries=BE&maxPrice=${CRITERIA.maxPrice}&minBedroomCount=${CRITERIA.minBedrooms}&postalCodes=${pcs}&orderBy=newest`;
    for (let page = 1; page <= 20; page++) {
      const j = await http.json(`${BASE}/nl/search-results/${nl}/te-koop?${q}&page=${page}`);
      const rows = j.results || [];
      if (!rows.length) break;
      for (const r of rows) {
        const p = r.property || {};
        const loc = p.location || {};
        const flags = (r.flags && r.flags.secondary) || [];
        if (r.cluster && r.cluster.projectInfo) continue; // projects = new builds
        if (flags.includes('new_real_estate_project') || flags.includes('life_annuity')) continue;
        out.push({
          source: 'immoweb',
          sourceId: String(r.id),
          type,
          subtype: (p.subtype || '').toLowerCase(),
          street: loc.street,
          number: loc.number,
          postcode: loc.postalCode,
          town: loc.locality,
          lat: loc.latitude,
          lng: loc.longitude,
          price: r.transaction?.sale?.price ?? (typeof r.price === 'object' ? r.price?.mainValue : r.price),
          bedrooms: p.bedroomCount,
          living: p.netHabitableSurface,
          plot: p.landSurface,
          epc: normEpc(r.transaction?.certificate),
          isNew: flags.includes('new_construction'),
          underOption: ['under_option', 'sold', 'under_compromise'].includes(r.flags?.main),
          photo: r.media?.pictures?.[0]?.mediumUrl || null,
          agency: r.customerName || null,
          url: `${BASE}/nl/zoekertje/${nl}/te-koop/${slug(loc.locality)}/${loc.postalCode}/${r.id}`,
        });
      }
      if (rows.length < 30) break;
    }
  }
  log(`immoweb: ${out.length} search results`);

  // Details (year, garden, condition) only for listings that can still pass and are not cached.
  const need = out.filter((l) => {
    if (cache[l.sourceId]) return false;
    if (l.isNew || !l.price || l.price > CRITERIA.maxPrice) return false;
    if (l.epc && !CRITERIA.epcLabels.includes(l.epc)) return false;
    if (l.lat != null && !geoInfo(l.lat, l.lng).inArea) return false;
    return true;
  });
  log(`immoweb: fetching ${need.length} detail pages`);
  await pool(need, 3, async (l) => {
    const h = await http.text(`${BASE}/nl/zoekertje/x/te-koop/x/0000/${l.sourceId}`);
    const m = h.match(/window\.classified = (\{.*?\});\s*\n/s);
    if (!m) return;
    const c = JSON.parse(m[1]);
    const pr = c.property || {};
    const b = pr.building || {};
    const cert = c.transaction?.certificates || {};
    cache[l.sourceId] = {
      year: b.constructionYear || null,
      condition: b.condition || null,
      renovated: ['JUST_RENOVATED', 'AS_NEW'].includes(b.condition) || null,
      facades: b.facadeCount || null,
      garden: pr.gardenSurface || null,
      hasGarden: pr.hasGarden ?? null,
      epcKwh: cert.primaryEnergyConsumptionPerSqm || null,
      epc: normEpc(cert.epcScore) || null,
      isNew: !!c.flags?.isNewlyBuilt,
    };
  });

  return out.map((l) => {
    const d = cache[l.sourceId] || {};
    return { ...l, ...stripNull(d), epc: d.epc || l.epc, isNew: l.isNew || !!d.isNew };
  });
}

function stripNull(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
}
