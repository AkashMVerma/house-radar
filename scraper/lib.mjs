import { readFileSync } from 'node:fs';
import { AREA, CRITERIA, NEAR_LEUVEN } from './config.mjs';

// ---------- HTTP ----------
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeHttp(stats) {
  async function get(url, { json = false, headers = {}, tries = 3, method = 'GET', body: reqBody } = {}) {
    let lastErr;
    for (let i = 0; i < tries; i++) {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 30000);
        const r = await fetch(url, {
          method,
          body: reqBody === undefined ? undefined : typeof reqBody === 'string' ? reqBody : JSON.stringify(reqBody),
          signal: ctl.signal,
          headers: {
            'User-Agent': UA,
            'Accept-Language': 'nl-BE,nl;q=0.9,en;q=0.8',
            Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*;q=0.8',
            ...headers,
          },
        });
        clearTimeout(t);
        stats.requests++;
        if (r.status === 403 || r.status === 429 || r.status === 401) {
          throw Object.assign(new Error(`HTTP ${r.status} (blocked?) ${url}`), { blocked: true });
        }
        if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
        const body = json ? await r.json() : await r.text();
        await sleep(400 + Math.random() * 600);
        return body;
      } catch (e) {
        if (e.cause && !e.blocked) e.message += ` (${e.cause.code || e.cause.message}) ${url}`;
        lastErr = e;
        if (e.blocked && i >= 1) break;
        await sleep(1500 * (i + 1));
      }
    }
    throw lastErr;
  }
  return {
    text: (u, o) => get(u, o),
    json: (u, o) => get(u, { ...o, json: true }),
    postJson: (u, body, o = {}) =>
      get(u, { ...o, json: true, method: 'POST', body, headers: { 'Content-Type': 'application/json', ...(o.headers || {}) } }),
  };
}

// Run fn over items with limited concurrency.
export async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      try {
        out[idx] = await fn(items[idx], idx);
      } catch (e) {
        out[idx] = { error: String(e.message || e) };
        pool.errors = (pool.errors || 0) + 1;
        if (pool.errors <= 3) console.log('  detail error:', String(e.message || e).slice(0, 160));
      }
    }
  }
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

// ---------- text helpers ----------
export const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
export function num(s) {
  if (s === null || s === undefined || s === '') return null;
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  const m = String(s).replace(/\u00a0/g, ' ').match(/-?\d[\d.\s]*(?:,\d+)?/);
  if (!m) return null;
  const v = parseFloat(m[0].replace(/[\s.]/g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}
export const slug = (s) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export function normEpc(label) {
  if (!label) return null;
  const m = String(label).toUpperCase().replace(/^EPC[_\s-]*/, '').replace(/_?PLUS/g, '+').match(/A\+\+|A\+|[A-G]/);
  return m ? m[0] : null;
}

// Address key used to merge the same house across sites and to store marks.
export function addressKey(street, number, postcode) {
  if (!street || !postcode) return null;
  const st = slug(street).replace(/-/g, '');
  const no = String(number || '').toLowerCase().match(/\d+/);
  if (!no) return null;
  return `${st}|${no[0]}|${postcode}`;
}

// ---------- geo ----------
const STATIONS = JSON.parse(readFileSync(new URL('./stations.json', import.meta.url)));
const R = 6371;
const rad = (d) => (d * Math.PI) / 180;
export function km(a, b, c, d) {
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function bearing(a, b, c, d) {
  const y = Math.sin(rad(d - b)) * Math.cos(rad(c));
  const x = Math.cos(rad(a)) * Math.sin(rad(c)) - Math.sin(rad(a)) * Math.cos(rad(c)) * Math.cos(rad(d - b));
  let br = (Math.atan2(y, x) * 180) / Math.PI;
  if (br > 180) br -= 360;
  return br;
}
export function nearestStation(lat, lng) {
  let best = null;
  for (const [name, a, b] of STATIONS) {
    const d = km(lat, lng, a, b);
    if (!best || d < best.km) best = { name, km: d };
  }
  return { name: best.name, km: Math.round(best.km * 10) / 10 };
}
// Town centres by postcode (for agency sites that give an address but no coordinates).
const TOWNS = JSON.parse(readFileSync(new URL('./towns.json', import.meta.url)));
export function townGeo(postcode, town) {
  const pc = String(postcode || '');
  const all = TOWNS.filter((t) => t[0] === pc);
  if (!all.length) return null;
  const want = slug(town);
  const t = all.find((x) => slug(x[1]) === want) || all.find((x) => want && slug(x[1]).includes(want)) || all[0];
  return { lat: t[2], lng: t[3] };
}
// Postcode for a town name (for sites that only give the town).
export function townPostcode(town) {
  const want = slug(town);
  if (!want) return null;
  const t = TOWNS.find((x) => slug(x[1]) === want);
  return t ? t[0] : null;
}

export function geoInfo(lat, lng) {
  const [cl, cg] = AREA.center;
  const d = km(cl, cg, lat, lng);
  const br = bearing(cl, cg, lat, lng);
  const inMol = d <= AREA.nearKm || (d <= AREA.maxKm && br >= AREA.minBearing && br <= AREA.maxBearing)
    || (AREA.extraAreas || []).some((a) => km(a.center[0], a.center[1], lat, lng) <= a.km);
  const centreKm = km(NEAR_LEUVEN.center[0], NEAR_LEUVEN.center[1], lat, lng);
  const nearLeuven = centreKm <= NEAR_LEUVEN.maxKm;
  return {
    leuvenKm: Math.round(d * 10) / 10, bearing: Math.round(br),
    centreKm: Math.round(centreKm * 10) / 10,
    bikeMin: Math.round((centreKm * NEAR_LEUVEN.detour / NEAR_LEUVEN.bikeKmh) * 60), // rough, to the Grote Markt
    inMol, nearLeuven, inArea: inMol || nearLeuven, station: nearestStation(lat, lng),
  };
}

// Which collections a listing belongs to (see config.mjs). Empty = outside both areas.
export function collectionsOf(l) {
  if (!l.geo) return [];
  const out = [];
  if (l.geo.inMol && !(l.postcode && AREA.excludePostcodes.includes(l.postcode))) out.push('mol');
  if (l.geo.nearLeuven) out.push('leuven');
  return out;
}

// ---------- criteria ----------
// Returns null when the listing passes, otherwise the reason it was dropped.
export function rejectReason(l) {
  if (!l.price) return 'no price';
  if (l.price > CRITERIA.maxPrice || l.price < CRITERIA.minPrice) return 'price';
  if (!['house', 'apartment'].includes(l.type)) return 'type';
  if (l.bedrooms != null && l.bedrooms < CRITERIA.minBedrooms) return 'bedrooms';
  if (l.bedrooms == null && l.living && l.living < 50) return 'bedrooms'; // studio or 1-bed with no bedroom count
  if (l.lat == null || l.lng == null) return 'no location';
  if (!collectionsOf(l).length) return 'area';
  if (l.geo.station.km > CRITERIA.maxStationKm) return 'station';
  const epcOk = l.epc ? CRITERIA.epcLabels.includes(l.epc) : l.epcKwh != null && l.epcKwh <= CRITERIA.maxEpcKwh;
  if (!epcOk) return 'epc';
  if (l.underOption) return 'under option';
  if (l.isNew) return 'new build';
  const renovated = l.renovated === true || (l.renovationYear && l.renovationYear >= CRITERIA.minRenovationYear);
  if (l.year && l.year < CRITERIA.minBuildYear && !renovated) return 'too old';
  if (l.year && l.year > CRITERIA.maxBuildYear) return 'new build';
  if (l.type === 'house' && CRITERIA.houseNeedsGarden) {
    const garden = l.hasGarden === true || (l.garden || 0) > 0 || (l.hasGarden == null && (l.plot || 0) >= CRITERIA.minHousePlot);
    if (!garden) return 'no garden';
  }
  return null;
}

export function finalize(l) {
  l.epc = normEpc(l.epc);
  if ((l.lat == null || l.lng == null) && l.postcode) {
    // A town name that belongs to another postcode (e.g. "Zwijndrecht" filed under 3370) means the postcode is wrong.
    // Only when no town of that name has this postcode (Kapellen is both 2950 and 3381).
    const want = slug(l.town);
    const pc = townPostcode(l.town);
    if (pc && pc !== l.postcode && !TOWNS.some((t) => t[0] === l.postcode && slug(t[1]) === want)) {
      const a = townGeo(l.postcode, ''), b = townGeo(pc, l.town); // a sub-municipality named after its municipality is fine
      if (a && b && km(a.lat, a.lng, b.lat, b.lng) > 15) l.postcode = pc;
    }
    const g = townGeo(l.postcode, l.town);
    if (g) Object.assign(l, g, { approxLocation: true }); // town centre: distances are approximate
  }
  if (l.lat != null && l.lng != null) l.geo = geoInfo(l.lat, l.lng);
  l.collections = collectionsOf(l);
  l.key = addressKey(l.street, l.number, l.postcode) || `${l.source}:${l.sourceId}`;
  return l;
}
