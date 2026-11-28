// Engine helpers: provider ticks + silent status sync.
// Engine panels are hidden by design (everything is prebuilt and auto-starts),
// so this only keeps the in-memory provider lists fresh for Home/Search/Provider.
function csActive() { const c = cfg(); const all = (S.csProviders || []).map(p => p.name); const sel = (c.csActive || []).filter(n => all.includes(n)); return sel.length ? sel : all; }
function hkActive() { const all = (S.hkProviders || []).map(p => p.id); const sel = ((cfg().hkActive) || []).filter(n => all.includes(n)); return sel.length ? sel : all; }

const _x3 = views.ext; views.ext = async () => {
  await _x3();
  try { const st = await api('cs:status'); if (st && st.providers) S.csProviders = st.providers; } catch {}
  try { const st = await api('hk:status'); if (st && st.providers) S.hkProviders = st.providers; } catch {}
};

const _h3 = views.home; views.home = async () => {
  await _h3(); return; /* home engine rows now rendered by app.js feed */
};

const _x4 = views.ext; views.ext = async () => {
  await _x4();
};
const _h4 = views.home; views.home = async () => {
  await _h4(); return; /* home engine rows now rendered by app.js feed */
};
