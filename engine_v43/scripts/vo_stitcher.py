"""AvEsLuTion v4.1 Zero-Drift Voiceover Engine: Per-Scene Clip Trimmer, Stitcher & Exact Timeline Emitter."""
import argparse
import json
import os
import subprocess
import numpy as np
from scipy.io import wavfile

SR = 44100


def _probe_duration(path):
    out = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", path
    ], text=True).strip()
    return float(out)


def _trim_and_resample(in_path, out_wav, trim_silence=True):
    """Convert any clip (WAV/MP3) to 44.1kHz mono WAV and optionally trim leading/trailing dead air."""
    af = "aresample=44100"
    if trim_silence:
        af += ",silenceremove=start_periods=1:start_silence=0.04:start_threshold=-42dB,areverse,silenceremove=start_periods=1:start_silence=0.05:start_threshold=-42dB,areverse"
    subprocess.run([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", in_path, "-af", af, "-ac", "1", "-ar", str(SR), out_wav
    ], check=True)
    return _probe_duration(out_wav)


def stitch_voiceover_segments(manifest, work_dir, out_vo_wav, out_timeline_json):
    """
    Stitch per-beat / per-scene voiceover clips into one seamless master_vo.wav
    while emitting exact_timeline.json with 0.00-second mathematical sync.

    Manifest format:
    {
      "tail_pad": 1.5,
      "default_gap": 0.22,
      "segments": [
        {"id": 1, "audio": "clip_01.wav", "text": "Spoken line...", "gap_after": 0.25},
        ...
      ]
    }
    """
    os.makedirs(work_dir, exist_ok=True)
    default_gap = float(manifest.get("default_gap", 0.22))
    tail_pad = float(manifest.get("tail_pad", 1.50))
    trim_flag = bool(manifest.get("trim_silence", True))

    chunks = []
    timeline = []
    cursor = 0.0

    for idx, seg in enumerate(manifest.get("segments", [])):
        audio_path = seg["audio"]
        if not os.path.exists(audio_path):
            raise FileNotFoundError(f"Voiceover segment {idx} missing: {audio_path}")

        tmp_wav = os.path.join(work_dir, f"_seg_{idx:03d}.wav")
        dur = _trim_and_resample(audio_path, tmp_wav, trim_silence=trim_flag)
        sr, data = wavfile.read(tmp_wav)
        if data.dtype == np.int16:
            f32 = data.astype(np.float32) / 32768.0
        else:
            f32 = data.astype(np.float32)
        if f32.ndim > 1:
            f32 = f32.mean(axis=1)

        gap = float(seg.get("gap_after", default_gap))
        start_t = round(cursor, 3)
        end_t = round(cursor + dur + gap, 3)
        speak_end_t = round(cursor + dur, 3)

        chunks.append(f32)
        if gap > 0:
            chunks.append(np.zeros(int(round(gap * SR)), dtype=np.float32))

        timeline.append({
            "index": idx,
            "id": seg.get("id", idx + 1),
            "start": start_t,
            "speak_end": speak_end_t,
            "end": end_t,
            "duration": round(end_t - start_t, 3),
            "text": seg.get("text", ""),
        })
        cursor = end_t
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)

    # Append final tail pad
    if tail_pad > 0:
        chunks.append(np.zeros(int(round(tail_pad * SR)), dtype=np.float32))
    total_dur = round(cursor + tail_pad, 2)

    master = np.concatenate(chunks) if chunks else np.zeros(SR, dtype=np.float32)
    master_i16 = (np.clip(master, -0.98, 0.98) * 32767.0).astype(np.int16)
    os.makedirs(os.path.dirname(os.path.abspath(out_vo_wav)), exist_ok=True)
    wavfile.write(out_vo_wav, SR, master_i16)

    result = {
        "master_vo_wav": os.path.abspath(out_vo_wav),
        "vo_duration": round(cursor, 3),
        "total_duration": total_dur,
        "segment_count": len(timeline),
        "segments": timeline,
    }
    os.makedirs(os.path.dirname(os.path.abspath(out_timeline_json)), exist_ok=True)
    with open(out_timeline_json, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2)
    print(f"Stitched {len(timeline)} VO segments -> {out_vo_wav} ({total_dur:.2f}s) | timeline -> {out_timeline_json}")
    return result


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v4.1 Zero-Drift Segmented Voiceover Stitcher")
    p.add_argument("--manifest", required=True, help="Path to vo_manifest.json")
    p.add_argument("--work", default="./work", help="Working directory")
    p.add_argument("--out-wav", help="Output stitched master_vo.wav")
    p.add_argument("--out-timeline", help="Output exact_timeline.json")
    args = p.parse_args()

    manifest = json.load(open(args.manifest, encoding="utf-8"))
    out_wav = args.out_wav or os.path.join(args.work, "master_vo.wav")
    out_tl = args.out_timeline or os.path.join(args.work, "exact_timeline.json")
    stitch_voiceover_segments(manifest, args.work, out_wav, out_tl)


if __name__ == "__main__":
    main()
