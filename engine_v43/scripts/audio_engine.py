"""AvEsLuTion v4.0 Audio Engine: Act-Aware Dynamic Soundtrack, Record-Scratch Comedy Drops, Pause Prober & Sidechain Ducking."""
import argparse
import json
import os
import re
import subprocess
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, filtfilt

SR = 44100


def _lowpass(x, cutoff, sr=SR):
    b, a = butter(3, min(0.95, cutoff / (sr * 0.5)), btype="low")
    return filtfilt(b, a, x)


def _bandpass(x, lo, hi, sr=SR):
    b, a = butter(2, [max(0.005, lo / (sr * 0.5)), min(0.95, hi / (sr * 0.5))], btype="band")
    return filtfilt(b, a, x)


def sfx_clang(dur=0.45):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    sig = (np.sin(2 * np.pi * 1180 * t) * 0.45 +
           np.sin(2 * np.pi * 1840 * t) * 0.35 +
           np.sin(2 * np.pi * 2950 * t) * 0.25) * np.exp(-t * 11.0)
    noise = _bandpass(np.random.randn(len(t)), 1500, 5000) * np.exp(-t * 28.0) * 0.4
    return (sig + noise) * 0.48


def sfx_impact_boom(dur=0.85, pitch=72.0):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = pitch * np.exp(-t * 2.2) + 32.0
    sub = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 4.5)
    hit = _lowpass(np.random.randn(len(t)), 550) * np.exp(-t * 18.0) * 0.5
    return (sub * 0.72 + hit) * 0.58


def sfx_stamp_thud(dur=0.28):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = 140.0 * np.exp(-t * 16.0) + 45.0
    sub = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 14.0)
    snap = _bandpass(np.random.randn(len(t)), 600, 2600) * np.exp(-t * 36.0) * 0.5
    return (sub * 0.8 + snap) * 0.62


def sfx_pop(dur=0.14, f0=360.0, f1=720.0):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = np.linspace(f0, f1, len(t))
    return np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 22.0) * 0.40


def sfx_bow_twang(dur=0.45):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    sig = (np.sin(2 * np.pi * 235 * t) * 0.6 + np.sin(2 * np.pi * 470 * t) * 0.25) * np.exp(-t * 8.5)
    whoosh = _bandpass(np.random.randn(len(t)), 900, 3400) * np.exp(-t * 14.0) * 0.35
    return (sig + whoosh) * 0.50


def sfx_water_shimmer(dur=1.6):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    splash = _bandpass(np.random.randn(len(t)), 350, 1800) * np.exp(-t * 3.0) * 0.35
    chime = (np.sin(2 * np.pi * 660 * t) + np.sin(2 * np.pi * 990 * t) * 0.6 +
             np.sin(2 * np.pi * 1320 * t) * 0.35) * np.exp(-t * 2.2) * 0.22
    return (splash + chime) * 0.46


def sfx_ding(dur=0.65):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    return (np.sin(2 * np.pi * 880 * t) * 0.6 + np.sin(2 * np.pi * 1320 * t) * 0.35) * np.exp(-t * 5.2) * 0.44


def sfx_whoosh(dur=0.45):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    env = np.sin(np.pi * t / dur) ** 1.6
    return _bandpass(np.random.randn(len(t)), 400, 2200) * env * 0.38


def sfx_tick(dur=0.09):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    return np.sin(2 * np.pi * 1250 * t) * np.exp(-t * 38.0) * 0.36


def sfx_sword_slash(dur=0.32):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    env = np.sin(np.pi * t / dur) ** 1.2
    ring = np.sin(2 * np.pi * np.linspace(2600, 1200, len(t)) * t) * 0.22 * np.exp(-t * 10.0)
    air = _bandpass(np.random.randn(len(t)), 1200, 5200) * env * 0.45
    return (ring + air) * 0.48


def sfx_crowd_roar(dur=1.4):
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    env = np.sin(np.pi * t / dur) ** 0.8
    return _bandpass(np.random.randn(len(t)), 260, 1600) * env * 0.32


def sfx_record_scratch(dur=0.28):
    """Tier 4 comedic record-scratch SFX for deadpan silence drops."""
    t = np.linspace(0, dur, int(SR * dur), endpoint=False)
    freq = 920.0 * np.exp(-t * 9.5) + 180.0 + 240.0 * np.sin(2 * np.pi * 22 * t)
    sig = np.sin(2 * np.pi * np.cumsum(freq) / SR) * np.exp(-t * 5.5)
    grit = _bandpass(np.random.randn(len(t)), 900, 3800) * np.exp(-t * 10.0) * 0.35
    return (sig * 0.65 + grit) * 0.55


SFX_REGISTRY = {
    "clang": sfx_clang,
    "impact_boom": sfx_impact_boom,
    "stamp_thud": sfx_stamp_thud,
    "pop": sfx_pop,
    "bow_twang": sfx_bow_twang,
    "water_shimmer": sfx_water_shimmer,
    "ding": sfx_ding,
    "whoosh": sfx_whoosh,
    "tick": sfx_tick,
    "sword_slash": sfx_sword_slash,
    "crowd_roar": sfx_crowd_roar,
    "record_scratch": sfx_record_scratch,
}


def _render_mood_segment(n_samples, mood="epic_minor"):
    t = np.linspace(0, n_samples / float(SR), n_samples, endpoint=False)
    if mood == "comedy_drop":
        return np.zeros(n_samples, dtype=np.float64)

    chords = {
        "epic_minor": ((73.42, 0.32), (110.0, 0.22), (146.83, 0.16), (220.0, 0.08)),
        "epic_battle": ((73.42, 0.36), (110.0, 0.26), (146.83, 0.20), (220.0, 0.10)),
        "playful_baby": ((146.83, 0.22), (196.0, 0.18), (293.66, 0.14), (329.63, 0.09)),
        "tense_pulse": ((65.41, 0.34), (98.0, 0.24), (130.81, 0.16), (196.0, 0.08)),
        "warm_sunrise": ((82.41, 0.28), (123.47, 0.20), (164.81, 0.18), (207.65, 0.12)),
    }
    freqs = chords.get(mood, chords["epic_minor"])
    bed = np.zeros(n_samples, dtype=np.float64)
    for f, amp in freqs:
        bed += np.sin(2 * np.pi * f * t) * amp

    # Add subtle rhythmic pulse for battle/playful acts
    if mood == "epic_battle":
        pulse = 0.72 + 0.28 * (np.sin(2 * np.pi * 2.0 * t) ** 2)
        bed *= pulse
    elif mood == "playful_baby":
        plucks = np.zeros(n_samples, dtype=np.float64)
        notes = [293.66, 329.63, 392.00, 440.00, 587.33]
        step = int(SR * 0.45)
        for idx, i0 in enumerate(range(0, n_samples - int(SR * 0.2), step)):
            ln = min(int(SR * 0.22), n_samples - i0)
            tt = np.linspace(0, ln / float(SR), ln, endpoint=False)
            plucks[i0 : i0 + ln] += np.sin(2 * np.pi * notes[idx % len(notes)] * tt) * np.exp(-tt * 14.0) * 0.16
        bed = bed * 0.65 + plucks
    else:
        bed *= (0.74 + 0.26 * np.sin(2 * np.pi * t / 14.0))

    return _lowpass(bed, 680 if mood == "playful_baby" else 460) * 0.14


def build_dynamic_soundtrack(total_dur, default_mood="epic_minor", audio_acts=None):
    """Tier 4 Act-Aware Soundtrack with smooth crossfades across story acts."""
    n = int(round(total_dur * SR))
    if not audio_acts:
        bed = _render_mood_segment(n, default_mood)
    else:
        bed = np.zeros(n, dtype=np.float64)
        xfade = int(SR * 0.40)
        for act in audio_acts:
            i0 = max(0, int(round(float(act["start"]) * SR)))
            i1 = min(n, int(round(float(act["end"]) * SR)))
            if i1 <= i0:
                continue
            seg = _render_mood_segment(i1 - i0, act.get("mood", default_mood))
            # Smooth fade edges
            fi = min(xfade, len(seg) // 3)
            if fi > 1:
                seg[:fi] *= np.linspace(0.0, 1.0, fi)
                seg[-fi:] *= np.linspace(1.0, 0.0, fi)
            bed[i0:i1] += seg

    t = np.linspace(0, total_dur, n, endpoint=False)
    fade_in = np.clip(t / 1.2, 0.0, 1.0)
    fade_out = np.clip((total_dur - t) / 2.0, 0.0, 1.0)
    return bed * fade_in * fade_out


def add_at(buf, sig, sec, gain=1.0):
    i0 = int(round(sec * SR))
    i1 = min(len(buf), i0 + len(sig))
    if i0 < len(buf) and i1 > i0:
        buf[i0:i1] += sig[: i1 - i0] * gain


def probe_audio_and_pauses(vo_path, noise_db=-32, min_dur=0.22):
    dur_str = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", vo_path
    ], text=True).strip()
    dur = float(dur_str)
    res = subprocess.run([
        "ffmpeg", "-hide_banner", "-i", vo_path,
        "-af", f"silencedetect=noise={noise_db}dB:d={min_dur}",
        "-f", "null", "-"
    ], capture_output=True, text=True)
    pauses = []
    cur_start = None
    for line in res.stderr.splitlines():
        m_s = re.search(r"silence_start:\s*([0-9.]+)", line)
        m_e = re.search(r"silence_end:\s*([0-9.]+)", line)
        if m_s:
            cur_start = float(m_s.group(1))
        elif m_e and cur_start is not None:
            end = float(m_e.group(1))
            pauses.append({"start": round(cur_start, 3), "end": round(end, 3), "mid": round((cur_start + end) * 0.5, 3)})
            cur_start = None
    return {"vo_duration": round(dur, 3), "recommended_total_duration": round(dur + 1.5, 2), "pauses": pauses}


def extract_vo_envelope(vo_path, total_dur, fps=30, out_npy=None):
    n_frames = int(round(total_dur * fps))
    if not vo_path or not os.path.exists(vo_path):
        env = np.zeros(n_frames, dtype=np.float32)
    else:
        raw = subprocess.check_output([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", vo_path,
            "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"
        ])
        samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
        spf = SR // fps
        env = np.zeros(n_frames, dtype=np.float32)
        for i in range(n_frames):
            seg = samples[i * spf : (i + 1) * spf]
            if len(seg) > 0:
                env[i] = float(np.sqrt(np.mean(seg * seg)))
        mx = np.percentile(env, 98) if np.any(env > 0) else 1.0
        env = np.clip(env / max(mx, 1e-4), 0.0, 1.0)
    if out_npy:
        np.save(out_npy, env)
    return env


def mix_storyboard_audio(storyboard, vo_path, work_dir, out_wav):
    os.makedirs(work_dir, exist_ok=True)
    total_dur = float(storyboard["meta"]["duration"])
    mood = storyboard["meta"].get("music_mood", "epic_minor")
    acts = storyboard.get("audio_acts")
    n = int(round(total_dur * SR))

    bed = build_dynamic_soundtrack(total_dur, default_mood=mood, audio_acts=acts)
    sfx_buf = np.zeros(n, dtype=np.float64)

    for ev in storyboard.get("sfx", []):
        fn = SFX_REGISTRY.get(ev.get("type", "pop"))
        if not fn:
            continue
        kwargs = {k: v for k, v in ev.items() if k not in ("t", "type", "gain")}
        add_at(sfx_buf, fn(**kwargs), float(ev["t"]), float(ev.get("gain", 0.55)))

    bed_wav = os.path.join(work_dir, "_bed.wav")
    sfx_wav = os.path.join(work_dir, "_sfx.wav")
    wavfile.write(bed_wav, SR, (np.clip(bed, -0.95, 0.95) * 32767).astype(np.int16))
    wavfile.write(sfx_wav, SR, (np.clip(sfx_buf, -0.95, 0.95) * 32767).astype(np.int16))

    env_path = os.path.join(work_dir, "vo_envelope.npy")
    extract_vo_envelope(vo_path, total_dur, fps=int(storyboard["meta"].get("fps", 30)), out_npy=env_path)

    if vo_path and os.path.exists(vo_path):
        filter_graph = (
            f"[0:a]aresample={SR},apad=whole_dur={total_dur},volume=1.0,asplit=2[vo_main][vo_sc];"
            f"[1:a][vo_sc]sidechaincompress=threshold=0.03:ratio=5:attack=40:release=320:makeup=1[bed_ducked];"
            f"[2:a]volume=0.68[sfx];"
            f"[vo_main][bed_ducked][sfx]amix=inputs=3:duration=longest:dropout_transition=0:normalize=0[out]"
        )
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", vo_path, "-i", bed_wav, "-i", sfx_wav,
            "-filter_complex", filter_graph,
            "-map", "[out]", "-ar", str(SR), "-ac", "2", out_wav
        ]
    else:
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", bed_wav, "-i", sfx_wav,
            "-filter_complex", "[0:a]volume=0.7[b];[1:a]volume=0.68[s];[b][s]amix=inputs=2:duration=longest:normalize=0[out]",
            "-map", "[out]", "-ar", str(SR), "-ac", "2", out_wav
        ]
    subprocess.run(cmd, check=True)
    for tmp in (bed_wav, sfx_wav):
        if os.path.exists(tmp):
            os.remove(tmp)
    print(f"Mixed dynamic audio -> {out_wav} (acts={len(acts or [])}, envelope -> {env_path})")


def main():
    p = argparse.ArgumentParser(description="AvEsLuTion v4.0 Dynamic Audio Engine")
    p.add_argument("--probe", action="store_true")
    p.add_argument("--storyboard")
    p.add_argument("--vo")
    p.add_argument("--work", default="./work")
    p.add_argument("--out")
    args = p.parse_args()

    if args.probe:
        if not args.vo:
            raise SystemExit("--probe requires --vo")
        print(json.dumps(probe_audio_and_pauses(args.vo), indent=2))
        return

    if not args.storyboard:
        raise SystemExit("Provide --storyboard <path>")
    with open(args.storyboard, encoding="utf-8") as f:
        sb = json.load(f)
    out_wav = args.out or os.path.join(args.work, "mixed_audio.wav")
    mix_storyboard_audio(sb, args.vo, args.work, out_wav)


if __name__ == "__main__":
    main()
