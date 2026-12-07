# AvEsLuTion Chibi Studio — Closed-Loop Self-Hosted Google Drive Gap Report & Build Spec

- **Title:** Closed-Loop Self-Hosted Google Drive Architecture Gap Analysis & Engineering Spec
- **Project:** `AvEsLuTion_Chibi_Studio` (`1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`)
- **Date:** 2026-12-07
- **Governance:** Graft Code Steward (`000_Graft_Memory`, `1eWZwE_e93NbHrzjaWlSF6zJWTnCq_GMr`) + Modern Web Guidance (MWG v1.0)
- **Target Audience:** Google AI Studio / Engineering Agent implementing closed-loop Drive production
- **Touches:** `server.ts`, `src/App.tsx`, `src/utils/projectStorage.ts`, `src/components/ProjectsDrawer.tsx`, `src/components/Step6Export.tsx`, `src/utils/zip.ts`, `src/types/studio.ts`, `engine_v43/scripts/*`, `.env.example`, `package.json`, `agent.md`, `STUDIO_MANIFEST.json`, `Dockerfile`

---

## 1. Executive Verdict

`AvEsLuTion_Chibi_Studio` (`1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`) is currently structured as a **local-first web application source repository** (React 19 + TypeScript + Vite 8 + Express + a sealed 14-module Python `engine_v43/` renderer), **not** a closed-loop Google Drive production studio.

When a user points an AI agent (Gemini) at this Drive folder and asks *"create a video for me"*, the closed loop breaks at **eight concrete architectural boundaries**:

1. **Storage is trapped in browser IndexedDB and ephemeral server temp disk** (`src/utils/projectStorage.ts` + 2-hour `JOB_RETENTION_MS` in `server.ts`). Nothing reads from or writes back to Google Drive.
2. **Schema translation lives exclusively inside Express TypeScript** (`stageStoryboardForEngine()` in `server.ts`), so running `engine_v43/scripts/engine.py` headlessly from Drive drops moods, SFX mappings, actor motions, and `/assets/...` overlays.
3. **Project serialization uses monolithic base64 JSON blobs** (`cleopatra_working_sample.json` is 24.5 MB; `sun_wukong_working_sample.json` is 6.86 MB), whereas `engine_v43` expects external file paths—making bidirectional UI ↔ AI agent editing impractical over Drive.
4. **No root AI entrypoint (`agent.md` / `STUDIO_MANIFEST.json`)** exists; `SKILL.md` is buried in `engine_v43/`, forcing agents to scan 40+ `.tsx`/`.ts` files before finding the render engine.
5. **No canonical Drive workspace folders** (`episodes/`, `shared_assets/`, `renders/`, `99_Archive/`) exist for multi-episode state and write-back.
6. **Python runtime, fonts, and overlay assets are unpinned/decoupled** (no `requirements.txt`, no bundled studio fonts for offline Cairo rendering, and `public/assets/` is not bound to `engine_v43/`).
7. **Large MP4 delivery (`>30 MB`) lacks Drive upload, chunking fallback, and QA receipts** (`drivePreviewFile` is generated locally in `server.ts` but never uploaded to Drive).
8. **Self-hosted deployment & Drive OAuth/Service-Account config are missing** (`.env.example` only defines `GEMINI_API_KEY` and `APP_URL`; no `Dockerfile`; `"start": "node server.ts"` lacks a compiled production server build).

---

## 2. Priority Gap Matrix

| Priority | ID | Gap Area | Current Codebase State | Closed-Loop Impact |
| :--- | :--- | :--- | :--- | :--- |
| **P0** | G-01 | Google Drive Persistence & Write-Back | `IndexedDB` (`projectStorage.ts`) + ephemeral local `jobDir` (`server.ts`) | Web UI and AI agent cannot share live episodes or auto-save renders to Drive |
| **P0** | G-02 | Headless Python Orchestrator & Schema Parity | `stageStoryboardForEngine()` exists only in `server.ts` (TypeScript) | Headless AI execution of `engine.py` breaks SFX, moods, motions, and overlays |
| **P0** | G-03 | Lightweight Manifest Project Format | Monolithic 6.8–24.5 MB base64 JSONs (`public/samples/*.json`) | Exceeds AI context limits, blocks single-sprite swaps, breaks Drive diffs |
| **P1** | G-04 | Root Agent Bootstrapper | No root `agent.md` or `STUDIO_MANIFEST.json`; `SKILL.md` inside `engine_v43/` | High token/call overhead on every new AI session; no O(1) folder routing |
| **P1** | G-05 | Canonical Multi-Episode Folder Contract | Only app source folders (`src/`, `engine_v43/`, `public/`, `scripts/`) | No deterministic write-back path for AI outputs to reopen inside the Studio UI |
| **P1** | G-06 | Pinned Runtime, Offline Fonts & Asset Binding | No `requirements.txt`; no `fonts/`; `/assets/...` resolved via `ROOT_DIR` | Cross-host Cairo font drift (DejaVu fallback) and broken overlay paths |
| **P2** | G-07 | Large-File Drive Upload & QA Receipt | `_preview.mp4` served only via Express `/api/chibi/jobs/:id/files/...` | No resumable Drive upload, `<5 MB` chunk fallback, or `RENDER_RECEIPT.json` |
| **P2** | G-08 | Self-Hosted Container & Drive Auth | `.env.example` has 2 vars; no `Dockerfile`; `package.json` runs raw `node server.ts` | Cannot deploy turnkey self-hosted stack (Node + Python + Cairo + FFmpeg + Drive) |

---

## 3. Graft Codebase Map & Blast-Radius Impact Analysis

Before modifying any symbol, schema, or route, verify all downstream callers mapped below (verified directly from `AvEsLuTion_Chibi_Studio` source files):

| File / Module | Key Exported / Internal Symbols | Verified Callers / Dependents | Blast-Radius & Surgical Edit Rules |
| :--- | :--- | :--- | :--- |
| `src/types/studio.ts` | `ChibiProject`, `StudioMode`, `WorkMode`, `ChromaKeyColor`, `MotionStyle`, `ParallaxType`, `TransitionType` | `src/App.tsx` (19 refs), `src/utils/projectStorage.ts` (4 refs), `src/utils/zip.ts` (4 refs), `src/components/ProjectsDrawer.tsx` (2 refs), `src/components/Step6Export.tsx` (2 refs), all Step 1–9 components | **High Blast Radius.** Extend `ChibiProject` additively with optional `driveSync?: { folderId?: string; manifestFileId?: string; lastSyncedAt?: string; storageMode?: 'idb' \| 'drive' }` and optional external asset URI fields (`assetPath?: string; driveFileId?: string`) so legacy IndexedDB/base64 projects still load without migration crashes. |
| `src/utils/projectStorage.ts` | `loadProjectsFromIdb()`, `saveProjectsToIdb()` | `src/App.tsx` (2 refs each) | **Medium Blast Radius.** Preserve IndexedDB as offline cache/fallback; add a sibling `src/utils/driveStorage.ts` adapter instead of breaking IndexedDB signatures. |
| `src/App.tsx` | Root workspace state, `handleImport*`, `loadProjectsFromIdb`, `saveProjectsToIdb`, 9-step router | `src/main.tsx` | **High Blast Radius (1,751 lines).** Keep edits surgical: wire `DriveSyncStatus` state and `Open from Drive` / `Sync to Drive` callbacks into `TopBar` and `ProjectsDrawer` without re-rendering active `<input>` ancestors (IME safety). |
| `src/components/ProjectsDrawer.tsx` | `ProjectsDrawer` | `src/App.tsx` | **Low-Medium Blast Radius.** Add a "Google Drive Episodes" tab/section backed by `GET /api/drive/episodes` alongside local IndexedDB projects and sample projects. |
| `src/components/Step6Export.tsx` | `Step6Export`, `handleStartLocalRender()`, `handleDownloadZipBundle()` | `src/App.tsx` | **Medium Blast Radius.** Keep Option 1 (Browser + Local MP4), Option 2 (`.zip`), and Option 3 (Windows Offline) intact; add "Save Render to Google Drive" toggle/action consuming `driveUploadStatus` from SSE job updates. |
| `src/utils/zip.ts` | `buildProjectZipBundle()`, `buildZipArchive()`, `buildCaptionsSrt()`, `dataUrlToBytes()` | `src/components/Step6Export.tsx` (2 refs), `src/utils/studioCore.test.ts` | **Medium Blast Radius.** Must preserve Windows-safe ZIP headers (`versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, real DOS timestamps) and emit `episode.manifest.json` alongside `storyboard.json` inside `_episode_package.zip`. |
| `server.ts` | `stageStoryboardForEngine()`, `runPythonScript()`, `POST /api/chibi/render`, `GET /api/chibi/jobs/:id`, `GET /api/health` | `Step6Export.tsx`, `Step2ArtStudio.tsx`, `Step4VoiceSync.tsx`, `Step3CastQA.tsx` | **High Blast Radius (1,584 lines).** **Graft Rule:** Reuse this Express server—do **not** introduce a second FastAPI/Flask server. Add `/api/drive/*` routes here and delegate schema adaptation to the shared contract with `engine_v43/scripts/schema_adapter.py`. |
| `engine_v43/scripts/*` | `engine.py`, `audio_engine.py`, `vo_stitcher.py`, `caption_aligner.py`, `reference_scout.py`, `alpha_clean.py`, `alpha_auditor.py`, `shorts_export.py`, `cinema_fx.py`, `chibi_fx.py`, `shot_compiler.py`, `rigs.py`, `sets.py`, `primitives.py` | `server.ts` (`resolveEngineScript()`), `engine_v43/INTEGRITY_SHA256.txt` | **Sealed Vault.** Whenever any script is added/edited inside `engine_v43/scripts/`, purge `__pycache__`, set `PYTHONDONTWRITEBYTECODE=1`, and regenerate `engine_v43/INTEGRITY_SHA256.txt` so the Sealed Skill Pack QA gate stays 100% PASS. |

---

## 4. Detailed Engineering Specifications (G-01 through G-08)

### G-01: Google Drive Persistence & Closed-Loop Write-Back (`server.ts` + `src/utils/driveStorage.ts`)

**Current State:**
- `src/utils/projectStorage.ts` persists exclusively to browser `IndexedDB`.
- `server.ts` writes staged sprites, sets, storyboards, and MP4 outputs into an ephemeral local `jobDir` pruned after 2 hours (`JOB_RETENTION_MS`).
- `server.ts` already generates a `<6.4 MB` preview (`drivePreviewFile`, scaled to `960:-2`, `libx264`, `crf 28`, `+faststart`), but never uploads it anywhere.

**Required Implementation:**
1. Add `googleapis` (or lightweight signed `fetch` against Drive API v3) to `package.json` and create `server/driveClient.ts` imported by `server.ts`.
2. Support two auth modes via `.env`:
   - **Self-Hosted Service Account** (`GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_APPLICATION_CREDENTIALS`) for headless/Docker deployments.
   - **OAuth2 User Token** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`) for personal desktop/Cloud Run self-hosting.
3. Add the following Express endpoints to `server.ts`:
   - `GET /api/drive/status` — Returns `{ connected, authMode, rootFolderId, rootFolderName, episodeCount }`.
   - `GET /api/drive/episodes` — Lists subfolders under `episodes/` with their `episode.manifest.json` metadata and latest render receipt.
   - `GET /api/drive/episodes/:slug` — Loads `episode.manifest.json`, `storyboard.json`, `story_bible.json`, and returns asset proxy URLs (`/api/drive/asset/:fileId`) instead of forcing 25 MB base64 payloads into initial page load.
   - `POST /api/drive/episodes/:slug/save` — Performs incremental diff save: writes `episode.manifest.json` + `storyboard.json` + only changed binary assets (checked by SHA-256) into `episodes/<slug>/`.
   - `POST /api/drive/episodes/:slug/upload-render/:jobId` — Automatically invoked at the end of `POST /api/chibi/render` when `autoSyncToDrive: true` is set, uploading `master_1080p.mp4`, `short_9x16.mp4`, `preview_drive.mp4`, `contact_sheet.png`, `alpha_audit_sheet.png`, `captions.srt`, and `RENDER_RECEIPT.json` into `episodes/<slug>/output/`.

---

### G-02: Headless Python Orchestrator & Schema Parity (`engine_v43/scripts/schema_adapter.py` + `headless_runner.py`)

**Current State:**
- `stageStoryboardForEngine()` in `server.ts` translates UI enums into Python engine enums:
  - `music_mood`: `playful_origin` → `playful_baby`, `suspense_dark` → `tense_pulse`, `triumphant_finale` → `warm_sunrise`
  - `sfx`: `boom` / `vine_boom` / `dramatic_dun` → `impact_boom`, `boing` / `gasp` → `pop`, `chime` / `crowd_cheer` / `sparkle_ting` → `ding`, `sword_slash` → `whoosh`, `sad_trombone` → `record_scratch`
  - `motion`: `bounce` → `hop`, `breathe` → `idle`, `shiver` → `shake_nervous`
  - `fg_parallax`: `sparks` → `embers`, `sparkles` → `petals`, `dust` → `clouds`, `none` → `None`
  - `transition`: `whip_pan` → `whip_left`, `cut` → `None`
  - `actors`: `flip_x: true` → `facing: -1`, `emote: "none"` → `None`
  - `overlays`: filters out `corkboard_pin`, maps `sfx_burst` → `comic_sfx` (`red` → `crimson`, else `gold_light`), resolves `graphic_asset` `/assets/...` → `abs_path`
- None of this translation exists in Python.

**Required Implementation:**
1. Create `engine_v43/scripts/schema_adapter.py` implementing the exact 1-to-1 Python equivalent of `stageStoryboardForEngine()`, plus strict 5-part cardinality logging (`Total N = Matched M + Unmatched U`, `N = Errors E + Silently Empty S + Parsed`) and `stderr` SHA-256 script provenance logging (Graft Section 1).
2. Create `engine_v43/scripts/headless_runner.py` with a single-command CLI:
   ```bash
   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
     --episode-dir ./episodes/<slug> \
     --assets-dir ./shared_assets \
     --workers 2 \
     --export-short \
     --make-drive-preview
   ```
3. Pipeline stages executed deterministically by `headless_runner.py`:
   1. Validate `episode.manifest.json` + `story_bible.json` (run `reference_scout.py` check).
   2. Verify/clean RGBA sprites (`alpha_clean.py`) and enforce mandatory 100% PASS gate via `alpha_auditor.py` (`alpha_audit_sheet.png`).
   3. Stitch per-beat VO clips (`vo_stitcher.py`) if `vo_manifest.json` segments exist, then run `caption_aligner.py` v4.3 enforcing `missing_words == 0` and `overlaps == 0`.
   4. Adapt UI `storyboard.json` via `schema_adapter.py` into `work/staged_storyboard.json`.
   5. Run `audio_engine.py` (6:1 sidechain ducking, `-14 LUFS`, 30 FPS RMS envelope).
   6. Run `engine.py --storyboard work/staged_storyboard.json --audio work/final_mix.wav --envelope work/envelope.json --work work --out output --workers 2` (note: `--out` must always be a directory).
   7. Optionally run `shorts_export.py` (1080x1920 9:16 Short) and FFmpeg `<6.4 MB` `_preview.mp4` (`scale=960:-2`, `crf 28`, `+faststart`).
   8. Emit `output/RENDER_RECEIPT.json` with SHA-256 hashes, frame counts, LUFS, and QA status.
4. Add unit test parity in `src/utils/studioCore.test.ts` verifying `stageStoryboardForEngine()` (TS) and `schema_adapter.py` (Python) produce identical normalized JSON for the same input fixture.

---

### G-03: Lightweight Manifest-Based Project Format (`episode.manifest.json`)

**Current State:**
- `ChibiProject` stores raw `data:image/png;base64,...` and `data:audio/wav;base64,...` inline, producing 6.8–24.5 MB JSON files that cannot be edited cleanly by AI agents or diffed in Drive.

**Required Schema (`episodes/<slug>/episode.manifest.json`, `<50 KB`):**
```json
{
  "schemaVersion": "4.3.1",
  "slug": "cleopatra_what_if",
  "title": "What If You Were Born as Cleopatra?",
  "updatedAt": "2026-12-07T09:05:00Z",
  "updatedBy": "gemini-agent | studio-ui",
  "drive": {
    "episodeFolderId": "<DRIVE_FOLDER_ID>",
    "outputFolderId": "<DRIVE_OUTPUT_FOLDER_ID>"
  },
  "format": {
    "aspectRatio": "16:9+9:16",
    "targetDurationSec": 180,
    "fps": 30,
    "exportShort": true,
    "maxShortDur": 59.5,
    "shortCrf": 22
  },
  "files": {
    "storyBible": "story_bible.json",
    "storyboard": "storyboard.json",
    "voManifest": "vo_manifest.json",
    "alignedCaptions": "aligned_captions.json",
    "masterVo": "vo/master_vo.wav"
  },
  "sprites": {
    "cleopatra_neutral": {
      "path": "sprites/cleopatra_neutral.png",
      "driveFileId": "<OPTIONAL_FILE_ID>",
      "chroma": "#00FF00",
      "alphaAuditPassed": true,
      "sha256": "<HEX>"
    }
  },
  "sets": {
    "alexandria_palace": {
      "path": "sets/alexandria_palace.png",
      "driveFileId": "<OPTIONAL_FILE_ID>",
      "sha256": "<HEX>"
    }
  },
  "qaGates": {
    "ipSafeGuard": "pass",
    "alphaAudit100": "pass",
    "verbatimCaptionsZeroMissing": "pass",
    "shotAssetResolution": "pass"
  }
}
```
- **Backward Compatibility:** Keep support for importing legacy monolithic base64 `.json` files in `src/App.tsx`; on save to Drive, automatically unpack inline data URLs into `sprites/`, `sets/`, and `vo/` and write the slim `episode.manifest.json`.

---

### G-04: Root Agent Bootstrapper (`agent.md` + `STUDIO_MANIFEST.json`)

**Current State:**
- No root `agent.md` or `STUDIO_MANIFEST.json`. Agents waste tool calls enumerating `src/`, `Product_website/`, `.github/`, and `.aistudio/`.

**Required Files at Drive Root (`1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`):**
1. **`agent.md`** (lightweight Tier-2 Federated Drive Spoke per Graft Section 4):
   - Declares canonical Drive IDs for `engine_v43/`, `shared_assets/`, `episodes/`, `renders/`, and `99_Archive/`.
   - Explicit routing rule: **"For video creation requests, DO NOT scan `src/` or `Product_website/`. Pull `engine_v43/` + `shared_assets/fonts/` + target `episodes/<slug>/`, execute `headless_runner.py`, and write outputs back to `episodes/<slug>/output/`."**
   - Links to `engine_v43/SKILL.md` for the 5-stage creative workflow.
2. **`STUDIO_MANIFEST.json`**:
   - Machine-readable contract listing `engineVersion`, `manifestSchemaVersion`, `folderIds`, `requiredPythonPackages`, `defaultWorkers: 2`, and `integrityManifestPath: "engine_v43/INTEGRITY_SHA256.txt"`.

---

### G-05: Canonical Multi-Episode Drive Folder Layout

Create these top-level folders inside `AvEsLuTion_Chibi_Studio` (`1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`) and record their permanent Drive IDs in `STUDIO_MANIFEST.json` and `agent.md`:

```text
AvEsLuTion_Chibi_Studio/
├── agent.md                        # O(1) AI agent router
├── STUDIO_MANIFEST.json            # Permanent folder IDs & schema versions
├── HANDOVER_CURRENT.md             # Session continuity & latest episode status
├── engine_v43/                     # Sealed Python v4.3 render engine + headless_runner.py + requirements.txt
├── shared_assets/                  # Canonical studio assets (synced with public/assets/)
│   ├── callouts/
│   ├── comic-fx/
│   ├── sfx/
│   └── fonts/                      # Bundled .ttf/.otf (ComicNeue-Bold, Bangers-Regular, NotoSansCJKtc)
├── episodes/                       # Live multi-episode workspace (shared by AI agent & Web Studio)
│   └── <episode_slug>/
│       ├── episode.manifest.json
│       ├── story_bible.json
│       ├── storyboard.json
│       ├── vo_manifest.json
│       ├── aligned_captions.json
│       ├── sprites/
│       ├── sets/
│       ├── vo/
│       └── output/                 # master_1080p.mp4, short_9x16.mp4, preview_drive.mp4, contact_sheet.png, captions.srt, RENDER_RECEIPT.json
├── 99_Archive/                     # Archive-Never-Delete vault for superseded renders/manifests
└── (existing web app files: src/, public/, server.ts, package.json, Dockerfile, ...)
```

---

### G-06: Pinned Python Runtime, Offline Font Vault & Unified Asset Resolution

**Current State:**
- No `requirements.txt` exists; `public/assets/` and root `asset/Callout/` are split; Cairo text rendering has no bundled offline font directory.

**Required Implementation:**
1. Create `engine_v43/requirements.txt` pinning `pycairo`, `opencv-python-headless` (or `opencv-python`), `numpy`, `scipy`, `pyphen`, and `Pillow`.
2. Add `engine_v43/scripts/check_env.py` verifying Python version, all required packages, `ffmpeg` binary, and font files before starting any render.
3. Populate `shared_assets/fonts/` with canonical studio `.ttf`/`.otf` fonts (avoiding DejaVu Sans fallback in offline sandboxes; mirrors `Hero_Kai_Comic/00_fonts`, `1PkNXws3RDPq-lyO7U5edFyaSx2SB2Ivk`).
4. Add `--assets-dir` support to `engine.py` and `schema_adapter.py` so `/assets/comic-fx/...`, `/assets/callouts/...`, and `/assets/sfx/...` resolve identically whether invoked from Express (`server.ts`) or headless Python (`headless_runner.py`). Consolidate duplicate `asset/Callout/` into `shared_assets/callouts/`.

---

### G-07: Large-File (`>30 MB`) Drive Upload, Chunking Fallback & `RENDER_RECEIPT.json`

**Current State:**
- Full 3–12 minute 1080p MP4 masters exceed 30–150 MB. Single-shot Drive uploads fail on large binaries in restricted environments, and there is no machine-readable QA receipt.

**Required Implementation:**
1. In `server/driveClient.ts`, implement **Drive API v3 resumable uploads** (`uploadType=resumable`, 8 MB chunk size) for `master_1080p.mp4` and `short_9x16.mp4`.
2. In `engine_v43/scripts/headless_runner.py`, include an optional `--chunk-for-drive-mb 4.8` flag that splits any `>30 MB` master into `<5 MB` `.part_001`..`.part_N` binary chunks + a hardened `reassemble_<slug>.py` (using `Path(__file__).parent` and SHA-256 verification) for sandboxed AI sessions.
3. Emit `episodes/<slug>/output/RENDER_RECEIPT.json` on every completed render:
   ```json
   {
     "slug": "cleopatra_what_if",
     "renderedAt": "2026-12-07T09:30:00Z",
     "engineVersion": "v4.3",
     "durationSec": 182.4,
     "fps": 30,
     "totalFrames": 5472,
     "audioLufs": -14.1,
     "qa": {
       "alphaAuditPass": true,
       "missingCaptionWords": 0,
       "captionOverlaps": 0,
       "integritySha256Pass": true
     },
     "artifacts": {
       "master1080p": { "file": "cleopatra_1080p.mp4", "sizeMb": 48.2, "sha256": "<HEX>", "driveFileId": "<ID>" },
       "short9x16": { "file": "cleopatra_1080p_9x16.mp4", "sizeMb": 14.7, "sha256": "<HEX>", "driveFileId": "<ID>" },
       "drivePreview": { "file": "cleopatra_1080p_preview.mp4", "sizeMb": 5.8, "sha256": "<HEX>", "driveFileId": "<ID>" },
       "contactSheet": { "file": "cleopatra_contact_sheet.png", "driveFileId": "<ID>" },
       "alphaAuditSheet": { "file": "alpha_audit_sheet.png", "driveFileId": "<ID>" },
       "captionsSrt": { "file": "captions.srt", "driveFileId": "<ID>" }
     }
   }
   ```

---

### G-08: Self-Hosted Container, Auth Env & Production Server Build

**Current State:**
- `.env.example` contains only `GEMINI_API_KEY` and `APP_URL`.
- `package.json` defines `"start": "node server.ts"` (no compiled JS server build).
- No `Dockerfile` or `docker-compose.yml` exists to bundle Node + Python + `libcairo2` + `ffmpeg`.

**Required Implementation:**
1. Update `.env.example`:
   ```env
   GEMINI_API_KEY="MY_GEMINI_API_KEY"
   APP_URL="http://localhost:3000"
   STORAGE_BACKEND="drive" # drive | local
   GOOGLE_DRIVE_ROOT_FOLDER_ID="1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS"
   GOOGLE_CLIENT_ID=""
   GOOGLE_CLIENT_SECRET=""
   GOOGLE_REDIRECT_URI="http://localhost:3000/api/auth/google/callback"
   GOOGLE_SERVICE_ACCOUNT_JSON="" # Optional alternative for headless self-hosting
   ENGINE_MAX_WORKERS="2"
   ```
2. Add `build:server` to `package.json` (`esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=dist/server.mjs`) and point `"start": "node dist/server.mjs"`.
3. Add a multi-stage `Dockerfile` + `docker-compose.yml` installing Node 20, Python 3.11, `ffmpeg`, `libcairo2`, `pkg-config`, `engine_v43/requirements.txt`, and `shared_assets/fonts/`, with a persistent volume mount for render staging (never RAM-backed `/tmp`).

---

## 5. Mandatory Graft `always_follow: true` & MWG v1.0 Guardrails

Google AI Studio **must** enforce these active workspace invariants from `000_Graft_Memory/ALWAYS_FOLLOW_CHEATSHEET.md` during implementation:

1. **Single Express Server Rule (No FastAPI):** Keep all API, Drive sync, and Python `child_process` orchestration inside `server.ts`. Do not spin up a second Python web server.
2. **Smart Chroma Magenta Scan:** `reference_scout.py` and `chromaGuard.ts` must scan `attire`, `canonical_traits`, **and** `signature_prop` to auto-switch to Chroma Magenta (`#FF00FF`) whenever any prop or outfit is green/jade/teal, followed by 100% PASS on `alpha_auditor.py` (3px rim-calibrated dark checkerboard).
3. **v4.3 Zero-Drift Caption & Audio Invariants:** Enforce `caption_aligner.py` v4.3 (`missing_words == 0`, `overlaps == 0`, `-35 ms` perceptual attack lead-in), Cairo `spring_pop` floor `max(0.08, ...)`, 6:1 sidechain ducking (`-14 LUFS`, H.264 CRF 24, AAC 192k, `+faststart`), and `engine.py --out` as a directory.
4. **2-vCPU VM & Persistent Disk Hygiene:** Default parallel `bgr24`-to-`ffmpeg` workers to `2` (`--workers 2`); stage heavy video intermediates on persistent disk (never `/tmp`); never execute `rm -rf /tmp/*` (protects `/tmp/shell.sock`).
5. **Sealed Vault Integrity:** Always run with `PYTHONDONTWRITEBYTECODE=1`, purge `__pycache__`, and update `engine_v43/INTEGRITY_SHA256.txt` whenever any `engine_v43/` file changes.
6. **Raw Drive Upload MIME Hygiene:** Upload raw `.md` as `application/x-markdown`, `.html` as `application/octet-stream`, and `.toml` as `application/toml` so Google Drive preserves raw bytes and extensions instead of auto-converting to broken Docs.
7. **Simple-First UI & MWG v1.0 Standards:** Keep White default theme (`#F6F7F9` / `#ffffff`) + dark mode toggle and Zero-Key Gemini Bridge mode intact. Use native `<dialog>` / Popover API, `overflow: clip`, `100dvh`, `event.isComposing` for IME-safe inputs, non-destructive Calm Mode (`animation-name: none !important; animation-play-state: paused !important; transition-duration: 0s !important;`—never `transform: none !important`), and auto-arming Web Audio on first user gesture.
8. **Windows-Safe Pure-JS ZIP:** Preserve `versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, and real DOS timestamps in `src/utils/zip.ts` and verify output with Python `zipfile.testzip()`.
9. **5-Part Parser Cardinality & Provenance:** `schema_adapter.py` and `headless_runner.py` must log absolute script path + SHA-256 checksum to `stderr` and print full 5-part accounting on every run.

---

## 6. Phased Surgical Build Plan & Closed-Loop Verification Gates

### Phase 1 — Headless Parity & Drive Manifest Contract (Unblocks AI Video Creation)
- Create `engine_v43/scripts/schema_adapter.py`, `engine_v43/scripts/headless_runner.py`, `engine_v43/scripts/check_env.py`, and `engine_v43/requirements.txt`.
- Regenerate `engine_v43/INTEGRITY_SHA256.txt`.
- Create root `agent.md`, `STUDIO_MANIFEST.json`, and canonical Drive folders (`episodes/`, `shared_assets/fonts/`, `99_Archive/`).
- **Verification Gate 1:**
  - `python3 engine_v43/scripts/check_env.py` exits `0`.
  - `npx --yes tsx --test src/utils/studioCore.test.ts` passes including TS ↔ Python `schema_adapter` parity test.
  - `python3 engine_v43/scripts/headless_runner.py --episode-dir ./episodes/test_smoke --validate-only` exits `0` with 5-part cardinality log and `missing_words == 0`.

### Phase 2 — Bidirectional Google Drive Sync in Web Studio
- Implement `server/driveClient.ts` and wire `/api/drive/*` routes + auto-upload on render completion in `server.ts`.
- Add `src/utils/driveStorage.ts`, extend `ChibiProject` additively in `src/types/studio.ts`, and wire Drive episode browsing/saving in `ProjectsDrawer.tsx`, `App.tsx`, and `Step6Export.tsx`.
- **Verification Gate 2:**
  - `npm run lint` (`tsc --noEmit`) and `npm run build` pass with 0 errors.
  - Run `000_VM_Toolbox` `web_qa_gate.py` (0 errors) and `visual_qa_capture.py` (desktop + 390x844 mobile: 0 JS SEVERE errors, `CLS <= 0.10`, `0px` horizontal overflow, Calm Mode animations paused).
  - Round-trip test: create episode headlessly via `headless_runner.py` → open in Studio UI from Drive → edit 1 shot → save back to Drive → re-render MP4 + verify `RENDER_RECEIPT.json` in Drive.

### Phase 3 — Self-Hosted Production Packaging
- Update `.env.example`, add `build:server` to `package.json`, and ship `Dockerfile` + `docker-compose.yml`.
- **Verification Gate 3:**
  - `docker compose up --build` starts cleanly; `GET /api/health` returns `pythonReady: true`, `pythonDepsReady: true`, `driveConnected: true`.
  - Archive any superseded files into `99_Archive/` and update `HANDOVER_CURRENT.md`.
