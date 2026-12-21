import { CRITERIA } from '../config.mjs';
import { pool, num, clean, geoInfo, normEpc } from '../lib.mjs';

const BASE = 'https://www.heylenvastgoed.be';

export default async function heylen({ http, parse, cache, log }) {
  const j = await http.json(`${BASE}/api/properties/pins?status=1&goal=0&sort=newest&soldLast=true`);
  const pins = Object.values(j).find(Array.isArray) || [];
  const cand = pins.filter((p) => {
    const price = +p.Price;
    return price > 0 && price <= CRITERIA.maxPrice && p.GoogleX && geoInfo(+p.GoogleX, +p.GoogleY).inArea;
  });
  log(`heylen: ${pins.length} pins, ${cand.length} in area under the price cap`);

  const need = cand.filter((p) => !cache[p.ID]);
  log(`heylen: fetching ${need.length} detail pages`);
  await pool(need, 3, async (p) => {
    const h = await http.text(`${BASE}/kopen/x/${p.ID}`);
    const doc = parse(h);
    const title = (h.match(/<title>Te koop: ([^<]{0,120}?) - Heylen/) || [])[1] || '';
    const t = clean(doc.body.textContent);
    const k = (t.match(/Kenmerken.{0,700}/) || [''])[0];
    const g = (re) => (k.match(re) || [])[1];
    const kind = (h.match(new RegExp(`/kopen/([a-z-]+?)-te-koop-in-[a-z0-9-]+/${p.ID}`)) || [])[1] || '';
    const am = title.match(/^(.*?)\s+(\d+\S*)\s+(\d{4})\s+(.+)$/);
    const staat = g(/Staat(.+?)(?:Interieur|Exterieur|Energie|$)/) || '';
    cache[p.ID] = {
      kind,
      street: am ? am[1] : null,
      number: am ? am[2] : null,
      postcode: am ? am[3] : null,
      town: am ? am[4] : null,
      year: num(g(/Bouwjaar(\d{4})/)),
      plot: num(g(/Grond Oppervlakte([\d.]+)m²/)),
      living: num(g(/(?:Bewoonbare|Totale) Oppervlakte([\d.]+)m²/)),
      bedrooms: num(g(/Slaapkamers(\d+)/)),
      epc: normEpc(g(/EPC Label([A-G+]+)/)),
      epcKwh: num(g(/Energieprestatie(\d+) kWh/)),
      hasGarden: /Tuin\s?Ja/.test(k) ? true : null,
      isNew: /Nieuwbouw/.test(staat),
      renovated: /Gerenoveerd|Pas gerenoveerd/.test(staat) || null,
      renovationYear: num(g(/Renovatiejaar(\d{4})/)),
      underOption: /Onder optie|In optie|Onder compromis/i.test(t.slice(0, 3000)),
      floor: /Verdieping\d/.test(k),
      photo: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });

  return cand
    .filter((p) => cache[p.ID] && !cache[p.ID].error)
    .map((p) => {
      const d = cache[p.ID];
      const type = /appartement|studio|duplex|penthouse|loft/.test(d.kind) || (!d.kind && d.floor) ? 'apartment'
        : /huis|villa|woning|bungalow|hoeve|fermette|bel-etage|herenhuis/.test(d.kind) || d.plot ? 'house' : d.kind || 'other';
      return {
        source: 'heylen',
        sourceId: String(p.ID),
        type,
        lat: +p.GoogleX,
        lng: +p.GoogleY,
        price: +p.Price,
        agency: 'Heylen Vastgoed',
        url: `${BASE}/kopen/x/${p.ID}`,
        ...d,
      };
    });
}
