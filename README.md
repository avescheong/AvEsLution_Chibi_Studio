# AvEsLuTion What-If-Born Chibi Studio (v4.3)

A commercial-grade, 9-step visual production studio for creating **“What If You Were Born as…?”** animated Chibi documentary videos for YouTube (`16:9`) and Shorts (`9:16`), powered by a **Gemini Bridge** (zero-API-key copy-and-paste workflow) or optional **Direct Gemini API** mode, plus a sealed local **v4.3 Python/Cairo/FFmpeg** render engine.

- **Product Landing Page**: [avescheong.github.io/AvEsLution_Chibi_Studio](https://avescheong.github.io/AvEsLution_Chibi_Studio/) (hosted via GitHub Pages from `Product_website/`)
- **Aves Cheong Ecosystem Hub**: [avescheong.github.io/GitHub_Aves_Cheong](https://avescheong.github.io/GitHub_Aves_Cheong/)

---

## What’s New (Recent Studio Updates)

- **Commercial-Grade Studio Redesign (White Default + Dark Mode)**:
  - Clean light theme by default (`#F6F7F9` canvas with hairline elevated cards) and a full-contrast dark theme toggle (`#080C16`), persisted across sessions.
  - **2-Tier Top Command Bar**: Workspace controls (`Guided | Pro`, `Gemini Bridge | API`, UI sound mute, light/dark theme switch, `Save Work`, and `Projects`) live at the top alongside the active episode breadcrumb, above a dedicated **9-step production pipeline rail** with live completion checkmarks and responsive mobile controls.
- **9-Step End-to-End Production Pipeline**:
  1. **Hero (`1. Hero`)** — Set aspect ratio (`YouTube + Short`, `16:9`, `9:16`) and runtime (`60s`–`5 min`), scout 20 fresh legends in Gemini, pick from the curated Hero Catalog, or type any custom historical/mythological figure.
  2. **Story Blueprint (`2. Story`)** — Generate an all-in-one Episode Pack (cast, starter scenes, and spoken narration script) in one Gemini prompt, inspect/edit cast & scenes, and auto-fix trademarked terms with **IP-Safe Prompt Guard**.
  3. **Voice & Music (`3. Voice`)** — Copy a ready-to-run Voiceover generation prompt or clean narration-only script, upload single or multi-clip VO audio with **automatic acoustic pause-span DP caption sync** (plus `.SRT`/`.VTT` import and offset/stretch sliders), audition 4 built-in background scores, upload custom music, and stamp **8 playable Comic SFX pads** (`Boom`, `Clang`, `Whoosh`, `Pop`, `Boing`, `Chime`, `Scratch`, `Dramatic Dun`) onto the timeline.
  4. **Scenes Planning (`4. Scenes Planning`)** — Break your locked voiceover timeline into ~2s–5s visual beats (9 to 45 scenes across 1–5 clean `3×3` batches) aligned 1-to-1 with your script.
  5. **Background Scenes (`5. Scenes`)** — Bulk-generate `16:9` background sheets in Gemini (`All-in-One` grid, `Exact 2×2` batches, or `3×3` multi-batches), then upload a single sheet to **auto-slice** into individual scene slots or paste directly with `Ctrl+V`.
  6. **Cast Characters (`6. Cast`)** — Smart Chroma (`#00FF00` Green / `#FF00FF` Magenta) bulk character sheet generation, auto-slicing & browser alpha keying with Eye-Zone protection, fine-tune chroma/despill/erosion/feather controls (single or bulk all-at-once), and **Zero-Drift Expression Cloning**.
  7. **Stage Planning (`7. Stage Planning`)** — Choreograph character placements, scales, speech bubbles, Comic FX, callouts, props, camera moves, and SFX aligned 1-to-1 with your locked scenes (supports full-episode or 9-shot batch merge).
  8. **Stage Editor (`8. Editor`)** — Interactive drag-and-resize Live Stage Canvas with `9:16 Safe Guide`, speech bubbles, Studio FX/callout overlays, actor movement & anime emotes, camera presets, audio/SFX controls, and a zoomable **Visual Multi-Track Timeline** with shot trimming & splitting.
  9. **Pre-Flight QA & Export (`9. Export`)** — 5 automated quality gates (Sealed Skill Pack Vault, 100% Cast Alpha QA, 0-Missing-Words Verbatim Captions, IP-Safe Guard, Shot Asset Resolution), **1-Click Protected Episode `.zip` Export**, and **1-Click Local 1080p MP4 + 9:16 Short Render**.
- **IndexedDB + JSON Backup Persistence**: Automatically persists large multi-batch scene sheets, cast sprites, and uploaded voiceover audio in browser IndexedDB, with 1-click `Save Work` JSON backup download and `Projects` drawer management.

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons
- **Backend / Orchestrator**: Express (`server.ts`) with `@google/genai` SDK (optional Direct API mode) and SSE live render progress
- **Audio & Media Utilities**: Web Audio API synthesizer & `.wav` SFX engine, client-side audio envelope VAD caption aligner, contact-sheet grid slicer, chroma-key alpha processor, pure PKZIP exporter
- **Local Video Engine**: Sealed Python v4.3 pipeline in `engine_v43/` (Cairo, OpenCV, NumPy, SciPy, Pyphen, FFmpeg)

---

## Getting Started

### Prerequisites

- **Node.js 18+** (required)
- **Optional (Direct API mode)**: Copy `.env.example` to `.env` and set `GEMINI_API_KEY`. *(Not required for default Gemini Bridge mode.)*
- **Optional (Local MP4 video rendering in Step 9)**:
  - Python 3 with packages:
    ```bash
    pip install pycairo opencv-python numpy scipy pyphen
    ```
  - `ffmpeg` available on your system `PATH`

### Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run build` | Build production frontend into `dist/` |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) |
| `npm start` | Start production Node server (`server.ts`) |
| `npm run build:win` | Package standalone Windows offline bundle (`release_windows_offline/` + `.zip`) |
| `npx --yes tsx --test src/utils/studioCore.test.ts` | Run the automated core studio & security test suite |

---

## Project Structure

- `src/App.tsx` — Root workspace state, IndexedDB/localStorage persistence, audio sync, and 9-step router
- `src/components/` — TopBar, ProjectsDrawer, LiveChibiPreview, VisualTimeline, and Steps 1–9 workspace views
- `src/utils/` — Gemini Bridge prompt compilers/parsers, grid slicer, alpha processor, Smart Chroma & IP guard, VAD audio/caption aligner, Web Audio SFX/music engine, PKZIP vault, and unit tests
- `server.ts` — Express server, optional Gemini API endpoints, and sealed v4.3 local render job runner with SSE progress
- `engine_v43/` — Sealed local Python rendering modules (never exported in client handoff bundles)
- `scripts/build-windows-offline.mjs` — Standalone Windows offline packager

---

## License

This project is licensed under the **MIT License** — see [LICENSE](LICENSE) for details.

