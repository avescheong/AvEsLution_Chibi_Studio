# AvEsLuTion Chibi Studio — Handover Status (v4.3.2)

- **Date:** 2026-12-07
- **Version:** `v4.3.2` (Closed-Loop Self-Hosted Google Drive + Folder Picker Edition)
- **Default Drive Root Folder ID:** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS` (overrideable in-app via Drive folder picker)

## Completed Closed-Loop Architecture Upgrades

1. **Google Drive Persistence & Closed-Loop Sync (G-01):**
   - Express `/api/drive/*` routes powered by `server/driveClient.ts` (supports client-side Firebase Google Sign-In Bearer tokens and self-hosted Service Account credentials via `GOOGLE_SERVICE_ACCOUNT_JSON` / `GOOGLE_APPLICATION_CREDENTIALS`).
   - Incremental diff save via SHA-256 asset hashing so unchanged sprites/sets/VO are skipped on sync.
   - Resumable Drive API v3 uploads (`uploadType=resumable`, 8 MB chunks) for large 1080p MP4 masters, 9:16 Shorts, `<6.4 MB` Drive previews, contact sheets, `captions.srt`, and `RENDER_RECEIPT.json`.
   - Raw Drive MIME hygiene (`.md` -> `application/x-markdown`, `.html` -> `application/octet-stream`, `.toml` -> `application/toml`).
2. **Headless Python Orchestrator & Schema Parity (G-02):**
   - Added `engine_v43/scripts/schema_adapter.py`, `engine_v43/scripts/headless_runner.py`, `engine_v43/scripts/check_env.py`, and `engine_v43/requirements.txt`.
   - Verified 1-to-1 parity between TypeScript `stageStoryboardForEngine()` and Python `schema_adapter.py`.
   - Regenerated `engine_v43/INTEGRITY_SHA256.txt` cleanly with zero `__pycache__`.
3. **Lightweight `episode.manifest.json` Format (G-03):**
   - Additive `driveSync`, `assetPath`, `driveFileId`, and `sha256` fields on `ChibiProject` types (100% backward-compatible with local IndexedDB and legacy base64 `.json` imports).
   - `episode.manifest.json` is emitted in both Google Drive episodes and downloaded `_episode_package.zip` archives (with Windows-safe `versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, real DOS timestamps).
4. **Root AI Entrypoint & Canonical Workspace Folders (G-04, G-05, G-06):**
   - Added `agent.md`, `STUDIO_MANIFEST.json`, `episodes/`, `shared_assets/` (`callouts/`, `comic-fx/`, `sfx/`, `fonts/`), and `99_Archive/`.
5. **Self-Hosted Docker Stack & Production Server Build (G-08):**
   - Updated `.env.example`, added `npm run build:server` (`dist/server.mjs`), and shipped `Dockerfile` + `docker-compose.yml` bundling Node 20, Python 3.11, FFmpeg, `libcairo2`, and `engine_v43/requirements.txt`.

## Working Samples Verified

- **Cleopatra VII**: 36 scenes, 30 sprites, 139.4s VO, synced captions.
- **Sun Wukong**: 9 scenes, 9 sprites, 42.3s narrated VO, full Stage Plan & SFX.
