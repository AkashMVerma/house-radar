// House Radar front end: loads data/listings.json, syncs marks with the private marks repo, ranks by your likes.
const MARKS_REPO = 'AkashMVerma/house-radar-marks';
const MARKS_PATH = 'marks.json';
const EPC_SCORE = { 'A++': 7, 'A+': 6, A: 5, B: 4, C: 3, D: 2, E: 1, F: 0, G: 0 };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};

const state = {
  data: null,
  marks: {},
  sha: null,
  tab: 'best',
  coll: store.get('hr.coll', 'mol'), // 'mol' (Direction Mol) or 'leuven' (Near Leuven)
  type: store.get('hr.type', 'all'),
  sort: store.get('hr.sort', 'match'),
  maxPrice: +store.get('hr.maxPrice', 480000),
  token: store.get('hr.token', ''),
  who: store.get('hr.who', ''),
  marksError: null,
  showOption: !!store.get('hr.showOption', ''),
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const eur = (n) => '€' + Math.round(n).toLocaleString('nl-BE');
const SITE_NAMES = { immoweb: 'Immoweb', zimmo: 'Zimmo', immoscoop: 'Immoscoop', century21: 'Century 21', era: 'ERA', heylen: 'Heylen', realo: 'Realo', janstas: 'Jan Stas', marnix: 'Marnix', covas: 'Covas', homies: 'Homies', bondimmo: 'BOND immo', weinvest: 'We Invest', immolivit: "Immo Liv'it", ardes: 'Ardes', link: 'Listing' };

// ---------- marks (GitHub contents API) ----------
const gh = (path, opts = {}) =>
  fetch(`https://api.github.com/repos/${MARKS_REPO}/contents/${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${state.token}`, Accept: 'application/vnd.github+json', ...(opts.headers || {}) },
  });
const b64decode = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), (c) => c.charCodeAt(0)));
const b64encode = (s) => {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};

async function loadMarks() {
  if (!state.token) return;
  try {
    const r = await gh(MARKS_PATH);
    if (r.status === 404) { state.marks = {}; state.sha = null; return; }
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    const j = await r.json();
    state.sha = j.sha;
    state.marks = JSON.parse(b64decode(j.content)).marks || {};
    state.marksError = null;
  } catch (e) {
    state.marksError = `Couldn't load your marks (${e.message}). Check the access key in Settings.`;
  }
}

// A mark holds: status ('liked' | 'no' | none), applied {by, at, note}, option {by, at}, and a snapshot f of
// the listing (so Liked/Applied still show it after it disappears from the sites).
const emptyMark = (m) => !m || (!m.status && !m.applied && !m.option);

// change(mark) gets a copy of the current mark (or {}) and returns the new one; it is re-run on fresh data
// if someone else saved in between.
async function updateMark(key, change, listing, what) {
  const prevMarks = JSON.parse(JSON.stringify(state.marks));
  const apply = () => {
    const cur = JSON.parse(JSON.stringify(state.marks[key] || {}));
    const next = change(cur);
    if (listing) next.f = snapshot(listing);
    else if (cur.f) next.f = cur.f;
    if (emptyMark(next)) delete state.marks[key];
    else state.marks[key] = next;
  };
  apply();
  render();
  if (!state.token) { banner('Add your GitHub access key in Settings so marks are saved and shared.'); return; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const body = JSON.stringify({ updated: new Date().toISOString(), marks: state.marks }, null, 1);
    const r = await gh(MARKS_PATH, {
      method: 'PUT',
      body: JSON.stringify({ message: `${what} ${key} (${state.who || 'web'})`, content: b64encode(body), sha: state.sha || undefined }),
    });
    if (r.ok) { state.sha = (await r.json()).content.sha; return; }
    if (r.status === 409 || r.status === 422) {
      await loadMarks(); // someone else saved in between: take theirs, re-apply ours
      apply();
      continue;
    }
    state.marks = prevMarks;
    render();
    banner(`Couldn't save (GitHub said ${r.status}). Check the access key in Settings.`);
    return;
  }
}

const stamp = () => ({ by: state.who || 'someone', at: new Date().toISOString() });

function setStatus(key, status, listing) {
  updateMark(key, (m) => {
    if (m.status === status) { delete m.status; delete m.by; delete m.at; }
    else Object.assign(m, { status }, stamp());
    return m;
  }, listing, status);
}
function toggleApplied(key, listing) {
  const cur = state.marks[key]?.applied;
  if (cur) {
    if (!confirm(`Remove "applied" (marked by ${cur.by})?`)) return;
    updateMark(key, (m) => { delete m.applied; return m; }, listing, 'unapply');
    return;
  }
  const note = prompt('Applied. Add a note? (e.g. "visit Sat 10:00", "offer €450k") — optional', '');
  if (note === null) return;
  updateMark(key, (m) => { m.applied = { ...stamp(), note: note.trim() || undefined }; return m; }, listing, 'applied');
}
function toggleOption(key, listing) {
  updateMark(key, (m) => {
    if (m.option) delete m.option; else m.option = stamp();
    return m;
  }, listing, state.marks[key]?.option ? 'available' : 'under-option');
}

// ---------- ranking ----------
function snapshot(l) {
  return { type: l.type, price: l.price, plot: l.plot ?? null, living: l.living ?? null, bedrooms: l.bedrooms ?? null,
    year: l.year ?? null, epc: l.epc ?? null, lat: l.lat, lng: l.lng, station: l.geo?.station?.km ?? null,
    facades: l.facades ?? null, label: `${l.street || ''} ${l.number || ''}, ${l.town || ''}`.trim(),
    url: l.sources?.[0]?.url ?? null, photo: l.photo ?? null, collections: l.collections ?? null };
}
function kmBetween(a, b, c, d) {
  const r = (x) => (x * Math.PI) / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
// Similarity 0..1 between a listing (as snapshot) and a marked one.
function similarity(a, b) {
  let d2 = 0;
  const add = (x, y, scale, w = 1) => { if (x != null && y != null) d2 += w * ((x - y) / scale) ** 2; };
  add(a.price, b.price, 70000);
  add(a.plot && Math.log(a.plot), b.plot && Math.log(b.plot), 0.55);
  add(a.living, b.living, 60, 0.7);
  add(a.bedrooms, b.bedrooms, 1.2, 0.6);
  add(a.year, b.year, 22, 0.6);
  add(EPC_SCORE[a.epc], EPC_SCORE[b.epc], 1.6, 0.5);
  add(a.facades, b.facades, 1.2, 0.5);
  if (a.lat && b.lat) d2 += (kmBetween(a.lat, a.lng, b.lat, b.lng) / 14) ** 2;
  let s = Math.exp(-d2 / 2);
  if (a.type !== b.type) s *= 0.45;
  return s;
}
function scoreAll(listings) {
  const marks = Object.entries(state.marks);
  const liked = marks.filter(([, m]) => m.status === 'liked' && m.f).map(([, m]) => m.f);
  const nope = marks.filter(([, m]) => m.status === 'no' && m.f).map(([, m]) => m.f);
  for (const l of listings) {
    const f = snapshot(l);
    if (!liked.length) { l._score = null; continue; }
    const sims = liked.map((x) => similarity(f, x)).sort((a, b) => b - a);
    const pos = 0.7 * sims[0] + 0.3 * (sims[1] ?? sims[0]);
    const neg = nope.length ? Math.max(...nope.map((x) => similarity(f, x))) : 0;
    l._score = Math.max(0, Math.min(1, pos - 0.45 * Math.max(0, neg - pos * 0.5)));
  }
}

// ---------- render ----------
// "New" = first seen in the last 3 days, but not on the very first run (when everything is new).
const isNew = (l) => {
  if (!state.firstRun) state.firstRun = state.data.listings.reduce((m, x) => (x.firstSeen < m ? x.firstSeen : m), '9999');
  const days = (Date.parse(state.data.generatedAt) - Date.parse(l.firstSeen)) / 864e5;
  return days < 3 && l.firstSeen > state.firstRun;
};

// Marked listings that are no longer on any site (sold, withdrawn, or filtered out today), rebuilt from
// the snapshot saved with the mark, so Liked / Applied / Under option keep showing them.
function goneListings() {
  const live = new Set(state.data.listings.map((l) => l.key));
  return Object.entries(state.marks)
    .filter(([k, m]) => !live.has(k) && m.f && (m.status === 'liked' || m.applied || m.option))
    .map(([key, m]) => ({
      key, gone: true, type: m.f.type, price: m.f.price, plot: m.f.plot, living: m.f.living, bedrooms: m.f.bedrooms,
      year: m.f.year, epc: m.f.epc, lat: m.f.lat, lng: m.f.lng, facades: m.f.facades, photo: m.f.photo,
      label: m.f.label, firstSeen: (m.at || m.applied?.at || '').slice(0, 10), lastSeen: '',
      sources: m.f.url ? [{ site: 'link', url: m.f.url }] : [],
      collections: m.f.collections || null,
    }));
}

// Tabs: which listings each one shows.
const TAB_RULES = {
  best: (l, m) => !l.gone && m?.status !== 'no' && (state.showOption || !m?.option),
  new: (l, m) => !l.gone && isNew(l) && m?.status !== 'no' && (state.showOption || !m?.option),
  liked: (l, m) => m?.status === 'liked',
  applied: (l, m) => !!m?.applied,
  option: (l, m) => !!m?.option,
  hidden: (l, m) => !l.gone && m?.status === 'no',
};

// Collections: listings from before collections existed were all "Direction Mol".
const COLL_TEXT = {
  mol: 'Area: north to east of Leuven, up to Diest (32 km max), plus Geetbets and Boutersem.',
  leuven: 'Area: anywhere within ~40 min by e-bike from the Grote Markt (~10.7 km straight line, any direction).',
};
const collsOf = (l) => l.collections || ['mol'];
const inColl = (l, c = state.coll) => collsOf(l).includes(c);

function pool() {
  return [...state.data.listings, ...goneListings()].filter((l) => inColl(l));
}

function filtered() {
  const rule = TAB_RULES[state.tab] || TAB_RULES.best;
  const ls = pool().filter((l) => (state.type === 'all' || l.type === state.type) && (l.price ?? 0) <= state.maxPrice);
  let out = ls.filter((l) => rule(l, state.marks[l.key]));
  if (state.tab === 'applied') {
    return out.sort((a, b) => (state.marks[b.key].applied.at || '').localeCompare(state.marks[a.key].applied.at || ''));
  }
  // Listings missing the sorted-on value go last.
  const desc = (f) => (a, b) => (f(b) ?? -Infinity) - (f(a) ?? -Infinity);
  const asc = (f) => (a, b) => (f(a) ?? Infinity) - (f(b) ?? Infinity);
  const plotOrGarden = (l) => (l.type === 'apartment' ? l.garden ?? null : l.garden ?? l.plot ?? null);
  const by = {
    match: (a, b) => (b._score ?? -1) - (a._score ?? -1) || (b.firstSeen || '').localeCompare(a.firstSeen || ''),
    new: (a, b) => (b.firstSeen || '').localeCompare(a.firstSeen || '') || (b._score ?? 0) - (a._score ?? 0),
    price: asc((l) => l.price),
    priceDesc: desc((l) => l.price),
    ppm: asc((l) => (l.living ? l.price / l.living : null)),
    living: desc((l) => l.living),
    plot: desc(plotOrGarden),
    bedrooms: (a, b) => (b.bedrooms ?? 0) - (a.bedrooms ?? 0) || a.price - b.price,
    year: desc((l) => l.year),
    epc: (a, b) => (EPC_SCORE[b.epc] ?? -1) - (EPC_SCORE[a.epc] ?? -1) || (a.epcKwh ?? 999) - (b.epcKwh ?? 999),
    station: asc((l) => l.geo?.station?.km),
    leuven: asc((l) => (state.coll === 'leuven' ? l.geo?.centreKm : l.geo?.leuvenKm)),
    priceDrop: desc((l) => (l.previousPrice && l.previousPrice > l.price ? l.previousPrice - l.price : null)),
  }[state.sort] || ((a, b) => 0);
  return out.sort(by);
}

const fmtDate = (s) => (s ? new Date(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

function card(l) {
  const m = state.marks[l.key];
  const f = (txt, cls = '') => `<span class="fact ${cls}">${esc(txt)}</span>`;
  const facts = [
    l.type === 'apartment' ? f('Apartment') : f(l.subtype && l.subtype !== 'house' ? l.subtype : 'House'),
    l.bedrooms ? f(`${l.bedrooms} bed`) : '',
    l.living ? f(`${Math.round(l.living)} m² living`) : '',
    l.plot ? f(`${Math.round(l.plot)} m² plot`) : '',
    l.garden ? f(`${Math.round(l.garden)} m² garden`) : '',
    l.epc ? f(`EPC ${l.epc}`, 'epc') : l.epcKwh ? f(`${l.epcKwh} kWh/m²`, 'epc') : '',
    l.year ? f(`Built ${l.year}`) : '',
    l.renovationYear ? f(`Renovated ${l.renovationYear}`) : l.renovated ? f('Renovated') : '',
    l.facades ? f({ 4: 'Detached', 3: 'Semi-detached', 2: 'Terraced' }[l.facades] || `${l.facades} façades`) : '',
  ].join('');
  const st = l.geo?.station;
  const links = (l.sources || []).map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(SITE_NAMES[s.site] || s.site)}</a>`).join(' · ');
  const agency = (l.sources || []).map((s) => s.agency).find(Boolean);
  const score = l._score != null ? `<span class="match" title="How close this is to the houses you liked">${Math.round(l._score * 100)}% match</span>` : '';
  const photo = l.photo ? `<img src="${esc(l.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  const optBadge = m?.option ? `<span class="badge opt">Under option</span>` : '';
  const appliedBadge = m?.applied ? `<span class="badge applied">Applied</span>` : '';
  const goneBadge = l.gone ? `<span class="badge">No longer listed</span>` : '';
  const addr = l.gone ? esc(l.label || 'Address unknown')
    : `${esc([l.street, l.number].filter(Boolean).join(' ') || 'Address on request')} <span class="town">· ${esc(l.postcode || '')} ${esc(l.town || '')}</span>`;
  const notes = [
    m?.status ? `${m.status === 'liked' ? 'Liked' : 'Not interested'} by ${esc(m.by)} · ${fmtDate(m.at)}` : '',
    m?.applied ? `<b>Applied</b> by ${esc(m.applied.by)} · ${fmtDate(m.applied.at)}${m.applied.note ? ` — ${esc(m.applied.note)}` : ''}` : '',
    m?.option ? `<b>Under option</b> — flagged by ${esc(m.option.by)} · ${fmtDate(m.option.at)}` : '',
  ].filter(Boolean).map((x) => `<div class="who">${x}</div>`).join('');
  return `<article class="card ${m?.status === 'liked' ? 'liked' : m?.status === 'no' ? 'no' : ''} ${m?.option ? 'opt' : ''} ${m?.applied ? 'applied' : ''}">
    <a class="photo" href="${esc(l.sources?.[0]?.url)}" target="_blank" rel="noopener"><span class="ph">${esc(l.town || '')}</span>${photo}
      <span class="badges">${optBadge}${appliedBadge}${goneBadge}${!l.gone && isNew(l) ? '<span class="badge new">New</span>' : ''}${l.previousPrice ? '<span class="badge">Price changed</span>' : ''}${!l.gone && (Date.parse(state.data.generatedAt) - Date.parse(l.lastSeen)) / 864e5 > 2 ? `<span class="badge">Last checked ${esc(l.lastSeen)}</span>` : ''}</span>${score}</a>
    <div class="body">
      <div class="price">${l.price ? eur(l.price) : '—'}${l.previousPrice ? `<s>${eur(l.previousPrice)}</s>` : ''}${l.living ? `<span class="ppm">${eur(l.price / l.living)}/m²</span>` : ''}</div>
      <div class="addr">${addr}</div>
      <div class="facts">${facts}</div>
      <div class="muted">${st ? `${l.approxLocation ? '~' : ''}${st.km} km to ${esc(st.name)} station` : ''}${l.geo ? ` · ${l.approxLocation ? '~' : ''}${l.geo.leuvenKm} km from Leuven` : ''}${state.coll === 'leuven' && l.geo?.bikeMin != null ? ` · ~${l.geo.bikeMin} min by e-bike to the Grote Markt` : ''}${agency ? ` · ${esc(agency)}` : ''}</div>
      <div class="links">${links}</div>
      <div class="actions">
        <button class="like ${m?.status === 'liked' ? 'on' : ''}" data-key="${esc(l.key)}" data-act="liked">♥ Like</button>
        <button class="nope ${m?.status === 'no' ? 'on' : ''}" data-key="${esc(l.key)}" data-act="no">Not interested</button>
      </div>
      <div class="actions small">
        <button class="apply ${m?.applied ? 'on' : ''}" data-key="${esc(l.key)}" data-act="applied">${m?.applied ? '✓ Applied' : 'Applied'}</button>
        <button class="optbtn ${m?.option ? 'on' : ''}" data-key="${esc(l.key)}" data-act="option">${m?.option ? '✓ Under option' : 'Under option'}</button>
      </div>
      ${notes}
    </div>
  </article>`;
}

function render() {
  if (!state.data) return;
  scoreAll(state.data.listings);
  const items = filtered();
  const all = pool();
  const counts = Object.fromEntries(Object.entries(TAB_RULES).map(([t, rule]) => [t, all.filter((l) => rule(l, state.marks[l.key])).length]));
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === state.tab);
    b.innerHTML = `${b.textContent.replace(/\s*\d+$/, '')}<span class="n">${counts[b.dataset.tab]}</span>`;
  });
  document.querySelectorAll('#collSeg button').forEach((b) => {
    const c = b.dataset.coll;
    const n = state.data.listings.filter((l) => inColl(l, c) && state.marks[l.key]?.status !== 'no').length;
    b.classList.toggle('on', c === state.coll);
    b.innerHTML = `${b.textContent.replace(/\s*\d+$/, '')}<span class="n">${n}</span>`;
  });
  $('#areaText').textContent = COLL_TEXT[state.coll] || '';
  document.querySelectorAll('#typeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.type === state.type));
  $('#sort').value = state.sort;
  $('#maxPrice').value = state.maxPrice;
  $('#count').textContent = `${items.length} shown`;
  $('#showOption').checked = state.showOption;
  $('#showOptionWrap').hidden = !['best', 'new'].includes(state.tab);
  $('#list').innerHTML = items.length ? items.map(card).join('') : `<div class="empty">Nothing here yet.</div>`;
  if (state.marksError) banner(state.marksError);
}

function banner(msg) {
  const b = $('#banner');
  b.hidden = !msg;
  b.innerHTML = msg ? `${esc(msg)} <button class="ghost" id="bannerSettings">Settings</button>` : '';
  const btn = $('#bannerSettings');
  if (btn) btn.onclick = openSettings;
}

function header() {
  const d = state.data;
  const when = new Date(d.generatedAt);
  $('#updated').textContent = `Updated ${when.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${d.listings.length} listings`;
  $('#sources').innerHTML = d.sources
    .map((s) => `<span class="src ${s.ok ? '' : 'fail'}" title="${esc(s.error || '')}">${esc(SITE_NAMES[s.name] || s.name)}: ${s.ok ? s.kept + ' kept' : s.blocked ? 'blocked' : 'failed'}</span>`)
    .join('');
}

function openSettings() {
  $('#whoInput').value = state.who;
  $('#tokenInput').value = state.token;
  $('#settings').showModal();
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) { state.tab = t.dataset.tab; render(); }
  if (t.dataset.coll) { state.coll = t.dataset.coll; store.set('hr.coll', state.coll); render(); }
  if (t.dataset.type) { state.type = t.dataset.type; store.set('hr.type', state.type); render(); }
  if (t.dataset.act) {
    const key = t.dataset.key;
    const l = state.data.listings.find((x) => x.key === key); // undefined for listings no longer listed
    if (t.dataset.act === 'applied') toggleApplied(key, l);
    else if (t.dataset.act === 'option') toggleOption(key, l);
    else setStatus(key, t.dataset.act, l);
  }
});
$('#showOption').onchange = (e) => { state.showOption = e.target.checked; store.set('hr.showOption', state.showOption ? '1' : ''); render(); };
$('#sort').onchange = (e) => { state.sort = e.target.value; store.set('hr.sort', state.sort); render(); };
$('#maxPrice').onchange = (e) => { state.maxPrice = +e.target.value || 480000; store.set('hr.maxPrice', state.maxPrice); render(); };
$('#settingsBtn').onclick = openSettings;
$('#saveSettings').onclick = async () => {
  state.who = $('#whoInput').value.trim();
  state.token = $('#tokenInput').value.trim();
  store.set('hr.who', state.who);
  store.set('hr.token', state.token);
  banner('');
  await loadMarks();
  render();
};

// ---------- boot ----------
(async () => {
  const r = await fetch(`data/listings.json?v=${Date.now()}`);
  state.data = await r.json();
  header();
  if (!state.token) banner('Add your GitHub access key in Settings to see and share your likes, and to rank listings by them.');
  await loadMarks();
  render();
})();
