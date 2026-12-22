// Shared reader for agency sites built on Zabun's site builder (Immo Jan Stas, Ardes): their listings come from
// the Zabun CMS API, the same call the sites' own pages make. The site id is read from the site's page.
import { CRITERIA } from './config.mjs';
import { num, normEpc } from './lib.mjs';

export async function readZabunSite({ name, base, listPath = '/nl/te-koop', agency, http, log }) {
  const page = await http.text(`${base}${listPath}`);
  const SITE = (page.match(/app\.set\("siteId",\s*"([0-9a-f-]{36})"/) || [])[1];
  if (!SITE) throw new Error(`${name}: no Zabun site id on ${base}${listPath}`);
  const API = `https://api.cms.zabun.be/sites/${SITE}/estates`;
  const body = {
    query: { terms: { 'children.general.transaction.id': [1, 3], 'children.general.isRootEstate': ['true'] } },
    sort: [],
    pagination: { from: 0, size: 500 },
  };
  const j = await http.postJson(API, body, { headers: { 'X-SITE': SITE, 'zabun-client': 'true', Origin: base } });
  const all = (j.results || []).flatMap((e) => e.children || []);
  log(`${name}: ${all.length} for sale`);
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
      source: name,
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
      agency,
      url: `${base}/nl/aanbod/${g.id}/x`,
    });
  }
  return out;
}
