const $ = (s, r = document) => r.querySelector(s), api = window.lumen.call;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = null, tab = 'home';
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.className = 'show'; clearTimeout(toast.t); toast.t = setTimeout(() => t.className = '', 3200); };
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message); } };
const refresh = async () => { S = await api('store:get'); };

const card = (m) => `<div class="card" data-m='${esc(JSON.stringify({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: m.base, src: m.src }))}'><div class="img" style="background-image:url('${esc(m.poster || '')}')"></div><p>${esc(m.name)}</p><small>${esc(m.releaseInfo || m.year || m.src || '')}</small></div>`;
const bindCards = (root) => root.querySelectorAll('.card').forEach(c => c.onclick = () => openDetail(JSON.parse(c.dataset.m)));

async function viewHome() {
  const v = $('#view'); v.innerHTML = '<h1>Discover</h1><div id="rows"><div class="empty">Loading…</div></div>';
  const rows = $('#rows'); let html = '';
  for (const a of S.addons) for (const c of (a.manifest.catalogs || []).filter(c => !(c.extra || []).some(e => e.isRequired)).slice(0, 4)) {
    try { const j = await api('stremio:catalog', a.base, c.type, c.id); if (!(j.metas || []).length) continue;
      html += `<h2>${esc(c.name || c.id)} <span class="mute">· ${esc(a.manifest.name)} ${esc(c.type)}</span></h2><div class="row">${j.metas.slice(0, 30).map(m => card({ ...m, base: a.base })).join('')}</div>`; rows.innerHTML = html; bindCards(rows); } catch {}
  }
  if (!html) rows.innerHTML = '<div class="empty">No catalogs yet. Add a Stremio addon in Extensions.</div>';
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
  for (const n of (typeof csActive === 'function' ? csActive() : [])) jobs.push(api('cs:search', n, q).then(items => ({ title: `${n} (CloudStream)`, items })));
  for (const n of (typeof hkActive === 'function' ? hkActive() : [])) jobs.push(api('hk:search', n, q).then(items => ({ title: `${n} (Hikari)`, items })));
  for (const s of S.scrapers) jobs.push(api('hikari:search', s.name, q).then(items => ({ title: `${s.name} (scraper)`, items })));
  for (const p of await Promise.allSettled(jobs)) if (p.status === 'fulfilled' && p.value.items.length) html += `<h2>${esc(p.value.title)}</h2><div class="grid">${p.value.items.map(card).join('')}</div>`;
  res.innerHTML = html || '<div class="empty">No results.</div>'; bindCards(res);
});

// ---- Detail & streams ----
async function openDetail(m) {
  const modal = $('#modal'); modal.hidden = false; modal.onclick = (e) => { if (e.target === modal) modal.hidden = true; };
  modal.innerHTML = '<div class="sheet"><div class="empty">Loading…</div></div>';
  try {
    let meta = m, eps = [];
    if (m.src && m.src.startsWith('cs:')) { const d = await api('cs:details', m.src.slice(3), m.id); meta = { ...m, ...d.meta }; eps = d.eps; }
    else if (m.src && m.src.startsWith('hk:')) { const d = await api('hk:details', m.src.slice(3), m.id); meta = { ...m, ...d.meta }; eps = d.eps; }
    else if (m.src) eps = await api('hikari:episodes', m.src, m.id);
    else { const j = await api('stremio:meta', m.base, m.type, m.id); meta = { ...m, ...j.meta }; eps = (meta.videos || []).filter(v => v.season !== 0).map(v => ({ id: v.id, title: `S${v.season}E${v.episode}${v.title || v.name ? ' · ' + (v.title || v.name) : ''}` })); }
    const isSeries = eps.length > 1;
    $('.sheet').innerHTML = `<div class="hero"><div class="img" style="background-image:url('${esc(meta.poster || '')}')"></div><div style="flex:1"><h1>${esc(meta.name)}</h1>
      <div>${[meta.year || meta.releaseInfo, meta.runtime, meta.imdbRating && '★ ' + meta.imdbRating].filter(Boolean).map(x => `<span class="tag">${esc(x)}</span>`).join('')}${(meta.genres || []).map(g => `<span class="tag">${esc(g)}</span>`).join('')}</div>
      <p class="d">${esc(meta.description || '')}</p>
      ${isSeries ? `<h2>Episodes</h2><div class="eps">${eps.map((e, i) => `<button data-i="${i}">${esc(e.title)}</button>`).join('')}</div>` : '<button class="btn" id="watch">▶ Find streams</button>'}
      <div id="streams" style="margin-top:18px"></div></div></div>`;
    const go = (id, title) => loadStreams(meta, id, title);
    if (isSeries) document.querySelectorAll('.eps button').forEach(b => b.onclick = () => go(eps[+b.dataset.i].id, eps[+b.dataset.i].title));
    else $('#watch').onclick = () => go(eps[0]?.id || meta.id, meta.name);
  } catch (e) { $('.sheet').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function loadStreams(meta, id, title) {
  const box = $('#streams'); box.innerHTML = '<div class="empty">Asking every source…</div>';
  const type = meta.type === 'movie' ? 'movie' : 'series', all = [];
  const add = (p) => p.then(r => all.push(...r)).catch(() => {});
  const jobs = [];
  if (meta.src && meta.src.startsWith('cs:')) jobs.push(add(api('cs:links', meta.src.slice(3), id)));
  else if (meta.src && meta.src.startsWith('hk:')) jobs.push(add(api('hk:streams', meta.src.slice(3), meta.id, id)));
  else if (meta.src) jobs.push(add(api('hikari:streams', meta.src, id)));
  else { jobs.push(add(api('stremio:streams', type, id))); if (S.nuvio.some(r => r.scrapers.some(s => s.installed))) jobs.push(add(api('nuvio:streams', type, id))); }
  await Promise.all(jobs);
  const errs = all.filter(s => s.error), good = all.filter(s => !s.error);
  box.innerHTML = (good.map((s, i) => `<div class="stream" data-i="${i}"><div class="t"><b>${esc(s.source || '')}</b>\n${esc(s.title || s.name || s.description || s.url || s.infoHash)}</div>${s.url ? '<span class="tag">play</span>' : s.infoHash ? '<span class="tag warn">torrent</span>' : s.externalUrl ? '<span class="tag">open</span>' : ''}</div>`).join('') || '<div class="empty">No streams found.</div>') + errs.map(e => `<div class="mute">⚠ ${esc(e.error)}</div>`).join('');
  box.querySelectorAll('.stream').forEach(el => el.onclick = () => play(good[+el.dataset.i], title));
}

// ---- Player ----
const vid = $('#vid'); let hls = null, hideT;
async function play(s, title) {
  if (s.externalUrl) return api('open:external', s.externalUrl);
  if (!s.url) return toast(s.infoHash ? 'Torrent streams need a torrent engine (not included in this build)' : 'Stream has no playable URL');
  const hdr = s.headers || (s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request);
  if (hdr) await api('player:headers', s.url, hdr);
  $('#modal').hidden = true; $('#player').hidden = false; $('#ptitle').textContent = title || '';
  if (hls) { hls.destroy(); hls = null; }
  if (/\.m3u8|m3u8/i.test(s.url) && Hls.isSupported()) { hls = new Hls({ maxBufferLength: 60 }); hls.loadSource(s.url); hls.attachMedia(vid); hls.on(Hls.Events.ERROR, (_, d) => d.fatal && toast('Playback error: ' + d.details)); }
  else vid.src = s.url;
  vid.onerror = () => toast('Cannot play this stream (codec or host blocked)');
  const sel = $('#psub'); sel.innerHTML = '<option value="-1">Subtitles off</option>';
  vid.querySelectorAll('track').forEach(t => t.remove());
  (s.subtitles || []).forEach((t, i) => { const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = t.lang || 'Sub ' + (i + 1); tr.src = t.url; tr.default = false; vid.appendChild(tr); sel.add(new Option(tr.label, i)); });
  vid.play().catch(() => {});
}
let closePlayer = () => { vid.pause(); vid.removeAttribute('src'); vid.load(); if (hls) { hls.destroy(); hls = null; } $('#player').hidden = true; if (document.fullscreenElement) document.exitFullscreen(); };
const fmt = (t) => isFinite(t) ? `${Math.floor(t / 3600) ? Math.floor(t / 3600) + ':' : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}` : '0:00';
$('#pback').onclick = closePlayer; $('#pplay').onclick = () => vid.paused ? vid.play() : vid.pause();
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
  const map = { ' ': () => $('#pplay').click(), k: () => $('#pplay').click(), arrowleft: () => seek(e.shiftKey ? -1 : -3), arrowright: () => seek(e.shiftKey ? 1 : 3), j: () => seek(-10), l: () => seek(10), arrowup: () => vid.volume = Math.min(1, vid.volume + .1), arrowdown: () => vid.volume = Math.max(0, vid.volume - .1), m: () => vid.muted = !vid.muted, f: () => $('#pfs').click(), escape: closePlayer };
  if (map[k]) { e.preventDefault(); map[k](); }
});

// ---- Extensions & settings ----
const addBox = (id, title, ph, btn, hint, area) => `<div class="box"><b>${title}</b><p class="mute" style="margin:4px 0 10px">${hint}</p><div class="flex">${area ? `<textarea class="in" id="${id}" rows="4" placeholder='${ph}'></textarea>` : `<input class="in" id="${id}" placeholder="${ph}">`}<button class="btn" data-add="${id}">${btn}</button></div></div>`;
async function viewExt() {
  await refresh(); const v = $('#view');
  v.innerHTML = `<h1>Extensions</h1>
  ${addBox('x-st', 'Stremio addons', 'https://addon.example/manifest.json', 'Add', 'Any addon URL that serves manifest.json (stremio:// links work too).')}
  <div class="box">${S.addons.map(a => `<div class="item"><b>${esc(a.manifest.name)}</b><span class="tag">v${esc(a.manifest.version)}</span><span class="mute sp">${esc((a.manifest.resources || []).map(r => r.name || r).join(', '))}</span><button class="btn ghost sm" data-rm="addon" data-k="${esc(a.base)}">Remove</button></div>`).join('')}</div>
  ${addBox('x-nu', 'Nuvio scraper repos', 'https://github.com/owner/repo', 'Add repo', 'Repo with a manifest.json listing JS scrapers. Needs a TMDB key in Settings.')}
  ${S.nuvio.map(r => `<div class="box"><div class="flex"><b class="sp">${esc(r.name)}</b><button class="btn ghost sm" data-rm="nuvio" data-k="${esc(r.base)}">Remove repo</button></div>${r.scrapers.map(s => `<div class="item"><span class="sp">${esc(s.name || s.id)} ${(s.supportedTypes || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</span>${s.hasSettings ? `<button class="btn ghost sm" data-nucfg="${esc(s.id)}" data-b="${esc(r.base)}">Configure</button>` : ''}<button class="btn sm ${s.installed ? 'ghost' : ''}" data-nu="${s.installed ? 'nuvio:uninstall' : 'nuvio:install'}" data-b="${esc(r.base)}" data-id="${esc(s.id)}">${s.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`).join('')}
  ${addBox('x-hi', 'Hikari universal scrapers', '{ "name": "MySite", "baseUrl": "https://…", "search": {…} }', 'Add scraper', 'Paste a JSON config (HTML selector mode or JSON-API mode).', true)}
  <div class="box">${S.scrapers.map(s => `<div class="item"><b class="sp">${esc(s.name)}</b><span class="tag">${s.api ? 'JSON-API' : 'HTML'}</span><button class="btn ghost sm" data-rm="scraper" data-k="${esc(s.name)}">Remove</button></div>`).join('') || '<span class="mute">None added.</span>'}</div>
  ${addBox('x-cs', 'CloudStream repos', 'https://raw.githubusercontent.com/…/repo.json', 'Add repo', 'Browse and download .cs3 plugins. Running .cs3 (Android DEX code) needs a JVM/Android bridge that this build does not include.')}
  ${S.cs3.map(r => `<div class="box"><div class="flex"><b class="sp">${esc(r.name)}</b><span class="tag warn">download only</span><button class="btn ghost sm" data-rm="cs3" data-k="${esc(r.url)}">Remove</button></div>${r.plugins.map(p => `<div class="item"><span class="sp">${esc(p.name)} <span class="mute">v${esc(p.version)}</span></span><button class="btn sm ${p.installed ? 'ghost' : ''}" data-cs="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Downloaded' : 'Download'}</button></div>`).join('')}</div>`).join('')}`;
  const adds = { 'x-st': 'stremio:add', 'x-nu': 'nuvio:add', 'x-hi': 'hikari:add', 'x-cs': 'cs3:add' };
  v.querySelectorAll('[data-add]').forEach(b => b.onclick = guard(async () => { const val = $('#' + b.dataset.add).value.trim(); if (!val) return; b.textContent = '…'; await api(adds[b.dataset.add], val); toast('Added'); views.ext(); }));
  v.querySelectorAll('[data-rm]').forEach(b => b.onclick = guard(async () => { await api('remove', b.dataset.rm, b.dataset.k); views.ext(); }));
  v.querySelectorAll('[data-nu]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api(b.dataset.nu, b.dataset.b, b.dataset.id); views.ext(); }));
  v.querySelectorAll('[data-nucfg]').forEach(b => b.onclick = guard(async () => { const current = await api('nuvio:settings:get', b.dataset.b, b.dataset.nucfg); const value = prompt('Provider settings (JSON object)', JSON.stringify(current || {}, null, 2)); if (value == null) return; await api('nuvio:settings:set', b.dataset.b, b.dataset.nucfg, value); toast('Provider settings saved'); }));
  v.querySelectorAll('[data-cs]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; await api('cs3:install', b.dataset.cs, b.dataset.n); views.ext(); }));
}
async function viewSettings() {
  await refresh(); $('#view').innerHTML = `<h1>Settings</h1><div class="box"><b>TMDB API key</b><p class="mute" style="margin:4px 0 10px">Used to convert IMDb ids to TMDB ids for Nuvio scrapers.</p><div class="flex"><input class="in" id="tk" value="${esc(S.settings.tmdbKey)}" placeholder="TMDB v3 API key"><button class="btn" id="tks">Save</button></div></div>
  <div class="box"><b>Shortcuts</b><p class="mute">Space/K play · I stats · P PiP · V subtitles · ←/→ ±3s · J/L ±10s · Shift+←/→ ±1s · ↑/↓ volume · M mute · F fullscreen · Esc close player</p></div>`;
  $('#tks').onclick = guard(async () => { await api('settings:set', { tmdbKey: $('#tk').value.trim() }); toast('Saved'); });
}

const views = { home: viewHome, search: viewSearch, ext: viewExt, settings: viewSettings };
const go = guard(async (t) => { tab = t; document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t)); await refresh(); await views[t](); });
document.querySelectorAll('#nav button').forEach(b => b.onclick = () => go(b.dataset.tab));
go('home');
