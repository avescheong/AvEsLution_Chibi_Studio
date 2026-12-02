---
name: aveslution-what-if-born
description: Create 16:9 1080p 30 FPS and 9:16 vertical Shorts "What If You Were Born as ___?" animated life-story videos in Cute Chibi 2.2H hybrid style using the AvEsLuTion v4.3 Studio Factory offline Python engine (pycairo, OpenCV, NumPy, SciPy, FFmpeg). Includes built-in zero-drift segmented voiceover generation and stitching (vo_stitcher.py), mandatory auto-research (reference_scout.py) with smart Chroma Green/Magenta sprite generation, automated alpha auditing (alpha_auditor.py), expression swaps, bespoke blurred 16:9 sets, anime emotes, 3-plane parallax, whip-pan blur, chromatic hitstop flashes, comic SFX bursts, gold word-pop karaoke captions, act-aware soundtracks, and 9:16 Shorts export.
allowed-tools: execute_bash view_file write_to_file drive google image_gen image_agent text_to_speech
---

# AvEsLuTion What If You Were Born Engine (v4.3 — Zero-Drift VO + Chroma Alpha Auditor)

Build dynamic 1080p 30 FPS 16:9 animated life-story videos (plus automatic 1080x1920 9:16 vertical Shorts/Reels) in **2.0H-2.2H Cute Chibi hybrid style** with **0.00-second voiceover sync** and **automated chroma-key alpha auditing**.

## When to Use

- The user asks to create a "What If You Were Born as ___?" animated video for any hero or era (e.g., Guan Yu, Hercules, Sun Wukong, Cleopatra, Nikola Tesla, Samurai).
- The user wants built-in voiceover generation with exact frame-accurate sync (no ElevenLabs required unless the user prefers uploading their own audio).
- The user wants Cute Chibi 2.0H-2.2H character sheets, bespoke painted-cel sets, and automated visual QA auditing.

## Mandatory 5-Stage Workflow (One Stage per Reply)

1. **Stage 1 - Story Titles:** Present 20 numbered titles (`What If You Were Born as ___?`) across at least 4 genres, each with a 3-feat plus ironic-twist hook. End with: *"Pick a number, or tell me your own character."* Wait for user choice.
2. **Stage 2 - Target Duration:** Ask for target length: 1 min (~180 w), 3 min (~540 w), 5 min (~900 w), 8 min (~1,440 w), 10 min (~1,800 w), 12 min (~2,160 w), or custom. Wait for user choice.
3. **Stage 3 - Dual Scripts & Voiceover Option:** Deliver **Part A (Production Shot Table)** and **Part B (Clean Voice-Over Script)**. Offer two voiceover paths: (A) User uploads their own MP3/WAV, OR (B) Agent generates the voiceover directly in per-scene segments via built-in neural TTS and stitches them with `scripts/vo_stitcher.py` for **0.00-second sync**.
4. **Stage 4 - Auto-Research, Smart Chroma Sprite Forge, Alpha Audit & Zero-Drift Sync:**
   - **Mandatory Auto-Research:** Run web search + image lookup for EVERY character and location, save `story_bible.json`, and run `scripts/reference_scout.py --bible story_bible.json --out compiled_prompts.json`. It automatically selects **Chroma Green (`#00FF00`)** by default or **Chroma Magenta (`#FF00FF`)** for green/jade-robed heroes (like Guan Yu or Dragon King) so interior pockets between hands, weapons, and limbs key out cleanly.
   - **Generate & Clean Sprites + Sets:** Generate all Cute Chibi characters (neutral + zero-drift `rage`/`shocked` variants via `image_references`) on their assigned chroma screen and bespoke 16:9 painted-cel sets, then run `scripts/alpha_clean.py` (auto-detects chroma green/magenta/white + despill).
   - **Mandatory Alpha Audit Gate:** Run `scripts/alpha_auditor.py --sprites-dir ./sprites --out-sheet alpha_audit_sheet.png`. Inspect `alpha_audit_sheet.png` (high-contrast dark checkerboard) to confirm zero trapped background pockets, zero chroma spill, and zero edge halos before video rendering.
   - **Zero-Drift Voiceover Sync:** If generating VO in-session, generate per-chapter/per-beat WAV segments via built-in TTS, then run `scripts/vo_stitcher.py --manifest vo_manifest.json` to produce `master_vo.wav` + `exact_timeline.json` (0.00 s mathematical sync for every shot and karaoke caption!).
   - **Preview QA:** Run `scripts/engine.py --preview-only` and visually inspect the Character Sheet, Set Sheet, and 24-frame QA Contact Sheet.
5. **Stage 5 - Dynamic Audio Mix, 1080p Render & 9:16 Shorts Export:** Run `scripts/audio_engine.py` (act-aware multi-mood soundtrack + sidechain ducking + 30 FPS RMS envelope), `scripts/engine.py` (1080p 30 FPS H.264 master), and optionally `scripts/shorts_export.py` (1080x1920 9:16 Short).

## Bundled AvEsLuTion v4.3 Engine (`scripts/` & `assets/`)

- `scripts/vo_stitcher.py` - Zero-drift per-scene voiceover trimmer, stitcher (`master_vo.wav`), and exact millisecond timeline emitter (`exact_timeline.json`).
- `scripts/reference_scout.py` - Mandatory auto-research validator (`story_bible.json`) + smart Chroma Green/Magenta prompt compiler.
- `scripts/alpha_clean.py` - Auto-detecting Chroma Green/Magenta HSV keyer with edge despill + smart trapped-white pocket cleaner + 1080p set luminance/blur preprocessor.
- `scripts/alpha_auditor.py` - Automated visual QA auditor checking every RGBA sprite for trapped white pockets, chroma spill, and edge halos + high-contrast checkerboard proof sheet generator.
- `scripts/chibi_fx.py`, `scripts/cinema_fx.py`, `scripts/shot_compiler.py`, `scripts/shorts_export.py`, `scripts/audio_engine.py`, `scripts/primitives.py`, `scripts/rigs.py`, `scripts/sets.py`, `scripts/engine.py` - Complete Tier 1-4 Cute Chibi video studio stack.

*Authored and maintained by **AvEsLuTion Studio**.*

## Zero-Drift Acoustic Caption Alignment (`caption_aligner.py`, v4.3)
After running `vo_stitcher.py`, ALWAYS run `caption_aligner.py` before rendering:
```bash
python3 scripts/caption_aligner.py --timeline exact_timeline.json --out aligned_captions.json --max-words 6 --max-chars 42
```
- Extracts 100% verbatim spoken words directly from `exact_timeline.json` (hard gate: `0` missing words).
- Detects real 10 ms RMS acoustic pauses in `master_vo.wav`, snaps clause punctuation via dynamic programming, and assigns `pyphen` syllable-weighted timestamps strictly across speech-active frames.
- Outputs punchy 4–7 word karaoke chunks with exact per-word `words: [{"w", "start", "end"}]` arrays consumed directly by `engine.py` + `cinema_fx.py`.
