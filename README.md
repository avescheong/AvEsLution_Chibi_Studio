# AvEsLuTion What-If-Born Chibi Studio (v4.3.4)

A commercial-grade, 9-step visual production studio and **closed-loop Google Drive + headless Python pipeline** for creating **“What If You Were Born as…?”** animated Chibi documentary videos for YouTube (`16:9`) and Shorts (`9:16`). Run locally in your browser with zero API keys (Gemini Bridge), sync episodes and MP4 renders bidirectionally with any Google Drive folder you choose, or deploy self-hosted with Docker.

- **Product Landing Page**: [avescheong.github.io/AvEsLution_Chibi_Studio](https://avescheong.github.io/AvEsLution_Chibi_Studio/) (hosted via GitHub Pages from `Product_website/`)
- **Aves Cheong Ecosystem Hub**: [avescheong.github.io/GitHub_Aves_Cheong](https://avescheong.github.io/GitHub_Aves_Cheong/)
- **AI Agent Entrypoint**: [`agent.md`](agent.md) & [`STUDIO_MANIFEST.json`](STUDIO_MANIFEST.json)

---

## What’s New in v4.3.4

- **Creator Convenience & Workflow Upgrades**:
  - **Undo / Redo (`Ctrl+Z` / `Ctrl+Shift+Z`), Save Shortcut (`Ctrl+S`), & Active-Work Guard**: Bounded 30-step per-project undo/redo history in the Top Bar with 450ms drag/slider coalescing, instant `Ctrl+S` save confirmation, and browser tab-close protection during active exports, renders, or Google Drive syncs.
  - **In-UI Eye-Line Controls (`Faces → / ←` & `Lock Facing`)**: Toggle each character sprite's `naturalFacing` (`1` right / `-1` left) directly on **Step 6 Cast** cards and lock/unlock individual actor facing in **Step 8 Stage Editor**.
  - **1-Click “Paste & Apply” in Gemini Bridge**: Click **Paste & Apply** across **Steps 1, 2, 4, and 7** to read Gemini replies directly from your clipboard and apply them in one click.
  - **Direct Episode Package (`.zip`) Import & Drag-and-Drop**: Re-open exported `_episode_package.zip` archives (STORE or DEFLATE, including re-zipped folders) alongside `.json` backups via file picker or drag-and-drop in **Projects → Local**, restoring sets, sprites (`naturalFacing`), voiceover audio, and storyboards.
  - **Step 8 Stage Editor & Timeline Speedups**: Full keyboard shortcuts (`Space` play/pause, `←/→` previous/next shot, `Shift+Arrow` 20px nudge, `F` flip actor, `Delete` remove selected actor/overlay, `G` toggle `9:16` Safe Guide, `?` shortcut cheat-sheet), batch shot style actions (**Copy Style → Paste Next Shot** & **Apply to All Shots**), inline timeline **Duplicate / Move ← → / Split Shot**, and **Quick Inline Caption Fix** directly above the timeline.
  - **Google Drive Convenience, Project Library Controls & Pre-Flight Deep-Linking**: Amber unsynced-changes indicator dot on Top Bar **Sync Drive**, 1-click **Reconnect Google Drive** banner when an OAuth token expires mid-session, **Search / Sort (`Recent` / `A–Z`) / Inline Rename** in the **Projects** drawer (Local & Drive), and direct **Step 9 Pre-Flight Deep-Link** `Fix` buttons that jump straight to the exact failing sprite, missing scene, or caption/VO section.
  - **Portable Editions First-Run Polish & Codebase Cleanup**: Portable Windows & macOS servers/launchers now automatically fall back across ports `3000–3010` and open the active port in your browser if `3000` is busy, `npm run build:portable -- --bundle-node` optionally bundles the SHA-256-verified official Node.js runtime into `runtime/node/` for zero-prerequisite double-click launch, and 7 legacy unmounted components were removed from `src/components/`.
- **2-Character Mutual Eye-Line (“Face Each Other”) Rule**:
  - Added optional `naturalFacing` (`1` = artwork faces right by default, `-1` = left) on sprites/`episode.manifest.json` and `lockFacing` on stage actors.
  - Enforced consistently across Stage Planning (`geminiBridge.ts`), Express staging (`storyboardStaging.ts` / `server.ts`), and headless Python (`schema_adapter.py`) with 1-to-1 parity so 2-character shots always orient the left actor right and the right actor left relative to each sprite's `naturalFacing`.
- **Coordinate, Height & Speech-Bubble Normalization (`schema_adapter.py` & `storyboardStaging.ts`)**:
  - Automatically scales normalized `0.0 < x,y <= 1.0` coordinates (scalar or 2-element `[start, end]` keyframes) to `1920×1080` pixels while preserving existing pixel coordinates (`> 1.0`), auto-computes actor `height` (`320..780`) from `scale` (`0.1..2.0`) when `height` is omitted, and normalizes `overlay.type === "speech"` to `"speech_bubble"`.
- **Alpha Auditor White/Silver Hair Highlight Protection (`alpha_auditor.py`)**:
  - Expanded the protected head/eye/hair highlight zone (`cy = 0.04..0.56`) so cleanly keyed elderly/silver-haired characters no longer false-positive as `trapped_white_pockets`.
- **Duration-Aware `<6.0 MB` Drive Previews & Resilient Folder Fallback (`headless_runner.py` & `STUDIO_MANIFEST.json`)**:
  - `--make-drive-preview` automatically switches to `scale=640:-2`, CRF `33`, `64k` AAC (`+faststart`) for videos over 90 seconds (with an automatic compact re-encode safety guard above `6.0 MB`), and `STUDIO_MANIFEST.json` + `agent.md` document `parentId = root` subfolder name fallback whenever the repo is re-uploaded.

## Included from v4.3.3

- **Real Headless QA Gates in `engine_v43/scripts/headless_runner.py`**:
  - **Alpha Audit Gate**: Automatically runs `alpha_auditor.py` on `sprites/`, generates `output/alpha_audit_sheet.png`, records the real `alphaAuditPass` result in `RENDER_RECEIPT.json`, and fails the run if alpha audit fails (overrideable with `--skip-alpha-audit`).
  - **Caption Alignment & Verbatim Audit Gate**: Runs `caption_aligner.py` (`--max-words 6 --max-chars 42`) against `work/exact_timeline.json`, injects aligned captions into `staged_storyboard.json`, computes real `missingCaptionWords` and `captionOverlaps`, and fails the build if any words are dropped or cues overlap.
  - **Standard `output/captions.srt` Output**: Emits a valid `.srt` subtitle file from staged captions and populates `artifacts.captionsSrt` in `RENDER_RECEIPT.json`.
  - **Live LUFS Loudness Measurement**: Measures `final_mix.wav` via `ffmpeg -af ebur128` instead of reporting a placeholder loudness value.
- **Root Production `Dockerfile` & Font Registration**:
  - Updated root `Dockerfile` on `node:20-slim` with `python3`, `python3-pip`, `ffmpeg`, `libcairo2-dev`, `pkg-config`, `fontconfig`, `fonts-liberation`, and `fonts-noto-cjk`, installing `shared_assets/fonts/` into `/usr/local/share/fonts/studio/` via `fc-cache -f`, `PYTHONDONTWRITEBYTECODE=1`, and `npm run start:prod`.
- **Permanent `driveFolderIds` in `STUDIO_MANIFEST.json` & Sealed SHA-256 Vault**:
  - Added canonical `driveFolderIds` (`root`, `engine`, `engineScripts`, `sharedAssets`, `fonts`, `episodes`, `archive`) alongside existing `folders`, and regenerated `engine_v43/INTEGRITY_SHA256.txt` with zero `__pycache__`.

## Included from v4.3.2

- **In-App Google Drive Starting Folder Picker**:
  - After clicking **Drive → Sign in with Google**, click **Change Folder** to browse your Google Drive folders (`My Drive` and subfolders), select any existing folder, **create a new folder** on the spot (with explicit confirmation), or paste any Drive folder link/ID — no `.env` folder configuration required.
  - Remembers your chosen starting folder preference locally while keeping OAuth access tokens strictly in memory.
- **Visible Studio Version Tracking**:
  - Displays the current Studio version (`v4.3.4`) directly beside the **AvEsLuTion Chibi Studio** product title in the Top Bar and browser tab for effortless version tracking across web, Docker, and Windows/macOS portable builds.
- **Zero-Friction Environment Setup & Mobile Polish**:
  - Optional Service Account credentials and Drive root folder overrides are commented out in `.env.example` for browser-first users, and Step 9 Export controls wrap cleanly with zero horizontal overflow on mobile viewports.

## Included from v4.3.1 (Closed-Loop Self-Hosted Google Drive Edition)

- **Bidirectional Google Drive Persistence & Sync (`server/driveClient.ts` + `src/utils/driveStorage.ts`)**:
  - Sign in with Google directly from the Top Bar or **Projects → Google Drive** tab (or configure an optional headless Service Account via `GOOGLE_SERVICE_ACCOUNT_JSON` for self-hosted Docker deployments).
  - Browse `episodes/<slug>/` directly from Drive, open AI-authored episodes inside the Studio UI, and sync edits back using **incremental SHA-256 diff uploads** (unchanged sprites and scenes are skipped).
  - Explicit user confirmation dialog before creating folders, updating manifests, or uploading renders to Google Drive.
  - **Resumable Large-File MP4 Uploads & QA Receipts**: Local 1080p MP4 masters (`>4 MB`) upload via Google Drive API v3 resumable chunks (8 MB) alongside 9:16 Shorts, `<6.4 MB` previews, 24-frame contact sheets, `captions.srt`, and `RENDER_RECEIPT.json` with SHA-256 checksums.
- **Headless Python Orchestrator & 1-to-1 Schema Parity (`engine_v43/scripts/`)**:
  - `schema_adapter.py` brings exact 1-to-1 parity with TypeScript `stageStoryboardForEngine()` (moods, SFX cues, actor motions/facings/emotes, foreground parallax, transitions, and confined `/assets/...` overlay resolution) plus SHA-256 script provenance and 5-part cardinality logging.
  - `headless_runner.py` executes the full end-to-end pipeline from the command line (`--validate-only`, `--workers 2`, `--export-short`, `--make-drive-preview`, `--chunk-for-drive-mb 4.8`) and writes `output/RENDER_RECEIPT.json`.
  - `check_env.py` and `engine_v43/requirements.txt` verify Python 3.10+, required packages, FFmpeg, offline fonts (`shared_assets/fonts/`), and `engine_v43/INTEGRITY_SHA256.txt`.
- **Lightweight `episode.manifest.json` Format (v4.3.1)**:
  - Decouples episode metadata (<50 KB) from binary sprites, sets, and voiceover audio for fast Drive sync, clean diffs, and AI agent co-editing—while staying 100% backward-compatible with local IndexedDB and monolithic `.json` backups.
  - Emitted inside both Google Drive episode folders and Windows-safe downloaded `_episode_package.zip` archives (`versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, real DOS timestamps).
- **Root AI Agent Bootstrapper & Canonical Workspace**:
  - Added [`agent.md`](agent.md), [`STUDIO_MANIFEST.json`](STUDIO_MANIFEST.json), [`HANDOVER_CURRENT.md`](HANDOVER_CURRENT.md), and canonical folders (`episodes/`, `shared_assets/`, `shared_assets/fonts/`, `99_Archive/`) so AI agents locate the render engine in O(1) without scanning React source files.
- **Turnkey Self-Hosted Docker Stack & Production Server Build**:
  - Added `npm run build:server` (`dist/server.mjs`), `npm run start:prod`, root `Dockerfile` (`node:20-slim`, Python 3, FFmpeg, `libcairo2-dev`, Liberation & Noto CJK fonts, `/usr/local/share/fonts/studio/` via `fc-cache -f`), and `docker-compose.yml` with persistent render disk staging (never RAM-backed `/tmp`).

---

## 9-Step End-to-End Production Pipeline

1. **Hero (`1. Hero`)** — Set aspect ratio (`YouTube + Short`, `16:9`, `9:16`) and runtime (`60s`–`5 min`), scout 20 fresh legends in Gemini, open complete working samples (**Cleopatra VII** or **Sun Wukong**), pick from the Hero Catalog, or enter any custom figure.
2. **Story Blueprint (`2. Story`)** — Generate an all-in-one Episode Pack (cast, starter scenes, and narration script) in one Gemini prompt, edit cast & scenes, and auto-fix trademarked terms with **IP-Safe Prompt Guard**.
3. **Voice & Music (`3. Voice`)** — Copy a Voiceover prompt or clean narration-only script, upload single or multi-clip VO audio with **automatic acoustic pause-span DP caption sync** (plus `.SRT`/`.VTT` import and offset/stretch sliders), audition 4 built-in scores, upload custom music, and stamp **8 playable Comic SFX pads**.
4. **Scenes Planning (`4. Scenes Planning`)** — Break your locked voiceover timeline into ~2s–5s visual beats (9 to 45 scenes across 1–5 clean `3×3` batches) aligned 1-to-1 with your script.
5. **Background Scenes (`5. Scenes`)** — Bulk-generate `16:9` background sheets in Gemini (`All-in-One`, `Exact 2×2`, or `3×3` multi-batches), then upload one sheet to **auto-slice** into individual scene slots or paste with `Ctrl+V`.
6. **Cast Characters (`6. Cast`)** — Smart Chroma (`#00FF00` Green / `#FF00FF` Magenta) bulk character sheet generation, auto-slicing & browser alpha keying with Eye-Zone protection, single or bulk all-at-once alpha tuning, 1-click **`Faces → / ←`** (`naturalFacing`) toggles, and **Zero-Drift Expression Cloning**.
7. **Stage Planning (`7. Stage Planning`)** — Choreograph character placements, scales, speech bubbles, Comic FX, callouts, props, camera moves, and SFX aligned 1-to-1 with your locked scenes (supports full-episode or 9-shot batch merge plus 1-click **Paste & Apply**).
8. **Stage Editor (`8. Editor`)** — Interactive drag-and-resize Live Stage Canvas with `9:16 Safe Guide` (`G`), **Undo/Redo (`Ctrl+Z` / `Ctrl+Shift+Z`)**, power-user keyboard shortcuts (`Space`, `←/→`, `Shift+Arrows`, `F`, `Delete`, `?`), **Copy/Paste/Apply-All Shot Style**, **Inline Caption Fix**, Speech Bubble Studio, Comic FX/sticker overlays, **Lock Facing**, and a zoomable **Visual Multi-Track Timeline** with inline **Duplicate / Reorder / Split Shot**.
9. **Export (`9. Export`)** — Pre-Flight readiness checklist with 1-click **deep-link `Fix` buttons** (jumps directly to the failing sprite, missing scene, or VO/caption section), instant free in-browser `16:9` / `9:16` video render (with 15s Test option), Local 1080p MP4 + 9:16 Short render with optional **Save to Google Drive** & `RENDER_RECEIPT.json`, re-importable **Episode Package (`.zip`)**, and 1-click **Windows Portable (`.zip`)** & **macOS Portable (`.zip`)** desktop editions.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Firebase Auth (Google Drive OAuth)
- **Backend / Orchestrator**: Single Express server (`server.ts` + `server/driveClient.ts`) with SSE live render progress, Google Drive API v3 resumable uploads, and optional `@google/genai` Direct API mode
- **Audio & Media Utilities**: Web Audio API synthesizer & `.wav` SFX engine, client-side audio envelope VAD caption aligner, contact-sheet grid slicer, chroma-key alpha processor, Windows-safe PKZIP exporter
- **Sealed Local & Headless Video Engine**: Python v4.3 pipeline in `engine_v43/` (Cairo, OpenCV, NumPy, SciPy, Pyphen, Pillow, FFmpeg)

---

## Getting Started

### Prerequisites

- **Node.js 18+** (required)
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
  - In the browser, click **Drive** (or **Projects → Google Drive**) to sign in with Google, then use **Change Folder** to browse your Drive, create a new studio folder, or paste any Drive folder link as your starting workspace — no `.env` editing required.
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

The root `Dockerfile` builds on `node:20-slim` with Python 3, FFmpeg, Cairo, Liberation & Noto CJK fonts, cached studio fonts (`/usr/local/share/fonts/studio/`), `PYTHONDONTWRITEBYTECODE=1`, and `npm run start:prod`. Verify container health at `http://localhost:3000/api/health`.

### Portable Editions (Windows & macOS)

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
# Node.js binaries directly into runtime/node/ (supports --node-version=v20.18.3, --mac-arch=arm64|x64)
npm run build:portable -- --bundle-node
```

#### Windows Portable (`AvEsLuTion_Chibi_Studio_Windows_Portable.zip`)
1. **Extract** the entire `.zip` to any folder or USB drive (e.g. `C:\AvEsLuTion_Studio\` or `D:\AvEsLuTion_Studio\`). *(Do not launch directly from inside the zipped preview window.)*
2. **Double-click `start_chibi_studio.bat`** — automatically detects bundled `runtime\node\node.exe` or system Node.js 18+, binds to port `3000` (automatically falling back to `3001–3010` if `3000` is busy), and opens the chosen URL in your default browser.
   - **100% Zero-Install USB Drive option**: Build with `npm run build:win -- --bundle-node` (or manually place `node.exe` into `runtime\node\`). `start_chibi_studio.bat` automatically prefers it over system Node.js.
   - **Windows SmartScreen tip**: Right-click the `.zip` → **Properties** → check **Unblock** before extracting.
3. **Optional Local 1080p MP4 Renderer**: Double-click **`setup_mp4_renderer.bat`** once to create a portable `.venv` inside the folder and install `engine_v43\requirements.txt` (plus check FFmpeg).

#### macOS Portable (`AvEsLuTion_Chibi_Studio_macOS_Portable.zip`) — Apple Silicon & Intel
1. **Double-click the `.zip` in Finder** to extract it anywhere on your Mac or external/USB drive (e.g. `~/Applications/AvEsLuTion_Studio/`). The archive preserves POSIX `0755` executable permissions on `.command` launchers and bundled `runtime/node/bin/node`.
2. **Double-click `Start_Chibi_Studio.command`** — automatically checks `runtime/node/bin/node`, Homebrew (`/opt/homebrew/bin` on Apple Silicon & `/usr/local/bin` on Intel), `nvm`, `volta`, and `asdf`, binds to port `3000` (auto-falling back to `3001–3010` if busy), and opens the chosen URL in your browser.
   - **First-run macOS Gatekeeper tip**: Control-click (right-click) `Start_Chibi_Studio.command` → **Open** → **Open**, or run once in Terminal inside the extracted folder:
     ```bash
     xattr -dr com.apple.quarantine .
     ```
   - **100% Zero-Install USB Drive option**: Build with `npm run build:mac -- --bundle-node` (use `--mac-arch=arm64` or `--mac-arch=x64`, or manually place `node` at `runtime/node/bin/node`) — `Start_Chibi_Studio.command` automatically detects and prefers it.
3. **Optional Local 1080p MP4 Renderer**: Double-click **`Setup_MP4_Renderer.command`** once to verify Homebrew `cairo`, `pkg-config`, and `ffmpeg` and create a PEP-668-safe portable `.venv` inside the folder.

### Headless CLI Video Pipeline

Validate or render any `episodes/<slug>/` workspace directly from the terminal without opening a browser. Every run automatically enforces real **Alpha Audit** (`alpha_auditor.py`, overrideable with `--skip-alpha-audit`), **Verbatim Caption Alignment** (`caption_aligner.py`, fails if `missingCaptionWords > 0` or `captionOverlaps > 0`), **`output/captions.srt` generation**, and live **FFmpeg `ebur128` LUFS measurement** inside `output/RENDER_RECEIPT.json`:

```bash
# Fast validation + storyboard schema staging + captions.srt (no rendering)
PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
  --episode-dir ./episodes/<episode_slug> \
  --assets-dir ./shared_assets \
  --validate-only

# Full 1080p MP4 + 9:16 Short + <6.4 MB Drive preview + captions.srt + RENDER_RECEIPT.json
PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
  --episode-dir ./episodes/<episode_slug> \
  --assets-dir ./shared_assets \
  --workers 2 \
  --export-short \
  --make-drive-preview
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run build` | Build production frontend (`dist/`) and compiled server bundle (`dist/server.mjs`) |
| `npm run build:server` | Compile standalone ESM server bundle (`dist/server.mjs`) via esbuild |
| `npm run start:prod` | Run compiled production server (`dist/server.mjs`) |
| `npm start` | Start Node server directly (`server.ts`) |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run build:win` | Package standalone Windows Portable edition (`release_windows_portable/` + `AvEsLuTion_Chibi_Studio_Windows_Portable.zip`) |
| `npm run build:mac` | Package standalone macOS Portable edition (`release_macos_portable/` + `AvEsLuTion_Chibi_Studio_macOS_Portable.zip`) |
| `npm run build:portable` | Build both Windows Portable and macOS Portable `.zip` releases in one command (append `-- --bundle-node` to bundle official Node.js binaries) |
| `npx --yes tsx --test src/utils/studioCore.test.ts` | Run the automated studio, TS↔Python parity, Drive, QA gate, portable & security test suite |
| `PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/check_env.py` | Verify Python runtime, FFmpeg, fonts, and `engine_v43` SHA-256 integrity |

---

## Project Structure

- `agent.md` & `STUDIO_MANIFEST.json` — O(1) AI agent entrypoint and machine-readable workspace contract (including `folders` and permanent `driveFolderIds`)
- `HANDOVER_CURRENT.md` — Session continuity & release status log
- `src/App.tsx` — Root workspace state, IndexedDB + Google Drive sync, audio sync, and 9-step router
- `src/components/` — `TopBar`, `ProjectsDrawer` (Local + Google Drive), `DriveConfirmModal`, `GoogleSignInButton`, `LiveChibiPreview`, `VisualTimeline`, and Steps 1–9 views
- `src/utils/` — `historyStack.ts`, `editorSpeedups.ts`, `driveStorage.ts`, `episodeManifest.ts`, `storyboardStaging.ts`, `serverSecurity.ts`, Gemini Bridge prompt compilers/parsers, grid slicer, alpha processor, Smart Chroma & IP guard, VAD audio/caption aligner, Web Audio SFX/music engine, PKZIP Episode Package exporter/importer (`zip.ts`), and unit tests
- `server.ts` & `server/driveClient.ts` — Single Express server handling `/api/drive/*` closed-loop sync, optional Gemini endpoints, and sealed v4.3 render jobs with SSE progress & `RENDER_RECEIPT.json`
- `engine_v43/` — Sealed Python v4.3 engine (`engine.py`, `schema_adapter.py`, `headless_runner.py`, `alpha_auditor.py`, `caption_aligner.py`, `check_env.py`, `requirements.txt`, `INTEGRITY_SHA256.txt`)
- `shared_assets/` — Canonical studio `callouts/`, `comic-fx/`, `sfx/`, and offline `fonts/`
- `episodes/` & `99_Archive/` — Canonical multi-episode workspace and archive-never-delete vault
- `Dockerfile` & `docker-compose.yml` — Turnkey self-hosted container stack
- `scripts/build-portable.mjs`, `scripts/build-windows-offline.mjs`, `scripts/build-macos-portable.mjs`, & `scripts/bundle-node-runtime.mjs` — Standalone Windows & macOS Portable packagers with auto-fallback ports and optional `--bundle-node` runtime bundler (powered by `src/utils/windowsOfflinePackager.ts`)

---

## License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.
