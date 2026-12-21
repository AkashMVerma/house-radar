import { CRITERIA, ERA_MUNICIPALITIES } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';

const BASE = 'https://www.era.be';

export default async function era({ http, parse, cache, log }) {
  const found = new Map();
  for (const m of ERA_MUNICIPALITIES) {
    for (let off = 0; off < 36 * 6; off += 36) {
      const u = `${BASE}/nl/jsonapi/index/property_index?sort=broker--field_start_date&pager%5Boffset%5D=${off}&filter%5Bsale_or_rent%5D=sale&filter%5Bprice%5D=%28min%3A%3Bmax%3A${CRITERIA.maxPrice}%29&filter%5Blocation%5D%5Bmunicipalities%5D=${m}&pager%5Blimit%5D=36`;
      const j = await http.json(u, { headers: { Accept: 'application/vnd.api+json' } });
      for (const d of j.data || []) {
        const doc = parse(`<html><body>${d.attributes?.teaser || ''}</body></html>`);
        const path = doc.querySelector('article')?.getAttribute('about');
        if (!path || found.has(path)) continue;
        const t = clean(doc.body.textContent);
        const tm = t.match(/€ ([\d ]+) (.+?), (\d{4}) ([^\d]+?) (?:(\d+)(?: - \d+)? slpkr\.)?/);
        const am = tm ? tm[2].match(/^(.*?)\s+(\d+\S*)/) : null;
        found.set(path, {
          path,
          type: /\/(appartement|studio|duplex|penthouse)\//.test(path) ? 'apartment' : /\/(huis|villa|woning|bungalow|hoeve)\//.test(path) ? 'house' : 'other',
          price: tm ? num(tm[1]) : null,
          street: am ? am[1] : null,
          number: am ? am[2] : null,
          postcode: tm ? tm[3] : null,
          town: tm ? clean(tm[4]) : null,
          bedrooms: num((t.match(/(\d+)(?: - \d+)? slpkr/) || [])[1]),
          living: num((t.match(/([\d,.]+) m² woonoppervlakte/) || [])[1]),
          plot: num((t.match(/([\d,.]+) m² grondoppervlakte/) || [])[1]),
          epc: normEpc((t.match(/(?:grondoppervlakte|woonoppervlakte) (A\+\+|A\+|[A-G])\b/) || [])[1]),
          lat: num(d.attributes?.coordinates?.lat) && +d.attributes.coordinates.lat,
          lng: num(d.attributes?.coordinates?.long) && +d.attributes.coordinates.long,
          underOption: /IN OPTIE|ONDER OPTIE|VERKOCHT/i.test(t),
        });
      }
      if ((j.data || []).length < 36) break;
    }
  }
  const list = [...found.values()].filter((f) => f.type !== 'other' && !f.underOption);
  log(`era: ${found.size} results, ${list.length} houses/apartments`);

  const need = list.filter((f) => !cache[f.path] && (!f.epc || CRITERIA.epcLabels.includes(f.epc)));
  log(`era: fetching ${need.length} detail pages`);
  await pool(need, 3, async (f) => {
    const doc = parse(await http.text(BASE + f.path));
    const t = clean(doc.body.textContent);
    cache[f.path] = {
      year: num((t.match(/Bouwjaar (\d{4})/) || [])[1]),
      hasGarden: /Tuin\b/.test(t) ? true : null,
      underOption: /\b(IN OPTIE|ONDER OPTIE|ONDER COMPROMIS)\b/i.test(t.slice(0, 2500)),
      photo: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });

  return list.map((f) => ({
    source: 'era',
    sourceId: f.path.split('/').pop(),
    url: BASE + f.path,
    agency: 'ERA',
    ...f,
    ...(cache[f.path] && !cache[f.path].error ? cache[f.path] : {}),
  }));
}
