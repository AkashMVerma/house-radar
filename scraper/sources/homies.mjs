// Homies (Leuven): list pages filtered on price, details per listing.
import { CRITERIA } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';
import { typeOf } from '../types.mjs';
import { splitStreet } from './marnix.mjs';

const BASE = 'https://homies.be';

export default async function homies({ http, parse, cache, log }) {
  const cards = new Map();
  for (let page = 1; page <= 20; page++) {
    const path = page === 1 ? '/panden/' : `/panden/page/${page}/`;
    let h;
    try {
      h = await http.text(`${BASE}${path}?transaction_type=1&sort=newest&max_price=${CRITERIA.maxPrice}`, { tries: page > 1 ? 1 : 3 });
    } catch (e) {
      if (page > 1 && /HTTP 404/.test(e.message)) break;
      throw e;
    }
    const doc = parse(h);
    let fresh = 0;
    for (const a of doc.querySelectorAll('a[href*="/panden/"]')) {
      const id = (a.getAttribute('href').match(/\/panden\/(\d+)\/?$/) || [])[1];
      if (!id || cards.has(id)) continue;
      let c = a;
      for (let i = 0; i < 5 && c.parentNode && clean(c.textContent).length < 60; i++) c = c.parentNode;
      const t = clean(c.textContent);
      cards.set(id, { id, kind: t.split(' ')[0], price: num((t.match(/€\s?([\d.]+)/) || [])[1]), option: /optie|verkocht|compromis/i.test(t.split('€')[0].split(' ').slice(0, 4).join(' ')) });
      fresh++;
    }
    if (!fresh) break;
  }
  const all = [...cards.values()];
  const cand = all.filter((c) => typeOf(c.kind) !== 'other' && c.price && c.price <= CRITERIA.maxPrice && !c.option);
  log(`homies: ${all.length} listings, ${cand.length} houses/apartments under the price cap`);
  const need = cand.filter((c) => !cache[c.id]);
  await pool(need, 3, async (c) => {
    const h = await http.text(`${BASE}/panden/${c.id}/`);
    const d = parse(h);
    const t = clean(d.body.textContent);
    const g = (re) => (t.match(re) || [])[1];
    const addr = clean(d.querySelector('h1')?.nextElementSibling?.textContent) || g(/\b([A-Z][^,]{2,60}\d[^,]{0,15}, \d{4} [A-Za-z' -]+?)\s€/) || '';
    const am = addr.match(/^(.*),\s*(\d{4})\s+(.+)$/);
    const [street, number] = splitStreet(am ? am[1] : '');
    const staat = g(/Algemene staat:\s?(\S+)/) || '';
    cache[c.id] = {
      street,
      number,
      postcode: am ? am[2] : null,
      town: am ? clean(am[3]) : null,
      lat: parseFloat((h.match(/"lat"\s*:\s*"?(5\d\.\d+)/) || [])[1]) || null,
      lng: parseFloat((h.match(/"lng"\s*:\s*"?(\d\.\d+)/) || [])[1]) || null,
      living: num(g(/Woonopp:\s?([\d.,]+)/)),
      plot: num(g(/Perceelsopp:\s?([\d.,]+)/)),
      bedrooms: num(g(/Slaapkamers:\s?(\d+)/)),
      year: num(g(/Bouwjaar:\s?(\d{4})/)),
      renovationYear: num(g(/Renovatiejaar:\s?(\d{4})/)),
      epc: normEpc(g(/EPC-label:\s?(A\+\+|A\+|[A-G])\b/) || g(/EPC:\s?[\d.,]+ kWh\/m²\s?\((A\+\+|A\+|[A-G])\)/)),
      epcKwh: num(g(/EPC:\s?([\d.,]+)\s?kWh/)),
      hasGarden: /Tuin:\s?(Ja|\d)/.test(t) ? true : /Tuin:\s?Geen/.test(t) ? false : null,
      isNew: /Nieuwbouw/.test(staat),
      renovated: /Gerenoveerd/.test(staat) || null,
      underOption: /Onder optie|In optie|Compromis/i.test(t.slice(0, 800)),
      photo: d.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });
  return cand
    .filter((c) => cache[c.id])
    .map((c) => ({ source: 'homies', sourceId: c.id, type: typeOf(c.kind), price: c.price, agency: 'Homies', url: `${BASE}/panden/${c.id}/`, ...cache[c.id] }));
}
