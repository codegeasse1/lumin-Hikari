const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const path = require('path'), fs = require('fs'), vm = require('vm');
const cheerio = require('cheerio');

const dataDir = () => app.getPath('userData');
// Every profile owns its own store file: switching profile is a new user
// (own repos, installed extensions, addons, settings, library).
let activeProfile = 'default';
const pidOk = (p) => String(p || 'default').replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'default';
const storeFileFor = (pid) => path.join(dataDir(), pid === 'default' ? 'store.json' : `store-${pid}.json`);
const storeFile = () => storeFileFor(activeProfile);
const DEFAULT = { addons: [], scrapers: [], nuvio: [], cs3: [], settings: { tmdbKey: '', hkAuto: true, hwOff: false, updChannel: 'stable', autoUpdate: true } };
let store = DEFAULT;
const load = () => { try { const saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); store = { ...DEFAULT, ...saved, settings: { ...DEFAULT.settings, ...(saved.settings || {}) } }; } catch { store = { ...DEFAULT, settings: { ...DEFAULT.settings } }; } for (const k of ['addons', 'scrapers', 'nuvio', 'cs3']) if (!Array.isArray(store[k])) store[k] = [];
  // Reconcile: files downloaded earlier count as installed even if the flag was lost.
  try { for (const r of store.cs3 || []) for (const p of r.plugins || []) { if (!p.installed && fs.existsSync(path.join(dataDir(), 'cs3', `${p.internalName || p.name}.cs3`))) p.installed = true; } } catch {}
  try { for (const r of store.hikari || []) for (const p of r.plugins || []) { if (!p.installed && fs.existsSync(path.join(dataDir(), 'hikari', String(p.name).replace(/[^\w.-]+/g, '_') + '.jar'))) p.installed = true; } } catch {}
};
const save = () => fs.writeFileSync(storeFile(), JSON.stringify(store, null, 2));
const CHROME_VER = process.versions.chrome || '130.0.0.0';
const UA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VER} Safari/537.36`;
const TMDB_DEFAULT_KEY = '8265bd1679663a7ea12ac168da252d2c8';
const TMDB_BUILTINS = ['68e094699525b18a70bab2f86b1fa706', '439c478a771f35c05022f9feabcca01c'];
// ---- App log (Settings viewer + save-as-txt). Ring buffer, survives tab switches. ----
const LOG_CAP = 600;
const logBuf = [];
const logLine = (level, msg) => {
  const line = `[${new Date().toISOString()}] [${level}] ${msg}`;
  logBuf.push(line); if (logBuf.length > LOG_CAP) logBuf.splice(0, logBuf.length - LOG_CAP);
  try { (level === 'error' ? console.error : console.log)(line); } catch {}
};
const logInfo = (...a) => logLine('info', a.map(String).join(' '));
const logErr = (...a) => logLine('error', a.map(String).join(' '));
try {
  const _log = console.log.bind(console), _warn = console.warn.bind(console), _err = console.error.bind(console);
  console.log = (...a) => { logBuf.push(`[${new Date().toISOString()}] [log] ${a.map(String).join(' ')}`); if (logBuf.length > LOG_CAP) logBuf.shift(); _log(...a); };
  console.warn = (...a) => { logBuf.push(`[${new Date().toISOString()}] [warn] ${a.map(String).join(' ')}`); if (logBuf.length > LOG_CAP) logBuf.shift(); _warn(...a); };
  console.error = (...a) => { logBuf.push(`[${new Date().toISOString()}] [error] ${a.map(String).join(' ')}`); if (logBuf.length > LOG_CAP) logBuf.shift(); _err(...a); };
} catch {}
try { process.on('uncaughtException', (e) => logErr('uncaughtException:', (e && e.stack) || e)); } catch {}
try { process.on('unhandledRejection', (e) => logErr('unhandledRejection:', (e && e.stack) || e)); } catch {}
// Remembers a dead built-in TMDB key so we skip straight to the keyless fallback.
const tmdbKey = () => store.settings.tmdbKey || TMDB_DEFAULT_KEY;
const tmdbDead = () => { try { return Array.isArray(store.settings.tmdbDead) ? store.settings.tmdbDead : []; } catch { return []; } };
// User key first; otherwise the project's own built-in keys, minus any rejected (401) ones.
const tmdbKeys = () => { const u = (store.settings.tmdbKey || '').trim(); if (u) return [u]; const dead = new Set(tmdbDead()); return TMDB_BUILTINS.filter(k => !dead.has(k)); };
const tmdbNoteDead = (key) => { try { const d = new Set(tmdbDead()); if (!d.has(key)) { d.add(key); store.settings.tmdbDead = [...d]; save(); } } catch {} logErr('TMDB key rejected (401): ' + String(key).slice(0, 6) + '… — removed from rotation. Add your own TMDB v3 key in Settings to use TMDB directly.'); };
// One TMDB GET with automatic key rotation: 401 retires a key and tries the next.
async function tmdbGet(tpath, params = {}) {
  const keys = tmdbKeys();
  if (!keys.length) throw new Error('TMDB: every key was rejected. Add your own TMDB v3 key in Settings.');
  let last = null;
  for (const key of keys) {
    try {
      const qs = new URLSearchParams({ ...params, api_key: key }).toString();
      return await getJson(`https://api.themoviedb.org/3${tpath}?${qs}`);
    } catch (e) { last = e; if (/401|Invalid API key/i.test(e.message || '')) tmdbNoteDead(key); }
  }
  throw last || new Error('TMDB request failed');
}
const tmdbImg = (p, size) => p ? `https://image.tmdb.org/t/p/${size || 'w500'}${p}` : '';

// ---- Zero-setup runtimes: bundled JRE + prebuilt engines (no JDK, no paths) ----
const exeName = process.platform === 'win32' ? 'java.exe' : 'java';
const unpacked = (p) => String(p || '').replace('app.asar', 'app.asar.unpacked');
const ensureExec = (p) => { if (process.platform !== 'win32' && p) { try { fs.chmodSync(p, 0o755); } catch {} } return p; };
function bundledJava() {
  const cands = [];
  const pushRoot = (root) => {
    if (!root) return;
    cands.push(path.join(root, 'jre', 'bin', exeName));
    cands.push(path.join(root, 'jre', 'Contents', 'Home', 'bin', exeName));
  };
  try { if (process.resourcesPath) { pushRoot(path.join(process.resourcesPath, 'app.asar.unpacked')); pushRoot(process.resourcesPath); } } catch {}
  pushRoot(path.join(__dirname, '..'));
  pushRoot(unpacked(path.join(__dirname, '..')));
  try { pushRoot(path.join(app.getAppPath(), '..')); pushRoot(unpacked(path.join(app.getAppPath(), '..'))); } catch {}
  for (const c of cands) { try { if (c && fs.existsSync(c)) return ensureExec(c); } catch {} }
  return null;
}
const javaBin = () => {
  const s = String((store.settings && store.settings.javaPath) || '').trim();
  if (s && fs.existsSync(s)) return ensureExec(s);
  return bundledJava() || 'java';
};
function bundledCsEngineArg() {
  const cands = [];
  try { if (process.resourcesPath) { cands.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'cs-engine', 'lumen-bridge.args')); cands.push(path.join(process.resourcesPath, 'cs-engine', 'lumen-bridge.args')); } } catch {}
  cands.push(path.join(__dirname, '..', 'cs-engine', 'lumen-bridge.args'));
  cands.push(unpacked(path.join(__dirname, '..', 'cs-engine', 'lumen-bridge.args')));
  try { cands.push(path.join(app.getAppPath(), '..', 'cs-engine', 'lumen-bridge.args')); } catch {}
  try { cands.push(unpacked(path.join(app.getAppPath(), '..', 'cs-engine', 'lumen-bridge.args'))); } catch {}
  for (const c of cands) { try { if (c && fs.existsSync(c)) return c; } catch {} }
  return null;
}
function bundledHkLib() {
  const cands = [];
  try { if (process.resourcesPath) cands.push(path.join(process.resourcesPath, 'app.asar.unpacked', 'hikari-runner', 'build', 'install', 'hikari-runner', 'lib')); } catch {}
  cands.push(path.join(__dirname, '..', 'hikari-runner', 'build', 'install', 'hikari-runner', 'lib'));
  cands.push(unpacked(path.join(__dirname, '..', 'hikari-runner', 'build', 'install', 'hikari-runner', 'lib')));
  for (const c of cands) { try { if (c && fs.existsSync(c)) return c; } catch {} }
  return null;
}

// Resilient fetch: per-URL timeout, 3 attempts with backoff, and the REAL cause
// (DNS/TLS/refused vs HTTP status) in the message so "fetch failed" is diagnosable.
async function http(url, opts = {}) {
  const timeoutMs = opts.timeoutMs || 30000, tries = opts.tries || 3;
  let last;
  for (let a = 0; a < tries; a++) {
    try {
      const r = await fetch(url, { ...opts, timeoutMs: undefined, tries: undefined, headers: { 'User-Agent': UA, ...(opts.headers || {}) }, signal: opts.signal || AbortSignal.timeout(timeoutMs) });
      if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
      return r;
    } catch (e) {
      last = e;
      const cause = e && e.cause ? ` (${e.cause.code || e.cause.message || e.cause})` : '';
      logErr(`http attempt ${a + 1}/${tries} failed for ${url}: ${e.message}${cause}`);
      if (a < tries - 1) await new Promise(r => setTimeout(r, 800 * (a + 1)));
    }
  }
  const cause = last && last.cause ? ` — cause: ${last.cause.code || last.cause.message || last.cause}` : '';
  throw new Error(`Download failed for ${url}: ${last ? last.message : 'unknown error'}${cause}. Check your connection / VPN / antivirus, or open the URL in a browser to test it.`);
}
// Big plugin files (.jar/.cs3) get a longer budget on slow connections.
const httpFile = (url, opts = {}) => http(url, { timeoutMs: 120000, tries: 2, ...opts });
const getJson = async (u, o) => (await http(u, o)).json();
const getText = async (u, o) => (await http(u, o)).text();
const normBase = (u) => u.trim().replace(/^stremio:\/\//, 'https://').replace(/\/manifest\.json.*$/, '').replace(/\/+$/, '');
const rawGh = (u) => u.replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/, 'https://raw.githubusercontent.com/$1/$2/main');

// ---- Catalogue cache: last session's rows paint instantly, refreshed live behind ----
const catCacheFile = () => path.join(dataDir(), 'catalog-cache.json');
let catCache = {};
try { catCache = JSON.parse(fs.readFileSync(catCacheFile(), 'utf8')) || {}; } catch { catCache = {}; }
let catWriteTimer = null;
const flushCatCache = () => {
  if (catWriteTimer) { clearTimeout(catWriteTimer); catWriteTimer = null; }
  try { fs.writeFileSync(catCacheFile(), JSON.stringify(catCache)); } catch {}
};
const catGet = (k) => { try { const e = catCache[k]; if (!e) return null; if (Date.now() - e.ts > 24 * 3600 * 1000) return null; return e.items; } catch { return null; } };
const catSet = (k, items) => {
  try {
    catCache[k] = { ts: Date.now(), items: (items && items.slice ? items.slice(0, 60) : items) };
    const ks = Object.keys(catCache);
    if (ks.length > 260) for (const kk of ks.slice(0, ks.length - 260)) delete catCache[kk];
    if (!catWriteTimer) catWriteTimer = setTimeout(() => { catWriteTimer = null; try { fs.writeFileSync(catCacheFile(), JSON.stringify(catCache)); } catch {} }, 800);
  } catch {}
};
const detailMemCache = new Map();
const detailGet = (k) => { const e = detailMemCache.get(k); if (e && Date.now() - e.ts < 10 * 60 * 1000) return e.val; return null; };
const detailSet = (k, val) => { detailMemCache.set(k, { ts: Date.now(), val }); if (detailMemCache.size > 150) detailMemCache.delete(detailMemCache.keys().next().value); };
// Compare dotted versions: 1 if a>b, -1 if a<b, 0 if equal.
const cmpVer = (a, b) => { const pa = String(a || '').split('.').map(Number), pb = String(b || '').split('.').map(Number); for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; };
// Recursive byte size of a file or directory (missing paths = 0).
const sizeOf = (p) => { try { const st = fs.statSync(p); if (st.isFile()) return st.size; let n = 0; for (const f of fs.readdirSync(p)) { try { n += sizeOf(path.join(p, f)); } catch {} } return n; } catch { return 0; } };

// ---- Stremio addon protocol ----
const stremio = {
  async add(url) {
    const base = normBase(url), manifest = await getJson(base + '/manifest.json');
    store.addons = store.addons.filter(a => a.base !== base).concat({ base, manifest }); save(); return store.addons;
  },
  catalog: async (base, type, id, extra) => {
    const k = `st:${base}|${type}|${id}|${extra || 'p1'}`;
    try { const j = await getJson(`${base}/catalog/${type}/${id}${extra ? '/' + extra : ''}.json`); catSet(k, j); return j; }
    catch (e) { const c = catGet(k); if (c) return c; throw e; }
  },
  meta: async (base, type, id) => {
    const k = `stm:${base}|${type}|${id}`;
    const c = detailGet(k); if (c) return c;
    const j = await getJson(`${base}/meta/${type}/${encodeURIComponent(id)}.json`);
    detailSet(k, j); return j;
  },
  async streamsFor(base, type, id) {
    const a = store.addons.find(x => x.base === base);
    const name = (a && a.manifest && a.manifest.name) || base;
    const j = await getJson(`${base}/stream/${type}/${encodeURIComponent(id)}.json`, { timeoutMs: 18000, tries: 1 });
    return (j.streams || []).map(s => ({ ...s, source: name }));
  },
  async streams(type, id) {
    const jobs = store.addons.filter(a => (a.manifest.resources || []).some(r => (r.name || r) === 'stream')).map(async a => {
      try { const j = await getJson(`${a.base}/stream/${type}/${encodeURIComponent(id)}.json`, { timeoutMs: 18000, tries: 1 }); return (j.streams || []).map(s => ({ ...s, source: a.manifest.name })); } catch { return []; }
    });
    const res = await Promise.allSettled(jobs);
    return res.flatMap(r => r.status === 'fulfilled' ? r.value : []);
  }
};

// ---- Hikari universal scrapers (JSON rules) ----
const rule = ($, el, r) => { if (!r) return ''; const [sel, attr] = r.split('@'); const n = sel ? $(el).find(sel).first() : $(el); return attr ? n.attr(attr) || '' : n.text().trim(); };
const abs = (b, u) => { try { return new URL(u, b).href; } catch { return u; } };
const hikari = {
  add(cfg) { const c = typeof cfg === 'string' ? JSON.parse(cfg) : cfg; if (!c.name || !c.baseUrl) throw new Error('Scraper needs name and baseUrl'); store.scrapers = store.scrapers.filter(s => s.name !== c.name).concat(c); save(); return store.scrapers; },
  hdr: (c) => (c.api && c.api.headers) || { Referer: c.baseUrl },
  async search(name, q) {
    const c = store.scrapers.find(s => s.name === name), a = c.api;
    if (a) { const j = await getJson(`${a.base}${a.searchPath || '/search'}?${a.searchQueryParam || 'query'}=${encodeURIComponent(q)}&${a.searchPageParam || 'page'}=1`, { headers: a.headers }); return (j[a.searchResults || 'results'] || []).map(i => ({ id: String(i.id), name: typeof i.title === 'object' ? i.title.english || i.title.romaji : i.title, poster: i.cover || (i.coverImage || {}).extraLarge || i.bannerImage, type: 'series', src: name })); }
    const $ = cheerio.load(await getText(abs(c.baseUrl, c.search.url.replace('{query}', encodeURIComponent(q)).replace('{page}', 1)), { headers: hikari.hdr(c) }));
    return $(c.search.item).map((_, el) => ({ id: abs(c.baseUrl, rule($, el, c.search.href)), name: rule($, el, c.search.title), poster: abs(c.baseUrl, rule($, el, c.search.poster)), type: 'series', src: name })).get();
  },
  async episodes(name, id) {
    const c = store.scrapers.find(s => s.name === name), a = c.api;
    if (a) { let out = []; for (let p = 1; p <= (a.episodesMaxPages || 30); p++) { const j = await getJson(`${a.base}${(a.episodesPath || '/anime/{id}/episodes').replace('{id}', id)}?${a.episodesPageParam || 'page'}=${p}`, { headers: a.headers }); out = out.concat((j[a.episodesItems || 'episodes'] || []).map(e => ({ id: `${id}|${e[a.episodeNumber || 'number']}`, title: e[a.episodeName || 'title'] || `Episode ${e[a.episodeNumber || 'number']}` }))); if (!j[a.episodesHasNext || 'hasNextPage']) break; } return out; }
    const e = c.episodes; if (!e) return [{ id, title: 'Play' }];
    const $ = cheerio.load(await getText(e.url.replace('{href}', id), { headers: hikari.hdr(c) }));
    return $(e.item).map((_, el) => ({ id: abs(c.baseUrl, rule($, el, e.href)), title: `Episode ${$(el).attr(e.number) || rule($, el, e.number)}` })).get();
  },
  async streams(name, id) {
    const c = store.scrapers.find(s => s.name === name), a = c.api;
    if (a) { const [aid, ep] = id.split('|'); const out = []; for (const lang of (a.streamsLangs || 'sub,dub').split(',')) { try { const j = await getJson(`${a.base}${(a.streamsPath || '').replace('{id}', aid).replace('{ep}', ep).replace('{lang}', lang)}`, { headers: a.headers }); for (const s of j[a.streamsSources || 'sources'] || []) out.push({ url: s[a.streamsUrl || 'url'], title: `${name} ${lang} ${s[a.streamsQuality || 'quality'] || ''}`, source: name, headers: { ...(j[a.streamsHeaders || 'headers'] || {}), 'User-Agent': UA }, subtitles: (j[a.streamsSubtitles || 'subtitles'] || []).map(t => ({ url: t[a.streamsSubUrl || 'url'], lang: t[a.streamsSubLang || 'lang'] })) }); } catch {} } return out; }
    const s = c.streams || {}, out = [], seen = new Set();
    const scan = async (url, depth) => { if (depth > 3 || seen.has(url)) return; seen.add(url); const $ = cheerio.load(await getText(url, { headers: { Referer: c.baseUrl } }).catch(() => ''));
      for (const k of ['video', 'm3u8']) if (s[k]) { const v = rule($, $.root(), s[k]); if (v) out.push({ url: abs(url, v), title: `${name} (${k})`, source: name, headers: { Referer: url } }); }
      if (s.iframe) for (const f of $(s.iframe.split('@')[0]).map((_, el) => $(el).attr('src')).get()) await scan(abs(url, f), depth + 1); };
    await scan(id, 0); return out;
  }
};

// ---- Nuvio JS providers (manifest.json + getStreams) ----
const nodeCrypto = require('crypto');
const nodeUrl = require('url');
const nodeQuerystring = require('querystring');
const nodeBuffer = require('buffer');
const nodeUtil = require('util');
const nodePath = require('path');
const axiosLib = require('axios');
let CryptoJS = null;
try { CryptoJS = require('crypto-js'); } catch (e) { console.warn('[Nuvio] crypto-js unavailable:', e.message); }
let nuvioCheerio = cheerio;
try { nuvioCheerio = require('cheerio-without-node-native'); } catch {}

const nuvioDir = () => { const d = path.join(dataDir(), 'nuvio'); fs.mkdirSync(d, { recursive: true }); return d; };
const nuvioFile = (base, id) => {
  const key = nodeCrypto.createHash('sha256').update(`${base}\n${id}`).digest('hex').slice(0, 20);
  return path.join(nuvioDir(), `${key}.js`);
};
const nuvioLegacyFile = (id) => path.join(nuvioDir(), `${String(id).replace(/[^\w.-]+/g, '_')}.js`);
const nuvioConfigKey = (base, id) => nodeCrypto.createHash('sha256').update(`${base}\n${id}`).digest('hex').slice(0, 20);
const nuvioRawRepo = (url) => {
  const u = String(url || '').trim();
  const gh = u.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+)(?:\/(.*))?)?\/?$/i);
  if (gh) return { github: true, owner: gh[1], repo: gh[2], branch: gh[3] || null, subpath: gh[4] || '' };
  return { github: false, url: u };
};
const nuvioManifestList = (manifest) => Array.isArray(manifest) ? manifest : (manifest?.scrapers || manifest?.providers || manifest?.plugins || []);
const nuvioTypeAliases = (type) => (type === 'series' || type === 'tv' || type === 'anime') ? ['tv', 'series', 'anime', 'show'] : ['movie'];

const nuvio = {
  async addRepo(input) {
    if (!input || !String(input).trim()) throw new Error('Enter a Nuvio repository URL');
    const parsed = nuvioRawRepo(input);
    let base, manifest, lastErr;
    if (parsed.github) {
      const branches = parsed.branch ? [parsed.branch] : ['main', 'master'];
      for (const branch of branches) {
        const root = `https://raw.githubusercontent.com/${parsed.owner}/${parsed.repo}/${branch}`;
        const candidate = parsed.subpath ? `${root}/${parsed.subpath.replace(/^\/+|\/+$/g, '')}` : root;
        try {
          const manifestUrl = /\/manifest\.json(?:\?.*)?$/i.test(candidate) ? candidate : `${candidate.replace(/\/+$/, '')}/manifest.json`;
          manifest = await getJson(manifestUrl); base = manifestUrl.replace(/\/manifest\.json(?:\?.*)?$/i, ''); break;
        } catch (e) { lastErr = e; }
      }
      if (!manifest) throw lastErr || new Error('Could not load manifest.json from GitHub main or master branch');
    } else {
      let raw = parsed.url;
      if (!/^https?:\/\//i.test(raw)) throw new Error('Repository must be an http(s) or GitHub URL');
      raw = raw.replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i, 'https://raw.githubusercontent.com/$1/$2/$3/$4');
      const manifestUrl = /\/manifest\.json(?:\?.*)?$/i.test(raw) ? raw : `${raw.replace(/\/+$/, '')}/manifest.json`;
      manifest = await getJson(manifestUrl); base = manifestUrl.replace(/\/manifest\.json(?:\?.*)?$/i, '');
    }

    const list = nuvioManifestList(manifest);
    const scrapers = list.filter(x => x && (x.filename || x.file || x.url)).map(x => {
      const id = String(x.id || x.name || x.filename || x.file || x.url);
      const old = store.nuvio.find(r => r.base === base)?.scrapers?.find(sc => sc.id === id);
      return { ...x, id, name: x.name || id, filename: x.filename || x.file || x.url, repoBase: base, installed: !!(old?.installed && (fs.existsSync(nuvioFile(base, id)) || fs.existsSync(nuvioLegacyFile(id)))) };
    });
    if (!scrapers.length) throw new Error('No providers found in manifest.json (expected scrapers, providers, plugins, or an array)');
    const repoName = (!Array.isArray(manifest) && (manifest.name || manifest.title)) || `${parsed.owner || ''}${parsed.owner ? '/' : ''}${parsed.repo || base}`;
    store.nuvio = (store.nuvio || []).filter(r => r.base !== base).concat({ base, name: repoName, icon: (!Array.isArray(manifest) && (manifest.icon || manifest.logo || manifest.iconUrl)) || null, scrapers });
    save(); return store.nuvio;
  },

  async install(base, id) {
    const repo = (store.nuvio || []).find(r => r.base === base);
    const scraper = repo?.scrapers?.find(x => x.id === id);
    if (!scraper) throw new Error('Nuvio provider was not found in this repository');
    let filename = String(scraper.filename || '').trim();
    if (!filename) throw new Error('Provider manifest entry has no filename');
    let scriptUrl;
    if (/^https?:\/\//i.test(filename)) scriptUrl = filename.replace(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i, 'https://raw.githubusercontent.com/$1/$2/$3/$4');
    else scriptUrl = `${base.replace(/\/+$/, '')}/${filename.replace(/^\/+/, '')}`;
    const code = await getText(scriptUrl);
    if (!code || !/\S/.test(code)) throw new Error(`Provider file is empty: ${scriptUrl}`);
    // Fail early on malformed JavaScript instead of marking a broken provider installed.
    new vm.Script(code, { filename: `${scraper.name || id}.js` });
    const target = nuvioFile(base, id), temp = `${target}.tmp`;
    fs.writeFileSync(temp, code, 'utf8'); fs.renameSync(temp, target);
    scraper.installed = true; scraper.installedAt = Date.now(); scraper.sourceUrl = scriptUrl;
    save(); return store.nuvio;
  },

  async uninstall(base, id) {
    const repo = (store.nuvio || []).find(r => r.base === base), scraper = repo?.scrapers?.find(x => x.id === id);
    if (!scraper) throw new Error('Nuvio provider was not found');
    scraper.installed = false;
    try { fs.unlinkSync(nuvioFile(base, id)); } catch {}
    // Migrate/clean files created by the previous ID-only storage implementation.
    try { if (!store.nuvio.some(r => r.base !== base && r.scrapers?.some(x => x.id === id && x.installed))) fs.unlinkSync(nuvioLegacyFile(id)); } catch {}
    save(); return store.nuvio;
  },

  async run(base, scraper, tmdbId, type, season, episode) {
    const id = scraper.id;
    let file = nuvioFile(base, id);
    // Backward compatibility for providers installed by older Hikari builds.
    if (!fs.existsSync(file) && fs.existsSync(nuvioLegacyFile(id))) file = nuvioLegacyFile(id);
    if (!fs.existsSync(file)) throw new Error('Provider source is missing; uninstall and reinstall it');
    const code = fs.readFileSync(file, 'utf8');
    const mod = { exports: {} };
    const providerAxios = axiosLib.create({ timeout: 25000, headers: { 'User-Agent': UA } });
    providerAxios.create = (config = {}) => axiosLib.create({ timeout: 25000, ...config, headers: { 'User-Agent': UA, ...(config.headers || {}) } });
    const wrappedFetch = (input, options = {}) => {
      const headers = new Headers(options.headers || {});
      if (!headers.has('User-Agent')) headers.set('User-Agent', UA);
      const signal = options.signal || AbortSignal.timeout(25000);
      return fetch(input, { ...options, headers, signal });
    };
    const safeRequire = (name) => {
      switch (name) {
        case 'cheerio': case 'cheerio-without-node-native': case 'react-native-cheerio': return nuvioCheerio;
        case 'crypto-js': if (CryptoJS) return CryptoJS; throw new Error('crypto-js is unavailable; install Hikari dependencies again');
        case 'axios': return providerAxios;
        case 'crypto': case 'node:crypto': return nodeCrypto;
        case 'url': case 'node:url': return nodeUrl;
        case 'querystring': case 'node:querystring': return nodeQuerystring;
        case 'buffer': case 'node:buffer': return nodeBuffer;
        case 'util': case 'node:util': return nodeUtil;
        case 'path': case 'node:path': return nodePath;
        case 'assert': case 'node:assert': return require('assert');
        case 'stream': case 'node:stream': return require('stream');
        case 'events': case 'node:events': return require('events');
        default: throw new Error(`Nuvio provider requested unsupported module: ${name}`);
      }
    };
    const sandbox = {
      module: mod, exports: mod.exports, console,
      fetch: wrappedFetch, URL, URLSearchParams, Headers, Request, Response, FormData,
      crypto: globalThis.crypto, Buffer: nodeBuffer.Buffer, atob, btoa,
      TextEncoder, TextDecoder, AbortController, AbortSignal,
      setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, clearImmediate, queueMicrotask,
      Promise, JSON, Math, Date, RegExp, Map, Set, WeakMap, WeakSet,
      cheerio: nuvioCheerio, CryptoJS, require: safeRequire,
      process: { platform: process.platform, version: process.version, env: {}, nextTick: process.nextTick.bind(process) },
    };
    sandbox.global = sandbox; sandbox.globalThis = sandbox; sandbox.self = sandbox; sandbox.window = sandbox;
    const context = vm.createContext(sandbox, { name: `nuvio:${id}` });
    vm.runInContext(code, context, { timeout: 10000, filename: `${id}.js` });
    const exported = mod.exports;
    const fn = (typeof exported === 'function' ? exported : null)
      || exported?.getStreams || exported?.default?.getStreams
      || (typeof exported?.default === 'function' ? exported.default : null)
      || sandbox.getStreams;
    if (typeof fn !== 'function') throw new Error('Provider does not export a getStreams function');
    const cfgs = store.settings?.nuvioConfig || {};
    const userCfg = cfgs[nuvioConfigKey(base, id)] || cfgs[id] || scraper.settings || {};
    let timer;
    const result = await Promise.race([
      Promise.resolve().then(() => fn(String(tmdbId), type, season, episode, userCfg)),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Provider timed out after 30 seconds')), 30000); }),
    ]).finally(() => clearTimeout(timer));
    const rows = Array.isArray(result) ? result : (Array.isArray(result?.streams) ? result.streams : []);
    return rows.filter(Boolean).map(stream => {
      const headers = stream.headers || stream.behaviorHints?.proxyHeaders?.request || {};
      const subtitles = (Array.isArray(stream.subtitles) ? stream.subtitles : []).map(sub => ({
        url: sub.url || sub.file, lang: sub.lang || sub.language || sub.label || sub.name || 'Subtitle',
        language: sub.language || sub.lang || sub.label || sub.name || 'Subtitle', headers: sub.headers,
      })).filter(sub => sub.url);
      return {
        ...stream, url: stream.url || stream.streamUrl || stream.link,
        title: stream.title || [stream.name, stream.quality].filter(Boolean).join(' · ') || scraper.name || id,
        name: stream.name || scraper.name || id, source: `Nuvio · ${scraper.name || id}`,
        headers, subtitles, quality: stream.quality,
        infoHash: stream.infoHash, fileIdx: stream.fileIdx, sources: stream.sources,
        externalUrl: stream.externalUrl, behaviorHints: stream.behaviorHints,
      };
    }).filter(stream => stream.url || stream.infoHash || stream.externalUrl);
  },

  getSettings(base, id) {
    const cfgs = store.settings?.nuvioConfig || {};
    return cfgs[nuvioConfigKey(base, id)] || cfgs[id] || {};
  },
  setSettings(base, id, value) {
    const repo = (store.nuvio || []).find(r => r.base === base);
    if (!repo?.scrapers?.some(sc => sc.id === id)) throw new Error('Nuvio provider was not found');
    const config = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Provider settings must be a JSON object');
    store.settings = { ...(store.settings || {}), nuvioConfig: { ...(store.settings?.nuvioConfig || {}), [nuvioConfigKey(base, id)]: config } };
    save(); return config;
  },

  tmdbCache: new Map(),
  async tmdbFor(rawId, type) {
    if (/^tmdb:/i.test(rawId)) return rawId.slice(5).split(':')[0];
    if (/^\d+$/.test(rawId)) return rawId;
    const ck = `${type}:${rawId}`;
    if (nuvio.tmdbCache.has(ck)) return nuvio.tmdbCache.get(ck);
    const j = await tmdbGet(`/find/${encodeURIComponent(rawId)}`, { external_source: 'imdb_id' });
    const rows = (type === 'movie' ? j.movie_results : j.tv_results) || [];
    if (!rows[0]) throw new Error(`TMDB could not resolve IMDb ID ${rawId}`);
    const tid = String(rows[0].id);
    nuvio.tmdbCache.set(ck, tid);
    return tid;
  },

  async runOne(base, scraperId, type, rawId) {
    const parts = String(rawId || '').split(':');
    const isTmdb = /^tmdb$/i.test(parts[0]);
    const rawBaseId = isTmdb ? `tmdb:${parts[1]}` : parts[0];
    const season = isTmdb ? parts[2] : parts[1], episode = isTmdb ? parts[3] : parts[2];
    const repo = (store.nuvio || []).find(r => r.base === base);
    const sc = repo?.scrapers?.find(x => x.id === scraperId);
    if (!sc || !sc.installed) return [];
    const tmdbId = await nuvio.tmdbFor(rawBaseId, type === 'movie' ? 'movie' : 'tv');
    const providerType = type === 'movie' ? 'movie' : 'tv';
    return nuvio.run(repo.base, sc, tmdbId, providerType, season ? Number(season) : undefined, episode ? Number(episode) : undefined);
  },

  async streams(type, rawId) {
    const parts = String(rawId || '').split(':');
    const isTmdb = /^tmdb$/i.test(parts[0]);
    const rawBaseId = isTmdb ? `tmdb:${parts[1]}` : parts[0];
    const season = isTmdb ? parts[2] : parts[1], episode = isTmdb ? parts[3] : parts[2];
    const aliases = nuvioTypeAliases(type);
    const active = (store.nuvio || []).flatMap(repo => (repo.scrapers || [])
      .filter(sc => sc.installed && (!Array.isArray(sc.supportedTypes) || !sc.supportedTypes.length || sc.supportedTypes.some(t => aliases.includes(String(t).toLowerCase()))))
      .map(sc => ({ repo, sc })));
    if (!active.length) return [];
    let tmdbId;
    try { tmdbId = await nuvio.tmdbFor(rawBaseId, type === 'movie' ? 'movie' : 'tv'); }
    catch (e) { return [{ error: `Nuvio: ${e.message}` }]; }
    const providerType = type === 'movie' ? 'movie' : 'tv';
    const results = await Promise.all(active.map(async ({ repo, sc }) => {
      try { return await nuvio.run(repo.base, sc, tmdbId, providerType, season ? Number(season) : undefined, episode ? Number(episode) : undefined); }
      catch (e) { console.error(`[Nuvio] ${sc.name || sc.id}:`, e); return [{ error: `${sc.name || sc.id}: ${e.message}` }]; }
    }));
    return results.flat();
  }
};

// ---- CloudStream repos (browse + download; .cs3 are Android DEX and need a JVM/Android runtime) ----
const cs3 = {
  async addRepo(url) {
    let u = rawGh(url.trim()); if (!u.endsWith('.json')) u = u.replace(/\/+$/, '') + '/repo.json';
    const repo = await getJson(u); let plugins = repo.plugins || [];
    for (const l of repo.pluginLists || []) plugins = plugins.concat(await getJson(l));
    const old = store.cs3.find(r => r.url === u);
    store.cs3 = store.cs3.filter(r => r.url !== u).concat({ url: u, name: repo.name || u, icon: repo.iconUrl || repo.icon || repo.logo || repo.avatar || null, plugins: plugins.map(p => ({ name: p.name, internalName: p.internalName, url: p.url, version: p.version, description: p.description, authors: p.authors, iconUrl: p.iconUrl || p.icon || p.logo || null, icon: p.icon || p.iconUrl || p.logo || null, tvTypes: p.tvTypes, installed: !!(old && old.plugins.find(o => o.name === p.name && o.installed)) })) }); save(); return store.cs3;
  },
  async install(repoUrl, name) {
    const repo = store.cs3.find(r => r.url === repoUrl);
    const p = repo && repo.plugins.find(x => x.name === name);
    if (!p) throw new Error('Extension not found in this repo');
    const file = path.join(dataDir(), 'cs3', `${p.internalName || p.name}.cs3`);
    // Toggle: the button says Install / Uninstall for the same entry.
    if (p.installed && fs.existsSync(file)) {
      try { fs.unlinkSync(file); } catch {}
      p.installed = false; save(); return store.cs3;
    }
    const dir = path.join(dataDir(), 'cs3'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(await (await httpFile(p.url)).arrayBuffer())); p.installed = true; save(); return store.cs3;
  }
};

// ---- Player header injection + Universal Local Stream Proxy (redirects, headers, cookies, disguised HLS, embed extraction) ----
const streamHeaders = new Map();
let activeStreamHeaders = null;
function setupHeaders() {
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    try {
      const origin = new URL(d.url).origin;
      const h = streamHeaders.get(origin) || (playerOpen && !/^127\.0\.0\.1$/.test(new URL(d.url).hostname) ? activeStreamHeaders : null);
      if (h) Object.assign(d.requestHeaders, h);
      const orig = d.requestHeaders.Origin || d.requestHeaders.origin;
      if (orig && /^(file:\/\/|null)$/i.test(orig)) {
        const ref = (h && (h.Referer || h.referer)) || d.requestHeaders.Referer || d.requestHeaders.referer;
        delete d.requestHeaders.Origin; delete d.requestHeaders.origin;
        if (ref) { try { d.requestHeaders.Origin = new URL(ref).origin; } catch {} }
      }
    } catch {}
    cb({ requestHeaders: d.requestHeaders });
  });
}

const nodeHttp = require('http'), nodeHttps = require('https'), nodeZlib = require('zlib');
function decodeCompressed(buf, enc) {
  const e = String(enc || '').toLowerCase();
  try {
    if (e.includes('gzip')) return nodeZlib.gunzipSync(buf);
    if (e.includes('br')) return nodeZlib.brotliDecompressSync(buf);
    if (e.includes('deflate')) return nodeZlib.inflateSync(buf);
  } catch {}
  return buf;
}
const insecureHttpsAgent = new nodeHttps.Agent({ rejectUnauthorized: false, keepAlive: true });
const insecureHttpAgent = new nodeHttp.Agent({ keepAlive: true });
const proxySessions = new Map();
let proxyServer = null, proxyPort = 0;

const b64uEnc = (s) => Buffer.from(String(s), 'utf8').toString('base64url');
const b64uDec = (s) => Buffer.from(String(s), 'base64url').toString('utf8');
const cleanReqHeaders = (raw) => {
  const out = {};
  for (const [k, v] of Object.entries(raw || {})) {
    if (!k || v == null) continue;
    const kl = k.toLowerCase();
    if (kl === 'host' || kl === 'content-length' || kl === 'connection' || kl === 'accept-encoding') continue;
    out[k] = String(v).replace(/[\r\n]/g, '');
  }
  if (!Object.keys(out).some(k => k.toLowerCase() === 'user-agent')) out['User-Agent'] = UA;
  return out;
};

async function cookiesForUrl(targetUrl) {
  try {
    const c1 = await cfSes().cookies.get({ url: targetUrl }).catch(() => []);
    const c2 = await session.defaultSession.cookies.get({ url: targetUrl }).catch(() => []);
    const map = new Map();
    for (const c of [...c2, ...c1]) if (c && c.name) map.set(c.name, c.value);
    return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  } catch { return ''; }
}

function fetchUpstream(targetUrl, hdrs, rangeHeader, maxRedirects = 8, method = 'GET') {
  return new Promise((resolve, reject) => {
    let curUrl = targetUrl;
    let hops = 0;
    const cookieJar = new Map();
    const step = (u) => {
      let parsed;
      try { parsed = new URL(u); } catch (e) { return reject(e); }
      const isHttps = parsed.protocol === 'https:';
      const mod = isHttps ? nodeHttps : nodeHttp;
      const reqHeaders = { ...hdrs };
      if (rangeHeader) reqHeaders['Range'] = rangeHeader;
      if (cookieJar.size) {
        const extra = [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
        const existingKey = Object.keys(reqHeaders).find(k => k.toLowerCase() === 'cookie');
        reqHeaders[existingKey || 'Cookie'] = existingKey ? `${reqHeaders[existingKey]}; ${extra}` : extra;
      }
      const req = mod.request(parsed, {
        method,
        headers: reqHeaders,
        agent: isHttps ? insecureHttpsAgent : insecureHttpAgent,
        timeout: 25000,
      }, (res) => {
        const sc = res.headers['set-cookie'];
        if (Array.isArray(sc)) {
          for (const line of sc) {
            const pair = String(line).split(';')[0];
            const eq = pair.indexOf('=');
            if (eq > 0) cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
          }
        }
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < maxRedirects) {
          res.resume();
          hops++;
          try { curUrl = new URL(res.headers.location, u).href; } catch (e) { return reject(e); }
          return step(curUrl);
        }
        resolve({ res, req, finalUrl: curUrl });
      });
      req.on('timeout', () => { req.destroy(new Error('Upstream timeout')); });
      req.on('error', reject);
      req.end();
    };
    step(curUrl);
  });
}

function rewriteM3u8(text, baseUrl, tok) {
  const wrap = (ref) => {
    if (!ref || /^(data:|blob:)/i.test(ref)) return ref;
    try {
      const abs = new URL(ref, baseUrl).href;
      return `http://127.0.0.1:${proxyPort}/p?t=${encodeURIComponent(tok)}&u=${b64uEnc(abs)}`;
    } catch { return ref; }
  };
  return String(text || '').split(/\r?\n/).map(line => {
    const tr = line.trim();
    if (!tr) return line;
    if (tr.startsWith('#')) {
      return line.replace(/URI="([^"]+)"/gi, (_, u) => `URI="${wrap(u)}"`);
    }
    return wrap(tr);
  }).join('\n');
}

async function ensureStreamProxy() {
  if (proxyServer && proxyPort) return proxyPort;
  proxyServer = nodeHttp.createServer(async (clientReq, clientRes) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    };
    if (clientReq.method === 'OPTIONS') { clientRes.writeHead(204, cors); return clientRes.end(); }
    try {
      const u = new URL(clientReq.url, `http://127.0.0.1:${proxyPort}`);
      if (u.pathname !== '/p') { clientRes.writeHead(404, cors); return clientRes.end('Not found'); }
      const tok = u.searchParams.get('t'), encU = u.searchParams.get('u');
      const sess = proxySessions.get(tok);
      if (!sess || !encU) { clientRes.writeHead(404, cors); return clientRes.end('Invalid stream session'); }
      const targetUrl = b64uDec(encU);
      const hdrs = { ...sess.headers };
      if (!Object.keys(hdrs).some(k => k.toLowerCase() === 'cookie')) {
        const ck = await cookiesForUrl(targetUrl);
        if (ck) hdrs['Cookie'] = ck;
      }
      const reqMethod = clientReq.method === 'HEAD' ? 'HEAD' : 'GET';
      const { res: upRes, req: upReq, finalUrl } = await fetchUpstream(targetUrl, hdrs, clientReq.headers.range, 8, reqMethod);
      let aborted = false;
      clientReq.on('close', () => { aborted = true; try { upReq.destroy(); } catch {} });
      if (reqMethod === 'HEAD') {
        const outHdr = { ...cors };
        for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
          if (upRes.headers[k] != null) outHdr[k] = upRes.headers[k];
        }
        try { upReq.destroy(); } catch {}
        clientRes.writeHead(upRes.statusCode || 200, outHdr);
        return clientRes.end();
      }
      const ct = String(upRes.headers['content-type'] || '').toLowerCase();
      const ce = String(upRes.headers['content-encoding'] || '').toLowerCase();
      const upOk = upRes.statusCode >= 200 && upRes.statusCode < 300;
      const looksM3u8 = upOk && (/mpegurl|m3u8/i.test(ct) || /\.m3u8(\?|$)/i.test(finalUrl));
      const peekFirst = upOk && !looksM3u8 && (!ct || /text|octet|plain|unknown|json|css|javascript/i.test(ct));
      if (looksM3u8 || peekFirst) {
        const chunks = [];
        let total = 0, decidedStream = false;
        const flushAsPipe = (firstBuf) => {
          decidedStream = true;
          upRes.removeAllListeners('data');
          upRes.removeAllListeners('end');
          const outHdr = { ...cors };
          for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'content-encoding']) {
            if (upRes.headers[k] != null) outHdr[k] = upRes.headers[k];
          }
          clientRes.writeHead(upRes.statusCode || 200, outHdr);
          if (firstBuf && firstBuf.length) clientRes.write(firstBuf);
          upRes.pipe(clientRes);
        };
        upRes.on('data', (chunk) => {
          if (aborted || decidedStream) return;
          chunks.push(chunk); total += chunk.length;
          if (peekFirst && !ce && total >= 64) {
            const head = Buffer.concat(chunks).toString('utf8', 0, 64).replace(/^\uFEFF/, '');
            if (!/^\s*#EXTM3U/i.test(head)) {
              upRes.pause();
              const buf = Buffer.concat(chunks);
              chunks.length = 0;
              flushAsPipe(buf);
              upRes.resume();
              return;
            }
          }
          if (total > 4 * 1024 * 1024) {
            upRes.pause();
            const buf = Buffer.concat(chunks);
            chunks.length = 0;
            flushAsPipe(buf);
            upRes.resume();
          }
        });
        upRes.on('end', () => {
          if (aborted || decidedStream) return;
          const rawBuf = Buffer.concat(chunks);
          const decoded = decodeCompressed(rawBuf, ce);
          const raw = decoded.toString('utf8').replace(/^\uFEFF/, '');
          if (upOk && /^\s*#EXTM3U/i.test(raw)) {
            const rewritten = rewriteM3u8(raw, finalUrl, tok);
            clientRes.writeHead(200, { ...cors, 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' });
            clientRes.end(rewritten);
          } else {
            const outHdr = { ...cors };
            for (const k of ['content-type', 'content-range', 'accept-ranges']) {
              if (upRes.headers[k] != null) outHdr[k] = upRes.headers[k];
            }
            outHdr['content-length'] = rawBuf.length;
            if (ce) outHdr['content-encoding'] = upRes.headers['content-encoding'];
            clientRes.writeHead(upRes.statusCode || 200, outHdr);
            clientRes.end(rawBuf);
          }
        });
        upRes.on('error', () => { if (!clientRes.headersSent) { clientRes.writeHead(502, cors); clientRes.end(); } });
        return;
      }
      const outHdr = { ...cors };
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) {
        if (upRes.headers[k] != null) outHdr[k] = upRes.headers[k];
      }
      clientRes.writeHead(upRes.statusCode || 200, outHdr);
      upRes.pipe(clientRes);
    } catch (e) {
      if (!clientRes.headersSent) { clientRes.writeHead(502, cors); clientRes.end(String(e.message || e)); }
    }
  });
  await new Promise((res) => proxyServer.listen(0, '127.0.0.1', res));
  proxyPort = proxyServer.address().port;
  return proxyPort;
}

function embedCapture(url, headers = {}, timeoutMs = 12000) {
  const ses = cfSes();
  const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false } });
  try { win.webContents.setAudioMuted(true); } catch {}
  return new Promise((resolve) => {
    let done = false;
    const finish = (hit) => {
      if (done) return; done = true;
      clearTimeout(to);
      try { win.destroy(); } catch {}
      resolve(hit || null);
    };
    const to = setTimeout(() => finish(null), timeoutMs);
    const filter = { urls: ['http://*/*', 'https://*/*'] };
    const mediaRe = /\.(m3u8|mp4|webm|mkv|m4v)(\?|$|#)|\/master\.m3u8|\/playlist\.m3u8/i;
    const onReq = (d, cb) => {
      cb({ requestHeaders: d.requestHeaders });
      if (done) return;
      if (mediaRe.test(d.url) && !/favicon|analytics|doubleclick|googlesyndication/i.test(d.url)) {
        finish({ url: d.url, headers: d.requestHeaders, isM3u8: /m3u8/i.test(d.url) });
      }
    };
    const onHeaders = (d, cb) => {
      cb({ responseHeaders: d.responseHeaders });
      if (done) return;
      const ct = String((d.responseHeaders && (d.responseHeaders['content-type'] || d.responseHeaders['Content-Type'])) || '').toLowerCase();
      if (/mpegurl|^video\/(mp4|webm|x-matroska|quicktime)/i.test(ct)) {
        finish({ url: d.url, headers: { Referer: url, 'User-Agent': UA }, isM3u8: /mpegurl/i.test(ct) });
      }
    };
    ses.webRequest.onBeforeSendHeaders(filter, onReq);
    ses.webRequest.onHeadersReceived(filter, onHeaders);
    win.on('closed', () => {
      try { ses.webRequest.onBeforeSendHeaders(filter, null); } catch {}
      try { ses.webRequest.onHeadersReceived(filter, null); } catch {}
    });
    win.webContents.on('did-finish-load', async () => {
      if (done) return;
      try {
        const src = await win.webContents.executeJavaScript(`(() => {
          const v = document.querySelector('video');
          if (v && v.currentSrc && /^https?:/i.test(v.currentSrc)) return v.currentSrc;
          if (v && v.src && /^https?:/i.test(v.src)) return v.src;
          const s = document.querySelector('video source, source');
          if (s && s.src && /^https?:/i.test(s.src)) return s.src;
          return null;
        })()`);
        if (src && !done) finish({ url: src, headers: { Referer: url, 'User-Agent': UA }, isM3u8: /\.m3u8/i.test(src) });
      } catch {}
    });
    const ref = headers.Referer || headers.referer || undefined;
    const ua = headers['User-Agent'] || headers['user-agent'] || UA;
    win.loadURL(url, { httpReferrer: ref, userAgent: ua }).catch(() => finish(null));
  });
}

const handlers = {
  'store:get': () => store,
  'settings:set': (s) => { const had = store.settings.tmdbKey; store.settings = { ...store.settings, ...s };
    if ('tmdbKey' in s && s.tmdbKey !== had) { try { delete store.settings.tmdbDead; } catch {} logInfo('TMDB key changed — dead-key list cleared, TMDB will be retried.'); }
    save(); return store.settings; },
  'remove': (kind, key) => { const k = { addon: ['addons', 'base'], scraper: ['scrapers', 'name'], nuvio: ['nuvio', 'base'], cs3: ['cs3', 'url'], hikari: ['hikari', 'url'] }[kind]; if (!k) throw new Error('Unknown item type: ' + kind); store[k[0]] = (store[k[0]] || []).filter(x => x[k[1]] !== key); save(); return store; },
  'stremio:add': stremio.add, 'stremio:catalog': stremio.catalog, 'stremio:meta': stremio.meta, 'stremio:streams': stremio.streams, 'stremio:streamsFor': stremio.streamsFor,
  'hikari:add': hikari.add, 'hikari:search': hikari.search, 'hikari:episodes': hikari.episodes, 'hikari:streams': hikari.streams,
  'nuvio:add': nuvio.addRepo, 'nuvio:install': nuvio.install, 'nuvio:uninstall': nuvio.uninstall, 'nuvio:streams': nuvio.streams, 'nuvio:runOne': nuvio.runOne, 'nuvio:settings:get': nuvio.getSettings, 'nuvio:settings:set': nuvio.setSettings,
  'cs3:add': cs3.addRepo, 'cs3:install': cs3.install,
  'player:headers': (url, headers) => {
    try {
      if (!url) { activeStreamHeaders = null; return true; }
      const cleaned = headers && Object.keys(headers).length ? cleanReqHeaders(headers) : null;
      if (cleaned) { streamHeaders.set(new URL(url).origin, cleaned); activeStreamHeaders = cleaned; }
      else activeStreamHeaders = null;
    } catch {}
    return true;
  },
  'player:prepare': async (item) => {
    const rawUrl = String((item && item.url) || '').trim();
    if (!rawUrl || /^(blob:|data:|http:\/\/127\.0\.0\.1)/i.test(rawUrl)) {
      return { url: rawUrl, isHls: !!(item && (item.isM3u8 || /\.m3u8(\?|$)/i.test(rawUrl))) };
    }
    let targetUrl = rawUrl;
    let hdrs = cleanReqHeaders((item && (item.headers || (item.behaviorHints && item.behaviorHints.proxyHeaders && item.behaviorHints.proxyHeaders.request))) || {});
    let isHls = !!(item && (item.isM3u8 || item.type === 'M3U8' || /\.m3u8(\?|$)/i.test(targetUrl)));
    if (!Object.keys(hdrs).some(k => k.toLowerCase() === 'cookie')) {
      const ck = await cookiesForUrl(targetUrl);
      if (ck) hdrs['Cookie'] = ck;
    }
    try {
      const { res, req, finalUrl } = await fetchUpstream(targetUrl, hdrs, null, 8, 'GET');
      targetUrl = finalUrl || targetUrl;
      const ct = String(res.headers['content-type'] || '').toLowerCase();
      const ce = String(res.headers['content-encoding'] || '').toLowerCase();
      const head = await new Promise((resolve) => {
        const chunks = []; let total = 0;
        const done = () => {
          try { req.destroy(); } catch {}
          const rawBuf = Buffer.concat(chunks);
          resolve(decodeCompressed(rawBuf, ce).toString('utf8', 0, 512).replace(/^\uFEFF/, ''));
        };
        res.on('data', c => { chunks.push(c); total += c.length; if (total >= 2048) done(); });
        res.on('end', done);
        res.on('error', done);
        setTimeout(done, 4500);
      });
      if (/text\/html/i.test(ct) && !/^\s*#EXTM3U/i.test(head)) {
        const cap = await embedCapture(targetUrl, hdrs, 12000);
        if (cap && cap.url) {
          targetUrl = cap.url;
          hdrs = cleanReqHeaders(cap.headers || hdrs);
          isHls = !!(cap.isM3u8 || /\.m3u8(\?|$)/i.test(targetUrl));
        }
      } else if (/^\s*#EXTM3U/i.test(head) || /mpegurl/i.test(ct)) {
        isHls = true;
      } else if (/^video\//i.test(ct)) {
        isHls = false;
      }
    } catch {}
    await ensureStreamProxy();
    const tok = nodeCrypto.randomBytes(8).toString('hex');
    proxySessions.set(tok, { headers: hdrs, ts: Date.now() });
    if (proxySessions.size > 80) proxySessions.delete(proxySessions.keys().next().value);
    return { url: `http://127.0.0.1:${proxyPort}/p?t=${tok}&u=${b64uEnc(targetUrl)}`, isHls, finalUrl: targetUrl };
  },
  // Profiles: swap the active store file. A missing file = brand-new user.
  'profile:switch': async (pid) => { pid = pidOk(pid); try { save(); } catch {} activeProfile = pid; load(); if (!store.addons.length) { try { await stremio.add('https://v3-cinemeta.strem.io'); } catch {} } save(); return store; },
  'profile:delete': (pid) => { pid = pidOk(pid); if (pid === 'default') return true; if (pid === activeProfile) { try { save(); } catch {} activeProfile = 'default'; load(); } try { fs.unlinkSync(storeFileFor(pid)); } catch {} return true; },
  // Internet subtitles (free keyless source: subf2m) + stream liveness probe.
  'subs:search': async ({ q, season, ep, lang }) => {
    const cheerio = require('cheerio');
    const get = async (u, ms) => { const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), ms || 12000); try { const r = await fetch(u, { headers: { 'User-Agent': UA }, signal: ctl.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); } finally { clearTimeout(to); } };
    const query = String(q || '').trim(); if (!query) return [];
    const wantLang = String(lang || 'english').toLowerCase();
    const LANGCODES = { english: ['en', 'eng'], hindi: ['hi', 'hin'], spanish: ['es', 'spa', 'es-419'], french: ['fr', 'fra', 'fre'], german: ['de', 'deu', 'ger'], portuguese: ['pt', 'por', 'pt-br'], arabic: ['ar', 'ara'], italian: ['it', 'ita'], dutch: ['nl', 'nld', 'dut'], russian: ['ru', 'rus'], turkish: ['tr', 'tur'], indonesian: ['id', 'ind'] };
    const codes = LANGCODES[wantLang] || [wantLang.slice(0, 2)];
    const langOk = (code, name) => { const c = String(code || '').toLowerCase(), n = String(name || '').toLowerCase(); if (wantLang === 'all') return true; if (c && codes.some(k => c === k || c.startsWith(k) || k.startsWith(c))) return true; return !!(n && (n.includes(wantLang) || wantLang.includes(n))); };
    const epOk = (rel) => { if (!(season && ep != null)) return true; const t = String(rel || ''); return new RegExp(`s0*${season}\\s*e0*${ep}\\b|^e0*${ep}\\b|ep(?:isode)?\\s*0*${ep}\\b`, 'i').test(t) || /complete|season|batch/i.test(t); };
    const out = [];
    const push = (o) => { if (out.length < 40 && o && o.url && !out.some(x => x.url === o.url)) out.push(o); };
    // Source 1: subf2m (archive downloads).
    try {
      const html = await get('https://subf2m.co/subtitles/searchbytitle?query=' + encodeURIComponent(query));
      let $ = cheerio.load(html);
      const titles = [];
      $('.search-result ul li .title a[href^="/subtitles/"]').each((_, a) => { const t = $(a).text().trim(), h = $(a).attr('href'); if (t && h && titles.length < 3 && !titles.some(x => x.href === h)) titles.push({ title: t, href: h }); });
      for (const t of titles) {
        try {
          $ = cheerio.load(await get('https://subf2m.co' + t.href));
          $('ul.sublist li.item').each((_, li) => {
            const langName = $(li).find('.topright .language').first().text().trim().toLowerCase();
            if (!langOk('', langName)) return;
            const rel = $(li).find('.vertical-middle').text().replace(/\s+/g, ' ').trim().slice(0, 160);
            const a = $(li).find('a.download[href]').first();
            if (!a.length) return;
            const url = 'https://subf2m.co' + a.attr('href');
            if (!epOk(rel)) return;
            push({ label: `${langName || 'sub'} · ${rel || t.title}`.slice(0, 140), lang: langName, release: rel, url });
          });
        } catch {}
        if (out.length >= 40) break;
      }
    } catch {}
    // Source 2: subtitlecat — direct per-language .srt links, no archive needed.
    try {
      const html = await get('https://subtitlecat.com/index.php?search=' + encodeURIComponent(query));
      const $ = cheerio.load(html);
      const pages = [];
      $('table.sub-table a[href^="subs/"]').each((_, a) => { const h = $(a).attr('href'), t = $(a).text().trim(); if (h && t && pages.length < 6 && !pages.some(x => x.href === h)) pages.push({ href: h.startsWith('http') ? h : 'https://subtitlecat.com/' + h, title: t }); });
      const cands = pages.filter(p => epOk(p.title)).slice(0, 4);
      for (const p of (cands.length ? cands : pages.slice(0, 2))) {
        try {
          const $d = cheerio.load(await get(p.href));
          $d('.sub-single').each((_, el) => {
            const spans = $d(el).find('span');
            const nm = (spans.eq(1).text() || '').trim();
            const code = (($d(el).find('img.flag').attr('alt') || '').trim());
            const dl = $d(el).find('a[id^="download_"][href$=".srt"]').first();
            if (!dl.length) return;
            if (!langOk(code, nm)) return;
            const href = dl.attr('href');
            const abs = href.startsWith('http') ? href : 'https://subtitlecat.com' + href;
            push({ label: `${(nm || code || 'sub').toLowerCase()} · ${p.title}`.slice(0, 140), lang: (nm || code).toLowerCase(), release: p.title, url: abs });
          });
        } catch {}
        if (out.length >= 40) break;
      }
    } catch {}
    return out;
  },
  'subs:get': async (url) => {
    const zlib = require('zlib');
    const getBuf = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': UA }, redirect: 'follow' }); if (!r.ok) throw new Error('HTTP ' + r.status); const ct = (r.headers.get('content-type') || '').toLowerCase(); return { ct, buf: Buffer.from(await r.arrayBuffer()) }; };
    const assToVttText = (text) => {
      text = String(text || '').replace(/^\uFEFF/, '');
      if (/\[Script Info\]|Dialogue:/.test(text.slice(0, 2000))) {
        // light ASS → VTT: keep dialogue lines, strip override tags
        const lines = ['WEBVTT', ''];
        const t2s = (t) => { const m = String(t).trim().match(/(?:(\d+):)?(\d{1,2}):(\d{2})[.:](\d{2})/); if (!m) return null; return (+(m[1] || 0)) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 100; };
        const f2 = (s) => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = Math.floor(s) % 60, ms = Math.floor((s % 1) * 1000); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(ms).padStart(3, '0')}`; };
        for (const ln of text.split('\n')) {
          if (!ln.startsWith('Dialogue:')) continue;
          const parts = ln.split(','); if (parts.length < 10) continue;
          const a = t2s(parts[1]), b = t2s(parts[2]); if (a == null || b == null) continue;
          const tx = parts.slice(9).join(',').replace(/\{[^}]*\}/g, '').replace(/\\N/g, ' ').trim();
          if (tx) lines.push(`${f2(a)} --> ${f2(b)}`, tx, '');
        }
        return lines.join('\n');
      }
      return 'WEBVTT\n\n' + text.replace(/\r/g, '').replace(/(\d+:\d+:\d+),(\d+)/g, '$1.$2');
    };
    const baseOf = (u) => { try { return decodeURIComponent(String(u).split('/').pop().split('?')[0]).replace(/\.[^.]+$/, '').slice(0, 80) || 'subtitle'; } catch { return 'subtitle'; } };
    const fromZip = (buf) => {
      const view = (o) => buf.readUInt32LE(o);
      let eocd = -1;
      for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (view(i) === 0x06054b50) { eocd = i; break; }
      if (eocd < 0) throw new Error('Not a subtitle archive');
      const count = buf.readUInt16LE(eocd + 10); let p = view(eocd + 16); const files = [];
      for (let k = 0; k < count; k++) {
        if (view(p) !== 0x02014b50) break;
        const flag = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), csize = view(p + 24);
        const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
        const name = buf.toString('utf8', p + 46, p + 46 + nlen);
        if (!(flag & 1)) files.push({ name, method, csize, lho: view(p + 42) });
        p += 46 + nlen + elen + clen;
      }
      const pick = files.find(f => /\.srt$/i.test(f.name)) || files.find(f => /\.(srt|ass|ssa|vtt|sub)$/i.test(f.name)) || files[0];
      if (!pick) throw new Error('Archive has no subtitles');
      const lp = pick.lho; if (view(lp) !== 0x04034b50) throw new Error('Bad archive data');
      const dd = buf.slice(lp + 30 + buf.readUInt16LE(lp + 26) + buf.readUInt16LE(lp + 28), lp + 30 + buf.readUInt16LE(lp + 26) + buf.readUInt16LE(lp + 28) + pick.csize);
      const text = (pick.method === 8 ? zlib.inflateRawSync(dd) : dd).toString('utf8').replace(/^\uFEFF/, '');
      return { label: pick.name.replace(/\.[^.]+$/, '').slice(0, 80), vtt: assToVttText(text) };
    };
    const fromBuffer = (ct, buf, u) => {
      const magic = buf.slice(0, 2).toString();
      if (/zip|octet|download/i.test(ct) || magic === 'PK') return fromZip(buf);
      const head = buf.toString('utf8', 0, 12000);
      if (/WEBVTT|Dialogue:|\[Script Info\]|-->|\d{2}:\d{2}:\d{2}[,.]\d{2,3}/.test(head)) {
        return { label: baseOf(u), vtt: assToVttText(buf.toString('utf8')) };
      }
      return null; // not a subtitle file — caller resolves landing-page links
    };
    let first = await getBuf(url);
    let done = fromBuffer(first.ct, first.buf, url);
    if (done) return done;
    // landing page — find the real file link (.zip, subf2m download path, or direct .srt)
    const html = first.buf.toString('utf8');
    const m = html.match(/href="([^"]+\.zip[^"]*)"/i) || html.match(/href="(\/subtitles\/[^"]*\/download)"/i) || html.match(/href="([^"]+\.srt[^"]*)"/i);
    if (!m) throw new Error('No subtitle file found');
    let u2 = m[1];
    try { u2 = new URL(u2, url).href; } catch {}
    const second = await getBuf(u2);
    done = fromBuffer(second.ct, second.buf, u2);
    if (done) return done;
    throw new Error('No subtitle file found');
  },
  'player:probe': async (url, headers) => {
    const t0 = Date.now();
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 9000);
    try {
      const hdrs = cleanReqHeaders(headers);
      if (!Object.keys(hdrs).some(k => k.toLowerCase() === 'cookie')) {
        const ck = await cookiesForUrl(url);
        if (ck) hdrs['Cookie'] = ck;
      }
      let r = await fetch(url, { method: 'HEAD', headers: hdrs, redirect: 'follow', signal: ctl.signal }).catch(() => null);
      if (!r || !r.ok) r = await fetch(url, { headers: { ...hdrs, Range: 'bytes=0-1' }, redirect: 'follow', signal: ctl.signal });
      if (!r || !(r.ok || r.status === 206)) throw new Error('HTTP ' + (r && r.status));
      try { await r.arrayBuffer().catch(() => null); } catch {}
      return { ok: true, ms: Date.now() - t0 };
    } finally { clearTimeout(to); }
  },
  'open:external': (u) => shell.openExternal(u),
  'cache:get': (k) => catGet(k),
  'cache:getMany': (keys) => { const out = {}; for (const k of (keys || [])) out[k] = catGet(k); return out; },
};

let playerOpen = false;
Object.assign(handlers, {
  'player:state': (open) => { playerOpen = !!open; if (!playerOpen) activeStreamHeaders = null; return true; },
  'tmdb:find': async (q, type, year) => {
    const key = tmdbKey(), kind = type === 'movie' ? 'movie' : 'tv';
    const j = await getJson(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}${year ? `&year=${encodeURIComponent(year)}` : ''}`);
    const r = (j.results || [])[0]; if (!r) throw new Error('TMDB: no match');
    return { id: r.id, title: r.title || r.name, poster: tmdbImg(r.poster_path), backdrop: tmdbImg(r.backdrop_path, 'original'), rating: r.vote_average, year: (r.release_date || r.first_air_date || '').slice(0, 4), overview: r.overview };
  },
  'tmdb:credits': async (id, type) => {
    const key = tmdbKey(), kind = type === 'movie' ? 'movie' : 'tv';
    const [c, d] = await Promise.all([getJson(`https://api.themoviedb.org/3/${kind}/${id}/credits?api_key=${encodeURIComponent(key)}`), getJson(`https://api.themoviedb.org/3/${kind}/${id}?api_key=${encodeURIComponent(key)}`).catch(() => ({}))]);
    return { cast: ((c.cast || []).slice(0, 18)).map(p => ({ name: p.name, character: p.character, photo: tmdbImg(p.profile_path, 'w185') })), studios: ((d.production_companies || []).slice(0, 6)).map(s => ({ name: s.name, logo: tmdbImg(s.logo_path, 'w185') })) };
  },
  'meta:search': async (q) => {
    const key = tmdbKey(), out = [];
    for (const kind of ['tv', 'movie']) {
      try {
        const j = await getJson(`https://api.themoviedb.org/3/search/${kind}?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(q)}&page=1`);
        for (const r of (j.results || []).slice(0, 10)) out.push({ id: 'tmdb:' + r.id, tmdb: r.id, name: r.title || r.name, poster: tmdbImg(r.poster_path, 'w342'), backdrop: tmdbImg(r.backdrop_path, 'w780'), type: kind === 'movie' ? 'movie' : 'series', year: (r.release_date || r.first_air_date || '').slice(0, 4) });
      } catch {}
    }
    return out;
  },
  'tmdb:season': async (id, season) => {
    const key = tmdbKey();
    const j = await getJson(`https://api.themoviedb.org/3/tv/${id}/season/${season || 1}?api_key=${encodeURIComponent(key)}`);
    return (j.episodes || []).map(e => ({ n: e.episode_number, name: e.name, still: tmdbImg(e.still_path, 'w300'), overview: e.overview }));
  },
  // One call for the whole detail screen: credits, trailer, backdrops, recommendations, facts.
  'tmdb:full': async (id, type) => {
    const ck = `tf:${type === 'movie' ? 'movie' : 'tv'}:${id}`;
    const cached = catGet(ck); if (cached) return cached;
    const key = tmdbKey(), kind = type === 'movie' ? 'movie' : 'tv';
    const base = `https://api.themoviedb.org/3/${kind}/${id}?api_key=${encodeURIComponent(key)}`;
    const [d, c, v, im, rc] = await Promise.all([
      getJson(base),
      getJson(`${base}/credits?api_key=${encodeURIComponent(key)}`).catch(() => ({})),
      getJson(`${base}/videos?api_key=${encodeURIComponent(key)}`).catch(() => ({})),
      getJson(`${base}/images?api_key=${encodeURIComponent(key)}&include_image_language=en,null`).catch(() => ({})),
      getJson(`${base}/recommendations?api_key=${encodeURIComponent(key)}`).catch(() => ({})),
    ]);
    const trailer = ((v.results || []).find(x => x.type === 'Trailer' && x.site === 'YouTube') || (v.results || []).find(x => x.site === 'YouTube'));
    const runtime = type === 'movie' ? (d.runtime || null) : ((d.episode_run_time || [])[0] || null);
    const out = {
      meta: { title: d.title || d.name, poster: tmdbImg(d.poster_path), backdrop: tmdbImg(d.backdrop_path, 'w1280'), rating: d.vote_average,
        year: (d.release_date || d.first_air_date || '').slice(0, 4), overview: d.overview,
        genres: (d.genres || []).map(g => g.name), runtime, release: d.release_date || d.first_air_date || '' },
      facts: { status: d.status || '', release: d.release_date || d.first_air_date || '', runtime,
        director: ((c.crew || []).find(x => x.job === 'Director') || {}).name || '',
        seasons: d.number_of_seasons || null, episodes: d.number_of_episodes || null,
        budget: d.budget || 0, revenue: d.revenue || 0,
        countries: ((d.production_countries || []).map(x => x.name) || []).slice(0, 4), tagline: d.tagline || '' },
      cast: ((c.cast || []).slice(0, 18)).map(p => ({ name: p.name, character: p.character, photo: tmdbImg(p.profile_path, 'w185') })),
      studios: ((d.production_companies || []).slice(0, 6)).map(s => ({ name: s.name, logo: tmdbImg(s.logo_path, 'w185') })),
          networks: ((d.networks || []).slice(0, 6)).map(nw => ({ name: nw.name, logo: tmdbImg(nw.logo_path, 'w185') })),
      trailer: trailer ? { key: trailer.key, name: trailer.name, url: 'https://www.youtube.com/watch?v=' + trailer.key } : null,
          videos: (v.results || []).filter(x => x.site === 'YouTube').slice(0, 12).map(x => ({ key: x.key, name: x.name, type: x.type, url: 'https://www.youtube.com/watch?v=' + x.key, thumb: 'https://i.ytimg.com/vi/' + x.key + '/hqdefault.jpg' })),
      slides: ((im.backdrops || []).slice(0, 8)).map(b => tmdbImg(b.file_path, 'w1280')),
      shots: ((im.backdrops || []).slice(0, 15)).map(b => tmdbImg(b.file_path, 'w780')),
      recs: ((rc.results || []).slice(0, 12)).map(r => ({ id: r.id, title: r.title || r.name, poster: tmdbImg(r.poster_path, 'w342'), year: (r.release_date || r.first_air_date || '').slice(0, 4), rating: r.vote_average })),
    };
    catSet(ck, out);
    return out;
  },
  // Unified detail enrichment: TMDB when a working key exists (user key first,
  // built-in second), otherwise a keyless fallback (IMDb suggest -> Cinemeta)
  // so EVERY title from EVERY extension still gets cast/trailer/backdrops.
  'meta:full': async (name, type, year, imdbId, tmdbId) => {
    const kind = type === 'movie' ? 'movie' : 'tv';
    const ck = `mf:${kind}:${tmdbId || ''}:${imdbId || ''}:${String(name || '').toLowerCase()}:${year || ''}`;
    const cached = catGet(ck); if (cached) return cached;
    try {
      let id = (tmdbId != null && /^\d+$/.test(String(tmdbId))) ? Number(tmdbId) : null;
      if (!id && imdbId && /^tt\d+$/i.test(imdbId)) {
        try { const f = await tmdbGet(`/find/${imdbId}`, { external_source: 'imdb_id' });
          const rows = kind === 'movie' ? f.movie_results : f.tv_results; if (rows && rows[0]) id = rows[0].id; } catch {}
      }
      if (!id) {
        let r = null;
        for (const y of (year ? [String(year), ''] : [''])) {
          const j = await tmdbGet(`/search/${kind}`, { query: name || '', ...(y ? { year: y } : {}) });
          if ((j.results || []).length) { r = j.results[0]; break; }
        }
        if (!r) throw new Error('TMDB: no match');
        id = r.id;
      }
      const [d, c, v, im, rc] = await Promise.all([
        tmdbGet(`/${kind}/${id}`),
        tmdbGet(`/${kind}/${id}/credits`).catch(() => ({})),
        tmdbGet(`/${kind}/${id}/videos`).catch(() => ({})),
        tmdbGet(`/${kind}/${id}/images`, { include_image_language: 'en,null' }).catch(() => ({})),
        tmdbGet(`/${kind}/${id}/recommendations`).catch(() => ({})),
      ]);
        const trailer = ((v.results || []).find(x => x.type === 'Trailer' && x.site === 'YouTube') || (v.results || []).find(x => x.site === 'YouTube'));
        const runtime = type === 'movie' ? (d.runtime || null) : ((d.episode_run_time || [])[0] || null);
        const out = {
          src: 'tmdb', id,
          meta: { title: d.title || d.name, poster: tmdbImg(d.poster_path), backdrop: tmdbImg(d.backdrop_path, 'w1280'), rating: d.vote_average,
            year: (d.release_date || d.first_air_date || '').slice(0, 4), overview: d.overview, genres: (d.genres || []).map(g => g.name), runtime, release: d.release_date || d.first_air_date || '' },
          facts: { status: d.status || '', release: d.release_date || d.first_air_date || '', runtime,
            director: ((c.crew || []).find(x => x.job === 'Director') || {}).name || '',
            seasons: d.number_of_seasons || null, episodes: d.number_of_episodes || null,
            budget: d.budget || 0, revenue: d.revenue || 0,
            countries: ((d.production_countries || []).map(x => x.name) || []).slice(0, 4), tagline: d.tagline || '' },
          cast: ((c.cast || []).slice(0, 18)).map(p => ({ name: p.name, character: p.character, photo: tmdbImg(p.profile_path, 'w185') })),
          studios: ((d.production_companies || []).slice(0, 6)).map(s => ({ name: s.name, logo: tmdbImg(s.logo_path, 'w185') })),
          networks: ((d.networks || []).slice(0, 6)).map(nw => ({ name: nw.name, logo: tmdbImg(nw.logo_path, 'w185') })),
          trailer: trailer ? { key: trailer.key, name: trailer.name, url: 'https://www.youtube.com/watch?v=' + trailer.key } : null,
          videos: (v.results || []).filter(x => x.site === 'YouTube').slice(0, 12).map(x => ({ key: x.key, name: x.name, type: x.type, url: 'https://www.youtube.com/watch?v=' + x.key, thumb: 'https://i.ytimg.com/vi/' + x.key + '/hqdefault.jpg' })),
          slides: ((im.backdrops || []).slice(0, 8)).map(b => tmdbImg(b.file_path, 'w1280')),
          shots: ((im.backdrops || []).slice(0, 15)).map(b => tmdbImg(b.file_path, 'w780')),
          recs: ((rc.results || []).slice(0, 12)).map(r => ({ id: r.id, title: r.title || r.name, poster: tmdbImg(r.poster_path, 'w342'), year: (r.release_date || r.first_air_date || '').slice(0, 4), rating: r.vote_average })),
        };
        catSet(ck, out);
        return out;
      } catch (e) { logErr('meta:full TMDB path failed:', e.message); }
    // ---- Keyless fallback: IMDb suggest (no key) -> Cinemeta (no key, TMDB-sourced) ----
    logInfo(`meta:full keyless fallback for "${name}" (${type}${year ? ' ' + year : ''})`);
    try {
      const q = String(name || '').trim().toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, '_');
      if (!q) throw new Error('empty title');
      const sg = await getJson(`https://v2.sg.media-imdb.com/suggestion/${encodeURIComponent(q[0] || 'a')}/${encodeURIComponent(q)}.json`);
      const cands = (sg.d || []).filter(x => x && x.id && /^tt\d+$/.test(x.id));
      const pick = cands.find(x => /movie|feature/i.test(x.q || '') && type === 'movie') || cands.find(x => /tv|series/i.test(x.q || '') && type !== 'movie') || cands[0];
      if (!pick) throw new Error('IMDb suggest: no match');
      const cm = await getJson(`https://v3-cinemeta.strem.io/meta/${type === 'movie' ? 'movie' : 'series'}/${pick.id}.json`);
      const md = cm.meta || {}; if (!md.id) throw new Error('Cinemeta: no meta');
      const vids = Array.isArray(md.videos) ? md.videos : [];
      const out = {
        src: 'cinemeta', id: md.id, imdbId: pick.id,
        meta: { title: md.name, poster: md.poster, backdrop: md.background || md.poster, rating: md.imdbRating ? Number(md.imdbRating) : null,
          year: String(md.year || md.releaseInfo || '').slice(0, 4), overview: md.description, genres: md.genres || [], runtime: parseInt(md.runtime) || null, release: md.releaseInfo || '' },
        facts: { status: '', release: md.releaseInfo || '', runtime: parseInt(md.runtime) || null, director: (md.director || []).join(', '),
          seasons: null, episodes: type === 'movie' ? null : (vids.length || null), budget: 0, revenue: 0,
          countries: md.country ? [md.country] : [], tagline: md.slogan || '' },
        cast: (md.cast || []).slice(0, 18).map(n => ({ name: n, character: '', photo: '' })),
        studios: [], trailer: (md.trailers && md.trailers[0]) ? { key: '', name: 'Trailer', url: `https://www.youtube.com/watch?v=${md.trailers[0].source}` } : null,
        slides: [md.background, md.poster].filter(Boolean), shots: [md.background || md.poster].filter(Boolean),
        recs: [], seasonStills: vids.slice(0, 80).map(v => ({ n: v.episode || v.number, season: v.season, name: v.title || v.name, still: v.thumbnail || '', overview: v.overview || '' })),
      };
      catSet(ck, out);
      return out;
    } catch (e2) { logErr('meta:full keyless fallback failed:', e2.message); throw new Error(`No metadata found for "${name}" (${e2.message})`); }
  },
  // Episode stills for a TV season: TMDB when possible, else Cinemeta thumbnails.
  'meta:season': async (tmdbId, season, type, imdbId, name) => {
    const ck = `ms:${tmdbId || ''}:${imdbId || ''}:${season || 1}`;
    const cached = catGet(ck); if (cached) return cached;
    try {
      const j = await tmdbGet(`/tv/${tmdbId}/season/${season || 1}`);
      const out = (j.episodes || []).map(e => ({ n: e.episode_number, name: e.name, still: tmdbImg(e.still_path, 'w300'), overview: e.overview }));
      if (out.length) catSet(ck, out);
      return out;
    } catch (e) { logErr('meta:season TMDB path failed:', e.message); }
    try {
      const cm = await getJson(`https://v3-cinemeta.strem.io/meta/series/${imdbId}.json`);
      const vids = ((cm.meta || {}).videos || []).filter(v => !season || Number(v.season) === Number(season));
      const out = vids.map(v => ({ n: v.episode, name: v.title || v.name, still: v.thumbnail || '', overview: v.overview || '' }));
      if (out.length) catSet(ck, out);
      return out;
    } catch { return []; }
  },
});

Object.assign(handlers, {
  'log:get': () => logBuf.join('\n') || '(log is empty)',
  'log:clear': () => { logBuf.length = 0; return true; },
  // Where everything lives: helps diagnose AV-quarantined java, missing engines, etc.
  'diag:paths': () => {
    const out = {};
    try { out.java = bundledJava(); out.javaExists = !!out.java && fs.existsSync(out.java); } catch (e) { out.javaErr = e.message; }
    try { out.csArgs = bundledCsEngineArg(); } catch (e) { out.csErr = e.message; }
    try { out.hkLib = bundledHkLib(); out.hkExists = !!out.hkLib && fs.existsSync(out.hkLib); } catch (e) { out.hkErr = e.message; }
    try { out.dataDir = dataDir(); out.cs3dir = fs.existsSync(path.join(dataDir(), 'cs3')); out.hkdir = fs.existsSync(path.join(dataDir(), 'hikari')); } catch {}
    out.platform = process.platform; out.arch = process.arch; out.tmdbDeadKeys = tmdbDead(); out.tmdbKeyCount = tmdbKeys().length;
    return out;
  },
  // App identity for Settings › Diagnostics.
  'app:version': () => ({ version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.version, platform: process.platform, arch: process.arch }),
  // Check GitHub releases for a newer build. Stable = latest release; preview = newest non-draft (may be a prerelease).
  'update:check': async (channel) => {
    const cur = app.getVersion();
    const ch = channel || store.settings.updChannel || 'stable';
    const hdrs = { 'Accept': 'application/vnd.github+json' };
    let rel = null;
    if (ch === 'preview') {
      const list = await (await http('https://api.github.com/repos/codegeasse1/lumin-Hikari/releases?per_page=5', { headers: hdrs, timeoutMs: 20000, tries: 2 })).json();
      rel = (list || []).find(r => !r.draft) || null;
    } else {
      rel = await (await http('https://api.github.com/repos/codegeasse1/lumin-Hikari/releases/latest', { headers: hdrs, timeoutMs: 20000, tries: 2 })).json();
    }
    if (!rel || !rel.tag_name) throw new Error('No releases found');
    const latest = String(rel.tag_name).replace(/^v/, '');
    return { current: cur, latest, url: rel.html_url || '', update: cmpVer(latest, cur) > 0, notes: String(rel.body || '').slice(0, 2000) };
  },
  // Disk usage of everything the app stores, for Settings › Library.
  'data:usage': () => {
    const dd = dataDir();
    const rows = [
      ['Settings + library', path.join(dd, 'store.json')],
      ['Catalogue cache', catCacheFile()],
      ['CloudStream plugins', path.join(dd, 'cs3')],
      ['Hikari extensions', path.join(dd, 'hikari')],
      ['Nuvio scrapers', path.join(dd, 'nuvio')],
      ['Torrent downloads', path.join(app.getPath('temp'), 'hikari-torrents')],
    ].map(([label, p]) => ({ label, bytes: sizeOf(p) }));
    return { items: rows, total: rows.reduce((n, r) => n + r.bytes, 0) };
  },
  // Clear cached data. 'cache' = catalogue cache; 'torrents' = partial torrent downloads.
  'data:clear': async (kind) => {
    if (kind === 'cache') { try { fs.unlinkSync(catCacheFile()); } catch {} try { catCache = {}; } catch {} return true; }
    if (kind === 'torrents') {
      try { if (wt) { await new Promise(r => { try { wt.destroy(() => r()); } catch { r(); } }); wt = null; wtServer = null; } } catch {}
      try { fs.rmSync(path.join(app.getPath('temp'), 'hikari-torrents'), { recursive: true, force: true }); } catch {}
      return true;
    }
    throw new Error('Unknown data type: ' + kind);
  },
  // Hardware acceleration toggle (takes effect after restart).
  'hwaccel:get': () => !!store.settings.hwOff,
  'hwaccel:set': (off) => { store.settings.hwOff = !!off; save(); return { restartRequired: true }; },
  'app:restart': () => { try { app.relaunch(); } catch {} app.exit(0); return true; },
  // Nuvio catalogue rows (same concept as Hikari Android's NuvioScraper rows):
  // TMDB discover shelves; streams still resolve through installed Nuvio scrapers.
  'nuvio:rows': () => ([
    { id: 'trend', title: 'Trending', path: '/trending/all/week', type: 'all', params: {} },
    { id: 'popmov', title: 'Popular Movies', path: '/movie/popular', type: 'movie', params: {} },
    { id: 'topmov', title: 'Top Rated Movies', path: '/movie/top_rated', type: 'movie', params: {} },
    { id: 'nowmov', title: 'In Cinemas', path: '/movie/now_playing', type: 'movie', params: {} },
    { id: 'popser', title: 'Popular Series', path: '/tv/popular', type: 'series', params: {} },
    { id: 'topser', title: 'Top Rated Series', path: '/tv/top_rated', type: 'series', params: {} },
    { id: 'airser', title: 'Airing Today', path: '/tv/airing_today', type: 'series', params: {} },
    { id: 'anime', title: 'Popular Anime', path: '/discover/tv', type: 'series', params: { with_genres: '16', with_origin_country: 'JP', sort_by: 'popularity.desc' } },
  ]),
  'nuvio:catalog': async (rowId, page) => {
    const k = `nv:${rowId}|${Math.max(1, page || 1)}`;
    try {
      const rows = handlers['nuvio:rows']();
      const def = rows.find(r => r.id === rowId) || rows[0];
      const j = await tmdbGet(def.path, { ...def.params, page: Math.max(1, page || 1) });
      const items = ((j.results || []).filter(r => r.media_type !== 'person')).map(r => {
        const isTv = def.type === 'series' || r.media_type === 'tv' || (!r.title && !!r.name);
        return { id: `tmdb:${r.id}`, tmdb: r.id, name: r.title || r.name, poster: tmdbImg(r.poster_path, 'w342'),
          backdrop: tmdbImg(r.backdrop_path, 'w780'), type: isTv ? 'series' : 'movie',
          year: (r.release_date || r.first_air_date || '').slice(0, 4), rating: r.vote_average, overview: r.overview };
      });
      catSet(k, items); return items;
    } catch (e) { const c = catGet(k); if (c) return c; throw e; }
  },
});

try { load(); } catch {}
try { if (store.settings.hwOff && app.disableHardwareAcceleration) app.disableHardwareAcceleration(); } catch {}
// One-time move from the Lumen era: the product rename changes the userData
// folder, so copy the old library/settings/extensions over on first boot.
try {
  const cur = dataDir(), old = path.join(path.dirname(cur), 'Lumen');
  if (old !== cur && !fs.existsSync(path.join(cur, 'store.json')) && fs.existsSync(path.join(old, 'store.json'))) {
    fs.cpSync(old, cur, { recursive: true });
    logInfo('Migrated library from Lumen data folder.');
  }
} catch (e) { logErr('data migration:', e.message); }
app.whenReady().then(async () => {
  load();
  if (!store.addons.length) { try { await stremio.add('https://v3-cinemeta.strem.io'); } catch {} }
  for (const [ch, fn] of Object.entries(handlers)) ipcMain.handle(ch, async (_, ...a) => { try { return { ok: true, data: await fn(...a) }; } catch (e) { if (!/no match|not found|No .* found|no streams/i.test(e.message || '')) logErr(`[${ch}]`, e.message); return { ok: false, error: e.message }; } });
  logInfo('Hikari started. TMDB keys available:', tmdbKeys().length);
  try { app.userAgentFallback = UA; } catch {}
  setupHeaders();
  const isMac = process.platform === 'darwin';
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 980, minHeight: 640, backgroundColor: '#07080b',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 18, y: 14 } } : { titleBarOverlay: { color: '#07080b', symbolColor: '#e8eaf0', height: 40 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.setMenuBarVisibility(false); win.loadFile(path.join(__dirname, 'index.html'));
  win.on('close', (e) => { if (playerOpen) { e.preventDefault(); win.webContents.send('player:close'); } });
});
app.on('window-all-closed', () => app.quit());

// ---- Torrent engine (WebTorrent -> local HTTP stream) ----
let wt = null, wtServer = null;
handlers['torrent:start'] = async (infoHash, fileIdx, trackers) => {
  if (!wt) { const { default: WebTorrent } = await import('webtorrent'); wt = new WebTorrent(); wtServer = wt.createServer(); await new Promise(r => wtServer.listen(0, '127.0.0.1', r)); }
  const magnet = `magnet:?xt=urn:btih:${infoHash}` + (trackers || []).map(t => '&tr=' + encodeURIComponent(t)).join('');
  const torrent = wt.get(infoHash) || await new Promise((res, rej) => { const t = wt.add(magnet, { path: path.join(app.getPath('temp'), 'hikari-torrents') }); t.once('ready', () => res(t)); t.once('error', rej); setTimeout(() => rej(new Error('Torrent metadata timed out (no peers?)')), 45000); });
  const vids = torrent.files.filter(f => /\.(mp4|mkv|webm|avi|mov|m4v)$/i.test(f.name));
  const file = (fileIdx != null && torrent.files[fileIdx]) || vids.sort((a, b) => b.length - a.length)[0];
  if (!file) throw new Error('No video file in torrent');
  return { url: file.streamURL, name: file.name };
};
handlers['torrent:stats'] = () => wt ? { down: wt.downloadSpeed, peers: wt.torrents.reduce((n, t) => n + t.numPeers, 0) } : null;
app.on('before-quit', () => { flushCatCache(); try { wt && wt.destroy(); } catch {} try { proxyServer && proxyServer.close(); } catch {} });

// ---- CORS for media (enables audio processing + seek previews), mpv, filler, Discord RPC, watch party, CloudStream bridge ----
const { spawn } = require('child_process'), os = require('os');
app.whenReady().then(() => session.defaultSession.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
  const h = { ...d.responseHeaders }; for (const k of Object.keys(h)) if (/^access-control-allow-/i.test(k)) delete h[k];
  h['Access-Control-Allow-Origin'] = ['*']; h['Access-Control-Allow-Headers'] = ['*']; h['Access-Control-Allow-Methods'] = ['*']; cb({ responseHeaders: h });
}));
handlers['mpv:play'] = (o) => {
  const st = store.settings, sh = path.join(__dirname, 'shaders').replace('app.asar', 'app.asar.unpacked'), sep = process.platform === 'win32' ? ';' : ':';
  const S = (n) => path.join(sh, n + '.glsl'), args = [o.url, '--force-media-title=' + (o.title || 'Hikari'), '--start=' + Math.floor(o.pos || 0), '--keep-open=yes'];
  for (const [k, v] of Object.entries(o.headers || {})) { if (k && v != null) args.push(`--http-header-fields-append=${String(k).replace(/[\r\n]/g, '')}: ${String(v).replace(/[\r\n]/g, '')}`); }
  for (const s of o.subs || []) args.push('--sub-file=' + s);
  const mode = st.anime4k || 'off';
  if (mode === 'fast') args.push('--glsl-shaders=' + ['Anime4K_Clamp_Highlights', 'Anime4K_Restore_CNN_S', 'Anime4K_Upscale_CNN_x2_S'].map(S).join(sep));
  if (mode === 'hq') args.push('--glsl-shaders=' + ['Anime4K_Clamp_Highlights', 'Anime4K_Restore_CNN_M', 'Anime4K_Upscale_CNN_x2_M', 'Anime4K_AutoDownscalePre_x2', 'Anime4K_AutoDownscalePre_x4', 'Anime4K_Upscale_CNN_x2_S'].map(S).join(sep));
  if (st.interp) args.push('--interpolation', '--video-sync=display-resample', '--tscale=oversample');
  const p = spawn(st.mpvPath || 'mpv', args, { detached: true, stdio: 'ignore' });
  return new Promise((res, rej) => { p.on('error', () => rej(new Error('mpv not found. Install mpv or set its path in Settings.'))); p.on('spawn', () => { p.unref(); res(true); }); });
};
handlers['filler:get'] = async (title) => {
  const slug = title.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/\s+/g, '-'), $ = cheerio.load(await getText('https://www.animefillerlist.com/shows/' + slug));
  const out = { filler: [], mixed: [] };
  $('tr').each((_, tr) => { const c = $(tr).attr('class') || '', n = parseInt($(tr).find('td.Number').text(), 10); if (!n) return; if (/mixed/.test(c)) out.mixed.push(n); else if (/filler/.test(c)) out.filler.push(n); });
  return out;
};
let rpc = null;
handlers['rpc:set'] = async (a) => {
  const id = store.settings.discordId; if (!id) return false;
  try { if (!rpc) { const R = require('discord-rpc'); rpc = new R.Client({ transport: 'ipc' }); await rpc.login({ clientId: id }); }
    if (!a) return rpc.clearActivity(); await rpc.setActivity({ details: a.details, state: a.state, startTimestamp: new Date(), largeImageKey: a.image, instance: false }); } catch { rpc = null; } return true;
};

// ---- CloudStream JVM engine (headless bridge from cloudstream-desktop-unofficial) ----
let csProc = null, csSeq = 0, csBuf = '', csErr = '', csProviders = [];
let csStarting = null, csWant = false, csRestarts = 0, csLoadErrors = [];
const csPend = new Map();
const csFileLive = {}; // cs3 file path -> live provider names loaded from it
const csCall = (op, payload = {}, timeout = 90000) => new Promise((resolve, reject) => {
  if (!csProc) return reject(new Error('CloudStream engine is not running. Start it in Extensions.'));
  const id = ++csSeq, t = setTimeout(() => { csPend.delete(id); reject(new Error(`CloudStream engine timed out (${op})`)); }, timeout);
  csPend.set(id, { resolve, reject, t });
  try { csProc.stdin.write(JSON.stringify({ id, op, ...payload }) + '\n'); } catch (e) { clearTimeout(t); csPend.delete(id); reject(e); }
});
async function csStart() {
  csWant = true;
  if (csProc) return csProviders;
  // Singleflight: concurrent kicks (home poll + install + retry) must never
  // spawn two JVMs — the loser orphaned a process and wedged responses.
  if (csStarting) return csStarting;
  csStarting = _csStart().finally(() => { csStarting = null; });
  return csStarting;
}
async function _csStart() {
  if (csProc) return csProviders;
  let args = bundledCsEngineArg();
  let cwd = args ? path.dirname(args) : null;
  if (!args) {
    // Legacy advanced path: external CloudStream Desktop repo folder (hidden from normal UI).
    const repo = (store.settings && store.settings.csRepo) || '';
    const legacy = repo ? path.join(repo, 'desktop-app', 'build', 'lumen-bridge.args') : '';
    if (legacy && fs.existsSync(legacy)) { args = legacy; cwd = repo; }
  }
  if (!args) {
    // Engine ships separately from the first launch: Stremio/Hikari/Nuvio already work.
    // This error is shown in Extensions with a one-click setup hint, never a JDK prompt.
    logErr('CloudStream engine args file not found (bundled cs-engine missing?). Stremio, Hikari and Nuvio already work.');
    throw new Error('CloudStream engine files are missing from this install — reinstall Hikari. Stremio, Hikari and Nuvio already work.');
  }
  csErr = ''; csBuf = '';
  let launchArgs = args;
  try {
    const toJava = (s) => String(s || '').replace(/\\+/g, '/');
    const rawArgs = fs.readFileSync(args, 'utf8');
    const cpMatch = rawArgs.match(/-cp(?:\s+|\r?\n)+"([^"]+)"/);
    const baseDir = path.dirname(args);
    const libDir = path.join(baseDir, 'lib');
    const list = [];
    const seen = new Set();
    if (cpMatch) {
      for (const rawEntry of cpMatch[1].split(/[;:]/)) {
        const clean = toJava(rawEntry.trim());
        if (!clean) continue;
        const abs = toJava(path.isAbsolute(clean) ? clean : path.resolve(baseDir, clean));
        if (fs.existsSync(abs) && !seen.has(abs)) { seen.add(abs); list.push(abs); }
      }
    }
    if (fs.existsSync(libDir)) {
      for (const fn of fs.readdirSync(libDir).filter(f => f.endsWith('.jar'))) {
        const abs = toJava(path.join(libDir, fn));
        if (!seen.has(abs)) { seen.add(abs); list.push(abs); }
      }
    }
    if (!list.length && fs.existsSync(libDir)) list.push(toJava(path.join(libDir, '*')));
    if (list.length) {
      const runtimeArgs = path.join(dataDir(), 'cs-engine-runtime.args');
      fs.mkdirSync(dataDir(), { recursive: true });
      const content = `-Xmx1g\n-Djava.security.manager=allow\n-Djava.awt.headless=true\n-Dfile.encoding=UTF-8\n-cp\n"${list.join(path.delimiter)}"\ncom.lagradost.cloudstream3.desktop.bridge.LumenBridgeMain\n`;
      fs.writeFileSync(runtimeArgs, content, 'utf8');
      launchArgs = runtimeArgs;
    }
  } catch {}
  const p = spawn(javaBin(), ['@' + launchArgs], { cwd: cwd || path.dirname(args), stdio: ['pipe', 'pipe', 'pipe'] }); csProc = p;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { csBuf += d; let i; while ((i = csBuf.indexOf('\n')) >= 0) { const line = csBuf.slice(0, i); csBuf = csBuf.slice(i + 1);
    try { const m = JSON.parse(line), w = csPend.get(m.id); if (w) { clearTimeout(w.t); csPend.delete(m.id); m.ok ? w.resolve(m.data) : w.reject(new Error(m.error)); } } catch {} } });
  p.stderr.on('data', (d) => { const s = String(d); csErr = (csErr + s).slice(-4000); for (const ln of s.split('\n').filter(Boolean).slice(-5)) logErr('[cs-engine]', ln.slice(0, 300)); });
  p.on('error', (e) => { csErr = e.message; logErr('[cs-engine] spawn failed:', e.message, '— java was:', javaBin()); });
  p.on('exit', (code, signal) => {
    csProc = null; csProviders = [];
    logErr('[cs-engine] exited code=' + code + ' signal=' + signal + ' :: ' + csErr.split('\n').filter(Boolean).slice(-2).join(' '));
    for (const w of csPend.values()) { clearTimeout(w.t); w.reject(new Error('CloudStream engine stopped. ' + csErr.split('\n').filter(Boolean).slice(-2).join(' '))); } csPend.clear();
    // Unexpected death (crash/OOM/killed) self-heals: restart a few times with backoff.
    if (csWant && code !== 0 && csRestarts < 3) { csRestarts++; setTimeout(() => { csStart().then(() => { csRestarts = 0; logInfo('CloudStream engine recovered (' + csProviders.length + ' providers)'); }).catch((e) => logErr('CloudStream restart failed:', e.message)); }, 10000 * csRestarts); }
  });
  try { await csCall('ping', {}, 90000); } catch (e) { csErr = csErr || e.message; try { p.kill(); } catch {} throw new Error('Engine failed to start: ' + (csErr.split('\n').filter(Boolean).slice(-3).join(' ') || e.message)); }
  const dir = path.join(dataDir(), 'cs3'); fs.mkdirSync(dir, { recursive: true });
  // Loads run SEQUENTIALLY: the file->live attribution below diffs the provider
  // list before/after each file's own load, which is only meaningful one file
  // at a time. Parallel loads credited every provider to every file, so Home
  // resolved every installed plugin to whichever provider registered first.
  csLoadErrors = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.cs3'))) {
    const fp = path.join(dir, f), before = new Set(csProviders.map(p => p.name));
    try {
      const r = await csCall('plugin', { path: fp, trust: true /* universal Thread fix: never block on Disallowed java.lang.Thread (bridge also auto-retries) */ }, 120000);
      const after = Array.isArray(r) ? r : await csCall('providers').catch(() => csProviders);
      csProviders = after;
      const fresh = after.map(p => p.name).filter(n => !before.has(n));
      if (fresh.length) csFileLive[fp] = fresh;
    } catch (e) { csLoadErrors.push(f + ': ' + e.message); }
  }
  csLoadErrors = csLoadErrors.slice(-30);
  csProviders = await csCall('providers').catch(() => csProviders);
  persistCsLive();
  return csProviders;
}
// Persist file -> live-names so Home links installed plugins to live
// providers across restarts (matching survives the engine being down).
function csFileToPlugin(base) {
  for (const r of (store.cs3 || [])) for (const p of (r.plugins || [])) {
    if ((p.internalName || p.name) + '.cs3' === base) return p;
  }
  return null;
}
function persistCsLive() {
  try {
    for (const [fp, names] of Object.entries(csFileLive)) {
      const p = csFileToPlugin(path.basename(fp));
      if (p) p.liveNames = names;
    }
    save();
  } catch {}
}
const csItem = (provider) => (t) => { const j = (t && t.json) || t || {}; return { id: j.url || j.id, name: j.name || j.title, poster: j.posterUrl || j.poster || j.image || '', type: /movie/i.test(j.type || '') ? 'movie' : 'series', releaseInfo: provider, src: 'cs:' + provider }; };
handlers['cs:start'] = csStart;
handlers['cs:stop'] = () => { csWant = false; if (csProc) csProc.kill(); return true; };
handlers['cs:status'] = () => ({ running: !!csProc, starting: !!csStarting, providers: csProviders, errors: csLoadErrors.slice(-10), err: csErr.split('\n').filter(Boolean).slice(-3).join(' ') });
handlers['cs:search'] = async (provider, q, page) => (await csCall('search', { provider, query: q, page: Math.max(1, page || 1) })).map(csItem(provider));
handlers['cs:main'] = async (provider, name, data, horiz, page) => {
  const k = `cs:${provider}|${name}|${data}|${page || 1}`;
  try { const rs = ((await csCall('main', { provider, page: page || 1, name, data, horizontalImages: !!horiz })) || []).map(r => ({ name: r.name, items: (r.list || []).map(csItem(provider)) })); catSet(k, rs); return rs; }
  catch (e) { const c = catGet(k); if (c) return c; throw e; }
};
handlers['cs:details'] = async (provider, url) => {
  const dk = `csd:${provider}|${url}`;
  const cached = detailGet(dk); if (cached) return cached;
  const d = await csCall('details', { provider, url }); if (!d) throw new Error('Provider returned no details'); const j = d.json || {}; let list = [];
  if (Array.isArray(j.episodes)) list = j.episodes; else if (j.episodes && typeof j.episodes === 'object') for (const [k, v] of Object.entries(j.episodes)) list.push(...(v || []).map(e => ({ ...e, _dub: k })));
  const eps = list.map(e => ({ id: e.data, image: e.posterUrl || null, title: `${e.season != null ? 'S' + e.season : ''}${e.episode != null ? 'E' + e.episode : ''} ${e.name || ''}${e._dub ? ' · ' + e._dub : ''}`.trim() || 'Episode' }));
  if (!eps.length && j.dataUrl) eps.push({ id: j.dataUrl, title: j.name });
  const out = { meta: { name: j.name, poster: j.posterUrl, description: j.plot, year: j.year, genres: j.tags || [], type: /movie/i.test(j.type || '') ? 'movie' : 'series' }, eps };
  detailSet(dk, out);
  return out;
};
handlers['cs:links'] = async (provider, data) => {
  const r = await csCall('links', { provider, data }, 120000), subs = (r.subs || []).map(s => ({ url: s.url, lang: s.lang || 'Sub' }));
  return (r.links || []).map(l => ({ url: l.url, title: `${l.name || l.source || provider}${l.quality > 0 ? ' · ' + l.quality + 'p' : ''}`, source: 'CloudStream · ' + provider, headers: { ...(l.headers || {}), ...(l.referer ? { Referer: l.referer } : {}) }, subtitles: subs, isM3u8: !!(l.type === 'M3U8' || l.isM3u8 || /\.m3u8(\?|$)/i.test(l.url || '')), type: l.type || '' }));
};
const _csi = handlers['cs3:install'];
handlers['cs3:install'] = async (repoUrl, name) => {
  const r = await _csi(repoUrl, name);
  const p = store.cs3.find(x => x.url === repoUrl).plugins.find(x => x.name === name);
  if (p && p.installed) {
    // Instant install: return now, load into the engine in the background.
    // Home picks the catalogue up live; failures land in the engine log.
    logInfo(`Installed "${p.name}" — loading into engine in background…`);
    csStart().then(async () => {
      try {
        const fp = path.join(dataDir(), 'cs3', `${p.internalName || p.name}.cs3`), before = new Set(csProviders.map(x => x.name));
        await csCall('plugin', { path: fp, trust: true /* universal Thread fix */ }, 120000);
        csProviders = await csCall('providers').catch(() => csProviders);
        const fresh = csProviders.map(x => x.name).filter(n => !before.has(n));
        if (fresh.length) { p.liveNames = fresh; csFileLive[fp] = fresh; save(); }
        logInfo(`CloudStream provider live: ${p.name} (${csProviders.length} total)`);
      } catch (e) { csLoadErrors.push(`${p.internalName || p.name}.cs3: ` + e.message); logErr('cs3 install/load:', e.message); }
    }).catch(e => logErr('cs3 install/load:', e.message));
  }
  return r;
};
handlers['store:get'] = () => ({ ...store, csProviders, hkProviders, hkErrors, hikari: store.hikari || [] });
// Retry that actually reloads: starts a down engine, else re-loads every
// installed file in parallel so one fixed/failed extension can't wedge the rest.
handlers['hk:reload'] = async () => {
  await hkStart();
  await Promise.all(fs.readdirSync(hkJarDir()).filter(f => f.endsWith('.jar')).map(async (f) => {
    try { await hkLoadJar(path.join(hkJarDir(), f)); } catch (e) { hkErrors.push(f + ': ' + e.message); }
  }));
  hkErrors = hkErrors.slice(-30);
  hkProviders = await hkCall('providers').catch(() => hkProviders);
  return { providers: hkProviders, errors: hkErrors };
};
handlers['cs:reload'] = async () => {
  await csStart();
  const dir = path.join(dataDir(), 'cs3'); fs.mkdirSync(dir, { recursive: true });
  await Promise.all(fs.readdirSync(dir).filter(f => f.endsWith('.cs3')).map(async (f) => {
    try { await csCall('plugin', { path: path.join(dir, f), trust: true /* universal Thread fix: never block on Disallowed java.lang.Thread (bridge also auto-retries) */ }, 120000); }
    catch (e) { console.warn('cs3 reload failed', f, e.message); }
  }));
  csProviders = await csCall('providers').catch(() => csProviders);
  return csProviders;
};
// ---- Manual Cloudflare verification (globe button) ----
// Persistent session so a solved cf_clearance survives restarts. The engine's own
// WebView2 solver is enabled by default now (bridge sets ALLOW_CF_BYPASS), but when
// it is missing/disabled or the challenge needs a human (Turnstile/checkbox), the
// user clicks 🌐 next to the provider. We open the provider site visibly, let them
// solve, then inject the resulting cookies into the JVM CookieJar so the next
// main/search passes. Works for every present and future provider.
let cfSesReady = false;
const cfSes = () => {
  const ses = session.fromPartition('persist:cfverify');
  if (!cfSesReady) {
    cfSesReady = true;
    try { ses.setUserAgent(UA); } catch {}
    try {
      ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
        if (d.requestHeaders && d.requestHeaders['User-Agent'] && /Electron\//i.test(d.requestHeaders['User-Agent'])) {
          d.requestHeaders['User-Agent'] = UA;
        }
        cb({ requestHeaders: d.requestHeaders });
      });
    } catch {}
  }
  return ses;
};
function cfMainUrlFor(name) {
  // Resolve the provider's SITE url, never a repo/.cs3 file url.
  // Installed names ("IdlixProvider") often differ from live names ("Idlix"),
  // so: exact live -> liveNames/liveIds mapping -> fuzzy -> plugin mainUrl.
  // Stored file->live mappings can over-attribute (parallel loads credited
  // every provider to every file), so mapped candidates are best-matched by
  // name — never blindly the first. Returns null (caller throws) instead of a
  // github/raw file origin.
  const isSiteUrl = (u) => { try { const s = String(u || ''); if (!/^https?:\/\//i.test(s)) return false; if (/\.cs3($|\?)/i.test(s) || /\.jar($|\?)/i.test(s) || /\.json($|\?)/i.test(s)) return false; const h = new URL(s).hostname.toLowerCase(); return h !== 'github.com' && h !== 'raw.githubusercontent.com' && !h.endsWith('.github.io'); } catch { return false; } };
  const score = (q, live) => { const a = String(q || ''), b = String(live || '').toLowerCase(); if (!a || !b) return 9; if (b === a) return 0; const x = a.replace(/[^a-z0-9]+/g, ''), y = b.replace(/[^a-z0-9]+/g, ''); if (x && x === y) return 0; if (x && y && (x.includes(y) || y.includes(x))) return 1; return 2; };
  try {
    const n = String(name || '').toLowerCase();
    if (!n) return null;
    const liveCs = (csProviders || []).find(x => String(x.name || '').toLowerCase() === n);
    if (liveCs && liveCs.mainUrl) return liveCs.mainUrl;
    const liveHk = (hkProviders || []).find(x => String(x.id || '').toLowerCase() === n || String(x.name || '').toLowerCase() === n);
    if (liveHk && liveHk.mainUrl) return liveHk.mainUrl;
    for (const r of (store.cs3 || [])) for (const pl of (r.plugins || [])) {
      if (String(pl.name || '').toLowerCase() !== n) continue;
      const hits = (pl.liveNames || []).map(ln => (csProviders || []).find(x => x.name === ln)).filter(h => h && h.mainUrl);
      if (hits.length) { hits.sort((a, b2) => score(n, a.name) - score(n, b2.name)); return hits[0].mainUrl; }
      if (isSiteUrl(pl.mainUrl)) return pl.mainUrl;
    }
    for (const r of (store.hikari || [])) for (const pl of (r.plugins || [])) {
      if (String(pl.name || '').toLowerCase() !== n) continue;
      const hits = (pl.liveIds || []).map(lid => (hkProviders || []).find(x => x.id === lid)).filter(h => h && h.mainUrl);
      if (hits.length) { hits.sort((a, b2) => score(n, a.name || a.id) - score(n, b2.name || b2.id)); return hits[0].mainUrl; }
      if (isSiteUrl(pl.mainUrl)) return pl.mainUrl;
    }
    // Fuzzy: live "Idlix" <-> installed "IdlixProvider".
    const fuzzyCs = (csProviders || []).map(x => ({ x, s: score(n, x.name) })).filter(e => e.s <= 1 && e.x.mainUrl).sort((a, b2) => a.s - b2.s);
    if (fuzzyCs.length) return fuzzyCs[0].x.mainUrl;
    const fuzzyHk = (hkProviders || []).map(x => ({ x, s: Math.min(score(n, x.name), score(n, x.id)) })).filter(e => e.s <= 1 && e.x.mainUrl).sort((a, b2) => a.s - b2.s);
    if (fuzzyHk.length) return fuzzyHk[0].x.mainUrl;
  } catch {}
  return null;
}
async function cfOpenVerifyWindow(url) {
  const ses = cfSes();
  const win = new BrowserWindow({ show: true, width: 1280, height: 800, title: 'Verify / Login — complete verification or login, then close this window', webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  try { win.setMenuBarVisibility(false); } catch {}
  let lastUrl = url;
  const trackUrl = (_, u) => { if (u && /^https?:/i.test(u)) lastUrl = u; };
  try { win.webContents.on('did-navigate', trackUrl); win.webContents.on('did-redirect-navigation', trackUrl); } catch {}
  logInfo('CF verify window opened for ' + url + ' — solve the challenge, then close the window.');
  await win.loadURL(url, { userAgent: UA }).catch(e => logErr('CF verify load failed:', e.message));
  await new Promise((resolve) => { try { win.on('closed', resolve); } catch { resolve(); } });
  let cookies = [];
  try { cookies = await ses.cookies.get({}); } catch (e) { logErr('CF cookie read failed:', e.message); }
  const hosts = [];
  for (const u of [url, lastUrl]) { try { hosts.push(new URL(u).hostname.replace(/^www\./, '').toLowerCase()); } catch {} }
  const rel = cookies.filter(c => {
    const cd = String(c.domain || '').replace(/^\./, '').toLowerCase();
    if (!cd) return false;
    return hosts.some(h => h === cd || h.endsWith('.' + cd) || cd.endsWith('.' + h));
  });
  logInfo(`CF verify closed: ${cookies.length} cookies in session, ${rel.length} relevant. Injecting into engine…`);
  // Inject relevant cookies (cf_clearance + site session/login cookies) into the JVM so OkHttp passes.
  let injected = 0;
  try {
    if (rel.length && csProc) {
      const r = await csCall('setCookies', { url: lastUrl || url, cookies: rel.map(c => ({ name: c.name, value: c.value, domain: (c.domain || '').replace(/^\./, ''), path: c.path || '/', secure: !!c.secure, httpOnly: !!c.httpOnly, hostOnly: !!c.hostOnly, expirationDate: c.expirationDate })) }, 30000);
      injected = (r && r.injected) || 0;
    }
  } catch (e) { logErr('CF cookie inject failed (engine may lack setCookies op — update cs-engine):', e.message); }
  return { cookies: rel.length, injected };
}
handlers['cf:verify'] = async (providerName) => {
  const url = cfMainUrlFor(providerName);
  if (!url) throw new Error('No URL known for provider ' + providerName + ' — open Extensions to refresh providers first.');
  const r = await cfOpenVerifyWindow(url);
  // Drop cached empty rows so Home/Search refetch live immediately.
  try { const kk = Object.keys(catCache).filter(k => k.toLowerCase().includes(String(providerName).toLowerCase())); for (const k of kk) delete catCache[k]; } catch {}
  return { url, ...r };
};
handlers['cf:verifyUrl'] = async (url) => {
  if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('Provide a full https URL to verify.');
  const r = await cfOpenVerifyWindow(String(url));
  return { url, ...r };
};
handlers['cf:status'] = async () => {
  let st = { allowBypass: null, webviewAvailable: null };
  try { st = await csCall('cfStatus', {}, 15000); } catch (e) { st = { ...st, error: e.message }; }
  return st;
};
// ---- Backup & restore: one JSON file with every profile store.
// Binaries (.cs3/.jar) are re-downloaded from their repo URLs on import,
// so the file stays small and works across machines.
handlers['backup:export'] = async () => {
  const stores = {};
  try {
    for (const f of fs.readdirSync(dataDir()).filter(f => /^store(-.*)?\.json$/.test(f))) {
      try {
        const pid = f === 'store.json' ? 'default' : f.slice(6, -5);
        stores[pidOk(pid)] = JSON.parse(fs.readFileSync(path.join(dataDir(), f), 'utf8'));
      } catch {}
    }
  } catch (e) { throw new Error('Could not read settings: ' + e.message); }
  if (!Object.keys(stores).length) stores[activeProfile] = store;
  return { version: 1, app: 'hikari-desktop', exportedAt: new Date().toISOString(), stores };
};
handlers['backup:import'] = async (payload) => {
  const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
  if (!data || !data.stores || typeof data.stores !== 'object' || !Object.keys(data.stores).length)
    throw new Error('Not a Hikari backup file (missing stores).');
  for (const [pid, st] of Object.entries(data.stores)) {
    if (!st || typeof st !== 'object') continue;
    fs.writeFileSync(storeFileFor(pidOk(pid)), JSON.stringify(st, null, 2));
  }
  load();
  logInfo(`Backup restored (${Object.keys(data.stores).length} profiles) — re-downloading missing extensions…`);
  // Re-download any installed-but-missing binaries in the background.
  (async () => {
    try {
      const jobs = [];
      for (const st of Object.values(data.stores)) {
        for (const r of (st.cs3 || [])) for (const p of (r.plugins || [])) {
          if (!p.installed || !p.url) continue;
          const fp = path.join(dataDir(), 'cs3', `${p.internalName || p.name}.cs3`);
          if (!fs.existsSync(fp)) jobs.push((async () => {
            try { fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, Buffer.from(await (await httpFile(p.url)).arrayBuffer())); logInfo('Restored ' + path.basename(fp)); } catch (e) { logErr('Restore download failed for ' + p.name + ':', e.message); }
          })());
        }
        for (const r of (st.hikari || [])) for (const p of (r.plugins || [])) {
          if (!p.installed || !p.url) continue;
          const fp = path.join(dataDir(), 'hikari', String(p.name).replace(/[^\w.-]+/g, '_') + '.jar');
          if (!fs.existsSync(fp)) jobs.push((async () => {
            try { fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, Buffer.from(await (await httpFile(p.url)).arrayBuffer())); logInfo('Restored ' + path.basename(fp)); } catch (e) { logErr('Restore download failed for ' + p.name + ':', e.message); }
          })());
        }
      }
      await Promise.all(jobs);
      logInfo('Backup restore downloads finished — reloading engines…');
      try { await csStart(); } catch (e) { logErr('cs engine after restore:', e.message); }
      try { await hkStart(); } catch (e) { logErr('hk engine after restore:', e.message); }
    } catch (e) { logErr('Restore background job:', e.message); }
  })().catch(e => logErr('Restore background job:', e.message));
  return store;
};
// Engines start automatically and keep retrying in the background — the user never starts them by hand.
function autoStart(kind, fn, okMsg) {
  let tries = 0;
  const attempt = () => {
    tries++;
    fn().then(() => logInfo(okMsg())).catch((e) => {
      logErr(kind + ' auto-start attempt ' + tries + ' failed:', e.message);
      if (tries < 8) setTimeout(attempt, 15000 * tries);
      else logErr(kind + ' engine still down after ' + tries + ' tries. It will retry on next launch; Start button in Extensions is the manual fallback.');
    });
  };
  attempt();
}
app.whenReady().then(() => { if (store.settings.csAuto !== false && (bundledCsEngineArg() || store.settings.csRepo)) { logInfo('Auto-starting CloudStream engine…'); autoStart('CloudStream', csStart, () => `CloudStream engine live (${csProviders.length} providers)`); } });
app.on('before-quit', () => { try { csProc && csProc.kill(); } catch {} });

// ---- Hikari extension host (.jar extensions via the standalone hikari-runner) ----
let hkProc = null, hkSeq = 0, hkBuf = '', hkErr = '', hkProviders = [], hkErrors = [];
let hkStarting = null, hkWant = false, hkRestarts = 0;
const hkFileLive = {}; // jar path -> live provider ids loaded from it
const hkBridgeJars = {}; // jar path -> true when it bundles .cs3 for the CS engine
const hkPend = new Map(), hkMedia = new Map(), hkEps = new Map();
const keep = (m, k, v) => { m.set(k, v); if (m.size > 4000) m.delete(m.keys().next().value); };
const hkCall = (op, payload = {}, timeout = 120000) => new Promise((resolve, reject) => {
  if (!hkProc) return reject(new Error('Hikari engine is not running. Start it in Extensions.'));
  const id = ++hkSeq, t = setTimeout(() => { hkPend.delete(id); reject(new Error(`Hikari engine timed out (${op})`)); }, timeout);
  hkPend.set(id, { resolve, reject, t });
  try { hkProc.stdin.write(JSON.stringify({ id, op, ...payload }) + '\n'); } catch (e) { clearTimeout(t); hkPend.delete(id); reject(e); }
});
const mkRe = (p) => { try { return p.startsWith('(?i)') ? new RegExp(p.slice(4), 'i') : new RegExp(p); } catch { return /$^/; } };
// Hidden browser window: loads a page, returns requests matching the extension's capture regex (replaces Android WebView).
function wvCapture(m) {
  const ses = session.fromPartition('wv' + m.cid), main = mkRe(m.pattern), extras = (m.additional || []).map(mkRe), hits = [];
  const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.setAudioMuted(true);
  return new Promise((resolve) => {
    let done = false; const finish = () => { if (done) return; done = true; clearTimeout(t); try { win.destroy(); } catch {} resolve(hits); };
    const t = setTimeout(finish, m.timeout || 60000);
    ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (d, cb) => {
      cb({ requestHeaders: d.requestHeaders });
      const isMain = main.test(d.url), isExtra = !isMain && extras.some(r => r.test(d.url));
      if (isMain || isExtra) { hits.push({ url: d.url, headers: d.requestHeaders, main: isMain }); if (isMain) setTimeout(finish, 800); }
    });
    win.webContents.on('did-finish-load', () => { if (m.script) win.webContents.executeJavaScript(m.script).catch(() => {}); });
    win.loadURL(m.url, { httpReferrer: m.referer || undefined, userAgent: m.ua || undefined }).catch(() => {});
  });
}
// Rendered-HTML fetch for getStringSmart/getStringRendered: hidden window using the
// persistent cfverify session (so a manual 🌐 solve persists), returns outerHTML.
function wvRender(m) {
  const ses = cfSes();
  const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  try { win.webContents.setAudioMuted(true); } catch {}
  return new Promise((resolve) => {
    let done = false; const finish = async () => {
      if (done) return; done = true; clearTimeout(t);
      let html = '';
      try { html = await win.webContents.executeJavaScript('document.documentElement ? document.documentElement.outerHTML : document.body ? document.body.innerHTML : ""'); } catch {}
      try { win.destroy(); } catch {}
      resolve(html || '');
    };
    const t = setTimeout(finish, Math.min(m.timeout || 25000, 45000));
    win.webContents.on('did-finish-load', async () => {
      try { if (m.script) await win.webContents.executeJavaScript(m.script); } catch {}
      setTimeout(finish, 2500);
    });
    win.loadURL(m.url, { httpReferrer: m.referer || undefined, userAgent: m.ua || UA }).catch(() => {});
  });
}
const hkJarDir = () => { const d = path.join(dataDir(), 'hikari'); fs.mkdirSync(d, { recursive: true }); return d; };
const hkJarFile = (name) => path.join(hkJarDir(), name.replace(/[^\w.-]+/g, '_') + '.jar');
async function hkLoadJar(file) {
  const before = new Set(hkProviders.map(p => p.id));
  const r = await hkCall('load', { path: file }, 120000); hkProviders = r.providers;
  hkErrors = hkErrors.concat(r.errors || []).slice(-30);
  // Attribute live ids per jar so the UI links an installed plugin to its
  // live providers even when the names differ ("CNC Verse" vs "cnc|...").
  hkFileLive[file] = (hkProviders || []).map(p => p.id).filter(id => !before.has(id));
  hkBridgeJars[file] = !!(r && r.hasBridgedCs3);
  persistHkLive();
  // `.cs3`-bridged jars run through the CS engine: hand fresh extractions over.
  if (r && r.bridgedCs3 && r.bridgedCs3.length) await bridgeCs3ToCs(r.bridgedCs3);
  return r;
}
// Persist jar -> live-ids + bridged flags so Home links installed plugins to
// live providers across restarts (matching survives the engine being down).
function persistHkLive() {
  try {
    for (const r of (store.hikari || [])) for (const p of (r.plugins || [])) {
      const f = hkJarFile(p.name);
      if (hkFileLive[f]) p.liveIds = hkFileLive[f];
      p.bridgedCs = hkBridgeJars[f] === true;
    }
    save();
  } catch {}
}
// Load `.cs3` files extracted from Hikari jars into the running CS engine.
let bridgeQueue = Promise.resolve();
function bridgeCs3ToCs(paths) {
  const fresh = (paths || []).filter(p => p && fs.existsSync(p));
  if (!fresh.length) return bridgeQueue;
  bridgeQueue = bridgeQueue.then(async () => {
    await csStart();
    for (const f of fresh) {
      try { await csCall('plugin', { path: f, trust: true /* universal Thread fix: never block on Disallowed java.lang.Thread (bridge also auto-retries) */ }, 120000); }
      catch (e) { logErr('bridged cs3 load failed', path.basename(f), e.message); }
    }
    try { csProviders = await csCall('providers'); persistCsLive(); } catch {}
  }).catch(e => logErr('bridgeCs3ToCs failed:', e.message));
  return bridgeQueue;
}
// CloudStream engine's lib dir (cloudstream3 runtime the hk bridge needs on
// its classpath). Null when the engine bundle is missing.
const csLibDir = () => { try { const a = bundledCsEngineArg(); if (!a) return null; const d = path.join(path.dirname(a), 'lib'); return fs.existsSync(d) ? d : null; } catch { return null; } };
async function hkStart() {
  hkWant = true;
  if (hkProc) return hkProviders;
  // Singleflight: concurrent kicks must never spawn two JVMs.
  if (hkStarting) return hkStarting;
  hkStarting = _hkStart().finally(() => { hkStarting = null; });
  return hkStarting;
}
async function _hkStart() {
  if (hkProc) return hkProviders;
  const st = store.settings;
  const lib = (st.hikariLib && fs.existsSync(st.hikariLib) && st.hikariLib)
    || bundledHkLib()
    || (path.join(__dirname, '..', 'hikari-runner', 'build', 'install', 'hikari-runner', 'lib')).replace('app.asar', 'app.asar.unpacked');
  if (!fs.existsSync(lib)) { logErr('Hikari runner lib missing at', lib, '(bundled hikari-runner missing?)'); throw new Error('Hikari engine files are missing from this install — reinstall Hikari.'); }
  hkErr = ''; hkBuf = ''; hkErrors = [];
  const csLib = csLibDir();
  const cs3dir = path.join(dataDir(), 'cs3'); fs.mkdirSync(cs3dir, { recursive: true });
  const cp = [path.join(lib, '*')].concat(csLib ? [path.join(csLib, '*')] : []);
  // CloudStream runtime on the classpath: `.cs3`-bridged providers link
  // against it. Bridged wrappers are skipped (their plugins run in the CS
  // engine instead) — unless the engine bundle is missing, in which case the
  // wrappers still try in-process and report real errors.
  const args = ['-Xmx768m', '-Dlumen.home=' + dataDir(), '-Dhk.skipBridge=' + (csLib ? 'true' : 'false'), '-Dhk.bridgeDir=' + cs3dir, '-cp', cp.join(path.delimiter), 'com.hikari.runner.HikariRunnerMain'];
  const p = spawn(javaBin(), args, { stdio: ['pipe', 'pipe', 'pipe'] }); hkProc = p;
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => { hkBuf += d; let i; while ((i = hkBuf.indexOf('\n')) >= 0) { const line = hkBuf.slice(0, i); hkBuf = hkBuf.slice(i + 1); let m; try { m = JSON.parse(line); } catch { continue; }
    if (m.cb === 'webview') { const reply = (results) => { try { p.stdin.write(JSON.stringify({ op: 'cbresult', cid: m.cid, results }) + '\n'); } catch {} }; wvCapture(m).then(reply).catch(() => reply([])); continue; }
    if (m.cb === 'render') { const reply = (html) => { try { p.stdin.write(JSON.stringify({ op: 'cbresult', cid: m.cid, html: String(html || '') }) + '\n'); } catch {} }; wvRender(m).then(reply).catch(() => reply('')); continue; }
    const w = hkPend.get(m.id); if (w) { clearTimeout(w.t); hkPend.delete(m.id); m.ok ? w.resolve(m.data) : w.reject(new Error(m.error)); } } });
  p.stderr.on('data', (d) => { const s = String(d); hkErr = (hkErr + s).slice(-4000); for (const ln of s.split('\n').filter(Boolean).slice(-5)) logErr('[hk-engine]', ln.slice(0, 300)); });
  p.on('error', (e) => { hkErr = e.message; logErr('[hk-engine] spawn failed:', e.message, '— java was:', javaBin()); });
  p.on('exit', (code, signal) => {
    hkProc = null; hkProviders = [];
    logErr('[hk-engine] exited code=' + code + ' signal=' + signal + ' :: ' + hkErr.split('\n').filter(Boolean).slice(-2).join(' '));
    for (const w of hkPend.values()) { clearTimeout(w.t); w.reject(new Error('Hikari engine stopped. ' + hkErr.split('\n').filter(Boolean).slice(-2).join(' '))); } hkPend.clear();
    if (hkWant && code !== 0 && hkRestarts < 3) { hkRestarts++; setTimeout(() => { hkStart().then(() => { hkRestarts = 0; logInfo('Hikari engine recovered (' + hkProviders.length + ' providers)'); }).catch((e) => logErr('Hikari restart failed:', e.message)); }, 10000 * hkRestarts); }
  });
  try { await hkCall('ping', {}, 60000); } catch (e) { try { p.kill(); } catch {} throw new Error('Hikari engine failed to start: ' + (hkErr.split('\n').filter(Boolean).slice(-3).join(' ') || e.message)); }
  // Loads run SEQUENTIALLY so each jar's live-id attribution (before/after
  // diff in hkLoadJar) credits only that jar's own providers. Parallel loads
  // credited every provider to every file, pinning Home to one catalogue.
  for (const f of fs.readdirSync(hkJarDir()).filter(f => f.endsWith('.jar'))) {
    try { await hkLoadJar(path.join(hkJarDir(), f)); } catch (e) { hkErrors.push(f + ': ' + e.message); }
  }
  hkErrors = hkErrors.slice(-30);
  return hkProviders;
}
const hkItem = (provider) => (m) => { keep(hkMedia, provider + '|' + m.id, m); return { id: m.id, name: m.title, poster: m.posterUrl, type: m.type === 'MOVIE' ? 'movie' : 'series', releaseInfo: m.year || provider, src: 'hk:' + provider }; };
handlers['hk:start'] = hkStart;
handlers['hk:stop'] = () => { hkWant = false; if (hkProc) hkProc.kill(); return true; };
handlers['hk:status'] = () => ({ running: !!hkProc, starting: !!hkStarting, providers: hkProviders, errors: hkErrors, err: hkErr.split('\n').filter(Boolean).slice(-3).join(' ') });
handlers['hk:add'] = async (url) => {
  let u = url.trim(); const gh = u.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)\/?$/);
  if (gh) u = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/builds/repo-desktop.json`;
  const repo = await getJson(u); store.hikari = store.hikari || [];
  const plugins = (repo.plugins || []).filter(p => p.url && !/\.cs3$/i.test(p.url)).map(p => ({ name: p.name, url: p.url.replace(/\.hiki$/i, '.jar'), version: p.version, tvTypes: p.tvTypes, icon: p.iconUrl || p.icon || p.logo || null, iconUrl: p.iconUrl || p.icon || p.logo || null, installed: fs.existsSync(hkJarFile(p.name)) }));
  store.hikari = store.hikari.filter(r => r.url !== u).concat({ url: u, name: repo.name || u, icon: repo.iconUrl || repo.icon || repo.logo || null, plugins }); save(); return store.hikari;
};
handlers['hk:install'] = async (repoUrl, name) => {
  const repo = (store.hikari || []).find(r => r.url === repoUrl);
  const p = repo && repo.plugins.find(x => x.name === name);
  if (!p) throw new Error('Extension not found in this repo — re-add the repo and try again');
  if (!p.url) throw new Error(`Extension "${name}" has no download URL in this repo`);
  logInfo(`Downloading Hikari extension "${name}" from ${p.url}`);
  fs.writeFileSync(hkJarFile(name), Buffer.from(await (await httpFile(p.url)).arrayBuffer())); p.installed = true; save();
  // Instant install: return now, load into the engine in the background.
  // Home picks the catalogue up live; failures land in hkErrors -> FAILED rows.
  logInfo(`Installed "${name}" — loading into engine in background…`);
  hkStart().then(async () => {
    try {
      const r = await hkLoadJar(hkJarFile(name));
      if ((r.loaded || 0) > 0) logInfo(`Hikari provider live: ${name} (${hkProviders.length} total)`);
      else logErr(`Hikari "${name}" loaded 0 providers: ` + (r.errors || []).join('; ').slice(0, 300));
    } catch (e) { logErr('hk install/load:', e.message); hkErrors.push(name + '.jar: ' + e.message); hkErrors = hkErrors.slice(-30); }
  }).catch(e => { logErr('hk install/load:', e.message); });
  return store.hikari;
};
handlers['hk:uninstall'] = async (repoUrl, name) => {
  const jf = hkJarFile(name);
  try { fs.unlinkSync(jf); } catch {}
  // Sweep this jar's bridged `.cs3` copies so they stop loading in CS engine.
  try {
    const pre = 'hk-' + path.basename(jf, '.jar').replace(/[^A-Za-z0-9]+/g, '_') + '-';
    for (const f of fs.readdirSync(path.join(dataDir(), 'cs3'))) if (f.startsWith(pre)) fs.unlinkSync(path.join(dataDir(), 'cs3', f));
  } catch {}
  const p = (store.hikari || []).find(r => r.url === repoUrl).plugins.find(x => x.name === name);
  p.installed = false; p.liveIds = []; p.bridgedCs = false; save(); return store.hikari;
};
const _rm = handlers['remove'];
handlers['remove'] = (kind, key) => { if (kind === 'hikari') { store.hikari = (store.hikari || []).filter(r => r.url !== key); save(); return store; } return _rm(kind, key); };
handlers['hk:catalog'] = async (provider, catalogId, page) => {
  const k = `hk:${provider}|${catalogId}|${page || 1}`;
  try { const items = (await hkCall('catalog', { provider, catalogId, page: page || 1 })).map(hkItem(provider)); catSet(k, items); return items; }
  catch (e) { const c = catGet(k); if (c) return c; throw e; }
};
handlers['hk:search'] = async (provider, q, page) => (await hkCall('search', { provider, query: q, page: Math.max(1, page || 1) })).map(hkItem(provider));
handlers['hk:details'] = async (provider, mediaId) => {
  const dk = `hkd:${provider}|${mediaId}`;
  const cached = detailGet(dk); if (cached) return cached;
  const m = hkMedia.get(provider + '|' + mediaId) || { id: mediaId, title: '', type: 'UNKNOWN', genres: [], rawType: '' };
  const meta = await hkCall('meta', { provider, media: m }); keep(hkMedia, provider + '|' + mediaId, meta);
  const eps = await hkCall('episodes', { provider, media: meta });
  const list = (eps || []).map(e => { const eid = `${e.season}:${e.number}:${e.id}`; keep(hkEps, `${provider}|${mediaId}|${eid}`, e); return { id: eid, title: `S${e.season}E${e.number}${e.name ? ' · ' + e.name : ''}`, image: e.image || null }; });
  if (!list.length) list.push({ id: '__single__', title: meta.title || 'Play' });
  const out = { meta: { name: meta.title, poster: meta.posterUrl, description: meta.overview, year: meta.year, genres: meta.genres || [], type: meta.type === 'MOVIE' ? 'movie' : 'series' }, eps: list };
  detailSet(dk, out);
  return out;
};
handlers['hk:streams'] = async (provider, mediaId, eid) => {
  const m = hkMedia.get(provider + '|' + mediaId) || { id: mediaId, title: '', type: 'UNKNOWN', genres: [], rawType: '' };
  const ep = eid && eid !== '__single__' ? hkEps.get(`${provider}|${mediaId}|${eid}`) : null;
  const res = await hkCall('streams', { provider, media: m, episode: ep || undefined });
  return res.map(s => { const o = { title: s.name + (s.isMpd ? ' (DASH – use mpv)' : ''), source: 'Hikari · ' + provider, headers: s.headers, subtitles: s.subtitles, isM3u8: !!s.isM3u8, isMpd: !!s.isMpd };
    if (s.ytId) o.externalUrl = 'https://www.youtube.com/watch?v=' + s.ytId; else if (s.isTorrent || s.infoHash) { o.infoHash = s.infoHash; o.fileIdx = s.fileIdx; o.sources = (s.trackers || []).map(t => 'tracker:' + t); }
    else if (s.externalUrl) o.externalUrl = s.url; else o.url = s.url; return o; });
};
app.whenReady().then(() => { if (store.settings.hkAuto !== false) { logInfo('Auto-starting Hikari engine…'); autoStart('Hikari', hkStart, () => `Hikari engine live (${hkProviders.length} providers)`); } });
app.on('before-quit', () => { try { hkProc && hkProc.kill(); } catch {} });
