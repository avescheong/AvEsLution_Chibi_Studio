# AvEsLuTion What-If-Born Chibi Studio (v4.3.5)

A commercial-grade, 9-step visual production studio and **closed-loop Google Drive + headless Python pipeline** for creating **“What If You Were Born as…?”** animated Chibi documentary videos for YouTube (`16:9`) and Shorts (`9:16`). Run locally in your browser with zero API keys (Gemini Bridge), take it offline on a USB drive with **Windows & macOS Portable Editions**, sync episodes and MP4 renders bidirectionally with any Google Drive folder, or deploy self-hosted with Docker.

- **Product Landing Page**: [avescheong.github.io/AvEsLution_Chibi_Studio](https://avescheong.github.io/AvEsLution_Chibi_Studio/) (hosted via GitHub Pages from `Product_website/`)
- **Aves Cheong Ecosystem Hub**: [avescheong.github.io/GitHub_Aves_Cheong](https://avescheong.github.io/GitHub_Aves_Cheong/)
- **AI Agent Entrypoint**: [`agent.md`](agent.md) & [`STUDIO_MANIFEST.json`](STUDIO_MANIFEST.json)

**Quick Jump:** [What’s New](#-whats-new-in-v435) · [9-Step Pipeline](#9-step-end-to-end-production-pipeline) · [Keyboard Shortcuts](#keyboard-shortcuts) · [Projects & Google Drive](#projects--google-drive-workflow) · [Getting Started](#getting-started) · [Portable Editions](#portable-editions-windows--macos) · [Headless CLI](#headless-cli-video-pipeline) · [Scripts](#scripts) · [Project Structure](#project-structure)

---

## ✨ What’s New in v4.3.5

### Closed-Loop Self-Hosted Google Drive Hardening
- **Export-Safe Production Container (`Dockerfile.studio` + `docker-compose.yml`)**: Ships `Dockerfile.studio` (`node:20-slim` + Python 3 + FFmpeg + Cairo + Liberation & Noto CJK fonts + `/usr/local/share/fonts/studio/` via `fc-cache -f` + `PYTHONDONTWRITEBYTECODE=1`) referenced by `docker-compose.yml` with a live `/api/health` healthcheck. Using `Dockerfile.studio` ensures AI Studio exports never drop an extensionless `Dockerfile`.
- **True Zero-Base64 Drive-Backed Rendering (`POST /api/drive/episodes/:slug/render`)**: Episodes synced to Google Drive can render directly on the server via the **Drive 1080p MP4** button in **Step 9 Export** — the server pulls `episode.manifest.json`, `storyboard.json`, `vo_manifest.json`, `sprites/*`, `sets/*`, and `vo/*` straight from Drive into `STUDIO_WORK_DIR`, runs `headless_runner.py --workers 2 --export-short --make-drive-preview`, streams live SSE progress over `/api/chibi/jobs/:id`, and uploads `output/*` + `RENDER_RECEIPT.json` back to Drive without ever sending large base64 payloads from the browser (legacy local renders also get a `60 MB` JSON safety cap).
- **Production-Hardened `server/driveClient.ts`**:
  - **Archive-Never-Delete (`99_Archive/`)**: Automatically copies prior `episode.manifest.json`, `storyboard.json`, and `RENDER_RECEIPT.json` into `99_Archive/<slug>/<ISO_timestamp>/` via Drive `files.copy` before overwriting.
  - **Retry + Jittered Exponential Backoff**: Automatically retries transient Drive HTTP `429`, `500`, `502`, `503`, and `504` responses (up to 3 retries) across metadata fetches and 8 MB resumable upload chunks.
  - **Optimistic Concurrency Guard (`409 Conflict`)**: Detects when another session or headless agent updated Drive after your last sync and prompts **Reload from Drive** vs **Force Overwrite** instead of silently clobbering edits.
  - **401 Token-Expiry Service Account Fallback**: If a browser OAuth token expires mid-render and `GOOGLE_SERVICE_ACCOUNT_JSON` / `GOOGLE_APPLICATION_CREDENTIALS` is configured on the host, the server transparently completes Drive uploads with the Service Account token.
  - **Shared Assets Sync (`POST /api/drive/sync-shared-assets`)**: Pulls missing `.ttf`/`.otf` fonts, SFX, callouts, and comic-fx from Drive `shared_assets/` into self-hosted containers and refreshes `fc-cache`.
- **Non-Destructive Code-Only Drive Sync (`npm run sync:drive`)**: `scripts/sync-code-to-drive.mjs` updates app code and `engine_v43/` in-place inside `GOOGLE_DRIVE_ROOT_FOLDER_ID` using `parentId = root` lookup and `PATCH` while strictly excluding `episodes/` and `99_Archive/` and preserving existing `.ttf`/`.otf` fonts in `shared_assets/fonts/`. Removed stale hardcoded subfolder IDs from `STUDIO_MANIFEST.json` (keeping permanent `driveRootFolderId` + `folders` name map).
- **Live Browser Preview Facing Parity (`stageFrameMath.ts`)**: Applies `applyMutualEyeLineFacing` (respecting sprite `naturalFacing` and actor `lockFacing`) inside both `LiveChibiPreview` and `browserVideoExporter` so live HTML5 Stage Editor previews match the Python renderer 1-to-1 when two actors are on screen or dragged past each other.

<details>
<summary><strong>Previous Release Highlights (v4.3.1 – v4.3.4)</strong></summary>

### v4.3.4
- **Creator Convenience & Workflow Upgrades**: Bounded 30-step Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), `Ctrl+S` quick save & active-work tab-close guard, in-UI `Faces → / ←` (`naturalFacing`) & `Lock Facing` controls, 1-click Gemini Bridge **Paste & Apply**, direct `_episode_package.zip` import & drag-and-drop, Step 8 power-user keyboard shortcuts / batch style actions / inline caption fix, unsynced Drive dot + 1-click Reconnect, Projects Drawer search/sort/rename, Step 9 Pre-Flight deep-link `Fix` buttons, portable auto-fallback ports (`3000–3010`) + optional `--bundle-node`, and removal of 7 legacy unmounted components.
- **Closed-Loop Engine & Staging Fixes**: 2-character mutual eye-line rule (`naturalFacing`, `lockFacing`), `0..1` → `1920×1080` coordinate normalization, `scale` → `height` sizing, `speech` → `speech_bubble` normalization, expanded `alpha_auditor.py` hair highlight protection (`cy = 0.04..0.56`), and duration-aware `<6.0 MB` Drive previews.

### v4.3.3
- **Real Headless QA Gates in `engine_v43/scripts/headless_runner.py`**: Automated Alpha Audit (`alpha_auditor.py` → `output/alpha_audit_sheet.png`, overrideable with `--skip-alpha-audit`), verbatim Caption Alignment (`caption_aligner.py` → fails if `missingCaptionWords > 0` or `captionOverlaps > 0`), standard `output/captions.srt` generation, and live FFmpeg `ebur128` LUFS measurement in `RENDER_RECEIPT.json`.
- **Production Container & Font Registration**: `node:20-slim` with `python3`, `python3-pip`, `ffmpeg`, `libcairo2-dev`, `pkg-config`, `fontconfig`, `fonts-liberation`, `fonts-noto-cjk`, `shared_assets/fonts/` installed into `/usr/local/share/fonts/studio/` via `fc-cache -f`, `PYTHONDONTWRITEBYTECODE=1`, and `npm run start:prod`.

### v4.3.2
- **In-App Google Drive Starting Folder Picker**: Click **Drive → Sign in with Google → Change Folder** to browse `My Drive`, select or create a folder (with confirmation), or paste a Drive folder link/ID — no `.env` editing required.
- **Visible Studio Version Tracking & Mobile Polish**: Version badge (`v4.3.5`) in the Top Bar and tab title, commented optional secrets in `.env.example`, and overflow-free Step 9 mobile layout.

### v4.3.1 (Closed-Loop Self-Hosted Google Drive Edition)
- **Bidirectional Google Drive Persistence & Sync (`server/driveClient.ts` + `src/utils/driveStorage.ts`)**: Browser OAuth or headless Service Account (`GOOGLE_SERVICE_ACCOUNT_JSON`), incremental SHA-256 diff uploads, explicit write confirmation dialogs, and 8 MB resumable chunk uploads for 1080p MP4 masters (`>4 MB`), 9:16 Shorts, `<6.0 MB` previews, 24-frame contact sheets, `captions.srt`, and `RENDER_RECEIPT.json`.
- **Headless Python Orchestrator & 1-to-1 Schema Parity**: `schema_adapter.py`, `headless_runner.py`, `check_env.py`, and `engine_v43/requirements.txt`.
- **Lightweight `episode.manifest.json` Format (v4.3.1)**: Decouples <50 KB episode metadata from binary sets/sprites/VO while staying 100% compatible with IndexedDB, `.json` backups, and Windows-safe `_episode_package.zip` exports (`versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, real DOS timestamps).
- **Root AI Agent Bootstrapper & Canonical Workspace**: `agent.md`, `STUDIO_MANIFEST.json`, `HANDOVER_CURRENT.md`, `episodes/`, `shared_assets/`, and `99_Archive/`.

</details>

---

## 9-Step End-to-End Production Pipeline

1. **Hero (`1. Hero`)** — Set aspect ratio (`YouTube + Short`, `16:9`, `9:16`) and runtime (`60s`–`5 min`), scout 20 fresh legends in Gemini (with 1-click **Paste & Apply**), open complete working samples (**Cleopatra VII** or **Sun Wukong**), pick from the Hero Catalog, or enter any custom figure.
2. **Story Blueprint (`2. Story`)** — Generate an all-in-one Episode Pack (cast, starter scenes, and narration script) in one Gemini prompt, edit cast & scenes, and auto-fix trademarked terms with **IP-Safe Prompt Guard**.
3. **Voice & Music (`3. Voice`)** — Copy a Voiceover prompt or clean narration-only script, upload single or multi-clip VO audio with **automatic acoustic pause-span DP caption sync** (plus `.SRT`/`.VTT` import and offset/stretch sliders), audition 4 built-in scores, upload custom music, and stamp **8 playable Comic SFX pads**.
4. **Scenes Planning (`4. Scenes Planning`)** — Break your locked voiceover timeline into ~2s–5s visual beats (9 to 45 scenes across 1–5 clean `3×3` batches) aligned 1-to-1 with your script.
5. **Background Scenes (`5. Scenes`)** — Bulk-generate `16:9` background sheets in Gemini (`All-in-One`, `Exact 2×2`, or `3×3` multi-batches), then upload one sheet to **auto-slice** into individual scene slots or paste with `Ctrl+V`.
6. **Cast Characters (`6. Cast`)** — Smart Chroma (`#00FF00` Green / `#FF00FF` Magenta) bulk character sheet generation, auto-slicing & browser alpha keying with Eye-Zone protection, single or bulk all-at-once alpha tuning, 1-click **`Faces → / ←`** (`naturalFacing`) toggles, and **Zero-Drift Expression Cloning**.
7. **Stage Planning (`7. Stage Planning`)** — Choreograph character placements, scales, speech bubbles, Comic FX, callouts, props, camera moves, and SFX aligned 1-to-1 with your locked scenes (supports full-episode or 9-shot batch merge plus 1-click **Paste & Apply**).
8. **Stage Editor (`8. Editor`)** — Interactive drag-and-resize Live Stage Canvas with `9:16 Safe Guide` (`G`), **Undo/Redo**, power-user keyboard shortcuts, **Copy/Paste/Apply-All Shot Style**, **Inline Caption Fix**, Speech Bubble Studio, Comic FX/sticker overlays, **Lock Facing**, and a zoomable **Visual Multi-Track Timeline** with inline **Duplicate / Reorder / Split Shot**.
9. **Export (`9. Export`)** — Pre-Flight readiness checklist with 1-click **deep-link `Fix` buttons** (jumps directly to the exact failing sprite, missing scene, or VO/caption section), instant free in-browser `16:9` / `9:16` video render (with 15s Test option), Local 1080p MP4 + 9:16 Short render with optional **Save to Google Drive** & `RENDER_RECEIPT.json`, re-importable **Episode Package (`.zip`)**, and 1-click **Windows Portable (`.zip`)** & **macOS Portable (`.zip`)** desktop editions.

---

## Keyboard Shortcuts

| Scope | Shortcut | Action |
| --- | --- | --- |
| Global | `Ctrl+Z` / `Cmd+Z` | Undo last project edit (30-step history per episode) |
| Global | `Ctrl+Shift+Z` / `Cmd+Shift+Z` / `Ctrl+Y` | Redo undone edit |
| Global | `Ctrl+S` / `Cmd+S` | Save current episode immediately with confirmation toast |
| Step 8 Editor | `Space` | Play / pause live stage preview |
| Step 8 Editor | `←` / `→` | Jump to previous / next shot |
| Step 8 Editor | `Shift + Arrow` | Nudge selected actor or overlay by `20px` |
| Step 8 Editor | `F` | Flip selected actor facing left / right |
| Step 8 Editor | `Delete` / `Backspace` | Remove selected actor or overlay |
| Step 8 Editor | `G` | Toggle `9:16` vertical Shorts Safe Guide |
| Step 8 Editor | `?` | Open / close Step 8 shortcut cheat-sheet |

---

## Projects & Google Drive Workflow

- **Local Projects (`Projects → Local`)**: Every episode auto-saves to browser IndexedDB with search, **Recent / A–Z** sorting, inline rename, duplicate, `.json` backup export, and **drag-and-drop `.zip` / `.json` import** (re-open any exported `_episode_package.zip` directly).
- **Google Drive Sync (`Drive` / `Projects → Google Drive`)**:
  - Click **Drive → Sign in with Google** and use **Change Folder** to pick any folder in `My Drive`, create a new workspace folder, or paste a Drive folder link/ID.
  - An **amber dot** on the Top Bar **Sync Drive** button indicates local edits are newer than your last Drive sync.
  - If your in-memory Google OAuth token expires mid-session, a **1-click Reconnect Google Drive** banner lets you re-authorize without losing any unsaved edits.
  - Syncs incrementally using SHA-256 file hashes (unchanged scenes & sprites are skipped) and always shows an explicit confirmation modal before writing to Drive.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Firebase Auth (Google Drive OAuth)
- **Backend / Orchestrator**: Single Express server (`server.ts` + `server/driveClient.ts`) with SSE live render progress, Google Drive API v3 resumable uploads, auto-fallback portable port binding (`3000–3010`), and optional `@google/genai` Direct API mode
- **Audio & Media Utilities**: Web Audio API synthesizer & `.wav` SFX engine, client-side audio envelope VAD caption aligner, contact-sheet grid slicer, chroma-key alpha processor, Windows-safe PKZIP exporter & STORE/DEFLATE importer
- **Sealed Local & Headless Video Engine**: Python v4.3 pipeline in `engine_v43/` (Cairo, OpenCV, NumPy, SciPy, Pyphen, Pillow, FFmpeg)

---

## Getting Started

### Prerequisites

- **Node.js 18+** (required for development/source runs; optional for `--bundle-node` Portable Editions)
- **Optional (Local / Headless 1080p MP4 rendering)**:
  - Python 3.10+ with pinned dependencies:
    ```bash
    pip install -r engine_v43/requirements.txt
    ```
  - `ffmpeg` available on your system `PATH`
  - Verify setup:
    ```bash
    PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/check_env.py
    ```
- **Optional (Google Drive Sync & Direct API mode)**:
  - In the browser, click **Drive** (or **Projects → Google Drive**) to sign in with Google, then use **Change Folder** to pick or create your starting Drive folder — no `.env` editing required.
  - For headless self-hosted servers, copy `.env.example` to `.env` and uncomment `GOOGLE_SERVICE_ACCOUNT_JSON` (or `GOOGLE_APPLICATION_CREDENTIALS`) and optionally `GOOGLE_DRIVE_ROOT_FOLDER_ID`.
  - For optional Direct Gemini API mode, set `GEMINI_API_KEY`. *(Not required for default Gemini Bridge mode.)*

### Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Self-Hosted Docker Deployment

```bash
cp .env.example .env
docker compose up --build
```

`docker-compose.yml` builds from **`Dockerfile.studio`** (export-safe naming so AI Studio exports never drop an extensionless `Dockerfile`) on `node:20-slim` with Python 3, FFmpeg, Cairo, Liberation & Noto CJK fonts, cached studio fonts (`/usr/local/share/fonts/studio/`), `PYTHONDONTWRITEBYTECODE=1`, `npm run start:prod`, and an automated container healthcheck on `http://localhost:3000/api/health`. After booting, you can pull any missing Drive fonts or SFX via `POST /api/drive/sync-shared-assets`.

---

## Portable Editions (Windows & macOS)

Run the entire Studio offline from any folder or USB drive with **zero `npm install`**, zero internet connection, and zero bundled API keys or secrets. Both editions include the pre-built Studio UI (`dist/`), a single bundled server (`server.cjs`), both working sample episodes (**Cleopatra VII** and **Sun Wukong**), built-in SFX/comic FX/fonts, and the sealed `engine_v43/` renderer.

Download either archive directly from **Step 9 → Export → Desktop Portable Editions**, or build them from source:

```bash
# Build Windows Portable only -> AvEsLuTion_Chibi_Studio_Windows_Portable.zip
npm run build:win

# Build macOS Portable only -> AvEsLuTion_Chibi_Studio_macOS_Portable.zip
npm run build:mac

# Build both Windows & macOS Portable editions in one pass
npm run build:portable

# Optional: Zero-prerequisite build that downloads & bundles official SHA-256-verified
# Node.js binaries directly into runtime/node/
# Supported flags: --bundle-node, --node-version=v20.18.3, --mac-arch=arm64|x64, --skip-vite
npm run build:portable -- --bundle-node
```

### Windows Portable (`AvEsLuTion_Chibi_Studio_Windows_Portable.zip`)
1. **Extract** the entire `.zip` to any folder or USB drive (e.g. `C:\AvEsLuTion_Studio\` or `D:\AvEsLuTion_Studio\`). *(Do not launch directly from inside the zipped preview window.)*
2. **Double-click `start_chibi_studio.bat`** — automatically detects bundled `runtime\node\node.exe` or system Node.js 18+, binds to port `3000` (automatically falling back to `3001–3010` if `3000` is busy), and opens the exact bound URL in your default browser.
   - **100% Zero-Install USB Drive option**: Build with `npm run build:win -- --bundle-node` (or manually place `node.exe` into `runtime\node\`). `start_chibi_studio.bat` automatically prefers it over system Node.js.
   - **Windows SmartScreen tip**: Right-click the `.zip` → **Properties** → check **Unblock** before extracting.
3. **Optional Local 1080p MP4 Renderer**: Double-click **`setup_mp4_renderer.bat`** once to create a portable `.venv` inside the folder and install `engine_v43\requirements.txt` (plus check FFmpeg).

### macOS Portable (`AvEsLuTion_Chibi_Studio_macOS_Portable.zip`) — Apple Silicon & Intel
1. **Double-click the `.zip` in Finder** to extract it anywhere on your Mac or external/USB drive (e.g. `~/Applications/AvEsLuTion_Studio/`). The archive preserves POSIX `0755` executable permissions on `.command` launchers and bundled `runtime/node/bin/node`.
2. **Double-click `Start_Chibi_Studio.command`** — automatically checks `runtime/node/bin/node`, Homebrew (`/opt/homebrew/bin` on Apple Silicon & `/usr/local/bin` on Intel), `nvm`, `volta`, and `asdf`, binds to port `3000` (auto-falling back to `3001–3010` if busy), and opens the exact bound URL in your browser.
   - **First-run macOS Gatekeeper tip**: Control-click (right-click) `Start_Chibi_Studio.command` → **Open** → **Open**, or run once in Terminal inside the extracted folder:
     ```bash
     xattr -dr com.apple.quarantine .
     ```
   - **100% Zero-Install USB Drive option**: Build with `npm run build:mac -- --bundle-node` (supports `--mac-arch=arm64` or `--mac-arch=x64`, or manually place `node` at `runtime/node/bin/node`) — `Start_Chibi_Studio.command` automatically detects and prefers it.
3. **Optional Local 1080p MP4 Renderer**: Double-click **`Setup_MP4_Renderer.command`** once to verify Homebrew `cairo`, `pkg-config`, and `ffmpeg` and create a PEP-668-safe portable `.venv` inside the folder.

---

## Headless CLI Video Pipeline

Validate or render any `episodes/<slug>/` workspace directly from the terminal without opening a browser. Every run automatically enforces real **Alpha Audit** (`alpha_auditor.py`, overrideable with `--skip-alpha-audit`), **Verbatim Caption Alignment** (`caption_aligner.py`, fails if `missingCaptionWords > 0` or `captionOverlaps > 0`), **`output/captions.srt` generation**, and live **FFmpeg `ebur128` LUFS measurement** inside `output/RENDER_RECEIPT.json`:

```bash
# Fast validation + storyboard schema staging + captions.srt (no rendering)
PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
  --episode-dir ./episodes/<episode_slug> \
  --assets-dir ./shared_assets \
  --validate-only

# Full 1080p MP4 + 9:16 Short + <6.0 MB Drive preview + captions.srt + RENDER_RECEIPT.json
PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
  --episode-dir ./episodes/<episode_slug> \
  --assets-dir ./shared_assets \
  --workers 2 \
  --export-short \
  --make-drive-preview
```

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run build` | Build production frontend (`dist/`) and compiled server bundle (`dist/server.mjs`) |
| `npm run build:server` | Compile standalone ESM server bundle (`dist/server.mjs`) via esbuild |
| `npm run start:prod` | Run compiled production server (`dist/server.mjs`) with automatic `3000–3010` port fallback |
| `npm start` | Start Node server directly (`server.ts`) |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run build:win` | Package standalone Windows Portable edition (`release_windows_portable/` + `AvEsLuTion_Chibi_Studio_Windows_Portable.zip`) |
| `npm run build:mac` | Package standalone macOS Portable edition (`release_macos_portable/` + `AvEsLuTion_Chibi_Studio_macOS_Portable.zip`) |
| `npm run build:portable` | Build both Windows Portable and macOS Portable `.zip` releases in one command (append `-- --bundle-node` to bundle official Node.js binaries) |
| `npm run sync:drive` | Non-destructively sync app code & `engine_v43/` in-place to `GOOGLE_DRIVE_ROOT_FOLDER_ID` (strictly excludes `episodes/`, `99_Archive/`, and preserves existing `.ttf`/`.otf` fonts; supports `--dry-run`) |
| `PYTHONDONTWRITEBYTECODE=1 npx --yes tsx --test src/utils/studioCore.test.ts` | Run the 47-test automated suite (studio core, TS↔Python parity, live preview facing parity, Drive hardening/409/retry/archive, QA gates, ZIP round-trip, portable port fallback & security) |
| `PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/check_env.py` | Verify Python runtime, FFmpeg, fonts, and `engine_v43` SHA-256 integrity |

---

## Project Structure

- `agent.md` & `STUDIO_MANIFEST.json` — O(1) AI agent entrypoint and machine-readable workspace contract (permanent `driveRootFolderId` + `folders` name map, `Dockerfile.studio` reference)
- `HANDOVER_CURRENT.md` — Session continuity & release status log
- `src/App.tsx` — Root workspace state, IndexedDB + Google Drive sync (with 409 conflict resolution), audio sync, undo/redo history, and 9-step router
- `src/components/` — 17 active UI components: `TopBar`, `ProjectsDrawer` (Local + Google Drive), `DriveConfirmModal`, `GoogleSignInButton`, `HeroSelectionPanel`, `LiveChibiPreview`, `VisualTimeline`, `ComicSpeechBubble`, `StageOverlayStudio`, and the 9 workflow step views
- `src/utils/` — 22 core modules including `historyStack.ts`, `editorSpeedups.ts`, `driveStorage.ts`, `episodeManifest.ts`, `storyboardStaging.ts`, `stageFrameMath.ts`, `serverSecurity.ts`, `windowsOfflinePackager.ts`, Gemini Bridge prompt compilers/parsers, grid slicer, alpha processor, Smart Chroma & IP guard, VAD audio/caption aligner, Web Audio SFX/music engine, PKZIP Episode Package exporter/importer (`zip.ts`), and the 47-test `studioCore.test.ts` suite
- `server.ts` & `server/driveClient.ts` — Single Express server handling `/api/drive/*` closed-loop sync (with retry/backoff, `99_Archive/` copy-before-overwrite, 409 conflict guard, 401 Service Account fallback, shared-assets sync, and zero-base64 `POST /api/drive/episodes/:slug/render`), optional Gemini endpoints, portable port fallback, and sealed v4.3 render jobs with SSE progress & `RENDER_RECEIPT.json`
- `engine_v43/` — Sealed Python v4.3 engine (`engine.py`, `schema_adapter.py`, `headless_runner.py`, `alpha_auditor.py`, `caption_aligner.py`, `check_env.py`, `requirements.txt`, `INTEGRITY_SHA256.txt`)
- `shared_assets/` — Canonical studio `callouts/`, `comic-fx/`, `sfx/`, and offline `fonts/`
- `episodes/` & `99_Archive/` — Canonical multi-episode workspace and archive-never-delete vault
- `Product_website/` — GitHub Pages product showcase site
- `Dockerfile.studio` & `docker-compose.yml` — Export-safe turnkey self-hosted container stack with `/api/health` healthcheck
- `scripts/` — `sync-code-to-drive.mjs`, `build-portable.mjs`, `build-windows-offline.mjs`, `build-macos-portable.mjs`, `bundle-node-runtime.mjs`, plus asset helper scripts (`clean-callout-assets.py`, `generate-sfx-assets.py`)

---

## License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.
