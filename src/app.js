const $ = (s, r = document) => r.querySelector(s), api = window.lumen.call;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, tab = 'home';
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200); };
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
const refresh = async () => { S = await api('store:get'); };

const card = (m) => `<div class="card" tabindex="0" data-m='${esc(JSON.stringify({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: m.base, src: m.src, tmdb: m.tmdb }))}'><div class="img" style="background-image:url('${esc(m.poster || '')}')"></div><p>${esc(m.name)}</p><small>${esc(m.releaseInfo || m.year || m.src || '')}</small></div>`;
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
// Live-engine lookups that survive renames: an installed plugin links to its
// live provider through the recorded file->live mapping (built at load time),
// falling back to exact name match. Returns the live provider object or null.
const csLiveFor = (installedName) => {
  const n = String(installedName).toLowerCase();
  for (const r of (S.cs3 || [])) for (const p of (r.plugins || [])) {
    if (String(p.name).toLowerCase() !== n) continue;
    for (const ln of (p.liveNames || [])) { const hit = (S.csProviders || []).find(x => x.name === ln); if (hit) return hit; }
  }
  return (S.csProviders || []).find(x => String(x.name).toLowerCase() === n) || null;
};
const hkLiveListFor = (installedName) => {
  const n = String(installedName).toLowerCase(), out = [];
  for (const r of (S.hikari || [])) for (const p of (r.plugins || [])) {
    if (String(p.name).toLowerCase() !== n) continue;
    for (const id of (p.liveIds || [])) { const hit = (S.hkProviders || []).find(x => x.id === id); if (hit && !out.includes(hit)) out.push(hit); }
  }
  if (!out.length) { const hit = (S.hkProviders || []).find(x => String(x.name || '').toLowerCase() === n); if (hit) out.push(hit); }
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
  return out.map(o => `<div data-pending="${o.kind}:${esc(o.name.toLowerCase())}"><div class="rowhead"><h2>${esc(o.name)}</h2><span class="sp"></span><button class="btn sm ghost" data-retryeng="${o.kind}">Retry</button></div>${o.fail ? `<div class="empty err">Failed to load: ${esc(String(o.fail).slice(0, 300))}</div>` : `<div class="empty">Loading…</div>`}</div>`).join('');
}

// Upgrade the home hero to a high-quality TMDB backdrop once rows have loaded.
async function enrichHero(item) {
  try {
    if (!item || document.querySelector('.feat.tmdbup')) return;
    const type = item.type === 'movie' ? 'movie' : 'series';
    const full = await api('meta:full', item.name, type, item.year, null, item.tmdb || null);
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
  v.onscroll = null;
  try { clearInterval(homePoll); } catch {} homePoll = null;
  // Pull fresh live-engine state every time (engines finish starting in the
  // background, so "engine starting…" must clear on its own).
  try { const st = await api('cs:status'); if (st && st.providers) S.csProviders = st.providers; S.csRunning = !!(st && st.running); if (st && st.errors) S.csErrors = st.errors; } catch {}
  try { const st = await api('hk:status'); if (st && st.providers) S.hkProviders = st.providers; S.hkRunning = !!(st && st.running); if (st && st.errors) S.hkErrors = st.errors; } catch {}
  // JVM engines boot async — kick any installed-but-down engine now so its
  // catalogue rows fill in below instead of never appearing.
  ensureEngines();
  const provs = installedProviders();
  const sel = selProv();
  const selName = sel === 'all' ? 'All' : ((provs.find(p => PKEY(p.kind, p.id) === sel) || {}).name || 'All');
  v.innerHTML = `<div class="homebar"><h1>Discover</h1><button class="provpill" id="provpill"><span class="dot"></span>${esc(selName)} ▾</button></div><div id="rows"><div class="empty">Loading…</div></div>`;
  $('#provpill').onclick = openProvDialog;
  const rows = $('#rows'); let html = '', hero = null, heroItem = null;
  const rowLoaders = [];
  const rowTitles = [];
  const push = (title, items, loader) => {
    if (!(items && items.length)) return;
    if (!hero) { hero = items.find(x => x.background) || items[0]; heroItem = hero; }
    let btn = '';
    if (loader) { const idx = rowLoaders.length; rowLoaders.push(loader); rowTitles.push(title.replace(/<[^>]*>/g, '')); btn = `<button class="btn sm ghost" data-showall="${idx}">Show all</button>`; }
    html += `<div class="rowhead"><h2>${title}</h2><span class="sp"></span>${btn}</div><div class="row">${items.slice(0, 30).map(card).join('')}</div>`; rows.innerHTML = html; bindCards(rows); bindShowAll(rows);
  };
  const bindShowAll = (root) => root.querySelectorAll('[data-showall]').forEach(b => b.onclick = () => openShowAll(rowTitles[+b.dataset.showall] || 'All', rowLoaders[+b.dataset.showall]));
  // Full-page catalogue browser with unlimited pagination (a real screen with a
  // back button — never an overlay, so picking a title just works).
  async function openShowAll(title, loader) {
    if (!loader) return;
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
  const showHero = () => {
    if (!hero || $('.feat')) return;
    const bg = hero.background || hero.poster;
    if (!bg) return;
    const f = document.createElement('div'); f.className = 'feat'; f.style.backgroundImage = `url('${bg}')`;
    f.innerHTML = `<div><span class="tag">${esc(hero.provider || 'Featured')}</span><h1>${esc(hero.name)}</h1><p>${esc(hero.description || '')}</p><button class="btn">▶ Watch Now</button></div>`;
    f.querySelector('button').onclick = () => openDetail({ id: hero.id, type: hero.type, name: hero.name, poster: hero.poster, base: hero.base, src: hero.src });
    $('#view').insertBefore(f, $('#rows'));
  };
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
    const rk = rowKeyFor(rowKey);
    let btn = '';
    if (loader) { const idx = rowLoaders.length; rowLoaders.push(loader); rowTitles.push(titleHtml.replace(/<[^>]*>/g, '')); btn = `<button class="btn sm ghost" data-showall="${idx}">Show all</button>`; }
    const wrap = `<div class="rowhead"><h2>${titleHtml}${cached ? ' <span class="mute">· cached</span>' : ''}</h2><span class="sp"></span>${btn}</div><div class="row">${items.slice(0, 30).map(card).join('')}</div>`;
    const ex = rows.querySelector(`[data-rowwrap="${rk}"]`);
    if (ex) ex.innerHTML = wrap; else rows.insertAdjacentHTML('beforeend', `<div data-rowwrap="${rk}" data-prow="${esc(pendKey)}">${wrap}</div>`);
    if (!hero) { hero = items.find(x => x.background) || items[0]; heroItem = hero; showHero(); if (heroItem) enrichHero(heroItem); }
    bindCards(rows); bindShowAll(rows); bindRetry(rows);
  };
  const feedFailLive = (pendKey, rowKey, titleHtml, msg) => {
    if (tab !== 'home' || !document.body.contains(rows)) return;
    try { rows.querySelectorAll(`[data-pending="${CSS.escape(pendKey)}"]`).forEach(n => n.remove()); } catch {}
    if (rows.querySelector(`[data-prow="${CSS.escape(pendKey)}"]`)) return; // already showing something (cache) for this provider
    rows.insertAdjacentHTML('beforeend', `<div data-rowwrap="${rowKeyFor(rowKey)}" data-prow="${esc(pendKey)}"><div class="rowhead"><h2>${titleHtml}</h2><span class="sp"></span><button class="btn sm ghost" data-retryeng="${esc(pendKey.split(':')[0])}">Retry</button></div><div class="empty">Couldn't load: ${esc(String(msg || 'unknown error').slice(0, 180))}</div></div>`);
    bindRetry(rows);
  };
  // Never let one provider hang the home screen: 25s cap each, all in parallel.
  const live = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(label + ' timed out')), ms))]);
  if (sel === 'all' || multiOn()) {
    // Stremio: paint last session's rows instantly, refresh live behind.
    for (const a of strem) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) {
      const title = `${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span>`, rk = 'strow:' + stKey(a, c);
      try { const cached = await api('cache:get', stKey(a, c)).catch(() => null); if (cached && cached.metas && cached.metas.length) pushLive(title, mapStrem(a, c, cached), stLoader(a, c), 'st:none', rk, true); } catch {}
      if (tab !== 'home') return;
    }
    html += pendingEngineHtml(); rows.innerHTML = html; bindShowAll(rows); bindRetry(rows);
    // Stremio live refresh (cache already on screen).
    for (const a of strem) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) {
      const title = `${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span>`, rk = 'strow:' + stKey(a, c);
      live(stLoader(a, c)(1), 25000, a.manifest.name).then(items => { if (items && items.length) pushLive(title, items, stLoader(a, c), 'st:none', rk, false); }).catch(() => {});
    }
    // Engine rows: cached instantly, live in parallel with a hard cap each.
    // One slow/dead provider can no longer stall the rest.
    const feed = orderedFeed();
    await Promise.allSettled(feed.map((f) => (async () => {
      // Pend key uses the INSTALLED plugin name so a live row clears the
      // matching "starting" placeholder even when names differ.
      const pend = (f.kind === 'cs' ? 'cs:' : 'hk:') + String(f.kind === 'cs' ? csInstalledFor(f.id) : (hkInstalledFor(f.id) || f.id)).toLowerCase();
      if (f.kind === 'cs') {
        const p = (S.csProviders || []).find(x => x.name === f.id);
        if (!p || !p.hasMainPage || !(p.mainPage || []).length) return;
        const mp = p.mainPage[0], ckey = `cs:${p.name}|${mp.name}|${mp.data}|1`;
        const title0 = `${esc(p.name)}`;
        try {
          try { const cached = await api('cache:get', ckey).catch(() => null);
            for (const r of ((cached || []).filter(r => r.items && r.items.length)).slice(0, 2))
              pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || []), pend, 'csrow:' + ckey + '|' + r.name, true);
          } catch {}
          if (tab !== 'home') return;
          const rs = await live(api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages), 25000, p.name);
          if (tab !== 'home') return;
          for (const r of (rs || []).filter(r => r.items.length).slice(0, 2)) pushLive(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || []), pend, 'csrow:' + ckey + '|' + r.name, false);
        } catch (e) { feedFailLive(pend, 'csrow:' + ckey, title0, (e && e.message) || e); }
      } else {
        const p = (S.hkProviders || []).find(x => x.id === f.id);
        if (!p || !(p.catalogs || []).length) return;
        const cat = p.catalogs[0], ckey = `hk:${p.id}|${cat.id}|1`;
        const title = `${esc(cat.name)} <span class="mute">· ${esc(p.name)}</span>`;
        try {
          try { const cached = await api('cache:get', ckey).catch(() => null);
            if (cached && cached.length) pushLive(title, cached, async (pg) => api('hk:catalog', p.id, cat.id, pg), pend, 'hkrow:' + ckey, true);
          } catch {}
          if (tab !== 'home') return;
          const items = await live(api('hk:catalog', p.id, cat.id, 1), 25000, p.name);
          if (tab !== 'home') return;
          pushLive(title, items, async (pg) => api('hk:catalog', p.id, cat.id, pg), pend, 'hkrow:' + ckey, false);
        } catch (e) { feedFailLive(pend, 'hkrow:' + ckey, title, (e && e.message) || e); }
      }
    })()));
  } else {
    const { kind, id } = PSPLIT(sel);
    if (kind === 'st') {
      const a = (S.addons || []).find(x => x.base === id);
      if (a) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) {
        try { const items = await stLoader(a, c)(1); if (!items.length) continue;
          push(`${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)}</span>`, items, stLoader(a, c)); showHero(); } catch {}
        if (tab !== 'home') return;
      }
    } else if (kind === 'nv') {
      // Nuvio providers get TMDB catalogue shelves (like Hikari Android); streams resolve via the scrapers.
      const prov = installedProviders().find(p => PKEY(p.kind, p.id) === sel);
      try {
        const defs = await api('nuvio:rows');
        for (const def of defs.slice(0, 6)) {
          try { const items = await api('nuvio:catalog', def.id, 1); if (!items.length) continue;
            push(`${esc(def.title)} <span class="mute">· ${esc((prov && prov.name) || 'Nuvio')}</span>`, items.map(m => ({ ...m, src: 'nuvio:row' })), async (pg) => (await api('nuvio:catalog', def.id, pg)).map(m => ({ ...m, src: 'nuvio:row' }))); showHero(); } catch {}
          if (tab !== 'home') return;
        }
      } catch {}
    } else if (kind === 'cs') { const p = (S.csProviders || []).find(x => x.name === id);
      if (p && p.hasMainPage) {
        for (const mp of (p.mainPage || []).slice(0, 3)) {
          try { const rs = await live(api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages), 25000, p.name);
            for (const r of (rs || []).filter(r => r.items.length).slice(0, 2)) push(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items, async (pg) => (await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages, pg)).flatMap(x => x.items || [])); } catch (e) { rows.innerHTML = `<div class="empty">Couldn't load ${esc(p.name)}</div><div style="text-align:center"><button class="btn sm" data-retryeng="cs">Retry</button></div>`; }
          if (tab !== 'home') return;
        }
      } else {
        rows.innerHTML = `<div class="empty">Loading…</div><div style="text-align:center"><button class="btn sm" data-retryeng="cs">Retry</button></div>`;
      }
    } else if (kind === 'hk') {
      const liveP = (S.hkProviders || []).find(x => x.id === id) || (S.hkProviders || []).find(x => x.name === id);
      if (liveP) {
        for (const cat of (liveP.catalogs || []).slice(0, 3)) {
          try { push(`${esc(cat.name)} <span class="mute">· ${esc(liveP.name)}</span>`, await live(api('hk:catalog', liveP.id, cat.id, 1), 25000, liveP.name), async (pg) => api('hk:catalog', liveP.id, cat.id, pg)); } catch (e) { rows.innerHTML = `<div class="empty">Couldn't load ${esc(liveP.name)}: ${esc(String((e && e.message) || e).slice(0, 180))}</div><div style="text-align:center"><button class="btn sm" data-retryeng="hk">Retry</button></div>`; }
          if (tab !== 'home') return;
        }
      } else {
        const fail = hkFailFor(id);
        rows.innerHTML = fail ? `<div class="empty err">Failed to load: ${esc(String(fail).slice(0, 300))}</div><div style="text-align:center"><button class="btn sm" data-retryeng="hk">Retry</button></div>`
          : `<div class="empty">Loading…</div><div style="text-align:center"><button class="btn sm" data-retryeng="hk">Retry</button></div>`;
      }
    } else {
      rows.innerHTML = '<div class="empty">That provider is no longer installed — pick another one.</div>';
    }
  }
  showHero();
  if (heroItem) enrichHero(heroItem);
  bindRetry(rows);
  if (!html && !rows.querySelector('[data-rowwrap]')) rows.innerHTML = '<div class="empty">No catalogs yet. Install an extension, or add a Stremio addon in Extensions.</div>';
  // Engines boot async (JVM cold start) — re-check while on home and fill in
  // catalogue rows the moment they go live, preserving scroll position.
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
      if (a) S.csRunning = !!a.running;
      if (b) S.hkRunning = !!b.running;
      // An engine that died while on home must restart itself, not sit on
      // "not running" until the user navigates away and back.
      try {
        const csDown = !S.csRunning && (S.cs3 || []).some(r => (r.plugins || []).some(p => p.installed));
        const hkDown = !S.hkRunning && (S.hikari || []).some(r => (r.plugins || []).some(p => p.installed && !p.bridgedCs));
        if ((csDown || hkDown) && !startingEngines) ensureEngines();
      } catch {}
    } catch {}
    if (sig() !== last) { last = sig(); const st = $('#view') ? $('#view').scrollTop : 0; try { await views.home(); } catch {} const nv = $('#view'); if (nv) nv.scrollTop = st; }
  }, 4000);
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
    const sel = selProv(), multi = multiOn();
    const list = provs.filter(match).filter(p => !provQ || (p.name || '').toLowerCase().includes(provQ));
    $('.sheet').innerHTML = `<h1 style="font-size:22px">${multi ? 'Manage Home Screen Feed' : (forSearch ? 'Search in provider' : 'Select Provider')}</h1>
    <p class="mute">${multi ? 'Mix, reorder, and customize multiple providers.' : (forSearch ? 'Searches below run only inside the selected extension. Pick All for everything.' : 'Choose a provider to display on your Home Screen.')}</p>
    <div class="flex" style="margin:12px 0"><span class="sp mute">Enable Multi-Provider Feed</span><label class="switch"><input type="checkbox" id="multit" ${multi ? 'checked' : ''}><span class="tr"></span></label></div>
    <div class="ptabs">${types.map(([k, l]) => `<button data-t="${k}" class="${typeF === k ? 'on' : ''}">${l}</button>`).join('')}<span class="sp"></span><input class="in" id="provq" placeholder="Search extensions…" value="${esc(provQ)}" style="max-width:210px"></div>
    ${multi ? `<div class="flex"><div class="sp"><b>Active Providers Feed</b></div><div><b>Available Plugins</b></div></div><div id="feedcols"></div>`
    : `<div class="provgrid"><button class="provcard ${sel === 'all' ? 'sel' : ''}" data-sel="all"><span class="av">✦</span><span class="sp"><b>All</b><br><small>Everything installed</small></span></button>
      ${list.map(p => `<button class="provcard ${p.live === false ? 'off' : ''} ${sel === PKEY(p.kind, p.id) ? 'sel' : ''}" data-sel="${esc(PKEY(p.kind, p.id))}"><span class="av">${esc((p.name || '?').slice(0, 1))}</span><span class="sp"><b>${esc(p.name)}</b><br><small>${sub(p)}</small></span></button>`).join('') || '<div class="empty">No extensions installed yet — add one in Extensions.</div>'}</div>`}
    <div class="flex" style="margin-top:14px"><span class="sp"></span><button class="btn" id="provsave">Save &amp; Close</button></div>`;
    $('.ptabs').querySelectorAll('button').forEach(b => b.onclick = () => { typeF = typeF === b.dataset.t ? '' : b.dataset.t; render(); });
    const pq = $('#provq'); if (pq) pq.oninput = () => { provQ = pq.value.trim().toLowerCase(); document.querySelectorAll('.provgrid .provcard').forEach(c => { const b = c.querySelector('b'); c.style.display = !provQ || (b && b.textContent.toLowerCase().includes(provQ)) ? '' : 'none'; }); };
    const mt = $('#multit'); if (mt) mt.onchange = guard(async () => { await api('settings:set', { multiFeed: mt.checked }); await refresh(); render(); });
    $('.sheet').querySelectorAll('[data-sel]').forEach(b => b.onclick = guard(async () => { await api('settings:set', { selProv: b.dataset.sel }); await refresh(); modal.hidden = true; (views[tab === 'search' ? 'search' : 'home'] || views.home)(); }));
    $('#provsave').onclick = async () => { modal.hidden = true; await refresh(); (views[tab === 'search' ? 'search' : 'home'] || views.home)(); };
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
  const sel = selProv();
  const selName = sel === 'all' ? 'All' : ((provs.find(p => PKEY(p.kind, p.id) === sel) || {}).name || 'All');
  $('#view').innerHTML = `<div class="homebar"><h1>Search</h1><button class="provpill" id="provpill2"><span class="dot"></span>${esc(selName)} ▾</button></div><input class="in" id="q" placeholder="Search movies, series, anime across all sources…" autofocus><div id="res"></div>`;
  $('#provpill2').onclick = openProvDialog;
  let tmr; $('#q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => runSearch(e.target.value.trim()), 350); };
}
const runSearch = guard(async (q) => {
  const res = $('#res'); if (!q) return res.innerHTML = ''; res.innerHTML = '<div class="empty">Searching…</div>'; let html = '';
  const sel = selProv();
  const jobs = [];
  if (!sel || sel === 'all') {
    for (const a of S.addons) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search')))
      jobs.push(api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q)).then(j => ({ title: `${a.manifest.name} · ${c.type}`, items: (j.metas || []).map(m => ({ ...m, type: m.type || (c.type === 'tv' ? 'series' : (c.type || 'movie')), base: a.base })) })));
    for (const n of tickedCs()) jobs.push(api('cs:search', n, q).then(items => ({ title: `${n}`, items })));
    for (const n of tickedHk()) jobs.push(api('hk:search', n, q).then(items => ({ title: `${n}`, items })));
    for (const s of S.scrapers) jobs.push(api('hikari:search', s.name, q).then(items => ({ title: `${s.name}`, items })));
  } else {
    const { kind, id } = PSPLIT(sel);
    if (kind === 'st') {
      const a = (S.addons || []).find(x => x.base === id);
      if (a) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search')))
        jobs.push(api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q)).then(j => ({ title: `${a.manifest.name} · ${c.type}`, items: (j.metas || []).map(m => ({ ...m, type: m.type || (c.type === 'tv' ? 'series' : (c.type || 'movie')), base: a.base })) })));
    }
    else if (kind === 'cs') jobs.push(api('cs:search', id, q).then(items => ({ title: `${id}`, items })));
    else if (kind === 'hk') jobs.push(api('hk:search', id, q).then(items => ({ title: `${id}`, items })));
    else if (kind === 'nv') {
      try {
        const r = await api('meta:search', q);
        html = `<h2>TMDB results · plays through installed scrapers</h2><div class="grid">${r.map(card).join('')}</div>`;
      } catch (e) { html = `<div class="empty">${esc((e && e.message) || e)}</div>`; }
      res.innerHTML = html || '<div class="empty">No results.</div>'; bindCards(res); return;
    }
  }
  for (const p of await Promise.allSettled(jobs)) if (p.status === 'fulfilled' && p.value.items.length) html += `<h2>${esc(p.value.title)}</h2><div class="grid">${p.value.items.map(card).join('')}</div>`;
  res.innerHTML = html || '<div class="empty">No results.</div>'; bindCards(res);
});

// ---------- detail (FULL page, scrollable) & servers (FULL page, backdrop + chips) ----------
let viewBack = null; // where detail ← returns to
let viewBackShow = 'home'; // where show-all ← returns to
let homePoll = null; // engine-liveness poller while on home
let startingEngines = false;
const engineOf = (s) => s.engine || (/hikari/i.test(s.source || '') ? 'hikari' : /nuvio/i.test(s.source || '') ? 'nuvio' : /cloudstream/i.test(s.source || '') ? 'cloudstream' : 'stremio');
// Display name for a server row: provider name only, never the backend that fetched it.
const srcOf = (s) => String((s && s.source) || '').replace(/^(hikari|cloudstream|nuvio|stremio)\s*[·|\-–—:]\s*/i, '').trim() || 'Other';

async function openDetail(m) {
  try { $('#modal').hidden = true; } catch {}
  if (tab !== 'detail' && tab !== 'servers' && tab !== 'showall') viewBack = tab;
  tab = 'detail';
  try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {}
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === 'home'));
  const v = $('#view'); v.scrollTop = 0;
  v.innerHTML = '<div class="dpage"><div class="dx-skel"><div class="sk a"></div><div class="sk b"></div><div class="sk c"></div><div class="sk d"></div></div></div>';
  try {
    let meta = m, eps = [];
    const fromRec = m.src === 'tmdb:rec';
    const isCS = !fromRec && !!(m.src && m.src.startsWith('cs:')), isHK = !fromRec && !!(m.src && m.src.startsWith('hk:'));
    const isTMDB = !fromRec && !isCS && !isHK && !!(m.tmdb || (m.src && String(m.src).startsWith('tmdb:')) || /^tmdb:\d+/.test(String(m.id || '')));
    const prov = isCS ? m.src.slice(3) : isHK ? m.src.slice(3) : null;
    if (fromRec || isTMDB) {
      const tid = isTMDB ? Number(m.tmdb || (m.src ? String(m.src).split(':')[1] : null) || String(m.id || '').split(':')[1]) : null;
      const full = fromRec
        ? await api('tmdb:full', m.id, m.type === 'movie' ? 'movie' : 'series')
        : await api('meta:full', m.name, m.type === 'movie' ? 'movie' : 'series', m.year, null, tid);
      meta = { ...m, src: isTMDB ? ('tmdb:' + (tid || full.id)) : m.src, poster: m.poster || full.meta.poster, backdrop: full.meta.backdrop || m.backdrop || m.poster,
        description: full.meta.overview, year: full.meta.year || m.year, genres: full.meta.genres, runtime: fmtMin(full.meta.runtime),
        rating: full.meta.rating, release: full.meta.release };
      var recCast = full.cast, recStudios = full.studios, recTrailer = full.trailer, recShots = full.shots, recSlides = full.slides, recRecs = full.recs, recFacts = full.facts, recRating = full.meta.rating, recVideos = full.videos, recNets = full.networks;
      // Nuvio-row series: build the episode list from season 1 so streams resolve per episode.
      if (isTMDB && meta.type !== 'movie') {
        const sid = tid || full.id;
        try {
          const s1 = await api('meta:season', sid, 1);
          eps = (s1 || []).map(e => ({ id: `tmdb:${sid}:1:${e.n}`, title: `S1E${e.n}${e.name ? ' · ' + e.name : ''}`, image: e.still || null }));
        } catch {}
        if (!eps.length) eps = [{ id: `tmdb:${sid}:1:1`, title: meta.name }];
      }
    }
    else if (isCS) { const d = await api('cs:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
    else if (isHK) { const d = await api('hk:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
    else if (m.src) eps = await api('hikari:episodes', m.src, m.id);
    else {
      // Stremio catalogue item. If the addon's own meta endpoint fails
      // (404, offline), fall back to TMDB/Cinemeta enrichment so the click
      // ALWAYS opens a usable detail page instead of doing nothing.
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
    // TMDB enrichment (built-in key, no user key needed): credits, trailer, backdrops, recommendations, facts.
    let tinfo = null, cast = [], studios = [], stills = {}, trailer = null, shots = [], slides = [], recs = [], facts = null, fullSrc = '', curSn = 1, videos = [], networks = [];
    if (typeof recCast !== 'undefined') { cast = recCast; studios = recStudios; trailer = recTrailer; shots = recShots; slides = recSlides; recs = recRecs; facts = recFacts; videos = recVideos || []; networks = recNets || []; tinfo = { id: m.id, rating: recRating }; }
    else {
      // One unified call: TMDB when a working key exists, otherwise IMDb-suggest -> Cinemeta,
      // so every movie/series from every extension gets cast, trailer, backdrops, facts.
      try {
        const imdb = meta.imdbId || meta.imdb_id || (/^tt\d+$/i.test(m.id || '') ? m.id : null) || (/^tt\d+$/i.test(meta.id || '') ? meta.id : null);
        const full = await api('meta:full', meta.name, meta.type === 'movie' ? 'movie' : 'series', meta.year, imdb);
        fullSrc = full.src; tinfo = { id: full.id, rating: full.meta.rating, imdbId: full.imdbId };
        if (!meta.poster || !meta.backdrop) meta = { ...meta, poster: meta.poster || full.meta.poster, backdrop: meta.backdrop || full.meta.backdrop };
        cast = full.cast; studios = full.studios; trailer = full.trailer; shots = full.shots; slides = full.slides; recs = full.recs; facts = full.facts; videos = full.videos || []; networks = full.networks || [];
        if (full.meta.rating) tinfo.rating = full.meta.rating;
        if (!meta.description && full.meta.overview) meta = { ...meta, description: full.meta.overview };
        if (!meta.runtime && full.meta.runtime) meta = { ...meta, runtime: fmtMin(full.meta.runtime) };
        if (meta.type !== 'movie' && full.seasonStills) for (const s of full.seasonStills) { if (s.still) stills['s' + (s.season || '?') + 'e' + s.n] = s; }
      } catch {}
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
    const epNumOf = (e, i) => { const m = String((e && e.title) || '').match(/S\d+\s*E(\d+)/i) || String((e && e.id) || '').match(/:(\d+):[^:]*$/); const n = m ? +m[1] : NaN; return Number.isFinite(n) && n > 0 ? n : (i + 1); };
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
    const isFav = () => LSg('lumen:fav', []).some(x => x.id === m.id);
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
    favBtn.onclick = () => { let f = LSg('lumen:fav', []); f = isFav() ? f.filter(x => x.id !== m.id) : [favObj, ...f]; localStorage.setItem('lumen:fav', JSON.stringify(f)); paintFav(); toast(isFav() ? 'Added to My list' : 'Removed from My list'); };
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
      $('#watch').onclick = () => openServers(meta, [{ id: meta.type === 'movie' && isHK ? null : m.id, title: meta.name }], 0);
    }
  } catch (e) { const pg = $('.dpage'); if (pg) pg.innerHTML = `<div class="empty">${esc(e.message)}</div><div style="text-align:center"><button class="btn" onclick="void 0" id="derrback">← Back</button></div>`; const bb = $('#derrback'); if (bb) bb.onclick = () => views.home(); }
}

// Ask every installed extension for servers, tagged so the Servers page can filter by chip.
// Universal: the title that was opened is re-searched in every other installed
// extension (same title → best match → same episode number), so Play on one
// extension shows servers from ALL installed extensions.
async function collectServers(meta, id, onOne, ep) {
  const type = meta.type === 'movie' ? 'movie' : 'series';
  const isCS = !!(meta.src && meta.src.startsWith('cs:')), isHK = !!(meta.src && meta.src.startsWith('hk:'));
  const prov = isCS ? meta.src.slice(3) : isHK ? meta.src.slice(3) : null;
  const out = [], seenU = new Set();
  const key = (r) => r.url || r.externalUrl || ('tor:' + (r.infoHash || '') + ':' + (r.fileIdx || 0));
  const tag = (engine) => (rows) => {
    const list = ((rows || []).filter(Boolean) || []).map(r => ({ ...r, engine: r.engine || engine })).filter(r => !r.error && key(r) && !seenU.has(key(r)));
    list.forEach(r => seenU.add(key(r)));
    out.push(...list);
    try { onOne && onOne([...out]); } catch {}
  };
  const jobs = [];
  const add = (engine, p) => jobs.push(p.then(tag(engine)).catch(() => {}));
  const q = meta.name || '';
  const seOf = (t, raw) => { const m = String(t || '').match(/S(\d+)\s*E(\d+)/i) || String(raw || '').match(/:(\d+):[^:]*$/); return m ? [(m[1] !== undefined && m[2] !== undefined) ? +m[1] : 1, m[2] !== undefined ? +m[2] : +m[1]] : [1, null]; };
  const [curSn, curEn] = seOf(ep && ep.title, (ep && ep.id) || id);
  const bestOf = (items) => { if (!items || !items.length) return null; const n = q.toLowerCase(); return items.find(x => String(x.name || '').toLowerCase() === n) || items.find(x => String(x.name || '').toLowerCase().includes(n)) || items[0]; };
  const matchEpNo = (list, no) => { if (no == null) return (list || [])[0] || null; return (list || []).find(e => { const m = String(e.title || '').match(/S\d+\s*E(\d+)/i); if (m && +m[1] === no) return true; const m2 = String(e.id || '').match(/:(\d+):[^:]*$/); return m2 && +m2[1] === no; }) || null; };
  // Direct (exact-episode) lookups first — fastest, always the right episode.
  let nuvioDirect = false;
  if (isCS) {
    for (const n of tickedCs()) if (n === prov) add('cloudstream', api('cs:links', n, id));
  } else if (isHK) {
    for (const n of tickedHk()) if (n === prov) add('hikari', api('hk:streams', n, meta.id, id));
  } else if (meta.src && String(meta.src).startsWith('tmdb:')) {
    add('nuvio', api('nuvio:streams', type, id)); nuvioDirect = true;
  } else if (meta.src) {
    add('scraper', api('hikari:streams', meta.src, id));
  } else {
    add('stremio', api('stremio:streams', type, id));
    add('nuvio', api('nuvio:streams', type, id)); nuvioDirect = true;
  }
  // Same title everywhere else (title search → best match → same episode).
  if (q) {
    for (const n of tickedCs()) {
      if (isCS && n === prov) continue;
      add('cloudstream', (async () => {
        const res = await api('cs:search', n, q); const b = bestOf(res); if (!b) return [];
        if (type === 'movie') return api('cs:links', n, b.id);
        const d = await api('cs:details', n, b.id); const t = matchEpNo(d.eps, curEn); if (!t) return [];
        return api('cs:links', n, t.id);
      })().catch(() => []));
    }
    for (const n of tickedHk()) {
      if (isHK && n === prov) continue;
      add('hikari', (async () => {
        const res = await api('hk:search', n, q); const b = bestOf(res); if (!b) return [];
        if (type === 'movie') return api('hk:streams', n, b.id, undefined);
        const d = await api('hk:details', n, b.id); const t = matchEpNo(d.eps, curEn); if (!t) return [];
        return api('hk:streams', n, b.id, t.id);
      })().catch(() => []));
    }
    for (const s of (S.scrapers || [])) {
      if (!isCS && !isHK && meta.src === s.name) continue;
      add('scraper', (async () => {
        const res = await api('hikari:search', s.name, q); const b = bestOf(res); if (!b) return [];
        const list = await api('hikari:episodes', s.name, b.id);
        if (type === 'movie') return api('hikari:streams', s.name, ((list || [])[0] || {}).id || b.id);
        const t = matchEpNo(list, curEn); if (!t) return [];
        return api('hikari:streams', s.name, t.id);
      })().catch(() => []));
    }
    for (const a of (S.addons || [])) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search'))) add('stremio', (async () => {
      const j = await api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q));
      const metas = (j.metas || []).slice(0, 2), all = [];
      for (const mm of metas) {
        try {
          const st = await api('stremio:streams', mm.type || c.type, mm.id);
          for (const s of (st || [])) all.push({ ...s, title: `${mm.name || mm.title || ''} · ${s.title || s.name || ''}` });
        } catch {}
      }
      return all;
    })().catch(() => []));
    if (!nuvioDirect) add('nuvio', (async () => {
      let tid = null;
      const m1 = String(id || '').match(/^tmdb:(\d+)/) || String(meta.src || '').match(/^tmdb:(\d+)/);
      if (m1) tid = m1[1]; else if (meta.tmdb) tid = meta.tmdb;
      else { try { const f = await api('meta:full', q, type, meta.year); tid = f && (f.id || (f.meta && f.meta.tmdb)); } catch {} }
      if (!tid) return [];
      return api('nuvio:streams', type, type === 'movie' ? `tmdb:${tid}` : `tmdb:${tid}:${curSn || 1}:${curEn || 1}`);
    })().catch(() => []));
  }
  await Promise.all(jobs);
  return out;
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
  let filter = '';
  let servers = [];
  let done = false;
  v.innerHTML = `<div class="srvpage"><div class="srvbg" style="background-image:url('${esc(bg)}')"></div><div class="srvshade"></div>
    <div class="srvbody"><button class="dbback" id="srvback">←</button>
    <div class="srvhead"><span class="tag">${esc(meta.type === 'movie' ? 'Movie' : 'Episode')}</span><h1>${esc(meta.name)}</h1><p class="mute">${esc(epTitle)}</p></div>
    <div class="chips" id="srvchips"></div>
    <div id="srvlist"><div class="empty">Asking every source…</div></div></div></div>`;
  $('#srvback').onclick = () => openDetail({ id: meta.__mid || meta.id, type: meta.type, name: meta.name, poster: meta.poster, base: meta.base, src: meta.src });
  const render = () => {
    const qf = filter.trim().toLowerCase();
    const groups = {};
    for (const s of servers) { const g = srcOf(s); (groups[g] = groups[g] || []).push(s); }
    const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
    $('#srvchips').innerHTML = `<input class="in" id="srvq" placeholder="Filter ${servers.length} servers…" value="${esc(filter)}">`;
    const fq = $('#srvq'); if (fq) fq.oninput = () => { filter = fq.value; const pos = fq.selectionStart; render(); const nq = $('#srvq'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch {} } };
    const vis = names.map(g => ({ g, rows: groups[g].filter(s => !qf || `${s.source || ''} ${s.title || ''} ${s.name || ''}`.toLowerCase().includes(qf)) })).filter(x => x.rows.length);
    $('#srvlist').innerHTML = (vis.length ? vis.map(({ g, rows }) => `<div class="drg"><b>${esc(g)}</b><span class="tag">${rows.length}</span></div>` + rows.map(s => `<div class="stream" data-i="${servers.indexOf(s)}"><div class="t"><b>${esc(srcOf(s))}</b>\n${esc(s.title || s.name || s.description || s.url || s.infoHash || '')}</div>${s.url ? '<span class="tag">play</span>' : s.infoHash ? '<span class="tag warn">torrent</span>' : s.externalUrl ? '<span class="tag">open</span>' : ''}</div>`).join('')).join('') : (done ? '<div class="empty">No streams found for this filter. Try All — or reopen in a bit, sources load in the background.</div>' : '<div class="empty">Asking every source…</div>'))
      + (done ? '' : `<div class="mute" style="text-align:center;padding:10px">${servers.length} found so far…</div>`);
    $('#srvlist').querySelectorAll('.stream').forEach(el => el.onclick = () => playFromList(servers, +el.dataset.i, epTitle, meta, eps, curEp));
  };
  // Keep the origin id so ← can rebuild detail.
  meta.__mid = meta.__mid || meta.id;
  render();
  // Prefer a high-quality TMDB backdrop when the provider art is missing.
  if (!meta.backdrop) {
    api('meta:full', meta.name, meta.type === 'movie' ? 'movie' : 'series', meta.year).then(full => {
      const hi = full && (full.meta.backdrop || (full.slides || [])[0]);
      if (hi && tab === 'servers') { bg = hi; const el = document.querySelector('.srvbg'); if (el) el.style.backgroundImage = `url('${hi}')`; }
    }).catch(() => {});
  }
  servers = await collectServers(meta, ep.id, (live) => { servers = live; if (tab === 'servers') render(); }, ep);
  done = true; if (tab === 'servers') render();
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
async function setupSubs(s) {
  const sel = $('#psub'); sel.innerHTML = '<option value="-1">Subtitles off</option>';
  vid.querySelectorAll('track').forEach(t => t.remove());
  const subs = s.subtitles || [];
  // Server subtitle files often require the stream headers (Referer/UA) —
  // send them, otherwise the fetch 403s and no tracks appear.
  const headers = { ...(s.headers || {}) };
  for (let i = 0; i < subs.length; i++) {
    const t = subs[i]; let url = t.url; if (!url) continue;
    // <track> only renders WebVTT — convert server subtitle formats on the fly.
    const hdrs = { ...headers, ...(t.headers || {}) };
    if (/\.(ass|ssa)(\?|$)/i.test(url)) {
      try { const txt = await (await fetch(url, { headers: hdrs })).text();
        url = URL.createObjectURL(new Blob([assToVtt(txt)], { type: 'text/vtt' }));
      } catch {}
    } else {
      try { const txt = await (await fetch(url, { headers: hdrs })).text();
        const vtt = /^WEBVTT/.test(txt) ? txt : srtToVtt(txt);
        url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
      } catch {}
    }
    const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = t.lang || t.language || 'Sub ' + (i + 1);
    try { tr.srclang = String(tr.label).slice(0, 2).toLowerCase(); } catch {}
    tr.src = url; tr.default = false; vid.appendChild(tr); sel.add(new Option(tr.label, i));
  }
  const tracks = [...vid.textTracks];
  if (tracks.length && !tracks.some(t => t.mode === 'showing')) { tracks[0].mode = 'showing'; sel.value = '0'; }
  try { refreshSubSelect(); } catch {}
}
// Rebuild the subtitle picker from the tracks actually on the video (server
// tracks, external file, and HLS-manifest tracks all arrive as textTracks).
function refreshSubSelect() {
  const sel = $('#psub'); if (!sel || !vid) return;
  const tracks = [...vid.textTracks], cur = tracks.findIndex(t => t.mode === 'showing');
  sel.innerHTML = '<option value="-1">Subtitles off</option>';
  tracks.forEach((t, i) => { try { sel.add(new Option(t.label || t.language || ('Subtitle ' + (i + 1)), i)); } catch {} });
  try { sel.value = String(cur); } catch {}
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
      }
    } catch {}
  };
  try { hls.on(Hls.Events.MANIFEST_PARSED, fill); } catch {}
  fill();
}
// Try ONE server; resolves when video actually plays, rejects on error/timeout so the caller can try the next.
function tryPlayOnce(s, title, bg) {
  return new Promise(async (resolve, reject) => {
    try {
      if (s.externalUrl) { api('open:external', s.externalUrl); return resolve('external'); }
      let item = s;
      if (item.infoHash && !item.url) {
        ploadShow(bg, title, `Starting torrent (${esc(item.source || 'peer')})…`);
        try {
          const r = await api('torrent:start', item.infoHash, item.fileIdx, (item.sources || []).filter(x => String(x).startsWith('tracker:')).map(x => String(x).slice(8)));
          item = { ...item, url: r.url };
        } catch (e) { return reject(e); }
      }
      if (!item.url) return reject(new Error(item.infoHash ? 'Torrent has no playable file' : 'Stream has no playable URL'));
      const hdr = item.headers || (item.behaviorHints && item.behaviorHints.proxyHeaders && item.behaviorHints.proxyHeaders.request);
      if (hdr) await api('player:headers', item.url, hdr).catch(() => {});
      const my = ++playToken;
      const fail = (e) => { if (my !== playToken) return; try { cleanup(); } catch {} reject(e || new Error('unplayable')); };
      const ok = () => { if (my !== playToken) return; cleanup(); resolve(true); };
      const to = setTimeout(() => fail(new Error('Timed out — trying next server')), 15000);
      const onErr = () => fail(new Error('Playback error — trying next server'));
      const onHlsErr = (_, d) => { if (d && d.fatal) fail(new Error('Playback error: ' + d.details)); };
      const cleanup = () => { clearTimeout(to); vid.removeEventListener('playing', ok); vid.removeEventListener('error', onErr); if (hls) { try { hls.off(Hls.Events.ERROR, onHlsErr); } catch {} } };
      if (hls) { try { hls.destroy(); } catch {} hls = null; }
      $('#player').hidden = false; $('#ptitle').textContent = title || '';
      api('player:state', true).catch(() => {});
      ploadShow(bg, title, `Trying ${item.source || 'server'}…`);
      await setupSubs(item);
      vid.addEventListener('playing', ok, { once: true });
      vid.addEventListener('error', onErr, { once: true });
      if (/\.m3u8|m3u8/i.test(item.url) && typeof Hls !== 'undefined' && Hls.isSupported()) { hls = new Hls({ maxLogLevel: 60 }); hls.on(Hls.Events.ERROR, onHlsErr); try { hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setTimeout(refreshSubSelect, 400)); } catch {} hls.loadSource(item.url); hls.attachMedia(vid); }
      else { try { vid.src = item.url; } catch (e) { return fail(e); } }
      setupQualMenu();
      try { await vid.play(); } catch (e) { /* autoplay fenced; 'playing' will still fire on user press */ }
    } catch (e) { reject(e); }
  });
}
// Play from a server list with automatic fast fallback to the next working server.
async function playFromList(list, idx, title, meta, eps, epIdx) {
  if (!list || !list.length) return toast('No streams found.');
  const bg = (meta && (meta.backdrop || meta.poster)) || '';
  window.__playerCtx = { servers: [...list], sidx: idx || 0, title, meta, eps: eps || [], epIdx: epIdx || 0 };
  const order = [idx || 0, ...list.map((_, i) => i).filter(i => i !== (idx || 0))];
  let lastErr = null;
  for (let k = 0; k < order.length; k++) {
    const i = order[k], s = list[i];
    if (k > 0) toast(`Server ${k + 1}/${order.length}…`);
    try {
      await tryPlayOnce(s, title, bg);
      window.__playerCtx.sidx = i; window.__playerCtx.servers = [...list];
      $('#ptitle').textContent = title || '';
      refreshPlayerDrawer();
      // Keep loading the rest in the background so switching is instant.
      if (meta && eps && eps.length) {
        const curEp = eps[epIdx || 0];
        const wantEp = epIdx || 0;
        const keep = (live) => { try { const c2 = window.__playerCtx; if (c2 && c2.meta === meta && c2.epIdx === wantEp) { c2.servers = live; refreshPlayerDrawer(); } } catch {} };
        collectServers(meta, curEp && curEp.id, keep).then(keep).catch(() => {});
      }
      return;
    } catch (e) { lastErr = e; }
  }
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
  const k = dr.dataset.k; dr.hidden = true;
  if (k === 'Servers') window.openPlayerServers(); else if (k === 'Episodes') window.openPlayerEpisodes();
}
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
  if (!dr.hidden && dr.dataset.k === 'Servers') { dr.hidden = true; return; }
  dr.dataset.k = 'Servers'; dr.hidden = false;
  // Quality buckets parsed from server titles ("VegaMovies 1080p", "4K", ...).
  // Picking a quality filters the list; the play button then tries that
  // quality's servers first.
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
  let qf = 'all';
  const draw = (f) => {
    const q = (f || '').trim().toLowerCase();
    const quals = [...new Set(c.servers.map(qOf))].sort((a, b) => qRank(b) - qRank(a) || (a < b ? -1 : 1));
    const qCount = (w) => c.servers.filter(s => qOf(s) === w).length;
    dr.innerHTML = `<div class="flex"><h3 class="sp">Servers · ${c.servers.length}</h3><button class="btn sm ghost" id="drclose">✕</button></div>`
      + `<div class="qchips" style="display:flex;gap:6px;flex-wrap:wrap;margin:8px 0"><button class="chip${qf === 'all' ? ' on' : ''}" data-q="all">All · ${c.servers.length}</button>`
      + quals.map(w => `<button class="chip${qf === w ? ' on' : ''}" data-q="${esc(w)}">${esc(w)} · ${qCount(w)}</button>`).join('') + `</div>`
      + `<input class="in" id="drq" placeholder="Filter servers…" value="${esc(f || '')}">`
      + (() => {
        const groups = {};
        for (const s of c.servers) { const g = srcOf(s); (groups[g] = groups[g] || []).push(s); }
        return Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length).map(g => {
          const rows = groups[g].map(s => c.servers.indexOf(s)).map(i => ({ s: c.servers[i], i }))
            .filter(({ s }) => (qf === 'all' || qOf(s) === qf))
            .filter(({ s }) => !q || `${s.source || ''} ${s.title || ''} ${s.name || ''}`.toLowerCase().includes(q));
          if (!rows.length) return '';
          return `<div class="drg"><b>${esc(g)}</b><span class="tag">${rows.length}</span></div>` + rows.map(({ s, i }) => {
            const chips = qChips(s).map(x => `<span class="tag">${esc(x)}</span>`).join('');
            const sub = (s.title || s.name || s.url || s.infoHash || '').trim();
            return `<button class="drow${i === c.sidx ? ' cur' : ''}" data-gi="${i}"><span class="dt">${i === c.sidx ? '▶ ' : ''}${esc(srcOf(s))}<br><small>${esc(sub)}</small></span><span class="dc">${chips}</span></button>`;
          }).join('');
        }).join('');
      })();
    $('#drclose').onclick = () => dr.hidden = true;
    dr.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { qf = b.dataset.q; draw($('#drq') ? $('#drq').value : ''); });
    const fq = $('#drq'); if (fq) fq.oninput = () => { const val = fq.value; let pos = 0; try { pos = fq.selectionStart; } catch {} draw(val); const nq = $('#drq'); if (nq) { nq.focus(); try { nq.setSelectionRange(pos, pos); } catch {} } };
    dr.querySelectorAll('[data-gi]').forEach(b => b.onclick = () => { dr.hidden = true; playFromList(c.servers, +b.dataset.gi, c.title, c.meta, c.eps, c.epIdx); });
  };
  draw('');
};
window.openPlayerEpisodes = () => {
  const c = window.__playerCtx; if (!c || !c.eps || !c.eps.length) return toast('This plays a single movie.');
  playerDrawer('Episodes', c.eps.map((e, i) => `${i === c.epIdx ? '▶ ' : ''}${e.title || ('Episode ' + (i + 1))}`), (i) => playEpisode(i));
};
async function playEpisode(i) {
  const c = window.__playerCtx; if (!c) return;
  const ep = c.eps[i]; if (!ep) return;
  const title = ep.title || c.meta.name;
  ploadShow(c.meta.backdrop || c.meta.poster, title, 'Asking every source…');
  try {
    const live = await collectServers(c.meta, ep.id, null, ep);
    if (!live.length) return toast('No streams found for this episode.');
    return playFromList(live, 0, title, c.meta, c.eps, i);
  } catch (e) { toast(e.message); }
}
vid.onplaying = ploadHide;
vid.onwaiting = () => { if (!vid.ended) ploadShow(null, null, 'Buffering…'); };
let closePlayer = () => { playToken++; vid.pause(); vid.removeAttribute('src'); vid.load(); if (hls) { hls.destroy(); hls = null; } try { const q = $('#pqual'); if (q) { q.innerHTML = '<option value="-1">Auto</option>'; q.disabled = true; q.value = '-1'; } } catch {} $('#player').hidden = true; ploadHide(); api('player:state', false).catch(() => {}); if (document.fullscreenElement) document.exitFullscreen(); };
const fmt = (t) => isFinite(t) ? `${Math.floor(t / 3600) ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';
const fmtMin = (m) => m ? `${Math.floor(m / 60) ? Math.floor(m / 60) + 'h ' : ''}${m % 60}m` : '';
$('#pback').onclick = () => closePlayer(); $('#pplay').onclick = () => vid.paused ? vid.play() : vid.pause();
$('#psrvs').onclick = () => window.openPlayerServers(); $('#peps').onclick = () => window.openPlayerEpisodes();
$('#pm').onclick = () => vid.muted = !vid.muted; $('#vol').oninput = (e) => vid.volume = e.target.value;
$('#pfs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#player').requestFullscreen();
$('#pspeed').onchange = (e) => vid.playbackRate = +e.target.value;
$('#psub').onchange = (e) => [...vid.textTracks].forEach((t, i) => t.mode = i === +e.target.value ? 'showing' : 'disabled');
$('#pqual').onchange = (e) => { try { if (hls) hls.currentLevel = +e.target.value; } catch {} };
vid.addEventListener('loadedmetadata', refreshSubSelect);
try { if (vid.textTracks && vid.textTracks.addEventListener) vid.textTracks.addEventListener('addtrack', () => setTimeout(refreshSubSelect, 300)); } catch {}
$('#seek').oninput = (e) => vid.currentTime = vid.duration * e.target.value / 1000;
vid.ontimeupdate = () => { $('#seek').value = vid.duration ? vid.currentTime / vid.duration * 1000 : 0; $('#ptime').textContent = `${fmt(vid.currentTime)} / ${fmt(vid.duration)}`; };
vid.onplay = vid.onpause = () => $('#pplay').textContent = vid.paused ? '⏵' : '⏸';
// Clicking anywhere outside the Servers/Episodes box dismisses it — clicks land
// on the player overlay, not the video element, so vid.onclick alone misses them.
$('#player').addEventListener('click', (e) => {
  const dr = $('#drawer'); if (!dr || dr.hidden) return;
  if (dr.contains(e.target) || (e.target.closest && e.target.closest('#psrvs,#peps'))) return;
  dr.hidden = true; window.__drJustClosed = true; setTimeout(() => window.__drJustClosed = false, 0);
}, true);
vid.onclick = () => { if (window.__drJustClosed) return; const dr = $('#drawer'); if (dr && !dr.hidden) { dr.hidden = true; return; } $('#pplay').click(); }; vid.ondblclick = () => $('#pfs').click();
$('#player').onmousemove = () => { $('#pui').classList.remove('hide'); clearTimeout(hideT); hideT = setTimeout(() => { if (!vid.paused) { $('#pui').classList.add('hide'); const dr = $('#drawer'); if (dr) dr.hidden = true; } }, 2500); };
document.addEventListener('keydown', (e) => {
  if ($('#player').hidden || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
  const k = e.key.toLowerCase(), seek = (d) => vid.currentTime = Math.max(0, vid.currentTime + d);
  const map = { ' ': () => $('#pplay').click(), k: () => $('#pplay').click(), arrowleft: () => seek(e.shiftKey ? -1 : -3), arrowright: () => seek(e.shiftKey ? 1 : 3), j: () => seek(-10), l: () => seek(10), arrowup: () => vid.volume = Math.min(1, vid.volume + .1), arrowdown: () => vid.volume = Math.max(0, vid.volume - .1), m: () => vid.muted = !vid.muted, f: () => $('#pfs').click(), escape: () => closePlayer() };
  if (map[k]) { e.preventDefault(); map[k](); }
});
if (window.lumen.onPlayerClose) window.lumen.onPlayerClose(() => { try { closePlayer(); } catch {} });

// ---------- extensions (tabbed, repo folders, 2-col cards) ----------
let extTab = 'hikari', extOpen = null;
const addBox = (id, title, ph, btn, hint, area) => `<div class="box"><b>${title}</b><p class="mute" style="margin:4px 0 10px">${hint}</p><div class="flex">${area ? `<textarea class="in" id="${id}" rows="4" placeholder='${ph}'></textarea>` : `<input class="in" id="${id}" placeholder="${ph}">`}<button class="btn" data-add="${id}">${btn}</button></div></div>`;
const repoThumb = (t) => t ? `<span class="rav"><img src="${esc(t)}" loading="lazy" alt=""></span>` : '';
const repoCard = (name, sub, count, badge, url, thumb) => `<div class="repocard"><div class="rhead">${repoThumb(thumb)}<div><h3>${esc(name)}</h3><div class="rn">${esc(sub || '')}</div></div></div><div class="rrow"><span class="tag">${esc(count)}</span>${badge ? `<span class="tag">${esc(badge)}</span>` : ''}<span class="sp"></span><button class="btn sm" data-open="${esc(url)}">Open</button><button class="btn ghost sm" data-rmrepo="${esc(url)}">Remove</button></div></div>`;
const extAv = (p) => { const t = p.icon || p.iconUrl || p.logo; return t ? `<span class="av"><img src="${esc(t)}" loading="lazy" alt=""></span>` : `<span class="av">${esc((p.name || '?').slice(0, 1))}</span>`; };
const rowImg = (t) => t ? `<img class="aimg" src="${esc(t)}" loading="lazy" alt="">` : '';
async function viewExt() {
  await refresh(); const v = $('#view');
  const tabs = [['hikari', 'Jar repos'], ['cs', 'Plugin repos'], ['nuvio', 'Nuvio'], ['stremio', 'Stremio'], ['scraper', 'Universal scraper']];
  v.innerHTML = `<h1>Extensions</h1><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${extTab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="extbody"></div>`;
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { extTab = b.dataset.tab; extOpen = null; views.ext(); });
  const body = $('#extbody');
  const bindAdds = () => {
    const adds = { 'x-st': 'stremio:add', 'x-nu': 'nuvio:add', 'x-hi': 'hk:add', 'x-cs': 'cs3:add' };
    body.querySelectorAll('[data-add]').forEach(b => b.onclick = guard(async () => { const val = $('#' + b.dataset.add).value.trim(); if (!val) return; b.textContent = '…'; await api(adds[b.dataset.add], val); toast('Added'); views.ext(); }));
  };
  if (extTab === 'hikari') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-hi', 'Extension repo', 'https://github.com/owner/repo  or  …/repo-desktop.json', 'Add repo', 'Official .jar extensions.')}
      <div class="repogrid">${(S.hikari || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, '', r.url, r.icon)).join('') || '<div class="empty">No repos yet.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'hikari', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.hikari || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      <div class="extgrid">${r.plugins.map(p => `<div class="extcard">${extAv(p)}<div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc((p.tvTypes || []).join(' · '))}</div></div><button class="btn sm ${p.installed ? 'ghost' : ''}" data-hi="${p.installed ? 'hk:uninstall' : 'hk:install'}" data-r="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      body.querySelectorAll('[data-hi]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; try { await api(b.dataset.hi, b.dataset.r, b.dataset.n); } finally { await refresh(); views.ext(); } }));
    }
  } else if (extTab === 'cs') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-cs', 'Plugin repo', 'https://raw.githubusercontent.com/…/repo.json', 'Add repo', 'Paste a repo link, open it, then click Install.')}
      <div class="repogrid">${(S.cs3 || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, '', r.url, r.icon)).join('') || '<div class="empty">No repos yet. Paste a repo link above.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'cs3', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.cs3 || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      const inst = (S.csProviders || []).map(p => p.name);
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      <div class="extgrid">${r.plugins.map(p => { const on = p.installed || inst.includes(p.name); return `<div class="extcard">${extAv(p)}<div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc(p.description || '')}</div></div><button class="btn sm ${on ? 'ghost' : ''}" data-cs="${esc(r.url)}" data-n="${esc(p.name)}">${on ? 'Uninstall' : 'Install'}</button></div>`; }).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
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
      <div class="box">${r.scrapers.map(s => `<div class="item">${rowImg(s.icon || s.iconUrl || s.logo)}<span class="sp">${esc(s.name || s.id)} ${(s.supportedTypes || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>${s.hasSettings ? `<button class="btn ghost sm" data-nucfg="${esc(s.id)}" data-b="${esc(r.base)}">Configure</button>` : ''}<button class="btn sm ${s.installed ? 'ghost' : ''}" data-nu="${s.installed ? 'nuvio:uninstall' : 'nuvio:install'}" data-b="${esc(r.base)}" data-id="${esc(s.id)}">${s.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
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

async function viewSettings() {
  await refresh(); $('#view').innerHTML = `<h1>Settings</h1><div class="box"><b>TMDB API key</b><p class="mute" style="margin:4px 0 10px">A built-in key is included so art, ratings, cast and episode stills work out of the box. Paste your own TMDB v3 key to override it.</p><div class="flex"><input class="in" id="tk" value="${esc(S.settings.tmdbKey)}" placeholder="TMDB v3 API key (optional — built-in key used if blank)"><button class="btn" id="tks">Save</button></div></div>
  <div class="box"><b>Shortcuts</b><p class="mute">Space/K play · I stats · P PiP · V subtitles · ←/→ ±3s · J/L ±10s · Shift+←/→ ±1s · ↑/↓ volume · M mute · F fullscreen · Esc close player</p></div>
  <div class="box"><b>App log</b><p class="mute" style="margin:4px 0 10px">Live log: downloads, engine start errors, metadata fallback. Save it as a .txt and send it to the developer when something breaks.</p>
  <div class="flex" style="margin-bottom:10px"><button class="btn sm" id="logr">Refresh</button><button class="btn sm ghost" id="logs">Save as .txt</button><button class="btn sm ghost" id="logc">Clear</button><span class="sp"></span><span class="mute" id="logmeta" style="font-size:12px"></span></div>
  <pre id="logview" class="logview">Loading…</pre></div>
  <div class="box"><b>Install diagnostics</b><p class="mute" style="margin:4px 0 10px">Where the app looks for Java and the engines on this machine.</p><pre id="diagview" class="logview">Loading…</pre></div>`;
  $('#tks').onclick = guard(async () => { await api('settings:set', { tmdbKey: $('#tk').value.trim() }); toast('Saved'); });
  const loadLog = async () => { try { const t = await api('log:get'); const el = $('#logview'); if (!el) return; el.textContent = t; el.scrollTop = el.scrollHeight; const n = t.split('\n').length; $('#logmeta').textContent = n + ' lines'; } catch (e) { const el = $('#logview'); if (el) el.textContent = 'Could not read log: ' + e.message; } };
  const loadDiag = async () => { try { $('#diagview').textContent = JSON.stringify(await api('diag:paths'), null, 2); } catch (e) { const el = $('#diagview'); if (el) el.textContent = 'Could not read diagnostics: ' + e.message; } };
  await loadLog(); await loadDiag();
  $('#logr').onclick = () => loadLog();
  $('#logc').onclick = guard(async () => { await api('log:clear'); await loadLog(); toast('Log cleared'); });
  $('#logs').onclick = () => { try { const blob = new Blob([$('#logview').textContent || ''], { type: 'text/plain' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'lumen-log.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Log saved'); } catch (e) { toast(e.message); } };
  window.__logTimer = window.__logTimer || null; try { clearInterval(window.__logTimer); } catch {}
  window.__logTimer = setInterval(() => { if (tab === 'settings' && $('#logview') && !document.hidden) loadLog(); }, 4000);
}

const views = { home: viewHome, search: viewSearch, ext: viewExt, settings: viewSettings };
const go = guard(async (t) => { try { if (window.__dslide) { clearInterval(window.__dslide); window.__dslide = null; } } catch {} try { $('#modal').hidden = true; } catch {} try { $('#view').onscroll = null; } catch {} try { clearInterval(homePoll); } catch {} homePoll = null; tab = t; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); await refresh(); await views[t](); });
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
go('home');
