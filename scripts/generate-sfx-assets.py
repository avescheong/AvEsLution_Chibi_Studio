"""
Generate 14 crisp 24 kHz 16-bit mono WAV sound effect assets under public/assets/sfx/.
"""
import os
import wave
import numpy as np

SR = 24000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "assets", "sfx")


def _t(dur: float) -> np.ndarray:
    return np.linspace(0.0, dur, int(SR * dur), endpoint=False)


def _save_wav(name: str, samples: np.ndarray) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    sig = samples.astype(np.float64)
    # 4ms anti-click fade in & 12ms fade out
    fade_in = min(len(sig) // 4, int(SR * 0.004))
    fade_out = min(len(sig) // 3, int(SR * 0.012))
    if fade_in > 0:
        sig[:fade_in] *= np.linspace(0.0, 1.0, fade_in)
    if fade_out > 0:
        sig[-fade_out:] *= np.linspace(1.0, 0.0, fade_out)

    peak = np.max(np.abs(sig)) or 1.0
    sig = np.clip(sig / peak * 0.88, -1.0, 1.0)
    pcm = (sig * 32767.0).astype(np.int16)

    out_path = os.path.join(OUT_DIR, f"{name}.wav")
    with wave.open(out_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    kb = os.path.getsize(out_path) / 1024.0
    print(f"Generated {name}.wav ({len(sig)/SR:.2f}s, {kb:.1f} KB)")


def _chirp(t: np.ndarray, f0: float, f1: float, wave_fn=np.sin) -> np.ndarray:
    if f0 == f1:
        phase = 2.0 * np.pi * f0 * t
    else:
        dur = t[-1] + (t[1] - t[0])
        k = (f1 / f0) ** (1.0 / dur)
        phase = 2.0 * np.pi * f0 * (k ** t - 1.0) / np.log(k)
    return wave_fn(phase)


def main() -> None:
    rng = np.random.default_rng(42)

    # 1. pop
    t = _t(0.14)
    _save_wav("pop", _chirp(t, 240, 780) * np.exp(-t * 24))

    # 2. boing
    t = _t(0.38)
    freq = 185 * (2.4 ** (t / 0.38)) + 36 * np.sin(2 * np.pi * 22 * t)
    phase = 2 * np.pi * np.cumsum(freq) / SR
    _save_wav("boing", np.tanh(np.sin(phase) * 1.6) * np.exp(-t * 6.0))

    # 3. boom
    t = _t(0.58)
    body = np.tanh((_chirp(t, 220, 46) * 0.8 + _chirp(t, 115, 36) * 0.7) * 2.5) * np.exp(-t * 5.8)
    noise = rng.uniform(-1, 1, len(t)) * np.exp(-t * 8.5)
    noise = np.convolve(noise, np.ones(11) / 11.0, mode="same")
    _save_wav("boom", body * 0.78 + noise * 0.48)

    # 4. clang
    t = _t(0.38)
    sig = sum(
        np.sign(np.sin(2 * np.pi * f * t)) * 0.28 * np.exp(-t * (8.5 + i * 2.0))
        for i, f in enumerate([480, 735, 1140, 1690, 2320])
    )
    _save_wav("clang", sig)

    # 5. whoosh
    t = _t(0.34)
    env = np.sin(np.pi * t / 0.34) ** 1.4
    raw_n = rng.uniform(-1, 1, len(t))
    lp1 = np.convolve(raw_n, np.ones(9) / 9.0, mode="same")
    lp2 = np.convolve(raw_n, np.ones(27) / 27.0, mode="same")
    _save_wav("whoosh", (lp1 - lp2) * env)

    # 6. chime
    t = _t(0.60)
    sig = np.zeros_like(t)
    for i, f in enumerate([523.25, 659.25, 783.99, 1046.5]):
        st = int(i * 0.05 * SR)
        tt = np.maximum(0.0, t - i * 0.05)
        mask = t >= i * 0.05
        sig[mask] += np.sin(2 * np.pi * f * tt[mask]) * np.exp(-tt[mask] * 7.0)
    _save_wav("chime", sig)

    # 7. record_scratch
    t = _t(0.34)
    f = np.where(t < 0.13, np.linspace(720, 140, len(t)), np.where(t < 0.21, np.linspace(140, 540, len(t)), np.linspace(540, 90, len(t))))
    ph = 2 * np.pi * np.cumsum(f) / SR
    saw = 2.0 * (ph / (2 * np.pi) - np.floor(0.5 + ph / (2 * np.pi)))
    _save_wav("record_scratch", saw * np.exp(-t * 4.5))

    # 8. gasp (sharp breath intake)
    t = _t(0.32)
    env = np.sin(np.pi * (t / 0.32) ** 0.7)
    n = rng.uniform(-1, 1, len(t))
    bp = np.convolve(n, np.ones(5) / 5.0, mode="same") - np.convolve(n, np.ones(19) / 19.0, mode="same")
    whistle = np.sin(2 * np.pi * np.linspace(950, 1450, len(t)) * t) * 0.18
    _save_wav("gasp", (bp * 0.9 + whistle) * env)

    # 9. vine_boom (iconic deep bass thud)
    t = _t(0.75)
    bass = np.tanh(_chirp(t, 140, 34) * 2.8) * np.exp(-t * 4.2)
    click = rng.uniform(-1, 1, len(t)) * np.exp(-t * 55.0) * 0.35
    _save_wav("vine_boom", bass + click)

    # 10. dramatic_dun (DUN-DUN-DUNNN)
    t = _t(0.95)
    sig = np.zeros_like(t)
    hits = [(0.0, 146.83, 0.20), (0.22, 138.59, 0.20), (0.44, 130.81, 0.50)]
    for start_s, f, dur_s in hits:
        mask = (t >= start_s) & (t < start_s + dur_s)
        tt = t[mask] - start_s
        tone = (
            np.sin(2 * np.pi * f * tt) * 0.6
            + np.sin(2 * np.pi * f * 1.5 * tt) * 0.35
            + np.tanh(np.sin(2 * np.pi * f * 2 * tt) * 1.8) * 0.25
        )
        sig[mask] += tone * np.exp(-tt * (7.5 if dur_s < 0.3 else 3.8))
    _save_wav("dramatic_dun", sig)

    # 11. sword_slash
    t = _t(0.32)
    blade = _chirp(t, 3400, 900) * np.exp(-t * 14.0) * 0.55
    air = (rng.uniform(-1, 1, len(t)) - np.convolve(rng.uniform(-1, 1, len(t)), np.ones(7)/7.0, mode="same")) * np.exp(-t * 11.0) * 0.65
    _save_wav("sword_slash", blade + air)

    # 12. crowd_cheer (bright celebratory chord + shimmer)
    t = _t(0.85)
    chord = sum(np.sin(2 * np.pi * f * t) for f in [261.63, 329.63, 392.0, 523.25, 659.25]) * 0.22
    applause = np.convolve(rng.uniform(-1, 1, len(t)), np.ones(6)/6.0, mode="same") * 0.45
    env = np.minimum(1.0, t / 0.08) * np.exp(-np.maximum(0.0, t - 0.15) * 3.0)
    _save_wav("crowd_cheer", (chord + applause) * env)

    # 13. sad_trombone (wah-wah-waaah)
    t = _t(1.05)
    sig = np.zeros_like(t)
    notes = [(0.0, 233.08, 0.22), (0.24, 220.0, 0.22), (0.48, 207.65, 0.22), (0.72, 196.0, 0.33)]
    for idx, (st, f, d) in enumerate(notes):
        mask = (t >= st) & (t < st + d)
        tt = t[mask] - st
        slide = f * (1.0 - 0.14 * (tt / d)) if idx == 3 else f
        vib = 1.0 + (0.025 * np.sin(2 * np.pi * 8 * tt) if idx == 3 else 0.0)
        ph = 2 * np.pi * np.cumsum((slide * vib) if np.ndim(slide) else np.full_like(tt, slide)) / SR
        brass = np.tanh(np.sin(ph) * 2.2)
        sig[mask] += brass * np.minimum(1.0, tt / 0.02) * np.exp(-tt * (2.5 if idx == 3 else 4.0))
    _save_wav("sad_trombone", sig)

    # 14. sparkle_ting
    t = _t(0.55)
    sig = sum(
        np.sin(2 * np.pi * f * np.maximum(0.0, t - i * 0.035)) * np.exp(-np.maximum(0.0, t - i * 0.035) * 9.0) * (t >= i * 0.035)
        for i, f in enumerate([1318.5, 1567.98, 2093.0, 2637.02])
    )
    _save_wav("sparkle_ting", sig)


if __name__ == "__main__":
    main()
