# AvEsLuTion v4.3 Always-Follow Engineering & Creative Invariants

1. **100% AvEsLuTion Branding:** Zero third-party creator branding anywhere in code, UI, prompts, or exports.
2. **IP-Safe Mythological Prompt Guard:** Never pass studio-adaptation phrases (e.g., `"Baby Hercules"`, `"Mulan"`, `"Snow White"`) directly to image generation — rewrite to neutral historical visual DNA (age, era, clothing, hairstyle, expression, public-domain prop).
3. **Smart Chroma Green (`#00FF00`) / Magenta (`#FF00FF`):** Scan `attire`, `headgear`, `signature_prop`, and `canonical_traits` for green/jade/teal/emerald/olive/sage keywords. Auto-switch to Chroma Magenta whenever any match occurs.
4. **Rim-Calibrated Alpha QA (`alpha_auditor.py`):** Check green/magenta chroma spill ONLY on the 3px outer silhouette rim (`edge_band`), never interior body pixels. Preserve face/eye zone (`0.18 <= rx <= 0.82`, `0.20 <= ry <= 0.56`) for white pockets `< 3800 px` so anime shocked eyes stay intact while large trapped background gaps (e.g. weapon/head triangles) are removed.
5. **Zero-Drift Segmented Voiceover & Onset-Locked Captions:** Always generate per-scene TTS clips -> `vo_stitcher.py` -> `caption_aligner.py` (hard gate: `missing_words == 0`, `overlaps == 0`, 4–6 word chunks, `-35 ms` perceptual attack lead-in).
6. **Clean Packaging & Drive Limits:** Never commit `__pycache__/*.pyc` or `.sha256` files into skill trees (use `INTEGRITY_SHA256.txt` + `PYTHONDONTWRITEBYTECODE=1`). Keep Drive preview MP4 copies `<= 6.4 MB` (`faststart`).
