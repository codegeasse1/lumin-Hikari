// Next episode, drawers, night mode, seek preview, mini player, mpv (Anime4K/interpolation), filler markers, Discord, keyboard nav, hero.
const $$ = (s) => [...document.querySelectorAll(s)], pl = $('#player'); let AUTO = false, CUR = null;
const cfg = () => S.settings || {}, setCfg = async (o) => { S.settings = await api('settings:set', o); };
const visEps = () => $$('.eps button').filter(b => b.style.display !== 'none');
document.addEventListener('click', (e) => { const b = e.target.closest('.eps button'); if (b) CUR = b; }, true);
const _ls = loadStreams; loadStreams = async (...a) => { await _ls(...a); if (AUTO) { AUTO = false; const rows = [...document.querySelectorAll('#srvlist .srow, #srvlist .stream, #streams .stream')].filter(x => x.querySelector('.tag:not(.warn)')); let el = rows[0]; try { const p = String(window.__prefProv || '').toLowerCase(); if (p) el = rows.find(x => (x.textContent || '').toLowerCase().includes(p)) || rows[0]; } catch {} el ? el.click() : toast('No playable stream for that episode'); } };
const nextEp = () => { const l = visEps(), n = l[l.indexOf(CUR) + 1]; if (!n) return toast('No next episode'); AUTO = true; n.click(); };
vid.addEventListener('ended', () => { if (visEps().length) nextEp(); });

// drawers
const dr = document.createElement('div'); dr.id = 'drawer'; dr.hidden = true; pl.appendChild(dr);
const drawer = (title, els, auto) => { if (!dr.hidden && dr.dataset.k === title) return dr.hidden = true; dr.dataset.k = title; dr.innerHTML = `<h3>${title}</h3>`;
  els.forEach(el => { const b = document.createElement('button'); b.textContent = el.textContent.trim().replace(/\s+/g, ' ').slice(0, 90); b.onclick = () => { dr.hidden = true; AUTO = !!auto; el.click(); }; dr.appendChild(b); }); dr.hidden = false; };

// play wrapper: remember stream, Discord
const _p = play; play = async (...a) => { const [s, t] = a; ctx.s = s; ctx.t = t; await _p(...a); api('rpc:set', { details: ctx.meta?.name || t, state: t, image: ctx.meta?.poster }).catch(() => {}); };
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

// player keys
document.addEventListener('keydown', (e) => { if (pl.hidden || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; const k = e.key.toLowerCase();
  const shift = (d) => $$('video').length && [...vid.textTracks].forEach(t => [...(t.cues || [])].forEach(c => { c.startTime += d; c.endTime += d; }));
  if (k === 'n' && e.shiftKey) nextEp(); else if (k === 'e') window.openPlayerEpisodes(); else if (k === 'q') window.openPlayerServers(); else if (k === 'd') night(); else if (k === 'g') { shift(-.1); toast('Subtitle -100ms'); } else if (k === 'h') { shift(.1); toast('Subtitle +100ms'); }
  else if (e.shiftKey && (e.key === '>' || e.key === '<')) { vid.playbackRate = Math.max(.25, Math.min(4, vid.playbackRate + (e.key === '>' ? .25 : -.25))); toast(vid.playbackRate + 'x'); } else if (e.key === '/') vid.playbackRate = 1; });

// (Playback / filler / Discord controls now live in Settings — the old appended boxes are retired.)

// hero banner
const _h = views.home; views.home = async () => { await _h(); if (tab !== 'home') return; const vv = $('#view'); if (!vv || !vv.querySelector('.homebar')) return; if ($('.feat') || $('.hfeat')) return;
  // Single-provider mode already has its own hero from that provider's rows — never cover it with a Stremio one.
  try { const s = (S.settings && S.settings.selProv) || 'all'; if (s !== 'all') return; } catch {}
  try { const a = S.addons[0], c = (a.manifest.catalogs || []).find(c => !(c.extra || []).some(e => e.isRequired)), j = await api('stremio:catalog', a.base, c.type, c.id), m = j.metas.find(x => x.background && x.description);
  if (m) { const f = document.createElement('div'); f.className = 'feat'; f.style.backgroundImage = `url('${m.background}')`; f.innerHTML = `<div><h1>${esc(m.name)}</h1><p>${esc(m.description)}</p><button class="btn">▶ Watch</button></div>`; f.querySelector('button').onclick = () => openDetail({ id: m.id, type: m.type, name: m.name, poster: m.poster, base: a.base }); const vv = $('#view'); if (vv && document.body.contains(vv)) { try { vv.insertBefore(f, vv.children[1] || null); } catch { try { vv.appendChild(f); } catch {} } } } } catch {} };

// Server-list playback also feeds resume / Discord (single-play wrappers miss it).
const _pfl = playFromList; playFromList = async (...a) => {
  const genOpt = a[6];
  const expectedGen = genOpt == null ? (window.__playGen || 0) + 1 : genOpt;
  const r = await _pfl(...a);
  try {
    const c = window.__playerCtx;
    if (c && expectedGen === window.__playGen && c.gen === window.__playGen && c.playing) {
      ctx.s = c.playing; ctx.t = c.title; ctx.url = vid.currentSrc || (c.playing && c.playing.url) || ctx.url; ctx.meta = c.meta;
      api('rpc:set', { details: c.meta?.name || c.title, state: c.title, image: c.meta?.poster }).catch(() => {});
      const saved = LS.get(pk('pos'), {})[ctx.url];
      if (!a[7] && saved && saved.pos > 20) { vid.currentTime = saved.pos; toast('Resumed at ' + fmt(saved.pos)); }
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
let ds = null, dsJustDragged = false;
document.addEventListener('dragstart', (e) => { if (e.target && e.target.closest && e.target.closest('.row')) e.preventDefault(); });
document.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('button,input,select,textarea,a')) return;
  const r = e.target.closest('.row');
  if (r) ds = { r, x: e.clientX, l: r.scrollLeft, moved: false };
});
addEventListener('mousemove', (e) => {
  if (!ds) return;
  if ((e.buttons & 1) === 0) { ds = null; return; }
  const d = e.clientX - ds.x;
  if (Math.abs(d) > 6) ds.moved = true;
  if (ds.moved) ds.r.scrollLeft = ds.l - d;
});
const clearDrag = () => {
  if (ds && ds.moved) { dsJustDragged = true; setTimeout(() => { dsJustDragged = false; }, 50); }
  ds = null;
};
addEventListener('mouseup', clearDrag);
addEventListener('blur', clearDrag);
document.addEventListener('mouseleave', clearDrag);
document.addEventListener('click', (e) => {
  if (dsJustDragged && e.target && e.target.closest && e.target.closest('.row')) {
    dsJustDragged = false;
    e.stopPropagation();
    e.preventDefault();
  }
}, true);
