import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Crosshair,
  FlipHorizontal,
  Music,
  Pin,
  Plus,
  Sparkles,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AudioMood,
  ChibiProject,
  EmoteType,
  ImpactStyle,
  MotionStyle,
  ParallaxType,
  SfxType,
  StageActor,
  StoryboardShot,
  StudioMode,
  TransitionType,
} from '../types/studio';
import { auditionStudioSfx, playUiClick } from '../utils/sfx';

interface Step5StageMixProps {
  project: ChibiProject;
  studioMode: StudioMode;
  currentTime: number;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  selectedActorIndex: number;
  onSelectActorIndex: (idx: number) => void;
  onSeekToTime: (t: number) => void;
  onUpdateStoryboard: (
    updater: (sb: ChibiProject['storyboard']) => ChibiProject['storyboard'],
  ) => void;
  onNextStep: () => void;
  embedded?: boolean;
}

const MOTIONS: MotionStyle[] = ['hop', 'bounce', 'float', 'breathe', 'shiver'];
const EMOTES: EmoteType[] = ['sparkle', 'anger', 'sweat', 'none'];
const PARALLAXES: ParallaxType[] = ['clouds', 'embers', 'dust', 'sparkles', 'sparks', 'none'];
const MOODS: Array<{ id: AudioMood; label: string; colorClass: string }> = [
  {
    id: 'epic_battle',
    label: 'Epic Battle',
    colorClass: 'bg-red-600/90 text-white',
  },
  {
    id: 'playful_origin',
    label: 'Playful Origin',
    colorClass: 'bg-amber-500 text-slate-950',
  },
  {
    id: 'suspense_dark',
    label: 'Suspense Dark',
    colorClass: 'bg-indigo-700 text-white',
  },
  {
    id: 'triumphant_finale',
    label: 'Triumphant Finale',
    colorClass: 'bg-emerald-600 text-white',
  },
];

const SFX_BOARD: Array<{ type: SfxType; label: string }> = [
  { type: 'clang', label: 'Clang' },
  { type: 'boom', label: 'Boom' },
  { type: 'whoosh', label: 'Whoosh' },
  { type: 'pop', label: 'Pop' },
  { type: 'boing', label: 'Boing' },
  { type: 'chime', label: 'Chime' },
  { type: 'record_scratch', label: 'Scratch' },
];

export function Step5StageMix({
  project,
  studioMode,
  currentTime,
  selectedShotIndex,
  onSelectShotIndex,
  selectedActorIndex,
  onSelectActorIndex,
  onSeekToTime,
  onUpdateStoryboard,
  onNextStep,
  embedded = false,
}: Step5StageMixProps) {
  const [snapTarget, setSnapTarget] = useState<'start' | 'end'>('start');
  const [newBurstText, setNewBurstText] = useState('POW!');
  const [selectedActIndex, setSelectedActIndex] = useState<number>(0);

  const { storyboard } = project;
  const safeShotIdx = Math.min(
    selectedShotIndex,
    Math.max(0, storyboard.shots.length - 1),
  );
  const activeShot: StoryboardShot | undefined = storyboard.shots[safeShotIdx];
  const safeActorIdx = Math.min(
    selectedActorIndex,
    Math.max(0, (activeShot?.actors.length ?? 1) - 1),
  );
  const activeActor: StageActor | undefined = activeShot?.actors[safeActorIdx];

  const spriteIds = Object.keys(project.sprites);
  const setIds = Object.keys(project.sets);

  const updateShot = (patch: Partial<StoryboardShot>) => {
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: sb.shots.map((s, i) => (i === safeShotIdx ? { ...s, ...patch } : s)),
    }));
  };

  const updateActor = (patch: Partial<StageActor>) => {
    if (!activeShot) return;
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: sb.shots.map((s, si) => {
        if (si !== safeShotIdx) return s;
        return {
          ...s,
          actors: s.actors.map((a, ai) =>
            ai === safeActorIdx ? { ...a, ...patch } : a,
          ),
        };
      }),
    }));
  };

  const addActorToShot = () => {
    if (!activeShot || spriteIds.length === 0) return;
    playUiClick('soft');
    const nextActor: StageActor = {
      id: spriteIds[activeShot.actors.length % spriteIds.length],
      x: activeShot.actors.length === 0 ? 960 : 1320,
      y: 945,
      height: 600,
      glow: 0.4,
      motion: 'bounce',
      emote: 'sparkle',
      lipsync: false,
    };
    updateShot({ actors: [...activeShot.actors, nextActor] });
    onSelectActorIndex(activeShot.actors.length);
  };

  const removeActorFromShot = (actorIdx: number) => {
    if (!activeShot || activeShot.actors.length <= 1) return;
    playUiClick('soft');
    updateShot({ actors: activeShot.actors.filter((_, i) => i !== actorIdx) });
    onSelectActorIndex(0);
  };

  const addShot = () => {
    playUiClick('soft');
    const last = storyboard.shots[storyboard.shots.length - 1];
    const start = last ? last.end : 0;
    const end = Number((start + 5.0).toFixed(2));
    const newShot: StoryboardShot = {
      start,
      end,
      bg: setIds[0] || 'olympus_peaks',
      camera: { zoom: [1.0, 1.1] },
      transition: 'whip_pan',
      fg_parallax: 'dust',
      location_tag: 'NEW SCENE',
      actors: spriteIds[0]
        ? [
            {
              id: spriteIds[0],
              x: 960,
              y: 940,
              height: 620,
              glow: 0.5,
              motion: 'float',
              emote: 'sparkle',
              lipsync: true,
            },
          ]
        : [],
      overlays: [],
    };
    onUpdateStoryboard((sb) => ({
      ...sb,
      meta: { ...sb.meta, duration: Math.max(sb.meta.duration, end) },
      shots: [...sb.shots, newShot],
    }));
    onSelectShotIndex(storyboard.shots.length);
    onSeekToTime(start + 0.05);
  };

  // Current shot's impact & shake cue at shot.start
  const shotImpact = useMemo(() => {
    if (!activeShot) return undefined;
    return storyboard.impacts.find((imp) => Math.abs(imp.t - activeShot.start) < 0.25);
  }, [storyboard.impacts, activeShot]);

  const shotShake = useMemo(() => {
    if (!activeShot) return undefined;
    return storyboard.shakes.find((sh) => Math.abs(sh.t - activeShot.start) < 0.25);
  }, [storyboard.shakes, activeShot]);

  const setShotImpactStyle = (style: ImpactStyle) => {
    if (!activeShot) return;
    playUiClick('soft');
    onUpdateStoryboard((sb) => {
      const filtered = sb.impacts.filter((i) => Math.abs(i.t - activeShot.start) >= 0.25);
      if (style === 'none') return { ...sb, impacts: filtered };
      return {
        ...sb,
        impacts: [...filtered, { t: Number(activeShot.start.toFixed(3)), style }].sort(
          (a, b) => a.t - b.t,
        ),
      };
    });
  };

  const toggleShotShake = (enabled: boolean) => {
    if (!activeShot) return;
    playUiClick('soft');
    onUpdateStoryboard((sb) => {
      const filtered = sb.shakes.filter((s) => Math.abs(s.t - activeShot.start) >= 0.25);
      if (!enabled) return { ...sb, shakes: filtered };
      return {
        ...sb,
        shakes: [
          ...filtered,
          { t: Number(activeShot.start.toFixed(3)), frames: 7, amp: 14.0 },
        ].sort((a, b) => a.t - b.t),
      };
    });
  };

  // Words around the active shot for the Click-a-Word Cue Cut Snapper
  const nearbyWords = useMemo(() => {
    if (!activeShot) return [];
    const windowStart = Math.max(0, activeShot.start - 5);
    const windowEnd = activeShot.end + 5;
    return storyboard.captions
      .filter((c) => c.end >= windowStart && c.start <= windowEnd)
      .flatMap((c) => c.words);
  }, [storyboard.captions, activeShot]);

  const snapToWord = (wordTime: number) => {
    if (!activeShot) return;
    playUiClick('confirm');
    if (snapTarget === 'start') {
      const nextStart = Number(Math.min(activeShot.end - 0.5, wordTime).toFixed(3));
      updateShot({ start: Math.max(0, nextStart) });
      onSeekToTime(Math.max(0, nextStart) + 0.02);
    } else {
      const nextEnd = Number(Math.max(activeShot.start + 0.5, wordTime).toFixed(3));
      updateShot({ end: nextEnd });
      onSeekToTime(Math.max(0, nextEnd - 0.15));
    }
  };

  const addBurstOverlay = () => {
    if (!activeShot || !newBurstText.trim()) return;
    playUiClick('confirm');
    updateShot({
      overlays: [
        ...(activeShot.overlays || []),
        {
          type: 'sfx_burst',
          text: newBurstText.trim().toUpperCase(),
          x: 1320,
          y: 260,
          color: 'gold',
        },
      ],
    });
  };

  const addCorkboardOverlay = () => {
    if (!activeShot) return;
    const noteKeys = Object.keys(storyboard.corkboard_notes);
    const key = noteKeys[0] || 'pin_note';
    playUiClick('confirm');
    updateShot({
      overlays: [...(activeShot.overlays || []), { type: 'corkboard_pin', note: key }],
    });
  };

  const removeOverlay = (ovIdx: number) => {
    if (!activeShot) return;
    updateShot({
      overlays: (activeShot.overlays || []).filter((_, i) => i !== ovIdx),
    });
  };

  const dropSfxCueAtPlayhead = (type: SfxType) => {
    auditionStudioSfx(type, 0.65);
    onUpdateStoryboard((sb) => ({
      ...sb,
      sfx: [
        ...sb.sfx,
        { t: Number(currentTime.toFixed(3)), type, gain: 0.6 },
      ].sort((a, b) => a.t - b.t),
    }));
  };

  const totalDur = Math.max(1, storyboard.meta.duration || 60);

  return (
    <section
      aria-labelledby={embedded ? undefined : 'step5-heading'}
      aria-label={embedded ? 'Storyboard Director' : undefined}
      className="space-y-6"
    >
      {!embedded && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h1
              id="step5-heading"
              className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
            >
              4. Stage & Audio Mix
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Direct chibi blocking, camera zooms, parallax, cue-word cuts, music moods, and SFX bursts.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              playUiClick('step');
              onNextStep();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Next: Export
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Shot Timeline Strip */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Storyboard Shots ({storyboard.shots.length} cuts)
          </h2>
          <button
            type="button"
            onClick={addShot}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Shot
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1.5">
          {storyboard.shots.map((shot, idx) => {
            const active = idx === safeShotIdx;
            return (
              <button
                key={`${shot.start}-${idx}`}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onSelectShotIndex(idx);
                  onSelectActorIndex(0);
                  onSeekToTime(shot.start + 0.05);
                }}
                className={`px-3 py-2 rounded-lg border text-left shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-600 dark:border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-mono text-[11px] font-bold tabular-nums text-amber-700 dark:text-amber-400">
                  #{idx + 1} · {shot.start.toFixed(1)}–{shot.end.toFixed(1)}s
                </div>
                <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate max-w-[140px] mt-0.5">
                  {shot.location_tag || shot.bg}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Shot Camera, Parallax & FX Controls */}
      {activeShot && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Shot #{safeShotIdx + 1} Camera, Set & Impact FX
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {activeShot.start.toFixed(2)}s → {activeShot.end.toFixed(2)}s (
              {(activeShot.end - activeShot.start).toFixed(2)}s)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="shot-bg"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Backdrop Set
              </label>
              <select
                id="shot-bg"
                value={activeShot.bg}
                onChange={(e) => updateShot({ bg: e.target.value })}
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
              >
                {setIds.map((id) => (
                  <option key={id} value={id}>
                    {project.sets[id].name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="shot-location-tag"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Location Stamp
              </label>
              <input
                id="shot-location-tag"
                type="text"
                value={activeShot.location_tag || ''}
                onChange={(e) => updateShot({ location_tag: e.target.value })}
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
              />
            </div>

            <div>
              <label
                htmlFor="shot-parallax"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                3-Plane Parallax Layer
              </label>
              <select
                id="shot-parallax"
                value={activeShot.fg_parallax || 'none'}
                onChange={(e) =>
                  updateShot({ fg_parallax: e.target.value as ParallaxType })
                }
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
              >
                {PARALLAXES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="cam-zoom-end" className="text-slate-700 dark:text-slate-300">
                  Camera End Zoom
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {(activeShot.camera?.zoom?.[1] ?? 1.1).toFixed(2)}x
                </span>
              </div>
              <input
                id="cam-zoom-end"
                type="range"
                min={1.0}
                max={1.2}
                step={0.01}
                value={activeShot.camera?.zoom?.[1] ?? 1.1}
                onChange={(e) =>
                  updateShot({
                    camera: {
                      zoom: [activeShot.camera?.zoom?.[0] ?? 1.0, Number(e.target.value)],
                    },
                  })
                }
                className="w-full"
              />
            </div>

            <div>
              <label
                htmlFor="shot-transition"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Cut Transition
              </label>
              <select
                id="shot-transition"
                value={activeShot.transition || 'cut'}
                onChange={(e) =>
                  updateShot({ transition: e.target.value as TransitionType })
                }
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
              >
                <option value="cut">Hard Cut</option>
                <option value="whip_pan">Whip Pan</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="shot-impact"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Entry Impact Flash
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="shot-impact"
                  value={shotImpact?.style || 'none'}
                  onChange={(e) => setShotImpactStyle(e.target.value as ImpactStyle)}
                  className="flex-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2 py-1.5"
                >
                  <option value="none">None</option>
                  <option value="flash">White Flash</option>
                  <option value="chromatic">Chromatic Punch</option>
                </select>
                <label className="inline-flex items-center gap-1 text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(shotShake)}
                    onChange={(e) => toggleShotShake(e.target.checked)}
                    className="rounded accent-amber-600"
                  />
                  Shake
                </label>
              </div>
            </div>
          </div>

          {/* Per-Actor Staging Controls */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 mr-1">
                  Stage Actors:
                </span>
                {activeShot.actors.map((a, idx) => (
                  <button
                    key={`${a.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onSelectActorIndex(idx);
                    }}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer ${
                      idx === safeActorIdx
                        ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-semibold'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {a.id}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={addActorToShot}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3 h-3" aria-hidden="true" />
                Add Actor
              </button>
            </div>

            {activeActor && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="actor-sprite-id"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Cast Sprite
                    </label>
                    <select
                      id="actor-sprite-id"
                      value={activeActor.id}
                      onChange={(e) => updateActor({ id: e.target.value })}
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2 py-1.5"
                    >
                      {spriteIds.map((id) => (
                        <option key={id} value={id}>
                          {id}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="actor-motion"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Rig Motion
                    </label>
                    <select
                      id="actor-motion"
                      value={activeActor.motion || 'breathe'}
                      onChange={(e) =>
                        updateActor({ motion: e.target.value as MotionStyle })
                      }
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2 py-1.5"
                    >
                      {MOTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="actor-emote"
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Anime Emote
                    </label>
                    <select
                      id="actor-emote"
                      value={activeActor.emote || 'none'}
                      onChange={(e) =>
                        updateActor({ emote: e.target.value as EmoteType })
                      }
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2 py-1.5"
                    >
                      {EMOTES.map((em) => (
                        <option key={em} value={em}>
                          {em}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <label htmlFor="actor-x" className="text-slate-600 dark:text-slate-400">
                        X Pos
                      </label>
                      <span className="font-mono tabular-nums">{activeActor.x}</span>
                    </div>
                    <input
                      id="actor-x"
                      type="range"
                      min={120}
                      max={1800}
                      step={10}
                      value={activeActor.x}
                      onChange={(e) => updateActor({ x: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <label htmlFor="actor-y" className="text-slate-600 dark:text-slate-400">
                        Y Baseline
                      </label>
                      <span className="font-mono tabular-nums">{activeActor.y}</span>
                    </div>
                    <input
                      id="actor-y"
                      type="range"
                      min={450}
                      max={1020}
                      step={5}
                      value={activeActor.y}
                      onChange={(e) => updateActor({ y: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <label htmlFor="actor-h" className="text-slate-600 dark:text-slate-400">
                        Height
                      </label>
                      <span className="font-mono tabular-nums">{activeActor.height} px</span>
                    </div>
                    <input
                      id="actor-h"
                      type="range"
                      min={450}
                      max={700}
                      step={10}
                      value={activeActor.height}
                      onChange={(e) => updateActor({ height: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <label htmlFor="actor-glow" className="text-slate-600 dark:text-slate-400">
                        Aura Glow
                      </label>
                      <span className="font-mono tabular-nums">
                        {(activeActor.glow ?? 0).toFixed(2)}
                      </span>
                    </div>
                    <input
                      id="actor-glow"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={activeActor.glow ?? 0}
                      onChange={(e) => updateActor({ glow: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-4">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeActor.flip_x)}
                        onChange={(e) => updateActor({ flip_x: e.target.checked })}
                        className="rounded accent-amber-600"
                      />
                      <FlipHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                      Flip X
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeActor.lipsync)}
                        onChange={(e) => updateActor({ lipsync: e.target.checked })}
                        className="rounded accent-amber-600"
                      />
                      VO Lipsync
                    </label>
                  </div>

                  {activeShot.actors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeActorFromShot(safeActorIdx)}
                      className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      Remove Actor
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Overlays: Comic SFX Bursts & Corkboard Pins */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Shot Overlays ({(activeShot.overlays || []).length})
              </span>
              <div className="flex items-center gap-2">
                <input
                  aria-label="New Comic SFX Burst text"
                  type="text"
                  value={newBurstText}
                  onChange={(e) => setNewBurstText(e.target.value)}
                  className="w-28 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2 py-1"
                />
                <button
                  type="button"
                  onClick={addBurstOverlay}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Zap className="w-3 h-3 text-amber-500" aria-hidden="true" />
                  Add Burst
                </button>
                <button
                  type="button"
                  onClick={addCorkboardOverlay}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pin className="w-3 h-3 text-red-500" aria-hidden="true" />
                  Add Pin Card
                </button>
              </div>
            </div>

            {(activeShot.overlays || []).length > 0 && (
              <div className="flex flex-wrap gap-2">
                {(activeShot.overlays || []).map((ov, i) => (
                  <div
                    key={i}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                  >
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      {ov.type}
                    </span>
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {ov.type === 'callout'
                        ? ov.main
                        : ov.type === 'sfx_burst' || ov.type === 'speech_bubble'
                          ? ov.text
                          : ov.type === 'prop_sticker'
                            ? `${ov.icon} ${ov.label || 'Sticker'}`
                            : ov.type === 'graphic_asset'
                              ? ov.label
                              : ov.note}
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove overlay ${i + 1}`}
                      onClick={() => removeOverlay(i)}
                      className="text-slate-400 hover:text-red-500 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Click-a-Word Cue Cut Snapper */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Click-a-Word Cue Cut Snapper
            </h3>
          </div>
          <div
            role="group"
            aria-label="Cue snap boundary"
            className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => setSnapTarget('start')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                snapTarget === 'start'
                  ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Snap Shot Start
            </button>
            <button
              type="button"
              onClick={() => setSnapTarget('end')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                snapTarget === 'end'
                  ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 font-semibold shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Snap Shot End
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          Click any spoken word below to snap Shot #{safeShotIdx + 1}’s{' '}
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            {snapTarget}
          </span>{' '}
          boundary to its exact onset timestamp.
        </p>

        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
          {nearbyWords.map((word, wi) => (
            <button
              key={`${word.w}-${word.start}-${wi}`}
              type="button"
              onClick={() => snapToWord(snapTarget === 'start' ? word.start : word.end)}
              className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 text-xs transition-colors cursor-pointer"
            >
              <span className="font-medium text-slate-900 dark:text-slate-100">{word.w}</span>
              <span className="font-mono text-[10px] text-slate-500 ml-1 tabular-nums">
                {word.start.toFixed(2)}s
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 7-Act Mood Timeline & Click-to-Audition SFX Board */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 7-Act Mood Timeline */}
        <div className="lg:col-span-7 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Music className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                7-Act Music Mood Timeline
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {storyboard.audio_acts.length} acts
            </span>
          </div>

          <div className="flex w-full h-10 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
            {storyboard.audio_acts.map((act, idx) => {
              const widthPct = Math.max(8, ((act.end - act.start) / totalDur) * 100);
              const moodMeta = MOODS.find((m) => m.id === act.mood) || MOODS[0];
              const isSelected = idx === selectedActIndex;
              return (
                <button
                  key={`${act.start}-${idx}`}
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setSelectedActIndex(idx);
                    onSeekToTime(act.start + 0.05);
                  }}
                  style={{ width: `${widthPct}%` }}
                  className={`h-full px-1.5 text-[10px] font-semibold truncate border-r border-black/15 transition-opacity cursor-pointer ${
                    moodMeta.colorClass
                  } ${isSelected ? 'ring-2 ring-inset ring-white' : 'opacity-85 hover:opacity-100'}`}
                  title={`Act ${idx + 1}: ${moodMeta.label} (${act.start.toFixed(1)}–${act.end.toFixed(1)}s)`}
                >
                  A{idx + 1}
                </button>
              );
            })}
          </div>

          {storyboard.audio_acts[selectedActIndex] && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                Act {selectedActIndex + 1}:{' '}
                {storyboard.audio_acts[selectedActIndex].start.toFixed(1)}s –{' '}
                {storyboard.audio_acts[selectedActIndex].end.toFixed(1)}s
              </span>
              <div className="flex flex-wrap gap-1">
                {MOODS.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onUpdateStoryboard((sb) => ({
                        ...sb,
                        audio_acts: sb.audio_acts.map((a, i) =>
                          i === selectedActIndex ? { ...a, mood: m.id } : a,
                        ),
                      }));
                    }}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer ${
                      storyboard.audio_acts[selectedActIndex].mood === m.id
                        ? m.colorClass
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Click-to-Audition SFX Board */}
        <div className="lg:col-span-5 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                SFX Audition Board
              </h3>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {storyboard.sfx.length} cues
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
            {SFX_BOARD.map((item) => (
              <button
                key={item.type}
                type="button"
                onClick={() => dropSfxCueAtPlayhead(item.type)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between gap-1 cursor-pointer"
                title={`Audition ${item.label} & drop cue at ${currentTime.toFixed(2)}s`}
              >
                <span>{item.label}</span>
                <Sparkles className="w-3 h-3 text-amber-500 shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>

          {studioMode === 'advanced' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Clicking any pad auditions the sound via Web Audio and logs a cue at{' '}
              <span className="font-mono tabular-nums">{currentTime.toFixed(2)}s</span>.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
