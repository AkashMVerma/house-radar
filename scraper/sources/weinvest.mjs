// We Invest: the site's own search API (all of Belgium), filtered to our area, then each listing's page.
import { CRITERIA } from '../config.mjs';
import { pool, num, slug, normEpc, geoInfo } from '../lib.mjs';

const API = 'https://thor-cms.weinvest.app/api/properties/search';
const SITE = 'https://weinvest.be/nl-BE/property/for-sale';

export default async function weinvest({ http, cache, log }) {
  const all = [];
  for (let offset = 0; offset < 3000; offset += 100) {
    const q = 'transactionType=for-sale&category[0]=house&category[1]=apartment&includeInOptionState=false&includeSold=exclude'
      + '&includeWithExteriorSpace=no_matter&includeFurnished=no_matter&country=be&locale=nl-BE&orderBy=relevance.ASC'
      + `&pagination[limit]=100&pagination[offset]=${offset}`;
    const j = await http.json(`${API}?${q}`, { headers: { Origin: 'https://weinvest.be', Referer: 'https://weinvest.be/' } });
    all.push(...(j.data || []));
    if (!j.data?.length || all.length >= (j.meta?.pagination?.total || 0)) break;
  }
  const cand = all.filter((p) => p.status === 'available' && p.priceAsAdvertised && p.priceAsAdvertised <= CRITERIA.maxPrice
    && p.geoLat && geoInfo(p.geoLat, p.geoLong).inArea);
  log(`weinvest: ${all.length} listings in Belgium, ${cand.length} in the area under the price cap`);
  const urlOf = (p) => `${SITE}/${slug(p.city)}/${p.category}/${p.id}`;
  const need = cand.filter((p) => !cache[p.id]);
  await pool(need, 3, async (p) => {
    const h = await http.text(urlOf(p));
    const m = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    const d = m ? JSON.parse(m[1]).props?.pageProps?.property || {} : {};
    const spaces = [...(d.spaces || []), ...(d.extraSpaces || [])].map((s) => s.type || '');
    cache[p.id] = {
      street: d.isAddressPublic === false ? null : d.street || null,
      number: d.isAddressPublic === false ? null : d.number || null,
      year: num(d.constructionYear),
      renovationYear: num(d.renovationYear),
      facades: num(d.facadeCount),
      hasGarden: spaces.some((s) => /garden/.test(s)) ? true : null,
      isNew: d.generalCondition === 'new' || !!d.project,
      underOption: d.status && d.status !== 'available',
      photo: d.pictures?.[0]?.url || null,
    };
  });
  return cand
    .filter((p) => cache[p.id])
    .map((p) => ({
      source: 'weinvest',
      sourceId: String(p.id),
      type: p.category === 'apartment' ? 'apartment' : 'house',
      postcode: p.postalCode,
      town: p.city,
      lat: p.geoLat,
      lng: p.geoLong,
      price: p.priceAsAdvertised,
      bedrooms: num(p.bedroomCount),
      living: num(p.livableArea),
      plot: num(p.landArea),
      epc: normEpc(p.energyScore),
      renovated: ['as_new', 'renovated', 'fully_renovated'].includes(p.generalCondition) || null,
      agency: 'We Invest',
      url: urlOf(p),
      ...cache[p.id],
    }));
}
