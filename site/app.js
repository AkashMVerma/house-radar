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
  type: store.get('hr.type', 'all'),
  sort: store.get('hr.sort', 'match'),
  maxPrice: +store.get('hr.maxPrice', 480000),
  token: store.get('hr.token', ''),
  who: store.get('hr.who', ''),
  marksError: null,
};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const eur = (n) => '€' + Math.round(n).toLocaleString('nl-BE');
const SITE_NAMES = { immoweb: 'Immoweb', zimmo: 'Zimmo', immoscoop: 'Immoscoop', century21: 'Century 21', era: 'ERA', heylen: 'Heylen', realo: 'Realo', janstas: 'Jan Stas', marnix: 'Marnix', covas: 'Covas', homies: 'Homies', bondimmo: 'BOND immo', weinvest: 'We Invest', immolivit: "Immo Liv'it" };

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

async function saveMark(key, status, listing) {
  const prevMarks = JSON.parse(JSON.stringify(state.marks));
  if (status) state.marks[key] = { status, by: state.who || 'someone', at: new Date().toISOString(), f: snapshot(listing) };
  else delete state.marks[key];
  render();
  if (!state.token) { banner('Add your GitHub access key in Settings so marks are saved and shared.'); return; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const body = JSON.stringify({ updated: new Date().toISOString(), marks: state.marks }, null, 1);
    const r = await gh(MARKS_PATH, {
      method: 'PUT',
      body: JSON.stringify({ message: `${status || 'clear'} ${key} (${state.who || 'web'})`, content: b64encode(body), sha: state.sha || undefined }),
    });
    if (r.ok) { state.sha = (await r.json()).content.sha; return; }
    if (r.status === 409 || r.status === 422) {
      // Someone else saved in between: reload theirs, re-apply ours.
      const mine = state.marks[key];
      await loadMarks();
      if (mine) state.marks[key] = mine; else delete state.marks[key];
      continue;
    }
    state.marks = prevMarks;
    render();
    banner(`Couldn't save (GitHub said ${r.status}). Check the access key in Settings.`);
    return;
  }
}

// ---------- ranking ----------
function snapshot(l) {
  return { type: l.type, price: l.price, plot: l.plot ?? null, living: l.living ?? null, bedrooms: l.bedrooms ?? null,
    year: l.year ?? null, epc: l.epc ?? null, lat: l.lat, lng: l.lng, station: l.geo?.station?.km ?? null,
    facades: l.facades ?? null, label: `${l.street || ''} ${l.number || ''}, ${l.town || ''}`.trim() };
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

function filtered() {
  const ls = state.data.listings.filter((l) => (state.type === 'all' || l.type === state.type) && l.price <= state.maxPrice);
  const mark = (l) => state.marks[l.key]?.status;
  let out;
  if (state.tab === 'liked') out = ls.filter((l) => mark(l) === 'liked');
  else if (state.tab === 'hidden') out = ls.filter((l) => mark(l) === 'no');
  else if (state.tab === 'new') out = ls.filter((l) => isNew(l) && mark(l) !== 'no');
  else out = ls.filter((l) => mark(l) !== 'no');
  // Listings missing the sorted-on value go last.
  const desc = (f) => (a, b) => (f(b) ?? -Infinity) - (f(a) ?? -Infinity);
  const asc = (f) => (a, b) => (f(a) ?? Infinity) - (f(b) ?? Infinity);
  const plotOrGarden = (l) => (l.type === 'apartment' ? l.garden ?? null : l.garden ?? l.plot ?? null);
  const by = {
    match: (a, b) => (b._score ?? -1) - (a._score ?? -1) || b.firstSeen.localeCompare(a.firstSeen),
    new: (a, b) => b.firstSeen.localeCompare(a.firstSeen) || (b._score ?? 0) - (a._score ?? 0),
    price: asc((l) => l.price),
    priceDesc: desc((l) => l.price),
    ppm: asc((l) => (l.living ? l.price / l.living : null)),
    living: desc((l) => l.living),
    plot: desc(plotOrGarden),
    bedrooms: (a, b) => (b.bedrooms ?? 0) - (a.bedrooms ?? 0) || a.price - b.price,
    year: desc((l) => l.year),
    epc: (a, b) => (EPC_SCORE[b.epc] ?? -1) - (EPC_SCORE[a.epc] ?? -1) || (a.epcKwh ?? 999) - (b.epcKwh ?? 999),
    station: asc((l) => l.geo?.station?.km),
    leuven: asc((l) => l.geo?.leuvenKm),
    priceDrop: desc((l) => (l.previousPrice && l.previousPrice > l.price ? l.previousPrice - l.price : null)),
  }[state.sort] || ((a, b) => 0);
  return out.sort(by);
}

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
  return `<article class="card ${m?.status === 'liked' ? 'liked' : m?.status === 'no' ? 'no' : ''}">
    <a class="photo" href="${esc(l.sources?.[0]?.url)}" target="_blank" rel="noopener"><span class="ph">${esc(l.town || '')}</span>${photo}
      <span class="badges">${isNew(l) ? '<span class="badge new">New</span>' : ''}${l.previousPrice ? '<span class="badge">Price changed</span>' : ''}${(Date.parse(state.data.generatedAt) - Date.parse(l.lastSeen)) / 864e5 > 2 ? `<span class="badge">Last checked ${esc(l.lastSeen)}</span>` : ''}</span>${score}</a>
    <div class="body">
      <div class="price">${eur(l.price)}${l.previousPrice ? `<s>${eur(l.previousPrice)}</s>` : ''}${l.living ? `<span class="ppm">${eur(l.price / l.living)}/m²</span>` : ''}</div>
      <div class="addr">${esc([l.street, l.number].filter(Boolean).join(' ') || 'Address on request')} <span class="town">· ${esc(l.postcode || '')} ${esc(l.town || '')}</span></div>
      <div class="facts">${facts}</div>
      <div class="muted">${st ? `${st.km} km to ${esc(st.name)} station` : ''}${l.geo ? ` · ${l.geo.leuvenKm} km from Leuven` : ''}${agency ? ` · ${esc(agency)}` : ''}</div>
      <div class="links">${links}</div>
      <div class="actions">
        <button class="like ${m?.status === 'liked' ? 'on' : ''}" data-key="${esc(l.key)}" data-act="liked">♥ Like</button>
        <button class="nope ${m?.status === 'no' ? 'on' : ''}" data-key="${esc(l.key)}" data-act="no">Not interested</button>
      </div>
      ${m ? `<div class="who">${m.status === 'liked' ? 'Liked' : 'Hidden'} by ${esc(m.by)} · ${new Date(m.at).toLocaleDateString('en-GB')}</div>` : ''}
    </div>
  </article>`;
}

function render() {
  if (!state.data) return;
  scoreAll(state.data.listings);
  const items = filtered();
  const all = state.data.listings;
  const counts = {
    best: all.filter((l) => state.marks[l.key]?.status !== 'no').length,
    new: all.filter((l) => isNew(l) && state.marks[l.key]?.status !== 'no').length,
    liked: all.filter((l) => state.marks[l.key]?.status === 'liked').length,
    hidden: all.filter((l) => state.marks[l.key]?.status === 'no').length,
  };
  document.querySelectorAll('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === state.tab);
    b.innerHTML = `${b.textContent.replace(/\s*\d+$/, '')}<span class="n">${counts[b.dataset.tab]}</span>`;
  });
  document.querySelectorAll('#typeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.type === state.type));
  $('#sort').value = state.sort;
  $('#maxPrice').value = state.maxPrice;
  $('#count').textContent = `${items.length} shown`;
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
  if (t.dataset.type) { state.type = t.dataset.type; store.set('hr.type', state.type); render(); }
  if (t.dataset.act) {
    const l = state.data.listings.find((x) => x.key === t.dataset.key);
    const cur = state.marks[t.dataset.key]?.status;
    saveMark(t.dataset.key, cur === t.dataset.act ? null : t.dataset.act, l);
  }
});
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
