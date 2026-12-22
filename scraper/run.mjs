// House Radar daily run: fetch every source, filter, merge duplicates, write site/data/listings.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { SOURCES, CRITERIA, AREA, NEAR_LEUVEN, COLLECTIONS } from './config.mjs';
import { makeHttp, finalize, rejectReason, slug } from './lib.mjs';

const ROOT = new URL('../', import.meta.url);
const CACHE_FILE = new URL('data/cache.json', ROOT);
const OUT_FILE = new URL('site/data/listings.json', ROOT);
const CACHE_DAYS = 10; // detail pages are re-read after this many days (price changes, sold)
const ORDER = ['immoweb', 'zimmo', 'immoscoop', 'century21', 'era', 'heylen', 'realo', 'janstas', 'marnix', 'covas', 'homies', 'bondimmo', 'weinvest', 'immolivit', 'ardes'];
const only = process.argv.slice(2).filter((a) => !a.startsWith('-'));

const readJson = (u, d) => (existsSync(u) ? JSON.parse(readFileSync(u, 'utf8')) : d);
const today = new Date().toISOString().slice(0, 10);
const now = Date.now();

const CACHE_VERSION = 3; // bump when a source's parsing changes, to re-read detail pages
let cacheAll = readJson(CACHE_FILE, {});
if (cacheAll._v !== CACHE_VERSION) cacheAll = { _v: CACHE_VERSION };
const prev = readJson(OUT_FILE, { listings: [] });
const prevByKey = new Map(prev.listings.map((l) => [l.key, l]));

const parse = (html) => parseHTML(html).document;
const runlog = [];
const _log = console.log;
console.log = (...a) => { runlog.push(a.join(' ')); _log(...a); };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function runSource(name) {
  const stats = { requests: 0 };
  const raw = cacheAll[name] || {};
  // drop stale cache entries
  const cache = Object.fromEntries(Object.entries(raw).filter(([, v]) => v && now - (v._at || 0) < CACHE_DAYS * 864e5));
  const before = new Set(Object.keys(cache));
  const mod = await import(`./sources/${name}.mjs`);
  const t0 = Date.now();
  try {
    const items = await mod.default({ http: makeHttp(stats), parse, cache, log });
    // spread expiry over 4 days so re-reads don't all land on the same day
    for (const [k, v] of Object.entries(cache)) if (!before.has(k) && v) v._at = now - Math.random() * 4 * 864e5;
    cacheAll[name] = cache;
    return { name, ok: true, items, requests: stats.requests, seconds: Math.round((Date.now() - t0) / 1000) };
  } catch (e) {
    for (const [k, v] of Object.entries(cache)) if (!before.has(k) && v) v._at = now;
    cacheAll[name] = cache;
    log(`${name} FAILED: ${e.message}`);
    return { name, ok: false, blocked: !!e.blocked, error: String(e.message).slice(0, 200), items: [], requests: stats.requests };
  }
}

const names = ORDER.filter((n) => SOURCES[n] && (!only.length || only.includes(n)));
const results = await Promise.all(names.map(runSource));

// Filter and merge
const rejected = {};
const merged = new Map();
for (const r of results) {
  let kept = 0;
  r.dropped = {};
  for (const raw of r.items) {
    const l = finalize({ ...raw });
    const why = raw.underOption ? 'under option' : rejectReason(l);
    if (why) {
      rejected[why] = (rejected[why] || 0) + 1;
      r.dropped[why] = (r.dropped[why] || 0) + 1;
      continue;
    }
    kept++;
    const link = { site: l.source, url: l.url, agency: l.agency || null };
    const cur = merged.get(l.key);
    if (!cur) {
      merged.set(l.key, { ...l, sources: [link] });
    } else {
      if (!cur.sources.some((s) => s.site === link.site)) cur.sources.push(link);
      for (const [k, v] of Object.entries(l)) if ((cur[k] === null || cur[k] === undefined || cur[k] === '') && v != null) cur[k] = v;
    }
  }
  r.kept = kept;
  if (r.items.length) log(`${r.name}: kept ${kept} of ${r.items.length}; dropped ${JSON.stringify(r.dropped)}`);
}

// Carry over listings from sources that failed this run, so a blocked site doesn't empty the page.
// Same for sources not run this time (the Mac runs only the sites that block GitHub, and vice versa).
const okNow = new Set(results.filter((r) => r.ok).map((r) => r.name));
const notFresh = (site) => !okNow.has(site);
for (const p of prev.listings) {
  const keep = p.sources.filter((s) => notFresh(s.site));
  if (!keep.length) continue;
  const cur = merged.get(p.key);
  if (cur) {
    for (const s of keep) if (!cur.sources.some((x) => x.site === s.site)) cur.sources.push(s);
  } else {
    const again = finalize({ ...p, source: keep[0].site, sourceId: p.key });
    again.key = p.key;
    if (!rejectReason(again)) merged.set(p.key, { ...again, sources: keep, carriedOver: true }); // re-check against today's criteria
  }
}

// A row of 3+ houses on one street with no build year is almost always a new-build project
// whose listings don't say "nieuwbouw" (e.g. Mgr. Raeymaekersstraat 115-123, Westmeerbeek).
{
  const groups = new Map();
  for (const l of merged.values()) {
    if (l.type !== 'house' || l.year || !l.street) continue;
    const g = `${slug(l.street)}|${l.postcode}`;
    groups.set(g, [...(groups.get(g) || []), l.key]);
  }
  for (const keys of groups.values()) if (keys.length >= 3) {
    for (const k of keys) merged.delete(k);
    rejected['new build'] = (rejected['new build'] || 0) + keys.length;
  }
}

const fields = ['key', 'type', 'subtype', 'street', 'number', 'postcode', 'town', 'lat', 'lng', 'price', 'bedrooms',
  'living', 'plot', 'garden', 'hasGarden', 'epc', 'epcKwh', 'year', 'renovationYear', 'renovated', 'facades', 'photo', 'geo', 'sources', 'carriedOver', 'approxLocation', 'collections'];
const listings = [...merged.values()].map((l) => {
  const o = Object.fromEntries(fields.filter((f) => l[f] !== undefined && l[f] !== null).map((f) => [f, l[f]]));
  const p = prevByKey.get(l.key);
  o.firstSeen = p?.firstSeen || today;
  o.lastSeen = l.carriedOver ? p?.lastSeen || today : today;
  if (p && p.price && l.price && p.price !== l.price) o.previousPrice = p.price;
  else if (p?.previousPrice) o.previousPrice = p.previousPrice;
  return o;
});
listings.sort((a, b) => (b.firstSeen || '').localeCompare(a.firstSeen || '') || a.price - b.price);

const out = {
  generatedAt: new Date().toISOString(),
  criteria: { ...CRITERIA, area: AREA, nearLeuven: NEAR_LEUVEN, collections: COLLECTIONS },
  sources: results.map(({ items, ...r }) => ({ ...r, found: items.length })),
  rejected,
  listings,
};
mkdirSync(new URL('site/data/', ROOT), { recursive: true });
mkdirSync(new URL('data/', ROOT), { recursive: true });
writeFileSync(OUT_FILE, JSON.stringify(out, null, 1));
writeFileSync(CACHE_FILE, JSON.stringify(cacheAll));

log(`done: ${listings.length} listings`, JSON.stringify(out.sources.map((s) => [s.name, s.ok ? s.kept : 'FAILED'])));
log('dropped:', JSON.stringify(rejected));
writeFileSync(new URL('site/data/runlog.txt', ROOT), runlog.join('\n') + '\n');
if (results.every((r) => !r.ok)) process.exit(1);
