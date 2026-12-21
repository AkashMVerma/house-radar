import { CRITERIA, POSTCODES } from '../config.mjs';
import { pool, num, clean, normEpc } from '../lib.mjs';

const BASE = 'https://www.realo.be';

function dms(s) {
  const m = s && s.match(/(\d+)°\s*(\d+)['′]\s*([\d.,]+)/);
  return m ? +m[1] + +m[2] / 60 + +m[3].replace(',', '.') / 3600 : null;
}

export default async function realo({ http, parse, cache, log }) {
  const found = new Map();
  let pages = 0;
  const q = `priceMax=${CRITERIA.maxPrice}&bedroomsMin=${CRITERIA.minBedrooms}&energyConsumptionMax=${CRITERIA.maxEpcKwh}&yearbuiltMax=${CRITERIA.maxBuildYear}`;
  for (const [pc, name] of Object.entries(POSTCODES)) {
    for (const [type, nl] of [['house', 'huis'], ['apartment', 'appartement']]) {
      for (let page = 1; page <= 5; page++) {
        let h;
        try {
          h = await http.text(`${BASE}/nl/search/${nl}/te-koop/${name}-${pc}?${q}&page=${page}`, { tries: 1 });
        } catch (e) {
          if (e.blocked) throw e;
          break; // unknown slug: skip
        }
        const as = [...parse(h).querySelectorAll('div.address a')];
        pages++;
        if (pages === 12 && !found.size && !as.length) throw Object.assign(new Error('no results on 12 search pages (blocked?)'), { blocked: true });
        for (const a of as) {
          const u = (a.getAttribute('href') || '').split('?')[0].trim();
          if (u && !found.has(u)) found.set(u, { u, type, address: clean(a.textContent) });
        }
        if (as.length < 20) break;
      }
    }
  }
  const list = [...found.values()].filter((f) => {
    const pc = (f.address.match(/(\d{4})/) || [])[1];
    return pc && POSTCODES[pc];
  });
  log(`realo: ${found.size} results, ${list.length} in area postcodes`);

  const need = list.filter((f) => !cache[f.u]);
  log(`realo: fetching ${need.length} detail pages`);
  await pool(need, 3, async (f) => {
    const h = await http.text(BASE + f.u);
    const doc = parse(h);
    const t = clean(doc.body.textContent);
    const g = (re) => (t.match(re) || [])[1];
    const co = g(/Coördinaten ([^A-Za-z]{10,40})/) || '';
    const parts = co.split(/[NOEWZ,]/).filter((x) => /°/.test(x));
    cache[f.u] = {
      price: num(g(/€ ?([\d.]{6,9})/)),
      plot: num(g(/Grondoppervlakte ([\d.]+)\s?m2/)),
      living: num(g(/Bewoonbare oppervlakte ([\d.]+)\s?m2/)),
      bedrooms: num(g(/Slaapkamers (\d+)/)),
      year: num(g(/Bouwjaar (\d{4})/)),
      renovationYear: num(g(/Renovatiejaar (\d{4})/)),
      epcKwh: num(g(/EPC-waarde (\d+)\s?kWh/)),
      epc: normEpc(g(/EPC-waarde \d+\s?kWh\/\(m2\/jaar\) \(([A-G+]+)\)/)),
      facades: { Open: 4, Halfopen: 3, Gesloten: 2 }[g(/Bebouwing (Open|Halfopen|Gesloten)/)] || null,
      hasGarden: /Tuin (?:Ja|aanwezig)|Tuinoppervlakte/.test(t) ? true : null,
      underOption: /Onder optie|In optie|Onder compromis/i.test(t.slice(0, 2500)),
      lat: parts[0] ? dms(parts[0]) : null,
      lng: parts[1] ? dms(parts[1]) : null,
      photo: doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || null,
    };
  });

  return list
    .filter((f) => cache[f.u] && !cache[f.u].error)
    .map((f) => {
      const m = f.address.match(/^(.*?)\s+(\d+\S*?),?\s+(\d{4})\s+(.+)$/) || [];
      return {
        source: 'realo',
        sourceId: f.u.split('/').pop(),
        type: f.type,
        street: m[1] || null,
        number: m[2] || null,
        postcode: m[3] || null,
        town: m[4] || null,
        url: BASE + f.u,
        ...cache[f.u],
      };
    });
}
