import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Smartphone,
  Monitor,
} from 'lucide-react';
import type {
  ChibiProject,
  StageActor,
  StoryboardShot,
} from '../types/studio';
import { playUiClick } from '../utils/sfx';

interface LiveChibiPreviewProps {
  project: ChibiProject;
  currentTime: number;
  onTimeChange: (time: number) => void;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  selectedActorIndex: number;
  onSelectActorIndex: (idx: number) => void;
  onUpdateActor: (shotIndex: number, actorIndex: number, patch: Partial<StageActor>) => void;
  showStageGuides?: boolean;
}

export function LiveChibiPreview({
  project,
  currentTime,
  onTimeChange,
  selectedShotIndex,
  onSelectShotIndex,
  selectedActorIndex,
  onSelectActorIndex,
  onUpdateActor,
  showStageGuides = true,
}: LiveChibiPreviewProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [previewAspect, setPreviewAspect] = useState<'16:9' | '9:16'>(
    project.format.aspectRatio === '9:16' ? '9:16' : '16:9',
  );
  const [animTick, setAnimTick] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    type: 'move' | 'resize';
    shotIndex: number;
    actorIndex: number;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origHeight: number;
  } | null>(null);

  const duration = Math.max(1, project.storyboard.meta.duration || 60);

  // Sync aspect button when user explicitly switches format to 9:16 or 16:9
  useEffect(() => {
    if (project.format.aspectRatio === '9:16') setPreviewAspect('9:16');
    else if (project.format.aspectRatio === '16:9') setPreviewAspect('16:9');
  }, [project.format.aspectRatio]);

  // Playback loop (16 fps throttled state tick for crisp karaoke + smooth sprite motion)
  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const dt = (now - last) / 1000;
      if (dt >= 0.05) {
        last = now;
        setAnimTick((t) => t + dt);
        onTimeChange(currentTime + dt >= duration ? 0 : Number((currentTime + dt).toFixed(3)));
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, currentTime, duration, onTimeChange]);

  // Determine active shot from currentTime
  const activeShotIndex = useMemo(() => {
    const idx = project.storyboard.shots.findIndex(
      (s) => currentTime >= s.start && currentTime < s.end,
    );
    if (idx !== -1) return idx;
    return Math.min(selectedShotIndex, Math.max(0, project.storyboard.shots.length - 1));
  }, [project.storyboard.shots, currentTime, selectedShotIndex]);

  const activeShot: StoryboardShot | undefined = project.storyboard.shots[activeShotIndex];

  // Active caption chunk & highlighted word
  const activeCaption = useMemo(() => {
    return project.storyboard.captions.find(
      (c) => currentTime >= c.start && currentTime <= c.end + 0.08,
    );
  }, [project.storyboard.captions, currentTime]);

  // Active impact flash / shake near currentTime
  const activeImpact = useMemo(() => {
    return project.storyboard.impacts.find((imp) => Math.abs(currentTime - imp.t) <= 0.18);
  }, [project.storyboard.impacts, currentTime]);

  const activeShake = useMemo(() => {
    return project.storyboard.shakes.find((sh) => Math.abs(currentTime - sh.t) <= 0.22);
  }, [project.storyboard.shakes, currentTime]);

  // Compute camera zoom interpolation within active shot
  const cameraZoom = useMemo(() => {
    if (!activeShot) return 1;
    const span = Math.max(0.1, activeShot.end - activeShot.start);
    const prog = Math.max(0, Math.min(1, (currentTime - activeShot.start) / span));
    const [z0, z1] = activeShot.camera?.zoom ?? [1, 1.08];
    return z0 + (z1 - z0) * prog;
  }, [activeShot, currentTime]);

  // Pointer drag / resize on stage
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxStage = ((e.clientX - drag.startClientX) / rect.width) * 1920;
      const dyStage = ((e.clientY - drag.startClientY) / rect.height) * 1080;

      if (drag.type === 'move') {
        const nextX = Math.round(Math.max(120, Math.min(1800, drag.origX + dxStage)));
        const nextY = Math.round(Math.max(360, Math.min(1040, drag.origY + dyStage)));
        onUpdateActor(drag.shotIndex, drag.actorIndex, { x: nextX, y: nextY });
      } else {
        const nextH = Math.round(Math.max(450, Math.min(700, drag.origHeight - dyStage)));
        onUpdateActor(drag.shotIndex, drag.actorIndex, { height: nextH });
      }
    };

    const onUp = () => {
      dragRef.current = null;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onUpdateActor]);

  const bgAsset = activeShot ? project.sets[activeShot.bg] : undefined;

  const jumpShot = (delta: number) => {
    if (project.storyboard.shots.length === 0) return;
    const nextIdx = Math.max(
      0,
      Math.min(project.storyboard.shots.length - 1, activeShotIndex + delta),
    );
    playUiClick('soft');
    onSelectShotIndex(nextIdx);
    onTimeChange(project.storyboard.shots[nextIdx].start + 0.05);
  };

  const getMotionOffset = (motion?: StageActor['motion']) => {
    const t = isPlaying ? animTick : currentTime;
    if (motion === 'hop') return `translateY(${Math.round(-Math.abs(Math.sin(t * 7)) * 14)}px)`;
    if (motion === 'bounce') return `translateY(${Math.round(Math.sin(t * 5) * 9)}px)`;
    if (motion === 'float') return `translateY(${Math.round(Math.sin(t * 2.4) * 10)}px)`;
    if (motion === 'shiver') return `translateX(${Math.round(Math.sin(t * 32) * 4)}px)`;
    return `scaleY(${(1 + Math.sin(t * 3) * 0.018).toFixed(3)})`;
  };

  const emoteGlyph = (emote?: StageActor['emote']) => {
    if (emote === 'anger') return { text: '💢', bg: 'bg-red-600/90 text-white' };
    if (emote === 'sweat') return { text: '💧', bg: 'bg-sky-500/90 text-white' };
    if (emote === 'sparkle') return { text: '✦', bg: 'bg-amber-400/95 text-slate-950' };
    return null;
  };

  const activeAudioAct = project.storyboard.audio_acts.find(
    (a) => currentTime >= a.start && currentTime <= a.end,
  );

  return (
    <aside
      aria-label="Live Chibi Stage Preview"
      className="flex flex-col border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/70 overflow-hidden"
    >
      {/* Preview Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
            Live Stage Monitor
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
            Shot {activeShotIndex + 1}/{Math.max(1, project.storyboard.shots.length)} ·{' '}
            {activeShot?.location_tag || activeShot?.bg || 'Stage'} ·{' '}
            {activeAudioAct?.mood.replace('_', ' ') || project.storyboard.meta.music_mood}
          </p>
        </div>

        {/* 16:9 / 9:16 Stage Aspect Toggle */}
        <div
          role="group"
          aria-label="Preview Aspect Ratio"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              setPreviewAspect('16:9');
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              previewAspect === '16:9'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Monitor className="w-3 h-3" aria-hidden="true" />
            16:9
          </button>
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              setPreviewAspect('9:16');
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              previewAspect === '9:16'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Smartphone className="w-3 h-3" aria-hidden="true" />
            9:16
          </button>
        </div>
      </div>

      {/* Stage Viewport */}
      <div className="p-3 bg-slate-950 flex items-center justify-center">
        <div
          ref={stageRef}
          data-testid="live-chibi-stage"
          className={`relative overflow-hidden rounded-lg select-none bg-slate-900 ring-1 ring-white/10 ${
            previewAspect === '16:9' ? 'w-full aspect-video' : 'w-[240px] aspect-[9/16]'
          }`}
          style={{
            transform: activeShake
              ? `translate(${Math.sin(currentTime * 90) * 4}px, ${Math.cos(currentTime * 110) * 3}px)`
              : undefined,
          }}
        >
          {/* Blurred Set Backdrop with Camera Zoom */}
          {bgAsset?.dataUrl ? (
            <img
              src={bgAsset.dataUrl}
              alt={bgAsset.name}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-150"
              style={{
                transform: `scale(${cameraZoom.toFixed(3)})`,
                filter: 'blur(1.5px) saturate(1.06)',
              }}
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-b from-slate-800 to-slate-950" />
          )}

          {/* Subtle Documentary Vignette */}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `radial-gradient(circle, transparent 52%, rgba(0,0,0,${Math.min(0.65, (project.storyboard.meta.vignette || 0.14) * 2.8)}) 100%)`,
            }}
          />

          {/* 3-Plane Foreground Parallax Atmosphere */}
          {activeShot?.fg_parallax && activeShot.fg_parallax !== 'none' && (
            <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
              {[0, 1, 2, 3, 4, 5].map((i) => {
                const px = ((i * 19 + currentTime * (activeShot.fg_parallax === 'embers' ? 8 : 4)) % 100);
                const py = ((i * 23 + (activeShot.fg_parallax === 'embers' ? -currentTime * 14 : currentTime * 3)) % 100 + 100) % 100;
                const color =
                  activeShot.fg_parallax === 'embers' || activeShot.fg_parallax === 'sparks'
                    ? 'bg-amber-400/80'
                    : activeShot.fg_parallax === 'clouds'
                      ? 'bg-white/30'
                      : activeShot.fg_parallax === 'sparkles'
                        ? 'bg-yellow-200/90'
                        : 'bg-slate-200/40';
                const sizeClass =
                  activeShot.fg_parallax === 'clouds' ? 'w-16 h-6 blur-md' : 'w-1.5 h-1.5';
                return (
                  <span
                    key={i}
                    className={`absolute rounded-full ${color} ${sizeClass}`}
                    style={{ left: `${px}%`, top: `${py}%` }}
                  />
                );
              })}
            </div>
          )}

          {/* Location Tag (Top-Left Documentary Stamp) */}
          {activeShot?.location_tag && (
            <div className="absolute top-2.5 left-2.5 z-10 px-2.5 py-1 rounded bg-slate-950/80 border border-amber-400/40 text-[10px] font-mono font-semibold tracking-wider text-amber-300">
              {activeShot.location_tag}
            </div>
          )}

          {/* Shot Overlays: Callouts, SFX Bursts, Corkboard Pins */}
          {(activeShot?.overlays || []).map((ov, idx) => {
            if (ov.type === 'callout') {
              const colorClass =
                ov.color === 'red'
                  ? 'bg-red-600/95 text-white border-red-300'
                  : 'bg-amber-400/95 text-slate-950 border-white';
              return (
                <div
                  key={idx}
                  className={`absolute z-10 -translate-x-1/2 -translate-y-1/2 px-3 py-1 rounded-md border-2 font-display text-[11px] sm:text-xs font-extrabold tracking-wide shadow-md whitespace-nowrap ${colorClass}`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                  }}
                >
                  {ov.main}
                </div>
              );
            }

            if (ov.type === 'sfx_burst') {
              const burstColor =
                ov.color === 'red'
                  ? 'bg-red-600 text-amber-200 border-amber-300'
                  : 'bg-amber-400 text-slate-950 border-slate-950';
              return (
                <div
                  key={idx}
                  className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 -rotate-6 px-2.5 py-1 rounded border-2 font-display text-xs font-extrabold tracking-tight shadow-lg whitespace-nowrap ${burstColor}`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                  }}
                >
                  {ov.text}
                </div>
              );
            }

            if (ov.type === 'corkboard_pin') {
              const note = project.storyboard.corkboard_notes[ov.note];
              if (!note) return null;
              return (
                <div
                  key={idx}
                  className="absolute top-3 right-3 z-20 px-3 py-2 rounded bg-amber-100 text-slate-900 border border-amber-700/40 shadow-md max-w-[160px]"
                  style={{ transform: `rotate(${note.tilt_deg || -2}deg)` }}
                >
                  <div className="w-2.5 h-2.5 rounded-full bg-red-600 mx-auto -mt-3 mb-1 border border-white" />
                  <div className="font-display text-[11px] font-bold leading-tight text-center">
                    {note.title}
                  </div>
                  <div className="text-[10px] text-slate-700 text-center leading-tight mt-0.5">
                    {note.subtitle}
                  </div>
                </div>
              );
            }
            return null;
          })}

          {/* Draggable & Resizable RGBA Chibi Actors */}
          {(activeShot?.actors || []).map((actor, actorIdx) => {
            const sprite = project.sprites[actor.id];
            const imgUrl = sprite?.cleanDataUrl || sprite?.rawDataUrl;
            const isSelected = actorIdx === selectedActorIndex;
            const heightPct = (actor.height / 1080) * 100;
            const leftPct = (actor.x / 1920) * 100;
            const topPct = (actor.y / 1080) * 100;
            const emote = emoteGlyph(actor.emote);

            return (
              <div
                key={`${actor.id}-${actorIdx}`}
                data-testid={`stage-actor-${actor.id}`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onSelectShotIndex(activeShotIndex);
                  onSelectActorIndex(actorIdx);
                  dragRef.current = {
                    type: 'move',
                    shotIndex: activeShotIndex,
                    actorIndex: actorIdx,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: actor.x,
                    origY: actor.y,
                    origHeight: actor.height,
                  };
                }}
                className={`absolute z-20 -translate-x-1/2 -translate-y-full cursor-grab active:cursor-grabbing group rounded-md ${
                  isSelected && showStageGuides
                    ? 'ring-2 ring-amber-400/90'
                    : 'hover:ring-2 hover:ring-amber-400/70'
                }`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  height: `${heightPct}%`,
                  aspectRatio: '1 / 1',
                }}
              >
                <div
                  className="w-full h-full relative flex items-end justify-center"
                  style={{
                    transform: `${getMotionOffset(actor.motion)} ${actor.flip_x ? 'scaleX(-1)' : ''}`,
                    filter:
                      actor.glow && actor.glow > 0
                        ? `drop-shadow(0 0 ${Math.round(actor.glow * 14)}px rgba(251, 191, 36, ${actor.glow}))`
                        : 'drop-shadow(0 6px 10px rgba(0,0,0,0.45))',
                  }}
                >
                  {imgUrl ? (
                    <img
                      src={imgUrl}
                      alt={sprite?.label || actor.id}
                      draggable={false}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain pointer-events-none"
                    />
                  ) : (
                    <div className="w-full h-full rounded-lg bg-slate-800/80 border border-amber-400/50 flex items-center justify-center text-[10px] font-mono text-amber-200 px-1 text-center">
                      {actor.id}
                    </div>
                  )}
                </div>

                {/* Anime Emote Overlay */}
                {emote && (
                  <span
                    aria-hidden="true"
                    className={`absolute -top-2 -right-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold shadow ${emote.bg}`}
                  >
                    {emote.text}
                  </span>
                )}

                {/* Corner Resize Handle */}
                {isSelected && (
                  <button
                    type="button"
                    aria-label={`Resize ${actor.id}`}
                    title="Drag vertically to resize actor height (450–700 px)"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        type: 'resize',
                        shotIndex: activeShotIndex,
                        actorIndex: actorIdx,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        origX: actor.x,
                        origY: actor.y,
                        origHeight: actor.height,
                      };
                    }}
                    className={`absolute -top-2 -left-2 w-5 h-5 rounded-full bg-amber-400 text-slate-950 flex items-center justify-center shadow cursor-ns-resize transition-opacity ${
                      showStageGuides ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Maximize2 className="w-2.5 h-2.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}

          {/* Impact Flash / Chromatic Aberration Cue */}
          {activeImpact && activeImpact.style !== 'none' && (
            <div
              aria-hidden="true"
              className={`absolute inset-0 z-30 pointer-events-none ${
                activeImpact.style === 'flash'
                  ? 'bg-white/35'
                  : 'ring-4 ring-inset ring-rose-500/60 bg-cyan-400/10'
              }`}
            />
          )}

          {/* Gold Word-Pop Karaoke Captions */}
          {project.storyboard.meta.captions_mode !== 'off' && activeCaption && (
            <div className="absolute inset-x-3 bottom-3 z-30 flex justify-center pointer-events-none">
              <div className="px-3 py-1.5 rounded-md bg-slate-950/85 border border-white/15 text-center shadow-lg max-w-[94%]">
                <p className="font-display text-xs sm:text-sm font-bold leading-snug tracking-tight">
                  {activeCaption.words.map((word, wi) => {
                    const isSpoken =
                      project.storyboard.meta.captions_mode === 'karaoke' &&
                      currentTime >= word.start &&
                      currentTime <= word.end + 0.06;
                    return (
                      <span
                        key={`${word.w}-${wi}`}
                        className={`inline-block mx-0.5 transition-transform duration-75 ${
                          isSpoken
                            ? 'text-amber-300 scale-110'
                            : 'text-white'
                        }`}
                      >
                        {word.w}
                      </span>
                    );
                  })}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Scrubber Controls */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => jumpShot(-1)}
            aria-label="Previous shot"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              setIsPlaying((p) => !p);
            }}
            aria-label={isPlaying ? 'Pause stage preview' : 'Play stage preview'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Play
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => jumpShot(1)}
            aria-label="Next shot"
            className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="flex-1 px-1">
            <label htmlFor="stage-playhead-scrubber" className="sr-only">
              Stage timeline playhead
            </label>
            <input
              id="stage-playhead-scrubber"
              type="range"
              min={0}
              max={duration}
              step={0.05}
              value={Math.min(currentTime, duration)}
              onChange={(e) => {
                const nextT = Number(e.target.value);
                onTimeChange(nextT);
                const sIdx = project.storyboard.shots.findIndex(
                  (s) => nextT >= s.start && nextT < s.end,
                );
                if (sIdx !== -1) onSelectShotIndex(sIdx);
              }}
              className="w-full"
            />
          </div>

          <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
            {currentTime.toFixed(2)}s / {duration.toFixed(1)}s
          </span>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Drag any chibi actor directly on the stage to reposition X/Y, or drag its top-left handle to resize height (450–700 px).
        </p>
      </div>
    </aside>
  );
}
