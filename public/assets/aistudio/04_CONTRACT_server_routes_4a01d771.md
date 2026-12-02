# Express `server.ts` API Contract (Port 3000)

Extend the existing Express `server.ts` from `AvEsLuTion_Documentary_VIdeo_Automation` (preserving `@google/genai` `TEXT_MODEL = 'gemini-4-hydrogen'` and `TTS_MODEL = 'gemini-3.8-flash-lite-tts'`) with 5 Chibi Engine routes that spawn `engine_v43/scripts/*.py` via Node `child_process.spawn` (`env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' }`):

| Method & Path | Backed By | Request Body | Response |
|---|---|---|---|
| `GET /api/health` | Built-in | — | `{ ok, geminiConfigured, textModel, ttsModel, pythonReady, ffmpegReady, engineVersion: "v4.3" }` |
| `POST /api/topics` | `@google/genai` | `{ track, targetSeconds, wpm }` | `{ heroes: [{ title, premise, storyBible }] }` |
| `POST /api/script` | `@google/genai` | `{ title, storyBible, targetSeconds, wpm }` | `{ segments: [{ id, text, deliveryStyle }] }` |
| `POST /api/tts` | `@google/genai` TTS | `{ text, voice, style }` | `audio/wav` binary stream (24 kHz mono) |
| `POST /api/chibi/scout` | `reference_scout.py --bible --out` | `story_bible.json` | `{ character_prompts, character_chroma, set_prompts }` |
| `POST /api/chibi/alpha` | `alpha_clean.py` + `alpha_auditor.py` | `{ mode, key, tol, imageBase64 }` | `{ cleanPngBase64, audit: AlphaAuditResult }` |
| `POST /api/chibi/sync-vo` | `vo_stitcher.py` + `caption_aligner.py` | `{ manifest, maxWords, maxChars }` | `{ masterVoUrl, timeline, captions, audit }` |
| `POST /api/chibi/render` | `audio_engine.py` + `engine.py` + `shorts_export.py` | `{ storyboard, exportShort, maxShortDur }` | `{ jobId }` |
| `GET /api/chibi/jobs/:id` | SSE Stream | — | `text/event-stream` (`{ stage, frame, totalFrames, mp4Url, shortUrl, contactSheetUrl }`) |

### Important CLI Contracts for `engine_v43/scripts/`
- `audio_engine.py --storyboard <sb.json> --vo <master_vo.wav> --work <dir> --out <final_mix.wav>` -> writes `<dir>/vo_envelope.npy`
- `engine.py --storyboard <sb.json> --audio <final_mix.wav> --envelope <vo_envelope.npy> --work <dir> --out <out_dir>` (`--out` MUST be a directory, not an `.mp4` filename!)
- `shorts_export.py --input <16x9.mp4> --output <9x16.mp4> --max-dur 59.5 --crf 22`
