# AvEsLuTion Chibi Studio — Handover Status (v4.3.5)

- **Date:** 2026-12-09
- **Version:** `v4.3.5` (Closed-Loop Self-Hosted Google Drive Hardening Patch)
- **Default Drive Root Folder ID (Permanent):** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS` (overrideable in-app via Drive folder picker; subfolders are always resolved via `parentId = root` name lookup using `STUDIO_MANIFEST.json -> folders`)

## Completed Closed-Loop Architecture Upgrades

1. **Export-Safe Production Container (`Dockerfile.studio` + `docker-compose.yml`):**
   - Added root `Dockerfile.studio` (`node:20-slim` + Python 3 + FFmpeg + `libcairo2-dev` + `fontconfig` + `fonts-liberation` + `fonts-noto-cjk` + `/opt/venv` with `engine_v43/requirements.txt` + `shared_assets/fonts/*.{ttf,otf}` installed into `/usr/local/share/fonts/studio/` via `fc-cache -f` + `npm run build` + `PYTHONDONTWRITEBYTECODE=1` + `npm run start:prod`).
   - Updated `docker-compose.yml` to build with `dockerfile: Dockerfile.studio` and added a container `healthcheck` against `http://localhost:3000/api/health`.
   - Named `Dockerfile.studio` specifically so AI Studio ZIP exports never drop an extensionless `Dockerfile`.
2. **True Zero-Base64 Drive-Backed Rendering (`POST /api/drive/episodes/:slug/render`):**
   - Server pulls `episode.manifest.json`, `storyboard.json`, `vo_manifest.json`, `sprites/*`, `sets/*`, and `vo/*` directly from Google Drive `episodes/<slug>/` into persistent `STUDIO_WORK_DIR` staging (bypassing browser base64 payload limits on 3–5 minute episodes).
   - Runs `engine_v43/scripts/headless_runner.py --workers 2 --export-short --make-drive-preview`, streams live progress over existing `/api/chibi/jobs/:id` SSE, and uploads completed `output/*` artifacts + `RENDER_RECEIPT.json` back to Drive `episodes/<slug>/output/`.
   - Added a **Drive 1080p MP4** button in Step 9 (`Step6Export.tsx`) when the active episode is synced to Drive, and raised `express.json({ limit: '60mb' })` for legacy local base64 renders.
3. **Production Hardening in `server/driveClient.ts`:**
   - **Archive-Never-Delete (`99_Archive/`):** Before `saveEpisodeToDrive` or `uploadRenderOutputsToDrive` overwrites `episode.manifest.json`, `storyboard.json`, or `RENDER_RECEIPT.json`, the prior Drive file is copied into `99_Archive/<slug>/<ISO_timestamp>/` via Drive API `files.copy` (best-effort, non-blocking).
   - **Retry + Jittered Exponential Backoff:** All Drive API `fetch` calls (including 8 MB resumable upload chunks) automatically retry HTTP `429`, `500`, `502`, `503`, `504` up to 3 times.
   - **Optimistic Concurrency Guard (`409 Conflict`):** `saveEpisodeToDrive` accepts `expectedUpdatedAt` and returns HTTP `409` with both local and Drive timestamps whenever Drive is newer, prompting the user to **Reload from Drive** or **Force Overwrite**.
   - **401 Token-Expiry Fallback:** If a browser Bearer OAuth token expires mid-render (`401`) and `GOOGLE_SERVICE_ACCOUNT_JSON` or `GOOGLE_APPLICATION_CREDENTIALS` is configured on the host, Drive writes/uploads automatically fall back to the Service Account token.
   - **Shared Assets Sync (`POST /api/drive/sync-shared-assets`):** Added `syncSharedAssetsFromDrive` so self-hosted containers can pull missing `.ttf`/`.otf` fonts, SFX, callouts, and comic-fx from Drive `shared_assets/`.
4. **Non-Destructive Code-Only Drive Sync (`scripts/sync-code-to-drive.mjs` + `npm run sync:drive`):**
   - Updates app code and `engine_v43/` in-place inside `GOOGLE_DRIVE_ROOT_FOLDER_ID` using `parentId = root` name lookup and `PATCH`, strictly excluding `episodes/` and `99_Archive/` and preserving existing `.ttf`/`.otf` fonts in `shared_assets/fonts/`.
   - Removed stale hardcoded subfolder IDs from `STUDIO_MANIFEST.json -> driveFolderIds` (keeping only permanent `driveRootFolderId` + `folders` name map).
5. **Live Browser Preview Facing Parity (`src/utils/stageFrameMath.ts`):**
   - Applied `applyMutualEyeLineFacing` via `resolveStageActorsWithMutualFacing` across `LiveChibiPreview.tsx` and `browserVideoExporter.ts`, respecting sprite `naturalFacing` and actor `lockFacing` so live browser editing matches Python 1-to-1 when two actors are dragged past each other.
6. **Sealed Engine Integrity & Zero `__pycache__`:**
   - Regenerated `engine_v43/INTEGRITY_SHA256.txt` with `PYTHONDONTWRITEBYTECODE=1` and verified zero `__pycache__` in `engine_v43/`.

## Working Samples Verified

- **Cleopatra VII**: 36 scenes, 30 sprites, 139.4s VO, synced captions.
- **Sun Wukong**: 9 scenes, 9 sprites, 42.3s narrated VO, full Stage Plan & SFX.
