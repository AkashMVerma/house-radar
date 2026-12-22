// Covas (Leuven): one list page, details per listing. No coordinates, so the town centre is used.
import { CRITERIA } from '../config.mjs';
import { pool, num, clean, normEpc, townPostcode } from '../lib.mjs';
import { typeOf } from '../types.mjs';
import { splitStreet } from './marnix.mjs';

const BASE = 'https://www.covas.be';

export default async function covas({ http, parse, cache, log }) {
  const doc = parse(await http.text(`${BASE}/te-koop`));
  const cards = [...doc.querySelectorAll('article.product')].map((a) => {
    const href = a.querySelector('a')?.getAttribute('href') || '';
    const t = clean(a.textContent);
    const h3 = clean(a.querySelector('h3')?.textContent);
    const [kind, town] = h3.split(/\s+-\s+/);
    return {
      id: (href.match(/id=(\d+)/) || [])[1],
      url: BASE + href,
      kind,
      town,
      type: typeOf(kind),
      price: num((t.match(/€\s?([\d.]+)/) || [])[1]),
      vat: /excl\.? btw/i.test(t),
      option: /compromis|optie|verkocht/i.test(t),
    };
  });
  const cand = cards.filter((c) => c.id && c.type !== 'other' && c.price && c.price <= CRITERIA.maxPrice && !c.option && !c.vat);
  log(`covas: ${cards.length} listings, ${cand.length} houses/apartments under the price cap`);
  const need = cand.filter((c) => !cache[c.id]);
  await pool(need, 2, async (c) => {
    const d = parse(await http.text(c.url));
    const t = clean(d.body.textContent);
    const g = (re) => (t.match(re) || [])[1];
    const [street, number] = splitStreet(g(/Adres:\s?(.+?)\s(?:Grond opp|Woon opp|Slaapkamers|Energielabel|Financieel)/) || '');
    cache[c.id] = {
      street,
      number,
      plot: num(g(/Grond opp:\s?([\d.,]+)/)),
      living: num(g(/Woon opp:\s?([\d.,]+)/)),
      bedrooms: num(g(/Slaapkamers:\s?(\d+)/)),
      epc: normEpc(g(/Energielabel:\s?(A\+\+|A\+|[A-G])\b/)),
      epcKwh: num(g(/EPC[^:]{0,20}:\s?([\d.,]+)\s?kWh/)),
      year: num(g(/Bouwjaar:\s?(\d{4})/)),
      hasGarden: /tuin/i.test(t) ? true : null,
      underOption: /Compromis in opmaak|In optie|Onder optie/i.test(t.slice(0, 600)),
      photo: d.querySelector('img.ratio__thumbnail, .product-thumbnail img, img[src*="/skarabee/"]')?.getAttribute('src') || null,
    };
    if (cache[c.id].photo?.startsWith('/')) cache[c.id].photo = BASE + cache[c.id].photo;
  });
  return cand
    .filter((c) => cache[c.id])
    .map((c) => ({
      source: 'covas', sourceId: c.id, type: c.type, price: c.price, town: c.town, postcode: townPostcode(c.town),
      agency: 'Covas', url: c.url, ...cache[c.id],
    }));
}
