# AvEsLuTion Chibi Studio — Handover Status (v4.3.4)

- **Date:** 2026-12-08
- **Version:** `v4.3.4` (180s Live Render Parity, Mutual Eye-Line & Preview Cap Patch)
- **Default Drive Root Folder ID (Permanent):** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS` (overrideable in-app via Drive folder picker; subfolder IDs in `STUDIO_MANIFEST.json -> driveFolderIds` fall back to `parentId = root` name lookup if re-uploaded)

## Completed Closed-Loop Architecture Upgrades

1. **Google Drive Persistence & Closed-Loop Sync (G-01):**
   - Express `/api/drive/*` routes powered by `server/driveClient.ts` (supports client-side Firebase Google Sign-In Bearer tokens and self-hosted Service Account credentials via `GOOGLE_SERVICE_ACCOUNT_JSON` / `GOOGLE_APPLICATION_CREDENTIALS`).
   - Incremental diff save via SHA-256 asset hashing so unchanged sprites/sets/VO are skipped on sync.
   - Resumable Drive API v3 uploads (`uploadType=resumable`, 8 MB chunks) for large 1080p MP4 masters, 9:16 Shorts, duration-aware `<6.0 MB` Drive previews, contact sheets, `captions.srt`, and `RENDER_RECEIPT.json`.
   - Raw Drive MIME hygiene (`.md` -> `application/x-markdown`, `.html` -> `application/octet-stream`, `.toml` -> `application/toml`).
   - Permanent Drive root folder ID + subfolder hints mapped under `STUDIO_MANIFEST.json -> driveFolderIds` with `parentId = root` name-lookup fallback documented.
2. **Headless Python Orchestrator, Mutual Eye-Line & Real QA Gates (G-02 / v4.3.3–v4.3.4):**
   - Added `engine_v43/scripts/schema_adapter.py`, `engine_v43/scripts/headless_runner.py`, `engine_v43/scripts/check_env.py`, and `engine_v43/requirements.txt`.
   - Enforced the 2-character mutual eye-line rule (`naturalFacing: 1 | -1`, `lockFacing` override), `0..1` -> `1920x1080` coordinate normalization (`_norm_coord`), `scale` -> `height` (`320..780`) sizing, and `speech` -> `speech_bubble` normalization with 1-to-1 TS↔Python parity.
   - Expanded `alpha_auditor.py` protected head/eye/hair highlight zone (`cy = 0.04..0.56`) to prevent false positives on silver/white hair buns, wired real Alpha Audit + Caption Alignment + `output/captions.srt` + live `ffmpeg -af ebur128` LUFS + duration-aware `<6.0 MB` Drive previews in `headless_runner.py`.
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
