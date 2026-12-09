import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  SkipForward,
  Trash2,
} from 'lucide-react';
import type { ChibiProject } from '../types/studio';
import { playUiClick } from '../utils/sfx';

interface VisualTimelineProps {
  project: ChibiProject;
  currentTime: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onTimeChange: (t: number) => void;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  onAddShot: () => void;
  onDuplicateShot: () => void;
  onSplitShotAtPlayhead: () => void;
  onReorderShot?: (fromIndex: number, toIndex: number) => void;
  onDeleteShot: () => void;
  onResizeShot: (shotIndex: number, edge: 'start' | 'end', nextTime: number) => void;
  onRemoveSfxCue: (index: number) => void;
  onRemoveImpactCue: (index: number) => void;
  onRemoveShakeCue: (index: number) => void;
  onJumpToInspectorTab?: (tab: 'actors' | 'overlays' | 'camera' | 'audio') => void;
  onSelectCaptionIndex?: (idx: number) => void;
  voWaveform?: number[];
}

const MOOD_COLORS: Record<string, string> = {
  epic_battle: 'bg-red-600/85 text-white border-red-400/50',
  playful_origin: 'bg-amber-500/90 text-slate-950 border-amber-300/70',
  suspense_dark: 'bg-indigo-700/90 text-white border-indigo-400/50',
  triumphant_finale: 'bg-emerald-600/90 text-white border-emerald-400/50',
};

export function VisualTimeline({
  project,
  currentTime,
  isPlaying,
  onTogglePlay,
  onTimeChange,
  selectedShotIndex,
  onSelectShotIndex,
  onAddShot,
  onDuplicateShot,
  onSplitShotAtPlayhead,
  onReorderShot,
  onDeleteShot,
  onResizeShot,
  onRemoveSfxCue,
  onRemoveImpactCue,
  onRemoveShakeCue,
  onJumpToInspectorTab,
  onSelectCaptionIndex,
  voWaveform,
}: VisualTimelineProps) {
  const [zoomScale, setZoomScale] = useState<1 | 1.5 | 2.5>(1);
  const trackContainerRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<
    | { type: 'scrub' }
    | { type: 'trim'; shotIndex: number; edge: 'start' | 'end' }
    | null
  >(null);

  const { storyboard } = project;
  const totalDuration = useMemo(() => {
    const maxShotEnd = storyboard.shots.reduce((m, s) => Math.max(m, s.end), 0);
    return Math.max(5, storyboard.meta.duration || 0, maxShotEnd);
  }, [storyboard.meta.duration, storyboard.shots]);

  const latestRef = useRef({
    currentTime,
    totalDuration,
    shots: storyboard.shots,
    onTimeChange,
    onSelectShotIndex,
    onResizeShot,
  });
  latestRef.current = {
    currentTime,
    totalDuration,
    shots: storyboard.shots,
    onTimeChange,
    onSelectShotIndex,
    onResizeShot,
  };

  const timeFromClientX = (clientX: number): number => {
    const el = trackContainerRef.current;
    const latest = latestRef.current;
    if (!el) return latest.currentTime;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return latest.currentTime;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Number((ratio * latest.totalDuration).toFixed(2));
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const mode = dragModeRef.current;
      if (!mode) return;
      const latest = latestRef.current;
      const t = timeFromClientX(e.clientX);
      if (mode.type === 'scrub') {
        latest.onTimeChange(t);
        const sIdx = latest.shots.findIndex((s) => t >= s.start && t < s.end);
        if (sIdx !== -1) latest.onSelectShotIndex(sIdx);
      } else {
        latest.onResizeShot(mode.shotIndex, mode.edge, t);
      }
    };
    const onUp = () => {
      dragModeRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const rulerTicks = useMemo(() => {
    const step = totalDuration <= 30 ? 2 : totalDuration <= 90 ? 5 : 10;
    const ticks: number[] = [];
    for (let t = 0; t <= totalDuration; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [totalDuration]);

  const activeShot = storyboard.shots[selectedShotIndex];
  const canSplit =
    Boolean(activeShot) &&
    currentTime > activeShot.start + 0.6 &&
    currentTime < activeShot.end - 0.6;

  const jumpShot = (delta: number) => {
    if (storyboard.shots.length === 0) return;
    const nextIdx = Math.max(0, Math.min(storyboard.shots.length - 1, selectedShotIndex + delta));
    playUiClick('soft');
    onSelectShotIndex(nextIdx);
    onTimeChange(storyboard.shots[nextIdx].start + 0.05);
  };

  const playheadPct = Math.max(0, Math.min(100, (currentTime / totalDuration) * 100));

  return (
    <section
      aria-label="Visual Video Timeline"
      className="studio-card rounded-2xl overflow-hidden"
    >
      {/* Top Toolbar */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/85 dark:bg-[#0B1120]/80 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => jumpShot(-1)}
            aria-label="Previous shot"
            className="p-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-xs transition-colors cursor-pointer"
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
            className="p-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <span className="font-mono text-xs tabular-nums px-2.5 py-1 rounded-lg bg-slate-950 text-amber-300 border border-slate-800">
            {currentTime.toFixed(2)}s / {totalDuration.toFixed(1)}s
          </span>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />

          <button
            type="button"
            onClick={onAddShot}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            Shot
          </button>

          <button
            type="button"
            disabled={!canSplit}
            onClick={onSplitShotAtPlayhead}
            title={
              canSplit
                ? 'Split selected shot at current playhead'
                : 'Move playhead inside a shot (>0.6s from edges) to split'
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
            Split
          </button>

          <button
            type="button"
            disabled={!activeShot}
            onClick={onDuplicateShot}
            data-testid="timeline-duplicate-shot-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            Duplicate
          </button>

          {onReorderShot && (
            <div className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden">
              <button
                type="button"
                data-testid="timeline-move-shot-left-btn"
                disabled={selectedShotIndex <= 0}
                onClick={() => {
                  playUiClick('soft');
                  onReorderShot(selectedShotIndex, selectedShotIndex - 1);
                }}
                title="Move selected shot earlier in timeline"
                aria-label="Move shot earlier"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Move</span>
              </button>
              <button
                type="button"
                data-testid="timeline-move-shot-right-btn"
                disabled={selectedShotIndex >= storyboard.shots.length - 1}
                onClick={() => {
                  playUiClick('soft');
                  onReorderShot(selectedShotIndex, selectedShotIndex + 1);
                }}
                title="Move selected shot later in timeline"
                aria-label="Move shot later"
                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold border-l border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <span className="hidden md:inline">Move</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={storyboard.shots.length <= 1}
            onClick={onDeleteShot}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Delete
          </button>
        </div>

        {/* Zoom Toggle */}
        <div
          role="group"
          aria-label="Timeline zoom"
          className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold"
        >
          {([1, 1.5, 2.5] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => {
                playUiClick('soft');
                setZoomScale(z);
              }}
              className={`px-2 py-1 rounded-[6px] transition-all cursor-pointer ${
                zoomScale === z
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {z === 1 ? 'Fit' : `${z}×`}
            </button>
          ))}
        </div>
      </div>

      {/* Multi-Track Timeline Canvas */}
      <div className="flex overflow-hidden">
        {/* Left Sticky Track Labels */}
        <div className="w-28 sm:w-32 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 divide-y divide-slate-200 dark:divide-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-400 select-none">
          <div className="h-7 px-3 flex items-center text-[10px] uppercase tracking-wider text-slate-400">
            Timecode
          </div>
          <div className="h-14 px-3 flex items-center text-slate-800 dark:text-slate-200">
            Shots
          </div>
          <div className="h-9 px-3 flex items-center">
            Cast & Props
          </div>
          <div className="h-9 px-3 flex items-center">
            Captions / VO
          </div>
          <div className="h-10 px-3 flex items-center">
            Music & FX
          </div>
        </div>

        {/* Right Scrollable Track Area */}
        <div className="flex-1 overflow-x-auto bg-slate-100/60 dark:bg-slate-950/35">
          <div
            ref={trackContainerRef}
            className="relative min-w-full select-none"
            style={{ width: `${zoomScale * 100}%` }}
          >
            {/* Interactive Time Ruler */}
            <div
              onPointerDown={(e) => {
                dragModeRef.current = { type: 'scrub' };
                const t = timeFromClientX(e.clientX);
                onTimeChange(t);
              }}
              className="h-7 relative border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 cursor-ew-resize"
            >
              {rulerTicks.map((tick) => (
                <div
                  key={tick}
                  className="absolute top-0 bottom-0 border-l border-slate-300 dark:border-slate-700 pl-1 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center pointer-events-none"
                  style={{ left: `${(tick / totalDuration) * 100}%` }}
                >
                  {tick}s
                </div>
              ))}
            </div>

            {/* Track 1: Shots (with thumbnail & edge trim handles) */}
            <div className="h-14 relative border-b border-slate-200 dark:border-slate-800">
              {storyboard.shots.map((shot, idx) => {
                const leftPct = (shot.start / totalDuration) * 100;
                const widthPct = Math.max(1.2, ((shot.end - shot.start) / totalDuration) * 100);
                const isSelected = idx === selectedShotIndex;
                const bgThumb = project.sets[shot.bg]?.dataUrl;

                return (
                  <div
                    key={idx}
                    onClick={() => {
                      playUiClick('soft');
                      onSelectShotIndex(idx);
                      onTimeChange(shot.start + 0.05);
                      onJumpToInspectorTab?.('camera');
                    }}
                    className={`absolute top-1.5 bottom-1.5 rounded-md overflow-hidden border transition-shadow cursor-pointer flex items-center ${
                      isSelected
                        ? 'border-amber-500 ring-2 ring-amber-400/50 z-10 shadow-sm'
                        : 'border-slate-300 dark:border-slate-700 hover:border-amber-400/70'
                    }`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    {bgThumb ? (
                      <img
                        src={bgThumb}
                        alt=""
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-cover opacity-40 dark:opacity-35 pointer-events-none"
                      />
                    ) : (
                      <div className="absolute inset-0 bg-slate-200 dark:bg-slate-800" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-slate-950/75 via-slate-950/55 to-slate-950/40 pointer-events-none" />

                    {/* Left Trim Handle */}
                    <div
                      title="Drag to trim shot start"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectShotIndex(idx);
                        dragModeRef.current = { type: 'trim', shotIndex: idx, edge: 'start' };
                      }}
                      className="relative z-10 w-2 h-full bg-white/20 hover:bg-amber-400 cursor-ew-resize shrink-0"
                    />

                    <div className="relative z-10 px-1.5 min-w-0 flex-1 text-white">
                      <div className="flex items-center justify-between gap-1 text-[10px] font-bold truncate">
                        <span>S{idx + 1} · {shot.location_tag || shot.bg}</span>
                        <span className="font-mono opacity-80 shrink-0">
                          {(shot.end - shot.start).toFixed(1)}s
                        </span>
                      </div>
                      <div className="text-[9px] text-amber-200/90 truncate">
                        {shot.camera.preset ? shot.camera.preset.replace('_', ' ') : `zoom ${shot.camera.zoom[0].toFixed(2)}→${shot.camera.zoom[1].toFixed(2)}`}
                      </div>
                    </div>

                    {/* Right Trim Handle */}
                    <div
                      title="Drag to trim shot end"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onSelectShotIndex(idx);
                        dragModeRef.current = { type: 'trim', shotIndex: idx, edge: 'end' };
                      }}
                      className="relative z-10 w-2 h-full bg-white/20 hover:bg-amber-400 cursor-ew-resize shrink-0"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: Cast & Props */}
            <div className="h-9 relative border-b border-slate-200 dark:border-slate-800">
              {storyboard.shots.map((shot, idx) => {
                const leftPct = (shot.start / totalDuration) * 100;
                const widthPct = Math.max(1.2, ((shot.end - shot.start) / totalDuration) * 100);
                const bubbleCount = (shot.overlays || []).filter((o) => o.type === 'speech_bubble').length;
                const assetCount = (shot.overlays || []).filter(
                  (o) => o.type === 'prop_sticker' || o.type === 'graphic_asset',
                ).length;
                const otherOvCount = (shot.overlays || []).length - bubbleCount - assetCount;

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onSelectShotIndex(idx);
                      onTimeChange(shot.start + 0.05);
                      onJumpToInspectorTab?.(
                        bubbleCount + assetCount + otherOvCount > 0 ? 'overlays' : 'actors',
                      );
                    }}
                    className={`absolute top-1 bottom-1 px-1.5 rounded border text-left text-[10px] truncate cursor-pointer transition-colors ${
                      idx === selectedShotIndex
                        ? 'border-sky-400 bg-sky-500/20 text-sky-900 dark:text-sky-200'
                        : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 text-slate-700 dark:text-slate-300 hover:border-sky-400'
                    }`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    <span className="font-semibold">👤{shot.actors.length}</span>
                    {bubbleCount > 0 && <span className="ml-1">💬{bubbleCount}</span>}
                    {assetCount > 0 && <span className="ml-1">✨{assetCount}</span>}
                    {otherOvCount > 0 && <span className="ml-1">⚡{otherOvCount}</span>}
                  </button>
                );
              })}
            </div>

            {/* Track 3: Captions / VO (+ optional audio waveform backdrop) */}
            <div className="h-9 relative border-b border-slate-200 dark:border-slate-800 overflow-hidden">
              {voWaveform && voWaveform.length > 0 && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center gap-px px-0.5 opacity-30 pointer-events-none"
                >
                  {voWaveform.map((peak, i) => (
                    <span
                      key={i}
                      className="flex-1 bg-emerald-500 rounded-full"
                      style={{ height: `${Math.max(12, Math.round(peak * 95))}%` }}
                    />
                  ))}
                </div>
              )}
              {storyboard.captions.map((cap, idx) => {
                const leftPct = (cap.start / totalDuration) * 100;
                const widthPct = Math.max(0.8, ((cap.end - cap.start) / totalDuration) * 100);
                const isActive = currentTime >= cap.start && currentTime <= cap.end;
                return (
                  <button
                    key={idx}
                    type="button"
                    title={`${cap.text} (click to seek & quick-edit)`}
                    onClick={() => {
                      playUiClick('soft');
                      onTimeChange(cap.start + 0.02);
                      onSelectCaptionIndex?.(idx);
                    }}
                    className={`absolute top-1 bottom-1 px-1.5 rounded border text-[10px] text-left truncate cursor-pointer ${
                      isActive
                        ? 'border-amber-400 bg-amber-400/25 text-amber-950 dark:text-amber-200 font-semibold'
                        : 'border-slate-300/80 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/70 text-slate-600 dark:text-slate-400 hover:border-amber-400'
                    }`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    {cap.text}
                  </button>
                );
              })}
            </div>

            {/* Track 4: Music Mood Acts + SFX / Impact / Shake Markers */}
            <div className="h-10 relative">
              {storyboard.audio_acts.map((act, idx) => {
                const leftPct = (act.start / totalDuration) * 100;
                const widthPct = Math.max(1.5, ((act.end - act.start) / totalDuration) * 100);
                return (
                  <div
                    key={`act-${idx}`}
                    onClick={() => {
                      onTimeChange(act.start + 0.05);
                      onJumpToInspectorTab?.('audio');
                    }}
                    className={`absolute top-1.5 bottom-1.5 px-2 rounded border text-[10px] font-semibold flex items-center truncate cursor-pointer ${
                      MOOD_COLORS[act.mood] || 'bg-slate-700 text-white border-slate-500'
                    }`}
                    style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                  >
                    ♪ {act.mood.replace('_', ' ')}
                  </div>
                );
              })}

              {storyboard.sfx.map((cue, idx) => (
                <button
                  key={`sfx-${idx}`}
                  type="button"
                  title={`SFX: ${cue.type} @ ${cue.t.toFixed(1)}s (click to remove)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveSfxCue(idx);
                  }}
                  className="absolute top-0.5 -translate-x-1/2 z-10 px-1 rounded bg-emerald-500 text-slate-950 text-[9px] font-mono font-bold shadow cursor-pointer hover:bg-rose-500 hover:text-white"
                  style={{ left: `${(cue.t / totalDuration) * 100}%` }}
                >
                  🔊
                </button>
              ))}

              {storyboard.impacts
                .map((imp, origIdx) => ({ imp, origIdx }))
                .filter(({ imp }) => imp.style !== 'none')
                .map(({ imp, origIdx }) => (
                  <button
                    key={`imp-${origIdx}`}
                    type="button"
                    title={`Impact: ${imp.style} @ ${imp.t.toFixed(1)}s (click to remove)`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveImpactCue(origIdx);
                    }}
                    className="absolute bottom-0.5 -translate-x-1/2 z-10 px-1 rounded bg-amber-300 text-slate-950 text-[9px] font-bold shadow cursor-pointer hover:bg-rose-500 hover:text-white"
                    style={{ left: `${(imp.t / totalDuration) * 100}%` }}
                  >
                    ⚡
                  </button>
                ))}

              {storyboard.shakes.map((sh, idx) => (
                <button
                  key={`shk-${idx}`}
                  type="button"
                  title={`Camera Shake @ ${sh.t.toFixed(1)}s (click to remove)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onRemoveShakeCue(idx);
                  }}
                  className="absolute bottom-0.5 -translate-x-1/2 z-10 px-1 rounded bg-rose-500 text-white text-[9px] font-bold shadow cursor-pointer hover:bg-rose-700"
                  style={{ left: `${(sh.t / totalDuration) * 100}%` }}
                >
                  💥
                </button>
              ))}
            </div>

            {/* Playhead Needle across Ruler + All 4 Tracks */}
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 z-30 pointer-events-none"
              style={{ left: `${playheadPct}%` }}
            >
              <div className="w-3 h-3 -ml-1.5 bg-amber-500 rotate-45 rounded-xs shadow" />
              <div className="w-0.5 h-full -ml-[1px] bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.7)]" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
