# Hikari Desktop

Electron desktop client that unifies four extension ecosystems behind one UI and player.

## Run
```
npm install
npm start
```

## Build installers
- **Windows**: `npm run dist:win` (builds `x64` NSIS/MSI/ZIP and `ia32` NSIS/ZIP)
- **Linux**: `bash scripts/prepare-engines.sh && npm run dist:linux` (builds `x64`, `arm64`, and 32-bit `armv7l` AppImage / `.deb` / `.tar.gz`)
- **macOS**: `bash scripts/prepare-engines.sh && npm run dist:mac` (builds Intel `x64` and Apple Silicon `arm64` `.dmg` / `.zip`)

Multi-platform CI builds run automatically via `.github/workflows/release.yml`.

### Platform & architecture notes
| Platform | Supported Architectures | Notes |
|---|---|---|
| **Windows** | `x64` (64-bit), `ia32` (32-bit) | `x64` bundles Temurin JRE 21; `ia32` uses system Java 21 on `PATH` if Java extensions are used. |
| **Linux** | `x64` (64-bit), `arm64` (64-bit ARM), `armv7l` (32-bit ARM) | `x64` & `arm64` bundle Temurin JRE 21; `armv7l` uses system Java 21 on `PATH`. *(Note: 32-bit x86 `linux-ia32` was dropped by Electron after v3.1 and is not available in Electron 33.)* |
| **macOS** | `x64` (Intel Macs), `arm64` (Apple Silicon M1–M4) | Both bundle native Temurin JRE 21. *(All Electron-capable Intel Macs use 64-bit `x64`; Apple/Electron do not support 32-bit `darwin-ia32`.)* |

## Extension support
| Ecosystem | Status |
|---|---|
| **Stremio addons** | Full: manifest, catalogs, search, meta, streams, subtitles, proxy headers. Torrent (infoHash) streams play through a built-in WebTorrent engine. |
| **Library** | Continue watching with resume, My list, subtitle import (.srt/.vtt) and styling, PiP, stats overlay. |
| **Hikari extensions (.jar)** | Real execution via `hikari-runner`: Home rows, search, details, episodes, streams, torrents, and WebView captures through a hidden browser window. |
| **Hikari universal scrapers (JSON)** | HTML selector mode and JSON-API mode, per the Hikari README schema. |
| **Nuvio scrapers** | Repo `manifest.json` install, sandboxed `getStreams(tmdbId, type, season, episode)`. TMDB key is built in. |
| **CloudStream `.cs3`** | Real execution through a headless JVM engine built from errorcode26/cloudstream-desktop-unofficial + cloudstream-bridge/. Search, Home rows, details, episodes and links all flow into Hikari's player. |

Only use sources you have the legal right to access. Hikari hosts no content.
