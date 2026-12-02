import { ArrowRight, Film, Monitor, Smartphone, Layers } from 'lucide-react';
import type {
  AspectRatioMode,
  ChibiProject,
  FormatSettings,
  ProductionEngine,
  RuntimePreset,
  StudioMode,
} from '../types/studio';
import { playUiClick } from '../utils/sfx';

interface Step1FormatProps {
  project: ChibiProject;
  studioMode: StudioMode;
  onChangeFormat: (patch: Partial<FormatSettings>) => void;
  onChangeMeta: (patch: Partial<ChibiProject['storyboard']['meta']>) => void;
  onNextStep: () => void;
}

const RUNTIME_PRESETS: Array<{ sec: RuntimePreset; label: string; note: string }> = [
  { sec: 60, label: '60s', note: 'Fast Short' },
  { sec: 90, label: '90s', note: 'Tight Mini-Doc' },
  { sec: 120, label: '2 min', note: 'Standard Episode' },
  { sec: 180, label: '3 min', note: 'Full Myth Arc' },
  { sec: 300, label: '5 min', note: 'Deep Chronicle' },
];

export function Step1Format({
  project,
  studioMode,
  onChangeFormat,
  onChangeMeta,
  onNextStep,
}: Step1FormatProps) {
  const { format } = project;
  const estWords = Math.round((format.runtimeSec / 60) * format.wpm);
  const estScenes = Math.max(6, Math.min(12, Math.round(format.runtimeSec / 18)));
  const estFrames = format.runtimeSec * format.fps;

  const engines: Array<{
    id: ProductionEngine;
    title: string;
    detail: string;
  }> = [
    {
      id: 'chibi_v43_rgba',
      title: 'Chibi v4.3 Full RGBA',
      detail:
        'Full 14-module Python compositor with rim-cleaned RGBA sprites, 3-plane parallax, and onset-locked karaoke.',
    },
    {
      id: 'procedural_fallback',
      title: 'Procedural Fallback',
      detail:
        'Rapid prototype rig renderer using vector silhouette geometry when custom artwork is still in progress.',
    },
  ];

  const aspects: Array<{
    id: AspectRatioMode;
    title: string;
    res: string;
    icon: typeof Monitor;
  }> = [
    {
      id: '16:9',
      title: '16:9 YouTube',
      res: '1920 × 1080 Landscape',
      icon: Monitor,
    },
    {
      id: '9:16',
      title: '9:16 Shorts',
      res: '1080 × 1920 Vertical',
      icon: Smartphone,
    },
    {
      id: 'dual',
      title: 'Dual 16:9 + 59.5s Short',
      res: '1920×1080 + Auto 9:16 Cut',
      icon: Layers,
    },
  ];

  return (
    <section aria-labelledby="step1-heading" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step1-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
          >
            1. Format, Engine & Pacing
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Configure target delivery ratios, rendering engine, and narration cadence for{' '}
            <span className="font-medium text-slate-900 dark:text-slate-200">
              {project.storyboard.meta.title}
            </span>
            .
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Continue to Hero Scout
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Live Target Summary Strip (Unboxed clean typographic metrics) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3.5 px-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Target Script</div>
          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50 mt-0.5">
            ~{estWords} words
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Recommended Scenes</div>
          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50 mt-0.5">
            {estScenes} scenes
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Narration Cadence</div>
          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50 mt-0.5">
            {format.wpm} WPM
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Total Render Frames</div>
          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-50 mt-0.5">
            {estFrames.toLocaleString()} f
          </div>
        </div>
      </div>

      {/* Production Engine Selection */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Production Engine
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {engines.map((eng) => {
            const active = format.engine === eng.id;
            return (
              <button
                key={eng.id}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onChangeFormat({ engine: eng.id });
                }}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-600 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                    {eng.title}
                  </span>
                  <Film
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                  {eng.detail}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Aspect Ratio Selection */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Aspect Ratio & Delivery
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {aspects.map((ar) => {
            const active = format.aspectRatio === ar.id;
            const Icon = ar.icon;
            return (
              <button
                key={ar.id}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onChangeFormat({
                    aspectRatio: ar.id,
                    exportShort: ar.id === '9:16' || ar.id === 'dual',
                  });
                }}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-600 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Icon
                  className={`w-4 h-4 mb-2 ${
                    active ? 'text-amber-600 dark:text-amber-400' : 'text-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                  {ar.title}
                </div>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                  {ar.res}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Runtime Presets */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Target Runtime
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {RUNTIME_PRESETS.map((preset) => {
            const active = format.runtimeSec === preset.sec;
            return (
              <button
                key={preset.sec}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onChangeFormat({ runtimeSec: preset.sec });
                }}
                className={`p-3 rounded-lg border text-center transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-600 dark:border-amber-500 bg-amber-50/60 dark:bg-amber-950/25'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-50">
                  {preset.label}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {preset.note}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Advanced Engineering Controls */}
      {studioMode === 'advanced' && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-5">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Advanced Engineering Overrides
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Fine-tune narration WPM, render FPS, vignette depth, and `shorts_export.py` CRF parameters.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="wpm-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  Speaking Rate (WPM)
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {format.wpm} WPM
                </span>
              </div>
              <input
                id="wpm-slider"
                type="range"
                min={110}
                max={180}
                step={1}
                value={format.wpm}
                onChange={(e) => onChangeFormat({ wpm: Number(e.target.value) })}
                className="w-full"
              />
              <div className="flex justify-between text-[11px] text-slate-400 font-mono mt-0.5">
                <span>110 (Calm)</span>
                <span>145 (Documentary)</span>
                <span>180 (High-Pace)</span>
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="vignette-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  Stage Vignette Intensity
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {project.storyboard.meta.vignette.toFixed(2)}
                </span>
              </div>
              <input
                id="vignette-slider"
                type="range"
                min={0}
                max={0.35}
                step={0.01}
                value={project.storyboard.meta.vignette}
                onChange={(e) => onChangeMeta({ vignette: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="short-dur-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  9:16 Short Max Duration
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {format.maxShortDur.toFixed(1)} s
                </span>
              </div>
              <input
                id="short-dur-slider"
                type="range"
                min={15}
                max={60}
                step={0.5}
                value={format.maxShortDur}
                onChange={(e) => onChangeFormat({ maxShortDur: Number(e.target.value) })}
                className="w-full"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs mb-1.5">
                <label htmlFor="short-crf-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  Shorts H.264 Quality (CRF)
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  CRF {format.shortCrf}
                </span>
              </div>
              <input
                id="short-crf-slider"
                type="range"
                min={18}
                max={26}
                step={1}
                value={format.shortCrf}
                onChange={(e) => onChangeFormat({ shortCrf: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <label htmlFor="meta-fps" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Frame Rate (FPS)
              </label>
              <select
                id="meta-fps"
                value={format.fps}
                onChange={(e) => {
                  const fps = Number(e.target.value);
                  onChangeFormat({ fps });
                  onChangeMeta({ fps });
                }}
                className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
              >
                <option value={24}>24 fps (Cinema)</option>
                <option value={30}>30 fps (v4.3 Default)</option>
                <option value={60}>60 fps (High Motion)</option>
              </select>
            </div>

            <div>
              <label htmlFor="meta-captions-mode" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Caption Rendering Style
              </label>
              <select
                id="meta-captions-mode"
                value={project.storyboard.meta.captions_mode}
                onChange={(e) =>
                  onChangeMeta({
                    captions_mode: e.target.value as 'karaoke' | 'clean' | 'off',
                  })
                }
                className="w-full text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
              >
                <option value="karaoke">Gold Word-Pop Karaoke (v4.3)</option>
                <option value="clean">Clean Static Subtitle Line</option>
                <option value="off">Disabled</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
