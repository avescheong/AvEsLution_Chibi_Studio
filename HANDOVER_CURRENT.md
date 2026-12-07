# AvEsLuTion Chibi Studio — Handover Status (v4.3.3)

- **Date:** 2026-12-07
- **Version:** `v4.3.3` (Closed-Loop QA Verification & Container Hardening Patch)
- **Default Drive Root Folder ID:** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS` (overrideable in-app via Drive folder picker; permanent folder IDs mapped in `STUDIO_MANIFEST.json -> driveFolderIds`)

## Completed Closed-Loop Architecture Upgrades

1. **Google Drive Persistence & Closed-Loop Sync (G-01):**
   - Express `/api/drive/*` routes powered by `server/driveClient.ts` (supports client-side Firebase Google Sign-In Bearer tokens and self-hosted Service Account credentials via `GOOGLE_SERVICE_ACCOUNT_JSON` / `GOOGLE_APPLICATION_CREDENTIALS`).
   - Incremental diff save via SHA-256 asset hashing so unchanged sprites/sets/VO are skipped on sync.
   - Resumable Drive API v3 uploads (`uploadType=resumable`, 8 MB chunks) for large 1080p MP4 masters, 9:16 Shorts, `<6.4 MB` Drive previews, contact sheets, `captions.srt`, and `RENDER_RECEIPT.json`.
   - Raw Drive MIME hygiene (`.md` -> `application/x-markdown`, `.html` -> `application/octet-stream`, `.toml` -> `application/toml`).
   - Permanent Drive folder IDs (`root`, `engine`, `engineScripts`, `sharedAssets`, `fonts`, `episodes`, `archive`) added under `STUDIO_MANIFEST.json -> driveFolderIds`.
2. **Headless Python Orchestrator, Real QA Gates & Schema Parity (G-02 / v4.3.3):**
   - Added `engine_v43/scripts/schema_adapter.py`, `engine_v43/scripts/headless_runner.py`, `engine_v43/scripts/check_env.py`, and `engine_v43/requirements.txt`.
   - Wired real Alpha Audit gate (`alpha_auditor.py`, with `--skip-alpha-audit` override), real Caption Alignment & Verbatim Audit gate (`caption_aligner.py` + non-zero missing word / overlap failure), standard `output/captions.srt` generation, and live `ffmpeg -af ebur128` LUFS loudness measurement into `headless_runner.py` and `RENDER_RECEIPT.json`.
   - Verified 1-to-1 parity between TypeScript `stageStoryboardForEngine()` and Python `schema_adapter.py`.
   - Regenerated `engine_v43/INTEGRITY_SHA256.txt` cleanly with `PYTHONDONTWRITEBYTECODE=1` and zero `__pycache__`.
3. **Lightweight `episode.manifest.json` Format (G-03):**
   - Additive `driveSync`, `assetPath`, `driveFileId`, and `sha256` fields on `ChibiProject` types (100% backward-compatible with local IndexedDB and legacy base64 `.json` imports).
   - `episode.manifest.json` is emitted in both Google Drive episodes and downloaded `_episode_package.zip` archives (with Windows-safe `versionMadeBy = 0x0014`, `FILE_ATTRIBUTE_ARCHIVE = 0x20`, real DOS timestamps).
4. **Root AI Entrypoint & Canonical Workspace Folders (G-04, G-05, G-06):**
   - Added `agent.md`, `STUDIO_MANIFEST.json`, `episodes/`, `shared_assets/` (`callouts/`, `comic-fx/`, `sfx/`, `fonts/`), and `99_Archive/`.
5. **Self-Hosted Docker Stack & Production Server Build (G-08 / v4.3.3):**
   - Updated `.env.example`, added `npm run build:server` (`dist/server.mjs`), and shipped root `Dockerfile` (`node:20-slim` + Python 3 + FFmpeg + `libcairo2-dev` + `fontconfig` + `fonts-liberation` + `fonts-noto-cjk` + `/usr/local/share/fonts/studio/` + `fc-cache -f` + `PYTHONDONTWRITEBYTECODE=1`) + `docker-compose.yml`.

## Working Samples Verified

- **Cleopatra VII**: 36 scenes, 30 sprites, 139.4s VO, synced captions.
- **Sun Wukong**: 9 scenes, 9 sprites, 42.3s narrated VO, full Stage Plan & SFX.
