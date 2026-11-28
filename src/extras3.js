// CloudStream JVM engine: UI + wiring into Home / Search / Extensions
function csActive() { const c = cfg(); const all = (S.csProviders || []).map(p => p.name); const sel = (c.csActive || []).filter(n => all.includes(n)); return sel.length ? sel : all; }

const _x3 = views.ext; views.ext = async () => {
  await _x3(); const c = cfg(), box = document.createElement('div'); box.className = 'box';
  let st = { running: false, providers: [] }; try { st = await api('cs:status'); } catch {} S.csProviders = st.providers || S.csProviders || [];
  const act = csActive();
  box.innerHTML = `<b>CloudStream engine</b><p class="mute" style="margin:4px 0 10px">Built in — just Install extensions above. Status: <b style="color:${st.running ? '#4ade80' : '#fbbf24'}">${st.running ? 'running · ' + st.providers.length + ' providers' : 'starting…'}</b>${st.err && !st.running ? `<br><span class="mute">${esc(st.err)}</span>` : ''}</p>
  <div class="flex" style="margin-bottom:8px"><button class="btn" id="cst">${st.running ? 'Restart engine' : 'Start engine'}</button>${st.running ? '<button class="btn ghost" id="csp">Stop</button>' : ''}<label class="flex"><input type="checkbox" id="ct" ${c.csTrust ? 'checked' : ''}> Trust plugins</label><label class="flex"><input type="checkbox" id="ca" ${c.csAuto !== false ? 'checked' : ''}> Auto-start</label></div>
  ${st.providers.length ? `<h2>Providers <span class="mute">(untick to hide one from Search and Home)</span></h2>${st.providers.map(p => `<label class="item"><input type="checkbox" data-p="${esc(p.name)}" ${act.includes(p.name) ? 'checked' : ''}><span class="sp">${esc(p.name)} <span class="mute">${esc(p.lang || '')}</span></span>${(p.types || []).slice(0, 3).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</label>`).join('')}` : '<p class="mute">Install an extension above and its providers appear here.</p>'}
  <details style="margin-top:10px"><summary class="mute">Advanced (custom engine folder / java)</summary><div class="flex" style="margin:8px 0"><input class="in" id="cr" placeholder="Custom engine folder (leave blank for built-in)" value="${esc(c.csRepo || '')}"></div><div class="flex"><input class="in" id="cj" placeholder="Custom java binary (leave blank for built-in)" value="${esc(c.javaPath || '')}"></div></details>`;
  $('#view').appendChild(box);
  const save = () => setCfg({ csRepo: $('#cr').value.trim(), javaPath: $('#cj').value.trim(), csTrust: $('#ct').checked, csAuto: $('#ca').checked });
  $('#cst').onclick = guard(async () => { await save(); const b = $('#cst'); b.textContent = 'Starting… (first start can take a minute)'; b.disabled = true; try { await api('cs:stop'); await new Promise(r => setTimeout(r, 400)); await api('cs:start'); toast('CloudStream engine started'); } finally { await refresh(); views.ext(); } });
  if ($('#csp')) $('#csp').onclick = guard(async () => { await api('cs:stop'); await new Promise(r => setTimeout(r, 400)); views.ext(); });
  box.querySelectorAll('[data-p]').forEach(i => i.onchange = guard(async () => { await setCfg({ csActive: [...box.querySelectorAll('[data-p]')].filter(x => x.checked).map(x => x.dataset.p) }); }));
  ['cr', 'cj', 'ct', 'ca'].forEach(i => $('#' + i).onchange = guard(save));
};

const _h3 = views.home; views.home = async () => {
  await _h3(); return; /* home engine rows now rendered by app.js feed */
  for (const p of provs) api('cs:main', p.name, p.mainPage[0].name, p.mainPage[0].data, p.mainPage[0].horizontalImages).then(rows => {
    if (tab !== 'home') return; const d = document.createElement('div');
    d.innerHTML = rows.filter(r => r.items.length).slice(0, 2).map(r => `<h2>${esc(r.name)} <span class="mute">· ${esc(p.name)}</span></h2><div class="row">${r.items.slice(0, 30).map(card).join('')}</div>`).join(''); v.appendChild(d); bindCards(d); }).catch(() => {});
};

// ---- Hikari extension host: UI + wiring ----
function hkActive() { const all = (S.hkProviders || []).map(p => p.id); const sel = ((cfg().hkActive) || []).filter(n => all.includes(n)); return sel.length ? sel : all; }
const _x4 = views.ext; views.ext = async () => {
  await _x4(); const c = cfg(), box = document.createElement('div'); box.className = 'box';
  let st = { running: false, providers: [], errors: [] }; try { st = await api('hk:status'); } catch {} S.hkProviders = st.providers || S.hkProviders || [];
  const repos = S.hikari || [], act = hkActive();
  box.innerHTML = `<b>Hikari engine</b><p class="mute" style="margin:4px 0 10px">Built in — just Install extensions in the Hikari repo tab. Status: <b style="color:${st.running ? '#4ade80' : '#fbbf24'}">${st.running ? 'running · ' + st.providers.length + ' providers' : 'starting…'}</b>${st.err && !st.running ? `<br><span class="mute">${esc(st.err)}</span>` : ''}</p>
  <div class="flex" style="margin-bottom:8px"><button class="btn" id="hks">${st.running ? 'Restart engine' : 'Start engine'}</button>${st.running ? '<button class="btn ghost" id="hkp">Stop</button>' : ''}<label class="flex"><input type="checkbox" id="hka" ${c.hkAuto !== false ? 'checked' : ''}> Auto-start</label></div>
  ${repos.map(r => `<div class="box" style="background:var(--panel2)"><div class="flex"><b class="sp">${esc(r.name)}</b><button class="btn ghost sm" data-hrm="${esc(r.url)}">Remove repo</button></div>${r.plugins.map(p => `<div class="item"><span class="sp">${esc(p.name)} <span class="mute">v${esc(p.version)}</span></span><button class="btn sm ${p.installed ? 'ghost' : ''}" data-hi="${p.installed ? 'hk:uninstall' : 'hk:install'}" data-r="${esc(r.url)}" data-n="${esc(p.name)}">${p.installed ? 'Uninstall' : 'Install'}</button></div>`).join('')}</div>`).join('')}
  ${st.providers.length ? `<h2>Providers <span class="mute">(all are searched and shown on Home — untick to hide one)</span></h2>${st.providers.map(p => `<label class="item"><input type="checkbox" data-hp="${esc(p.id)}" ${act.includes(p.id) ? 'checked' : ''}><span class="sp">${esc(p.name)}</span>${(p.types || []).map(t => `<span class="tag">${esc(t.toLowerCase())}</span>`).join('')}</label>`).join('')}` : ''}
  ${(st.errors || []).length ? `<details style="margin-top:10px"><summary class="mute">${st.errors.length} extension load problems</summary><p class="mute" style="white-space:pre-wrap;font-size:12px">${esc(st.errors.join('\n'))}</p></details>` : ''}`;
  $('#view').appendChild(box);
  $('#hks').onclick = guard(async () => { await setCfg({ hkAuto: $('#hka').checked }); const b = $('#hks'); b.textContent = 'Starting…'; b.disabled = true; try { await api('hk:stop'); await new Promise(r => setTimeout(r, 400)); await api('hk:start'); toast('Hikari engine started'); } finally { await refresh(); views.ext(); } });
  if ($('#hkp')) $('#hkp').onclick = guard(async () => { await api('hk:stop'); await new Promise(r => setTimeout(r, 400)); views.ext(); });
  $('#hka').onchange = guard(() => setCfg({ hkAuto: $('#hka').checked }));
  box.querySelectorAll('[data-hrm]').forEach(b => b.onclick = guard(async () => { await api('remove', 'hikari', b.dataset.hrm); await refresh(); views.ext(); }));
  box.querySelectorAll('[data-hi]').forEach(b => b.onclick = guard(async () => { b.textContent = '…'; try { await api(b.dataset.hi, b.dataset.r, b.dataset.n); } finally { await refresh(); views.ext(); } }));
  box.querySelectorAll('[data-hp]').forEach(i => i.onchange = guard(() => setCfg({ hkActive: [...box.querySelectorAll('[data-hp]')].filter(x => x.checked).map(x => x.dataset.hp) })));
};
const _h4 = views.home; views.home = async () => {
  await _h4(); return; /* home engine rows now rendered by app.js feed */
  for (const p of provs) for (const cat of p.catalogs.slice(0, 2)) api('hk:catalog', p.id, cat.id, 1).then(items => {
    if (tab !== 'home' || !items.length) return; const d = document.createElement('div');
    d.innerHTML = `<h2>${esc(cat.name)} <span class="mute">· ${esc(p.name)}</span></h2><div class="row">${items.slice(0, 30).map(card).join('')}</div>`; v.appendChild(d); bindCards(d); }).catch(() => {});
};
