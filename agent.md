# AvEsLuTion Chibi Studio — AI Agent Entrypoint (v4.3.5)

- **Drive Root Folder ID (Permanent):** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`
  *(Resolve all subfolders dynamically via `parentId = root` name lookup using `STUDIO_MANIFEST.json -> folders` so nothing goes stale across code syncs or repo re-uploads.)*
- **Engine Contract:** `STUDIO_MANIFEST.json`
- **Creative Workflow Guide:** `engine_v43/SKILL.md`
- **Session Continuity:** `HANDOVER_CURRENT.md`
- **Export-Safe Production Container:** `Dockerfile.studio` (referenced by `docker-compose.yml` so AI Studio exports never drop an extensionless `Dockerfile`)

---

## O(1) Routing Rule for Video Creation Requests

When asked to **create, edit, or render an episode video**:

1. **DO NOT scan `src/`, `Product_website/`, `scripts/`, or `dist/`.** Those belong to the interactive React web studio.
2. Read `STUDIO_MANIFEST.json` first for canonical paths (`folders`), permanent Drive root ID (`driveRootFolderId` — resolve subfolders via `parentId = root` name lookup), studio version (`4.3.5`), manifest schema (`4.3.1`), and Python dependency requirements.
3. Pull only:
   - `engine_v43/` (sealed Python renderer + `schema_adapter.py` + `headless_runner.py` + `alpha_auditor.py` + `caption_aligner.py` + `check_env.py`)
   - `shared_assets/` (`callouts/`, `comic-fx/`, `sfx/`, `fonts/` — or call `POST /api/drive/sync-shared-assets` on a self-hosted container)
   - Target episode workspace: `episodes/<episode_slug>/`
4. Validate runtime first:
   ```bash
   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/check_env.py --json
   ```
5. Execute the deterministic closed-loop pipeline (either directly via CLI or through Express zero-base64 `POST /api/drive/episodes/:slug/render`):
   ```bash
   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
     --episode-dir ./episodes/<episode_slug> \
     --assets-dir ./shared_assets \
     --workers 2 \
     --export-short \
     --make-drive-preview
   ```
   *(Add `--validate-only` for fast zero-render validation, `--skip-alpha-audit` only when explicitly overriding the visual alpha gate, or `--chunk-for-drive-mb 4.8` when a master MP4 exceeds 30 MB in sandboxed sessions. `--make-drive-preview` automatically scales to `640:-2` / CRF `33` / `64k` audio for episodes >90s to stay strictly under `6.0 MB`.)*
6. Write all outputs back into `episodes/<episode_slug>/output/` (`master_1080p.mp4`, `*_9x16.mp4`, `*_preview.mp4`, `*_contact_sheet.png`, `alpha_audit_sheet.png`, `captions.srt`, and `RENDER_RECEIPT.json`) and update `episodes/<episode_slug>/episode.manifest.json`.
7. **Archive-Never-Delete (`99_Archive/`):** Before overwriting `episode.manifest.json`, `storyboard.json`, or `RENDER_RECEIPT.json` in Drive, copy the prior file into `99_Archive/<slug>/<ISO_timestamp>/`. Never hard-delete episodes, fonts, or prior receipts.
8. **Code-Only Drive Updates (`npm run sync:drive`):** Use `scripts/sync-code-to-drive.mjs` to update app code and `engine_v43/` in-place via `PATCH` while strictly excluding `episodes/` and `99_Archive/` and preserving existing `.ttf`/`.otf` fonts in `shared_assets/fonts/`.

---

## Canonical Workspace Layout

| Folder / File | Purpose |
| :--- | :--- |
| `STUDIO_MANIFEST.json` | Machine-readable studio version (`4.3.5`), permanent `driveRootFolderId`, `folders` name map, and `Dockerfile.studio` reference |
| `engine_v43/` | Sealed Python v4.3 render engine, `requirements.txt`, `INTEGRITY_SHA256.txt` |
| `shared_assets/` | Canonical `callouts/`, `comic-fx/`, `sfx/`, and offline `fonts/` |
| `episodes/<slug>/` | Lightweight manifest (`episode.manifest.json` including sprite `naturalFacing`), `story_bible.json`, `storyboard.json`, `vo_manifest.json`, `sprites/`, `sets/`, `vo/`, `output/` |
| `99_Archive/` | Archive-never-delete vault (`99_Archive/<slug>/<ISO_timestamp>/`) for superseded manifests, storyboards, and render receipts |

---

## Mandatory Render & QA Guardrails

- Always set `PYTHONDONTWRITEBYTECODE=1` and never commit `__pycache__` inside `engine_v43/`.
- Default to `--workers 2` on 2-vCPU hosts; stage intermediates on persistent disk (`STUDIO_WORK_DIR`, never RAM-backed `/tmp`).
- Enforce Smart Chroma Magenta (`#FF00FF`) whenever `attire`, `canonical_traits`, or `signature_prop` includes green/jade/teal tones.
- Enforce the **2-Character Mutual Eye-Line Rule**: on 2-actor shots, left actor (`smaller x`) faces RIGHT and right actor (`larger x`) faces LEFT relative to each sprite's `naturalFacing` (`1` = right default, `-1` = left) unless `lockFacing: true` is set — matched 1-to-1 across live browser preview (`stageFrameMath.ts`), Express staging (`storyboardStaging.ts`), and Python (`schema_adapter.py`).
- Enforce real Alpha Audit (`alpha_auditor.py`, with protected head/eye/hair highlight zone `cy = 0.04..0.56`), `missingCaptionWords == 0`, `captionOverlaps == 0`, standard `output/captions.srt`, live `ffmpeg -af ebur128` LUFS measurement in `RENDER_RECEIPT.json`, and `--out` as a directory path on `engine.py`.
- Upload raw `.md` as `application/x-markdown`, `.html` as `application/octet-stream`, and `.toml` as `application/toml` when writing to Google Drive.
