# Follow-Up Sprint Refinement Prompts (For Google AI Studio)

Use these optional follow-up prompts after the initial build if you want to deepen any specific part cleanly:

## Sprint 2 Polish — Live HTML5 Canvas Chroma Keyer & Alpha Auditor
> Upgrade `src/components/Step3CastQA.tsx` so that dropping any PNG/JPG sprite runs a real pixel-level HSV Chroma Green (`#00FF00`) / Chroma Magenta (`#FF00FF`) / `white_smart` preview directly on an HTML5 `<canvas>` over a dark high-contrast checkerboard (`#48424E` / `#2E2A34`). Wire the Tolerance (`10–50`), Edge Erosion (`0–3 px`), Despill, and Eye-Zone Safe Box overlay (`0.18–0.82 X`, `0.20–0.56 Y`) sliders to re-render the canvas in <100 ms, compute real 3px outer-rim spill pixel count and white edge halo %, and allow downloading the cleaned RGBA PNG directly or sending it to `POST /api/chibi/alpha`.

## Sprint 3 Polish — Interactive 16:9 Stage Drag-and-Drop & Cue-Word Cut Snapper
> Upgrade `src/components/LiveChibiPreview.tsx` and `src/components/Step5StageMix.tsx` so users can click and drag any chibi actor directly on the 16:9 stage canvas to update `actor.x` and `actor.y` in real time, drag a corner handle to resize `actor.height` (`450–700 px`), scrub the playhead across `0..duration` with real-time gold word-pop karaoke highlighting driven by `caption.words`, and click any word chip in the caption strip to snap the current shot's `start` or `end` boundary directly to that exact timestamp.

## Sprint 4 Polish — Express SSE Local Render Runner & Windows Offline Packager
> Complete `server.ts` with `POST /api/chibi/scout`, `POST /api/chibi/alpha`, `POST /api/chibi/sync-vo`, `POST /api/chibi/render`, and `GET /api/chibi/jobs/:id` (Server-Sent Events streaming real stdout/frame progress from `engine_v43/scripts/engine.py` and `shorts_export.py`). Verify `scripts/build-windows-offline.mjs` bundles `dist/`, `server.js`, and `engine_v43/` into a clean Windows offline folder with a 1-click `start_chibi_studio.bat`.
