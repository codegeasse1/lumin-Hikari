// Library, resume, torrents, PiP, stats overlay, subtitle import/styling. Loaded after app.js.
const LS = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
let ctx = {}; const origLoad = loadStreams, origPlay = play, origHome = views.home;

loadStreams = async (...a) => { ctx = { meta: a[0], id: a[1], title: a[2] }; return origLoad(...a); };

play = async (s, title) => {
  if (s.infoHash && !s.url) {
    toast('Starting torrent… finding peers');
    try { const r = await api('torrent:start', s.infoHash, s.fileIdx, (s.sources || []).filter(x => x.startsWith('tracker:')).map(x => x.slice(8))); s = { ...s, url: r.url }; }
    catch (e) { return toast(e.message); }
  }
  ctx.url = s.url; await origPlay(s, title);
  const saved = LS.get('hikari:pos', {})[s.url];
  if (saved && saved.pos > 20) vid.addEventListener('loadedmetadata', () => { vid.currentTime = saved.pos; toast('Resumed at ' + fmt(saved.pos)); }, { once: true });
  lastSave = 0;
};

let lastSave = 0;
vid.addEventListener('timeupdate', () => {
  if (!ctx.url || Date.now() - lastSave < 5000 || !vid.duration) return; lastSave = Date.now();
  const all = LS.get('hikari:pos', {}); all[ctx.url] = { pos: vid.currentTime };
  LS.set('hikari:pos', all);
  if (!ctx.meta || !ctx.meta.id) return;
  const lib = LS.get('hikari:cw', []).filter(x => x.meta?.id !== ctx.meta.id);
  if (vid.currentTime / vid.duration < 0.95) lib.unshift({ meta: { id: ctx.meta.id, type: ctx.meta.type, name: ctx.meta.name, poster: ctx.meta.poster, base: ctx.meta.base, src: ctx.meta.src }, ep: ctx.title, pct: vid.currentTime / vid.duration, t: Date.now() });
  LS.set('hikari:cw', lib.slice(0, 20));
});

views.home = async () => {
  const hg = window.__homeGen = (window.__homeGen || 0) + 1;
  await origHome(); if (hg !== window.__homeGen || tab !== 'home') return; // stale render — never touch the new tree
  const v = $('#view'); if (!v || !document.body.contains(v) || !v.querySelector('.homebar')) return; // view was replaced — never inject home blocks elsewhere
  try { v.querySelectorAll('#cwblock').forEach(n => n.remove()); } catch {} // homePoll re-renders home — never stack duplicate blocks
  const cw = LS.get('hikari:cw', []), fav = LS.get('hikari:fav', []);
  const cwx = (m) => `${esc((m.src || '') + '|' + m.id)}`;
  const sect = (t, items, prog, key) => items.length ? `<div class="rowhead"><h2><span class="racc"></span>${t}</h2><span class="sp"></span>${key === 'cw' ? '<button class="shall" id="cwclear">Clear all</button><button class="rnav" data-rnav="-1">‹</button><button class="rnav" data-rnav="1">›</button>' : ''}</div><div class="row cwrow">${items.map(x => {
    const m = x.meta || x;
    if (key !== 'cw') return card(m);
    const pct = Math.round((x.pct || 0) * 100);
    return `<div class="cwcard" data-cwk="${cwx(m)}"><div class="cwimg" style="background-image:url('${esc(m.poster || '')}')"><span class="pct">${pct}%</span></div><div class="cbar"><i style="width:${pct}%"></i></div><p>${esc(m.name)}</p><small>${esc(x.ep || m.releaseInfo || m.year || '')}</small><button class="cwx" data-cwk="${cwx(m)}" title="Remove">✕</button></div>`;
  }).join('')}</div>` : '';
  const pre = document.createElement('div'); pre.id = 'cwblock'; pre.innerHTML = sect('Continue watching', cw, true, 'cw') + sect('My list', fav, false, 'fav');
  if (!pre.innerHTML) return;
  pre.querySelectorAll('[data-rnav]').forEach(b => b.onclick = () => { const row = b.closest('.rowhead').nextElementSibling; if (row && row.scrollBy) row.scrollBy({ left: row.clientWidth * 0.8 * +b.dataset.rnav, behavior: 'smooth' }); });
  if (!pre.innerHTML) return;
  const feat = v.querySelector('#hfeat') || v.querySelector('.feat');
  const rowsEl = v.querySelector('#rows');
  // Continue watching + My list ALWAYS go below the hero — never above it.
  // insertBefore with a detached sibling or undefined reference throws — fall back to append.
  try {
    if (feat && feat.parentNode === v) v.insertBefore(pre, feat.nextSibling);
    else if (rowsEl && rowsEl.parentNode === v) v.insertBefore(pre, rowsEl);
    else v.appendChild(pre);
  } catch { try { v.appendChild(pre); } catch {} }
  bindCards(pre);
  const cc = pre.querySelector('#cwclear');
  if (cc) cc.onclick = () => { LS.set('hikari:cw', []); const h = pre.querySelector('.rowhead'), r = h ? h.nextElementSibling : null; if (h) h.remove(); if (r && r.classList.contains('cwrow')) r.remove(); toast('Continue watching cleared'); };
  pre.querySelectorAll('.cwx').forEach(x => x.onclick = (e) => { e.stopPropagation(); const k = x.dataset.cwk; LS.set('hikari:cw', LS.get('hikari:cw', []).filter(y => ((y.meta || {}).src || '') + '|' + ((y.meta || {}).id) !== k)); const cardEl = x.closest('.cwcard'); if (cardEl) cardEl.remove(); const row = pre.querySelector('.cwrow'); if (row && !row.querySelector('.cwcard')) { const h = pre.querySelector('.rowhead'); if (h) h.remove(); row.remove(); } });
};

const origDetail = openDetail;
openDetail = async (m) => { await origDetail(m); const hero = document.querySelector('.dhero > div:last-child') || document.querySelector('.hero > div:last-child'); if (!hero) return;
  const isFav = () => LS.get('hikari:fav', []).some(x => x.id === m.id), b = document.createElement('button');
  b.className = 'btn ghost'; b.style.margin = '8px 0 0 10px'; const set = () => b.textContent = isFav() ? '✓ In My list' : '+ My list'; set();
  b.onclick = () => { let f = LS.get('hikari:fav', []); f = isFav() ? f.filter(x => x.id !== m.id) : [m, ...f]; LS.set('hikari:fav', f); set(); };
  const w = $('#watch'); (w ? w.parentNode : hero).insertBefore(b, w ? w.nextSibling : hero.querySelector('h2')); };

// Player extras: PiP, stats, subtitle import, subtitle style.
// Extra buttons live in the hidden #xbar strip — the player's ••• menu clicks them.
const bar = $('#xbar'), add = (html, fn) => { const e = document.createElement('button'); e.innerHTML = html; e.dataset.x = html; e.onclick = fn; bar.appendChild(e); return e; };
add('PiP', () => document.pictureInPictureElement ? document.exitPictureInPicture() : vid.requestPictureInPicture().catch(e => toast(e.message)));
const stat = document.createElement('div'); stat.style.cssText = 'position:absolute;top:70px;left:22px;background:#000a;padding:10px 14px;border-radius:10px;font:12px monospace;white-space:pre;display:none;color:#9be'; $('#player').appendChild(stat);
add('Stats', () => stat.style.display = stat.style.display === 'none' ? 'block' : 'none');
setInterval(async () => { if (stat.style.display === 'none') return; const q = vid.getVideoPlaybackQuality ? vid.getVideoPlaybackQuality() : {}; const t = await api('torrent:stats').catch(() => null);
  stat.textContent = `Resolution  ${vid.videoWidth}x${vid.videoHeight}\nDropped     ${q.droppedVideoFrames || 0}/${q.totalVideoFrames || 0}\nBuffered    ${vid.buffered.length ? fmt(vid.buffered.end(vid.buffered.length - 1)) : '-'}\nHLS bitrate ${hls && hls.bandwidthEstimate ? (hls.bandwidthEstimate / 1e6).toFixed(1) + ' Mbps' : '-'}${t ? `\nTorrent     ${(t.down / 1e6).toFixed(2)} MB/s, ${t.peers} peers` : ''}`; }, 1000);
const file = Object.assign(document.createElement('input'), { type: 'file', accept: '.srt,.vtt' }); file.hidden = true; document.body.appendChild(file);
add('Sub file', () => file.click());
file.onchange = async () => { const f = file.files[0]; if (!f) return; let t = await f.text(); if (!/^WEBVTT/.test(t)) t = 'WEBVTT\n\n' + t.replace(/\r/g, '').replace(/(\d+:\d+:\d+),(\d+)/g, '$1.$2');
  const tr = document.createElement('track'); tr.kind = 'subtitles'; tr.label = f.name; tr.src = URL.createObjectURL(new Blob([t], { type: 'text/vtt' })); vid.appendChild(tr);
  $('#psub').add(new Option(f.name, vid.textTracks.length - 1)); tr.addEventListener('load', () => { [...vid.textTracks].forEach((x, i) => x.mode = i === vid.textTracks.length - 1 ? 'showing' : 'disabled'); }); $('#psub').value = vid.textTracks.length - 1; setTimeout(() => $('#psub').onchange({ target: $('#psub') }), 200); setTimeout(() => { try { refreshSubSelect(); } catch {} }, 600); };
document.addEventListener('keydown', (e) => { if ($('#player').hidden) return; const k = e.key.toLowerCase(); if (k === 'i') stat.style.display = stat.style.display === 'none' ? 'block' : 'none'; if (k === 'p') vid.requestPictureInPicture().catch(() => {}); if (k === 'v') [...vid.textTracks].forEach(t => t.mode = t.mode === 'showing' ? 'disabled' : 'showing'); });
const styleEl = document.createElement('style'); document.head.appendChild(styleEl);
const applySub = () => { const o = LS.get('hikari:sub', { size: 100, color: '#ffffff', bg: 0.6 }); const hex = Math.round(o.bg * 255).toString(16).padStart(2, '0'); styleEl.textContent = `video::cue{font-size:${o.size}%;color:${o.color};background:#000000${hex};}`; return o; }; applySub();
// (Subtitle controls now live in Settings › Subtitles — the old appended box is retired.)
