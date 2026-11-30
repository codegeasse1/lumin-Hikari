# Nuvio provider compatibility notes

Hikari's Nuvio integration now targets the public Nuvio provider repository conventions documented by `yoruix/nuvio-providers`.

## Supported repository and provider formats

- `manifest.json` as an array (template/legacy format) or an object containing `scrapers`, `providers`, or `plugins`.
- GitHub repository URLs, GitHub `tree`/`blob` URLs, and direct raw/HTTP manifest URLs.
- GitHub `main` and `master` default branch discovery.
- Compiled CommonJS provider files exporting `getStreams`, including `module.exports`, `exports`, and default-export wrappers.
- Provider dependencies documented by the Nuvio ecosystem: `cheerio-without-node-native`, `crypto-js`, and `axios`.
- Common Node built-ins used by scrapers: `crypto`, `url`, `querystring`, `buffer`, `util`, `path`, `assert`, `stream`, and `events`.
- Movie/TV type aliases, `tmdb:<id>` identifiers, IMDb-to-TMDB lookup, optional per-provider JSON settings, stream headers, subtitles, external URLs, and torrent metadata.

## Storage and runtime safety

Provider files are stored by a repository-and-provider hash, so identical provider IDs in different repositories no longer overwrite each other. The runner has a synchronous VM execution limit and an asynchronous 30-second provider timeout. One provider failure is isolated and returned as an individual diagnostic instead of aborting the complete provider batch.

## Important limitations

No desktop application can guarantee that every third-party scraper will always return playable links. Provider sites, domains, APIs, encryption, anti-bot checks, and stream URLs change independently. Some providers may require modules or native/browser APIs not in the compatibility allowlist; Hikari reports the unsupported module rather than silently pretending it worked. Some links may require external playback or a specific codec/player.

The public Nuvio documentation also warns that providers can behave differently across runtime environments. Hikari runs providers in Node.js/Electron, not Nuvio's React Native/Hermes runtime. This avoids Hermes' dynamic-code `async` limitation, but it does not reproduce every mobile-only API.

## Validation performed for this source package

- JavaScript syntax validation (`node --check`) for all files in `src/`.
- Static inspection of the Yoru Nuvio manifest, build script, provider documentation, and representative compiled providers (including Vidlink, 4KHDHub, UHDMovies, AnimePahe, MovieBox, NetMirror, Vixsrc, and Vidnest).
- Static checks for the previously reported `closePlayer`, Extensions refresh, Watch Party metadata, and MPV header issues.

A full Electron launch, dependency installation, live provider network test, and real media playback test were not run in this environment. Run `npm install` and `npm start` on the target machine before publishing a release.
