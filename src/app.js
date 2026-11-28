const $ = (s, r = document) => r.querySelector(s), api = window.lumen.call;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, tab = 'home';
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200); };
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
const refresh = async () => { S = await api('store:get'); };

const card = (m) => `<div class="card" data-m='${esc(JSON.stringify({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: m.base, src: m.src }))}'><div class="img" style="background-image:url('${esc(m.poster || '')}')"></div><p>${esc(m.name)}</p><small>${esc(m.releaseInfo || m.year || m.src || '')}</small></div>`;
const bindCards = (root) => root.querySelectorAll('.card').forEach(c => c.onclick = () => openDetail(JSON.parse(c.dataset.m)));

// ---------- providers / feed ----------
const PKEY = (kind, id) => kind + ':' + id;
const PSPLIT = (k) => { const i = String(k).indexOf(':'); return { kind: k.slice(0, i), id: k.slice(i + 1) }; };
function installedProviders() {
  const out = [];
  for (const p of (S.csProviders || [])) out.push({ kind: 'cs', id: p.name, name: p.name, sub: p.lang || 'cs3', types: p.types || [], cats: (p.mainPage || []).map(m => m.name) });
  for (const p of (S.hkProviders || [])) out.push({ kind: 'hk', id: p.id, name: p.name, sub: 'hikari', types: (p.types || []).map(t => String(t).toLowerCase()), cats: (p.catalogs || []).map(c => c.name) });
  return out;
}
const selProv = () => (S.settings && S.settings.selProv) || 'all';
const multiOn = () => !!(S.settings && S.settings.multiFeed);
function tickedCs() { try { return typeof csActive === 'function' ? csActive() : []; } catch { return []; } }
function tickedHk() { try { return typeof hkActive === 'function' ? hkActive() : []; } catch { return []; } }
function orderedFeed() {
  const off = new Set((S.settings && S.settings.feedOff) || []);
  const keys = [...tickedCs().map(n => PKEY('cs', n)), ...tickedHk().map(n => PKEY('hk', n))].filter(k => !off.has(k));
  const want = ((S.settings && S.settings.feedOrder) || []).filter(k => keys.includes(k));
  for (const k of keys) if (!want.includes(k)) want.push(k);
  return want.map(k => ({ key: k, ...PSPLIT(k) }));
}

async function viewHome() {
  const v = $('#view');
  const provs = installedProviders();
  const sel = selProv();
  const selName = sel === 'all' ? 'All' : ((provs.find(p => PKEY(p.kind, p.id) === sel) || {}).name || 'All');
  v.innerHTML = `<div class="homebar"><h1>Discover</h1><button class="provpill" id="provpill"><span class="dot"></span>${esc(selName)} ▾</button></div><div id="rows"><div class="empty">Loading…</div></div>`;
  $('#provpill').onclick = openProvDialog;
  const rows = $('#rows'); let html = '', hero = null;
  const push = (title, items) => {
    if (!(items && items.length)) return;
    if (!hero) { const h = items.find(x => x.background); if (h) hero = h; }
    html += `<h2>${title}</h2><div class="row">${items.slice(0, 30).map(card).join('')}</div>`; rows.innerHTML = html; bindCards(rows);
  };
  const showHero = () => {
    if (!hero || $('.feat')) return;
    const f = document.createElement('div'); f.className = 'feat'; f.style.backgroundImage = `url('${hero.background}')`;
    f.innerHTML = `<div><span class="tag">${esc(hero.provider || 'Featured')}</span><h1>${esc(hero.name)}</h1><p>${esc(hero.description || '')}</p><button class="btn">▶ Watch Now</button></div>`;
    f.querySelector('button').onclick = () => openDetail({ id: hero.id, type: hero.type, name: hero.name, poster: hero.poster, base: hero.base, src: hero.src });
    $('#view').insertBefore(f, $('#rows'));
  };
  const strem = (S.addons || []).filter(a => (a.manifest.catalogs || []).length);
  if (sel === 'all' || multiOn()) {
    for (const a of strem) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) {
      try { const j = await api('stremio:catalog', a.base, c.type, c.id); if (!(j.metas || []).length) continue;
        push(`${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span>`, (j.metas || []).map(m => ({ ...m, base: a.base, provider: a.manifest.name }))); showHero(); } catch {}
    }
    for (const f of orderedFeed()) {
      try {
        if (f.kind === 'cs') { const p = (S.csProviders || []).find(x => x.name === f.id); if (!p || !p.hasMainPage || !(p.mainPage || []).length) continue;
          const mp = p.mainPage[0], rs = await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages);
          for (const r of (rs || []).filter(r => r.items.length).slice(0, 2)) push(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items);
        } else { const p = (S.hkProviders || []).find(x => x.id === f.id); if (!p || !(p.catalogs || []).length) continue;
          const cat = p.catalogs[0], items = await api('hk:catalog', p.id, cat.id, 1);
          push(`${esc(cat.name)} <span class="mute">· ${esc(p.name)}</span>`, items);
        }
      } catch {}
      if (tab !== 'home') return;
    }
  } else {
    const { kind, id } = PSPLIT(sel);
    if (kind === 'cs') { const p = (S.csProviders || []).find(x => x.name === id);
      if (p && p.hasMainPage) for (const mp of (p.mainPage || []).slice(0, 3)) {
        try { const rs = await api('cs:main', p.name, mp.name, mp.data, mp.horizontalImages);
          for (const r of (rs || []).filter(r => r.items.length).slice(0, 2)) push(`${esc(r.name)} <span class="mute">· ${esc(p.name)}</span>`, r.items); } catch {}
        if (tab !== 'home') return;
      }
    } else if (kind === 'hk') { const p = (S.hkProviders || []).find(x => x.id === id);
      if (p) for (const cat of (p.catalogs || []).slice(0, 3)) {
        try { push(`${esc(cat.name)} <span class="mute">· ${esc(p.name)}</span>`, await api('hk:catalog', p.id, cat.id, 1)); } catch {}
        if (tab !== 'home') return;
      }
    }
  }
  showHero();
  if (!html) rows.innerHTML = '<div class="empty">No catalogs yet. Install an extension, or add a Stremio addon in Extensions.</div>';
}

// ---------- provider dialogs ----------
function openProvDialog() {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  const provs = installedProviders(), sel = selProv(), multi = multiOn();
  let typeF = '';
  const types = [['movie', 'Movies'], ['series', 'Series'], ['anime', 'Anime'], ['doc', 'Docs'], ['live', 'Live']];
  const match = (p) => !typeF || (p.types || []).some(t => String(t).toLowerCase().includes(typeF)) || (!(p.types || []).length);
  const render = () => {
    const list = provs.filter(match);
    $('.sheet').innerHTML = `<h1 style="font-size:22px">${multi ? 'Manage Home Screen Feed' : 'Select Provider'}</h1>
    <p class="mute">${multi ? 'Mix, reorder, and customize multiple providers.' : 'Choose a provider to display on your Home Screen.'}</p>
    <div class="flex" style="margin:12px 0"><span class="sp mute">Enable Multi-Provider Feed</span><label class="switch"><input type="checkbox" id="multit" ${multi ? 'checked' : ''}><span class="tr"></span></label></div>
    <div class="ptabs">${types.map(([k, l]) => `<button data-t="${k}" class="${typeF === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    ${multi ? `<div class="flex"><div class="sp"><b>Active Providers Feed</b></div><div><b>Available Plugins</b></div></div><div id="feedcols"></div>`
    : `<div class="${''}"><button class="provcard ${sel === 'all' ? 'sel' : ''}" data-sel="all"><span class="av">✦</span><span class="sp"><b>All</b><br><small>Everything installed</small></span></button>
      ${list.map(p => `<button class="provcard ${sel === PKEY(p.kind, p.id) ? 'sel' : ''}" data-sel="${esc(PKEY(p.kind, p.id))}"><span class="av">${esc((p.name || '?').slice(0, 1))}</span><span class="sp"><b>${esc(p.name)}</b><br><small>${esc(p.sub)} · ${p.cats.length} catalogs</small></span></button>`).join('') || '<div class="empty">No extensions installed yet — add one in Extensions.</div>'}</div>`}
    <div class="flex" style="margin-top:14px"><span class="sp"></span><button class="btn" id="provsave">Save &amp; Close</button></div>`;
    $('.ptabs').querySelectorAll('button').forEach(b => b.onclick = () => { typeF = typeF === b.dataset.t ? '' : b.dataset.t; render(); });
    const mt = $('#multit'); if (mt) mt.onchange = guard(async () => { await api('settings:set', { multiFeed: mt.checked }); await refresh(); render(); });
    $('.sheet').querySelectorAll('[data-sel]').forEach(b => b.onclick = guard(async () => { await api('settings:set', { selProv: b.dataset.sel }); await refresh(); modal.hidden = true; views.home(); }));
    $('#provsave').onclick = async () => { modal.hidden = true; await refresh(); views.home(); };
    if (multi) renderFeed();
  };
  const renderFeed = () => {
    const host = $('#feedcols'); if (!host) return;
    const order = orderedFeed(), off = new Set((S.settings && S.settings.feedOff) || []);
    const on = order.filter(f => !off.has(f.key)), avail = installedProviders().filter(p => !order.some(f => f.key === PKEY(p.kind, p.id)));
    const pname = (f) => ((installedProviders().find(p => PKEY(p.kind, p.id) === f.key) || {}).name || f.id);
    host.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px"><div>${on.map((f, i) => `<div class="feeditem"><span class="grip">⋮⋮</span><b>${i + 1}.</b><span class="sp"><b>${esc(pname(f))}</b><br><small class="mute">${esc(f.key)}</small></span><button class="ib" data-mv="${i},-1">↑</button><button class="ib" data-mv="${i},1">↓</button><button class="ib danger" data-rmf="${esc(f.key)}">✕</button></div>`).join('') || '<div class="empty">None active</div>'}</div>
    <div>${avail.map(p => `<div class="feeditem"><span class="av" style="width:36px;height:36px;border-radius:50%;background:#7c5cff33;display:flex;align-items:center;justify-content:center">${esc((p.name || '?').slice(0, 1))}</span><span class="sp"><b>${esc(p.name)}</b><br><small class="mute">${esc(p.sub)}</small></span><button class="ib" data-addf="${esc(PKEY(p.kind, p.id))}">＋</button></div>`).join('') || '<div class="empty">All plugins are active</div>'}</div></div>`;
    host.querySelectorAll('[data-mv]').forEach(b => b.onclick = guard(async () => { const [i, d] = b.dataset.mv.split(',').map(Number); const arr = (S.settings.feedOrder && S.settings.feedOrder.length ? [...S.settings.feedOrder] : orderedFeed().map(f => f.key)); const k = arr[i]; arr.splice(i, 1); arr.splice(Math.max(0, Math.min(arr.length, i + d)), 0, k); await api('settings:set', { feedOrder: arr }); await refresh(); render(); }));
    host.querySelectorAll('[data-rmf]').forEach(b => b.onclick = guard(async () => { const off2 = [...((S.settings && S.settings.feedOff) || []), b.dataset.rmf]; await api('settings:set', { feedOff: off2 }); await refresh(); render(); }));
    host.querySelectorAll('[data-addf]').forEach(b => b.onclick = guard(async () => { const off2 = ((S.settings && S.settings.feedOff) || []).filter(k => k !== b.dataset.addf); await api('settings:set', { feedOff: off2 }); await refresh(); render(); }));
  };
  modal.innerHTML = '<div class="sheet" style="width:min(760px,94vw)"></div>';
  render();
}

function viewSearch() {
  $('#view').innerHTML = '<h1>Search</h1><input class="in" id="q" placeholder="Search movies, series, anime across all sources…" autofocus><div id="res"></div>';
  let tmr; $('#q').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => runSearch(e.target.value.trim()), 350); };
}
const runSearch = guard(async (q) => {
  const res = $('#res'); if (!q) return res.innerHTML = ''; res.innerHTML = '<div class="empty">Searching…</div>'; let html = '';
  const jobs = [];
  for (const a of S.addons) for (const c of (a.manifest.catalogs || []).filter(c => (c.extra || []).some(e => e.name === 'search')))
    jobs.push(api('stremio:catalog', a.base, c.type, c.id, 'search=' + encodeURIComponent(q)).then(j => ({ title: `${a.manifest.name} · ${c.type}`, items: (j.metas || []).map(m => ({ ...m, base: a.base })) })));
  for (const n of tickedCs()) jobs.push(api('cs:search', n, q).then(items => ({ title: `${n} (CloudStream)`, items })));
  for (const n of tickedHk()) jobs.push(api('hk:search', n, q).then(items => ({ title: `${n} (Hikari)`, items })));
  for (const s of S.scrapers) jobs.push(api('hikari:search', s.name, q).then(items => ({ title: `${s.name} (scraper)`, items })));
  for (const p of await Promise.allSettled(jobs)) if (p.status === 'fulfilled' && p.value.items.length) html += `<h2>${esc(p.value.title)}</h2><div class="grid">${p.value.items.map(card).join('')}</div>`;
  res.innerHTML = html || '<div class="empty">No results.</div>'; bindCards(res);
});

// ---------- detail & streams ----------
function scopeButtons(meta, id, title, originName, engineCount) {
  const box = $('#streams');
  box.innerHTML = `<div class="empty" style="padding:14px">Servers from:</div><div class="scopebox"><button class="btn" id="sc-this">This extension<small style="display:block;font-weight:400">${esc(originName)}</small></button><button class="btn ghost" id="sc-all">All installed<small style="display:block;font-weight:400">${engineCount} providers</small></button></div>`;
  $('#sc-this').onclick = () => loadStreams(meta, id, title, 'this');
  $('#sc-all').onclick = () => loadStreams(meta, id, title, 'all');
}

async function openDetail(m) {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  modal.innerHTML = '<div class="sheet dsheet"><div class="empty">Loading…</div></div>';
  try {
    let meta = m, eps = [];
    const isCS = !!(m.src && m.src.startsWith('cs:')), isHK = !!(m.src && m.src.startsWith('hk:'));
    const prov = isCS ? m.src.slice(3) : isHK ? m.src.slice(3) : null;
    if (isCS) { const d = await api('cs:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
    else if (isHK) { const d = await api('hk:details', prov, m.id); meta = { ...m, ...d.meta }; eps = (d.eps || []).map(e => ({ ...e, pid: prov })); }
    else if (m.src) eps = await api('hikari:episodes', m.src, m.id);
    else { const j = await api('stremio:meta', m.base, m.type, m.id); meta = { ...m, ...j.meta }; eps = (meta.videos || []).filter(v => v.season !== 0).map(v => ({ id: v.id, title: `S${v.season}E${v.episode}${v.title || v.name ? ' · ' + (v.title || v.name) : ''}` })); }
    // TMDB enrichment (built-in key, no user key needed)
    let tinfo = null, cast = [], studios = [], stills = {};
    try { tinfo = await api('tmdb:find', meta.name, meta.type === 'movie' ? 'movie' : 'series', meta.year); } catch {}
    if (tinfo) {
      if (!meta.poster || !meta.backdrop) meta = { ...meta, poster: meta.poster || tinfo.poster, backdrop: meta.backdrop || tinfo.backdrop };
      try { const c = await api('tmdb:credits', tinfo.id, meta.type === 'movie' ? 'movie' : 'series'); cast = c.cast || []; studios = c.studios || []; } catch {}
      if (meta.type !== 'movie' && eps.length) {
        let sn = 1; const first = eps[0].id || '';
        const hm = String(first).match(/^(\d+):\d+:/); if (hm) sn = +hm[1];
        else { const sm = String(eps[0].title || '').match(/S(\d+)/i); if (sm) sn = +sm[1]; }
        try { for (const e of await api('tmdb:season', tinfo.id, sn)) stills[e.n] = e; } catch {}
      }
    }
    const stillFor = (e, i) => e.image || (stills[i + 1] && stills[i + 1].still) || meta.backdrop || meta.poster || '';
    const isSeries = meta.type !== 'movie' && eps.length > 1;
    const sheet = $('.sheet');
    sheet.innerHTML = `<div class="dhero" style="background-image:url('${esc(meta.backdrop || meta.poster || '')}')"><button class="dbback" id="dback">←</button>
      <div class="dinfo"><span class="tag">${esc(isCS ? 'CloudStream · ' + prov : isHK ? 'Hikari · ' + prov : meta.src || 'Stremio')}</span>
      <h1>${esc(meta.name)}</h1>
      <div class="dmeta">${[meta.year || meta.releaseInfo, meta.type === 'movie' ? 'Movie' : 'TV Series', meta.runtime, tinfo && tinfo.rating ? 'TMDB ' + Number(tinfo.rating).toFixed(1) : null, meta.imdbRating && '★ ' + meta.imdbRating].filter(Boolean).join(' &nbsp;·&nbsp; ')} ${(meta.genres || []).map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div>
      <p class="d">${esc(meta.description || meta.overview || '')}</p>
      <div class="drow"><button class="btn" id="watch">▶ ${isSeries ? 'Play S1 E1' : 'Find streams'}</button></div></div></div>
      <div class="dbody">${isSeries ? `<div class="eprow"><input class="in" id="epq" placeholder="Find episode by number or name…"><button class="btn ghost" id="epsort">Sort ↓</button></div><div class="eps epgrid" id="epgrid"></div>` : ''}
      <div id="streams" style="margin-top:18px"></div>
      ${cast.length ? `<h2>Cast &amp; Crew</h2><div class="castrow">${cast.map(c => `<div class="castcard"><div class="cp" style="background-image:url('${esc(c.photo || '')}')"></div><b>${esc(c.name)}</b><small>${esc(c.character || '')}</small></div>`).join('')}</div>` : ''}
      ${studios.length ? `<h2>Production studios</h2><div class="studios">${studios.map(s => s.logo ? `<img src="${esc(s.logo)}" title="${esc(s.name)}" alt="">` : `<span class="tag">${esc(s.name)}</span>`).join('')}</div>` : ''}</div>`;
    $('#dback').onclick = () => modal.hidden = true;
    const renderEps = (list) => {
      $('#epgrid').innerHTML = list.map((e, i) => `<button class="epcard" data-i="${eps.indexOf(e)}"><div class="epimg">${stillFor(e, eps.indexOf(e)) ? `<img src="${esc(stillFor(e, eps.indexOf(e)))}" loading="lazy" alt="">` : ''}<span class="epnum">${eps.indexOf(e) + 1}</span></div><div class="ept"><b>${esc((e.title || '').split('·')[0].trim() || ('Episode ' + (eps.indexOf(e) + 1)))}</b><span>${esc(e.title || '')}</span></div></button>`).join('');
      $('#epgrid').querySelectorAll('.epcard').forEach(b => b.onclick = () => loadStreams(meta, eps[+b.dataset.i].id, eps[+b.dataset.i].title));
    };
    if (isSeries) {
      let desc = false, q = '';
      const applyEps = () => { let list = eps.filter(e => !q || (e.title || '').toLowerCase().includes(q) || String(eps.indexOf(e) + 1) === q); if (desc) list = [...list].reverse(); renderEps(list); };
      $('#epq').oninput = (e) => { q = e.target.value.trim().toLowerCase(); applyEps(); };
      $('#epsort').onclick = (e) => { desc = !desc; e.target.textContent = desc ? 'Sort ↑' : 'Sort ↓'; applyEps(); };
      applyEps();
      $('#watch').onclick = () => loadStreams(meta, eps[0].id, eps[0].title);
    } else {
      $('#watch').onclick = () => loadStreams(meta, meta.type === 'movie' && isHK ? null : m.id, meta.name);
    }
  } catch (e) { $('.sheet').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function loadStreams(meta, id, title, scope) {
  const box = $('#streams'); if (!box) return; box.innerHTML = '<div class="empty">Asking every source…</div>';
  const type = meta.type === 'movie' ? 'movie' : 'series';
  const isCS = !!(meta.src && meta.src.startsWith('cs:')), isHK = !!(meta.src && meta.src.startsWith('hk:'));
  const prov = isCS ? meta.src.slice(3) : isHK ? meta.src.slice(3) : null;
  if ((isCS || isHK) && !scope) {
    const n = (isCS ? tickedCs() : tickedHk()).length;
    if (n > 1) return scopeButtons(meta, id, title, prov, n);
    scope = 'this';
  }
  const all = [], add = (p) => p.then(r => all.push(...r)).catch(() => {});
  const jobs = [];
  if (isCS) {
    const list = scope === 'all' ? tickedCs() : [prov];
    for (const n of list) jobs.push(add(api('cs:links', n, id)));
  } else if (isHK) {
    const list = scope === 'all' ? tickedHk() : [prov];
    for (const n of list) jobs.push(add(api('hk:streams', n, meta.id, id)));
  } else if (meta.src) jobs.push(add(api('hikari:streams', meta.src, id)));
  else { jobs.push(add(api('stremio:streams', type, id))); if (S.nuvio.some(r => r.scrapers.some(s => s.installed))) jobs.push(add(api('nuvio:streams', type, id))); }
  await Promise.all(jobs);
  const errs = all.filter(s => s.error), good = all.filter(s => !s.error);
  box.innerHTML = (good.map((s, i) => `<div class="stream" data-i="${i}"><div class="t"><b>${esc(s.source || '')}</b>\n${esc(s.title || s.name || s.description || s.url || s.infoHash)}</div>${s.url ? '<span class="tag">play</span>' : s.infoHash ? '<span class="tag warn">torrent</span>' : s.externalUrl ? '<span class="tag">open</span>' : ''}</div>`).join('') || '<div class="empty">No streams found.</div>') + errs.map(e => `<div class="mute">⚠ ${esc(e.error)}</div>`).join('');
  box.querySelectorAll('.stream').forEach(el => el.onclick = () => play(good[+el.dataset.i], title, meta.poster || meta.backdrop));
}

// ---------- player ----------
const vid = $('#vid'); let hls = null, hideT;
function ploadShow(poster, title, sub) {
  $('#pload').hidden = false;
  if (poster) $('#plimg').src = poster; else $('#plimg').removeAttribute('src');
  $('#pltitle').textContent = title || ''; $('#plsub').textContent = sub || 'Loading…';
}
function ploadHide() { $('#pload').hidden = true; }
async function play(s, title, poster) {
  if (s.externalUrl) return api('open:external', s.externalUrl);
  if (!s.url) return toast(s.infoHash ? 'Torrent streams need a torrent engine (not included in this build)' : 'Stream has no playable URL');
  const hdr = s.headers || (s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request);
  if (hdr) await api('player:headers', s.url, hdr);
  $('#modal').hidden = true; $('#player').hidden = false; $('#ptitle').textContent = title || '';
  api('player:state', true).catch(() => {});
  ploadShow(poster, title);
  if (hls) { hls.destroy(); hls = null; }
  if (/\.m3u8|m3u8/i.test(s.url) && Hls.isSupported()) { hls = new Hls({ maxLogLevel: 60 }); hls.loadSource(s.url); hls.attachMedia(vid); hls.on(Hls.Events.ERROR, (_, d) => d.fatal && toast('Playback error: ' + d.details)); }
  else vid.src = s.url;
  vid.onerror = () => { toast('Cannot play this stream (codec or host blocked)'); };
  const sel = $('#psub'); sel.innerHTML = '<option value="-1">Subtitles off</option>';
  vid.querySelectorAll('track').forEach(t => t.remove());
  (s.subtitles || []).forEach((t, i) => { const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = t.lang || 'Sub ' + (i + 1); tr.src = t.url; tr.default = false; vid.appendChild(tr); sel.add(new Option(tr.label, i)); });
  vid.play().catch(() => {});
}
vid.onplaying = ploadHide;
vid.onwaiting = () => { if (!vid.ended) ploadShow($('#plimg').src || null, $('#pltitle').textContent, 'Buffering…'); };
let closePlayer = () => { vid.pause(); vid.removeAttribute('src'); vid.load(); if (hls) { hls.destroy(); hls = null; } $('#player').hidden = true; ploadHide(); api('player:state', false).catch(() => {}); if (document.fullscreenElement) document.exitFullscreen(); };
const fmt = (t) => isFinite(t) ? `${Math.floor(t / 3600) ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60).padStart(2, '0'))}` : '0:00';
$('#pback').onclick = () => closePlayer(); $('#pplay').onclick = () => vid.paused ? vid.play() : vid.pause();
$('#pm').onclick = () => vid.muted = !vid.muted; $('#vol').oninput = (e) => vid.volume = e.target.value;
$('#pfs').onclick = () => document.fullscreenElement ? document.exitFullscreen() : $('#player').requestFullscreen();
$('#pspeed').onchange = (e) => vid.playbackRate = +e.target.value;
$('#psub').onchange = (e) => [...vid.textTracks].forEach((t, i) => t.mode = i === +e.target.value ? 'showing' : 'disabled');
$('#seek').oninput = (e) => vid.currentTime = vid.duration * e.target.value / 1000;
vid.ontimeupdate = () => { $('#seek').value = vid.duration ? vid.currentTime / vid.duration * 1000 : 0; $('#ptime').textContent = `${fmt(vid.currentTime)} / ${fmt(vid.duration)}`; };
vid.onplay = vid.onpause = () => $('#pplay').textContent = vid.paused ? '⏵' : '⏸'; vid.onclick = () => $('#pplay').click(); vid.ondblclick = () => $('#pfs').click();
$('#player').onmousemove = () => { $('#pui').classList.remove('hide'); clearTimeout(hideT); hideT = setTimeout(() => !vid.paused && $('#pui').classList.add('hide'), 2500); };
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
const repoCard = (name, sub, count, badge, url) => `<div class="repocard"><h3>${esc(name)}</h3><div class="rn">${esc(sub || '')}</div><div class="rrow"><span class="tag">${esc(count)}</span>${badge ? `<span class="tag">${esc(badge)}</span>` : ''}<span class="sp"></span><button class="btn sm" data-open="${esc(url)}">Open</button><button class="btn ghost sm" data-rmrepo="${esc(url)}">Remove</button></div></div>`;
async function viewExt() {
  await refresh(); const v = $('#view');
  const tabs = [['hikari', 'Hikari repo'], ['cs', 'CloudStream repo'], ['nuvio', 'Nuvio'], ['stremio', 'Stremio'], ['scraper', 'Universal scraper']];
  v.innerHTML = `<h1>Extensions</h1><div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${extTab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="extbody"></div>`;
  v.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { extTab = b.dataset.tab; extOpen = null; views.ext(); });
  const body = $('#extbody');
  const bindAdds = () => {
    const adds = { 'x-st': 'stremio:add', 'x-nu': 'nuvio:add', 'x-hi': 'hk:add', 'x-cs': 'cs3:add' };
    body.querySelectorAll('[data-add]').forEach(b => b.onclick = guard(async () => { const val = $('#' + b.dataset.add).value.trim(); if (!val) return; b.textContent = '…'; await api(adds[b.dataset.add], val); toast('Added'); views.ext(); }));
  };
  if (extTab === 'hikari') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-hi', 'Hikari repo', 'https://github.com/owner/repo  or  …/repo-desktop.json', 'Add repo', 'Official .jar extensions for Hikari Desktop.')}
      <div class="repogrid">${(S.hikari || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, 'HIKARI', r.url)).join('') || '<div class="empty">No repos yet.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'hikari', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.hikari || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      <div class="extgrid">${r.plugins.map(p => `<div class="extcard"><span class="av">${esc((p.name || '?').slice(0, 1))}</span><div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc((p.tvTypes || []).join(' · '))}</div></div><button class="btn sm ${p.installed ? 'ghost' : ''}" data-hi="${p.installed ? 'hk:uninstall' : 'hk:install'}" data-r="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      body.querySelectorAll('[data-hi]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; try { await api(b.dataset.hi, b.dataset.r, b.dataset.n); } finally { await refresh(); views.ext(); } }));
    }
  } else if (extTab === 'cs') {
    if (!extOpen) {
      body.innerHTML = `${addBox('x-cs', 'CloudStream repo', 'https://raw.githubusercontent.com/…/repo.json', 'Add repo', 'Browse and download .cs3 plugins.')}
      <div class="repogrid">${(S.cs3 || []).map(r => repoCard(r.name, r.url, `${r.plugins.length} plugins`, 'CLOUDSTREAM', r.url)).join('') || '<div class="empty">No repos yet.</div>'}</div>`;
      bindAdds();
      body.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { extOpen = b.dataset.open; views.ext(); });
      body.querySelectorAll('[data-rmrepo]').forEach(b => b.onclick = guard(async () => { await api('remove', 'cs3', b.dataset.rmrepo); views.ext(); }));
    } else {
      const r = (S.cs3 || []).find(x => x.url === extOpen);
      if (!r) { extOpen = null; return views.ext(); }
      body.innerHTML = `<button class="btn ghost sm" id="backrepo">← All repos</button><h2>${esc(r.name)}</h2>
      <div class="extgrid">${r.plugins.map(p => `<div class="extcard"><span class="av">${esc((p.name || '?').slice(0, 1))}</span><div class="sp"><div class="en">${esc(p.name)} <span class="tag">v${esc(p.version || '?')}</span></div><div class="em">${esc(p.description || '')}</div></div><button class="btn sm ${p.installed ? 'ghost' : ''}" data-cs="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Downloaded' : 'Download'}</button></div>`).join('')}</div>`;
      $('#backrepo').onclick = () => { extOpen = null; views.ext(); };
      body.querySelectorAll('[data-cs]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api('cs3:install', b.dataset.cs, b.dataset.n); views.ext(); }));
    }
  } else if (extTab === 'nuvio') {
    body.innerHTML = `${addBox('x-nu', 'Nuvio scraper repos', 'https://github.com/owner/repo', 'Add repo', 'Repo with a manifest.json listing JS scrapers. TMDB key is built in.')}
    ${(S.nuvio || []).map(r => `<div class="box"><div class="flex"><b class="sp">${esc(r.name)}</b><button class="btn ghost sm" data-rm="nuvio" data-k="${esc(r.base)}">Remove repo</button></div>${r.scrapers.map(s => `<div class="item"><span class="sp">${esc(s.name || s.id)} ${(s.supportedTypes || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>${s.hasSettings ? `<button class="btn ghost sm" data-nucfg="${esc(s.id)}" data-b="${esc(r.base)}">Configure</button>` : ''}<button class="btn sm ${s.installed ? 'ghost' : ''}" data-nu="${s.installed ? 'nuvio:uninstall' : 'nuvio:install'}" data-b="${esc(r.base)}" data-id="${esc(s.id)}">${s.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`).join('') || '<div class="empty">No repos yet.</div>'}`;
    bindAdds();
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
    body.querySelectorAll('[data-nu]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api(b.dataset.nu, b.dataset.b, b.dataset.id); views.ext(); }));
    body.querySelectorAll('[data-nucfg]').forEach(b => b.onclick = guard(async () => { const current = await api('nuvio:settings:get', b.dataset.b, b.dataset.nucfg); const value = prompt('Provider settings (JSON object)', JSON.stringify(current || {}, null, 2)); if (value == null) return; await api('nuvio:settings:set', b.dataset.b, b.dataset.nucfg, value); toast('Provider settings saved'); }));
  } else if (extTab === 'stremio') {
    body.innerHTML = `${addBox('x-st', 'Stremio addons', 'https://addon.example/manifest.json', 'Add', 'Any addon URL that serves manifest.json (stremio:// links work too).')}
    <div class="box">${S.addons.map(a => `<div class="item"><b>${esc(a.manifest.name)}</b><span class="tag">v${esc(a.manifest.version)}</span><span class="mute sp">${esc((a.manifest.resources || []).map(r => r.name || r).join(', '))}</span><button class="btn ghost sm" data-rm="addon" data-k="${esc(a.base)}">Remove</button></div>`).join('')}</div>`;
    bindAdds();
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
  } else {
    body.innerHTML = `${addBox('x-hi2', 'Hikari universal scrapers', '{ "name": "MySite", "baseUrl": "https://…", "search": {…} }', 'Add scraper', 'Paste a JSON config (HTML selector mode or JSON-API mode).', true)}
    <div class="box">${S.scrapers.map(s => `<div class="item"><b class="sp">${esc(s.name)}</b><span class="tag">${s.api ? 'JSON-API' : 'HTML'}</span><button class="btn ghost sm" data-rm="scraper" data-k="${esc(s.name)}">Remove</button></div>`).join('') || '<span class="mute">None added.</span>'}</div>`;
    body.querySelector('[data-add]').onclick = guard(async () => { const val = $('#x-hi2').value.trim(); if (!val) return; await api('hikari:add', val); toast('Added'); views.ext(); });
    body.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
  }
}

async function viewSettings() {
  await refresh(); $('#view').innerHTML = `<h1>Settings</h1><div class="box"><b>TMDB API key</b><p class="mute" style="margin:4px 0 10px">A built-in key is included so art, ratings, cast and episode stills work out of the box. Paste your own TMDB v3 key to override it.</p><div class="flex"><input class="in" id="tk" value="${esc(S.settings.tmdbKey)}" placeholder="TMDB v3 API key (optional — built-in key used if blank)"><button class="btn" id="tks">Save</button></div></div>
  <div class="box"><b>Shortcuts</b><p class="mute">Space/K play · I stats · P PiP · V subtitles · ←/→ ±3s · J/L ±10s · Shift+←/→ ±1s · ↑/↓ volume · M mute · F fullscreen · Esc close player</p></div>`;
  $('#tks').onclick = guard(async () => { await api('settings:set', { tmdbKey: $('#tk').value.trim() }); toast('Saved'); });
}

const views = { home: viewHome, search: viewSearch, ext: viewExt, settings: viewSettings };
const go = guard(async (t) => { tab = t; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); await refresh(); await views[t](); });
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
go('home');
