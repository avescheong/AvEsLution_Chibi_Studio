# AvEsLuTion Chibi Studio — AI Agent Entrypoint (v4.3.1)

- **Drive Root Folder ID:** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`
- **Engine Contract:** `STUDIO_MANIFEST.json`
- **Creative Workflow Guide:** `engine_v43/SKILL.md`
- **Session Continuity:** `HANDOVER_CURRENT.md`

---

## O(1) Routing Rule for Video Creation Requests

When asked to **create, edit, or render an episode video**:

1. **DO NOT scan `src/`, `Product_website/`, `scripts/`, or `dist/`.** Those belong to the interactive React web studio.
2. Read `STUDIO_MANIFEST.json` first for canonical paths, schema version (`4.3.1`), and Python dependency requirements.
3. Pull only:
   - `engine_v43/` (sealed Python renderer + `schema_adapter.py` + `headless_runner.py` + `check_env.py`)
   - `shared_assets/` (`callouts/`, `comic-fx/`, `sfx/`, `fonts/`)
   - Target episode workspace: `episodes/<episode_slug>/`
4. Validate runtime first:
   ```bash
   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/check_env.py --json
   ```
5. Execute the deterministic closed-loop pipeline:
   ```bash
   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/headless_runner.py \
     --episode-dir ./episodes/<episode_slug> \
     --assets-dir ./shared_assets \
     --workers 2 \
     --export-short \
     --make-drive-preview
   ```
   *(Add `--validate-only` for fast zero-render validation, or `--chunk-for-drive-mb 4.8` when a master MP4 exceeds 30 MB in sandboxed sessions.)*
6. Write all outputs back into `episodes/<episode_slug>/output/` (`master_1080p.mp4`, `*_9x16.mp4`, `*_preview.mp4`, `*_contact_sheet.png`, `captions.srt`, and `RENDER_RECEIPT.json`) and update `episodes/<episode_slug>/episode.manifest.json`.
7. Archive superseded manifests or renders into `99_Archive/` (never hard-delete).

---

## Canonical Workspace Layout

| Folder / File | Purpose |
| :--- | :--- |
| `STUDIO_MANIFEST.json` | Machine-readable studio version, Drive root ID, and folder paths |
| `engine_v43/` | Sealed Python v4.3 render engine, `requirements.txt`, `INTEGRITY_SHA256.txt` |
| `shared_assets/` | Canonical `callouts/`, `comic-fx/`, `sfx/`, and offline `fonts/` |
| `episodes/<slug>/` | Lightweight manifest (`episode.manifest.json`), `story_bible.json`, `storyboard.json`, `vo_manifest.json`, `sprites/`, `sets/`, `vo/`, `output/` |
| `99_Archive/` | Archive-never-delete vault for superseded outputs |

---

## Mandatory Render & QA Guardrails

- Always set `PYTHONDONTWRITEBYTECODE=1` and never commit `__pycache__` inside `engine_v43/`.
- Default to `--workers 2` on 2-vCPU hosts; stage intermediates on persistent disk (never RAM-backed `/tmp`).
- Enforce Smart Chroma Magenta (`#FF00FF`) whenever `attire`, `canonical_traits`, or `signature_prop` includes green/jade/teal tones.
- Enforce `missing_words == 0`, `overlaps == 0`, `-14 LUFS` audio loudness, and `--out` as a directory path on `engine.py`.
- Upload raw `.md` as `application/x-markdown`, `.html` as `application/octet-stream`, and `.toml` as `application/toml` when writing to Google Drive.
