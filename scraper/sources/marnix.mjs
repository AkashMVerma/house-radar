// Marnix Vastgoed (Skarabee site): list pages per type, details from each listing's page (JSON-LD + fact list).
import { CRITERIA } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';

const BASE = 'https://www.marnixvastgoed.be';
const LISTS = [['house', '/te-koop/woningen'], ['apartment', '/te-koop/appartementen']];

export function splitStreet(s) {
  const m = clean(s).match(/^(.*?)\s+(\d+\s?[A-Za-z]?(?:\s?(?:bus|bte|\/|[A-Za-z])\s?[\w.]+)?)$/);
  return m ? [m[1], m[2]] : [clean(s), null];
}

export function jsonLd(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (Array.isArray(o)) return o.forEach(walk);
        out.push(o);
        for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v); // nested blocks too
      };
      walk(j);
    } catch {}
  }
  return out;
}

export default async function marnix({ http, parse, cache, log }) {
  const cards = [];
  for (const [type, path] of LISTS) {
    for (let page = 1; page <= 15; page++) {
      const doc = parse(await http.text(`${BASE}${path}?pageindex=${page}`));
      const arts = [...doc.querySelectorAll('article.card--property')];
      if (!arts.length) break;
      for (const a of arts) {
        const link = a.querySelector('a[href*="/detail/"]')?.getAttribute('href');
        if (!link) continue;
        const t = clean(a.textContent.replace(/\.[a-z-]+\s*\{[^}]*\}/g, ' '));
        cards.push({ type, id: a.id, url: BASE + link.split('?')[0], price: num((t.match(/€\s?([\d .]+)/) || [])[1]), option: /optie|verkocht|compromis/i.test(t) });
      }
    }
  }
  const cand = cards.filter((c) => c.price && c.price <= CRITERIA.maxPrice && !c.option);
  log(`marnix: ${cards.length} listings, ${cand.length} under the price cap`);
  const need = cand.filter((c) => !cache[c.id]);
  log(`marnix: fetching ${need.length} detail pages`);
  await pool(need, 3, async (c) => {
    const h = await http.text(c.url);
    const doc = parse(h);
    // The page also carries the agency's own address; take the block that describes this listing.
    const lds = jsonLd(h).filter((o) => o.address && o.address.postalCode);
    const ld = lds.find((o) => String(o['@id'] || '').includes(c.id)) || lds.find((o) => o.geo && o.numberOfBedrooms != null) || {};
    const t = clean(doc.body.textContent);
    const g = (re) => (t.match(re) || [])[1];
    const [street, number] = splitStreet(ld.address?.streetAddress || '');
    const garden = (ld.amenityFeature || []).find((f) => /garden/i.test(f.name));
    cache[c.id] = {
      street,
      number,
      postcode: ld.address?.postalCode || null,
      town: ld.address?.addressLocality || null,
      lat: parseFloat(ld.geo?.latitude) || null,
      lng: parseFloat(ld.geo?.longitude) || null,
      living: num(ld.floorSize?.value) || num(g(/Bewoonbare opp\.:\s?([\d.,]+)/)),
      bedrooms: num(ld.numberOfBedrooms) || num(g(/Slaapkamers:\s?(\d+)/)),
      year: num(ld.yearBuilt) || num(g(/Bouwjaar:\s?(\d{4})/)),
      renovationYear: num(g(/Renovatiejaar:\s?(\d{4})/)),
      plot: num(g(/Kadastrale Oppervlakte:\s?([\d.,]+)\s?m/)) || num(g(/Perceeloppervlakte:\s?([\d.,]+)/)),
      epc: normEpc(g(/EnergyClass:\s?(A\+\+|A\+|[A-G])/) || g(/EPC-label\s?(A\+\+|A\+|[A-G])\b/)),
      epcKwh: num(g(/EPC[^:]{0,20}:\s?([\d.,]+)\s?kWh/)),
      hasGarden: garden ? !!garden.value : /Tuin:\s?Ja/.test(t) ? true : null,
      isNew: /Algemene staat:\s?Nieuwbouw/.test(t),
      renovated: /Algemene staat:\s?(Gerenoveerd|Volledig gerenoveerd|Nieuwstaat)/.test(t) || null,
      underOption: /In optie|Onder optie|Compromis/i.test(t.slice(0, 1500)),
      photo: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });
  return cand
    .filter((c) => cache[c.id])
    .map((c) => ({ source: 'marnix', sourceId: c.id, type: c.type, price: c.price, agency: 'Marnix Vastgoed', url: c.url, ...cache[c.id] }));
}
