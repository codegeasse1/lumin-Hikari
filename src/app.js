const $ = (s, r = document) => r.querySelector(s), api = window.hikari.call;
// One-time library migration from the Lumen era (localStorage keys renamed).
try {
  for (const k of ['fav', 'cw', 'pos', 'sub']) {
    const o = 'lumen:' + k, n = 'hikari:' + k;
    if (localStorage.getItem(n) == null && localStorage.getItem(o) != null) localStorage.setItem(n, localStorage.getItem(o));
  }
} catch {}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, tab = 'home';
// Hero detail cache: meta:full (TMDB/Cinemeta) results persist across tab
// switches and home rebuilds, so the hero paints instantly from cache instead
// of refetching + flashing every time you leave and come back. 24h TTL.
const HERO_FULL_TTL = 24 * 3600 * 1000;
const heroFullCache = new Map();
const heroFullKey = (item) => `${item.type === 'movie' ? 'movie' : 'series'}|${item.name || ''}|${item.year || ''}|${item.tmdb || ''}`;
const heroFullGet = (item) => { try { const e = heroFullCache.get(heroFullKey(item)); if (e && Date.now() - e.ts < HERO_FULL_TTL) return e.full; } catch {} return null; };
const heroFullSet = (item, full) => { try { heroFullCache.set(heroFullKey(item), { ts: Date.now(), full }); if (heroFullCache.size > 200) heroFullCache.delete(heroFullCache.keys().next().value); } catch {} };
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200); };
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
const refresh = async () => { S = await api('store:get'); };

const card = (m) => `<div class="card" tabindex="0" data-m='${esc(JSON.stringify({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: m.base, src: m.src, tmdb: m.tmdb }))}'><div class="img" style="background-image:url('${esc(m.poster || '')}')"><span class="cbadge">${esc((m.type || '').toLowerCase() === 'series' ? 'SERIES' : 'MOVIE')}</span></div><p>${esc(m.name)}</p><small>${esc(m.releaseInfo || m.year || m.src || '')}</small></div>`;
const favList = () => { try { return JSON.parse(localStorage.getItem(pk('fav'))) || []; } catch { return []; } };
const isFav = (m) => favList().some(x => String(x.id) === String(m.id));
const toggleFav = (m) => { let f = favList(); f = isFav(m) ? f.filter(x => String(x.id) !== String(m.id)) : [{ id: m.id, type: m.type, name: m.name, poster: m.poster, base: m.base, src: m.src, tmdb: m.tmdb }, ...f]; localStorage.setItem(pk('fav'), JSON.stringify(f)); };
// ---------- profiles: every profile owns its own library namespace ----------
const profAll = () => { try { const a = JSON.parse(localStorage.getItem('hikari:profiles')) || []; return a.length ? a : [{ id: 'default', name: 'M' }]; } catch { return [{ id: 'default', name: 'M' }]; } };
const profId = () => localStorage.getItem('hikari:profile') || 'default';
const profName = () => (profAll().find(p => p.id === profId()) || { name: 'M' }).name || 'M';
const pk = (k) => 'hikari:' + profId() + ':' + k;
try {
  if (!localStorage.getItem('hikari:profiles')) localStorage.setItem('hikari:profiles', JSON.stringify([{ id: 'default', name: 'M' }]));
  if (!localStorage.getItem('hikari:profile')) localStorage.setItem('hikari:profile', 'default');
  // one-time: the shared library becomes the default profile's library
  for (const k of ['fav', 'cw', 'pos', 'sub']) { const o = 'hikari:' + k, n = 'hikari:default:' + k; if (localStorage.getItem(n) == null && localStorage.getItem(o) != null) localStorage.setItem(n, localStorage.getItem(o)); }
} catch {}
const paintAvatar = () => { try { const a = document.getElementById('avatar'); if (a) a.textContent = String(profName()).trim().slice(0, 1).toUpperCase() || 'M'; } catch {} };
const bindCards = (root) => root.querySelectorAll('.card').forEach(c => { c.onclick = () => openDetail(JSON.parse(c.dataset.m)); c.onkeydown = (e) => { if (e.key === 'Enter') openDetail(JSON.parse(c.dataset.m)); }; });

// ---------- providers / feed ----------
const PKEY = (kind, id) => kind + ':' + id;
const PSPLIT = (k) => { const i = String(k).indexOf(':'); return { kind: k.slice(0, i), id: k.slice(i + 1) }; };
function installedProviders() {
  // Union of everything the user installed (store) enriched with live engine
  // data when available — so an installed extension is always selectable,
  // even while its engine is still starting.
  const out = [], seen = new Set();
  const liveCs = {}, liveHk = {};
  for (const p of (S.csProviders || [])) liveCs[String(p.name).toLowerCase()] = p;
  for (const p of (S.hkProviders || [])) { liveHk[String(p.id).toLowerCase()] = p; if (p.name) liveHk[String(p.name).toLowerCase()] = p; }
  const guessTypes = (t) => { const s = String(t || '').toLowerCase(), r = []; if (/movie/.test(s)) r.push('movie'); if (/tv|series|show/.test(s)) r.push('series'); if (/anime/.test(s)) r.push('anime'); if (/doc/.test(s)) r.push('doc'); if (/live/.test(s)) r.push('live'); return r; };
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    if (!p.installed) continue;
    const live = csLiveFor(p.name), key = PKEY('cs', p.name);
    if (seen.has(key)) continue; seen.add(key);
    out.push({ kind: 'cs', id: p.name, name: p.name, sub: (live && live.lang) || 'cloudstream', live: !!live,
      types: live ? (live.types || []) : [...new Set((p.tvTypes || []).flatMap(guessTypes))],
      cats: live ? (live.mainPage || []).map(m => m.name) : [] });
  }
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    if (!p.installed) continue;
    const lives = hkLiveListFor(p.name), live = lives[0], id = (live && live.id) || p.name, key = PKEY('hk', id);
    if (seen.has(key)) continue; seen.add(key);
    out.push({ kind: 'hk', id, name: p.name, sub: 'hikari', live: !!live,
      types: live ? (live.types || []).map(t => String(t).toLowerCase()) : [...new Set((p.tvTypes || []).flatMap(guessTypes))],
      cats: live ? (live.catalogs || []).map(c => c.name) : [] });
  }
  for (const r of (S.nuvio || [])) for (const s of (r.scrapers || [])) {
    if (!s.installed) continue;
    const key = PKEY('nv', s.id);
    if (seen.has(key)) continue; seen.add(key);
    const types = [...new Set((s.supportedTypes || []).flatMap(t => { const l = String(t).toLowerCase(); return l === 'tv' ? ['series'] : (/movie|series|anime|doc|live/.test(l) ? [l] : []); }))];
    out.push({ kind: 'nv', id: s.id, name: s.name || s.id, sub: 'nuvio', live: true, types, cats: [] });
  }
  for (const a of (S.addons || [])) {
    const key = PKEY('st', a.base);
    if (seen.has(key)) continue; seen.add(key);
    const cts = [...new Set((a.manifest.catalogs || []).map(c => String(c.type || '').toLowerCase()).filter(Boolean))];
    out.push({ kind: 'st', id: a.base, name: a.manifest.name || a.base, sub: 'stremio', live: true,
      types: cts.flatMap(t => t === 'tv' ? ['series'] : [t]), cats: (a.manifest.catalogs || []).map(c => c.id) });
  }
  for (const p of (S.csProviders || [])) { const k = PKEY('cs', p.name); if (!seen.has(k)) { seen.add(k); out.push({ kind: 'cs', id: p.name, name: p.name, sub: p.lang || 'cs3', live: true, types: p.types || [], cats: (p.mainPage || []).map(m => m.name) }); } }
  for (const p of (S.hkProviders || [])) { const k = PKEY('hk', p.id); if (!seen.has(k)) { seen.add(k); out.push({ kind: 'hk', id: p.id, name: p.name, sub: 'hikari', live: true, types: (p.types || []).map(t => String(t).toLowerCase()), cats: (p.catalogs || []).map(c => c.name) }); } }
  return out;
}
const selProv = () => (S.settings && S.settings.selProv) || 'all';
// Search has its OWN provider scope — picking one here never changes Home.
const searchProv = () => (S.settings && S.settings.searchProv) || 'all';
const multiOn = () => !!(S.settings && S.settings.multiFeed);
function tickedCs() { try { if (typeof csActive === 'function') { const a = csActive(); if (a && a.length) return a; } } catch {} return (S.csProviders || []).map(p => p.name); }
function tickedHk() { try { if (typeof hkActive === 'function') { const a = hkActive(); if (a && a.length) return a; } } catch {} return (S.hkProviders || []).map(p => p.id); }
function orderedFeed() {
  const off = new Set((S.settings && S.settings.feedOff) || []);
  const keys = [...tickedCs().map(n => PKEY('cs', n)), ...tickedHk().map(n => PKEY('hk', n))].filter(k => !off.has(k));
  const want = ((S.settings && S.settings.feedOrder) || []).filter(k => keys.includes(k));
  for (const k of keys) if (!want.includes(k)) want.push(k);
  return want.map(k => ({ key: k, ...PSPLIT(k) }));
}

// Kick JVM engines from the renderer so installed catalogues never wait on a
// boot the user never triggered. Guarded: main auto-starts at launch; this only
// covers engines that are down/failed, and never stacks concurrent boots.
function ensureEngines() {
  if (startingEngines) return;
  let wantCs = false, wantHk = false;
  try { wantCs = !S.csRunning && (S.cs3 || []).some(r => (r.plugins || []).some(p => p.installed)); } catch {}
  try { wantHk = !S.hkRunning && (S.hikari || []).some(r => (r.plugins || []).some(p => p.installed)); } catch {}
  if (!wantCs && !wantHk) return;
  startingEngines = true;
  (async () => {
    const jobs = [];
    if (wantCs) jobs.push(api('cs:start').then(st => { if (Array.isArray(st)) S.csProviders = st; S.csRunning = true; }).catch(e => { S.csErr = e.message; }));
    if (wantHk) jobs.push(api('hk:start').then(st => { if (Array.isArray(st)) S.hkProviders = st; S.hkRunning = true; }).catch(e => { S.hkErr = e.message; }));
    await Promise.all(jobs);
    startingEngines = false;
  })().catch(() => { startingEngines = false; });
}

// Match an installed plugin name against engine load-error strings
// ("ChikiAnimation.jar: ..." etc) so a dead extension says FAILED, never "starting".
const normName = (s) => String(s || '').toLowerCase().replace(/\.jar$/i, '').replace(/[^a-z0-9]+/g, '');
const hkFailFor = (pname) => {
  const n = normName(pname);
  if (!n) return null;
  return (S.hkErrors || []).find(e => { const m = normName(String(e).split(':')[0]); return m && (m.includes(n) || n.includes(m)); }) || null;
};
// A failed CloudStream plugin must say FAILED, never "starting".
const csFailFor = (fname) => {
  const n = normName(fname);
  if (!n) return null;
  return (S.csErrors || []).find(e => { const m = normName(String(e).split(':')[0]); return m && (m.includes(n) || n.includes(m)); }) || null;
};
// Best-match score between an installed plugin name and a live provider name.
// Stored file->live mappings can over-attribute (parallel engine loads all
// credited every provider to every file), so when several mapped candidates
// exist we must pick the name that actually matches — never blindly the first
// (that bug pinned every provider's Home rows + hero to 5movierulz).
const liveScore = (installedLower, liveLower) => {
  if (!installedLower || !liveLower) return 9;
  if (liveLower === installedLower) return 0;
  const a = installedLower.replace(/[^a-z0-9]+/g, ''), b = liveLower.replace(/[^a-z0-9]+/g, '');
  if (a && a === b) return 0;
  if (a && b && (a.includes(b) || b.includes(a))) return 1;
  return 2;
};
// Live-engine lookups that survive renames: an installed plugin links to its
// live provider through the recorded file->live mapping (built at load time),
// falling back to exact name match. Returns the live provider object or null.
const csLiveFor = (installedName) => {
  const n = String(installedName).toLowerCase();
  const cands = [];
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    if (String(p.name).toLowerCase() !== n) continue;
    for (const ln of (p.liveNames || [])) { const hit = (S.csProviders || []).find(x => x.name === ln); if (hit && !cands.includes(hit)) cands.push(hit); }
  }
  if (cands.length) { cands.sort((x, y) => liveScore(n, String(x.name || '').toLowerCase()) - liveScore(n, String(y.name || '').toLowerCase())); return cands[0]; }
  return (S.csProviders || []).find(x => String(x.name).toLowerCase() === n) || null;
};
const hkLiveListFor = (installedName) => {
  const n = String(installedName).toLowerCase(), out = [];
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    if (String(p.name).toLowerCase() !== n) continue;
    for (const id of (p.liveIds || [])) { const hit = (S.hkProviders || []).find(x => x.id === id); if (hit && !out.includes(hit)) out.push(hit); }
  }
  if (!out.length) { const hit = (S.hkProviders || []).find(x => String(x.name || '').toLowerCase() === n); if (hit) out.push(hit); }
  else out.sort((x, y) => liveScore(n, String(x.name || '').toLowerCase()) - liveScore(n, String(y.name || '').toLowerCase()));
  return out;
};
// Reverse maps: live provider name/id -> installed plugin name (for pend keys
// so a live row clears the right "starting" placeholder).
const csInstalledFor = (liveName) => {
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    if ((p.liveNames || []).includes(liveName)) return p.name;
  }
  return liveName;
};
const hkInstalledFor = (liveId) => {
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    if ((p.liveIds || []).includes(liveId)) return p.name;
  }
  return null;
};

// "Engine starting…" placeholders for installed-but-not-live providers, so
// the user sees what is coming instead of a missing catalogue.
// A provider the engine FAILED to load is labelled FAILED with the reason —
// it will never become live on its own, so "starting" would be a lie.
function pendingEngineHtml() {
  const out = [];
  const liveCs = new Set((S.csProviders || []).map(p => String(p.name).toLowerCase()));
  const liveHk = new Set((S.hkProviders || []).flatMap(p => [String(p.id).toLowerCase(), String(p.name || '').toLowerCase()]));
  const csMappedLive = new Set();
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    if (!p.installed || !(p.liveNames || []).some(n => liveCs.has(String(n).toLowerCase()))) continue;
    csMappedLive.add(String(p.name).toLowerCase());
  }
  const hkMappedLive = new Set();
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    const ids = (p.liveIds || []).map(x => String(x).toLowerCase());
    if (!p.installed || !ids.some(id => liveHk.has(id))) continue;
    hkMappedLive.add(String(p.name).toLowerCase());
  }
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    const n = String(p.name).toLowerCase();
    if (!p.installed || liveCs.has(n) || csMappedLive.has(n)) continue;
    out.push({ kind: 'cs', name: p.name, fail: csFailFor(p.name) });
  }
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    const n = String(p.name).toLowerCase();
    // Bridged jars run inside the shared backend — their rows render as
    // normal rows, so no placeholder may claim anything is missing.
    if (!p.installed || p.bridgedCs || liveHk.has(n) || hkMappedLive.has(n)) continue;
    out.push({ kind: 'hk', name: p.name, fail: hkFailFor(p.name) });
  }
  if (!out.length) return '';
  return out.map(o => `<div data-pending="${o.kind}:${esc(o.name.toLowerCase())}"><div class="rowhead"><h2>${esc(o.name)}</h2><span class="sp"></span><button class="btn sm ghost" data-cfverify="${esc(o.name)}" title="Cloudflare check for ${esc(o.name)}">🌐</button><button class="btn sm ghost" data-retryeng="${o.kind}">Retry</button></div>${o.fail ? `<div class="empty err">Failed to load: ${esc(String(o.fail).slice(0, 300))}</div>` : `<div class="empty">Loading…</div>`}</div>`).join('');
}

// Upgrade the home hero to a high-quality TMDB backdrop once rows have loaded.
async function enrichHero(item) {
  try {
    if (!item || document.querySelector('.feat.tmdbup')) return;
    const type = item.type === 'movie' ? 'movie' : 'series';
    const full = heroFullGet(item) || await api('meta:full', item.name, type, item.year, null, item.tmdb || null);
    if (full && !heroFullGet(item)) heroFullSet(item, full);
    const f = document.querySelector('.feat'); if (!f || !document.body.contains(f)) return;
    const bg = full.meta.backdrop || (full.slides || [])[0] || item.background || item.poster;
    if (bg) f.style.backgroundImage = `url('${bg}')`;
    if (full.meta.rating) {
      const h1 = f.querySelector('h1');
      if (h1 && !f.querySelector('.htag')) { const s = document.createElement('div'); s.className = 'htag'; s.innerHTML = `<span class="tag">TMDB ${Number(full.meta.rating).toFixed(1)}</span>${(full.meta.genres || []).slice(0, 3).map(esc).join(' · ')}`; h1.after(s); }
    }
    f.classList.add('tmdbup');
  } catch {}
}

async function viewHome() {
  const v = $('#view');
  // Fast path: this exact home view was parked when you left the tab or opened a title -> put it
  // back instantly, no refetch. Only reload if a pending engine finished loading while away.
  if (homeAlive && homeAlive.key === homeKey() && homeAlive.holder) {
    const pendCleared = homeAlive.hasPending && homeSig() !== homeAlive.sig;
    if (!pendCleared) {
      const stash = homeAlive; homeAlive = null;
      v.onscroll = null;
      v.innerHTML = '';
      v.append(...stash.holder.childNodes);
      v.scrollTop = stash.scroll || 0;
      try { window.__heroRestart && window.__heroRestart(); } catch {}
      armPoll();
      return;
    }
  }
  v.onscroll = null;
  v.scrollTop = 0;
  v.style.overflowY = 'auto';
  try { clearInterval(homePoll); } catch {} homePoll = null;
  const provs = installedProviders();
  const sel = selProv();
  const selName = sel === 'all' ? 'All' : ((provs.find(p => PKEY(p.kind, p.id) === sel) || {}).name || 'All');
  v.innerHTML = `<div class="homebar"><h1>Discover</h1><div style="display:flex;gap:8px;align-items:center"><button class="provpill" id="provpill"><span class="dot"></span>${esc(selName)} ▾</button><button class="provpill" id="cfglobe" title="Cloudflare check — if a provider shows empty / 403, tap 🌐, solve 'Verify you are human' in the window, close it, rows reload">🌐</button></div></div><div id="rows"><div class="empty">Loading…</div></div>`;
  $('#provpill').onclick = openProvDialog;
  $('#cfglobe').onclick = () => cfVerifyForHome();
  // Pull fresh live-engine state in parallel without blocking cached paint.
  await Promise.all([
    api('cs:status').then(st => { if (st && st.providers) S.csProviders = st.providers; S.csRunning = !!(st && st.running); S.csStarting = !!(st && st.starting); if (st && st.errors) S.csErrors = st.errors; S.csErr = (st && st.err) || S.csErr || ''; }).catch(() => {}),
    api('hk:status').then(st => { if (st && st.providers) S.hkProviders = st.providers; S.hkRunning = !!(st && st.running); S.hkStarting = !!(st && st.starting); if (st && st.errors) S.hkErrors = st.errors; S.hkErr = (st && st.err) || S.hkErr || ''; }).catch(() => {}),
  ]);
  if (tab !== 'home') return;
  // JVM engines boot async — kick any installed-but-down engine now so its
  // catalogue rows fill in below instead of never appearing.
  ensureEngines();
  const rows = $('#rows'); let html = '';
  const rowLoaders = [];
  const rowTitles = [];
  // Hero carousel: first row items feed up to 8 slides.
  const heroCands = []; let hi = 0;
  const heroMeta = async (item) => {
    if (item.__full) return item.__full;
    const cached = heroFullGet(item);
    if (cached) { item.__full = cached; return cached; }
    try {
      const type = item.type === 'movie' ? 'movie' : 'series';
      item.__full = await api('meta:full', item.name, type, item.year, null, item.tmdb || null);
      if (item.__full) heroFullSet(item, item.__full);
    } catch {}
    return item.__full;
  };
  const paintDots = () => { const d = $('#hdots'); if (!d) return; d.innerHTML = heroCands.map((_, i) => `<button class="${i === hi ? 'on' : ''}" data-h="${i}"></button>`).join(''); d.querySelectorAll('button').forEach(b => b.onclick = () => { heroStop(); paintHero(+b.dataset.h); heroStart(); }); };
  const heroStart = () => { heroStop(); try { window.__heroT = setInterval(() => { if (tab !== 'home' || !$('#hfeat')) return heroStop(); paintHero(hi + 1); }, 15000); } catch {} };
  window.__heroRestart = heroStart; // stash-restore path re-arms rotation
  const heroStop = () => { try { clearInterval(window.__heroT); } catch {} window.__heroT = null; };
  const applyHeroContent = (el, item, full) => {
    const bg = (full && (full.meta.backdrop || (full.slides || [])[0])) || item.backdrop || item.background || item.poster || '';
    el.querySelector('.hbg').style.backgroundImage = bg ? `url('${bg}')` : 'none';
    const kind = (item.type || '').toLowerCase() === 'movie' ? 'Movie' : 'TV Show';
    const genres = (full && full.meta.genres) || [];
    const rate = full && full.meta.rating ? Number(full.meta.rating).toFixed(1) : '';
    const rateSrc = full && full.src === 'cinemeta' ? 'IMDb' : 'TMDB';
    const facts = (full && full.facts) || {};
    const metaLine = [full && (full.meta.year || item.year), facts.status, facts.release && facts.release !== (full && full.meta.year) ? facts.release : '', (facts.countries || []).slice(0, 2).join(', ')].filter(Boolean).join(' · ');
    const stars = ((full && full.cast) || []).slice(0, 3).map(c => c.name).filter(Boolean).join(', ');
    const fav = isFav(item);
    el.querySelector('.hbody').innerHTML = `<div class="hpills"><span class="hp type">${esc(kind)}</span></div><h1>${esc(item.name)}</h1>`
      + `<div class="hgenres">${esc([kind, ...genres.slice(0, 3)].join(' · '))}</div>`
      + (rate ? `<div class="hrates"><span class="rt ${rateSrc === 'IMDb' ? 'imdb' : 'tmdb'}">${rateSrc} ${rate}</span></div>` : '')
      + `<p class="hdesc">${esc((full && full.meta.overview) || item.description || item.overview || '')}</p>`
      + (metaLine ? `<div class="hmeta2">${esc(metaLine)}</div>` : '')
      + `<div class="hbtns"><button class="hplay" id="hplay"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/></svg>Watch now</button><button class="hmore" id="hmore">${fav ? '✓' : '+'}</button><button class="hadd" id="hadd" title="Details"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/></svg></button></div>`
      + (stars ? `<div class="hstar">Starring ${esc(stars)}</div>` : '');
    $('#hplay').onclick = () => openDetail({ id: item.id, type: item.type, name: item.name, poster: item.poster, backdrop: bg || item.backdrop, base: item.base, src: item.src, tmdb: item.tmdb });
    $('#hmore').onclick = () => { toggleFav(item); const b = $('#hmore'); if (b) b.textContent = isFav(item) ? '✓' : '+'; toast(isFav(item) ? 'Added to My list' : 'Removed from My list'); };
    $('#hadd').onclick = () => openDetail({ id: item.id, type: item.type, name: item.name, poster: item.poster, backdrop: bg || item.backdrop, base: item.base, src: item.src, tmdb: item.tmdb });
  };
  const paintHero = async (i) => {
    if (!heroCands.length || tab !== 'home') return;
    hi = (i + heroCands.length) % heroCands.length;
    const item = heroCands[hi], el = $('#hfeat');
    if (!el || !document.body.contains(el)) return;
    // Paint immediately from item/cached metadata so hero is never blank while TMDB loads.
    const cachedFull = item.__full || heroFullGet(item);
    if (cachedFull) item.__full = cachedFull;
    applyHeroContent(el, item, cachedFull);
    paintDots();
    // Prefetch next slide quietly for instant transitions.
    if (heroCands.length > 1) heroMeta(heroCands[(hi + 1) % heroCands.length]).catch(() => {});
    if (cachedFull) return;
    const full = await heroMeta(item);
    if (full && tab === 'home' && heroCands[hi] === item && document.body.contains(el)) {
      applyHeroContent(el, item, full);
    }
  };
  const buildHero = () => {
    if (!heroCands.length || $('#hfeat') || tab !== 'home') return;
    const vv = $('#view'), anchor = $('#rows');
    if (!vv || !document.body.contains(vv)) return;
    const shell = document.createElement('div');
    shell.innerHTML = `<div class="hfeat" id="hfeat"><div class="hbg"></div><div class="hshade"></div><div class="hbody"></div><div class="hdots" id="hdots"></div><div class="hnav"><button id="hprev">‹</button><button id="hnext">›</button></div></div>`;
    const heroEl = shell.firstChild;
    try {
      if (anchor && anchor.parentNode === vv) vv.insertBefore(heroEl, anchor);
      else vv.appendChild(heroEl);
      // The hero can finish building AFTER Continue watching was injected —
      // pull CW/My-list below the hero so it can never sit above it.
      try { const cw = vv.querySelector('#cwblock'); if (cw && cw.parentNode === vv) vv.insertBefore(cw, heroEl.nextSibling); } catch {}
    } catch { return; }
    $('#hprev').onclick = () => { heroStop(); paintHero(hi - 1); heroStart(); };
    $('#hnext').onclick = () => { heroStop(); paintHero(hi + 1); heroStart(); };
    // Provider pill + globe live ON the hero image (top-right, above everything) —
    // the full-bleed hero slides up behind the header row, burying the old spot.
    // Wrapped in one positioned container so pill + globe never overlap.
    try {
      let wrap = heroEl.querySelector('#provwrapOver');
      if (!wrap) { wrap = document.createElement('div'); wrap.id = 'provwrapOver'; heroEl.appendChild(wrap); }
      const pp = $('#provpill'); if (pp && pp.parentNode !== wrap) { pp.classList.add('overhero'); pp.classList.add('inwrap'); wrap.appendChild(pp); }
      const cg = $('#cfglobe'); if (cg && cg.parentNode !== wrap) { cg.classList.add('overhero'); cg.classList.add('inwrap'); wrap.appendChild(cg); }
    } catch {}
    heroStart();
    paintHero(0);
  };
  const heroSlide = (item) => {
    if (!item || tab !== 'home') return;
    if (heroCands.some(h => String(h.id) === String(item.id) && (h.src || '') === (item.src || ''))) return;
    if (heroCands.length < 8) { heroCands.push(item); if (heroCands.length === 1) buildHero(); else paintDots(); }
    enrichHero(item);
  };
  async function enrichHero(item) { try { await heroMeta(item); if (tab === 'home' && heroCands[hi] === item) paintHero(hi); } catch {} }
  const showHero = () => buildHero();
  const rowHead = (titleHtml, btn) => {
    const m = String(titleHtml).match(/^(.*?)<span class="mute">(.*?)<\/span>\s*$/);
    const main = m ? m[1].trim() : titleHtml, tag = m ? m[2].replace(/^·\s*/, '').trim() : '';
    const cfProv = tag ? tag.split(/\s+/).pop() : '';
    const cfBtn = cfProv ? `<button class="btn sm ghost" data-cfverify="${esc(cfProv)}" title="Cloudflare check for ${esc(cfProv)} — solve 'Verify you are human', then rows reload">🌐</button>` : '';
    return `<div class="rowhead"><h2><span class="racc"></span>${main}</h2>${tag ? `<span class="provtag">${esc(tag)}</span>` : ''}<span class="sp"></span>${cfBtn}${btn}<button class="rnav" data-rnav="-1">‹</button><button class="rnav" data-rnav="1">›</button></div>`;
  };
  const bindCfVerify = (root) => root.querySelectorAll('[data-cfverify]').forEach(b => b.onclick = (e) => { e.stopPropagation(); cfVerifyFlow(b.dataset.cfverify); });
  const bindCfVerify2 = () => document.querySelectorAll('[data-cfverify2]').forEach(b => b.onclick = (e) => { e.stopPropagation(); cfVerifyFlow(b.dataset.cfverify2); });
  // Globe-button flow: open the provider site visibly, let the user solve the
  // Cloudflare challenge, inject cf_clearance into the JVM, then reload rows.
  // Universal: works for every present and future provider, no per-site code.
  async function cfVerifyFlow(providerName) {
    if (!providerName) return toast('Pick a provider first');
    toast(`Opening ${providerName} for verification — solve, then close the window…`);
    try {
      const r = await api('cf:verify', providerName);
      toast(`Verified ${providerName} (${r.injected || 0} cookies) — reloading…`);
    } catch (e) { return toast('Verify failed: ' + (e.message || e)); }
    try { await views.home(); } catch {}
  }
  async function cfVerifyForHome() {
    const sel = selProv();
    if (sel && sel !== 'all') {
      const { id } = PSPLIT(sel);
      return cfVerifyFlow(id);
    }
    // "All" mode: verify every live CloudStream/Hikari provider one by one.
    // Skips Stremio (no Cloudflare) and stops after the first that injects cookies.
    const names = [...new Set([...(S.csProviders || []).map(p => p.name), ...(S.hkProviders || []).map(p => p.name || p.id)])];
    if (!names.length) return toast('No engine providers installed yet');
    toast(`Verifying ${names.length} providers — close each window after solving…`);
    for (const n of names) {
      try {
        const r = await api('cf:verify', n);
        if (r && r.injected) { toast(`Verified ${n} — reloading…`); break; }
      } catch {}
    }
    try { await views.home(); } catch {}
  }
  window.cfVerifyFlow = cfVerifyFlow;
  const bindNav = (root) => root.querySelectorAll('[data-rnav]').forEach(b => b.onclick = () => { const row = b.closest('.rowhead').nextElementSibling; if (row && row.scrollBy) row.scrollBy({ left: row.clientWidth * 0.8 * +b.dataset.rnav, behavior: 'smooth' }); });
  const push = (title, items, loader) => {
    if (!(items && items.length)) return;
    heroSlide(items.find(x => x.background) || items[0]);
    let btn = '';
    if (loader) { const idx = rowLoaders.length; rowLoaders.push(loader); rowTitles.push(title.replace(/<[^>]*>/g, '')); btn = `<button class="shall" data-showall="${idx}">Show all</button>`; }
    html += `${rowHead(title, btn)}<div class="row">${items.slice(0, 30).map(card).join('')}</div>`; rows.innerHTML = html; bindCards(rows); bindShowAll(rows); bindNav(rows); bindCfVerify(rows);
  };
  const bindShowAll = (root) => root.querySelectorAll('[data-showall]').forEach(b => b.onclick = () => openShowAll(rowTitles[+b.dataset.showall] || 'All', rowLoaders[+b.dataset.showall]));
  // Full-page catalogue browser with unlimited pagination (a real screen with a
  // back button — never an overlay, so picking a title just works).
  async function openShowAll(title, loader) {
    if (!loader) return;
    if (tab === 'home') stashHome();
    if (tab !== 'showall') viewBackShow = tab;
    tab = 'showall';
    try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {}
    try { $('#modal').hidden = true; } catch {}
    document.querySelectorAll('#nav button').forEach(b => b.classList.remove('on'));
    const v = $('#view'); v.scrollTop = 0; v.onscroll = null;
    v.innerHTML = `<button class="dx-back" id="sallback" aria-label="Back">←</button><div class="shpage"><div class="shhead"><h1>${esc(title)}</h1></div><div class="grid" id="sagrid"></div><div class="empty" id="saload">Loading…</div></div>`;
    $('#sallback').onclick = () => go(viewBackShow === 'showall' ? 'home' : (viewBackShow || 'home'));
    const grid = $('#sagrid'), seen = new Set(); let page = 0, loading = false, done = false;
    const more = async () => {
      if (loading || done || tab !== 'showall' || !document.body.contains(grid)) return; loading = true; page++;
      try {
        const items = (await loader(page)) || [];
        const fresh = items.filter(x => { const k = (x.tmdb ? 't' + x.tmdb : (x.src || '') + '|' + x.id); if (seen.has(k)) return false; seen.add(k); return true; });
        if (!items.length || !fresh.length) { done = true; $('#saload').textContent = seen.size ? 'End of catalogue.' : 'Nothing here.'; }
        else { grid.insertAdjacentHTML('beforeend', fresh.map(card).join('')); bindCards(grid); $('#saload').textContent = 'Scroll for more…'; }
      } catch (e) { done = true; $('#saload').textContent = e.message; }
      loading = false;
    };
    v.onscroll = () => { if (v.scrollHeight - v.scrollTop - v.clientHeight < 900) more(); };
    await more(); await more();
  }
  const strem = (S.addons || []).filter(a => (a.manifest.catalogs || []).length);
  // Stremio row loader with skip-based pages for Show-all.
  // NOTE: catalog metas carry no `type` — inject the catalog's type here,
  // otherwise detail opens with type=undefined and the meta call 404s.
  const mapStrem = (a, c, j) => {
    const ctype = c.type === 'tv' ? 'series' : (c.type || 'movie');
    return (j.metas || []).map(m => ({ ...m, type: m.type || ctype, base: a.base, provider: a.manifest.name }));
  };
  const stLoader = (a, c) => async (page) => {
    const extra = page > 1 ? `skip=${(page - 1) * 100}` : undefined;
    const j = await api('stremio:catalog', a.base, c.type, c.id, extra);
    return mapStrem(a, c, j);
  };
  const stKey = (a, c) => `st:${a.base}|${c.type}|${c.id}|p1`;
  // Live row that paints progressively and swaps when fresher data arrives
  // (cached first, live second). pendKey clears the matching
  // "starting/failed" placeholder; rowKey dedupes the row itself.
  const rowKeyFor = (k) => 'rw' + String(k).replace(/[^a-z0-9]+/gi, '-').slice(0, 80);
  const bindRetry = (root) => root.querySelectorAll('[data-retryeng]').forEach(b => b.onclick = guard(async () => {
    b.textContent = '…';
    try { await api(b.dataset.retryeng === 'cs' ? 'cs:reload' : 'hk:reload'); toast('Engine reloaded — rows filling in…'); }
    catch (e) { toast(String((e && e.message) || e)); }
    views.home();
  }));
  const pushLive = (titleHtml, items, loader, pendKey, rowKey, cached) => {
    if (!(items && items.length) || tab !== 'home' || !document.body.contains(rows)) return;
    try { rows.querySelectorAll(`[data-pending="${CSS.escape(pendKey)}"]`).forEach(n => n.remove()); } catch {}
    // Remove initial "Loading…" placeholder once real rows exist.
    try { const emp = rows.querySelector(':scope > .empty'); if (emp) emp.remove(); } catch {}
    const rk = rowKeyFor(rowKey);
    let btn = '';
    if (loader) { const idx = rowLoaders.length; rowLoaders.push(loader); rowTitles.push(titleHtml.replace(/<[^>]*>/g, '')); btn = `<button class="btn sm ghost" data-showall="${idx}">Show all</button>`; }
    const wrap = `${rowHead(titleHtml, btn)}<div class="row">${items.slice(0, 30).map(card).join('')}</div>`;
    let target = rows.querySelector(`[data-rowwrap="${rk}"]`);
    if (target) target.innerHTML = wrap;
    else { rows.insertAdjacentHTML('beforeend', `<div data-rowwrap="${rk}" data-prow="${esc(pendKey)}">${wrap}</div>`); target = rows.lastElementChild; }
    heroSlide(items.find(x => x.background) || items[0]);
    if (target) { bindCards(target); bindShowAll(target); bindRetry(target); bindNav(target); bindCfVerify(target); }
  };
  const cfNameOfPend = (pendKey) => { try { const p = String(pendKey || '').split(':'); return p.length > 1 ? p.slice(1).join(':') : ''; } catch { return ''; } };
  const feedFailLive = (pendKey, rowKey, titleHtml, msg) => {
    if (tab !== 'home' || !document.body.contains(rows)) return;
    try { rows.querySelectorAll(`[data-pending="${CSS.escape(pendKey)}"]`).forEach(n => n.remove()); } catch {}
    if (rows.querySelector(`[data-prow="${CSS.escape(pendKey)}"]`)) return; // already showing something (cache) for this provider
    const cfN = cfNameOfPend(pendKey) || String(titleHtml || '').replace(/<[^>]*>/g, '').trim().split(/\s+/).pop();
    rows.insertAdjacentHTML('beforeend', `<div data-rowwrap="${rowKeyFor(rowKey)}" data-prow="${esc(pendKey)}"><div class="rowhead"><h2><span class="racc"></span>${titleHtml}</h2><span class="sp"></span>${cfN ? `<button class="btn sm ghost" data-cfverify="${esc(cfN)}" title="Cloudflare / login check for ${esc(cfN)}">🌐 Verify</button>` : ''}<button class="btn sm ghost" data-retryeng="${esc(pendKey.split(':')[0])}">Retry</button></div><div class="empty">Couldn't load: ${esc(String(msg || 'unknown error').slice(0, 180))}<br><small>Cloudflare or login required? Tap 🌐 Verify, complete it, then close the window.</small></div></div>`);
    const target = rows.lastElementChild;
    if (target) { bindRetry(target); bindCfVerify(target); }
  };
  // Never let one provider hang the home screen: 25s cap each, all in parallel.
  const live = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label + ' timed out')), ms))]);
  if (sel === 'all' || multiOn()) {
    const stCats = [];
    for (const a of strem) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) stCats.push({ a, c, key: stKey(a, c) });
    const feed = orderedFeed();
    const engCacheKeys = [];
    for (const f of feed) {
      if (f.kind === 'cs') {
        const p = (S.csProviders || []).find(x => x.name === f.id);
        if (p && p.hasMainPage && (p.mainPage || []).length) engCacheKeys.push(`cs:${p.name}|${p.mainPage[0].name}|${p.mainPage[0].data}|1`);
      } else {
        const p = (S.hkProviders || []).find(x => x.id === f.id);
        if (p && (p.catalogs || []).length) engCacheKeys.push(`hk:${p.id}|${p.catalogs[0].id}|1`);
      }
    }
    const allKeys = [...stCats.map(x => x.key), ...engCacheKeys];
    const cacheMap = allKeys.length ? await api('cache:getMany', allKeys).catch(() => ({})) : {};
    if (tab !== 'home') return;
    // Paint ALL cached rows synchronously in one pass before network calls start.
    const pendHtml = pendingEngineHtml();
    rows.innerHTML = pendHtml || '<div class="empty">Loading…</div>';
    if (pendHtml) { bindShowAll(rows); bindRetry(rows); bindCfVerify(rows); }
    for (const { a, c, key } of stCats) {
      const cached = cacheMap[key];
      if (cached && cached.metas && cached.metas.length) {
        const title = `${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span>`;
        pushLive(title, mapStrem(a, c, cached), stLoader(a, c), 'st:none', 'strow:' + key, true);
      }
    }
    // Stremio live refresh in parallel (cache already on screen).
    const stJobs = stCats.map(({ a, c, key }) => {
      const title = `${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span>`;
      return live(stLoader(a, c)(1), 25000, a.manifest.name).then(items => { if (items && items.length) pushLive(title, items, stLoader(a, c), 'st:none', 'strow:' + key, false); }).catch(() => {});
    });
    // Engine rows: cached painted immediately, live in parallel with a hard cap each.
    await Promise.allSettled([...stJobs, ...feed.map((f) => (async () => {
      const pend = (f.kind === 'cs' ? 'cs:' : 'hk:') + String(f.kind === 'cs' ? csInstalledFor(f.id) : (hkInstalledFor(f.id) || f.id)).toLowerCase();
      if (f.kind === 'cs') {
        const p = (S.csProviders || []).find(x => x.name === f.id);
        if (!p || !p.hasMainPage || !(p.mainPage || []).length) { try { rows.querySelectorAll(`[data-pending="${CSS.escape(pend)}"]`).forEach(n => n.remove()); } catch {} return; }
        const mps = (p.mainPage || []).slice(0, 2), mp0 = mps[0], ckey0 = `cs:${p.name}|${mp0.name}|${mp0.data}|1`;
        const title0 = `${esc(p.name)}`;
        try {
          const cached = cacheMap[ckey0];
          if (cached) for (const r of (cached.filter(r => r.items && r.items.length)).slice(0, 2))
            pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp0.name, mp0.data, mp0.horizontalImages, pg)).flatMap(x => x.items || []), pend, 'csrow:' + ckey0 + '|' + r.name, true);
          if (tab !== 'home') return;
          let pushed = false;
          for (const mp of mps) {
            const ckey = `cs:${p.name}|${mp.name}|${mp.data}|1`;
            const rs = await live(api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages), 25000, p.name);
            if (tab !== 'home') return;
            const nonEmpty = (rs || []).filter(r => r.items && r.items.length).slice(0, 2);
            for (const r of nonEmpty) { pushed = true; pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || []), pend, 'csrow:' + ckey + '|' + r.name, false); }
            if (pushed) break;
          }
          if (!pushed) try { rows.querySelectorAll(`[data-pending="${CSS.escape(pend)}"]`).forEach(n => n.remove()); } catch {}
        } catch (e) { feedFailLive(pend, 'csrow:' + ckey0, title0, (e && e.message) || e); }
      } else {
        const p = (S.hkProviders || []).find(x => x.id === f.id);
        if (!p || !(p.catalogs || []).length) { try { rows.querySelectorAll(`[data-pending="${CSS.escape(pend)}"]`).forEach(n => n.remove()); } catch {} return; }
        const cats = (p.catalogs || []).slice(0, 2), cat0 = cats[0], ckey0 = `hk:${p.id}|${cat0.id}|1`;
        const title0 = `${esc(cat0.name)} <span class="mute">· ${esc(p.name)}</span>`;
        try {
          const cached = cacheMap[ckey0];
          if (cached && cached.length) pushLive(title0, cached, async (pg) => api('hk:catalog', p.id, cat0.id, pg), pend, 'hkrow:' + ckey0, true);
          if (tab !== 'home') return;
          let pushed = false;
          for (const cat of cats) {
            const ckey = `hk:${p.id}|${cat.id}|1`;
            const title = `${esc(cat.name)} <span class="mute">· ${esc(p.name)}</span>`;
            const items = await live(api('hk:catalog', p.id, cat.id, 1), 25000, p.name);
            if (tab !== 'home') return;
            if (items && items.length) { pushed = true; pushLive(title, items, async (pg) => api('hk:catalog', p.id, cat.id, pg), pend, 'hkrow:' + ckey, false); break; }
          }
          if (!pushed) try { rows.querySelectorAll(`[data-pending="${CSS.escape(pend)}"]`).forEach(n => n.remove()); } catch {}
        } catch (e) { feedFailLive(pend, 'hkrow:' + ckey0, title0, (e && e.message) || e); }
      }
    })())]);
  } else {
    const { kind, id } = PSPLIT(sel);
    if (kind === 'st') {
      const a = (S.addons || []).find(x => x.base === id);
      const cats = a ? (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 6) : [];
      const cacheMap = cats.length ? await api('cache:getMany', cats.map(c => stKey(a, c))).catch(() => ({})) : {};
      for (const c of cats) { const cached = cacheMap[stKey(a, c)]; if (cached && cached.metas && cached.metas.length) pushLive(`${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)}</span>`, mapStrem(a, c, cached), stLoader(a, c), 'st:none', 'strow:' + stKey(a, c), true); }
      await Promise.allSettled(cats.map(c => live(stLoader(a, c)(1), 25000, a.manifest.name).then(items => { if (items && items.length && tab === 'home') pushLive(`${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)}</span>`, items, stLoader(a, c), 'st:none', 'strow:' + stKey(a, c), false); }).catch(() => {})));
    } else if (kind === 'nv') {
      const prov = installedProviders().find(p => PKEY(p.kind, p.id) === sel);
      try {
        const defs = (await api('nuvio:rows') || []).slice(0, 6);
        const cacheMap = defs.length ? await api('cache:getMany', defs.map(d => `nv:${d.id}|1`)).catch(() => ({})) : {};
        for (const def of defs) { const cached = cacheMap[`nv:${def.id}|1`]; if (cached && cached.length) pushLive(`${esc(def.title)} <span class="mute">· ${esc((prov && prov.name) || 'Nuvio')}</span>`, cached.map(m => ({ ...m, src: 'nuvio:row' })), async (pg) => (await api('nuvio:catalog', def.id, pg)).map(m => ({ ...m, src: 'nuvio:row' })), 'nv:none', 'nvrow:' + def.id, true); }
        await Promise.allSettled(defs.map(def => live(api('nuvio:catalog', def.id, 1), 25000, def.title).then(items => { if (items && items.length && tab === 'home') pushLive(`${esc(def.title)} <span class="mute">· ${esc((prov && prov.name) || 'Nuvio')}</span>`, items.map(m => ({ ...m, src: 'nuvio:row' })), async (pg) => (await api('nuvio:catalog', def.id, pg)).map(m => ({ ...m, src: 'nuvio:row' })), 'nv:none', 'nvrow:' + def.id, false); }).catch(() => {})));
      } catch {}
    } else if (kind === 'cs') {
      const normP = (s) => String(s || '').toLowerCase().replace(/provider$/i, '').replace(/[^a-z0-9]+/g, '');
      const qn = normP(id);
      const p = csLiveFor(id) || (S.csProviders || []).find(x => x.name === id)
        || (S.csProviders || []).find(x => { const ln = normP(x.name); return ln && qn && (ln === qn || ln.includes(qn) || qn.includes(ln)); });
      if (p && p.hasMainPage) {
        const mps = (p.mainPage || []).slice(0, 3);
        const cacheMap = mps.length ? await api('cache:getMany', mps.map(mp => `cs:${p.name}|${mp.name}|${mp.data}|1`)).catch(() => ({})) : {};
        for (const mp of mps) {
          const ckey = `cs:${p.name}|${mp.name}|${mp.data}|1`, cached = cacheMap[ckey];
          if (cached) for (const r of (cached.filter(r => r.items && r.items.length)).slice(0, 2)) pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || []), 'cs:' + id.toLowerCase(), 'csrow:' + ckey + '|' + r.name, true);
        }
        await Promise.allSettled(mps.map(async mp => {
          const ckey = `cs:${p.name}|${mp.name}|${mp.data}|1`;
          try {
            const rs = await live(api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages), 25000, p.name);
            if (tab !== 'home') return;
            for (const r of (rs || []).filter(r => r.items && r.items.length).slice(0, 2)) pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || []), 'cs:' + id.toLowerCase(), 'csrow:' + ckey + '|' + r.name, false);
          } catch (e) { if (!rows.querySelector('.row')) rows.innerHTML = `<div class="empty">Couldn't load ${esc(p.name)}: ${esc(String((e && e.message) || e).slice(0, 180))}</div><div style="text-align:center"><button class="btn sm ghost" data-cfverify2="${esc(p.name)}">🌐 Verify</button> <button class="btn sm" data-retryeng="cs">Retry</button></div>`; bindCfVerify2(); }
        }));
      } else if (!p) {
        const fail = csFailFor(id) || (!S.csRunning && !S.csStarting ? S.csErr : '');
        rows.innerHTML = fail ? `<div class="empty err">Failed to load ${esc(id)}: ${esc(String(fail).slice(0, 300))}</div><div style="text-align:center"><button class="btn sm" data-retryeng="cs">Retry</button> <button class="btn sm ghost" data-cfverify2="${esc(id)}">🌐 Verify</button></div>`
          : `<div class="empty">Loading ${esc(id)}…</div><div style="text-align:center"><button class="btn sm" data-retryeng="cs">Retry</button></div>`;
        bindCfVerify2();
      } else {
        rows.innerHTML = `<div class="empty">${esc(p.name)} is installed and live, but has no home catalogue rows.<br><small>Try Search above, or tap 🌐 Verify if the site shows a Cloudflare check.</small></div><div style="text-align:center"><button class="btn sm ghost" data-cfverify2="${esc(p.name)}">🌐 Verify ${esc(p.name)}</button> <button class="btn sm" data-retryeng="cs">Retry</button></div>`;
        bindCfVerify2();
      }
    } else if (kind === 'hk') {
      const liveList = hkLiveListFor(id);
      const liveP = liveList[0] || (S.hkProviders || []).find(x => x.id === id) || (S.hkProviders || []).find(x => x.name === id)
        || (S.hkProviders || []).find(x => { const q = String(id || '').toLowerCase(), a = String(x.name || '').toLowerCase(), b = String(x.id || '').toLowerCase(); return (a && (a.includes(q) || q.includes(a))) || (b && (b.includes(q) || q.includes(b))); });
      if (liveP) {
        const cats = (liveP.catalogs || []).slice(0, 6);
        const cacheMap = cats.length ? await api('cache:getMany', cats.map(cat => `hk:${liveP.id}|${cat.id}|1`)).catch(() => ({})) : {};
        for (const cat of cats) { const ckey = `hk:${liveP.id}|${cat.id}|1`, cached = cacheMap[ckey]; if (cached && cached.length) pushLive(`${esc(cat.name)} <span class="mute">· ${esc(liveP.name)}</span>`, cached, async (pg) => api('hk:catalog', liveP.id, cat.id, pg), 'hk:' + id.toLowerCase(), 'hkrow:' + ckey, true); }
        await Promise.allSettled(cats.map(async cat => {
          const ckey = `hk:${liveP.id}|${cat.id}|1`;
          try {
            const items = await live(api('hk:catalog', liveP.id, cat.id, 1), 25000, liveP.name);
            if (tab === 'home' && items && items.length) pushLive(`${esc(cat.name)} <span class="mute">· ${esc(liveP.name)}</span>`, items, async (pg) => api('hk:catalog', liveP.id, cat.id, pg), 'hk:' + id.toLowerCase(), 'hkrow:' + ckey, false);
          } catch (e) { if (!rows.querySelector('.row')) rows.innerHTML = `<div class="empty">Couldn't load ${esc(liveP.name)}: ${esc(String((e && e.message) || e).slice(0, 180))}</div><div style="text-align:center"><button class="btn sm" data-retryeng="hk">Retry</button></div>`; }
        }));
      } else {
        const fail = hkFailFor(id);
        rows.innerHTML = fail ? `<div class="empty err">Failed to load ${esc(id)}: ${esc(String(fail).slice(0, 300))}</div><div style="text-align:center"><button class="btn sm" data-retryeng="hk">Retry</button></div>`
          : `<div class="empty">${esc(id)} is installed and live, but has no home catalogue rows.<br><small>Try Search above, or tap 🌐 Verify if the site shows a Cloudflare check.</small></div><div style="text-align:center"><button class="btn sm ghost" data-cfverify2="${esc(id)}">🌐 Verify ${esc(id)}</button> <button class="btn sm" data-retryeng="hk">Retry</button></div>`;
        bindCfVerify2();
      }
    } else {
      rows.innerHTML = '<div class="empty">That provider is no longer installed — pick another one.</div>';
    }
  }
  showHero();
  bindRetry(rows);
  if (!rows.querySelector('[data-rowwrap], [data-retryeng], [data-cfverify2]')) {
    if (sel !== 'all' && !multiOn()) {
      const { id } = PSPLIT(sel);
      rows.innerHTML = `<div class="empty">${esc(id)} returned no home rows.<br><small>Search-only provider, or Cloudflare-blocked main page.<br>Try Search, or tap 🌐 Verify next to the provider, solve, close the window.</small></div>`;
    } else rows.innerHTML = '<div class="empty">No catalogs yet. Install an extension, or add a Stremio addon in Extensions.</div>';
  }
  // Engines boot async (JVM cold start) — re-check while on home and fill in
  // catalogue rows the moment they go live, preserving scroll position.
  armPoll();
}
// Home live-update poll, callable from both the full load and the stash-restore path.
function armPoll() {
  const sig = () => JSON.stringify([(S.csProviders || []).map(p => p.name), (S.hkProviders || []).map(p => p.id), (S.hkErrors || []).length, !!S.csRunning, !!S.hkRunning]);
  let last = sig();
  try { clearInterval(homePoll); } catch {}
  homePoll = setInterval(async () => {
    if (tab !== 'home') { try { clearInterval(homePoll); } catch {} homePoll = null; return; }
    try {
      const a = await api('cs:status').catch(() => null), b = await api('hk:status').catch(() => null);
      if (a && a.providers) S.csProviders = a.providers;
      if (b && b.providers) S.hkProviders = b.providers;
      if (b && b.errors) S.hkErrors = b.errors;
      if (a && a.errors) S.csErrors = a.errors;
      if (a) { S.csRunning = !!a.running; S.csStarting = !!a.starting; if (a.err) S.csErr = a.err; }
      if (b) { S.hkRunning = !!b.running; S.hkStarting = !!(b && b.starting); if (b.err) S.hkErr = b.err; }
      // An engine that died while on home must restart itself, not sit on
      // "not running" until the user navigates away and back.
      try {
        const csDown = !S.csRunning && (S.cs3 || []).some(r => (r.plugins || []).some(p => p.installed));
        const hkDown = !S.hkRunning && (S.hikari || []).some(r => (r.plugins || []).some(p => p.installed && !p.bridgedCs));
        if ((csDown || hkDown) && !startingEngines) ensureEngines();
      } catch {}
    } catch {}
    if (sig() !== last) {
      last = sig();
      // Never auto-wipe a screen that already shows rows — that's what made
      // home "load catalogue again" on every return. Rowless views (loading /
      // failed / starting) still reload so they fill in on their own.
      try { const r = $('#view') ? $('#view').querySelector('#rows') : null; if (r && r.querySelector('.row')) return; } catch {}
      const st = $('#view') ? $('#view').scrollTop : 0; try { await views.home(); } catch {} const nv = $('#view'); if (nv) nv.scrollTop = st;
    }
  }, 4000);
}

// ---------- profiles dialog (sidebar avatar) ----------
function openProfDialog() {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  const render = () => {
    const list = profAll(), cur = profId();
    modal.innerHTML = `<div class="sheet"><h1 style="font-size:22px">Profiles</h1>
    <p class="mute">Each profile keeps its own My list, Continue watching, resume positions and subtitle settings.</p>
    <div class="box">${list.map(p => `<div class="item"><span class="av">${esc(String(p.name || '?').slice(0, 1).toUpperCase())}</span><b class="sp">${esc(p.name)}</b>${p.id === cur ? '<span class="tag">active</span>' : ''}${p.id !== cur ? `<button class="btn sm" data-use="${esc(p.id)}">Switch</button>` : ''}${list.length > 1 ? `<button class="btn ghost sm" data-del="${esc(p.id)}">Delete</button>` : ''}</div>`).join('')}</div>
    <div class="flex" style="margin-top:12px"><input class="in" id="profname" placeholder="New profile name…" maxlength="24"><button class="btn" id="profadd">+ Add</button><span class="sp"></span><button class="btn ghost" id="profdone">Done</button></div></div>`;
    $('#profdone').onclick = () => modal.hidden = true;
    const swapTo = guard(async (id) => { try { S = await api('profile:switch', id); } catch (e) { toast('Profile switch failed: ' + e.message); return; } try { localStorage.setItem('hikari:profile', id); } catch {} homeAlive = null; paintAvatar(); modal.hidden = true; (views[tab] || views.home)(); });
    const add = () => { const n = $('#profname').value.trim().slice(0, 24); if (!n) return; const id = 'p' + Date.now().toString(36); const l = profAll(); l.push({ id, name: n }); try { localStorage.setItem('hikari:profiles', JSON.stringify(l)); } catch {} swapTo(id); toast('Created profile ' + n); };
    $('#profadd').onclick = add;
    $('#profname').onkeydown = (e) => { if (e.key === 'Enter') add(); };
    modal.querySelectorAll('[data-use]').forEach(b => b.onclick = () => swapTo(b.dataset.use));
    modal.querySelectorAll('[data-del]').forEach(b => b.onclick = guard(async () => { try { await api('profile:delete', b.dataset.del); } catch {} let l = profAll().filter(p => p.id !== b.dataset.del); if (!l.length) l = [{ id: 'default', name: 'M' }]; let cur = profId(); if (!l.some(p => p.id === cur)) cur = l[0].id; try { localStorage.setItem('hikari:profiles', JSON.stringify(l)); localStorage.setItem('hikari:profile', cur); } catch {} try { S = await api('profile:switch', cur); } catch {} homeAlive = null; paintAvatar(); render(); if (tab !== 'home') (views[tab] || views.home)(); }));
  };
  render();
}
// ---------- provider dialogs ----------
async function openProvDialog() {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  modal.innerHTML = '<div class="sheet provsheet"><div class="empty">Loading providers…</div></div>';
  try { S = await api('store:get'); } catch {}
  // Pull live engine state so installed-but-starting engines are labelled, not hidden.
  try { const st = await api('cs:status'); if (st && st.providers) S.csProviders = st.providers; } catch {}
  try { const st = await api('hk:status'); if (st && st.providers) S.hkProviders = st.providers; } catch {}
  const provs = installedProviders();
  let typeF = '', provQ = '';
  const forSearch = tab === 'search';
  const types = [['movie', 'Movies'], ['series', 'Series'], ['anime', 'Anime'], ['doc', 'Docs'], ['live', 'Live']];
  const match = (p) => !typeF || (p.types || []).some(t => String(t).toLowerCase().includes(typeF)) || (!(p.types || []).length);
  const sub = (p) => {
    if (p.kind === 'nv') return 'catalogs + streams';
    if (p.kind === 'st') return `${p.cats.length} catalogs`;
    if (p.live) return `${p.cats.length} catalogs`;
    return 'installed';
  };
  const render = () => {
    const sel = forSearch ? searchProv() : selProv(), multi = !forSearch && multiOn();
    const list = provs.filter(match).filter(p => !provQ || (p.name || '').toLowerCase().includes(provQ));
    $('.sheet').innerHTML = `<h1 style="font-size:22px">${multi ? 'Manage Home Screen Feed' : (forSearch ? 'Search in provider' : 'Select Provider')}</h1>
    <p class="mute">${multi ? 'Mix, reorder, and customize multiple providers.' : (forSearch ? 'Searches below run only inside the selected extension. Pick All for everything.' : 'Choose a provider to display on your Home Screen.')}</p>
    ${forSearch ? '' : `<div class="flex" style="margin:12px 0"><span class="sp mute">Enable Multi-Provider Feed</span><label class="switch"><input type="checkbox" id="multit" ${multi ? 'checked' : ''}><span class="tr"></span></label></div>`}
    <div class="ptabs">${types.map(([k, l]) => `<button data-t="${k}" class="${typeF === k ? 'on' : ''}">${l}</button>`).join('')}<span class="sp"></span><input class="in" id="provq" placeholder="Search extensions…" value="${esc(provQ)}" style="max-width:210px"></div>
    ${multi ? `<div class="flex"><div class="sp"><b>Active Providers Feed</b></div><div><b>Available Plugins</b></div></div><div id="feedcols"></div>`
    : `<div class="provgrid"><button class="provcard ${sel === 'all' ? 'sel' : ''}" data-sel="all"><span class="av">✦</span><span class="sp"><b>All</b><br><small>Everything installed</small></span></button>
      ${list.map(p => `<button class="provcard ${p.live === false ? 'off' : ''} ${sel === PKEY(p.kind, p.id) ? 'sel' : ''}" data-sel="${esc(PKEY(p.kind, p.id))}"><span class="av">${esc((p.name || '?').slice(0, 1))}</span><span class="sp"><b>${esc(p.name)}</b><br><small>${sub(p)}</small></span></button>`).join('') || '<div class="empty">No extensions installed yet — add one in Extensions.</div>'}</div>`}
    <div class="flex" style="margin-top:14px"><span class="sp"></span><button class="btn" id="provsave">Save &amp; Close</button></div>`;
    $('.ptabs').querySelectorAll('button').forEach(b => b.onclick = () => { typeF = typeF === b.dataset.t ? '' : b.dataset.t; render(); });
    const pq = $('#provq'); if (pq) pq.oninput = () => { provQ = pq.value.trim().toLowerCase(); document.querySelectorAll('.provgrid .provcard').forEach(c => { const b = c.querySelector('b'); c.style.display = !provQ || (b && b.textContent.toLowerCase().includes(provQ)) ? '' : 'none'; }); };
    const mt = $('#multit'); if (mt) mt.onchange = guard(async () => { await api('settings:set', { multiFeed: mt.checked }); await refresh(); render(); });
    $('.sheet').querySelectorAll('[data-sel]').forEach(b => b.onclick = guard(async () => {
      try { document.activeElement && document.activeElement.blur(); } catch {}
      await api('settings:set', forSearch ? { searchProv: b.dataset.sel } : { selProv: b.dataset.sel });
      await refresh();
      if (!forSearch) homeAlive = null;
      modal.hidden = true;
      const vw = $('#view'); if (vw) { vw.scrollTop = 0; vw.style.overflowY = 'auto'; }
      (views[tab === 'search' ? 'search' : 'home'] || views.home)();
    }));
    $('#provsave').onclick = async () => {
      try { document.activeElement && document.activeElement.blur(); } catch {}
      modal.hidden = true;
      await refresh();
      if (!forSearch) homeAlive = null;
      const vw = $('#view'); if (vw) { vw.scrollTop = 0; vw.style.overflowY = 'auto'; }
      (views[tab === 'search' ? 'search' : 'home'] || views.home)();
    };
    if (multi) renderFeed();
  };
  const renderFeed = () => {
    const host = $('#feedcols'); if (!host) return;
    const order = orderedFeed(), off = new Set((S.settings && S.settings.feedOff) || []);
    const on = order.filter(f => !off.has(f.key)), avail = installedProviders().filter(p => !order.some(f => f.key === PKEY(p.kind, p.id)));
    const pname = (f) => ((installedProviders().find(p => PKEY(p.kind, p.id) === f.key) || {}).name || f.id);
    host.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px"><div>${on.map((f, i) => `<div class="feeditem"><span class="grip">⋮⋮</span><b>${i + 1}.</b><span class="sp"><b>${esc(pname(f))}</b></span><button class="ib" data-mv="${i},-1">↑</button><button class="ib" data-mv="${i},1">↓</button><button class="ib danger" data-rmf="${esc(f.key)}">✕</button></div>`).join('') || '<div class="empty">None active</div>'}</div>
    <div>${avail.map(p => `<div class="feeditem"><span class="av" style="width:36px;height:36px;border-radius:50%;background:#7c5cff33;display:flex;align-items:center;justify-content:center">${esc((p.name || '?').slice(0, 1))}</span><span class="sp"><b>${esc(p.name)}</b><br><small class="mute">${esc(p.sub)}</small></span><button class="ib" data-addf="${esc(PKEY(p.kind, p.id))}">＋</button></div>`).join('') || '<div class="empty">All plugins are active</div>'}</div></div>`;
    host.querySelectorAll('[data-mv]').forEach(b => b.onclick = guard(async () => { const [i, d] = b.dataset.mv.split(',').map(Number); const arr = (S.settings.feedOrder && S.settings.feedOrder.length ? [...S.settings.feedOrder] : orderedFeed().map(f => f.key)); const k = arr[i]; arr.splice(i, 1); arr.splice(Math.max(0, Math.min(arr.length, i + d)), 0, k); await api('settings:set', { feedOrder: arr }); await refresh(); render(); }));
    host.querySelectorAll('[data-rmf]').forEach(b => b.onclick = guard(async () => { const off2 = [...((S.settings && S.settings.feedOff) || []), b.dataset.rmf]; await api('settings:set', { feedOff: off2 }); await refresh(); render(); }));
    host.querySelectorAll('[data-addf]').forEach(b => b.onclick = guard(async () => { const off2 = ((S.settings && S.settings.feedOff) || []).filter(k => k !== b.dataset.addf); await api('settings:set', { feedOff: off2 }); await refresh(); render(); }));
  };
  modal.innerHTML = '<div class="sheet provsheet"></div>';
  render();
}
function viewSearch() {
  const provs = installedProviders();
  const sel = searchProv();
  const selName = sel === 'all' ? 'All' : ((provs.find(p => PKEY(p.kind, p.id) === sel) || {}).name || 'All');
  $('#view').innerHTML = `<div class="homebar"><h1>Search</h1><button class="provpill" id="provpill2"><span class="dot"></span>${esc(selName)} ▾</button></div><input class="in" id="q" placeholder="Search movies, series, anime across all sources…" autofocus><div id="res"></div>`;
  $('#provpill2').onclick = openProvDialog;
  let tmr; $('#q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => runSearch(e.target.value.trim()), 350); };
}
const runSearch = guard(async (q) => {
  const res = $('#res'); if (!q) return res.innerHTML = ''; res.innerHTML = '<div class="empty">Searching…</div>';
  const tok = window.__searchTok = (window.__searchTok || 0) + 1;
  const sel = searchProv();
  // Every provider becomes a paginated section: page 1 loads at once,
  // scrolling to a section's loader fetches its next page, forever.
  const sections = [];
  const mk = (title, load) => sections.push({ title, load, page: 0, done: false, seen: new Set() });
  const norm = (items, base) => (items || []).map(m => ({ ...m, type: m.type || (m.media_type === 'tv' ? 'series' : 'movie'), base: m.base || base }));
  if (!sel || sel === 'all') {
    for (const a of S.addons) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search')))
      mk(`${a.manifest.name} · ${c.type}`, (page) => api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q) + (page > 1 ? '&skip=' + ((page - 1) * 50) : '')).then(j => norm((j.metas || []).map(m => ({ ...m, type: m.type || (c.type === 'tv' ? 'series' : (c.type || 'movie')), base: a.base })))));
    for (const n of tickedCs()) mk(`${n}`, (page) => api('cs:search', n, q, page).then(items => norm(items)));
    for (const n of tickedHk()) mk(`${n}`, (page) => api('hk:search', n, q, page).then(items => norm(items)));
    for (const s of S.scrapers) mk(`${s.name}`, (page) => (page > 1 ? Promise.resolve([]) : api('hikari:search', s.name, q).then(items => norm(items))));
  } else {
    const { kind, id } = PSPLIT(sel);
    if (kind === 'st') {
      const a = (S.addons || []).find(x => x.base === id);
      if (a) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search')))
        mk(`${a.manifest.name} · ${c.type}`, (page) => api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q) + (page > 1 ? '&skip=' + ((page - 1) * 50) : '')).then(j => norm((j.metas || []).map(m => ({ ...m, type: m.type || (c.type === 'tv' ? 'series' : (c.type || 'movie')), base: a.base })))));
    }
    else if (kind === 'cs') { const liveN = (csLiveFor(id) || {}).name || (S.csProviders || []).find(x => { const ln = String(x.name || '').toLowerCase(), q2 = String(id || '').toLowerCase(); return ln && q2 && (ln.includes(q2) || q2.includes(ln)); })?.name || id; mk(`${liveN}`, (page) => api('cs:search', liveN, q, page).then(items => norm(items))); }
    else if (kind === 'hk') { const liveH = hkLiveListFor(id)[0] || (S.hkProviders || []).find(x => x.id === id) || (S.hkProviders || []).find(x => x.name === id) || {}; const hid = liveH.id || id; mk(`${liveH.name || id}`, (page) => api('hk:search', hid, q, page).then(items => norm(items))); }
    else if (kind === 'nv') {
      try {
        const r = await api('meta:search', q);
        res.innerHTML = r.length ? `<h2>TMDB results · plays through installed scrapers</h2><div class="grid">${r.map(card).join('')}</div>` : '<div class="empty">No results.</div>'; bindCards(res); return;
      } catch (e) { res.innerHTML = `<div class="empty">${esc((e && e.message) || e)}</div>`; return; }
    }
  }
  if (!sections.length) return res.innerHTML = '<div class="empty">No results.</div>';
  res.innerHTML = sections.map((s, i) => `<h2>${esc(s.title)}</h2><div class="grid" id="srg${i}"></div><div class="srfoot" id="srf${i}"><button class="btn sm ghost srmore" data-sr="${i}">Load more ${esc(s.title)}</button></div>`).join('');
  bindCards(res);
  const loadMore = async (i) => {
    const s = sections[i]; if (!s || s.done || tok !== window.__searchTok || tab !== 'search' || !document.body.contains(res)) return;
    const foot = $('#srf' + i); if (foot) foot.innerHTML = '<div class="empty">Loading…</div>';
    s.page++;
    let items = [];
    try { items = (await s.load(s.page)) || []; } catch { items = []; }
    const fresh = items.filter(m => { const k = (m.tmdb ? 't' + m.tmdb : (m.src || '') + '|' + m.id); if (s.seen.has(k)) return false; s.seen.add(k); return true; });
    const grid = $('#srg' + i);
    if (!grid || !document.body.contains(grid)) return;
    if (fresh.length) { grid.insertAdjacentHTML('beforeend', fresh.map(card).join('')); bindCards(grid); }
    if (!items.length || !fresh.length) { s.done = true; if (foot) foot.innerHTML = `<div class="empty">${s.page <= 1 && !fresh.length ? 'No results here.' : 'End of results.'}</div>`; return; }
    if (foot) foot.innerHTML = `<button class="btn sm ghost srmore" data-sr="${i}">Load more ${esc(s.title)}</button>`;
    const nb = foot && foot.querySelector('.srmore');
    if (nb) { nb.onclick = () => loadMore(i); try { io.observe(nb); } catch {} }
  };
  const io = new IntersectionObserver((es) => es.forEach(e => { if (e.isIntersecting) { try { io.unobserve(e.target); } catch {} e.target.click(); } }), { root: $('#view') });
  res.querySelectorAll('.srmore').forEach(b => { b.onclick = () => loadMore(+b.dataset.sr); try { io.observe(b); } catch {} });
  await Promise.all(sections.map((_, i) => loadMore(i)));
});

// ---------- detail (FULL page, scrollable) & servers (FULL page, backdrop + chips) ----------
let viewBack = null; // where detail ← returns to
let viewBackShow = 'home'; // where show-all ← returns to
let homePoll = null; // engine-liveness poller while on home
let startingEngines = false;
const engineOf = (s) => s.engine || (/hikari/i.test(s.source || '') ? 'hikari' : /nuvio/i.test(s.source || '') ? 'nuvio' : /cloudstream/i.test(s.source || '') ? 'cloudstream' : 'stremio');
// Parse a series episode's number from its title ("S1E169 …") or id ("sn:en:eid").
const epNumOf = (e, i) => { const m = String((e && e.title) || '').match(/S\d+\s*E(\d+)/i) || String((e && e.id) || '').match(/:(\d+):[^:]*$/); const n = m ? +m[1] : NaN; return Number.isFinite(n) && n > 0 ? n : (i + 1); };
// Display name for a server row: provider name only, never the backend that fetched it.
const srcOf = (s) => String((s && s.source) || '').replace(/^(hikari|cloudstream|nuvio|stremio)\s*[·|\-–—:]\s*/i, '').trim() || 'Other';
// Preferred-provider rule: a tap plays first; auto-play tries "my provider" first.
// "My provider" = the extension the title came from / is playing from (e.g.
// anime4i for Renegade Immortal). A stored pref wins only if it actually serves
// this title — otherwise the title's own origin provider is used.
const originPref = (meta) => {
  try {
    const s = String((meta && meta.src) || '');
    if (s.startsWith('cs:')) return s.slice(3);
    if (s.startsWith('hk:')) return s.slice(3);
    if (s.startsWith('tmdb:')) return 'Nuvio';
    if (s && s !== 'tmdb:rec') return s;
  } catch {}
  return null;
};
window.__prefProv = window.__prefProv || null;
const effPref = (servers, meta) => {
  try {
    const names = new Set((servers || []).map(s => String(srcOf(s)).toLowerCase()));
    const cur = String(window.__prefProv || '').toLowerCase();
    if (cur && names.has(cur)) return window.__prefProv;
  } catch {}
  return originPref(meta);
};

const detailPageCache = new Map();
async function openDetail(m) {
  try { $('#modal').hidden = true; } catch {}
  if (tab === 'home') stashHome();
  if (tab !== 'detail' && tab !== 'servers' && tab !== 'showall') viewBack = tab;
  tab = 'detail';
  try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {}
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'home'));
  const v = $('#view'); v.scrollTop = 0;
  const dck = `${m.src || ''}|${m.type || ''}|${m.id || ''}|${m.base || ''}`;
  const dCached = detailPageCache.get(dck);
  const useCache = dCached && (Date.now() - dCached.ts < 10 * 60 * 1000);
  if (!useCache) {
    v.innerHTML = '<div class="dpage"><div class="dx-skel"><div class="sk a"></div><div class="sk b"></div><div class="sk c"></div><div class="sk d"></div></div></div>';
  } else {
    v.innerHTML = '<div class="dpage"></div>';
  }
  try {
    let meta = m, eps = [];
    const fromRec = m.src === 'tmdb:rec';
    const isCS = !fromRec && !!(m.src && m.src.startsWith('cs:')), isHK = !fromRec && !!(m.src && m.src.startsWith('hk:'));
    const isTMDB = !fromRec && !isCS && !isHK && !!(m.tmdb || (m.src && String(m.src).startsWith('tmdb:')) || /^tmdb:\d+/.test(String(m.id || '')));
    const prov = isCS ? m.src.slice(3) : isHK ? m.src.slice(3) : null;
    let tinfo = null, cast = [], studios = [], stills = {}, trailer = null, shots = [], slides = [], recs = [], facts = null, fullSrc = '', curSn = 1, videos = [], networks = [];
    if (useCache) {
      ({ meta, eps, tinfo, cast, studios, stills, trailer, shots, slides, recs, facts, fullSrc, curSn, videos, networks } = dCached.data);
    } else if (fromRec || isTMDB) {
      const tid = isTMDB ? Number(m.tmdb || (m.src ? String(m.src).split(':')[1] : null) || String(m.id || '').split(':')[1]) : null;
      const full = fromRec
        ? await api('tmdb:full', m.id, m.type === 'movie' ? 'movie' : 'series')
        : (heroFullGet(m) || await api('meta:full', m.name, m.type === 'movie' ? 'movie' : 'series', m.year, null, tid));
      if (full && !fromRec && !heroFullGet(m)) heroFullSet(m, full);
      meta = { ...m, src: isTMDB ? ('tmdb:' + (tid || full.id)) : m.src, poster: m.poster || full.meta.poster, backdrop: full.meta.backdrop || m.backdrop || m.poster,
        description: full.meta.overview, year: full.meta.year || m.year, genres: full.meta.genres, runtime: fmtMin(full.meta.runtime),
        rating: full.meta.rating, release: full.meta.release, tmdb: tid || full.id || m.tmdb };
      cast = full.cast; studios = full.studios; trailer = full.trailer; shots = full.shots; slides = full.slides; recs = full.recs; facts = full.facts; videos = full.videos || []; networks = full.networks || []; tinfo = { id: tid || full.id || m.id, rating: full.meta.rating };
      if (isTMDB && meta.type !== 'movie') {
        const sid = tid || full.id;
        try {
          const s1 = await api('meta:season', sid, 1);
          eps = (s1 || []).map(e => ({ id: `tmdb:${sid}:1:${e.n}`, title: `S1E${e.n}${e.name ? ' · ' + e.name : ''}`, image: e.still || null }));
        } catch {}
        if (!eps.length) eps = [{ id: `tmdb:${sid}:1:1`, title: meta.name }];
      }
    } else {
      // Run provider details AND TMDB/Cinemeta enrichment IN PARALLEL instead of waterfalling.
      const imdbGuess = m.imdbId || m.imdb_id || (/^tt\d+$/i.test(m.id || '') ? m.id : null);
      const cachedFull = heroFullGet(m);
      const fullP = cachedFull
        ? Promise.resolve(cachedFull)
        : api('meta:full', m.name, m.type === 'movie' ? 'movie' : 'series', m.year, imdbGuess).catch(() => null);
      const provP = (async () => {
        if (isCS) { const d = await api('cs:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
        else if (isHK) { const d = await api('hk:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
        else if (m.src) eps = await api('hikari:episodes', m.src, m.id);
        else {
          try {
            const j = await api('stremio:meta', m.base, m.type || 'movie', m.id);
            meta = { ...m, type: m.type || 'movie', ...j.meta };
            eps = (meta.videos || []).filter(v => v.season !== 0).map(v => ({ id: v.id, title: `S${v.season}E${v.episode}${v.title || v.name ? ' · ' + (v.title || v.name) : ''}` }));
          } catch (e) {
            meta = { ...m, type: m.type || (/:\d+:\d+$/.test(String(m.id || '')) ? 'series' : 'movie') };
            eps = [];
          }
          if (!eps.length && meta.type !== 'movie') eps = [{ id: m.id, title: meta.name || m.name || 'Play' }];
        }
      })();
      const [, full] = await Promise.all([provP, fullP]);
      if (full) {
        if (!cachedFull) heroFullSet(m, full);
        fullSrc = full.src; tinfo = { id: full.id, rating: full.meta.rating, imdbId: full.imdbId || imdbGuess };
        if (full.imdbId && !meta.imdbId) meta.imdbId = full.imdbId;
        if (fullSrc === 'tmdb' && full.id && !meta.tmdb) meta.tmdb = full.id;
        if (!meta.poster || !meta.backdrop) meta = { ...meta, poster: meta.poster || full.meta.poster, backdrop: meta.backdrop || full.meta.backdrop };
        cast = full.cast; studios = full.studios; trailer = full.trailer; shots = full.shots; slides = full.slides; recs = full.recs; facts = full.facts; videos = full.videos || []; networks = full.networks || [];
        if (!meta.description && full.meta.overview) meta = { ...meta, description: full.meta.overview };
        if (!meta.runtime && full.meta.runtime) meta = { ...meta, runtime: fmtMin(full.meta.runtime) };
        if (meta.type !== 'movie' && full.seasonStills) for (const s of full.seasonStills) { if (s.still) stills['s' + (s.season || '?') + 'e' + s.n] = s; }
      }
      if (meta.type !== 'movie' && eps.length) {
        let sn = 1; const first = eps[0].id || '';
        const hm = String(first).match(/^(\d+):\d+:/); if (hm) sn = +hm[1];
        else { const sm = String(eps[0].title || '').match(/S(\d+)/i); if (sm) sn = +sm[1]; }
        curSn = sn;
        try {
          if (tinfo && fullSrc === 'tmdb') { for (const e of await api('meta:season', tinfo.id, sn)) stills[e.n] = e; }
          else if (tinfo && tinfo.imdbId) { for (const e of await api('meta:season', null, sn, null, tinfo.imdbId)) stills[e.n] = e; }
        } catch {}
      }
    }
    if (!useCache && meta && meta.name) {
      detailPageCache.set(dck, { ts: Date.now(), data: { meta, eps, tinfo, cast, studios, stills, trailer, shots, slides, recs, facts, fullSrc, curSn, videos, networks } });
      if (detailPageCache.size > 60) detailPageCache.delete(detailPageCache.keys().next().value);
    }
    // TMDB stills win: provider art is often the same poster on every episode.
    const stillFor = (e, i) => { const n = epNumOf(e, i); return (stills[n] && stills[n].still) || (stills['s' + curSn + 'e' + n] && stills['s' + curSn + 'e' + n].still) || e.image || meta.backdrop || meta.poster || ''; };
    const isSeries = meta.type !== 'movie' && eps.length > 1;
    meta.__mid = m.id;
    const page = $('.dpage');
    const factsLine = (() => {
      if (!facts) return '';
      const parts = [];
      if (facts.status) parts.push(facts.status);
      if (facts.release) parts.push(facts.release);
      if (facts.runtime) parts.push(fmtMin(facts.runtime));
      if (facts.director) parts.push('Dir. ' + facts.director);
      if (facts.seasons) parts.push(facts.seasons + ' season' + (facts.seasons > 1 ? 's' : ''));
      if (facts.episodes) parts.push(facts.episodes + ' episodes');
      if (facts.budget) parts.push('Budget $' + Math.round(facts.budget / 1e6) + 'M');
      if (facts.revenue) parts.push('Revenue $' + Math.round(facts.revenue / 1e6) + 'M');
      if (facts.countries && facts.countries.length) parts.push(facts.countries.join(', '));
      return parts.length ? `<div class="dfacts">${parts.map(esc).join(' &nbsp;·&nbsp; ')}</div>` : '';
    })();
    if (!videos.length && trailer) videos = [{ key: trailer.key, name: trailer.name || 'Trailer', type: 'Trailer', url: trailer.url, thumb: trailer.key ? 'https://i.ytimg.com/vi/' + trailer.key + '/hqdefault.jpg' : '' }];
    const IC = (d, extra) => `<svg viewBox="0 0 24 24" ${extra || ''}>${d}</svg>`;
    const ICON = { play: IC('<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>'), back: IC('<path d="M19 12H5M12 19l-7-7 7-7"/>'), l: IC('<path d="M15 6l-6 6 6 6"/>'), r: IC('<path d="M9 6l6 6-6 6"/>'),
      film: IC('<circle cx="12" cy="12" r="10"/><path d="M10 8l6 4-6 4z" fill="currentColor"/>'), markOff: IC('<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/><path d="M12 7v6M9 10h6"/>'), markOn: IC('<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>') };
    const LSg = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
    const favObj = { id: m.id, type: m.type, name: meta.name || m.name, poster: meta.poster || m.poster, base: m.base, src: m.src, tmdb: m.tmdb };
    const isFav = () => LSg(pk('fav'), []).some(x => x.id === m.id);
    const fmtDate = (d) => { try { return new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };
    const badge = (cls, label, val) => `<span class="dx-badge ${cls}"><i>${label}</i>${esc(val)}</span>`;
    const metaBits = [meta.year || meta.releaseInfo, meta.runtime || (facts && facts.runtime ? fmtMin(facts.runtime) : ''), meta.type === 'movie' ? 'Movie' : 'Series'].filter(Boolean);
    const shotsUse = (shots || []).slice(0, 15), moreShots = Math.max(0, shotsUse.length - 5);
    const castCard = (c) => `<div class="dx-cast"><div class="cp" style="background-image:url('${esc(c.photo || '')}')"></div><b>${esc(c.name)}</b><small>${esc(c.character || '')}</small></div>`;
    const logos = (list) => list.map(x => x.logo ? `<img src="${esc(x.logo)}" title="${esc(x.name)}" alt="">` : `<span>${esc(x.name)}</span>`).join('');
    page.innerHTML = `<div class="dx" id="dx">
      <div class="dx-bg"><i class="on" style="background-image:url('${esc(meta.backdrop || meta.poster || '')}')"></i><i></i></div>
      <button class="dx-back" id="dback" aria-label="Back">${ICON.back}</button>
      <section class="dx-hero">
        <span class="dx-src">${esc((isCS || isHK) ? prov : (meta.src && String(meta.src).startsWith('nuvio:') ? 'Nuvio' : (meta.src && String(meta.src).startsWith('tmdb:') ? 'TMDB' : (meta.src || 'Stremio'))))}</span>
        <h1 class="dx-title">${esc(meta.name)}</h1>
        <div class="dx-meta">${metaBits.map(esc).join('<span class="dot">•</span>')}${facts && facts.status ? `<span class="dx-age">${esc(facts.status)}</span>` : ''}</div>
        <div class="dx-rates">${tinfo && tinfo.rating ? badge('tmdb', 'TMDB', Number(tinfo.rating).toFixed(1)) : ''}${meta.imdbRating ? badge('imdb', 'IMDb', meta.imdbRating) : ''}${(meta.genres || []).length ? `<span class="dx-genres">${(meta.genres || []).slice(0, 4).map(esc).join(', ')}</span>` : ''}</div>
        ${facts && facts.tagline ? `<p class="dx-tagline">“${esc(facts.tagline)}”</p>` : ''}
        <p class="dx-desc clamp" id="ddesc">${esc(meta.description || meta.overview || '')}</p>
        ${(meta.description || meta.overview || '').length > 190 ? '<button class="dx-more" id="dmore">Read more</button>' : ''}
        <div class="dx-actions"><button class="dx-play" id="watch">${ICON.play}<span>${isSeries ? 'Play E1' : 'Play'}</span></button><button class="dx-ico" id="fav" title="My list"></button>${trailer ? `<button class="dx-ico" id="trailer" title="Trailer">${ICON.film}</button>` : ''}</div>
      </section>
      ${isSeries ? `<section class="dx-sec"><div class="dx-sechead"><h2>Season ${curSn}</h2><small id="epcount">${eps.length} Episodes</small><div class="dx-tools"><input class="dx-search" id="epq" placeholder="Find episode"><select class="dx-pill" id="eprange" style="display:none"></select><button class="dx-pill" id="epprev" style="display:none">← Prev</button><button class="dx-pill" id="epnext" style="display:none">Next →</button><button class="dx-pill" id="epsort">Sort ↓</button></div></div><div class="dx-car" id="epgrid"></div><div class="dx-arrows"><button id="eprev">${ICON.l}</button><button id="enext">${ICON.r}</button></div></section>` : ''}
      ${cast.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>Cast &amp; Crew</h2><button class="dx-link" id="castall">View All →</button></div><div class="dx-car">${cast.slice(0, 12).map(castCard).join('')}</div></section>` : ''}
      ${videos.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>Videos &amp; Trailers</h2><small>${videos.length}</small></div><div class="dx-car">${videos.map((x, i) => `<button class="dx-vid" data-v="${i}"><div class="vt" style="background-image:url('${esc(x.thumb || '')}')"><span class="tg">${esc(String(x.type || 'Video').toUpperCase())}</span><span class="pb">${ICON.play}</span></div><b>${esc(x.name || '')}</b></button>`).join('')}</div></section>` : ''}
      ${shotsUse.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>Screenshots</h2><small>${shotsUse.length}</small></div><div class="dx-mosaic n${Math.min(5, shotsUse.length)}">${shotsUse.slice(0, 5).map((x, i) => `<button class="ms" data-s="${i}" style="background-image:url('${esc(x)}')">${i === 4 && moreShots ? `<span class="more"><b>+${moreShots}</b>more</span>` : ''}</button>`).join('')}</div></section>` : ''}
      ${recs.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>You may also like</h2></div><div class="row" id="recrow">${recs.map(r => `<div class="card" tabindex="0" data-rid="${r.id}" data-rt="${esc(r.title)}" data-rp="${esc(r.poster)}"><div class="img" style="background-image:url('${esc(r.poster)}')"></div><p>${esc(r.title)}</p><small>${esc(r.year || '')}${r.rating ? ' · TMDB ' + Number(r.rating).toFixed(1) : ''}</small></div>`).join('')}</div></section>` : ''}
      ${networks.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>Networks</h2></div><div class="dx-logos">${logos(networks)}</div></section>` : ''}
      ${studios.length ? `<section class="dx-sec"><div class="dx-sechead"><h2>Production studios</h2></div><div class="dx-logos">${logos(studios)}</div></section>` : ''}
      <div style="height:70px"></div></div>`;
    const dx = $('#dx');
    $('#dback').onclick = () => go(viewBack && viewBack !== 'detail' ? viewBack : 'home');
    const favBtn = $('#fav'), paintFav = () => { favBtn.innerHTML = isFav() ? ICON.markOn : ICON.markOff; favBtn.classList.toggle('on', isFav()); };
    paintFav();
    favBtn.onclick = () => { let f = LSg(pk('fav'), []); f = isFav() ? f.filter(x => x.id !== m.id) : [favObj, ...f]; localStorage.setItem(pk('fav'), JSON.stringify(f)); paintFav(); toast(isFav() ? 'Added to My list' : 'Removed from My list'); };
    if (trailer) $('#trailer').onclick = () => api('open:external', trailer.url);
    const dm = $('#dmore'); if (dm) dm.onclick = () => { const d = $('#ddesc'); const open = d.classList.toggle('clamp'); dm.textContent = open ? 'Read more' : 'Show less'; };
    page.querySelectorAll('[data-v]').forEach(b => b.onclick = () => api('open:external', videos[+b.dataset.v].url));
    const modal = $('#modal');
    const lightbox = (list, start) => { let i = start; modal.hidden = false; const draw = () => { modal.innerHTML = `<div class="dx-lb"><button class="dx-ico x" id="lbx">✕</button><button class="dx-ico n p" id="lbp">${ICON.l}</button><img src="${esc(list[i])}" alt=""><button class="dx-ico n nx" id="lbn">${ICON.r}</button><span class="c">${i + 1} / ${list.length}</span></div>`;
      $('#lbx').onclick = () => modal.hidden = true; $('#lbp').onclick = (e) => { e.stopPropagation(); i = (i - 1 + list.length) % list.length; draw(); }; $('#lbn').onclick = (e) => { e.stopPropagation(); i = (i + 1) % list.length; draw(); }; };
      modal.onclick = (e) => { if (e.target === modal || e.target.classList.contains('dx-lb')) modal.hidden = true; }; draw(); };
    page.querySelectorAll('[data-s]').forEach(b => b.onclick = () => lightbox(shotsUse, +b.dataset.s));
    const ca = $('#castall'); if (ca) ca.onclick = () => { modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
      modal.innerHTML = `<div class="sheet" style="width:min(1100px,94vw)"><div class="flex"><h1 class="sp" style="margin:0">Cast &amp; Crew</h1><button class="btn sm ghost" id="cx">✕ Close</button></div><div class="dx-castgrid">${cast.map(castCard).join('')}</div></div>`; $('#cx').onclick = () => modal.hidden = true; };
    const recRow = $('#recrow');
    if (recRow) recRow.querySelectorAll('.card').forEach(c => { const go = () => openDetail({ id: +c.dataset.rid, type: meta.type === 'movie' ? 'movie' : 'series', name: c.dataset.rt, poster: c.dataset.rp, src: 'tmdb:rec' }); c.onclick = go; c.onkeydown = (e) => { if (e.key === 'Enter') go(); }; });
    // Backdrop: cross-fading slideshow, and the backdrop blurs/dims as you scroll (like the reference).
    v.onscroll = () => { const d = $('#dx'); if (d) d.style.setProperty('--s', Math.min(1, v.scrollTop / 460)); };
    const layers = dx.querySelectorAll('.dx-bg i'), slidesAll = [meta.backdrop, ...slides].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).slice(0, 8);
    if (slidesAll.length > 1) {
      slidesAll.forEach(u => { const im = new Image(); im.src = u; });
      let si = 0, top = 0;
      window.__dslide = setInterval(() => {
        if (tab !== 'detail' || !document.body.contains(dx)) { try { clearInterval(window.__dslide); } catch {} window.__dslide = null; return; }
        si = (si + 1) % slidesAll.length; const nxt = layers[1 - top];
        nxt.style.backgroundImage = `url('${slidesAll[si]}')`; nxt.classList.add('on'); layers[top].classList.remove('on'); top = 1 - top;
      }, 3000);
    }
    const renderEps = (list) => {
      const car = $('#epgrid');
      car.innerHTML = list.map((e) => {
        const i = eps.indexOf(e), en = epNumOf(e, i), st = stills[en] || stills['s' + curSn + 'e' + en] || {}, img = stillFor(e, i);
        const parts = String(e.title || '').split('·'), title = (parts.length > 1 ? parts.slice(1).join('·') : parts[0]).trim() || ('Episode ' + (i + 1));
        const date = st.air || st.air_date || st.date || st.release || '', rt = st.runtime ? 'Runtime: ' + st.runtime + 'm' : '', rate = st.rating || st.vote_average || st.vote;
        return `<button class="dx-ep" data-i="${i}" style="background-image:url('${esc(img)}')">${rate ? `<span class="rt">★ ${Number(rate).toFixed(1)}</span>` : ''}<div class="eb"><small>EPISODE ${en}</small><b>${esc(title)}</b><span>${esc([rt, date ? fmtDate(date) : ''].filter(Boolean).join(' · '))}</span></div></button>`;
      }).join('') || '<div class="empty">No episodes match.</div>';
      car.querySelectorAll('.dx-ep').forEach(b => b.onclick = () => openServers(meta, eps, +b.dataset.i));
    };
    if (isSeries) {
      const RANGE = 30;
      let desc = false, q = '', r0 = 0;
      const rsel = $('#eprange'), rpv = $('#epprev'), rnx = $('#epnext'), cnt = $('#epcount');
      const pages = () => Math.max(1, Math.ceil(eps.length / RANGE));
      const paintRange = () => {
        const show = eps.length > RANGE;
        for (const el of [rsel, rpv, rnx]) if (el) el.style.display = show ? '' : 'none';
        if (!show || !rsel) return;
        rsel.innerHTML = Array.from({ length: pages() }, (_, k) => `<option value="${k * RANGE}">${k * RANGE + 1} – ${Math.min(eps.length, k * RANGE + RANGE)}</option>`).join('');
        r0 = Math.min(r0, (pages() - 1) * RANGE); rsel.value = String(r0);
      };
      const applyEps = () => {
        let list;
        if (q) list = eps.filter(e => (e.title || '').toLowerCase().includes(q) || String(epNumOf(e, eps.indexOf(e))) === q);
        else { const arr = desc ? [...eps].reverse() : eps; list = arr.slice(r0, r0 + RANGE); }
        if (cnt) cnt.textContent = q ? `${list.length} match${list.length === 1 ? '' : 'es'}` : (eps.length > RANGE ? `Showing ${r0 + 1}–${Math.min(eps.length, r0 + RANGE)} of ${eps.length}` : `${eps.length} Episodes`);
        renderEps(list);
      };
      paintRange();
      $('#epq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); applyEps(); };
      $('#epsort').onclick = (e) => { desc = !desc; e.target.textContent = desc ? 'Sort ↑' : 'Sort ↓'; applyEps(); };
      if (rsel) rsel.onchange = () => { r0 = +rsel.value || 0; applyEps(); };
      if (rpv) rpv.onclick = () => { r0 = Math.max(0, r0 - RANGE); if (rsel) rsel.value = String(r0); applyEps(); };
      if (rnx) rnx.onclick = () => { r0 = Math.min((pages() - 1) * RANGE, r0 + RANGE); if (rsel) rsel.value = String(r0); applyEps(); };
      $('#eprev').onclick = () => $('#epgrid').scrollBy({ left: -$('#epgrid').clientWidth * 0.8, behavior: 'smooth' });
      $('#enext').onclick = () => $('#epgrid').scrollBy({ left: $('#epgrid').clientWidth * 0.8, behavior: 'smooth' });
      applyEps();
      $('#watch').onclick = () => openServers(meta, eps, 0);
    } else {
      const singleEps = eps.length ? eps : [{ id: meta.type === 'movie' && isHK ? null : m.id, title: meta.name }];
      $('#watch').onclick = () => openServers(meta, singleEps, 0);
    }
  } catch (e) { const pg = $('.dpage'); if (pg) pg.innerHTML = `<div class="empty">${esc(e.message)}</div><div style="text-align:center"><button class="btn" onclick="void 0" id="derrback">← Back</button></div>`; const bb = $('#derrback'); if (bb) bb.onclick = () => views.home(); }
}

// Ask every installed extension for servers, tagged so the Servers page can filter by chip.
// Universal: the title that was opened is re-searched in every other installed
// extension (same title → best match → same episode number), so Play on one
// extension shows servers from ALL installed extensions.
async function collectServers(meta, id, onOne, ep, gen) {
  const type = /movie/i.test(meta.type || '') ? 'movie' : 'series';
  const isCS = !!(meta.src && meta.src.startsWith('cs:')), isHK = !!(meta.src && meta.src.startsWith('hk:'));
  const prov = isCS ? meta.src.slice(3) : isHK ? meta.src.slice(3) : null;
  const out = [], seenU = new Set();
  const key = (r) => r.url || r.externalUrl || ('tor:' + (r.infoHash || '') + ':' + (r.fileIdx || 0));
  const dedupKey = (r) => `${srcOf(r).toLowerCase()}|${key(r)}`;
  const errs = [];
  const snap = () => { const s = [...out]; s.errors = [...errs]; return s; };
  const tag = (engine) => (rows) => {
    if (gen != null && gen !== window.__playGen) return; // stale race — drop
    const list = ((rows || []).filter(Boolean) || []).map(r => ({ ...r, engine: r.engine || engine })).filter(r => !r.error && key(r) && !seenU.has(dedupKey(r)));
    list.forEach(r => seenU.add(dedupKey(r)));
    out.push(...list);
    try { onOne && onOne(snap()); } catch {}
  };
  // Always sync live engine status so recently-loaded CS/HK providers are never missed.
  await Promise.all([
    api('cs:status').then(st => { if (st && st.providers) S.csProviders = st.providers; S.csRunning = !!(st && st.running); S.csStarting = !!(st && st.starting); }).catch(() => {}),
    api('hk:status').then(st => { if (st && st.providers) S.hkProviders = st.providers; S.hkRunning = !!(st && st.running); S.hkStarting = !!(st && st.starting); }).catch(() => {}),
  ]);
  const jobs = [];
  const add = (engine, label, p) => jobs.push(Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out after 45s')), 45000))]).then(tag(engine)).catch((e) => { errs.push(label + ': ' + String((e && e.message) || e).slice(0, 140)); }));
  const q = String(meta.name || '').trim();
  const normQ = (s) => String(s || '').toLowerCase().replace(/\(\d{4}\)/g, ' ').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const qNorm = normQ(q);
  const rankMatches = (items) => {
    if (!items || !items.length) return [];
    const scored = items.map((x, idx) => {
      const xn = normQ(x.name || x.title);
      let sc = 9;
      if (!xn || !qNorm) sc = 9;
      else if (xn === qNorm) sc = 0;
      else if (xn.startsWith(qNorm) || qNorm.startsWith(xn)) sc = 1;
      else if (xn.includes(qNorm) || qNorm.includes(xn)) sc = 2;
      else {
        const qt = qNorm.split(' ').filter(Boolean), xt = new Set(xn.split(' ').filter(Boolean));
        const hit = qt.filter(w => xt.has(w)).length;
        if (hit && hit >= Math.ceil(qt.length * 0.6)) sc = 3;
      }
      return { x, sc, idx };
    });
    scored.sort((a, b) => (a.sc - b.sc) || (a.idx - b.idx));
    return scored.slice(0, 2).map(s => s.x);
  };
  const altQ = q.replace(/\s*\(\d{4}\)\s*$/, '').split(/[:\-–—]/)[0].trim();
  const searchWithFallback = async (fn) => {
    let res = await fn(q).catch(() => []);
    if ((!res || !res.length) && altQ && altQ.length >= 2 && altQ !== q) res = await fn(altQ).catch(() => []);
    return res || [];
  };
  const seOf = (t, raw) => { const m = String(t || '').match(/S(\d+)\s*E(\d+)/i) || String(raw || '').match(/:(\d+):[^:]*$/); return m ? [(m[1] !== undefined && m[2] !== undefined) ? +m[1] : 1, m[2] !== undefined ? +m[2] : +m[1]] : [1, null]; };
  const [curSn, curEn] = seOf(ep && ep.title, (ep && ep.id) || id);
  const matchEpNo = (list, sn, en) => {
    const arr = list || [];
    if (!arr.length) return null;
    if (en == null) return arr[0];
    // 1. Exact Season + Episode match
    const exact = arr.find(e => {
      const m = String(e.title || '').match(/S(\d+)\s*E(\d+)/i);
      if (m && +m[1] === (sn || 1) && +m[2] === en) return true;
      const m2 = String(e.id || '').match(/^(\d+):(\d+):/);
      return m2 && +m2[1] === (sn || 1) && +m2[2] === en;
    });
    if (exact) return exact;
    // 2. Episode-number match (S*E<n>, E<n>, Episode <n>, :n:id, or leading number)
    const byNum = arr.find(e => {
      const t = String(e.title || '');
      const m = t.match(/S\d+\s*E(\d+)/i) || t.match(/\bE(?:p(?:isode)?)?\.?\s*0*(\d+)\b/i) || t.match(/^\s*0*(\d+)\b/);
      if (m && +m[1] === en) return true;
      const m2 = String(e.id || '').match(/:(\d+):[^:]*$/);
      return m2 && +m2[1] === en;
    });
    if (byNum) return byNum;
    // 3. Single-entry fallback (only if it does not declare a conflicting episode number)
    if (arr.length === 1 && en === 1) return arr[0];
    return null;
  };
  // Shared IMDb/TMDB resolution so Stremio & Nuvio don't make duplicate lookups.
  let metaLookupP = null;
  const resolveIds = () => {
    if (metaLookupP) return metaLookupP;
    metaLookupP = (async () => {
      let imdbId = meta.imdbId || meta.imdb_id || (/^tt\d+/i.test(String(id || '')) ? String(id).split(':')[0] : null) || (/^tt\d+/i.test(String(meta.id || '')) ? String(meta.id).split(':')[0] : null);
      let tmdbId = (String(id || '').match(/^tmdb:(\d+)/) || [])[1] || (String(meta.src || '').match(/^tmdb:(\d+)/) || [])[1] || meta.tmdb || null;
      if ((!imdbId || !tmdbId) && q) {
        try {
          const f = await api('meta:full', q, type, meta.year, imdbId, tmdbId);
          if (f) {
            if (!tmdbId && f.src === 'tmdb' && f.id) tmdbId = f.id;
            if (!imdbId && f.imdbId) imdbId = f.imdbId;
            if (!imdbId && /^tt\d+/i.test(String(f.id || ''))) imdbId = f.id;
          }
        } catch {}
      }
      return { imdbId, tmdbId };
    })();
    return metaLookupP;
  };
  // Direct (exact-episode) lookups first — fastest, always the right episode.
  const queriedCs = new Set(), queriedHk = new Set();
  if (isCS && prov && id) {
    queriedCs.add(prov);
    add('cloudstream', prov, api('cs:links', prov, id));
  } else if (isHK && prov) {
    queriedHk.add(prov);
    add('hikari', prov, api('hk:streams', prov, meta.id, id));
  } else if (meta.src && !String(meta.src).startsWith('tmdb:')) {
    add('scraper', meta.src, api('hikari:streams', meta.src, id));
  }
  const runCsProv = async (n) => {
    const res = await searchWithFallback((qq) => api('cs:search', n, qq));
    const cands = rankMatches(res);
    if (!cands.length) { errs.push(n + ': no match'); return []; }
    for (const b of cands) {
      try {
        const d = await api('cs:details', n, b.id);
        if (type === 'movie') {
          const ep0 = (d && d.eps && d.eps[0]) || { id: b.id };
          const links = await api('cs:links', n, ep0.id || b.id);
          if (links && links.length) return links;
        } else {
          const t = matchEpNo(d && d.eps, curSn, curEn);
          if (t) {
            const links = await api('cs:links', n, t.id);
            if (links && links.length) return links;
          }
        }
      } catch {}
    }
    errs.push(n + (type === 'movie' ? ': no streams' : ': episode not found'));
    return [];
  };
  const runHkProv = async (n) => {
    const res = await searchWithFallback((qq) => api('hk:search', n, qq));
    const cands = rankMatches(res);
    if (!cands.length) { errs.push(n + ': no match'); return []; }
    for (const b of cands) {
      try {
        const d = await api('hk:details', n, b.id);
        if (type === 'movie') {
          const ep0 = d && d.eps && d.eps[0];
          const streams = await api('hk:streams', n, b.id, ep0 ? ep0.id : undefined);
          if (streams && streams.length) return streams;
        } else {
          const t = matchEpNo(d && d.eps, curSn, curEn);
          if (t) {
            const streams = await api('hk:streams', n, b.id, t.id);
            if (streams && streams.length) return streams;
          }
        }
      } catch {}
    }
    errs.push(n + (type === 'movie' ? ': no streams' : ': episode not found'));
    return [];
  };
  // Query all currently-live CloudStream, Hikari, Universal Scrapers, Stremio, and Nuvio providers in parallel.
  if (q) {
    for (const n of tickedCs()) {
      if (queriedCs.has(n)) continue;
      queriedCs.add(n);
      add('cloudstream', n, runCsProv(n));
    }
    for (const n of tickedHk()) {
      if (queriedHk.has(n)) continue;
      queriedHk.add(n);
      add('hikari', n, runHkProv(n));
    }
    for (const s of (S.scrapers || [])) {
      if (!isCS && !isHK && meta.src === s.name) continue;
      add('scraper', s.name, (async () => {
        const res = await searchWithFallback((qq) => api('hikari:search', s.name, qq));
        const b = rankMatches(res)[0]; if (!b) { errs.push(s.name + ': no match'); return []; }
        const list = await api('hikari:episodes', s.name, b.id);
        if (type === 'movie') return api('hikari:streams', s.name, ((list || [])[0] || {}).id || b.id);
        const t = matchEpNo(list, curSn, curEn); if (!t) { errs.push(s.name + ': episode not found'); return []; }
        return api('hikari:streams', s.name, t.id);
      })());
    }
  }
  // Stremio: run EVERY stream addon independently (by direct Stremio ID or resolved IMDb ID).
  const isStremioOrigin = !meta.src && id;
  for (const a of (S.addons || [])) {
    const hasStream = (a.manifest.resources || []).some(r => (r.name || r) === 'stream');
    if (hasStream) {
      add('stremio', a.manifest.name, (async () => {
        let stId = isStremioOrigin ? id : null;
        if (!stId) {
          const { imdbId, tmdbId } = await resolveIds();
          const baseId = imdbId || (tmdbId ? `tmdb:${tmdbId}` : null);
          if (!baseId) return [];
          stId = type === 'movie' ? baseId : `${baseId}:${curSn || 1}:${curEn || 1}`;
        }
        return api('stremio:streamsFor', a.base, type, stId);
      })());
    }
    if (q && !isStremioOrigin) {
      for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search'))) {
        add('stremio', a.manifest.name + ' search', (async () => {
          const j = await api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q));
          const metas = (j.metas || []).slice(0, 2), all = [];
          for (const mm of metas) {
            try {
              const mmType = mm.type || (c.type === 'tv' ? 'series' : c.type);
              const reqId = (type === 'series' && !String(mm.id).includes(':')) ? `${mm.id}:${curSn || 1}:${curEn || 1}` : mm.id;
              const st = await api('stremio:streamsFor', a.base, mmType, reqId);
              for (const s of (st || [])) all.push({ ...s, title: `${mm.name || mm.title || ''} · ${s.title || s.name || ''}` });
            } catch {}
          }
          return all;
        })());
      }
    }
  }
  // Nuvio: run EACH installed scraper as its own parallel job so one slow/broken scraper never stalls the rest.
  const nvAliases = type === 'movie' ? ['movie'] : ['tv', 'series', 'anime', 'show'];
  const activeNuvio = (S.nuvio || []).flatMap(r => (r.scrapers || []).filter(sc => sc.installed && (!Array.isArray(sc.supportedTypes) || !sc.supportedTypes.length || sc.supportedTypes.some(t => nvAliases.includes(String(t).toLowerCase())))).map(sc => ({ repo: r, sc })));
  for (const { repo, sc } of activeNuvio) {
    add('nuvio', sc.name || sc.id, (async () => {
      let rawNuvioId = (meta.src && String(meta.src).startsWith('tmdb:')) ? id : null;
      if (!rawNuvioId) {
        const { tmdbId, imdbId } = await resolveIds();
        const baseId = tmdbId ? `tmdb:${tmdbId}` : imdbId;
        if (!baseId) { errs.push((sc.name || sc.id) + ': no TMDB/IMDB id'); return []; }
        rawNuvioId = type === 'movie' ? baseId : `${baseId}:${curSn || 1}:${curEn || 1}`;
      }
      return api('nuvio:runOne', repo.base, sc.id, type, rawNuvioId);
    })());
  }
  // If CS/HK engines are still starting up and have installed plugins not yet live, wait briefly and query newly-loaded providers too.
  const wantMoreCs = (S.cs3 || []).some(r => (r.plugins || []).some(p => p.installed)) && (S.csStarting || !(S.csProviders || []).length);
  const wantMoreHk = (S.hikari || []).some(r => (r.plugins || []).some(p => p.installed && !p.bridgedCs)) && (S.hkStarting || !(S.hkProviders || []).length);
  if (q && (wantMoreCs || wantMoreHk)) {
    try { ensureEngines(); } catch {}
    jobs.push((async () => {
      const subJobs = [];
      for (let i = 0; i < 12; i++) {
        if (gen != null && gen !== window.__playGen) return;
        await new Promise(r => setTimeout(r, 2000));
        const [a, b] = await Promise.all([api('cs:status').catch(() => null), api('hk:status').catch(() => null)]);
        if (a && a.providers) S.csProviders = a.providers;
        if (b && b.providers) S.hkProviders = b.providers;
        for (const n of tickedCs()) {
          if (!queriedCs.has(n)) {
            queriedCs.add(n);
            subJobs.push(Promise.race([runCsProv(n), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 40000))]).then(tag('cloudstream')).catch(e => { errs.push(n + ': ' + String((e && e.message) || e).slice(0, 120)); }));
          }
        }
        for (const n of tickedHk()) {
          if (!queriedHk.has(n)) {
            queriedHk.add(n);
            subJobs.push(Promise.race([runHkProv(n), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out')), 40000))]).then(tag('hikari')).catch(e => { errs.push(n + ': ' + String((e && e.message) || e).slice(0, 120)); }));
          }
        }
        if ((!wantMoreCs || !(a && a.starting)) && (!wantMoreHk || !(b && b.starting))) break;
      }
      if (subJobs.length) await Promise.allSettled(subJobs);
    })());
  }
  await Promise.race([Promise.allSettled(jobs), new Promise(r => setTimeout(r, 55000))]);
  out.errors = errs;
  return out;
}

// Shared server browser: engine chips + source chips + search/quality + grouped rows.
// Used by both the full-window servers page and the in-player servers drawer.
const srvState = () => ({ eng: 'all', src: 'all', qual: 'all', text: '' });
const srvGroups = (servers, pref) => { const g = {}; for (const s of servers) { const k = srcOf(s); (g[k] = g[k] || []).push(s); } const pl = String(pref || '').toLowerCase(); return Object.keys(g).sort((a, b) => (((String(b).toLowerCase() === pl) ? 1 : 0) - ((String(a).toLowerCase() === pl) ? 1 : 0)) || (g[b].length - g[a].length)).map(k => ({ name: k, rows: g[k] })); };
const srvOk = (s, f) => (f.eng === 'all' || engineOf(s) === f.eng) && (f.src === 'all' || srcOf(s) === f.src) && (f.qual === 'all' || qOf(s) === f.qual) && (!f.text || `${s.source || ''} ${s.title || ''} ${s.name || ''}`.toLowerCase().includes(f.text));
function srvChipsHtml(servers, f, pfx) {
  const engOrder = ENGS.map(e => e[0]);
  const ecount = {}, present = new Set();
  for (const s of servers) { const k = engineOf(s); ecount[k] = (ecount[k] || 0) + 1; present.add(k); }
  // With a single engine/source the filter row is noise (and two "All" pills) — hide it.
  const multiEng = engOrder.filter(k => k !== 'all' && present.has(k)).length > 1;
  const engChips = multiEng ? [['all', 'All', null, servers.length]].concat(engOrder.filter(k => k !== 'all' && present.has(k)).map(k => [k, engLabel(k), (ENGS.find(e => e[0] === k) || [])[2], ecount[k]])) : [];
  const groups = srvGroups(servers);
  const quals = [...new Set(servers.map(qOf))].sort((a, b) => qRank(b) - qRank(a) || (a < b ? -1 : 1));
  const qCount = (w) => servers.filter(s => qOf(s) === w).length;
  return (multiEng ? `<div class="schips eng">${engChips.map(([k, l, dot, n]) => `<button class="chip${f.eng === k ? ' on' : ''}" data-${pfx}e="${esc(k)}">${dot ? `<span class="edot" style="background:${dot}"></span>` : ''}${esc(l)} <span class="n">${n}</span></button>`).join('')}</div>` : '')
  + (groups.length > 1 ? `<div class="schips src">${[[ 'all', `All sources`, servers.length ]].concat(groups.map(g => [g.name, g.name, g.rows.length])).map(([k, l, n]) => `<button class="chip${f.src === k ? ' on' : ''}" data-${pfx}s="${esc(k)}">${esc(l)} <span class="n">${n}</span></button>`).join('')}</div>` : '')
  + `<div class="sfilter"><input class="in" id="${pfx}q" placeholder="Search servers…" value="${esc(f.text)}"><span class="sp"></span>${[['all', 'Any quality', servers.length]].concat(quals.map(w => [w, w, qCount(w)])).map(([k, l, n]) => `<button class="chip${f.qual === k ? ' on' : ''}" data-${pfx}q="${esc(k)}">${esc(l)} <span class="n">${n}</span></button>`).join('')}</div>`;
}
function srvBindChips(root, servers, f, rerender, pfx) {
  root.querySelectorAll(`[data-${pfx}e]`).forEach(b => b.onclick = () => { f.eng = b.dataset[pfx + 'e']; rerender(); });
  root.querySelectorAll(`[data-${pfx}s]`).forEach(b => b.onclick = () => { f.src = b.dataset[pfx + 's']; rerender(); });
  root.querySelectorAll(`[data-${pfx}q]`).forEach(b => b.onclick = () => { f.qual = b.dataset[pfx + 'q']; rerender(); });
  const q = root.querySelector('#' + pfx + 'q');
  if (q) q.oninput = () => { f.text = q.value.trim().toLowerCase(); const pos = q.selectionStart; rerender(); const nq = root.querySelector('#' + pfx + 'q'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch {} } };
}
function srvRowHtml(s, idx, cur) {
  const name = srcOf(s), tags = qChips(s).map(x => `<span class="tag">${esc(x)}</span>`).join('');
  const sub = (s.title || s.name || s.description || s.url || s.infoHash || '').trim();
  const eng = engineOf(s);
  return `<div class="srow${idx === cur ? ' cur' : ''}" data-i="${idx}"><span class="sav" style="background:${avColor(name)}">${esc(name.slice(0, 1).toUpperCase())}</span><span class="st"><b>${esc(name)}${idx === cur ? ' · playing' : ''}</b><small>${esc(sub)}</small></span><span class="schips2">${tags}<span class="tag eng">${esc(engLabel(eng))}</span></span><button class="splay" data-i="${idx}">▶</button></div>`;
}

// Full-window servers screen: fullscreen TMDB backdrop, chips on top, list below.
async function openServers(meta, eps, epIdx) {
  try { $('#modal').hidden = true; } catch {}
  tab = 'servers';
  try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {}
  document.querySelectorAll('#nav button').forEach(b => b.classList.remove('on'));
  const v = $('#view'); v.scrollTop = 0; v.onscroll = null;
  const ep = eps[Math.max(0, Math.min(epIdx || 0, eps.length - 1))] || { id: null, title: meta.name };
  const epTitle = ep.title || meta.name;
  const curEp = eps.indexOf(ep);
  let bg = meta.backdrop || meta.poster || '';
  const f = srvState();
  let servers = [];
  let done = false;
  v.innerHTML = `<div class="srvpage"><div class="srvbg" style="background-image:url('${esc(bg)}')"></div><div class="srvshade"></div>
    <div class="srvbody"><button class="dbback" id="srvback">←</button>
    <div class="srvhead"><img class="srvposter" src="${esc(meta.poster || bg)}" alt=""><div class="srvtitle"><span class="tag">${esc(meta.type === 'movie' ? 'Movie' : 'Episode')}</span><h1>${esc(meta.name)}</h1><p class="mute">${esc(epTitle)}</p><div class="srvmeta mute" id="srvmeta"></div><span class="srvcount" id="srvcount"></span></div></div>
    <div class="chips" id="srvchips"></div>
    <div id="srvlist"><div class="empty">Asking every source…</div></div></div></div>`;
  $('#srvback').onclick = () => openDetail({ id: meta.__mid || meta.id, type: meta.type, name: meta.name, poster: meta.poster, base: meta.base, src: meta.src });
  const render = () => {
    const groups = srvGroups(servers, effPref(servers, meta));
    const sc = $('#srvcount'); if (sc) sc.textContent = `${servers.length} servers from ${groups.length} sources`;
    $('#srvchips').innerHTML = srvChipsHtml(servers, f, 'srv');
    srvBindChips($('#srvchips'), servers, f, render, 'srv');
    const vis = groups.map(g => ({ g: g.name, rows: g.rows.filter(s => srvOk(s, f)) })).filter(x => x.rows.length);
    $('#srvlist').innerHTML = (vis.length ? vis.map(({ g, rows }) => `<div class="drg"><span class="sav sm" style="background:${avColor(g)}">${esc(g.slice(0, 1).toUpperCase())}</span><b>${esc(g)}</b><span class="tag">${rows.length}</span></div>` + rows.map(s => srvRowHtml(s, servers.indexOf(s), -1)).join('')).join('') : (done ? '<div class="empty">No streams found for this filter. Try All — or reopen in a bit, sources load in the background.</div>' + ((servers.errors || []).length ? '<div class="mute" style="text-align:center;padding:6px 18px 14px">Tried: ' + esc((servers.errors || []).slice(0, 6).join(' · ')) + '</div>' : '') : '<div class="empty">Asking every source…</div>'))
      + (done ? '' : `<div class="mute" style="text-align:center;padding:10px">${servers.length} found so far…</div>`);
    $('#srvlist').querySelectorAll('.srow').forEach(el => el.onclick = () => playFromList(servers, +el.dataset.i, epTitle, meta, eps, curEp));
  };
  // Keep the origin id so ← can rebuild detail.
  meta.__mid = meta.__mid || meta.id;
  render();
  // Enrich the header (rating/year/runtime/genres) + backdrop via TMDB.
  api('meta:full', meta.name, meta.type === 'movie' ? 'movie' : 'series', meta.year).then(full => {
    if (!full || tab !== 'servers') return;
    const hi = full.meta.backdrop || (full.slides || [])[0];
    if (hi && !meta.backdrop) { bg = hi; const el = document.querySelector('.srvbg'); if (el) el.style.backgroundImage = `url('${hi}')`; }
    const mh = $('#srvmeta');
    if (mh) mh.textContent = [full.meta.rating ? '★ ' + Number(full.meta.rating).toFixed(1) : '', full.meta.year || meta.year || '', full.meta.runtime ? fmtMin(full.meta.runtime) : '', ...((full.meta.genres || []).slice(0, 4))].filter(Boolean).join(' · ');
  }).catch(() => {});
  // Engines may be down (cold start / crash) — kick now; collectServers also waits for any booting CS/HK engines in parallel.
  try { ensureEngines(); } catch {}
  const cKey = `${meta.__mid || meta.id}|${curEp}|${ep.id || ''}`;
  window.__srvCollectDone = null;
  window.__srvCollectingKey = cKey;
  const syncLive = (live) => {
    servers = live;
    if (tab === 'servers') render();
    const pc = window.__playerCtx;
    if (pc && pc.meta === meta && pc.epIdx === curEp) {
      mergeServers(pc, live);
      refreshPlayerDrawer();
    }
  };
  servers = await collectServers(meta, ep.id, syncLive, ep);
  if (window.__srvCollectingKey === cKey) window.__srvCollectDone = cKey;
  done = true; if (tab === 'servers') render();
  syncLive(servers);
  // Expose the finished list to the player drawer even if the user already pressed play.
  window.__lastServers = { list: servers, meta, eps };
}

// Back-compat: anything that called loadStreams(meta, id, title) now opens the servers page.
async function loadStreams(meta, id, title) {
  const eps = [{ id, title }];
  return openServers(meta, eps, 0);
}

// Provider settings editor (modal — prompt() does not exist in Electron).
async function cfgModal(base, sid) {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  modal.innerHTML = '<div class="sheet" style="width:min(560px,92vw)"><div class="empty">Loading settings…</div></div>';
  let current = {}; try { current = await api('nuvio:settings:get', base, sid) || {}; } catch (e) { modal.innerHTML = `<div class="sheet" style="width:min(560px,92vw)"><div class="empty">${esc(e.message)}</div></div>`; return; }
  modal.innerHTML = `<div class="sheet" style="width:min(560px,92vw)"><h1 style="font-size:20px">Provider settings</h1><p class="mute">${esc(sid)} — JSON object</p>
  <textarea class="in" id="cfgjson" rows="10" style="font-family:monospace;margin-top:10px">${esc(JSON.stringify(current, null, 2))}</textarea>
  <div class="flex" style="margin-top:12px"><span class="sp"></span><button class="btn ghost sm" id="cfgcancel">Cancel</button><button class="btn sm" id="cfgsave">Save</button></div></div>`;
  $('#cfgcancel').onclick = () => modal.hidden = true;
  $('#cfgsave').onclick = guard(async () => { await api('nuvio:settings:set', base, sid, $('#cfgjson').value); modal.hidden = true; toast('Provider settings saved'); });
}

// ---------- player ----------
const vid = $('#vid'); let hls = null, hideT, playToken = 0;
let ploadBg = '', ploadTitle = '';
function ploadShow(bg, title, sub) {
  if (bg) ploadBg = bg; if (title) ploadTitle = title;
  const pl = $('#pload'); pl.hidden = false;
  pl.style.backgroundImage = ploadBg ? `url("${String(ploadBg).replace(/"/g, '')}")` : 'none';
  const img = $('#plimg'); if (img) img.hidden = true;
  $('#pltitle').textContent = ploadTitle || ''; $('#plsub').textContent = sub || 'Loading…';
}
function ploadHide() { $('#pload').hidden = true; }
const srtToVtt = (txt) => 'WEBVTT\n\n' + String(txt || '').replace(/\r/g, '').replace(/(\d+:\d+:\d+),(\d+)/g, '$1.$2');
// Minimal ASS/SSA dialogue → VTT (keeps server anime subtitles usable in <track>).
const assToVtt = (txt) => {
  const lines = String(txt || '').split('\n');
  const out = ['WEBVTT', ''];
  const fmt = (t) => { const m = String(t).trim().match(/(\d+):(\d\d):(\d\d)[.:](\d\d)/); if (!m) return null;
    return `${m[1].padStart(2, '0')}:${m[2]}:${m[3]}.${m[4]}${m[4].length === 2 ? '0' : ''}`.slice(0, 12); };
  let n = 0;
  for (const ln of lines) {
    if (!/^Dialogue:/i.test(ln)) continue;
    const parts = ln.split(',');
    if (parts.length < 10) continue;
    const a = fmt(parts[1]), b = fmt(parts[2]);
    if (!a || !b) continue;
    const text = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/g, '\n').trim();
    if (!text) continue;
    out.push(String(++n), `${a} --> ${b}`, text, '');
  }
  return out.join('\n') || 'WEBVTT\n';
};
// Fetch one subtitle file (vtt/srt/ass) with stream headers, converted to a blob URL.
async function loadOneSub(url, headers) {
  const txt = await (await fetch(url, { headers: headers || {}, signal: AbortSignal.timeout(8000) })).text();
  const vtt = /\.(ass|ssa)(\?|$)/i.test(url) ? assToVtt(txt) : (/^WEBVTT/.test(txt) ? txt : srtToVtt(txt));
  return URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
}
// Subtitles from EVERY server for this episode, not just the playing one.
// The playing server + top-5 quality servers load eagerly; the rest lazy-load on pick.
async function setupSubs(playing, allServers, gen) {
  const sel = $('#psub'); if (sel) sel.innerHTML = '<option value="-1">Subtitles off</option>';
  vid.querySelectorAll('track').forEach(t => t.remove());
  window.__pendingSubs = [];
  const seen = new Set(), entries = [];
  const pushFrom = (srv, eager) => {
    const from = srv ? srcOf(srv) : '';
    const base = (srv && (srv.headers || (srv.behaviorHints && srv.behaviorHints.proxyHeaders && srv.behaviorHints.proxyHeaders.request))) || {};
    for (const t of ((srv && srv.subtitles) || [])) {
      if (!t || !t.url || seen.has(t.url)) continue; seen.add(t.url);
      entries.push({ url: t.url, label: t.lang || t.language || 'Subtitle', from, headers: { ...base, ...(t.headers || {}) }, eager: !!eager });
    }
  };
  if (playing) pushFrom(playing, true);
  const rest = ((allServers || []).filter(s => s !== playing)).sort((a, b) => qRank(qOf(b)) - qRank(qOf(a)));
  rest.slice(0, 5).forEach(s => pushFrom(s, true));
  rest.slice(5).forEach(s => pushFrom(s, false));
  await Promise.all(entries.map(async (e) => {
    if (!e.eager) { window.__pendingSubs.push(e); return; }
    try { e.blob = await loadOneSub(e.url, e.headers); } catch {}
    if (!e.blob) window.__pendingSubs.push(e);
  }));
  if (gen != null && gen !== window.__playGen) return;
  let n = 0;
  for (const e of entries) {
    if (!e.blob) continue;
    const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = e.label + (e.from ? ' · ' + e.from : '');
    try { tr.srclang = String(e.label).slice(0, 2).toLowerCase(); } catch {}
    tr.src = e.blob; tr.default = false; vid.appendChild(tr); if (sel) sel.add(new Option(tr.label, n++));
  }
  const tracks = [...vid.textTracks];
  if (tracks.length && !tracks.some(t => t.mode === 'showing')) { tracks[0].mode = 'showing'; if (sel) sel.value = '0'; }
  try { refreshSubSelect(); } catch {}
}
// Load a lazy (pending) subtitle on pick, then show it.
async function loadPendingSub(i) {
  const p = (window.__pendingSubs || [])[i]; if (!p || p.done) return;
  toast('Loading subtitles…');
  try {
    const blob = await loadOneSub(p.url, p.headers);
    const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = p.label + (p.from ? ' · ' + p.from : '');
    try { tr.srclang = String(p.label).slice(0, 2).toLowerCase(); } catch {}
    tr.src = blob; tr.default = false; vid.appendChild(tr); p.done = true;
    const idx = [...vid.textTracks].length - 1;
    [...vid.textTracks].forEach((t, k) => t.mode = k === idx ? 'showing' : 'disabled');
    try { refreshSubSelect(); const sel = $('#psub'); if (sel) sel.value = String(idx); } catch {}
    try { syncSubBtn(); } catch {}
  } catch (e) { toast('Subtitle failed: ' + e.message); }
}
// Rebuild the subtitle picker from the tracks actually on the video (server
// tracks, external file, and HLS-manifest tracks all arrive as textTracks).
function refreshSubSelect() {
  const sel = $('#psub'); if (!sel || !vid) return;
  const tracks = [...vid.textTracks], cur = tracks.findIndex(t => t.mode === 'showing');
  sel.innerHTML = '<option value="-1">Subtitles off</option>';
  tracks.forEach((t, i) => { try { sel.add(new Option(t.label || t.language || ('Subtitle ' + (i + 1)), i)); } catch {} });
  (window.__pendingSubs || []).forEach((p, i) => { if (!p.done) { try { sel.add(new Option('○ ' + p.label + (p.from ? ' · ' + p.from : ''), 'p:' + i)); } catch {} } });
  try { sel.value = cur >= 0 && tracks[cur] ? String(cur) : (tracks.length ? sel.value : '-1'); } catch {}
  try { syncSubBtn(); } catch {}
}
// HLS rendition picker: filled from the playing manifest's levels, Auto by
// default. Only enabled for HLS streams with more than one rendition.
function setupQualMenu() {
  const qsel = $('#pqual'); if (!qsel) return;
  qsel.innerHTML = '<option value="-1">Auto</option>'; qsel.disabled = true; qsel.value = '-1';
  if (!hls) return;
  const fill = () => {
    try {
      const lv = hls.levels || [];
      if (lv.length > 1) {
        qsel.disabled = false;
        const cur = qsel.value || '-1';
        qsel.innerHTML = '<option value="-1">Auto</option>' + lv.map((l, i) => `<option value="${i}">${l.height ? l.height + 'p' : (l.bitrate ? Math.round(l.bitrate / 1000) + 'k' : 'L' + (i + 1))}</option>`).join('');
        if ([...qsel.options].some(o => o.value === cur)) qsel.value = cur;
        try { syncQualBtn(); } catch {}
      }
    } catch {}
  };
  try { hls.on(Hls.Events.MANIFEST_PARSED, fill); } catch {}
  fill();
}
// Try ONE server; resolves when video actually plays, rejects on error/timeout so the caller can try the next.
// ---------- race-to-play engine ----------
window.__playGen = window.__playGen || 0; // any new play / episode / close invalidates pending work
const srvKey = (r) => r.url || r.externalUrl || ('tor:' + (r.infoHash || '') + ':' + (r.fileIdx || 0));
const STALL_S = 25; // seconds of frozen playback before a stream is declared dead
let lastProg = Date.now();
const stallTouch = () => { lastProg = Date.now(); };
// Merge fresh servers into the live context without disturbing the playing index.
const mergeServers = (ctx, fresh) => {
  if (!ctx || !fresh) return;
  const seen = new Set(ctx.servers.map(srvKey));
  for (const s of fresh) if (!seen.has(srvKey(s))) { seen.add(srvKey(s)); ctx.servers.push(s); ctx.tried.push(false); }
  if (ctx.playing) { const i = ctx.servers.indexOf(ctx.playing); if (i >= 0) ctx.sidx = i; }
};
setInterval(() => { // stall watchdog: playing but frozen -> skip to the next untried server
  try {
    if ($('#player').hidden || vid.paused || vid.ended || !vid.duration || !isFinite(vid.duration)) return;
    if (Date.now() - lastProg < STALL_S * 1000) return;
    const c = window.__playerCtx; if (!c || c.gen !== window.__playGen || !c.servers.length) return;
    lastProg = Date.now();
    const nxt = c.servers.findIndex((s, i) => !c.tried[i]);
    if (nxt < 0) return;
    toast('Server stalled — trying next…');
    playFromList(c.servers, nxt, c.title, c.meta, c.eps, c.epIdx, c.gen, vid.currentTime).catch(() => {});
  } catch {}
}, 5000);
function stopCurrentMedia() {
  try { vid.pause(); } catch {}
  if (hls) { try { hls.destroy(); } catch {} hls = null; }
  try { vid.removeAttribute('src'); vid.load(); } catch {}
}
async function tryPlayOnce(s, title, bg, gen, startPos, fuseMs) {
  if (gen !== window.__playGen) throw new Error('superseded');
  if (s.externalUrl) { api('open:external', s.externalUrl); return 'external'; }
  let item = s;
  if (item.infoHash && !item.url) {
    ploadShow(bg, title, `Starting torrent (${esc(item.source || 'peer')})…`);
    const r = await api('torrent:start', item.infoHash, item.fileIdx, (item.sources || []).filter(x => String(x).startsWith('tracker:')).map(x => String(x).slice(8)));
    item = { ...item, url: r.url };
  }
  if (gen !== window.__playGen) throw new Error('superseded');
  if (!item.url) throw new Error(item.infoHash ? 'Torrent has no playable file' : 'Stream has no playable URL');
  stopCurrentMedia();
  $('#player').hidden = false; $('#ptitle').textContent = title || '';
  api('player:state', true).catch(() => {});
  const hdr = item.headers || (item.behaviorHints && item.behaviorHints.proxyHeaders && item.behaviorHints.proxyHeaders.request);
  await api('player:headers', item.url, hdr || null).catch(() => {});
  if (gen !== window.__playGen) throw new Error('superseded');
  setupSubs(item, (window.__playerCtx && window.__playerCtx.gen === gen && window.__playerCtx.servers) || [item], gen).catch(() => {});

  const loadAttempt = (playUrl, asHls, ms) => new Promise((resolve, reject) => {
    if (gen !== window.__playGen) return reject(new Error('superseded'));
    stopCurrentMedia();
    const my = gen;
    let to = null;
    const seekStart = () => { if (my === window.__playGen) { try { vid.currentTime = startPos; } catch {} } };
    const cleanup = (destroyOnFail) => {
      if (to) { clearTimeout(to); to = null; }
      vid.removeEventListener('playing', ok);
      vid.removeEventListener('error', onErr);
      vid.removeEventListener('loadedmetadata', seekStart);
      if (hls) { try { hls.off(Hls.Events.ERROR, onHlsErr); } catch {} }
      if (destroyOnFail) stopCurrentMedia();
    };
    const fail = (e) => { if (my !== window.__playGen) return reject(new Error('superseded')); try { cleanup(true); } catch {} reject(e || new Error('unplayable')); };
    const ok = () => { if (my !== window.__playGen) return; cleanup(false); resolve(true); };
    const onErr = () => fail(new Error('Playback error — trying next server'));
    const onHlsErr = (_, d) => { if (d && d.fatal) fail(new Error('Playback error: ' + d.details)); };
    to = setTimeout(() => fail(new Error('Timed out — trying next server')), ms);
    vid.addEventListener('playing', ok, { once: true });
    vid.addEventListener('error', onErr, { once: true });
    if (startPos > 5) vid.addEventListener('loadedmetadata', seekStart, { once: true });
    if (asHls && typeof Hls !== 'undefined' && Hls.isSupported()) {
      hls = new Hls({ maxLogLevel: 60, manifestLoadingTimeOut: 20000, levelLoadingTimeOut: 20000, fragLoadingTimeOut: 25000, manifestLoadingMaxRetry: 2, levelLoadingMaxRetry: 2, fragLoadingMaxRetry: 3 });
      hls.on(Hls.Events.ERROR, onHlsErr);
      try { hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setTimeout(refreshSubSelect, 400)); } catch {}
      try { hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => setTimeout(syncAudBtn, 400)); } catch {}
      hls.loadSource(playUrl); hls.attachMedia(vid);
    } else {
      try { vid.src = playUrl; } catch (e) { return fail(e); }
    }
    setupQualMenu();
    vid.play().catch(() => {});
    if (startPos > 5 && vid.readyState >= 1) { try { vid.currentTime = startPos; } catch {} }
  });

  const isLocal = /^http:\/\/127\.0\.0\.1/i.test(item.url);
  const looksDirect = isLocal || /\.(m3u8|mp4|webm|mkv|m4v)(\?|$|#)/i.test(item.url);
  const isHlsGuess = !!(item.isM3u8 || item.type === 'M3U8' || /\.m3u8|m3u8/i.test(item.url));
  let lastErr = null;

  if (looksDirect) {
    ploadShow(bg, title, `Trying ${item.source || 'server'}…`);
    try {
      return await loadAttempt(item.url, isHlsGuess, Math.min(fuseMs || 18000, 14000));
    } catch (e) {
      if (gen !== window.__playGen || e.message === 'superseded') throw new Error('superseded');
      lastErr = e;
      if (isLocal) throw e;
    }
  }

  // Fallback / extraction stage: sniff real Content-Type/#EXTM3U, decompress, rewrite HLS + headers, or capture HTML embed.
  ploadShow(bg, title, `Extracting ${item.source || 'server'}…`);
  const prep = await api('player:prepare', { url: item.url, headers: hdr, behaviorHints: item.behaviorHints, isM3u8: !!item.isM3u8, type: item.type }).catch(() => null);
  if (gen !== window.__playGen) throw new Error('superseded');
  if (prep && prep.url) {
    ploadShow(bg, title, `Trying ${item.source || 'server'}…`);
    try {
      return await loadAttempt(prep.url, !!prep.isHls, fuseMs || 22000);
    } catch (e) {
      if (gen !== window.__playGen || e.message === 'superseded') throw new Error('superseded');
      lastErr = e;
      if (prep.isHls && /manifestParsingError|manifestIncompatibleCodecs/i.test(e.message || '')) {
        try { return await loadAttempt(prep.url, false, 10000); } catch (e2) { lastErr = e2; }
      }
    }
  }
  throw lastErr || new Error('Playback error — trying next server');
}
// Play from a server list.
// A tap (genOpt == null: servers-page row, drawer pick) plays THAT server FIRST —
// immediately, no probe wait, no speed re-sort ahead of it.
async function playFromList(list, idx, title, meta, eps, epIdx, genOpt, startPos) {
  if (!list || !list.length) return toast('No streams found.');
  const userPick = genOpt == null; // direct tap — this exact server first
  const prevCtx = window.__playerCtx;
  const prevPlaying = (userPick && prevCtx && prevCtx.epIdx === (epIdx || 0)) ? prevCtx.playing : null;
  const keepPref = (!userPick && prevCtx && prevCtx.pref) || window.__prefProv || null;
  const gen = userPick ? ++window.__playGen : genOpt;
  window.__playedOnce = false; // new playback: splash allowed again until first frame
  stopCurrentMedia();
  const bg = (meta && (meta.backdrop || meta.poster)) || '';
  const pref = keepPref || originPref(meta);
  const ctx = window.__playerCtx = { servers: [...list], tried: list.map(() => false), sidx: idx || 0, title, meta, eps: eps || [], epIdx: epIdx || 0, playing: list[idx || 0] || null, collecting: !!(prevCtx && prevCtx.collecting), gen, pref };
  stallTouch();
  const hdrOf = (s) => s.headers || (s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request);
  const scored = new Map();
  const probe = (i) => (async () => {
    const s = list[i];
    if (s.externalUrl || (s.infoHash && !s.url)) { scored.set(i, -1); return; }
    if (!s.url || gen !== window.__playGen) return;
    try { const r = await api('player:probe', s.url, hdrOf(s)); if (gen === window.__playGen) scored.set(i, (r && r.ms) || 99999); }
    catch { if (gen === window.__playGen) scored.set(i, 1e12); } // dead — tried last, short fuse
  })();
  const rankMs = (i) => scored.has(i) ? scored.get(i) : 5e11;
  const inPref = (i) => { try { return !!(pref && srcOf(list[i]).toLowerCase() === String(pref).toLowerCase()); } catch { return false; } };
  const isPrev = (i) => !!(prevPlaying && list[i] === prevPlaying);
  const byPrefSpeed = (a, b) => (((isPrev(a) ? 1 : 0) - (isPrev(b) ? 1 : 0)) || ((inPref(b) ? 1 : 0) - (inPref(a) ? 1 : 0)) || (rankMs(a) - rankMs(b)));
  const win = (s) => {
    ctx.playing = s;
    const pi = ctx.servers.indexOf(s); if (pi >= 0) ctx.sidx = pi;
    try { const nm = srcOf(s); if (nm && nm !== 'Other') { window.__prefProv = nm; ctx.pref = nm; } } catch {}
    $('#ptitle').textContent = title || '';
    try { const sh = $('#pshow'); const show = meta && meta.name && meta.name !== title ? meta.name : ''; if (sh) { sh.textContent = show; sh.style.display = show ? '' : 'none'; } } catch {}
    const spb = $('#pspeedbtn'); if (spb) spb.textContent = (Math.round(vid.playbackRate * 100) / 100) + 'x';
    try { applyFit((S.settings && S.settings.videoFit) || 'Fit'); } catch {}
    refreshPlayerDrawer(); stallTouch();
    // Keep loading the rest in the background ONLY if openServers didn't already collect/start collecting for this episode.
    if (meta && eps && eps.length) {
      const curEp = eps[epIdx || 0];
      const wantEp = epIdx || 0;
      const cKey = `${meta.__mid || meta.id}|${wantEp}|${(curEp && curEp.id) || ''}`;
      if (window.__srvCollectDone !== cKey && window.__srvCollectingKey !== cKey) {
        window.__srvCollectingKey = cKey;
        const keep = (live) => { try { const c2 = window.__playerCtx; if (c2 && c2.gen === gen && c2.meta === meta && c2.epIdx === wantEp) { mergeServers(c2, live); refreshPlayerDrawer(); } } catch {} };
        collectServers(meta, curEp && curEp.id, keep, curEp, gen).then(live => { if (window.__srvCollectingKey === cKey) window.__srvCollectDone = cKey; keep(live); }).catch(() => {});
      }
    }
  };
  let lastErr = null;
  if (userPick) {
    const p = idx || 0, ps = list[p];
    ploadShow(bg, title, `Trying ${srcOf(ps) || 'server'}…`);
    ctx.tried[p] = true;
    try {
      await tryPlayOnce(ps, title, bg, gen, startPos || 0, 25000);
      if (gen !== window.__playGen) return;
      win(ps); return;
    } catch (e) {
      if (e && e.message === 'superseded') return;
      lastErr = e;
      toast(`${srcOf(ps) || 'Selected server'} failed — trying next server`);
    }
  } else {
    ploadShow(bg, title, `Probing ${list.length} servers…`);
  }
  // Fallback race — everything the tap didn't already try, putting any previously-abandoned server last.
  const rest = userPick ? list.map((_, i) => i).filter(i => i !== (idx || 0)) : list.map((_, i) => i);
  if (!rest.length) {
    if (gen !== window.__playGen) return;
    const cc0 = window.__playerCtx;
    if (cc0 && cc0.gen === gen && cc0.collecting) { ploadShow(bg, title, 'Trying more sources…'); return; }
    ploadShow(bg, title, 'Every server failed for this episode. Try another episode.');
    toast((lastErr && lastErr.message) || 'Every server failed for this episode.');
    return;
  }
  // Don't let the slowest probe gate playback: rank after 4s, stragglers go last.
  await Promise.race([Promise.allSettled(rest.map(probe)), new Promise(r => setTimeout(r, 4000))]);
  if (gen !== window.__playGen) return;
  const ranked = [...rest].sort(byPrefSpeed);
  let n = userPick ? 1 : 0;
  for (const i of ranked) {
    const s = list[i];
    if (gen !== window.__playGen) return;
    ctx.tried[i] = true; n++;
    toast(`Server ${n}/${list.length}…`); ploadShow(bg, title, `Server ${n}/${list.length}…`);
    try {
      await tryPlayOnce(s, title, bg, gen, startPos || 0, 12000);
      if (gen !== window.__playGen) return;
      win(s); return;
    } catch (e) { if (e && e.message === 'superseded') return; lastErr = e; }
  }
  if (gen !== window.__playGen) return;
  // More sources may still be arriving (episode race) — don't declare defeat yet.
  const cc = window.__playerCtx;
  if (cc && cc.gen === gen && cc.collecting) { ploadShow(bg, title, 'Trying more sources…'); return; }
  ploadShow(bg, title, 'Every server failed for this episode. Try another episode.');
  toast((lastErr && lastErr.message) || 'Every server failed for this episode.');
}
async function play(s, title, poster) {
  const meta = { name: title, poster: poster || '', backdrop: poster || '', type: 'movie' };
  return playFromList([s], 0, title, meta, [], 0);
}
function playerDrawer(title, rows, onPick) {
  let dr = $('#drawer');
  if (!dr) { dr = document.createElement('div'); dr.id = 'drawer'; $('#player').appendChild(dr); }
  if (!dr.hidden && dr.dataset.k === title) { dr.hidden = true; return; }
  dr.dataset.k = title; dr.hidden = false;
  dr.innerHTML = `<div class="flex"><h3 class="sp">${esc(title)}</h3><button class="btn sm ghost" id="drclose">✕</button></div>`;
  $('#drclose').onclick = () => dr.hidden = true;
  rows.forEach((label, i) => { const b = document.createElement('button'); b.textContent = String(label).slice(0, 110); b.onclick = () => { dr.hidden = true; onPick(i); }; dr.appendChild(b); });
}
function refreshPlayerDrawer() {
  const dr = $('#drawer');
  if (!dr || dr.hidden || !window.__playerCtx) return;
  const k = dr.dataset.k;
  if (k === 'Servers' && window.__updatePlayerServersDrawer) { window.__updatePlayerServersDrawer(); return; }
  if (k === 'Episodes' && window.__updatePlayerEpisodesDrawer) { window.__updatePlayerEpisodesDrawer(); return; }
  dr.hidden = true;
  if (k === 'Servers') window.openPlayerServers(); else if (k === 'Episodes') window.openPlayerEpisodes();
}
// Quality buckets parsed from server titles ("VegaMovies 1080p", "4K", ...).
const qOf = (s) => {
  const t = `${s.title || ''} ${s.name || ''}`;
  const m = t.match(/(\d{3,4})p/i); if (m) return m[1] + 'p';
  if (/4K|UHD|2160/i.test(t)) return '4K';
  if (/1080/i.test(t)) return '1080p';
  if (/720/i.test(t)) return '720p';
  if (/480/i.test(t)) return '480p';
  if (/\bHD\b/i.test(t)) return 'HD';
  if (/CAM|HDCAM|TELESYNC|\bTS\b|\bTC\b/i.test(t)) return 'CAM';
  return 'Other';
};
const qRank = (q) => q === '4K' ? 5000 : (/^(\d+)p$/.test(q) ? +q.replace('p', '') : (q === 'HD' ? 1 : 0));
// Engine groups for the servers browsers (mock spec): label + dot color.
const ENGS = [['all', 'All', null], ['stremio', 'Stremio', '#fb923c'], ['nuvio', 'Nuvio', '#4ade80'], ['cloudstream', 'CloudStream', '#38bdf8'], ['hikari', 'Hikari', '#a78bfa'], ['scraper', 'Scrapers', '#94a3b8']];
const engLabel = (k) => (ENGS.find(e => e[0] === k) || [k, k])[1];
const engDot = (k) => (ENGS.find(e => e[0] === k) || [])[2];
// Filename-ish avatar letter + tint for a provider name.
const avColor = (n) => { const s = String(n || '?'); let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h},55%,45%)`; };
const qChips = (s) => {
  const t = `${s.title || ''} ${s.name || ''}`;
  const out = [];
  const q = t.match(/(\d{3,4})p/i); if (q) out.push(q[1] + 'p');
  else if (/4K|UHD/i.test(t)) out.push('4K');
  if (/DV|Dolby.?Vision/i.test(t)) out.push('DV'); else if (/HDR/i.test(t)) out.push('HDR');
  if (/H\.?265|x265|HEVC/i.test(t)) out.push('HEVC');
  const sz = t.match(/(\d+(?:\.\d+)?\s?(?:GB|MB))/i); if (sz) out.push(sz[1].replace(/\s+/g, ''));
  if (s.infoHash) out.push('P2P');
  return [...new Set(out)];
};
window.openPlayerServers = () => {
  const c = window.__playerCtx; if (!c || !c.servers || !c.servers.length) return toast('Servers still loading…');
  const dr = $('#drawer');
  if (!dr.hidden && dr.dataset.k === 'Servers') { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); return; }
  dr.dataset.k = 'Servers'; dr.hidden = false;
  dr.classList.add('wide');
  clearTimeout(hideT); $('#pui').classList.remove('hide');
  const f = srvState();
  const draw = () => {
    const curCtx = window.__playerCtx || c;
    const prevScroll = (dr.querySelector('.drlist') && dr.querySelector('.drlist').scrollTop) || 0;
    const playingSrc = (curCtx.servers[curCtx.sidx] && srcOf(curCtx.servers[curCtx.sidx])) || '';
    const groups = srvGroups(curCtx.servers, effPref(curCtx.servers, curCtx.meta));
    dr.innerHTML = `<div class="drhead"><div><h3>Servers</h3><small>${curCtx.servers.length} available · playing ${esc(playingSrc)}</small></div><button class="btn sm ghost" id="drclose">✕</button></div>`
      + `<div class="drchips">${srvChipsHtml(curCtx.servers, f, 'dr')}</div>`
      + `<div class="drlist">` + (groups.map(g => ({ g: g.name, rows: g.rows.filter(s => srvOk(s, f)) })).filter(x => x.rows.length).map(({ g, rows }) =>
        `<div class="drg"><span class="sav sm" style="background:${avColor(g)}">${esc(g.slice(0, 1).toUpperCase())}</span><b>${esc(g)}</b><span class="tag">${rows.length}</span></div>`
        + rows.map(s => srvRowHtml(s, curCtx.servers.indexOf(s), curCtx.sidx)).join('')).join('')) + `</div>`;
    const listEl = dr.querySelector('.drlist');
    if (listEl && prevScroll) listEl.scrollTop = prevScroll;
    $('#drclose').onclick = () => { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); };
    srvBindChips(dr, curCtx.servers, f, draw, 'dr');
    dr.querySelectorAll('.srow').forEach(el => el.onclick = () => {
      dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi();
      const resumeAt = (vid && isFinite(vid.currentTime) && vid.currentTime > 5) ? Math.floor(vid.currentTime) : 0;
      playFromList(curCtx.servers, +el.dataset.i, curCtx.title, curCtx.meta, curCtx.eps, curCtx.epIdx, null, resumeAt);
    });
  };
  window.__updatePlayerServersDrawer = draw;
  draw();
};
// Player episodes: every row shows its own TMDB still — provider art is often
// the same show poster on every episode, so duplicates are dropped first and
// TMDB wins for every episode number it knows (same rule detail uses).
let epImgFilling = null;
const epStillCache = {};
async function ensurePlayerEpImages() {
  const c = window.__playerCtx; if (!c || !c.eps || !c.eps.length) return;
  try { c.eps.forEach(e => { if (e && e.extImage === undefined) e.extImage = e.image || ''; }); } catch {}
  try {
    if (c.eps.length > 1) {
      const imgs = c.eps.map(e => e.image || '');
      if (imgs[0] && imgs.every(u => u === imgs[0])) c.eps.forEach(e => { e.image = null; });
    }
  } catch {}
  if (c.epImgDone) return;
  if (epImgFilling) { try { await epImgFilling; } catch {} return; }
  epImgFilling = (async () => {
    const cc = window.__playerCtx; if (!cc || !cc.eps) return;
    let tid = cc.meta.tmdb || (String(cc.meta.id || '').match(/^tmdb:(\d+)/) || [])[1] || (String(cc.meta.src || '').match(/^tmdb:(\d+)/) || [])[1];
    if (!tid && cc.meta.name) { try { const f = await api('meta:full', cc.meta.name, cc.meta.type === 'movie' ? 'movie' : 'series', cc.meta.year); tid = f && (f.id || (f.meta && f.meta.tmdb)); } catch {} }
    if (!tid) return;
    let sn = 1; for (const e of cc.eps) { const m = String(e.title || '').match(/S(\d+)\s*E/i) || String(e.id || '').match(/:(\d+):/); if (m) { sn = +m[1]; break; } }
    const ck = tid + ':' + sn;
    let byN = epStillCache[ck];
    if (!byN) {
      let list = null;
      try { list = await api('meta:season', +tid, sn); } catch {}
      if (!list || !list.length) return;
      byN = epStillCache[ck] = {};
      for (const e of list) if (e && e.n != null && e.still) byN[e.n] = e.still;
    }
    cc.eps.forEach((e, i) => { const st = byN[epNumOf(e, i)]; if (st) e.image = st; });
    cc.epImgDone = true;
    try {
      const dr = $('#drawer');
      if (dr && !dr.hidden && dr.dataset.k === 'Episodes' && window.__playerCtx === cc) dr.querySelectorAll('.eprow').forEach(row => { const e = cc.eps[+row.dataset.ep]; if (row.dataset.th) epThumbApply(row, cc, e); });
    } catch {}
  })();
  try { await epImgFilling; } catch {} finally { epImgFilling = null; }
}
// Episode thumbnail: TMDB still first, then whatever the extension gave, then the show art;
// each candidate is verified so a dead URL can never leave a blank box.
function epThumbApply(row, c, e) {
  const t = row.querySelector('.epthumb'); if (!t || !e) return;
  row.dataset.th = '1';
  const m = (c && c.meta) || {};
  const list = [e.image, e.extImage, e.thumbnail, e.thumb, e.posterUrl, e.poster, e.img, e.cover, m.backdrop, m.background, m.poster]
    .filter((u, i, a) => u && typeof u === 'string' && a.indexOf(u) === i);
  let k = 0;
  const next = () => {
    if (k >= list.length) { t.classList.add('noimg'); t.style.backgroundImage = 'none'; return; }
    const u = list[k++], im = new Image();
    im.onload = () => { t.classList.remove('noimg'); t.style.backgroundImage = `url("${u.replace(/"/g, '%22')}")`; };
    im.onerror = next; im.src = u;
  };
  next();
}
window.openPlayerEpisodes = () => {
  const c = window.__playerCtx; if (!c || !c.eps || !c.eps.length) return toast('This plays a single movie.');
  const dr = $('#drawer');
  if (!dr.hidden && dr.dataset.k === 'Episodes') { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); return; }
  dr.dataset.k = 'Episodes'; dr.hidden = false;
  dr.classList.add('wide');
  clearTimeout(hideT); $('#pui').classList.remove('hide');
  const draw = () => {
    const curCtx = window.__playerCtx || c;
    const prevScroll = (dr.querySelector('.drlist') && dr.querySelector('.drlist').scrollTop) || 0;
    const curNo = epNumOf(curCtx.eps[curCtx.epIdx] || {}, curCtx.epIdx);
    dr.innerHTML = `<div class="drhead"><div><h3>Episodes</h3><small>${curCtx.eps.length} episodes · now playing ${curNo}</small></div><button class="btn sm ghost" id="drclose">✕</button></div>`
      + `<div class="drlist">` + curCtx.eps.map((e, i) => {
        const n = epNumOf(e, i);
        const img = e.image || '';
        const cur = i === curCtx.epIdx;
        return `<button class="eprow${cur ? ' cur' : ''}" data-ep="${i}"><span class="epnum">${cur ? '▶' : n}</span><span class="epthumb" data-n="${n}" style="background-image:url('${esc(img)}')"></span><span class="ept"><b>${esc(e.title || ('Episode ' + n))}</b><small>${cur ? 'Episode ' + n + ' · Now playing' : 'Episode ' + n}</small></span></button>`;
      }).join('') + `</div>`;
    const listEl = dr.querySelector('.drlist');
    if (listEl && prevScroll) listEl.scrollTop = prevScroll;
    $('#drclose').onclick = () => { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); };
    dr.querySelectorAll('[data-ep]').forEach(b => b.onclick = () => { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); playEpisode(+b.dataset.ep); });
    try {
      const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { io.unobserve(en.target); epThumbApply(en.target, curCtx, curCtx.eps[+en.target.dataset.ep]); } }), { root: dr.querySelector('.drlist'), rootMargin: '400px' });
      dr.querySelectorAll('.eprow').forEach(r => io.observe(r));
    } catch { dr.querySelectorAll('.eprow').forEach(r => epThumbApply(r, curCtx, curCtx.eps[+r.dataset.ep])); }
  };
  window.__updatePlayerEpisodesDrawer = draw;
  draw();
  ensurePlayerEpImages().catch(() => {});
};
async function playEpisode(i) {
  const c0 = window.__playerCtx; if (!c0 || !c0.eps || !c0.eps[i]) return;
  const gen = ++window.__playGen; // new episode invalidates everything pending
  window.__playedOnce = false; // new episode: splash allowed again until first frame
  const ep = c0.eps[i];
  const title = ep.title || c0.meta.name;
  const ctx = window.__playerCtx = { servers: [], tried: [], sidx: 0, title, meta: c0.meta, eps: c0.eps, epIdx: i, playing: null, collecting: true, gen, pref: ((c0.playing && srcOf(c0.playing)) || c0.pref || window.__prefProv || originPref(c0.meta)) };
  stallTouch();
  ploadShow(c0.meta.backdrop || c0.meta.poster, title, 'Asking every source…');
  try { const dr = $('#drawer'); if (dr) { dr.hidden = true; dr.classList.remove('wide'); } } catch {}
  try { closePops(); } catch {}
  let played = false;
  const attempt = (servers) => {
    if (played || gen !== window.__playGen) return;
    const cc = window.__playerCtx; if (!cc || cc.gen !== gen) return;
    mergeServers(cc, servers);
    refreshPlayerDrawer();
    if (cc.servers.length) { played = true; playFromList(cc.servers, 0, title, cc.meta, cc.eps, i, gen, 0).catch(() => {}); }
  };
  try {
    const live = await collectServers(c0.meta, ep.id, (l) => attempt(l), ep, gen);
    if (gen !== window.__playGen) return; // user moved on — drop the stale result
    const cc = window.__playerCtx;
    if (cc && cc.gen === gen) { mergeServers(cc, live); cc.collecting = false; }
    if (!played) {
      if (!cc.servers.length) { ploadHide(); return toast('No streams found for this episode.'); }
      await playFromList(cc.servers, 0, title, cc.meta, cc.eps, i, gen, 0).catch(() => {});
    }
  } catch (e) { if (gen === window.__playGen) toast(e.message); }
}
vid.onplaying = () => { window.__playedOnce = true; stallTouch(); ploadHide(); };
vid.onwaiting = () => { if (!vid.ended && !window.__playedOnce) ploadShow(null, null, 'Buffering…'); };
let closePlayer = () => { clearTimeout(hideT); window.__playGen = (window.__playGen || 0) + 1; try { playToken++; } catch {} vid.pause(); vid.removeAttribute('src'); vid.load(); if (hls) { hls.destroy(); hls = null; } try { const q = $('#pqual'); if (q) { q.innerHTML = '<option value="-1">Auto</option>'; q.disabled = true; q.value = '-1'; } const qb = $('#pqualbtn'); if (qb) qb.textContent = 'Auto'; const sb = $('#psubbtn'); if (sb) sb.textContent = 'Subtitles off'; const ab = $('#paudbtn'); if (ab) ab.textContent = 'Audio'; } catch {} try { closePops(); } catch {} try { const dr = $('#drawer'); if (dr) { dr.hidden = true; dr.classList.remove('wide'); } } catch {} window.__playerCtx = null; $('#player').hidden = true; ploadHide(); api('player:state', false).catch(() => {}); if (document.fullscreenElement) document.exitFullscreen(); };
const fmt = (t) => isFinite(t) ? `${Math.floor(t / 3600) ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';
const fmtMin = (m) => m ? `${Math.floor(m / 60) ? Math.floor(m / 60) + 'h ' : ''}${m % 60}m` : '';
$('#pback').onclick = () => closePlayer(); $('#pplay').onclick = () => vid.paused ? vid.play() : vid.pause();
$('#psrvs').onclick = () => window.openPlayerServers(); $('#peps').onclick = () => window.openPlayerEpisodes();
$('#pm').onclick = () => vid.muted = !vid.muted; $('#vol').oninput = (e) => vid.volume = e.target.value;
$('#pfs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#player').requestFullscreen();
$('#pspeed').onchange = (e) => vid.playbackRate = +e.target.value;
$('#psub').onchange = (e) => { const v = String(e.target.value); if (v.startsWith('p:')) return loadPendingSub(+v.slice(2)); [...vid.textTracks].forEach((t, i) => t.mode = i === +v ? 'showing' : 'disabled'); };
$('#pqual').onchange = (e) => { try { if (hls) hls.currentLevel = +e.target.value; } catch {} };
// ---- redesigned chrome: transport, popups, fit, speed, titles ----
const SPEEDS = [0.5, 1, 1.25, 1.5, 2];
const FITS = [['contain', 'Fit'], ['cover', 'Crop'], ['fill', 'Stretch']];
const closePops = () => ['psubpop', 'pqualpop', 'paudpop', 'pmorepop'].forEach(id => { const el = document.getElementById(id); if (el) el.hidden = true; });
const togglePop = (id) => { const el = document.getElementById(id); if (!el) return; const was = el.hidden; closePops(); el.hidden = !was; };
const xclick = (label) => { const b = [...document.querySelectorAll('#xbar button')].find(x => x.dataset.x === label); if (b) b.click(); else toast('Not available right now'); };
const applyFit = (label) => { const f = FITS.find(x => x[1] === label) || FITS[0]; vid.style.objectFit = f[0]; const b = $('#pfit'); if (b) b.textContent = f[1]; };
const cycleFit = () => { const cur = vid.style.objectFit || 'contain'; const i = (FITS.findIndex(f => f[0] === cur) + 1 + FITS.length) % FITS.length; vid.style.objectFit = FITS[i][0]; const b = $('#pfit'); if (b) b.textContent = FITS[i][1]; try { api('settings:set', { videoFit: FITS[i][1] }); S.settings.videoFit = FITS[i][1]; } catch {} };
$('#pprev').onclick = () => { const c = window.__playerCtx; if (c && c.eps && c.eps.length) playEpisode(Math.max(0, (c.epIdx || 0) - 1)); else toast('This plays a single movie.'); };
$('#pnext').onclick = () => { const c = window.__playerCtx; if (c && c.eps && c.eps.length) playEpisode(Math.min(c.eps.length - 1, (c.epIdx || 0) + 1)); else toast('This plays a single movie.'); };
$('#prw').onclick = () => vid.currentTime = Math.max(0, vid.currentTime - 10);
$('#pff').onclick = () => vid.currentTime = Math.min(vid.duration || 86400, vid.currentTime + 10);
$('#pstats').onclick = () => xclick('Stats');
$('#ppip').onclick = () => xclick('PiP');
$('#pspeedbtn').onclick = () => { const i = (SPEEDS.indexOf(Math.round(vid.playbackRate * 100) / 100) + 1 + SPEEDS.length) % SPEEDS.length; vid.playbackRate = SPEEDS[i]; try { $('#pspeed').value = String(SPEEDS[i]); } catch {} $('#pspeedbtn').textContent = SPEEDS[i] + 'x'; };
$('#pfit').onclick = cycleFit;
document.addEventListener('click', (e) => { if (e.target.closest && (e.target.closest('.ppop') || e.target.closest('#psubbtn,#pqualbtn,#paudbtn,#pmore'))) return; closePops(); }, true);
const syncSubBtn = () => {
  const tracks = [...vid.textTracks], cur = tracks.findIndex(t => t.mode === 'showing');
  const b = $('#psubbtn'); if (b) b.textContent = cur >= 0 && tracks[cur] ? (tracks[cur].label || 'Subtitles') : 'Subtitles off';
  const pop = $('#psubpop');
  // Always (re)build the list — the button shows the popup right after this,
  // so gating on visibility left it permanently empty (the "black bar").
  if (pop) {
    const pend = (window.__pendingSubs || []).map((p, i) => ({ p, i })).filter(({ p }) => !p.done);
    pop.innerHTML = `<div class="pphead">SUBTITLES</div><button data-net>🌐 Load from internet…</button>` + [{ label: 'Subtitles off', i: -1 }].concat(tracks.map((t, i) => ({ label: t.label || t.language || ('Subtitle ' + (i + 1)), i }))).map(o => `<button class="${o.i === cur ? 'on' : ''}" data-sub="${o.i}">${esc(o.label)}${o.i === cur ? ' ✓' : ''}</button>`).join('')
      + pend.map(({ p, i }) => `<button data-pend="${i}">○ ${esc(p.label)}${p.from ? ' · ' + esc(p.from) : ''}</button>`).join('');
    pop.querySelectorAll('[data-sub]').forEach(x => x.onclick = () => { const v = +x.dataset.sub; [...vid.textTracks].forEach((t, i) => t.mode = i === v ? 'showing' : 'disabled'); try { $('#psub').value = String(v); } catch {} syncSubBtn(); });
    pop.querySelectorAll('[data-pend]').forEach(x => x.onclick = () => loadPendingSub(+x.dataset.pend));
    const nsb = pop.querySelector('[data-net]');
    if (nsb) nsb.onclick = () => { closePops(); openNetSubs(); };
  }
};
$('#psubbtn').onclick = (e) => { e.stopPropagation(); const pop = $('#psubpop'); if (pop && pop.hidden) syncSubBtn(); togglePop('psubpop'); };
// Internet subtitles: search free sources, download, apply to the playing video.
const NETLANGS = [['english', 'English'], ['hindi', 'Hindi'], ['spanish', 'Spanish'], ['french', 'French'], ['german', 'German'], ['portuguese', 'Portuguese'], ['arabic', 'Arabic'], ['italian', 'Italian'], ['dutch', 'Dutch'], ['russian', 'Russian'], ['turkish', 'Turkish'], ['indonesian', 'Indonesian']];
function addNetTrack(label, vtt) {
  const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = label;
  tr.src = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
  vid.appendChild(tr);
  const show = () => { try { [...vid.textTracks].forEach(t => t.mode = 'disabled'); [...vid.textTracks][[...vid.textTracks].length - 1].mode = 'showing'; } catch {} try { refreshSubSelect(); syncSubBtn(); } catch {} };
  tr.addEventListener('load', show);
  setTimeout(show, 900); setTimeout(() => { try { refreshSubSelect(); syncSubBtn(); } catch {} }, 1500);
}
function openNetSubs() {
  const c = window.__playerCtx, meta = (c && c.meta) || {};
  const t = (c && c.title) || '';
  let sn = 1, en = null;
  const m = String(t).match(/S(\d+)\s*E(\d+)/i); if (m) { sn = +m[1]; en = +m[2]; }
  const modal = $('#modal'); modal.hidden = false; modal.classList.add('overplayer');
  const bye = () => { modal.hidden = true; modal.classList.remove('overplayer'); };
  modal.onclick = (e) => { if (e.target === modal) bye(); };
  modal.innerHTML = `<div class="sheet"><div class="flex"><h1 class="sp" style="font-size:22px">Subtitles from internet</h1><button class="btn ghost sm" id="nsx">✕</button></div>
  <p class="mute">Free sources — search, pick one, it downloads and applies instantly.</p>
  <div class="flex" style="flex-wrap:wrap;gap:8px;margin:10px 0"><input class="in" id="nsq" style="flex:2;min-width:200px" value="${esc(meta.name || '')}" placeholder="Movie or series name"><input class="in" id="nsse" style="max-width:110px" value="${en != null ? `S${sn}E${en}` : ''}" placeholder="S1E1"><select id="nsl">${NETLANGS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select><button class="btn" id="nsgo">Search</button></div>
  <div class="box" id="nsres"><span class="mute">Type a title and hit Search.</span></div></div>`;
  $('#nsx').onclick = bye;
  const run = guard(async () => {
    const q = $('#nsq').value.trim(); if (!q) return toast('Type a title first');
    const se = ($('#nsse').value.trim().match(/S?(\d+)\s*E(\d+)/i) || []);
    const nsl = $('#nsl'), lang = nsl.options[nsl.selectedIndex].text;
    const box = $('#nsres');
    box.innerHTML = '<div class="empty">Searching…</div>';
    let res = [];
    try { res = await api('subs:search', { q, season: se[1] ? +se[1] : (meta.type === 'movie' ? null : sn), ep: se[2] ? +se[2] : en, lang }); }
    catch (e) { box.innerHTML = `<div class="empty">Search failed: ${esc(e.message)}</div>`; return; }
    if (!res || !res.length) { box.innerHTML = '<div class="empty">No subtitles found — try another title or language.</div>'; return; }
    box.innerHTML = res.map((r, i) => `<div class="item"><span class="sp"><b>${esc(r.lang || 'sub')}</b> <span class="mute">${esc((r.release || r.label || '').slice(0, 100))}</span></span><button class="btn sm" data-nssub="${i}">Use</button></div>`).join('');
    box.querySelectorAll('[data-nssub]').forEach(b => b.onclick = guard(async () => {
      b.textContent = '…';
      try {
        const d = await api('subs:get', res[+b.dataset.nssub].url);
        addNetTrack(d.label, d.vtt);
        bye(); toast('Subtitle applied: ' + d.label);
      } catch (e) { b.textContent = 'Use'; toast('Download failed: ' + e.message); }
    }));
  });
  $('#nsgo').onclick = run;
}
const syncQualBtn = () => {
  const sel = $('#pqual'), b = $('#pqualbtn'); if (!b) return;
  const cur = sel ? sel.value : '-1';
  b.textContent = cur === '-1' ? 'Auto' : ((sel && sel.options[sel.selectedIndex] && sel.options[sel.selectedIndex].text) || 'Auto');
  const pop = $('#pqualpop');
  if (pop && !pop.hidden && sel) {
    pop.innerHTML = `<div class="pphead">QUALITY</div>` + [...sel.options].map(o => `<button class="${String(o.value) === String(cur) ? 'on' : ''}" data-qv="${esc(o.value)}">${esc(o.text)}${String(o.value) === String(cur) ? ' ✓' : ''}</button>`).join('');
    pop.querySelectorAll('[data-qv]').forEach(x => x.onclick = () => { try { if (hls) hls.currentLevel = +x.dataset.qv; } catch {} try { sel.value = x.dataset.qv; } catch {} syncQualBtn(); });
  }
};
$('#pqualbtn').onclick = (e) => { e.stopPropagation(); togglePop('pqualpop'); syncQualBtn(); };
// Audio tracks: HLS renditions first, native multi-audio MP4s second.
const syncAudBtn = () => {
  const b = $('#paudbtn'); if (!b) return;
  const hlsA = (typeof hls !== 'undefined' && hls && hls.audioTracks) || [];
  const natA = [...(vid.audioTracks || [])];
  const n = hlsA.length || natA.length;
  if (b) b.textContent = n > 1 ? `Audio (${n})` : 'Audio';
  const pop = $('#paudpop');
  if (pop && !pop.hidden) {
    const cur = hlsA.length ? hls.audioTrack : natA.findIndex(t => t.enabled);
    let rows = hlsA.length ? hlsA.map((t, i) => ({ label: t.name || t.lang || ('Audio ' + (i + 1)), i })) : natA.map((t, i) => ({ label: t.label || t.language || t.id || ('Audio ' + (i + 1)), i }));
    if (!rows.length) {
      // Single-track / opaque stream: the playing video's own audio is still a real entry.
      let nm = '';
      try { nm = (window.__playerCtx && window.__playerCtx.playing && srcOf(window.__playerCtx.playing)) || ''; } catch {}
      rows = [{ label: 'Default audio' + (nm ? ' · ' + nm : ''), i: -1, def: true }];
    }
    pop.innerHTML = `<div class="pphead">AUDIO</div>` + rows.map(o => {
      const on = o.def ? true : o.i === cur;
      return `<button class="${on ? 'on' : ''}" data-au="${o.i}">${esc(o.label)}${on ? ' ✓' : ''}</button>`;
    }).join('');
    pop.querySelectorAll('[data-au]').forEach(x => x.onclick = () => {
      const i = +x.dataset.au;
      if (i < 0) { toast('Already playing this audio'); return; }
      try { if (hlsA.length) hls.audioTrack = i; else natA.forEach((t, j) => t.enabled = j === i); } catch (e) { toast(e.message); }
      syncAudBtn();
    });
  }
};
$('#paudbtn').onclick = (e) => { e.stopPropagation(); togglePop('paudpop'); syncAudBtn(); };
vid.addEventListener('loadedmetadata', syncAudBtn);
$('#pmore').onclick = (e) => {
  e.stopPropagation();
  const pop = $('#pmorepop');
  pop.innerHTML = `<button data-m="PiP">⧉ Picture in picture</button><button data-m="Stats">📊 Playback stats</button><button data-m="Sub">📄 Load subtitle file…</button><button data-m="Night">🌙 Night mode (volume leveler)</button><button data-m="Mpv">▶ Open in mpv</button>`;
  pop.querySelectorAll('[data-m]').forEach(x => x.onclick = () => { closePops(); const k = x.dataset.m; if (k === 'PiP') xclick('PiP'); else if (k === 'Stats') xclick('Stats'); else if (k === 'Sub') xclick('Sub file'); else if (k === 'Night') xclick('Night'); else if (k === 'Mpv') xclick('mpv ▶'); });
  closePops(); pop.hidden = false;
};
vid.addEventListener('loadedmetadata', refreshSubSelect);
try { if (vid.textTracks && vid.textTracks.addEventListener) vid.textTracks.addEventListener('addtrack', () => setTimeout(refreshSubSelect, 300)); } catch {}
$('#seek').oninput = (e) => vid.currentTime = vid.duration * e.target.value / 1000;
vid.ontimeupdate = () => { stallTouch(); $('#seek').value = vid.duration ? vid.currentTime / vid.duration * 1000 : 0; $('#ptime').textContent = `${fmt(vid.currentTime)} / ${fmt(vid.duration)}`; };
vid.onplay = vid.onpause = () => $('#pplay').textContent = vid.paused ? '⏵' : '⏸';
const playerUsingOverlay = () => {
  const dr = $('#drawer'); if (dr && !dr.hidden) return true;
  if (document.querySelector('#player .ppop:not([hidden])')) return true;
  const m = $('#modal'); if (m && !m.hidden) return true;
  return false;
};
const touchPlayerUi = () => {
  $('#pui').classList.remove('hide');
  clearTimeout(hideT);
  hideT = setTimeout(() => {
    if (!vid.paused && !playerUsingOverlay()) $('#pui').classList.add('hide');
  }, 2500);
};
// Clicking anywhere outside the Servers/Episodes box dismisses it — clicks land
// on the player overlay, not the video element, so vid.onclick alone misses them.
$('#player').addEventListener('click', (e) => {
  const dr = $('#drawer'); if (!dr || dr.hidden) return;
  if (dr.contains(e.target) || (e.target.closest && e.target.closest('#psrvs,#peps'))) return;
  dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi();
  window.__drJustClosed = true; setTimeout(() => window.__drJustClosed = false, 0);
}, true);
vid.onclick = () => { if (window.__drJustClosed) return; const dr = $('#drawer'); if (dr && !dr.hidden) { dr.hidden = true; dr.classList.remove('wide'); touchPlayerUi(); return; } $('#pplay').click(); }; vid.ondblclick = () => $('#pfs').click();
['mousemove', 'pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(ev => $('#player').addEventListener(ev, touchPlayerUi, { passive: true }));
$('#player').addEventListener('scroll', touchPlayerUi, { capture: true, passive: true });
document.addEventListener('keydown', (e) => {
  if ($('#player').hidden || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
  const k = e.key.toLowerCase(), seek = (d) => vid.currentTime = Math.max(0, vid.currentTime + d);
  const map = { ' ': () => $('#pplay').click(), k: () => $('#pplay').click(), a: () => cycleFit(), arrowleft: () => seek(e.shiftKey ? -1 : -3), arrowright: () => seek(e.shiftKey ? 1 : 3), j: () => seek(-10), l: () => seek(10), arrowup: () => vid.volume = Math.min(1, vid.volume + .1), arrowdown: () => vid.volume = Math.max(0, vid.volume - .1), m: () => vid.muted = !vid.muted, f: () => $('#pfs').click(), escape: () => closePlayer() };
  if (map[k]) { e.preventDefault(); map[k](); }
});
if (window.hikari.onPlayerClose) window.hikari.onPlayerClose(() => { try { closePlayer(); } catch {} });

// ---------- extensions (tabbed, repo folders, 2-col cards) ----------
let extTab = 'hikari', extOpen = null;
const addBox = (id, title, ph, btn, hint, area) => `<div class="box"><b>${title}</b><p class="mute" style="margin:4px 0 10px">${hint}</p><div class="flex">${area ? `<textarea class="in" id="${id}" rows="4" placeholder='${ph}'></textarea>` : `<input class="in" id="${id}" placeholder="${ph}">`}<button class="btn" data-add="${id}">${btn}</button></div></div>`;
const repoThumb = (t) => t ? `<span class="rav"><img src="${esc(t)}" loading="lazy" alt=""></span>` : '';
const repoCard = (name, sub, count, badge, url, thumb) => `<div class="repocard"><div class="rhead">${repoThumb(thumb)}<div><h3>${esc(name)}</h3><div class="rn">${esc(sub || '')}</div></div></div><div class="rrow"><span class="tag">${esc(count)}</span>${badge ? `<span class="tag">${esc(badge)}</span>` : ''}<span class="sp"></span><button class="btn sm" data-open="${esc(url)}">Open</button><button class="btn ghost sm" data-rmrepo="${esc(url)}">Remove</button></div></div>`;
const extAv = (p) => { const t = p.icon || p.iconUrl || p.logo; return t ? `<span class="av"><img src="${esc(t)}" loading="lazy" alt=""></span>` : `<span class="av">${esc((p.name || '?').slice(0, 1))}</span>`; };
const bindExtSearch = (root, cardSel, nameSel) => { const q = root.querySelector('#extq'); if (!q) return; q.oninput = () => { const s = q.value.trim().toLowerCase(); root.querySelectorAll(cardSel).forEach(c => { const n = c.querySelector(nameSel); c.style.display = !s || (n && n.textContent.toLowerCase().includes(s)) ? '' : 'none'; }); }; };
const extSearchBar = (ph) => `<div class="flex" style="margin:8px 0"><input class="in" id="extq" placeholder="${ph}" style="max-width:280px"></div>`;
const rowImg = (t) => t ? `<img class="aimg" src="${esc(t)}" loading="lazy" alt="">` : '';
async function viewExt() {
  await refresh(); const v = $('#view');
  const tabs = [['hikari', 'Hikari repos'], ['cs', 'Cloudstream repos'], ['nuvio', 'Nuvio'], ['stremio', 'Stremio'], ['scraper', 'Universal scraper']];
  v.innerHTML = `<h1>Extensions</h1><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${extTab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="extbody"></div>`;
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { extTab = b.dataset.tab; extOpen = null; views.ext(); });
  const body = $('#extbody');
  const bindAdds = () => {
    const adds = { 'x-st': 'stremio:add', 'x-nu': 'nuvio:add', 'x-hi': 'hk:add', 'x-cs': 'cs3:add' };
    body.querySelectorAll('[data-add]').forEach(b => b.onclick = guard(async () => { const val = $('#' + b.dataset.add).value.trim(); if (!val) return; b.textContent = '…'; await api(adds[b.dataset.add], val); toast('Added'); views.ext(); }));
  };
  if (extTab === 'hikari') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-hi', 'Hikari repo', 'https://github.com/owner/repo  or  …/repo-desktop.json', 'Add repo', 'Official Hikari (.jar) extensions.')}
      <div class="repogrid">${(S.hikari || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, '', r.url, r.icon)).join('') || '<div class="empty">No repos yet.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'hikari', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.hikari || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      ${extSearchBar('Search extensions…')}
      <div class="extgrid">${r.plugins.map(p => `<div class="extcard">${extAv(p)}<div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc((p.tvTypes || []).join(' · '))}</div></div><button class="btn sm ${p.installed ? 'ghost' : ''}" data-hi="${p.installed ? 'hk:uninstall' : 'hk:install'}" data-r="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      bindExtSearch(body, '.extcard', '.en');
      body.querySelectorAll('[data-hi]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; try { await api(b.dataset.hi, b.dataset.r, b.dataset.n); } finally { await refresh(); views.ext(); } }));
    }
  } else if (extTab === 'cs') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-cs', 'Cloudstream repo', 'https://raw.githubusercontent.com/…/repo.json', 'Add repo', 'Paste a repo link, open it, then click Install.')}
      <div class="repogrid">${(S.cs3 || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, '', r.url, r.icon)).join('') || '<div class="empty">No repos yet. Paste a repo link above.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'cs3', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.cs3 || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      const inst = (S.csProviders || []).map(p => p.name);
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      ${extSearchBar('Search extensions…')}
      <div class="extgrid">${r.plugins.map(p => { const on = p.installed || inst.includes(p.name); return `<div class="extcard">${extAv(p)}<div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc(p.description || '')}</div></div><button class="btn sm ${on ? 'ghost' : ''}" data-cs="${esc(r.url)}" data-n="${esc(p.name)}">${on ? 'Uninstall' : 'Install'}</button></div>`; }).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      bindExtSearch(body, '.extcard', '.en');
      body.querySelectorAll('[data-cs]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api('cs3:install', b.dataset.cs, b.dataset.n); toast('Installed'); await refresh(); views.ext(); }));
    }
  } else if (extTab === 'nuvio') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-nu', 'Nuvio scraper repos', 'https://github.com/owner/repo', 'Add repo', 'Repo with a manifest.json listing JS scrapers. TMDB key is built in.')}
      <div class="repogrid">${(S.nuvio || []).map(r => repoCard(r.name, r.base, `${(r.scrapers || []).length} scrapers`, '', r.base, r.icon)).join('') || '<div class="empty">No repos yet. Paste a repo link above.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'nuvio', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.nuvio || []).find(x => x.base === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      ${extSearchBar('Search scrapers…')}
      <div class="box">${r.scrapers.map(s => `<div class="item">${rowImg(s.icon || s.iconUrl || s.logo)}<span class="sp">${esc(s.name || s.id)} ${(s.supportedTypes || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>${s.hasSettings ? `<button class="btn ghost sm" data-nucfg="${esc(s.id)}" data-b="${esc(r.base)}">Configure</button>` : ''}<button class="btn sm ${s.installed ? 'ghost' : ''}" data-nu="${s.installed ? 'nuvio:uninstall' : 'nuvio:install'}" data-b="${esc(r.base)}" data-id="${esc(s.id)}">${s.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      bindExtSearch(body, '.box .item', '.sp');
      body.querySelectorAll('[data-nu]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api(b.dataset.nu, b.dataset.b, b.dataset.id); toast(b.dataset.nu === 'nuvio:install' ? 'Installed' : 'Uninstalled'); await refresh(); views.ext(); }));
      body.querySelectorAll('[data-nucfg]').forEach(b => b.onclick = () => cfgModal(b.dataset.b, b.dataset.nucfg));
    }
  } else if (extTab === 'stremio') {
    body.innerHTML = `${addBox('x-st', 'Stremio addons', 'https://addon.example/manifest.json', 'Add', 'Any addon URL that serves manifest.json (stremio:// links work too).')}
    <div class="box">${S.addons.map(a => `<div class="item">${rowImg(a.manifest.logo)}<b>${esc(a.manifest.name)}</b><span class="tag">v${esc(a.manifest.version)}</span><span class="mute sp">${esc((a.manifest.resources || []).map(r => r.name || r).join(', '))}</span><button class="btn ghost sm" data-rm="addon" data-k="${esc(a.base)}">Remove</button></div>`).join('')}</div>`;
    bindAdds();
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
  } else {
    body.innerHTML = `${addBox('x-hi2', 'Universal scrapers', '{ "name": "MySite", "baseUrl": "https://…", "search": {…} }', 'Add scraper', 'Paste a JSON config (HTML selector mode or JSON-API mode).', true)}
    <div class="box">${S.scrapers.map(s => `<div class="item"><b class="sp">${esc(s.name)}</b><span class="tag">${s.api ? 'JSON-API' : 'HTML'}</span><button class="btn ghost sm" data-rm="scraper" data-k="${esc(s.name)}">Remove</button></div>`).join('') || '<span class="mute">None added.</span>'}</div>`;
    body.querySelector('[data-add]').onclick = guard(async () => { const val = $('#x-hi2').value.trim(); if (!val) return; await api('hikari:add', val); toast('Added'); views.ext(); });
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
  }
}

let setTab = 'general';
async function viewSettings() {
  await refresh(); const v = $('#view');
  const c = S.settings || {};
  const save = async (o) => { S.settings = await api('settings:set', o); };
  const tabs = [['general', 'General'], ['playback', 'Playback'], ['subs', 'Subtitles'], ['library', 'Library & anime'], ['backup', 'Backup'], ['shortcuts', 'Shortcuts'], ['diag', 'Diagnostics']];
  v.innerHTML = `<h1>Settings</h1><p class="mute">Tune playback, subtitles and metadata. Changes save automatically.</p>
  <div class="setwrap"><div class="setnav">${tabs.map(([k, l]) => `<button data-set="${k}" class="${setTab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div class="setbody" id="setbody"></div></div>`;
  v.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { setTab = b.dataset.set; viewSettings(); });
  const body = $('#setbody');
  const card = (title, sub, inner) => `<div class="setcard"><div class="setchead"><div><b>${title}</b><small>${sub}</small></div></div>${inner}</div>`;
  const row2 = (t, sub, ctrl) => `<div class="setrow"><div><b>${t}</b><small>${sub}</small></div><div class="setctl">${ctrl}</div></div>`;
  const seg = (id, pairs, cur) => `<div class="seg" id="${id}">${pairs.map(([pv, l]) => `<button data-v="${esc(pv)}" class="${String(pv) === String(cur) ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>`;
  const tgl = (id, on) => `<button class="tgl${on ? ' on' : ''}" id="${id}" role="switch" aria-checked="${!!on}"><i></i></button>`;
  const bindSeg = (id, set) => { const el = document.getElementById(id); if (!el) return; el.querySelectorAll('button').forEach(b => b.onclick = guard(async () => { el.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); await set(b.dataset.v); })); };
  const bindTgl = (id, set) => { const el = document.getElementById(id); if (!el) return; el.onclick = guard(async () => { const on = !el.classList.contains('on'); el.classList.toggle('on', on); el.setAttribute('aria-checked', on); await set(on); }); };
  const fmtB = (n) => n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n > 1e3 ? Math.round(n / 1e3) + ' KB' : n + ' B';

  if (setTab === 'general') {
    body.innerHTML = card('General', 'Metadata used for artwork, ratings, cast and episode stills.',
      row2('TMDB API key', 'A built-in key is active — paste your own v3 key to override it.',
        `<div class="flex"><input class="in" id="tk" type="password" value="${esc(c.tmdbKey || '')}" placeholder="TMDB v3 API key (optional)"><button class="btn ghost sm eye" id="tkeye" title="Show key">👁</button><button class="btn sm" id="tks">Save</button></div>`))
      + card('Updates', 'New builds publish as GitHub releases with installer downloads.',
        row2('Update channel', 'Preview follows prereleases; Stable follows finished releases only.', seg('upch', [['stable', 'Stable'], ['preview', 'Preview']], c.updChannel || 'stable'))
        + row2('Check for updates', 'Compare this build against the release channel.', `<div class="flex"><button class="btn sm" id="uchk">Check now</button><span class="mute" id="ures"></span></div>`)
        + row2('Notify on startup', 'Tell me when a newer build is available.', tgl('uauto', c.autoUpdate !== false)));
    $('#tks').onclick = guard(async () => { await save({ tmdbKey: $('#tk').value.trim() }); toast('Saved'); });
    $('#tkeye').onclick = () => { const i = $('#tk'); i.type = i.type === 'password' ? 'text' : 'password'; };
    bindSeg('upch', (x) => save({ updChannel: x }));
    bindTgl('uauto', (on) => save({ autoUpdate: on }));
    $('#uchk').onclick = guard(async () => {
      const r = await api('update:check'); const el = $('#ures'); if (!el) return;
      el.innerHTML = r.update ? `v${esc(r.latest)} available — you have v${esc(r.current)}. <button class="btn sm" id="uget">Get it</button>` : `You're on the latest (v${esc(r.current)}).`;
      const g = $('#uget'); if (g) g.onclick = () => api('open:external', r.url);
    });
  } else if (setTab === 'playback') {
    body.innerHTML = card('Playback', 'Default video fit and the external mpv engine for Anime4K upscaling.',
      row2('Default video fit', 'How video fills the window. Switch any time with the fit button or the A key.', seg('fitseg', [['Fit', 'Fit'], ['Crop', 'Crop'], ['Stretch', 'Stretch']], c.videoFit || 'Fit'))
      + row2('mpv path', 'Leave blank to use mpv from your PATH. Open in mpv lives in the player ••• menu.', `<div class="flex"><input class="in" id="mp" placeholder="C:\\mpv\\mpv.exe" value="${esc(c.mpvPath || '')}"><button class="btn sm" id="mps">Save</button></div>`)
      + row2('Anime4K upscaling', 'Real-time shader upscaling (needs mpv).', seg('a4seg', [['off', 'Off'], ['fast', 'Fast'], ['hq', 'HQ']], c.anime4k || 'off'))
      + row2('Smooth motion', 'Frame interpolation to ~60fps (needs mpv).', tgl('ipsw', !!c.interp))
      + row2('Hardware acceleration', 'Takes effect after restart. Turn off if video shows a black screen.', `<div class="flex">${tgl('hwsw', !c.hwOff)}<button class="btn sm ghost" id="hwre" hidden>Restart now</button></div>`));
    bindSeg('fitseg', async (x) => { await save({ videoFit: x }); try { applyFit(x); } catch {} });
    $('#mps').onclick = guard(async () => { await save({ mpvPath: $('#mp').value.trim() }); toast('Saved'); });
    bindSeg('a4seg', (x) => save({ anime4k: x }));
    bindTgl('ipsw', (on) => save({ interp: on }));
    bindTgl('hwsw', async (on) => { await api('hwaccel:set', !on); S.settings.hwOff = !on; const r = $('#hwre'); if (r) r.hidden = false; toast('Restart to apply'); });
    const re = $('#hwre'); if (re) re.onclick = () => api('app:restart');
  } else if (setTab === 'subs') {
    const o = (() => { try { return JSON.parse(localStorage.getItem(pk('sub'))) || {}; } catch { return {}; } })();
    const size = o.size || 100, color = o.color || '#ffffff', bg = o.bg == null ? 0.6 : o.bg;
    const hex = Math.round(bg * 255).toString(16).padStart(2, '0');
    body.innerHTML = card('Subtitles', 'Look of captions in the player.',
      `<div class="subprev"><span id="subprevline" style="font-size:${size}%;color:${color};background:#000000${hex}">The quick brown fox jumps over the lazy dog.</span></div>`
      + row2('Size', 'Caption text size.', `<div class="flex"><input type="range" id="ss" min="60" max="220" value="${size}"><b id="ssv">${size}%</b></div>`)
      + row2('Text color', 'Caption text color.', `<div class="flex"><input type="color" id="sc" value="${color}"><b id="scv">${esc(color)}</b></div>`)
      + row2('Background opacity', 'Caption background darkness.', `<div class="flex"><input type="range" id="sb" min="0" max="1" step="0.05" value="${bg}"><b id="sbv">${Math.round(bg * 100)}%</b></div>`));
    const upd = () => {
      const n = { size: +$('#ss').value, color: $('#sc').value, bg: +$('#sb').value };
      try { localStorage.setItem(pk('sub'), JSON.stringify(n)); } catch {}
      try { applySub(); } catch {}
      const h = Math.round(n.bg * 255).toString(16).padStart(2, '0');
      const ln = $('#subprevline'); if (ln) { ln.style.fontSize = n.size + '%'; ln.style.color = n.color; ln.style.background = '#000000' + h; }
      $('#ssv').textContent = n.size + '%'; $('#scv').textContent = n.color; $('#sbv').textContent = Math.round(n.bg * 100) + '%';
    };
    ['ss', 'sc', 'sb'].forEach(i => { const el = document.getElementById(i); if (el) el.oninput = upd; });
  } else if (setTab === 'library') {
    body.innerHTML = card('Library & anime', 'Episode lists and Discord presence.',
      row2('Hide filler episodes', 'Pure-filler anime episodes are removed from lists.', tgl('hfsw', !!c.hideFiller))
      + row2('Discord Rich Presence', 'Your own Discord application client ID — shows what you watch.', `<div class="flex"><input class="in" id="dc" placeholder="Application client ID" value="${esc(c.discordId || '')}"><button class="btn sm" id="dcs">Save</button></div>`))
      + card('Storage', 'What the app keeps on this machine.', `<div id="duview"><span class="mute">Measuring…</span></div><div class="flex" style="margin-top:10px"><button class="btn sm ghost" id="duc">Clear cache</button><button class="btn sm ghost" id="dut">Clear torrent downloads</button></div>`);
    bindTgl('hfsw', (on) => save({ hideFiller: on }));
    $('#dcs').onclick = guard(async () => { await save({ discordId: $('#dc').value.trim() }); toast('Saved'); });
    const loadU = async () => { try { const u = await api('data:usage'); const el = $('#duview'); if (el) el.innerHTML = u.items.map(r => `<div class="kv"><span>${esc(r.label)}</span><b>${fmtB(r.bytes)}</b></div>`).join('') + `<div class="kv tot"><span>Total</span><b>${fmtB(u.total)}</b></div>`; } catch (e) { const el = $('#duview'); if (el) el.textContent = 'Could not measure: ' + e.message; } };
    await loadU();
    $('#duc').onclick = guard(async () => { await api('data:clear', 'cache'); await loadU(); toast('Cache cleared'); });
    $('#dut').onclick = guard(async () => { await api('data:clear', 'torrents'); await loadU(); toast('Torrent downloads cleared'); });
  } else if (setTab === 'backup') {
    body.innerHTML = card('Backup', 'One JSON file with every profile: repos, installed extensions, settings, My list, Continue watching, resume positions and subtitle settings. Extensions re-download from their repos on restore.',
      row2('Export backup', 'Downloads hikari-backup-YYYYMMDD.json.', `<div class="flex"><button class="btn sm" id="bkexp">Export backup</button><span class="mute" id="bkmsg"></span></div>`)
      + row2('Restore backup', 'Replaces all profiles on this machine, then re-downloads missing extensions.', `<div class="flex"><input type="file" id="bkfile" accept=".json,application/json" style="max-width:260px"><button class="btn sm" id="bkimp">Restore</button></div>`));
    const bkMsg = (t) => { const el = $('#bkmsg'); if (el) el.textContent = t; };
    $('#bkexp').onclick = guard(async () => {
      bkMsg('Collecting…');
      const main = await api('backup:export');
      const local = {};
      try {
        const keys = new Set(['hikari:profiles', 'hikari:profile', 'hikari:fav', 'hikari:cw', 'hikari:pos', 'hikari:sub']);
        try { for (const p of JSON.parse(localStorage.getItem('hikari:profiles') || '[]')) { for (const k of ['fav', 'cw', 'pos', 'sub']) keys.add(`hikari:${p.id}:${k}`); } } catch {}
        try { keys.add(`hikari:${profId()}:fav`); keys.add(`hikari:${profId()}:cw`); keys.add(`hikari:${profId()}:pos`); keys.add(`hikari:${profId()}:sub`); } catch {}
        for (const k of keys) { try { const v = localStorage.getItem(k); if (v != null) local[k] = v; } catch {} }
      } catch {}
      const file = { version: 1, app: 'hikari-desktop', exportedAt: new Date().toISOString(), main, local };
      const d = new Date(), pad = (n) => String(n).padStart(2, '0');
      const name = `hikari-backup-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
      const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      bkMsg('Saved ' + name); toast('Backup exported');
    });
    $('#bkimp').onclick = guard(async () => {
      const f = $('#bkfile').files[0]; if (!f) return toast('Pick a backup JSON first');
      bkMsg('Restoring…');
      const text = await f.text();
      let d; try { d = JSON.parse(text); } catch { throw new Error('That file is not valid JSON'); }
      if (!d.main || !d.main.stores) throw new Error('Not a Hikari backup file (missing main.stores)');
      await api('backup:import', d.main);
      try { for (const [k, v] of Object.entries(d.local || {})) localStorage.setItem(k, String(v)); } catch (e) { toast('Settings restored, but library restore was partial: ' + e.message); }
      homeAlive = null; paintAvatar();
      bkMsg('Restored — reloading…'); toast('Backup restored — extensions re-downloading in background');
      await refresh(); go('home');
    });
  } else if (setTab === 'shortcuts') {
    const rows = [['Space / K', 'Play / pause'], ['← / →', 'Seek ±3s (Shift: ±1s)'], ['J / L', 'Seek ∓10s'], ['↑ / ↓', 'Volume'], ['M', 'Mute'], ['F', 'Fullscreen'], ['V', 'Toggle subtitles'], ['I', 'Playback stats'], ['P', 'Picture in picture'], ['A', 'Cycle video fit'], ['E / Q', 'Episodes / Servers drawer'], ['N + Shift', 'Next episode'], ['G / H', 'Subtitle delay ∓100ms'], ['> / < + Shift', 'Speed +/−'], ['/', 'Reset speed'], ['Esc', 'Close player']];
    body.innerHTML = card('Shortcuts', 'Keyboard controls for the player.', rows.map(([k, d]) => `<div class="kv"><span><kbd>${esc(k)}</kbd></span><b>${esc(d)}</b></div>`).join(''));
  } else {
    body.innerHTML = card('Version', 'This build and its runtime.',
      `<div id="verview"><span class="mute">Loading…</span></div><div class="flex" style="margin-top:10px"><button class="btn sm" id="vchk">Check for updates</button><button class="btn sm ghost" id="vcopy">Copy diagnostics</button><span class="mute" id="vres"></span></div>`)
      + card('App log', 'Downloads, engine start errors, metadata fallback. Save it as a .txt and send it to the developer when something breaks.',
        `<div class="flex" style="margin-bottom:10px"><button class="btn sm" id="logr">Refresh</button><button class="btn sm ghost" id="logs">Save as .txt</button><button class="btn sm ghost" id="logc">Clear</button><span class="sp"></span><span class="mute" id="logmeta" style="font-size:12px"></span></div><pre id="logview" class="logview">Loading…</pre>`)
      + card('Install diagnostics', 'Where the app looks for Java and the engines on this machine.', `<pre id="diagview" class="logview">Loading…</pre>`);
    const loadVer = async () => { try { const a = await api('app:version'); const el = $('#verview'); if (el) el.innerHTML = `<div class="kv"><span>App</span><b>v${esc(a.version)}</b></div><div class="kv"><span>Electron / Chrome</span><b>${esc(a.electron)} / ${esc(a.chrome)}</b></div><div class="kv"><span>Platform</span><b>${esc(a.platform)}${a.arch ? ' (' + esc(a.arch) + ')' : ''}</b></div>`; } catch (e) { const el = $('#verview'); if (el) el.textContent = 'Could not read version: ' + e.message; } };
    await loadVer();
    $('#vchk').onclick = guard(async () => { const r = await api('update:check'); const el = $('#vres'); if (el) el.innerHTML = r.update ? `v${esc(r.latest)} available. <button class="btn sm" id="vget">Get it</button>` : 'Up to date.'; const g = $('#vget'); if (g) g.onclick = () => api('open:external', r.url); });
    $('#vcopy').onclick = guard(async () => { const [a, d] = await Promise.all([api('app:version'), api('diag:paths')]); const t = JSON.stringify({ version: a, diag: d }, null, 2); try { await navigator.clipboard.writeText(t); } catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } toast('Diagnostics copied'); });
    const loadLog = async () => { try { const t = await api('log:get'); const el = $('#logview'); if (!el) return; el.textContent = t; el.scrollTop = el.scrollHeight; const n = t.split('\n').length; $('#logmeta').textContent = n + ' lines'; } catch (e) { const el = $('#logview'); if (el) el.textContent = 'Could not read log: ' + e.message; } };
    const loadDiag = async () => { try { $('#diagview').textContent = JSON.stringify(await api('diag:paths'), null, 2); } catch (e) { const el = $('#diagview'); if (el) el.textContent = 'Could not read diagnostics: ' + e.message; } };
    await loadLog(); await loadDiag();
    $('#logr').onclick = () => loadLog();
    $('#logc').onclick = guard(async () => { await api('log:clear'); await loadLog(); toast('Log cleared'); });
    $('#logs').onclick = () => { try { const blob = new Blob([$('#logview').textContent || ''], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hikari-log.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Log saved'); } catch (e) { toast(e.message); } };
    try { clearInterval(window.__logTimer); } catch {}
    window.__logTimer = setInterval(() => { if (setTab === 'diag' && tab === 'settings' && $('#logview') && !document.hidden) loadLog(); }, 4000);
  }
}

const views = { home: viewHome, search: viewSearch, ext: viewExt, settings: viewSettings };
// ---------- home DOM stash: leaving home parks the live DOM; coming back
// restores it instantly instead of reloading every catalogue ----------
let homeAlive = null;
const installedProvSig = () => JSON.stringify([
  (S.addons || []).map(a => a.base),
  (S.cs3 || []).flatMap(r => (r.plugins || []).filter(p => p.installed).map(p => p.name)),
  (S.hikari || []).flatMap(r => (r.plugins || []).filter(p => p.installed).map(p => p.name)),
  (S.nuvio || []).flatMap(r => (r.scrapers || []).filter(s => s.installed).map(s => s.id)),
]);
const homeKey = () => 'home:' + selProv() + '|' + (multiOn() ? '1' : '0') + '|' + JSON.stringify((S.settings && S.settings.feedOrder) || []) + '|' + JSON.stringify((S.settings && S.settings.feedOff) || []) + '|' + installedProvSig();
const homeSig = () => JSON.stringify([(S.csProviders || []).map(p => p.name), (S.hkProviders || []).map(p => p.id), !!S.csRunning, !!S.hkRunning]);
const stashHome = () => {
  try {
    const v = $('#view'); if (!v || tab !== 'home' || !v.querySelector('.homebar')) return;
    // Never park a view that never loaded rows — restoring a parked
    // "Loading…" screen is a guaranteed stuck screen on return.
    if (!v.querySelector('#rows .row')) { homeAlive = null; return; }
    try { clearInterval(window.__heroT); } catch {} window.__heroT = null;
    const hasPending = !!v.querySelector('#rows [data-pending]');
    const holder = document.createElement('div');
    holder.append(...v.childNodes);
    homeAlive = { key: homeKey(), sig: homeSig(), hasPending, holder, scroll: v.scrollTop || 0 };
  } catch {}
};
const go = guard(async (t) => { if (tab === 'home' && t !== 'home') stashHome(); window.__homeGen = (window.__homeGen || 0) + 1; try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {} try { clearInterval(window.__heroT); } catch {} window.__heroT = null; try { $('#modal').hidden = true; } catch {} try { $('#view').onscroll = null; } catch {} try { clearInterval(homePoll); } catch {} homePoll = null; tab = t; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); await refresh(); await views[t](); });
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
try { const av = document.getElementById('avatar'); if (av) av.onclick = () => openProfDialog(); paintAvatar(); } catch {}
(async () => { try { const pid = profId(); if (pid !== 'default') S = await api('profile:switch', pid); } catch {} go('home'); })();
// Notify once per launch when a newer build exists (unless the user opted out).
if (!window.__updChecked) { window.__updChecked = true; setTimeout(async () => { try { if ((S.settings || {}).autoUpdate === false) return; const r = await api('update:check'); if (r && r.update) toast(`Update ${r.latest} available — see Settings › General`); } catch {} }, 9000); }
