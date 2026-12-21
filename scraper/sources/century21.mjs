import { CRITERIA, POSTCODES } from '../config.mjs';
import { slug, normEpc } from '../lib.mjs';

const API = 'https://api.prd.cloud.century21.be/api/v2/properties';

export default async function century21({ http, log }) {
  const pcs = Object.keys(POSTCODES);
  const out = [];
  // The API takes an Elasticsearch-style filter, base64 encoded. Query postcodes in chunks.
  for (let i = 0; i < pcs.length; i += 20) {
    const chunk = pcs.slice(i, i + 20);
    const filter = {
      bool: {
        filter: {
          bool: {
            must: [
              { bool: { should: chunk.map((p) => ({ match: { 'address.postalCode': p } })) } },
              { match: { listingType: 'FOR_SALE' } },
            ],
          },
        },
      },
    };
    const f = encodeURIComponent(Buffer.from(JSON.stringify(filter)).toString('base64'));
    for (let page = 1; page <= 10; page++) {
      const j = await http.json(`${API}?filter=${f}&pageSize=100&page=${page}&sort=-creationDate`, {
        headers: { Origin: 'https://www.century21.be', Referer: 'https://www.century21.be/' },
      });
      for (const p of j.data || []) {
        if (!['HOUSE', 'APARTMENT'].includes(p.type) || p.status !== 'AVAILABLE') continue;
        const price = p.price?.amount;
        if (!price || price > CRITERIA.maxPrice) continue;
        const type = p.type === 'HOUSE' ? 'house' : 'apartment';
        const a = p.address || {};
        const s = p.surface || {};
        out.push({
          source: 'century21',
          sourceId: p.id,
          type,
          subtype: (p.subType || '').toLowerCase(),
          street: a.street,
          number: a.number,
          postcode: a.postalCode,
          town: a.city,
          lat: p.location?.latitude,
          lng: p.location?.longitude,
          price,
          bedrooms: p.rooms?.numberOfBedrooms ?? null,
          living: s.habitableSurfaceArea?.value || null,
          plot: s.totalSurfaceArea?.value || null,
          garden: s.surfaceAreaGarden?.value || null,
          hasGarden: p.amenities?.garden ?? null,
          epc: normEpc(p.energySpecifications?.energyLabel),
          epcKwh: p.energySpecifications?.energyScore?.value ?? null,
          year: p.yearOfConstruction ? +p.yearOfConstruction : null,
          facades: p.numberOfFacades || null,
          isNew: p.condition === 'NEW',
          renovated: p.condition === 'RENOVATED' || null,
          photo: null,
          agency: 'Century 21',
          url: `https://www.century21.be/nl/pand/te-koop/${type === 'house' ? 'huis' : 'appartement'}/${slug(a.city)}/${p.id}`,
        });
      }
      if ((j._meta?.pageCount || 1) <= page) break;
    }
  }
  log(`century21: ${out.length} results under the price cap`);
  return out;
}
