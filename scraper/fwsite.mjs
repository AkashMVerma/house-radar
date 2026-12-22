// Shared reader for agency sites built on the same template (BOND immo, Immo Liv'it): list pages with
// "/pagina-N" paging, and detail pages with a "label / value" fact list.
import { CRITERIA } from './config.mjs';
import { pool, num, clean, normEpc } from './lib.mjs';
import { typeOf } from './types.mjs';
import { splitStreet } from './sources/marnix.mjs';

export async function readFwSite({ name, base, lists, agency, http, parse, cache, log }) {
  const cards = new Map();
  for (const path of lists) {
    for (let page = 1; page <= 20; page++) {
      let h;
      try {
        h = await http.text(`${base}${path}${page > 1 ? `/pagina-${page}` : ''}`, { tries: page > 1 ? 1 : 3 });
      } catch (e) {
        if (page > 1 && /HTTP 404/.test(e.message)) break;
        throw e;
      }
      const doc = parse(h);
      let fresh = 0;
      for (const a of doc.querySelectorAll('a[href*="-te-koop-in-"]')) {
        const href = a.getAttribute('href');
        const m = href.match(/\/([a-z-]+?)-te-koop-in-([a-z0-9-]+)\/(\d+)/);
        if (!m || cards.has(m[3])) continue;
        let c = a;
        for (let i = 0; i < 8 && c.parentNode && !/€/.test(c.textContent); i++) c = c.parentNode;
        const t = clean(c.textContent);
        cards.set(m[3], {
          id: m[3],
          url: href.startsWith('http') ? href : base + href,
          kind: m[1],
          price: num((t.match(/€\s?([\d.]+)/) || [])[1]),
          option: /\b(optie|verkocht|compromis)\b/i.test(t.split('€')[0]),
        });
        fresh++;
      }
      if (!fresh) break;
    }
  }
  const all = [...cards.values()];
  const cand = all.filter((c) => typeOf(c.kind) !== 'other' && c.price && c.price <= CRITERIA.maxPrice && !c.option);
  log(`${name}: ${all.length} listings, ${cand.length} houses/apartments under the price cap`);
  const need = cand.filter((c) => !cache[c.id]);
  await pool(need, 3, async (c) => {
    const h = await http.text(c.url);
    const d = parse(h);
    for (const s of d.querySelectorAll('script,style,nav,footer,form')) s.remove();
    const lines = d.body.textContent.split('\n').map(clean).filter(Boolean);
    const t = lines.join(' ');
    const g = (re) => (t.match(re) || [])[1];
    // The address is its own line: "Street 12 (bus 3), 3020 Town", or just "3020 Town" when the street is private.
    const al = lines.map((x) => x.match(/^(.{3,70}?\d+\s?[A-Za-z]?(?:\s?(?:bus|bte)\s?\S+)?)\s?,\s?(\d{4})\s+([A-Za-zÀ-ÿ' -]{2,40})$/)).find(Boolean);
    const pl = al ? null : lines.map((x) => x.match(/^(\d{4})\s+([A-Za-zÀ-ÿ' -]{2,40})$/)).find(Boolean);
    const am = al ? [null, al[1], al[2], al[3]] : pl ? [null, '', pl[1], pl[2]] : null;
    const [street, number] = am && am[1] ? splitStreet(am[1]) : [null, null];
    const ll = h.match(/ll=(5\d\.\d+),(\d\.\d+)/) || h.match(/lat'?"?\s*[:=]\s*'?"?(5\d\.\d+)[\s\S]{0,80}?(?:lng|lon)'?"?\s*[:=]\s*'?"?(\d\.\d+)/);
    const staat = g(/(?:Algemene staat|Staat)\s([A-Za-z ]{3,25}?)\s(?:[A-Z]|$)/) || '';
    cache[c.id] = {
      street,
      number,
      postcode: am ? am[2] : null,
      town: am ? clean(am[3]) : null,
      lat: ll ? +ll[1] : null,
      lng: ll ? +ll[2] : null,
      living: num(g(/Bewoonbare (?:oppervlakte|opp\.)\s([\d.,]+)\s?m/)),
      plot: num(g(/(?:Grondoppervlakte|Perceel opp\.|Perceeloppervlakte)\s([\d.,]+)\s?m/)),
      bedrooms: num(g(/Slaapkamers\s?(\d+)/)),
      facades: num(g(/Aantal gevels\s(\d)/)),
      year: num(g(/Bouwjaar\s(\d{4})/)),
      renovationYear: num(g(/Renovatiejaar\s(\d{4})/)),
      epc: normEpc(g(/EPC[ -]?(?:label|klasse)\s(A\+\+|A\+|[A-G])\b/i)),
      epcKwh: num(g(/EPC\s([\d.,]+)\s?kWh/)),
      hasGarden: /\bTuin\sJa\b/.test(t) ? true : /\bTuin\sNee\b/.test(t) ? false : /Oriëntatie tuin/.test(t) ? true : null,
      isNew: /Nieuwbouw/i.test(staat),
      renovated: /Gerenoveerd|Nieuwstaat|Als nieuw/i.test(staat) || null,
      underOption: /\b(In optie|Onder optie|Compromis|Verkocht)\b/i.test(t.slice(0, 400)),
      photo: d.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });
  return cand
    .filter((c) => cache[c.id])
    .map((c) => ({ source: name, sourceId: c.id, type: typeOf(c.kind), price: c.price, agency, url: c.url, ...cache[c.id] }));
}
