// Next episode, drawers, night mode, seek preview, mini player, mpv (Anime4K/interpolation), filler markers, Discord, watch party, keyboard nav, hero.
const $$ = (s) => [...document.querySelectorAll(s)], pl = $('#player'); let AUTO = false, CUR = null, ws = null, applying = false;
const cfg = () => S.settings || {}, setCfg = async (o) => { S.settings = await api('settings:set', o); };
const visEps = () => $$('.eps button').filter(b => b.style.display !== 'none');
document.addEventListener('click', (e) => { const b = e.target.closest('.eps button'); if (b) CUR = b; }, true);
const _ls = loadStreams; loadStreams = async (...a) => { await _ls(...a); if (AUTO) { AUTO = false; const el = [...document.querySelectorAll('#srvlist .stream, #streams .stream')].find(x => x.querySelector('.tag:not(.warn)')); el ? el.click() : toast('No playable stream for that episode'); } };
const nextEp = () => { const l = visEps(), n = l[l.indexOf(CUR) + 1]; if (!n) return toast('No next episode'); AUTO = true; n.click(); };
vid.addEventListener('ended', () => { if (visEps().length) nextEp(); });

// drawers
const dr = document.createElement('div'); dr.id = 'drawer'; dr.hidden = true; pl.appendChild(dr);
const drawer = (title, els, auto) => { if (!dr.hidden && dr.dataset.k === title) return dr.hidden = true; dr.dataset.k = title; dr.innerHTML = `<h3>${title}</h3>`;
  els.forEach(el => { const b = document.createElement('button'); b.textContent = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 90); b.onclick = () => { dr.hidden = true; AUTO = !!auto; el.click(); }; dr.appendChild(b); }); dr.hidden = false; };

// play wrapper: remember stream, Discord, party
const _p = play; play = async (...a) => { const [s, t] = a; ctx.s = s; ctx.t = t; await _p(...a); api('rpc:set', { details: ctx.meta?.name || t, state: t, image: ctx.meta?.poster }).catch(() => {}); if (!applying) send({ t: 'load', s, title: t }); };
const _c = closePlayer; closePlayer = () => { _c(); pl.classList.remove('mini'); api('rpc:set', null).catch(() => {}); };
$('#pback').onclick = () => closePlayer();

// night mode (dynamic range compression)
let ac, node, nm = false; const night = () => { if (!ac) { ac = new AudioContext(); const src = ac.createMediaElementSource(vid), c = ac.createDynamicsCompressor(), g = ac.createGain(); c.threshold.value = -50; c.knee.value = 40; c.ratio.value = 12; c.attack.value = 0; c.release.value = .25; g.gain.value = 1.6; c.connect(g); g.connect(ac.destination); node = { src, c }; src.connect(ac.destination); }
  nm = !nm; node.src.disconnect(); node.src.connect(nm ? node.c : ac.destination); ac.resume(); toast('Night mode ' + (nm ? 'on' : 'off')); };
add('Night', night);

// seek preview
const pv = document.createElement('video'); pv.muted = true; pv.crossOrigin = 'anonymous'; pv.preload = 'auto';
const cv = document.createElement('canvas'); cv.width = 176; cv.height = 99; cv.style.cssText = 'position:absolute;bottom:58px;display:none;border-radius:8px;border:1px solid #fff5;pointer-events:none;background:#000'; $('.pbot').appendChild(cv); const g2 = cv.getContext('2d');
vid.addEventListener('loadedmetadata', () => { /^blob:|m3u8/i.test(vid.currentSrc) ? pv.removeAttribute('src') : (pv.src = vid.currentSrc); });
let pt = 0, pvTime = 0; pv.onseeked = () => { try { g2.drawImage(pv, 0, 0, 176, 99); } catch {} g2.fillStyle = '#000a'; g2.fillRect(0, 81, 176, 18); g2.fillStyle = '#fff'; g2.font = '12px sans-serif'; g2.fillText(fmt(pvTime), 6, 94); };
$('#seek').onmousemove = (e) => { const r = e.target.getBoundingClientRect(), p = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); pvTime = p * (vid.duration || 0); cv.style.display = 'block'; cv.style.left = Math.min(r.width - 176, Math.max(0, p * r.width - 88)) + 'px';
  if (pv.src && Date.now() - pt > 150) { pt = Date.now(); pv.currentTime = pvTime; } else if (!pv.src) { g2.fillStyle = '#000'; g2.fillRect(0, 0, 176, 99); g2.fillStyle = '#fff'; g2.font = '20px sans-serif'; g2.fillText(fmt(pvTime), 50, 55); } };
$('#seek').onmouseleave = () => cv.style.display = 'none';

// mini player
$('#pmini').onclick = () => { pl.classList.toggle('mini'); $('#pmini').textContent = pl.classList.contains('mini') ? 'Expand' : 'Mini'; };
let drag = null; pl.addEventListener('mousedown', (e) => { if (!pl.classList.contains('mini') || e.target.closest('button')) return; const r = pl.getBoundingClientRect(); drag = { x: e.clientX - r.left, y: e.clientY - r.top }; });
addEventListener('mousemove', (e) => { if (drag) { pl.style.left = e.clientX - drag.x + 'px'; pl.style.top = e.clientY - drag.y + 'px'; pl.style.right = pl.style.bottom = 'auto'; } }); addEventListener('mouseup', () => drag = null);

// mpv with Anime4K + interpolation
add('mpv ▶', guard(async () => { if (!ctx.url) return; const s = ctx.s || {}, h = s.headers || s.behaviorHints?.proxyHeaders?.request || {};
  await api('mpv:play', { url: ctx.url, headers: h, title: ctx.t, pos: vid.currentTime, subs: (s.subtitles || []).map(x => x.url) }); closePlayer(); toast('Opened in mpv'); }));

// filler markers
const _d = openDetail; openDetail = async (m) => { await _d(m); if (m.type === 'movie' || !$$('.eps button').length) return;
  try { const f = await api('filler:get', m.name), hide = cfg().hideFiller; $$('.eps button').forEach(b => { const n = +((b.textContent.match(/E(\d+)/) || [])[1] || (b.textContent.match(/(\d+)/) || [])[1]); const t = f.filler.includes(n) ? 'Filler' : f.mixed.includes(n) ? 'Mixed' : '';
    if (t) { b.insertAdjacentHTML('beforeend', ` <span class="tag warn">${t}</span>`); if (hide && t === 'Filler') b.style.display = 'none'; } }); } catch {} };

// watch party
const send = (o) => { if (ws && ws.readyState === 1 && !applying) ws.send(JSON.stringify(o)); };
const joinParty = (url) => { ws = new WebSocket(url); ws.onopen = () => toast('Watch party connected'); ws.onclose = () => { ws = null; };
  ws.onmessage = async (e) => { const m = JSON.parse(e.data); applying = true; try { if (m.t === 'load') await play(m.s, m.title); else if (m.t === 'play') { vid.currentTime = m.pos; vid.play().catch(() => {}); } else if (m.t === 'pause') { vid.pause(); vid.currentTime = m.pos; } else if (m.t === 'seek') vid.currentTime = m.pos; } finally { setTimeout(() => applying = false, 600); } }; };
vid.addEventListener('play', () => send({ t: 'play', pos: vid.currentTime })); vid.addEventListener('pause', () => send({ t: 'pause', pos: vid.currentTime })); vid.addEventListener('seeked', () => send({ t: 'seek', pos: vid.currentTime }));

// player keys
document.addEventListener('keydown', (e) => { if (pl.hidden || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const k = e.key.toLowerCase();
  const shift = (d) => $$('video').length && [...vid.textTracks].forEach(t => [...(t.cues || [])].forEach(c => { c.startTime += d; c.endTime += d; }));
  if (k === 'n' && e.shiftKey) nextEp(); else if (k === 'e') window.openPlayerEpisodes(); else if (k === 'q') window.openPlayerServers(); else if (k === 'd') night(); else if (k === 'g') { shift(-.1); toast('Subtitle -100ms'); } else if (k === 'h') { shift(.1); toast('Subtitle +100ms'); }
  else if (e.shiftKey && (e.key === '>' || e.key === '<')) { vid.playbackRate = Math.max(.25, Math.min(4, vid.playbackRate + (e.key === '>' ? .25 : -.25))); toast(vid.playbackRate + 'x'); } else if (e.key === '/') vid.playbackRate = 1; });

// settings
const _s = views.settings; views.settings = async () => { await _s(); const c = cfg(), box = document.createElement('div');
  box.innerHTML = `<div class="box"><b>Playback engine (mpv)</b><p class="mute" style="margin:4px 0 10px">Needed for Anime4K and 60fps interpolation. Press "mpv ▶" in the player.</p><div class="flex"><input class="in" id="mp" placeholder="mpv path (blank = mpv on PATH)" value="${esc(c.mpvPath || '')}"><select class="in" id="a4" style="max-width:200px"><option value="off">Anime4K off</option><option value="fast">Anime4K Fast</option><option value="hq">Anime4K HQ</option></select><label class="flex"><input type="checkbox" id="ip" ${c.interp ? 'checked' : ''}> Smooth motion</label></div></div>
  <div class="box"><b>Anime fillers</b><label class="flex" style="margin-top:8px"><input type="checkbox" id="hf" ${c.hideFiller ? 'checked' : ''}> Hide pure filler episodes</label></div>
  <div class="box"><b>Discord Rich Presence</b><div class="flex" style="margin-top:8px"><input class="in" id="dc" placeholder="Discord application client ID" value="${esc(c.discordId || '')}"></div></div>
  <div class="box"><b>Watch party</b><p class="mute" style="margin:4px 0 10px">Host on your network, friends join with your address (internet play needs port 8787 forwarded).</p><div class="flex"><button class="btn" id="ph">Host</button><input class="in" id="pj" placeholder="ws://192.168.x.x:8787"><button class="btn ghost" id="pjb">Join</button></div><p id="pinfo" class="mute" style="margin-top:8px"></p></div>
  <div class="box"><b>CloudStream Desktop bridge</b><p class="mute" style="margin:4px 0 10px">.cs3 plugins run inside the separate CloudStream Desktop (JVM) app. Lumen downloads plugins and launches it.</p><div class="flex"><input class="in" id="cp" placeholder="Path to CloudStream Desktop executable" value="${esc(c.csPath || '')}"><button class="btn" id="cl">Launch</button><button class="btn ghost" id="cf">Plugins folder</button></div></div>
  <button class="btn" id="sv">Save settings</button>`; $('#view').appendChild(box); $('#a4').value = c.anime4k || 'off';
  $('#sv').onclick = guard(async () => { await setCfg({ mpvPath: $('#mp').value.trim(), anime4k: $('#a4').value, interp: $('#ip').checked, hideFiller: $('#hf').checked, discordId: $('#dc').value.trim(), csPath: $('#cp').value.trim() }); toast('Saved'); });
  $('#ph').onclick = guard(async () => { const r = await api('party:host'); joinParty('ws://127.0.0.1:' + r.port); $('#pinfo').textContent = 'Friends join: ' + r.ips.map(i => `ws://${i}:${r.port}`).join('  |  '); });
  $('#pjb').onclick = guard(async () => joinParty($('#pj').value.trim())); $('#cl').onclick = guard(async () => { await setCfg({ csPath: $('#cp').value.trim() }); await api('cs3:launch', $('#cp').value.trim()); }); $('#cf').onclick = guard(() => api('cs3:folder')); };

// hero banner
const _h = views.home; views.home = async () => { await _h(); if ($('.feat')) return; try { const a = S.addons[0], c = (a.manifest.catalogs || []).find(c => !(c.extra || []).some(e => e.isRequired)), j = await api('stremio:catalog', a.base, c.type, c.id), m = j.metas.find(x => x.background && x.description);
  if (m) { const f = document.createElement('div'); f.className = 'feat'; f.style.backgroundImage = `url('${m.background}')`; f.innerHTML = `<div><h1>${esc(m.name)}</h1><p>${esc(m.description)}</p><button class="btn">▶ Watch</button></div>`; f.querySelector('button').onclick = () => openDetail({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: a.base }); $('#view').insertBefore(f, $('#view').children[1]); } } catch {} };

// Server-list playback also feeds resume / Discord / watch-party (single-play wrappers miss it).
const _pfl = playFromList; playFromList = async (...a) => {
  const r = await _pfl(...a);
  try {
    const c = window.__playerCtx;
    if (c) {
      ctx.s = c.servers[c.sidx]; ctx.t = c.title; ctx.url = vid.currentSrc || ctx.url; ctx.meta = c.meta;
      api('rpc:set', { details: c.meta?.name || c.title, state: c.title, image: c.meta?.poster }).catch(() => {});
      if (!applying) send({ t: 'load', s: ctx.s, title: c.title });
      const saved = LS.get('lumen:pos', {})[ctx.url];
      if (saved && saved.pos > 20) { vid.currentTime = saved.pos; toast('Resumed at ' + fmt(saved.pos)); }
    }
  } catch {}
  return r;
};
new MutationObserver(() => $$('.card').forEach(c => c.tabIndex = 0)).observe($('#view'), { childList: true, subtree: true });
document.addEventListener('keydown', (e) => { if (!pl.hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const m = $('#modal');
  if (!m.hidden) { if (e.key === 'Escape' || e.key === 'Backspace') m.hidden = true; return; }
  const cards = $$('.card'), cur = cards.indexOf(document.activeElement); if (!cards.length) return;
  if (e.key === 'Enter' && cur >= 0) return cards[cur].click(); if (!/^Arrow/.test(e.key)) return; e.preventDefault(); if (cur < 0) return cards[0].focus();
  const r = cards[cur].getBoundingClientRect(); let best = null;
  if (e.key === 'ArrowRight') best = cards[cur + 1]; else if (e.key === 'ArrowLeft') best = cards[cur - 1]; else { const dir = e.key === 'ArrowDown' ? 1 : -1, cand = cards.filter(c => dir * (c.getBoundingClientRect().top - r.top) > 20); cand.sort((a, b) => Math.abs(a.getBoundingClientRect().top - r.top) - Math.abs(b.getBoundingClientRect().top - r.top) || Math.abs(a.getBoundingClientRect().left - r.left) - Math.abs(b.getBoundingClientRect().left - r.left)); best = cand[0]; }
  if (best) { best.focus(); best.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); } });
let ds = null; document.addEventListener('mousedown', (e) => { const r = e.target.closest('.row'); if (r) ds = { r, x: e.clientX, l: r.scrollLeft, moved: false }; });
addEventListener('mousemove', (e) => { if (ds) { const d = e.clientX - ds.x; if (Math.abs(d) > 5) ds.moved = true; ds.r.scrollLeft = ds.l - d; } }); addEventListener('mouseup', () => setTimeout(() => ds = null, 0));
document.addEventListener('click', (e) => { if (ds && ds.moved) { e.stopPropagation(); e.preventDefault(); } }, true);
