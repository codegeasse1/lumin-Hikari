# Lumen Desktop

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
| **Nuvio scrapers** | Repo `manifest.json` install, sandboxed `getStreams(tmdbId, type, season, episode)`. Requires a TMDB key (Settings). Written from the Nuvio plugin convention, not tested against every scraper. |
| **CloudStream `.cs3`** | Real execution through a headless JVM engine built from errorcode26/cloudstream-desktop-unofficial (see below). Search, Home rows, details, episodes and links all flow into Lumen's player. |

Only use sources you have the legal right to access. Lumen hosts no content.

## Layout
`src/main.js` engines + IPC · `src/preload.js` bridge · `src/index.html|styles.css|app.js` UI and player.

## Also included
Anime4K (Fast/HQ) and smooth-motion via mpv ("mpv ▶" button, set mpv path in Settings), anime filler markers, next episode (Shift+N), episode/source drawers (E/Q), night mode (D), seek previews, mini player, Discord Rich Presence (needs your own Discord app client ID), LAN watch party, keyboard navigation, drag-scroll rows.

## CloudStream JVM engine setup (one time)
Lumen does not contain the JVM code; it launches a small headless bridge added to the CloudStream Desktop repo.
1. Install **JDK 21**.
2. `git clone --recursive https://github.com/errorcode26/cloudstream-desktop-unofficial` (recursive is required for the `library` submodule).
3. Apply the bridge: `cloudstream-bridge/apply.sh <repo>` (or `apply.ps1 <repo>` on Windows). It copies `LumenBridgeMain.kt` and adds a `writeBridgeArgs` Gradle task.
4. In the repo run `./gradlew desktop-app:writeBridgeArgs` (builds everything, ~10+ min first time).
5. In Lumen: Extensions -> add a CloudStream repo, download plugins, then in "CloudStream engine" set the repo folder and press Start. Tick the providers you want searched.

Notes: plugins run inside the JVM process with your user's permissions. "Trust plugins" skips CloudStream Desktop's security verifier (needed if a plugin is rejected). Plugins that need a WebView resolver, DASH/MPD or DRM streams may not play. The bridge is based on the repo's PluginWorkerMain calls but was not compiled by me; if Gradle reports an error, send it back.

## Hikari extension host setup (one time)
Hikari desktop extensions (`repo-desktop.json`, `.jar` files from codegeasse1/hikari-extensions) are compiled JVM code, so Lumen runs them in a small standalone Java host.
1. Install **JDK 21**.
2. `cd hikari-runner && ./gradlew installDist` (Windows: `gradlew.bat installDist`). First build downloads Gradle and dependencies.
3. In Lumen -> Extensions -> "Hikari extensions": Start engine, add `https://github.com/codegeasse1/hikari-extensions`, install what you want, then tick providers to include in Search/Home. No providers are ticked by default (the repo contains adult-content sources).

Notes: the `anime`, `cncverse` and `phisher` bundles wrap CloudStream `.cs3` plugins and will report load problems here; install those `.cs3` through the CloudStream engine instead. Extensions that capture streams from a web page open a hidden browser window inside Lumen. `hikari-runner` vendors the SDK files (`HikariProvider.kt`, `HikariNet.kt`) from the hikari-extensions repo.
