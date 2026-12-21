import { CRITERIA, POSTCODES, ZIMMO_PROVINCES } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';

const BASE = 'https://www.zimmo.be';
const LABELS = 'A_PLUS_PLUS,A_PLUS,A,A_MINUS,B_PLUS,B,B_MINUS,C_PLUS,C,C_MINUS';

export default async function zimmo({ http, parse, cache, log }) {
  const found = new Map();
  for (const prov of ZIMMO_PROVINCES) {
    for (const [type, nl, extra] of [
      ['house', 'huis', '&spaces=garden'],
      ['apartment', 'appartement', ''],
    ]) {
      const q = `price=${CRITERIA.maxPrice}&constructionYear=${CRITERIA.maxBuildYear}&bedrooms=${CRITERIA.minBedrooms}-&energyLabel=${LABELS}!${extra}`;
      for (let page = 1; page <= 15; page++) {
        const h = await http.text(`${BASE}/nl/provincie/${prov}/te-koop/${nl}/filter?${q}&page=${page}`);
        const doc = parse(h);
        let n = 0;
        for (const a of doc.querySelectorAll('a[href]')) {
          const m = (a.getAttribute('href') || '').match(/^\/nl\/([a-z-]+)-(\d{4})\/te-koop\/(huis|appartement)\/([A-Z0-9]+)/);
          if (!m || found.has(m[4])) continue;
          found.set(m[4], { code: m[4], pc: m[2], type, path: m[0] });
          n++;
        }
        if (!n) break;
      }
    }
  }
  const inArea = [...found.values()].filter((f) => POSTCODES[f.pc]);
  log(`zimmo: ${found.size} results, ${inArea.length} in area postcodes`);

  const need = inArea.filter((f) => !cache[f.code]);
  log(`zimmo: fetching ${need.length} detail pages`);
  await pool(need, 3, async (f) => {
    const h = await http.text(BASE + f.path);
    const doc = parse(h);
    const t = clean((doc.querySelector('main') || doc.body).textContent);
    const title = clean(doc.querySelector('title')?.textContent || '');
    // "Huis te koop in Kasteeldreef 3, 2220 Heist-op-den-Berg, € 345.000 (LTPF5) | Zimmo"
    const tm = title.match(/te koop in (.+?), (\d{4}) ([^,]+), (?:€ ?([\d.]+)|Prijs)/);
    const g = (re) => (t.match(re) || [])[1];
    const geo = h.match(/"lat(?:itude)?"\s*:\s*"?([\d.]+)"?\s*,\s*"(?:lng|lon|longitude)"\s*:\s*"?([\d.]+)/);
    const streetNo = tm ? tm[1] : '';
    const sm = streetNo.match(/^(.*?)\s+(\d+\S*)/);
    cache[f.code] = {
      street: sm ? sm[1] : streetNo || null,
      number: sm ? sm[2] : null,
      town: tm ? tm[3] : null,
      price: tm && tm[4] ? num(tm[4]) : num(g(/Prijs € ?([\d.]+)/)),
      plot: num(g(/Grondoppervlakte ([\d.]+)m²/)),
      living: num(g(/Woonoppervlakte ([\d.]+)m²/)),
      year: num(g(/Bouwjaar (\d{4})/)),
      renovationYear: num(g(/Renovatiejaar (\d{4})/)),
      renovated: /Staat van het gebouw (Vernieuwd|Nieuwe staat)/.test(t) || null,
      epc: normEpc(g(/energielabel is EPC ([A-G+\-]+)/)),
      epcKwh: num(g(/EPC-waarde (\d+)\s?kWh/)),
      bedrooms: num(g(/Aantal slaapkamers (\d+)/)),
      facades: { Open: 4, Halfopen: 3, Gesloten: 2 }[g(/Bebouwing (Open|Halfopen|Gesloten)/)] || null,
      hasGarden: /Tuin Ja|Tuin aanwezig/.test(t) ? true : null,
      underOption: /In optie|Onder optie|Onder compromis|Verkocht/i.test(t.slice(0, 600)),
      isNew: /Nieuwbouwproject|Project - \d+% beschikbaar/.test(t.slice(0, 600)),
      lat: geo ? +geo[1] : null,
      lng: geo ? +geo[2] : null,
      photo: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
      agency: clean(g(/Aangeboden door (.{2,45}?)(?:Nieuw|Huis te koop|Appartement te koop|In optie|Zimmo)/)) || null,
    };
  });

  return inArea
    .filter((f) => cache[f.code] && !cache[f.code].error)
    .map((f) => ({ source: 'zimmo', sourceId: f.code, type: f.type, postcode: f.pc, url: BASE + f.path, ...cache[f.code] }));
}
