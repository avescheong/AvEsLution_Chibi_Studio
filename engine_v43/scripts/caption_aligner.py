"""AvEsLuTion v4.3 Zero-Drift Acoustic-Phonetic Caption Aligner.

Solves caption-to-voiceover sync drift and missing words deterministically offline:
1. 100% Verbatim Extraction from exact_timeline.json (hard assertion: 0 missing words).
2. 10ms RMS Acoustic Pause / Speech-Island Detection (scipy.ndimage) directly on master_vo.wav.
3. Dynamic Programming Clause-to-Pause Snapping (aligns ., !, ?, :, , to real acoustic gaps).
4. pyphen Syllable-Weighted Speech-Active Word Timing (freezes cursor during breaths).
5. Punchy 4-7 Word Karaoke Chunking with exact per-word start/end timestamps.
"""
import argparse
import json
import os
import re
import numpy as np
from scipy.io import wavfile
from scipy.ndimage import uniform_filter1d

try:
    import pyphen
    _HYPH = pyphen.Pyphen(lang="en_US")
except Exception:
    _HYPH = None


def _syllable_weight(word):
    """Estimate relative spoken duration weight of a single word token."""
    clean = re.sub(r"[^A-Za-z0-9]", "", word)
    if not clean:
        return 0.4
    if clean.isdigit():
        # Spoken numbers take longer per digit
        return max(1.2, len(clean) * 1.1)
    if _HYPH is not None:
        syl = len(_HYPH.inserted(clean).split("-"))
    else:
        syl = max(1, len(re.findall(r"[aeiouy]+", clean.lower())))
    # Add mild consonant/length weight so long words ("strength", "stretched") get natural time
    char_bonus = max(0.0, (len(clean) - 3) * 0.09)
    # Diphthong / long-vowel & consonant-cluster stress weight
    stress_bonus = 0.14 * len(re.findall(r"(?:ai|ay|ea|ee|ei|ie|oa|oo|ou|ow|oi|oy|th|ch|sh|str|thr|spr)", clean.lower()))
    if clean.lower() in {"a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "and", "or", "as", "is", "it"}:
        return 0.62
    return float(syl) + char_bonus + stress_bonus


def _punct_pause_bonus(word):
    """Expected pause weight after punctuation."""
    if word.endswith((".", "!", "?")):
        return 2.2
    if word.endswith((":", ";")):
        return 1.6
    if word.endswith(","):
        return 1.0
    return 0.0


def _detect_speech_and_pauses(audio_f32, sr, frame_ms=10):
    """Compute 10ms RMS envelope, speech-active mask, and real acoustic pause list."""
    hop = max(1, int(round(sr * frame_ms / 1000.0)))
    n_frames = max(1, len(audio_f32) // hop)
    trimmed = audio_f32[: n_frames * hop].reshape(n_frames, hop)
    rms = np.sqrt(np.mean(trimmed ** 2, axis=1) + 1e-12)
    smooth = uniform_filter1d(rms, size=5)

    peak = float(np.percentile(smooth, 95)) if len(smooth) else 0.1
    floor = float(np.percentile(smooth, 10)) if len(smooth) else 0.005
    thr = max(0.012, floor + (peak - floor) * 0.11)
    active = smooth >= thr

    # Close tiny <60ms speech dropouts inside words
    min_gap_frames = int(round(80 / frame_ms))
    i = 0
    while i < len(active):
        if not active[i]:
            j = i
            while j < len(active) and not active[j]:
                j += 1
            if (j - i) < min_gap_frames and i > 0 and j < len(active):
                active[i:j] = True
            i = j
        else:
            i += 1

    # Extract real acoustic pauses >= 90ms (interior to segment)
    pauses = []
    i = 0
    while i < len(active):
        if not active[i]:
            j = i
            while j < len(active) and not active[j]:
                j += 1
            dur_s = (j - i) * (frame_ms / 1000.0)
            if dur_s >= 0.09 and i > 2 and j < len(active) - 2:
                pauses.append({
                    "start": i * (frame_ms / 1000.0),
                    "end": j * (frame_ms / 1000.0),
                    "mid": ((i + j) * 0.5) * (frame_ms / 1000.0),
                    "dur": dur_s,
                })
            i = j
        else:
            i += 1

    return active, pauses, frame_ms / 1000.0


def _split_clauses(words):
    """Split a segment's verbatim word list into punctuated clauses (preserving every word)."""
    clauses = []
    cur = []
    for w in words:
        cur.append(w)
        if w.endswith((".", "!", "?", ":", ";")):
            clauses.append((cur, "strong"))
            cur = []
        elif w.endswith(",") and len(cur) >= 3:
            clauses.append((cur, "weak"))
            cur = []
    if cur:
        clauses.append((cur, "end"))
    return clauses


def _allocate_words_on_active(words, active_mask, dt, t_offset, t0_rel, t1_rel):
    """Distribute word timestamps across speech-active frames within [t0_rel, t1_rel]."""
    if not words:
        return []
    f0 = max(0, min(len(active_mask) - 1, int(round(t0_rel / dt))))
    f1 = max(f0 + 1, min(len(active_mask), int(round(t1_rel / dt))))
    sub_active = active_mask[f0:f1].astype(np.float32)

    # Tighten clause window to exact first and last speech-active frames (eliminates trailing silence stretch)
    act_idx = np.where(sub_active > 0.5)[0]
    if len(act_idx) >= 2:
        trim_s = int(act_idx[0])
        trim_e = int(act_idx[-1]) + 1
        f0 = f0 + trim_s
        f1 = f0 + (trim_e - trim_s)
        sub_active = active_mask[f0:f1].astype(np.float32)

    # Spend 98% of word-cursor mass strictly on real speech frames (freeze during breaths)
    frame_weights = np.where(sub_active > 0.5, 1.0, 0.02)
    cum = np.cumsum(frame_weights)
    total_mass = float(cum[-1]) if len(cum) else 1.0

    w_weights = np.array([_syllable_weight(w) for w in words], dtype=np.float64)
    # Include mild internal punctuation pauses if a clause wasn't split
    p_weights = np.array([_punct_pause_bonus(w) * 0.35 for w in words], dtype=np.float64)
    slot_weights = w_weights + p_weights
    w_cum = np.cumsum(slot_weights)
    w_total = float(w_cum[-1]) if len(w_cum) else 1.0

    def mass_to_rel_time(m):
        idx = int(np.searchsorted(cum, m))
        idx = max(0, min(len(cum) - 1, idx))
        return (f0 + idx) * dt

    out = []
    prev_m = 0.0
    for i, w in enumerate(words):
        next_m = (w_cum[i] / w_total) * total_mass
        # Word speak end excludes trailing pause bonus
        speak_m = ((w_cum[i] - p_weights[i]) / w_total) * total_mass
        # -35ms perceptual attack lead-in so gold pop hits right on the spoken consonant
        ws = max(t_offset, t_offset + mass_to_rel_time(prev_m) - 0.035)
        we = max(ws + 0.04, t_offset + mass_to_rel_time(max(prev_m + 1e-4, speak_m)) - 0.025)
        if we <= ws + 0.04:
            we = min(t_offset + t1_rel, ws + 0.05)
        out.append({"w": w, "start": round(ws, 3), "end": round(we, 3)})
        prev_m = next_m

    # Ensure monotonic non-overlapping boundaries within the clause
    for i in range(len(out) - 1):
        if out[i]["end"] > out[i + 1]["start"]:
            mid = round((out[i]["end"] + out[i + 1]["start"]) * 0.5, 3)
            out[i]["end"] = max(out[i]["start"] + 0.03, mid)
            out[i + 1]["start"] = out[i]["end"]
    return out


def align_segment(seg, master_f32, sr):
    """Align all verbatim words in a single VO segment to its real acoustic waveform."""
    text = (seg.get("text") or "").strip()
    words = text.split()
    if not words:
        return []

    t_start = float(seg["start"])
    t_speak_end = float(seg.get("speak_end", seg["end"]))
    dur = max(0.05, t_speak_end - t_start)

    i0 = max(0, int(round(t_start * sr)))
    i1 = min(len(master_f32), int(round(t_speak_end * sr)))
    seg_audio = master_f32[i0:i1] if i1 > i0 else np.zeros(int(sr * dur), dtype=np.float32)

    active, pauses, dt = _detect_speech_and_pauses(seg_audio, sr)
    clauses = _split_clauses(words)

    # Compute expected cumulative relative time for each clause boundary
    clause_weights = [sum(_syllable_weight(w) for w in cl) + _punct_pause_bonus(cl[-1]) * 0.5 for cl, _ in clauses]
    total_cw = sum(clause_weights) or 1.0

    # Snap each interior clause boundary to the nearest real acoustic pause within +/- 1.4s
    boundaries = [0.0]
    used_pauses = set()
    cum_w = 0.0
    for ci in range(len(clauses) - 1):
        cum_w += clause_weights[ci]
        expected_t = (cum_w / total_cw) * dur
        strength = clauses[ci][1]
        search_win = 1.45 if strength == "strong" else 0.95

        best_p = None
        best_score = 1e9
        for pi, p in enumerate(pauses):
            if pi in used_pauses:
                continue
            if p["mid"] <= boundaries[-1] + 0.25 or p["mid"] >= dur - 0.20:
                continue
            dist = abs(p["mid"] - expected_t)
            if dist <= search_win:
                # Prefer longer real pauses close to expected time
                score = dist - min(0.35, p["dur"] * 0.6)
                if score < best_score:
                    best_score = score
                    best_p = pi

        if best_p is not None:
            used_pauses.add(best_p)
            boundaries.append(pauses[best_p]["end"])
        else:
            boundaries.append(max(boundaries[-1] + 0.15, expected_t))
    boundaries.append(dur)

    # Allocate exact per-word timings inside each clause using speech-active frames
    aligned = []
    for ci, (cl_words, _) in enumerate(clauses):
        b0 = boundaries[ci]
        b1 = boundaries[ci + 1]
        # Trim trailing pause off b1 if a real pause precedes it
        aligned.extend(_allocate_words_on_active(cl_words, active, dt, t_start, b0, b1))

    # Hard assertion: 0 missing words
    assert len(aligned) == len(words), f"Word count mismatch in seg {seg.get('id')}: {len(aligned)} != {len(words)}"
    return aligned


def chunk_aligned_words(word_items, max_words=6, max_chars=42):
    """Group verbatim timestamped words into crisp 4-7 word karaoke display chunks."""
    if not word_items:
        return []
    chunks = []
    cur = []

    def flush():
        nonlocal cur
        if not cur:
            return
        chunks.append({
            "start": cur[0]["start"],
            "end": cur[-1]["end"],
            "text": " ".join(x["w"] for x in cur),
            "words": cur,
        })
        cur = []

    for item in word_items:
        w = item["w"]
        # Break on big acoustic gap (>0.45s) between consecutive words
        if cur and (item["start"] - cur[-1]["end"]) > 0.45:
            flush()
        proj_chars = sum(len(x["w"]) for x in cur) + len(cur) + len(w)
        if cur and (len(cur) >= max_words or proj_chars > max_chars):
            flush()
        cur.append(item)
        # Prefer clean breaks right after sentence-ending punctuation
        if w.endswith((".", "!", "?")) and len(cur) >= 2:
            flush()
        elif w.endswith((",", ":", ";")) and len(cur) >= 4:
            flush()
    flush()

    # Smooth chunk end times so display holds cleanly up to next chunk (max +0.28s hold)
    for i in range(len(chunks) - 1):
        gap = chunks[i + 1]["start"] - chunks[i]["end"]
        if 0 < gap <= 0.28:
            chunks[i]["end"] = chunks[i + 1]["start"]
        elif gap < 0:
            chunks[i]["end"] = chunks[i + 1]["start"]
    return chunks


def align_timeline(timeline_json, out_captions_json, max_words=6, max_chars=42):
    tl = json.load(open(timeline_json, encoding="utf-8"))
    vo_wav = tl["master_vo_wav"]
    sr, data = wavfile.read(vo_wav)
    if data.dtype == np.int16:
        f32 = data.astype(np.float32) / 32768.0
    else:
        f32 = data.astype(np.float32)
    if f32.ndim > 1:
        f32 = f32.mean(axis=1)

    all_chunks = []
    total_spoken = 0
    total_aligned = 0
    seg_reports = []

    for seg in tl.get("segments", []):
        spoken_words = (seg.get("text") or "").split()
        total_spoken += len(spoken_words)
        aligned_words = align_segment(seg, f32, sr)
        total_aligned += len(aligned_words)
        seg_chunks = chunk_aligned_words(aligned_words, max_words=max_words, max_chars=max_chars)
        for ch in seg_chunks:
            ch["seg_id"] = seg.get("id")
        all_chunks.extend(seg_chunks)
        seg_reports.append({
            "seg_id": seg.get("id"),
            "spoken_words": len(spoken_words),
            "aligned_words": len(aligned_words),
            "chunks": len(seg_chunks),
            "start": seg["start"],
            "speak_end": seg.get("speak_end", seg["end"]),
        })

    # Final hard QA gate: 100% verbatim match, 0 overlaps
    chunk_word_total = sum(len(c["words"]) for c in all_chunks)
    if chunk_word_total != total_spoken:
        raise RuntimeError(f"CAPTION QA FAILED: spoken={total_spoken} != aligned={chunk_word_total}")

    overlaps = 0
    for i in range(len(all_chunks) - 1):
        if all_chunks[i]["end"] > all_chunks[i + 1]["start"] + 0.002:
            overlaps += 1

    payload = {
        "master_vo_wav": vo_wav,
        "audit": {
            "spoken_words": total_spoken,
            "aligned_words": chunk_word_total,
            "missing_words": total_spoken - chunk_word_total,
            "chunk_count": len(all_chunks),
            "overlaps": overlaps,
            "passed": (chunk_word_total == total_spoken and overlaps == 0),
        },
        "segments": seg_reports,
        "captions": all_chunks,
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_captions_json)), exist_ok=True)
    with open(out_captions_json, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    print(f"Aligned {chunk_word_total}/{total_spoken} words (0 missing, {len(all_chunks)} punchy chunks, overlaps={overlaps}) -> {out_captions_json}")
    return payload


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v4.3 Zero-Drift Acoustic-Phonetic Caption Aligner")
    p.add_argument("--timeline", required=True, help="Path to exact_timeline.json from vo_stitcher.py")
    p.add_argument("--out", required=True, help="Output aligned_captions.json")
    p.add_argument("--max-words", type=int, default=6, help="Max words per karaoke caption bar (default: 6)")
    p.add_argument("--max-chars", type=int, default=42, help="Max characters per karaoke caption bar (default: 42)")
    args = p.parse_args()
    align_timeline(args.timeline, args.out, max_words=args.max_words, max_chars=args.max_chars)


if __name__ == "__main__":
    main()
