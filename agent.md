# AvEsLuTion Chibi Studio — AI Agent Entrypoint (v4.3.4)

- **Drive Root Folder ID (Permanent):** `1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS`
  *(Subfolder IDs listed under `STUDIO_MANIFEST.json -> driveFolderIds` are convenience hints; if any subfolder ID is missing or rotated after a repo re-upload, always fall back to `parentId = root` name lookup using `STUDIO_MANIFEST.json -> folders`.)*
- **Engine Contract:** `STUDIO_MANIFEST.json`
- **Creative Workflow Guide:** `engine_v43/SKILL.md`
- **Session Continuity:** `HANDOVER_CURRENT.md`

---

## O(1) Routing Rule for Video Creation Requests

When asked to **create, edit, or render an episode video**:

1. **DO NOT scan `src/`, `Product_website/`, `scripts/`, or `dist/`.** Those belong to the interactive React web studio.
2. Read `STUDIO_MANIFEST.json` first for canonical paths (`folders`), permanent Drive root ID + subfolder hints (`driveFolderIds` — fall back to `parentId = root` name lookup if re-uploaded), studio version (`4.3.4`), manifest schema (`4.3.1`), and Python dependency requirements.
3. Pull only:
   - `engine_v43/` (sealed Python renderer + `schema_adapter.py` + `headless_runner.py` + `alpha_auditor.py` + `caption_aligner.py` + `check_env.py`)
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
   *(Add `--validate-only` for fast zero-render validation, `--skip-alpha-audit` only when explicitly overriding the visual alpha gate, or `--chunk-for-drive-mb 4.8` when a master MP4 exceeds 30 MB in sandboxed sessions. `--make-drive-preview` automatically scales to `640:-2` / CRF `33` / `64k` audio for episodes >90s to stay strictly under `6.0 MB`.)*
6. Write all outputs back into `episodes/<episode_slug>/output/` (`master_1080p.mp4`, `*_9x16.mp4`, `*_preview.mp4`, `*_contact_sheet.png`, `alpha_audit_sheet.png`, `captions.srt`, and `RENDER_RECEIPT.json`) and update `episodes/<episode_slug>/episode.manifest.json`.
7. Archive superseded manifests or renders into `99_Archive/` (never hard-delete).

---

## Canonical Workspace Layout

| Folder / File | Purpose |
| :--- | :--- |
| `STUDIO_MANIFEST.json` | Machine-readable studio version (`4.3.4`), permanent Drive root ID, subfolder ID hints (with `parentId = root` name fallback), and folder paths |
| `engine_v43/` | Sealed Python v4.3 render engine, `requirements.txt`, `INTEGRITY_SHA256.txt` |
| `shared_assets/` | Canonical `callouts/`, `comic-fx/`, `sfx/`, and offline `fonts/` |
| `episodes/<slug>/` | Lightweight manifest (`episode.manifest.json` including sprite `naturalFacing`), `story_bible.json`, `storyboard.json`, `vo_manifest.json`, `sprites/`, `sets/`, `vo/`, `output/` |
| `99_Archive/` | Archive-never-delete vault for superseded outputs |

---

## Mandatory Render & QA Guardrails

- Always set `PYTHONDONTWRITEBYTECODE=1` and never commit `__pycache__` inside `engine_v43/`.
- Default to `--workers 2` on 2-vCPU hosts; stage intermediates on persistent disk (never RAM-backed `/tmp`).
- Enforce Smart Chroma Magenta (`#FF00FF`) whenever `attire`, `canonical_traits`, or `signature_prop` includes green/jade/teal tones.
- Enforce the **2-Character Mutual Eye-Line Rule**: on 2-actor shots, left actor (`smaller x`) faces RIGHT and right actor (`larger x`) faces LEFT relative to each sprite's `naturalFacing` (`1` = right default, `-1` = left) unless `lockFacing: true` is set.
- Enforce real Alpha Audit (`alpha_auditor.py`, with protected head/eye/hair highlight zone `cy = 0.04..0.56`), `missingCaptionWords == 0`, `captionOverlaps == 0`, standard `output/captions.srt`, live `ffmpeg -af ebur128` LUFS measurement in `RENDER_RECEIPT.json`, and `--out` as a directory path on `engine.py`.
- Upload raw `.md` as `application/x-markdown`, `.html` as `application/octet-stream`, and `.toml` as `application/toml` when writing to Google Drive.
