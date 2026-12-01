// Hikari player — premium icons, seek bar polish and the Video Enhancer.
// The enhancer grades the picture with a CSS filter on <video> (+ a light overlay), so it costs
// virtually nothing: no shaders, no canvas, no extra decoding work.
(() => {
  const $ = (s) => document.querySelector(s);
  const vid = $('#vid'), player = $('#player');
  if (!vid || !player) return;

  /* ---------- Icons ---------- */
  const I = (body, fill) => `<svg viewBox="0 0 24 24" ${fill ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"'} aria-hidden="true">${body}</svg>`;
  const ICON = {
    back: I('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
    prev: I('<path d="M6 5h2.2v14H6zM20 6v12l-9.6-6z"/>', 1),
    next: I('<path d="M15.8 5H18v14h-2.2zM4 6v12l9.6-6z"/>', 1),
    play: I('<path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z"/>', 1),
    pause: I('<rect x="6" y="5" width="4.6" height="14" rx="1.3"/><rect x="13.4" y="5" width="4.6" height="14" rx="1.3"/>', 1),
    rw: I('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5V9H8"/><text x="12" y="15.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none" font-family="inherit">10</text>'),
    ff: I('<path d="M20.5 12a8.5 8.5 0 1 1-2.6-6.1"/><path d="M20.5 4.5V9H16"/><text x="12" y="15.4" text-anchor="middle" font-size="7.6" font-weight="800" fill="currentColor" stroke="none" font-family="inherit">10</text>'),
    vHigh: I('<path d="M4 9.6v4.8h3.6L12 18.4V5.6L7.6 9.6z" fill="currentColor"/><path d="M15.6 8.6a4.8 4.8 0 0 1 0 6.8M18.3 6a8.4 8.4 0 0 1 0 12"/>'),
    vLow: I('<path d="M4 9.6v4.8h3.6L12 18.4V5.6L7.6 9.6z" fill="currentColor"/><path d="M15.6 8.6a4.8 4.8 0 0 1 0 6.8"/>'),
    vMute: I('<path d="M4 9.6v4.8h3.6L12 18.4V5.6L7.6 9.6z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>'),
    stats: I('<path d="M5 20v-8M12 20V4M19 20v-5"/>'),
    pip: I('<rect x="3" y="5" width="18" height="14" rx="3"/><rect x="12" y="11" width="6.5" height="5" rx="1.3" fill="currentColor"/>'),
    more: I('<circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/>', 1),
    fs: I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
    fsx: I('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
    spark: I('<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>', 1),
  };
  const setIcon = (sel, svg) => { const b = $(sel); if (b) b.innerHTML = svg; };
  setIcon('#pback', ICON.back); setIcon('#pprev', ICON.prev); setIcon('#pnext', ICON.next);
  setIcon('#prw', ICON.rw); setIcon('#pff', ICON.ff); setIcon('#pstats', ICON.stats);
  setIcon('#ppip', ICON.pip); setIcon('#pmore', ICON.more);

  const syncPlay = () => setIcon('#pplay', vid.paused ? ICON.play : ICON.pause);
  vid.onplay = vid.onpause = syncPlay; ['play', 'pause', 'playing', 'loadedmetadata'].forEach(ev => vid.addEventListener(ev, syncPlay)); syncPlay();

  const syncVol = () => {
    const v = vid.muted ? 0 : vid.volume;
    setIcon('#pm', v === 0 ? ICON.vMute : v < .5 ? ICON.vLow : ICON.vHigh);
    const r = $('#vol'); if (r) { r.value = v; r.style.setProperty('--v', (v * 100) + '%'); }
  };
  vid.addEventListener('volumechange', syncVol); syncVol();
  const vol = $('#vol'); if (vol) vol.addEventListener('input', () => vol.style.setProperty('--v', (vol.value * 100) + '%'));

  const syncFs = () => setIcon('#pfs', document.fullscreenElement ? ICON.fsx : ICON.fs);
  document.addEventListener('fullscreenchange', syncFs); syncFs();

  /* ---------- Seek bar: progress, buffered, hover time ---------- */
  const seek = $('#seek'), pbot = $('.pbot');
  const tf = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  const paint = () => {
    if (!seek) return;
    const d = vid.duration || 0; let p = d ? vid.currentTime / d * 100 : 0, b = p;
    try { const br = vid.buffered; for (let i = 0; i < br.length; i++) if (br.start(i) <= vid.currentTime + .5 && br.end(i) >= vid.currentTime) b = d ? br.end(i) / d * 100 : p; } catch {}
    seek.style.setProperty('--p', p + '%'); seek.style.setProperty('--b', Math.max(p, b) + '%');
  };
  ['timeupdate', 'progress', 'loadedmetadata', 'seeked', 'durationchange'].forEach(ev => vid.addEventListener(ev, paint));
  if (seek) {
    seek.addEventListener('input', paint);
    const tip = document.createElement('div'); tip.id = 'seektip'; pbot.appendChild(tip);
    seek.addEventListener('mousemove', (e) => {
      const r = seek.getBoundingClientRect(), f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      tip.textContent = tf((vid.duration || 0) * f); tip.style.left = (e.clientX - pbot.getBoundingClientRect().left) + 'px'; tip.classList.add('show');
    });
    seek.addEventListener('mouseleave', () => tip.classList.remove('show'));
  }

  /* ---------- Video Enhancer ---------- */
  // Each look is the full-strength target; the slider blends it from neutral.
  const P = [
    { id: 'off', name: 'Original', sw: 'linear-gradient(135deg,#8a90a5,#d7dae6)' },
    { id: 'cinematic', name: 'Cinematic', f: { contrast: 1.14, saturate: .9, brightness: .97, sepia: .08, hue: -4 }, vig: .55, tint: ['rgba(0,105,140,.13)', 'rgba(255,140,60,.10)'], sw: 'linear-gradient(135deg,#0e5a73,#e0883f)' },
    { id: 'vivid', name: 'Vivid', f: { contrast: 1.08, saturate: 1.45, brightness: 1.03 }, sw: 'linear-gradient(135deg,#ff3d81,#ffb11f,#26d97f)' },
    { id: 'anime', name: 'Anime', f: { contrast: 1.1, saturate: 1.32, brightness: 1.05, hue: 2 }, sw: 'linear-gradient(135deg,#7c5cff,#22d3ee,#ff7ab6)' },
    { id: 'warm', name: 'Warm', f: { sepia: .2, saturate: 1.12, brightness: 1.02, hue: -8 }, sw: 'linear-gradient(135deg,#ff9a3c,#ffd27a)' },
    { id: 'cool', name: 'Cool', f: { hue: 12, saturate: 1.06, contrast: 1.05, brightness: 1.0 }, sw: 'linear-gradient(135deg,#2e6bff,#6fe3ff)' },
    { id: 'drama', name: 'Dramatic', f: { contrast: 1.28, saturate: 1.2, brightness: .94 }, vig: .4, sw: 'linear-gradient(135deg,#1b1030,#e2403a)' },
    { id: 'noir', name: 'Noir', f: { grayscale: 1, contrast: 1.28, brightness: .95 }, vig: .6, sw: 'linear-gradient(135deg,#0a0a0a,#e8e8e8)' },
    { id: 'vintage', name: 'Vintage', f: { sepia: .45, contrast: 1.05, saturate: .85, brightness: 1.0 }, vig: .4, sw: 'linear-gradient(135deg,#6e4b2a,#e9cf9b)' },
    { id: 'soft', name: 'Soft', f: { contrast: .94, saturate: 1.1, brightness: 1.07 }, sw: 'linear-gradient(135deg,#ffd1e8,#cfe9ff)' },
    { id: 'night', name: 'Night', f: { brightness: .82, contrast: 1.1, sepia: .16, hue: -6 }, sw: 'linear-gradient(135deg,#141a33,#7a6a52)' },
  ];
  let cur = 'off', amt = 1;

  const fx = document.createElement('div'); fx.id = 'penhfx'; fx.innerHTML = '<i class="v"></i><i class="t"></i>';
  vid.insertAdjacentElement('afterend', fx);
  const fxV = fx.querySelector('.v'), fxT = fx.querySelector('.t');

  const apply = () => {
    const p = P.find(x => x.id === cur) || P[0], f = p.f;
    if (!f) { vid.style.filter = ''; fxV.style.background = fxT.style.background = ''; }
    else {
      const m = (v) => (1 + (v - 1) * amt).toFixed(3), z = (v) => (v * amt).toFixed(3);
      const parts = [];
      if (f.brightness != null) parts.push(`brightness(${m(f.brightness)})`);
      if (f.contrast != null) parts.push(`contrast(${m(f.contrast)})`);
      if (f.saturate != null) parts.push(`saturate(${m(f.saturate)})`);
      if (f.sepia) parts.push(`sepia(${z(f.sepia)})`);
      if (f.grayscale) parts.push(`grayscale(${z(f.grayscale)})`);
      if (f.hue) parts.push(`hue-rotate(${(f.hue * amt).toFixed(1)}deg)`);
      vid.style.filter = parts.join(' ');
      fxV.style.background = p.vig ? `radial-gradient(ellipse at center,transparent 52%,rgba(0,0,0,${(p.vig * amt).toFixed(3)}) 100%)` : '';
      fxT.style.background = p.tint ? `linear-gradient(180deg,${p.tint[0]},${p.tint[1]})` : '';
      fxT.style.opacity = amt;
    }
    const b = $('#penh'); if (b) { b.classList.toggle('on', cur !== 'off'); const l = b.querySelector('.l'); if (l) l.textContent = cur === 'off' ? 'Enhance' : p.name; }
    document.querySelectorAll('#penhpop .enh-grid button').forEach(x => x.classList.toggle('on', x.dataset.id === cur));
    const r = $('#penhint'); if (r) { r.style.setProperty('--i', (amt * 100) + '%'); r.disabled = cur === 'off'; r.style.opacity = cur === 'off' ? .4 : 1; }
    const v = $('#penhval'); if (v) v.textContent = Math.round(amt * 100) + '%';
  };

  // Button + popup
  const row = $('.prow'), anchor = $('#pspeedbtn');
  const btn = document.createElement('button'); btn.id = 'penh'; btn.title = 'Video enhancer'; btn.innerHTML = ICON.spark + '<span class="l">Enhance</span>';
  row.insertBefore(btn, anchor);
  const pop = document.createElement('div'); pop.className = 'ppop'; pop.id = 'penhpop'; pop.hidden = true;
  pop.innerHTML = `<div class="enh-h"><b>Video enhancer</b><small>Live colour grading · no GPU cost</small></div>
    <div class="enh-grid">${P.map(p => `<button data-id="${p.id}"><div class="enh-sw" style="background:${p.sw}"></div>${p.name}</button>`).join('')}</div>
    <div class="enh-int"><span>Intensity</span><input type="range" id="penhint" min="0" max="100" value="100"><b id="penhval">100%</b></div>`;
  $('#pmorepop').insertAdjacentElement('afterend', pop);

  btn.onclick = (e) => { e.stopPropagation(); const was = pop.hidden; try { closePops(); } catch {} pop.hidden = !was; };
  pop.addEventListener('click', (e) => e.stopPropagation());
  pop.querySelectorAll('.enh-grid button').forEach(b => b.onclick = () => { cur = b.dataset.id; apply(); });
  $('#penhint').oninput = (e) => { amt = e.target.value / 100; apply(); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#penhpop,#penh')) pop.hidden = true; }, true);
  apply();
})();
