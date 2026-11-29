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
  const saved = LS.get('lumen:pos', {})[s.url];
  if (saved && saved.pos > 20) vid.addEventListener('loadedmetadata', () => { vid.currentTime = saved.pos; toast('Resumed at ' + fmt(saved.pos)); }, { once: true });
  lastSave = 0;
};

let lastSave = 0;
vid.addEventListener('timeupdate', () => {
  if (!ctx.url || Date.now() - lastSave < 5000 || !vid.duration) return; lastSave = Date.now();
  const all = LS.get('lumen:pos', {}); all[ctx.url] = { pos: vid.currentTime };
  LS.set('lumen:pos', all);
  if (!ctx.meta || !ctx.meta.id) return;
  const lib = LS.get('lumen:cw', []).filter(x => x.meta?.id !== ctx.meta.id);
  if (vid.currentTime / vid.duration < 0.95) lib.unshift({ meta: { id: ctx.meta.id, type: ctx.meta.type, name: ctx.meta.name, poster: ctx.meta.poster, base: ctx.meta.base, src: ctx.meta.src }, ep: ctx.title, pct: vid.currentTime / vid.duration, t: Date.now() });
  LS.set('lumen:cw', lib.slice(0, 20));
});

views.home = async () => {
  await origHome(); if (tab !== 'home') return;
  const v = $('#view'); if (!v || !v.querySelector('.homebar')) return; // view was replaced — never inject home blocks elsewhere
  const cw = LS.get('lumen:cw', []), fav = LS.get('lumen:fav', []);
  const sect = (t, items, prog, key) => items.length ? `<div class="rowhead"><h2>${t}</h2><span class="sp"></span>${key === 'cw' ? '<button class="btn sm ghost" id="cwclear">Clear</button>' : ''}</div><div class="row cwrow">${items.map(x => { const m = x.meta || x; const c = card(m).replace('</small>', (prog && x.ep ? esc(x.ep) : '') + '</small>').replace('</div><p>', `${prog ? `<div style="position:relative;top:-6px;height:4px;background:#fff3;border-radius:4px"><div style="width:${Math.round(x.pct * 100)}%;height:100%;background:var(--acc);border-radius:4px"></div></div>` : ''}</div><p>`); return key === 'cw' ? `<div class="cwcard" data-cwk="${esc((m.src || '') + '|' + m.id)}">${c}<button class="cwx" data-cwk="${esc((m.src || '') + '|' + m.id)}" title="Remove">✕</button></div>` : c; }).join('')}</div>` : '';
  const pre = document.createElement('div'); pre.id = 'cwblock'; pre.innerHTML = sect('Continue watching', cw, true, 'cw') + sect('My list', fav, false, 'fav');
  if (!pre.innerHTML) return;
  const feat = v.querySelector('.feat');
  if (feat && feat.nextSibling) v.insertBefore(pre, feat.nextSibling); else v.insertBefore(pre, v.children[1]); bindCards(pre);
  const cc = pre.querySelector('#cwclear');
  if (cc) cc.onclick = () => { LS.set('lumen:cw', []); const h = pre.querySelector('.rowhead'), r = h ? h.nextElementSibling : null; if (h) h.remove(); if (r && r.classList.contains('cwrow')) r.remove(); toast('Continue watching cleared'); };
  pre.querySelectorAll('.cwx').forEach(x => x.onclick = (e) => { e.stopPropagation(); const k = x.dataset.cwk; LS.set('lumen:cw', LS.get('lumen:cw', []).filter(y => ((y.meta || {}).src || '') + '|' + ((y.meta || {}).id) !== k)); const cardEl = x.closest('.cwcard'); if (cardEl) cardEl.remove(); const row = pre.querySelector('.cwrow'); if (row && !row.querySelector('.cwcard')) { const h = pre.querySelector('.rowhead'); if (h) h.remove(); row.remove(); } });
};

const origDetail = openDetail;
openDetail = async (m) => { await origDetail(m); const hero = document.querySelector('.dhero > div:last-child') || document.querySelector('.hero > div:last-child'); if (!hero) return;
  const isFav = () => LS.get('lumen:fav', []).some(x => x.id === m.id), b = document.createElement('button');
  b.className = 'btn ghost'; b.style.margin = '8px 0 0 10px'; const set = () => b.textContent = isFav() ? '✓ In My list' : '+ My list'; set();
  b.onclick = () => { let f = LS.get('lumen:fav', []); f = isFav() ? f.filter(x => x.id !== m.id) : [m, ...f]; LS.set('lumen:fav', f); set(); };
  const w = $('#watch'); (w ? w.parentNode : hero).insertBefore(b, w ? w.nextSibling : hero.querySelector('h2')); };

// Player extras: PiP, stats, subtitle import, subtitle style
const bar = $('.prow'), add = (html, fn) => { const e = document.createElement('button'); e.innerHTML = html; e.onclick = fn; bar.insertBefore(e, $('#pfs')); return e; };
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
const applySub = () => { const o = LS.get('lumen:sub', { size: 100, color: '#ffffff', bg: 0.6 }); const hex = Math.round(o.bg * 255).toString(16).padStart(2, '0'); styleEl.textContent = `video::cue{font-size:${o.size}%;color:${o.color};background:#000000${hex};}`; return o; }; applySub();
const origSet = views.settings; views.settings = async () => { await origSet(); const o = applySub(), box = document.createElement('div'); box.className = 'box';
  box.innerHTML = `<b>Subtitle style</b><div class="flex" style="margin-top:10px">Size <input type="range" id="ss" min="60" max="220" value="${o.size}"> Color <input type="color" id="sc" value="${o.color}"> Background <input type="range" id="sb" min="0" max="1" step="0.1" value="${o.bg}"></div>`;
  $('#view').appendChild(box); const upd = () => { LS.set('lumen:sub', { size: +$('#ss').value, color: $('#sc').value, bg: +$('#sb').value }); applySub(); }; ['ss', 'sc', 'sb'].forEach(i => $('#' + i).oninput = upd); };
