// Immo Jan Stas: the site's listings come from the Zabun CMS API (the same call the site's own pages make).
import { CRITERIA } from '../config.mjs';
import { num, normEpc } from '../lib.mjs';

const SITE = '51dc9a04-e36f-4489-a411-6342f5776175';
const API = `https://api.cms.zabun.be/sites/${SITE}/estates`;

export default async function janstas({ http, log }) {
  const body = {
    query: { terms: { 'children.general.transaction.id': [1, 3], 'children.general.isRootEstate': ['true'] } },
    sort: [],
    pagination: { from: 0, size: 500 },
  };
  const j = await http.postJson(API, body, { headers: { 'X-SITE': SITE, 'zabun-client': 'true', Origin: 'https://immojanstas.be' } });
  const all = (j.results || []).flatMap((e) => e.children || []);
  log(`janstas: ${all.length} for sale`);
  const out = [];
  for (const c of all) {
    const g = c.general || {};
    const head = g.headType?.name?.nl || '';
    const type = /Huis/i.test(head) ? 'house' : /Appartement/i.test(head) ? 'apartment' : 'other';
    if (type === 'other') continue;
    const price = g.price?.visible ? num(g.price.value) : null;
    if (!price || price > CRITERIA.maxPrice) continue;
    const a = g.address || {};
    const layout = (c.layout || []).map((l) => l.value?.name?.nl || '');
    const sticker = g.sticker?.active ? g.sticker?.name?.nl || '' : '';
    const cond = c.technical?.condition?.name?.nl || '';
    out.push({
      source: 'janstas',
      sourceId: String(g.id),
      type,
      street: a.street?.nl || null,
      number: a.number || null,
      postcode: a.city?.zip || null,
      town: a.city?.name || null,
      lat: num(a.geoLocation?.lat) || null,
      lng: num(a.geoLocation?.lon) || null,
      price,
      bedrooms: num(g.bedroomCount) || null,
      living: num(c.dimensions?.areaBuild) || null,
      plot: num(c.dimensions?.areaGround) || null,
      epc: normEpc(c.energy?.energyLabel),
      epcKwh: num(c.energy?.epcValueTotal) || null,
      year: num(c.technical?.constructionYear) || null,
      renovationYear: num(c.technical?.renovationYear) || null,
      hasGarden: layout.includes('Tuin') ? true : null,
      isNew: c.energy?.newBuilding === true || g.project === true,
      underOption: g.transaction?.id !== 1 || /optie|verkocht|compromis/i.test(sticker),
      photo: c.pictures?.[0]?.file || null,
      agency: 'Immo Jan Stas',
      url: `https://immojanstas.be/nl/aanbod/${g.id}/x`,
    });
  }
  return out;
}
