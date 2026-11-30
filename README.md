# Hikari Desktop

Electron desktop client that unifies four extension ecosystems behind one UI and player.

## Run
```
npm install
npm start
```
Build installers: `npm run dist`

## Extension support (honest status)
| Ecosystem | Status |
|---|---|
| **Stremio addons** | Full: manifest, catalogs, search, meta, streams, subtitles, proxy headers. Torrent (infoHash) streams play through a built-in WebTorrent engine (untested here; needs peers). |
| **Library** | Continue watching with resume, My list, subtitle import (.srt/.vtt) and styling, PiP, stats overlay. |
| **Hikari extensions (.jar)** | Real execution via `hikari-runner` (below): Home rows, search, details, episodes, streams, torrents, and WebView captures through a hidden browser window. |
| **Hikari universal scrapers (JSON)** | HTML selector mode and JSON-API mode, per the Hikari README schema. |
| **Nuvio scrapers** | Repo `manifest.json` install, sandboxed `getStreams(tmdbId, type, season, episode)`. TMDB key is built in. |
| **CloudStream `.cs3`** | Real execution through a headless JVM engine built from errorcode26/cloudstream-desktop-unofficial (see below). Search, Home rows, details, episodes and links all flow into Hikari's player. |

Only use sources you have the legal right to access. Hikari hosts no content.

## Layout
`src/main.js` engines + IPC · `src/preload.js` bridge · `src/index.html|styles.css|app.js` UI and player.

## Also included
Anime4K (Fast/HQ) and smooth-motion via mpv ("mpv ▶" button, set mpv path in Settings), anime filler markers, next episode (Shift+N), episode/source drawers (E/Q), night mode (D), seek previews, mini player, Discord Rich Presence (needs your own Discord app client ID), LAN watch party, keyboard navigation, drag-scroll rows.

## CloudStream engine (prebuilt, zero setup)
No JDK, no repo folder, no build. The Windows installer ships a portable Java
runtime plus a prebuilt headless CloudStream engine:
1. In Hikari: Extensions -> CloudStream repo -> paste a repo link -> Add repo.
2. Open the repo, click **Install** on what you want. Providers appear
   automatically and the engine picks them up — no restarts, no paths.

If the engine is still preparing on first launch, Stremio, Hikari and Nuvio
already work; CloudStream lights up as soon as the engine finishes starting
(Status is shown in Extensions). Advanced overrides (custom engine folder or
java binary) live under the "Advanced" disclosure in Extensions.

## Hikari extension host (prebuilt, zero setup)
Hikari desktop extensions (`.jar`) run in the bundled `hikari-runner` with the
bundled Java runtime — no JDK to install:
1. In Hikari -> Extensions -> Hikari repo tab -> paste the repo link -> Add repo.
2. Open the repo, click **Install**. Providers are used in Search and Home
   automatically (untick one in the engine panel to hide it).

Notes: the `anime`, `cncverse` and `phisher` bundles wrap CloudStream `.cs3`
plugins and will report load problems here; install those `.cs3` through the
CloudStream engine instead. Extensions that capture streams from a web page
open a hidden browser window inside Hikari.
