import { CRITERIA, IMMOSCOOP_MUNICIPALITIES } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';

const BASE = 'https://www.immoscoop.be';

export default async function immoscoop({ http, parse, cache, log }) {
  const epc = 'epcLabels=A%2B%2B%2CA%2B%2CA&epcLabels=B&epcLabels=C';
  const cards = new Map();
  // One query per municipality: paging is unreliable outside a browser, and most towns fit on one page.
  for (const type of ['HOUSE', 'APARTMENT']) for (const muni of IMMOSCOOP_MUNICIPALITIES) {
    const q = `municipalities=${muni}&offerTypes=FOR_SALE&price.max=${CRITERIA.maxPrice}&types=${type}&${epc}`;
    for (let page = 1; page <= 10; page++) {
      let html;
      try {
        html = await http.text(`${BASE}/zoeken/query?${q}${page > 1 ? `&page=${page}` : ''}`, { tries: page > 1 ? 1 : 3 });
      } catch (e) {
        if (page > 1 && /HTTP 404/.test(e.message)) break; // past the last page
        log(`immoscoop: ${muni} ${type} failed (${e.message}), skipping it`); // one bad town shouldn't sink the rest
        break;
      }
      const doc = parse(html);
      const as = [...doc.querySelectorAll('a[data-selector^="property-card:card"]')];
      if (!as.length) break;
      let fresh = 0;
      for (const a of as) {
        const href = a.getAttribute('href') || '';
        if (href.startsWith('/project/') || cards.has(href)) continue;
        fresh++;
        const g = (t) => num(a.querySelector(`[title="${t}"]`)?.textContent);
        cards.set(href, {
          href,
          type: type === 'HOUSE' ? 'house' : 'apartment',
          price: num(a.querySelector('[data-selector="property-card:price"]')?.textContent),
          living: g('Bewoonbare oppervlakte (m²)'),
          plot: g('Perceeloppervlakte (m²)'),
          bedrooms: g('Aantal slaapkamers'),
          epc: normEpc(a.querySelector('[title="EPC"]')?.textContent),
          photo: a.querySelector('img')?.getAttribute('src') || null,
          underOption: /onder optie|in optie|onder compromis|verkocht/i.test(a.textContent),
        });
      }
      if (as.length < 20 || !fresh) break;
    }
  }
  log(`immoscoop: ${cards.size} results`);

  const list = [...cards.values()].filter((c) => !c.bedrooms || c.bedrooms >= CRITERIA.minBedrooms);
  const need = list.filter((c) => !cache[c.href]);
  log(`immoscoop: fetching ${need.length} detail pages`);
  await pool(need, 3, async (c) => {
    const h = await http.text(BASE + c.href);
    const doc = parse(h);
    const t = clean((doc.querySelector('main') || doc.body).textContent);
    const g = (re) => (t.match(re) || [])[1];
    const geo = h.match(/"latitude":([0-9.]+),"longitude":([0-9.]+)/);
    const ad = h.match(/"streetAddress":"([^"]*)","addressLocality":"([^"]*)","postalCode":"(\d{4})"/);
    const sm = ad ? ad[1].match(/^(.*?)\s+(\d+\S*)/) : null;
    cache[c.href] = {
      street: sm ? sm[1] : ad?.[1] || null,
      number: sm ? sm[2] : null,
      town: ad?.[2] || null,
      postcode: ad?.[3] || (c.href.match(/\/(\d{4})-/) || [])[1] || null,
      year: num(g(/Bouwjaar\s?(\d{4})/)),
      renovationYear: num(g(/Renovatiejaar\s?(\d{4})/)),
      renovated: /Staat pand\s?(Gerenoveerd|Pas gerenoveerd|Als nieuw)/.test(t) || null,
      garden: num(g(/Oppervlakte tuin\s?([\d.]+)\s?m²/)),
      hasGarden: /\bTuin\b/.test(t.slice(0, 400)) ? true : null,
      plot: num(g(/Perceeloppervlakte\s?([\d.]+)\s?m²/)),
      epcKwh: num(g(/EPC-score \(kWh\/\(m² jaar\)\)\s?(\d+)/)),
      facades: { Open: 4, Halfopen: 3, Gesloten: 2 }[g(/Type bebouwing\s?(Open|Halfopen|Gesloten)/)] || null,
      isNew: /Staat pand\s?Nieuwbouw/.test(t),
      underOption: /Onder optie|In optie|Onder compromis|Verkocht/i.test(t.slice(0, 500)),
      lat: geo ? +geo[1] : null,
      lng: geo ? +geo[2] : null,
      agency: clean(g(/Contacteer de (?:makelaar|verkoper)\s?(.{2,50}?)(?:[A-Z][a-z]+straat|Bel de|Kenmerken|$)/)) || null,
    };
  });

  return list
    .filter((c) => cache[c.href] && !cache[c.href].error)
    .map((c) => {
      const d = cache[c.href];
      return {
        source: 'immoscoop',
        sourceId: c.href.split('/').pop(),
        url: BASE + c.href,
        ...c,
        ...Object.fromEntries(Object.entries(d).filter(([, v]) => v != null)),
        epc: c.epc || null,
        underOption: c.underOption || d.underOption,
      };
    });
}
