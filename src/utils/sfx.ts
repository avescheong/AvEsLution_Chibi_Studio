import type { AudioMood, SfxType } from '../types/studio';

let sharedCtx: AudioContext | null = null;
let uiSfxEnabled = true;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
  }
  return sharedCtx;
}

/**
 * Ensures AudioContext is resumed before scheduling Web Audio nodes so first-click
 * SFX (especially transient-heavy impacts like `boom`) never get silently swallowed.
 */
function runWithAudioContext(fn: (ctx: AudioContext, now: number) => void): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        fn(ctx, ctx.currentTime);
      })
      .catch(() => {});
  } else {
    fn(ctx, ctx.currentTime);
  }
}

export function setUiSfxEnabled(enabled: boolean): void {
  uiSfxEnabled = enabled;
}

export function playUiClick(pitch: 'soft' | 'confirm' | 'step' = 'soft'): void {
  if (!uiSfxEnabled) return;
  runWithAudioContext((ctx, now) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = pitch === 'confirm' ? 'triangle' : 'sine';
    const freq = pitch === 'confirm' ? 660 : pitch === 'step' ? 520 : 420;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.22, now + 0.05);

    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  });
}

function createSoftClipCurve(drive = 2.6): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * drive);
  }
  return curve;
}

/**
 * Synthesizes punchy, laptop-speaker-audible studio sound effects for the SFX Soundboard
 * (clang / boom / whoosh / pop / boing / chime / record_scratch).
 */
export function auditionStudioSfx(type: SfxType, volume = 0.72): void {
  runWithAudioContext((ctx, now) => {
    const master = ctx.createGain();
    master.gain.setValueAtTime(Math.max(0.1, Math.min(1, volume)) * 0.55, now);
    master.connect(ctx.destination);

    if (type === 'pop') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.085);
      g.gain.setValueAtTime(0.95, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    if (type === 'boing') {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.28);
      lfo.frequency.setValueAtTime(24, now);
      lfoGain.gain.setValueAtTime(40, now);
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      g.gain.setValueAtTime(0.95, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(g);
      g.connect(master);
      lfo.start(now);
      osc.start(now);
      lfo.stop(now + 0.37);
      osc.stop(now + 0.37);
      return;
    }

    if (type === 'boom') {
      // Layer 1: Warm saturated punch body (audible on laptop & mobile speakers!)
      const bodyOsc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const shaper = ctx.createWaveShaper();
      shaper.curve = createSoftClipCurve(3.2);
      const bodyGain = ctx.createGain();

      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(240, now);
      bodyOsc.frequency.exponentialRampToValueAtTime(52, now + 0.42);

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(130, now);
      subOsc.frequency.exponentialRampToValueAtTime(38, now + 0.52);

      bodyGain.gain.setValueAtTime(1.0, now);
      bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.56);

      bodyOsc.connect(shaper);
      subOsc.connect(shaper);
      shaper.connect(bodyGain);
      bodyGain.connect(master);

      bodyOsc.start(now);
      subOsc.start(now);
      bodyOsc.stop(now + 0.58);
      subOsc.stop(now + 0.58);

      // Layer 2: Explosive filtered noise blast & impact crack
      const dur = 0.55;
      const len = Math.floor(ctx.sampleRate * dur);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 1.8);
        data[i] = (Math.random() * 2 - 1) * env;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = buf;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(1850, now);
      lowpass.frequency.exponentialRampToValueAtTime(160, now + 0.48);
      lowpass.Q.setValueAtTime(1.8, now);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.95, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noiseSrc.connect(lowpass);
      lowpass.connect(noiseGain);
      noiseGain.connect(master);
      noiseSrc.start(now);
      return;
    }

    if (type === 'chime') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.045);
        g.gain.setValueAtTime(0.4, now + idx * 0.045);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.42);
        osc.connect(g);
        g.connect(master);
        osc.start(now + idx * 0.045);
        osc.stop(now + idx * 0.045 + 0.45);
      });
      return;
    }

    if (type === 'clang') {
      [480, 735, 1140, 1690].forEach((freq) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, now);
        g.gain.setValueAtTime(0.24, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(g);
        g.connect(master);
        osc.start(now);
        osc.stop(now + 0.36);
      });
      return;
    }

    if (type === 'whoosh') {
      const len = Math.floor(ctx.sampleRate * 0.32);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(340, now);
      filter.frequency.exponentialRampToValueAtTime(2200, now + 0.15);
      filter.frequency.exponentialRampToValueAtTime(300, now + 0.32);
      src.connect(filter);
      filter.connect(master);
      src.start(now);
      return;
    }

    // record_scratch
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.19);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.3);
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.33);
  });
}

// =============================================================================
// Interactive Playable 4-Mood Soundtrack Synthesizer for Music & SFX Studio
// =============================================================================

let activeMusicTimer: number | null = null;
let activeMusicGain: GainNode | null = null;

interface MoodPattern {
  stepMs: number;
  bassNotes: number[];
  leadNotes: number[];
  leadWave: OscillatorType;
  drumSteps: number[];
}

const MOOD_PATTERNS: Record<AudioMood, MoodPattern> = {
  epic_battle: {
    stepMs: 215,
    bassNotes: [146.83, 146.83, 174.61, 164.81, 130.81, 130.81, 146.83, 110.0],
    leadNotes: [293.66, 0, 349.23, 329.63, 440.0, 0, 392.0, 349.23],
    leadWave: 'sawtooth',
    drumSteps: [1, 0, 1, 0, 1, 0, 1, 1],
  },
  playful_origin: {
    stepMs: 240,
    bassNotes: [261.63, 0, 196.0, 0, 220.0, 0, 196.0, 0],
    leadNotes: [523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33],
    leadWave: 'triangle',
    drumSteps: [1, 0, 0, 1, 1, 0, 0, 0],
  },
  suspense_dark: {
    stepMs: 320,
    bassNotes: [110.0, 0, 110.0, 0, 103.83, 0, 110.0, 0],
    leadNotes: [220.0, 0, 233.08, 0, 0, 311.13, 0, 220.0],
    leadWave: 'sine',
    drumSteps: [1, 0, 0, 0, 1, 0, 1, 0],
  },
  triumphant_finale: {
    stepMs: 230,
    bassNotes: [196.0, 196.0, 246.94, 293.66, 261.63, 261.63, 293.66, 196.0],
    leadNotes: [392.0, 493.88, 587.33, 783.99, 659.25, 587.33, 739.99, 783.99],
    leadWave: 'triangle',
    drumSteps: [1, 0, 1, 0, 1, 1, 0, 1],
  },
};

export function stopMoodMusicPreview(): void {
  if (activeMusicTimer !== null && typeof window !== 'undefined') {
    window.clearInterval(activeMusicTimer);
    activeMusicTimer = null;
  }
  if (activeMusicGain && sharedCtx) {
    try {
      activeMusicGain.gain.exponentialRampToValueAtTime(0.0001, sharedCtx.currentTime + 0.08);
    } catch {
      // ignore ramp error
    }
    activeMusicGain = null;
  }
}

export function setMoodMusicVolume(volume: number): void {
  if (activeMusicGain && sharedCtx) {
    activeMusicGain.gain.setTargetAtTime(
      Math.max(0.02, Math.min(1, volume)) * 0.25,
      sharedCtx.currentTime,
      0.04,
    );
  }
}

export function startMoodMusicPreview(mood: AudioMood, volume = 0.65): void {
  stopMoodMusicPreview();
  if (typeof window === 'undefined') return;

  runWithAudioContext((ctx) => {
    const pattern = MOOD_PATTERNS[mood];
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(Math.max(0.02, Math.min(1, volume)) * 0.25, ctx.currentTime);
    bus.connect(ctx.destination);
    activeMusicGain = bus;

    let step = 0;

    const triggerStep = () => {
      if (!activeMusicGain) return;
      const now = ctx.currentTime;
      const idx = step % pattern.bassNotes.length;
      const bassFreq = pattern.bassNotes[idx];
      const leadFreq = pattern.leadNotes[idx];
      const hitDrum = pattern.drumSteps[idx] === 1;

      if (bassFreq > 0) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(bassFreq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(mood === 'suspense_dark' ? 360 : 620, now);
        g.gain.setValueAtTime(0.38, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + pattern.stepMs / 1000);
        osc.connect(filter);
        filter.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + pattern.stepMs / 1000 + 0.02);
      }

      if (leadFreq > 0) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = pattern.leadWave;
        osc.frequency.setValueAtTime(leadFreq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(mood === 'epic_battle' ? 1600 : 2400, now);
        g.gain.setValueAtTime(0.28, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + (pattern.stepMs / 1000) * 1.15);
        osc.connect(filter);
        filter.connect(g);
        g.connect(bus);
        osc.start(now);
        osc.stop(now + (pattern.stepMs / 1000) * 1.2);
      }

      if (hitDrum) {
        const kick = ctx.createOscillator();
        const g = ctx.createGain();
        kick.type = 'triangle';
        kick.frequency.setValueAtTime(150, now);
        kick.frequency.exponentialRampToValueAtTime(48, now + 0.12);
        g.gain.setValueAtTime(0.55, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        kick.connect(g);
        g.connect(bus);
        kick.start(now);
        kick.stop(now + 0.15);
      }

      step++;
    };

    triggerStep();
    activeMusicTimer = window.setInterval(triggerStep, pattern.stepMs);
  });
}
