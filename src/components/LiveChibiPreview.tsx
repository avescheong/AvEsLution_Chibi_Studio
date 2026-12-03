import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FlipHorizontal,
  Maximize2,
  MessageCircle,
  Mic,
  Monitor,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  ChibiProject,
  GraphicAssetOverlay,
  PropStickerOverlay,
  ShotOverlay,
  SpeechBubbleOverlay,
  StageActor,
  StoryboardShot,
} from '../types/studio';
import { computeActorTransitionState } from '../utils/actorTransitions';
import { computeOverlayResizePatch } from '../utils/stageOverlays';
import { auditionStudioSfx, playUiClick } from '../utils/sfx';
import { ComicSpeechBubble } from './ComicSpeechBubble';
import { ComicStickerGraphic } from '../data/comicProps';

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
  editorMode?: boolean;
  readOnly?: boolean;
  showSafeGuide?: boolean;
  selectedOverlayIndex?: number | null;
  onSelectOverlayIndex?: (idx: number | null) => void;
  onUpdateOverlay?: (
    shotIndex: number,
    overlayIndex: number,
    patch: Partial<ShotOverlay>,
  ) => void;
  onRemoveOverlay?: (shotIndex: number, overlayIndex: number) => void;
  onRemoveActor?: (shotIndex: number, actorIndex: number) => void;
  onQuickAddBubbleForActor?: (shotIndex: number, actor: StageActor) => void;
  onOpenStageEditor?: () => void;
  onUploadVoiceoverFile?: (file: File) => void;
  onClearVoiceover?: () => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
}

function easeProgress(u: number, ease?: 'linear' | 'ease_out' | 'ease_in_out'): number {
  const c = Math.max(0, Math.min(1, u));
  if (ease === 'ease_out') return 1 - Math.pow(1 - c, 3);
  if (ease === 'ease_in_out') {
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }
  return c;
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
  editorMode = false,
  readOnly = false,
  showSafeGuide = false,
  selectedOverlayIndex = null,
  onSelectOverlayIndex,
  onUpdateOverlay,
  onRemoveOverlay,
  onRemoveActor,
  onQuickAddBubbleForActor,
  onOpenStageEditor,
  onUploadVoiceoverFile,
  onClearVoiceover,
  isPlaying: controlledIsPlaying,
  onTogglePlay,
}: LiveChibiPreviewProps) {
  const [localIsPlaying, setLocalIsPlaying] = useState(false);
  const isPlaying = controlledIsPlaying !== undefined ? controlledIsPlaying : localIsPlaying;

  const togglePlay = () => {
    playUiClick('soft');
    if (onTogglePlay) {
      onTogglePlay();
    } else {
      setLocalIsPlaying((p) => !p);
    }
  };

  const [previewAspect, setPreviewAspect] = useState<'16:9' | '9:16'>(
    project.format.aspectRatio === '9:16' ? '9:16' : '16:9',
  );
  const [animTick, setAnimTick] = useState(0);
  const [voMuted, setVoMuted] = useState(false);
  const [liveSfxEnabled, setLiveSfxEnabled] = useState(true);

  const [editingBubbleIdx, setEditingBubbleIdx] = useState<number | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const voAudioRef = useRef<HTMLAudioElement | null>(null);
  const voFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastTimeRef = useRef<number>(currentTime);
  const currentTimeRef = useRef<number>(currentTime);
  const onTimeChangeRef = useRef(onTimeChange);
  currentTimeRef.current = currentTime;
  onTimeChangeRef.current = onTimeChange;

  const dragRef = useRef<
    | {
        type: 'move-actor' | 'resize-actor';
        shotIndex: number;
        actorIndex: number;
        startClientX: number;
        startClientY: number;
        origX: number;
        origY: number;
        origHeight: number;
      }
    | {
        type: 'move-overlay';
        shotIndex: number;
        overlayIndex: number;
        startClientX: number;
        startClientY: number;
        origX: number;
        origY: number;
      }
    | {
        type: 'resize-overlay';
        shotIndex: number;
        overlayIndex: number;
        overlay: ShotOverlay;
        startClientX: number;
        startClientY: number;
        origSizeOrScale: number;
      }
    | null
  >(null);

  const activeVoUrl = useMemo(
    () =>
      project.vo.masterAudioDataUrl ||
      project.vo.segments.find((s) => Boolean(s.audioDataUrl))?.audioDataUrl ||
      null,
    [project.vo.masterAudioDataUrl, project.vo.segments],
  );
  const activeVoName = useMemo(
    () =>
      project.vo.masterAudioFileName ||
      project.vo.segments.find((s) => Boolean(s.audioFileName))?.audioFileName ||
      'Voiceover Audio',
    [project.vo.masterAudioFileName, project.vo.segments],
  );

  const duration = Math.max(
    1,
    project.storyboard.meta.duration || 60,
    project.vo.masterDurationSec || 0,
  );

  // Sync aspect button when user explicitly switches format to 9:16 or 16:9
  useEffect(() => {
    if (project.format.aspectRatio === '9:16') setPreviewAspect('9:16');
    else if (project.format.aspectRatio === '16:9') setPreviewAspect('16:9');
  }, [project.format.aspectRatio]);

  const durationRef = useRef<number>(duration);
  durationRef.current = duration;

  // Keep <audio> element synced with play/pause, mute, and explicit timeline scrubs
  useEffect(() => {
    const audio = voAudioRef.current;
    if (!audio) return;
    audio.muted = voMuted;

    if (!activeVoUrl) {
      audio.pause();
      return;
    }

    const t = currentTimeRef.current;
    if (isPlaying) {
      if (Number.isFinite(audio.duration) && audio.duration > 0 && t < audio.duration - 0.1) {
        if (Math.abs(audio.currentTime - t) > 0.45) {
          audio.currentTime = t;
        }
        if (audio.paused) {
          audio.play().catch(() => {});
        }
      } else if (!Number.isFinite(audio.duration)) {
        if (audio.paused) audio.play().catch(() => {});
      }
    } else {
      if (!audio.paused) audio.pause();
      if (
        Number.isFinite(audio.duration) &&
        audio.duration > 0 &&
        Math.abs(audio.currentTime - t) > 0.2
      ) {
        audio.currentTime = Math.min(t, Math.max(0, audio.duration - 0.05));
      }
    }
  }, [isPlaying, activeVoUrl, voMuted]);

  // Sync <audio> seek when user scrubs while paused or jumps significantly during playback
  useEffect(() => {
    const audio = voAudioRef.current;
    if (!audio || !activeVoUrl || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const driftThreshold = isPlaying ? 0.55 : 0.15;
    if (Math.abs(audio.currentTime - currentTime) > driftThreshold) {
      audio.currentTime = Math.min(currentTime, Math.max(0, audio.duration - 0.05));
    }
  }, [currentTime, activeVoUrl, isPlaying]);

  // Playback loop (mounts once per play session using refs for zero RAF churn and zero-drift sync)
  useEffect(() => {
    if (!isPlaying) return;
    let last = performance.now();
    let rafId = 0;

    const step = (now: number) => {
      const dt = (now - last) / 1000;
      const minInterval = activeVoUrl ? 0.016 : 0.04;
      if (dt >= minInterval) {
        last = now;
        setAnimTick((t) => t + dt);

        const audio = voAudioRef.current;
        const dur = durationRef.current;
        if (
          activeVoUrl &&
          audio &&
          !audio.paused &&
          !audio.ended &&
          Number.isFinite(audio.currentTime)
        ) {
          const audioT = Number(audio.currentTime.toFixed(3));
          if (audioT >= dur) {
            audio.currentTime = 0;
            currentTimeRef.current = 0;
            onTimeChangeRef.current(0);
          } else {
            currentTimeRef.current = audioT;
            onTimeChangeRef.current(audioT);
          }
        } else {
          const baseT = currentTimeRef.current;
          const nextT = baseT + dt >= dur ? 0 : Number((baseT + dt).toFixed(3));
          currentTimeRef.current = nextT;
          onTimeChangeRef.current(nextT);
        }
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, activeVoUrl]);

  // Trigger SFX cues during playback when crossing cue.t
  useEffect(() => {
    const prevT = lastTimeRef.current;
    if (isPlaying && liveSfxEnabled && currentTime > prevT && currentTime - prevT < 0.5) {
      for (const cue of project.storyboard.sfx) {
        if (cue.t > prevT && cue.t <= currentTime) {
          auditionStudioSfx(cue.type, Math.min(1, cue.gain || 0.72));
        }
      }
    }
    lastTimeRef.current = currentTime;
  }, [currentTime, isPlaying, liveSfxEnabled, project.storyboard.sfx]);

  // Determine active shot from currentTime
  const activeShotIndex = useMemo(() => {
    const idx = project.storyboard.shots.findIndex(
      (s) => currentTime >= s.start && currentTime < s.end,
    );
    if (idx !== -1) return idx;
    return Math.min(selectedShotIndex, Math.max(0, project.storyboard.shots.length - 1));
  }, [project.storyboard.shots, currentTime, selectedShotIndex]);

  const activeShot: StoryboardShot | undefined = project.storyboard.shots[activeShotIndex];
  const shotTiming = useMemo(() => {
    if (!activeShot) return { shotT: 0, prog: 0 };
    const span = Math.max(0.1, activeShot.end - activeShot.start);
    const shotT = Math.max(0, currentTime - activeShot.start);
    const prog = Math.max(0, Math.min(1, shotT / span));
    return { shotT, prog };
  }, [activeShot, currentTime]);

  const activeCaption = useMemo(() => {
    const exact = project.storyboard.captions.find(
      (c) => currentTime >= c.start && currentTime < c.end,
    );
    if (exact) return exact;
    return project.storyboard.captions.find(
      (c) => currentTime >= c.start && currentTime <= c.end + 0.06,
    );
  }, [project.storyboard.captions, currentTime]);

  const activeImpact = useMemo(() => {
    return project.storyboard.impacts.find((imp) => Math.abs(currentTime - imp.t) <= 0.18);
  }, [project.storyboard.impacts, currentTime]);

  const activeShake = useMemo(() => {
    return project.storyboard.shakes.find((sh) => Math.abs(currentTime - sh.t) <= 0.22);
  }, [project.storyboard.shakes, currentTime]);

  const cameraTransform = useMemo(() => {
    if (!activeShot) return { zoom: 1, panX: 0, panY: 0 };
    const eased = easeProgress(shotTiming.prog, activeShot.camera?.ease);
    const [z0, z1] = activeShot.camera?.zoom ?? [1, 1.08];
    const [px0, px1] = activeShot.camera?.pan_x ?? [0, 0];
    const [py0, py1] = activeShot.camera?.pan_y ?? [0, 0];

    let zoom = z0 + (z1 - z0) * eased;
    let panX = px0 + (px1 - px0) * eased;
    const panY = py0 + (py1 - py0) * eased;

    if (activeShot.transition && activeShot.transition !== 'cut' && shotTiming.shotT < 0.16) {
      const rem = 1 - shotTiming.shotT / 0.16;
      if (activeShot.transition === 'zoom_punch') {
        zoom += 0.08 * rem;
      } else if (activeShot.transition === 'whip_right') {
        panX -= 110 * rem;
      } else {
        panX += 110 * rem;
      }
    }

    return { zoom, panX, panY };
  }, [activeShot, shotTiming]);

  const entryBlurPx =
    activeShot?.transition &&
    activeShot.transition !== 'cut' &&
    activeShot.transition !== 'zoom_punch' &&
    shotTiming.shotT < 0.14
      ? Number((2.5 * (1 - shotTiming.shotT / 0.14)).toFixed(2))
      : 0;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      const stage = stageRef.current;
      if (!drag || !stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxStage = ((e.clientX - drag.startClientX) / rect.width) * 1920;
      const dyStage = ((e.clientY - drag.startClientY) / rect.height) * 1080;

      if (drag.type === 'move-actor') {
        const nextX = Math.round(Math.max(80, Math.min(1840, drag.origX + dxStage)));
        const nextY = Math.round(Math.max(300, Math.min(1060, drag.origY + dyStage)));
        onUpdateActor(drag.shotIndex, drag.actorIndex, { x: nextX, y: nextY });
      } else if (drag.type === 'resize-actor') {
        const nextH = Math.round(Math.max(250, Math.min(800, drag.origHeight - dyStage)));
        onUpdateActor(drag.shotIndex, drag.actorIndex, { height: nextH });
      } else if (drag.type === 'move-overlay' && onUpdateOverlay) {
        const nextX = Math.round(Math.max(80, Math.min(1840, drag.origX + dxStage)));
        const nextY = Math.round(Math.max(60, Math.min(1000, drag.origY + dyStage)));
        onUpdateOverlay(drag.shotIndex, drag.overlayIndex, { x: nextX, y: nextY });
      } else if (drag.type === 'resize-overlay' && onUpdateOverlay) {
        const patch = computeOverlayResizePatch(
          drag.overlay,
          drag.origSizeOrScale,
          dxStage,
          dyStage,
        );
        if (patch) {
          onUpdateOverlay(drag.shotIndex, drag.overlayIndex, patch);
        }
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
  }, [onUpdateActor, onUpdateOverlay]);

  const bgAsset = activeShot ? project.sets[activeShot.bg] : undefined;

  const jumpShot = (delta: number) => {
    if (project.storyboard.shots.length === 0) return;
    const nextIdx = Math.max(
      0,
      Math.min(project.storyboard.shots.length - 1, activeShotIndex + delta),
    );
    playUiClick('soft');
    onSelectShotIndex(nextIdx);
    onSelectOverlayIndex?.(null);
    onTimeChange(project.storyboard.shots[nextIdx].start + 0.05);
  };

  const getMotionOffset = (actor: StageActor) => {
    const motion = actor.motion;
    const t = isPlaying ? animTick : currentTime;
    const lipBob =
      actor.lipsync && isPlaying && Boolean(activeVoUrl)
        ? ` translateY(${Math.round(-Math.abs(Math.sin(t * 14)) * 4)}px) scaleY(${(1 + Math.abs(Math.sin(t * 14)) * 0.032).toFixed(3)})`
        : '';

    if (motion === 'none') return lipBob.trim();
    if (motion === 'hop') return `translateY(${Math.round(-Math.abs(Math.sin(t * 7)) * 18)}px)${lipBob}`;
    if (motion === 'bounce') return `translateY(${Math.round(Math.sin(t * 5) * 10)}px)${lipBob}`;
    if (motion === 'float') return `translateY(${Math.round(Math.sin(t * 2.4) * 12)}px)${lipBob}`;
    if (motion === 'shiver') return `translateX(${Math.round(Math.sin(t * 32) * 5)}px)${lipBob}`;
    if (motion === 'leap') {
      const arc = Math.sin(shotTiming.prog * Math.PI);
      const tilt = arc * (actor.flip_x ? -8 : 8);
      return `translateY(${Math.round(-arc * 54)}px) rotate(${tilt.toFixed(1)}deg)${lipBob}`;
    }
    if (motion === 'walk_in_left') {
      const slide = (1 - Math.min(1, shotTiming.prog * 2.2)) * -140;
      const stepY = -Math.abs(Math.sin(t * 9)) * 8;
      return `translateX(${Math.round(slide)}px) translateY(${Math.round(stepY)}px)${lipBob}`;
    }
    if (motion === 'walk_in_right') {
      const slide = (1 - Math.min(1, shotTiming.prog * 2.2)) * 140;
      const stepY = -Math.abs(Math.sin(t * 9)) * 8;
      return `translateX(${Math.round(slide)}px) translateY(${Math.round(stepY)}px)${lipBob}`;
    }
    if (motion === 'sway') {
      return `rotate(${(Math.sin(t * 3) * 5).toFixed(1)}deg)${lipBob}`;
    }
    return `scaleY(${(1 + Math.sin(t * 3) * 0.018).toFixed(3)})${lipBob}`;
  };

  const emoteGlyph = (emote?: StageActor['emote']) => {
    if (emote === 'anger') return { text: '💢', bg: 'bg-red-600/95 text-white' };
    if (emote === 'sweat') return { text: '💧', bg: 'bg-sky-500/95 text-white' };
    if (emote === 'sparkle') return { text: '✦', bg: 'bg-amber-400/95 text-slate-950' };
    if (emote === 'shock') return { text: '⚡', bg: 'bg-yellow-400/95 text-slate-950' };
    if (emote === 'question') return { text: '❓', bg: 'bg-indigo-600/95 text-white' };
    if (emote === 'heart') return { text: '❤️', bg: 'bg-rose-500/95 text-white' };
    return null;
  };

  const getAnimTransform = (
    anim?: PropStickerOverlay['animation'] | GraphicAssetOverlay['animation'],
  ) => {
    const t = isPlaying ? animTick : currentTime;
    if (anim === 'pop') {
      const p = Math.min(1, shotTiming.shotT / 0.25);
      const sc = p < 0.7 ? 0.5 + (p / 0.7) * 0.68 : 1.18 - ((p - 0.7) / 0.3) * 0.18;
      return `scale(${sc.toFixed(3)})`;
    }
    if (anim === 'float') return `translateY(${Math.round(Math.sin(t * 3) * 8)}px)`;
    if (anim === 'pulse') return `scale(${(1 + Math.sin(t * 5) * 0.1).toFixed(3)})`;
    if (anim === 'spin') return `rotate(${Math.round((t * 90) % 360)}deg)`;
    if (anim === 'shake') return `rotate(${(Math.sin(t * 28) * 7).toFixed(1)}deg)`;
    return '';
  };

  const activeAudioAct = project.storyboard.audio_acts.find(
    (a) => currentTime >= a.start && currentTime <= a.end,
  );

  const selectedActor = activeShot?.actors[selectedActorIndex] ?? activeShot?.actors[0];
  const resolvedActorIdx = activeShot?.actors[selectedActorIndex] ? selectedActorIndex : 0;

  return (
    <aside
      aria-label="Live Chibi Stage Preview"
      className="studio-card rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Hidden synced Voiceover <audio> element */}
      {activeVoUrl && (
        <audio
          ref={voAudioRef}
          src={activeVoUrl}
          preload="auto"
          onEnded={() => {
            if (isPlaying) {
              if (onTogglePlay) onTogglePlay();
              else setLocalIsPlaying(false);
            }
          }}
        />
      )}

      {onUploadVoiceoverFile && (
        <input
          ref={voFileInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.m4a,.ogg"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadVoiceoverFile(f);
            e.target.value = '';
          }}
        />
      )}

      {/* Preview Header */}
      <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#0F1626]">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-bold tracking-[-0.01em] text-slate-950 dark:text-slate-50 truncate">
            {editorMode
              ? 'Live Stage Canvas'
              : readOnly
                ? 'Final Video Monitor'
                : 'Live Stage Monitor'}
          </h2>
          <p className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
            Shot {activeShotIndex + 1}/{Math.max(1, project.storyboard.shots.length)} ·{' '}
            {activeShot?.location_tag || activeShot?.bg || 'Stage'} ·{' '}
            {activeAudioAct?.mood.replace(/_/g, ' ') || project.storyboard.meta.music_mood.replace(/_/g, ' ')}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* VO Status / Quick Load Pill */}
          {activeVoUrl ? (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200/90 dark:border-emerald-800/60 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
              <Mic className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="max-w-[115px] truncate">{activeVoName}</span>
              <span aria-hidden="true" className="w-px h-3 bg-emerald-300/70 dark:bg-emerald-700/60" />
              <button
                type="button"
                onClick={() => setVoMuted((m) => !m)}
                title={voMuted ? 'Unmute Voiceover' : 'Mute Voiceover'}
                className="p-0.5 rounded hover:bg-emerald-200/60 dark:hover:bg-emerald-800/60 cursor-pointer"
              >
                {voMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              </button>
              {onUploadVoiceoverFile && (
                <button
                  type="button"
                  onClick={() => voFileInputRef.current?.click()}
                  title="Replace Voiceover"
                  className="p-0.5 rounded hover:bg-emerald-200/60 dark:hover:bg-emerald-800/60 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                </button>
              )}
              {onClearVoiceover && (
                <button
                  type="button"
                  onClick={onClearVoiceover}
                  title="Clear Voiceover"
                  className="p-0.5 rounded hover:bg-rose-100 dark:hover:bg-rose-900/50 hover:text-rose-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          ) : (
            onUploadVoiceoverFile && (
              <button
                type="button"
                onClick={() => voFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                <Mic className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Load VO
              </button>
            )
          )}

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
      </div>

      {/* Stage Viewport */}
      <div className="p-3 sm:p-3.5 bg-[#090D16] flex items-center justify-center">
        <div
          ref={stageRef}
          data-testid="live-chibi-stage"
          onPointerDown={() => onSelectOverlayIndex?.(null)}
          className={`relative overflow-hidden rounded-xl select-none bg-slate-950 ring-1 ring-white/15 shadow-[0_8px_28px_rgba(0,0,0,0.45)] ${
            previewAspect === '16:9'
              ? 'w-full aspect-video'
              : editorMode
                ? 'w-[300px] aspect-[9/16]'
                : 'w-[240px] aspect-[9/16]'
          }`}
          style={{
            containerType: 'inline-size',
            transform: activeShake
              ? `translate(${Math.sin(currentTime * 90) * 4}px, ${Math.cos(currentTime * 110) * 3}px)`
              : undefined,
          }}
        >
          {/* Blurred Set Backdrop with Camera Zoom + Pan */}
          {bgAsset?.dataUrl ? (
            <img
              src={bgAsset.dataUrl}
              alt={bgAsset.name}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-100"
              style={{
                transform: `translate(${((cameraTransform.panX / 1920) * 100).toFixed(2)}%, ${((cameraTransform.panY / 1080) * 100).toFixed(2)}%) scale(${cameraTransform.zoom.toFixed(3)})`,
                filter: `blur(${(1.5 + entryBlurPx).toFixed(2)}px) saturate(1.06)`,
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

          {/* 9:16 Center Safe Crop Guide */}
          {showSafeGuide && previewAspect === '16:9' && (
            <div
              aria-hidden="true"
              className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[31.64%] border-x-2 border-dashed border-cyan-400/70 bg-cyan-400/5 pointer-events-none z-25"
            >
              <span className="absolute top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-cyan-500/90 text-slate-950 text-[9px] font-mono font-bold whitespace-nowrap">
                9:16 SAFE
              </span>
            </div>
          )}

          {/* 3-Plane Foreground Parallax Atmosphere */}
          {activeShot?.fg_parallax && activeShot.fg_parallax !== 'none' && (
            <div aria-hidden="true" className="absolute inset-0 pointer-events-none overflow-hidden">
              {activeShot.fg_parallax === 'speedlines' ? (
                <div className="absolute inset-0">
                  {Array.from({ length: 16 }).map((_, i) => {
                    const deg = i * 22.5 + ((isPlaying ? animTick : currentTime) * 45) % 22.5;
                    return (
                      <span
                        key={i}
                        className="absolute left-1/2 top-1/2 w-[65%] h-0.5 origin-left bg-gradient-to-r from-transparent via-white/25 to-white/75"
                        style={{ transform: `rotate(${deg}deg)` }}
                      />
                    );
                  })}
                </div>
              ) : (
                [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
                  const t = isPlaying ? animTick : currentTime;
                  const mode = activeShot.fg_parallax;
                  const px = ((i * 17 + t * (mode === 'embers' || mode === 'petals' ? 9 : 4)) % 100 + 100) % 100;
                  const py =
                    mode === 'embers' || mode === 'bubbles'
                      ? ((i * 21 - t * 14) % 100 + 100) % 100
                      : ((i * 23 + t * 8) % 100 + 100) % 100;
                  const color =
                    mode === 'embers' || mode === 'sparks'
                      ? 'bg-amber-400/80'
                      : mode === 'clouds'
                        ? 'bg-white/30'
                        : mode === 'petals'
                          ? 'bg-pink-300/80'
                          : mode === 'bubbles'
                            ? 'border border-cyan-200/80 bg-cyan-100/20'
                            : mode === 'sparkles'
                              ? 'bg-yellow-200/90'
                              : 'bg-slate-200/40';
                  const sizeClass =
                    mode === 'clouds'
                      ? 'w-16 h-6 blur-md'
                      : mode === 'petals'
                        ? 'w-2.5 h-1.5 rotate-45'
                        : mode === 'bubbles'
                          ? 'w-3 h-3'
                          : 'w-1.5 h-1.5';
                  return (
                    <span
                      key={i}
                      className={`absolute rounded-full ${color} ${sizeClass}`}
                      style={{ left: `${px}%`, top: `${py}%` }}
                    />
                  );
                })
              )}
            </div>
          )}

          {/* Location Tag (Top-Left Documentary Stamp) */}
          {activeShot?.location_tag && (
            <div className="absolute top-2.5 left-2.5 z-10 px-2.5 py-1 rounded bg-slate-950/80 border border-amber-400/40 text-[10px] font-mono font-semibold tracking-wider text-amber-300 pointer-events-none">
              {activeShot.location_tag}
            </div>
          )}

          {/* Shot Overlays: Callouts, SFX Bursts, Speech Bubbles, Prop Stickers, Graphic Assets, Corkboard Pins */}
          {(activeShot?.overlays || []).map((ov, idx) => {
            const isOverlaySelected = selectedOverlayIndex === idx;

            if (ov.type === 'corkboard_pin') {
              const note = project.storyboard.corkboard_notes[ov.note];
              if (!note) return null;
              return (
                <div
                  key={idx}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectOverlayIndex?.(idx);
                  }}
                  className={`absolute top-3 right-3 z-20 px-3 py-2 rounded bg-amber-100 text-slate-900 border border-amber-700/40 shadow-md max-w-[160px] cursor-pointer ${
                    isOverlaySelected ? 'ring-2 ring-amber-400' : ''
                  }`}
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

            const startOverlayDrag = (e: React.PointerEvent) => {
              if (readOnly) return;
              e.stopPropagation();
              onSelectShotIndex(activeShotIndex);
              onSelectOverlayIndex?.(idx);
              if (!onUpdateOverlay) return;
              dragRef.current = {
                type: 'move-overlay',
                shotIndex: activeShotIndex,
                overlayIndex: idx,
                startClientX: e.clientX,
                startClientY: e.clientY,
                origX: ov.x,
                origY: ov.y,
              };
            };

            if (ov.type === 'callout') {
              const colorClass =
                ov.color === 'red'
                  ? 'bg-red-600/95 text-white border-red-300'
                  : ov.color === 'cyan'
                    ? 'bg-cyan-500/95 text-slate-950 border-white'
                    : ov.color === 'emerald'
                      ? 'bg-emerald-600/95 text-white border-emerald-200'
                      : 'bg-amber-400/95 text-slate-950 border-white';
              return (
                <div
                  key={idx}
                  onPointerDown={startOverlayDrag}
                  className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 px-3 py-1 rounded-md border-2 font-display text-[11px] sm:text-xs font-extrabold tracking-wide shadow-md whitespace-nowrap ${
                    onUpdateOverlay ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${colorClass} ${isOverlaySelected ? 'ring-2 ring-amber-300 ring-offset-1 ring-offset-slate-950' : ''}`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                  }}
                >
                  {ov.main}
                  {editorMode && isOverlaySelected && onRemoveOverlay && (
                    <button
                      type="button"
                      aria-label="Remove overlay"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveOverlay(activeShotIndex, idx);
                      }}
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            }

            if (ov.type === 'sfx_burst') {
              const burstColor =
                ov.color === 'red'
                  ? 'bg-red-600 text-amber-200 border-amber-300'
                  : ov.color === 'cyan'
                    ? 'bg-cyan-500 text-slate-950 border-white'
                    : ov.color === 'emerald'
                      ? 'bg-emerald-600 text-white border-emerald-200'
                      : 'bg-amber-400 text-slate-950 border-slate-950';
              return (
                <div
                  key={idx}
                  onPointerDown={startOverlayDrag}
                  className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 -rotate-6 px-2.5 py-1 rounded border-2 font-display text-xs font-extrabold tracking-tight shadow-lg whitespace-nowrap ${
                    onUpdateOverlay ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${burstColor} ${isOverlaySelected ? 'ring-2 ring-amber-300' : ''}`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                  }}
                >
                  {ov.text}
                  {editorMode && isOverlaySelected && onRemoveOverlay && (
                    <button
                      type="button"
                      aria-label="Remove burst"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveOverlay(activeShotIndex, idx);
                      }}
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            }

            if (ov.type === 'graphic_asset') {
              const animTransform = getAnimTransform(ov.animation);
              const widthPct = (ov.size / 1920) * 100;
              return (
                <div
                  key={idx}
                  onPointerDown={startOverlayDrag}
                  className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 ${
                    onUpdateOverlay ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${isOverlaySelected ? 'ring-2 ring-amber-400 rounded-lg bg-slate-950/20' : ''}`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                    width: `${widthPct}%`,
                  }}
                >
                  <img
                    src={ov.src}
                    alt={ov.label}
                    draggable={false}
                    className="w-full h-auto object-contain pointer-events-none drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
                    style={{
                      transform: `${animTransform} rotate(${ov.rotation ?? 0}deg) ${
                        ov.flip_x ? 'scaleX(-1)' : ''
                      }`,
                    }}
                  />
                  {editorMode && isOverlaySelected && onUpdateOverlay && (
                    <button
                      type="button"
                      aria-label={`Resize ${ov.label}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          type: 'resize-overlay',
                          shotIndex: activeShotIndex,
                          overlayIndex: idx,
                          overlay: ov,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origSizeOrScale: ov.size,
                        };
                      }}
                      className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-amber-500 text-slate-950 border border-slate-950 flex items-center justify-center shadow cursor-nwse-resize"
                      title="Drag to resize artwork"
                    >
                      <Maximize2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {editorMode && isOverlaySelected && onRemoveOverlay && (
                    <button
                      type="button"
                      aria-label={`Remove ${ov.label}`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveOverlay(activeShotIndex, idx);
                      }}
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            }

            if (ov.type === 'speech_bubble') {
              const bubbleAnim = getAnimTransform(ov.animation || 'pop');
              const isEditingThis = editorMode && editingBubbleIdx === idx;
              return (
                <div
                  key={idx}
                  data-testid={`stage-bubble-${idx}`}
                  onPointerDown={(e) => {
                    if (isEditingThis) return;
                    startOverlayDrag(e);
                  }}
                  onDoubleClick={(e) => {
                    if (!editorMode || !onUpdateOverlay) return;
                    e.stopPropagation();
                    onSelectOverlayIndex?.(idx);
                    setEditingBubbleIdx(idx);
                  }}
                  className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 max-w-[46%] ${
                    onUpdateOverlay && !isEditingThis ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isOverlaySelected
                      ? 'outline-[1.5px] outline-dashed outline-amber-400/95 outline-offset-[6px] rounded-xl'
                      : ''
                  }`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                    transform: `translate(-50%, -50%) scale(${ov.scale ?? 1}) rotate(${ov.rotation ?? 0}deg) ${bubbleAnim}`,
                  }}
                >
                  <ComicSpeechBubble
                    text={ov.text}
                    style={ov.style}
                    tail={ov.tail}
                    color={ov.color}
                    editing={isEditingThis}
                    onCommitEdit={(nextText) => {
                      setEditingBubbleIdx(null);
                      if (onUpdateOverlay && nextText !== ov.text) {
                        onUpdateOverlay(activeShotIndex, idx, { text: nextText });
                      }
                    }}
                    onCancelEdit={() => setEditingBubbleIdx(null)}
                  />
                  {editorMode && isOverlaySelected && onUpdateOverlay && !isEditingThis && (
                    <button
                      type="button"
                      aria-label="Resize speech bubble"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          type: 'resize-overlay',
                          shotIndex: activeShotIndex,
                          overlayIndex: idx,
                          overlay: ov,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origSizeOrScale: ov.scale ?? 1,
                        };
                      }}
                      className="absolute -bottom-3.5 -right-3.5 w-4 h-4 rounded-full bg-amber-400 text-slate-950 border border-slate-950 flex items-center justify-center shadow cursor-nwse-resize"
                      title="Drag to resize speech bubble"
                    >
                      <Maximize2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {editorMode && isOverlaySelected && onRemoveOverlay && !isEditingThis && (
                    <button
                      type="button"
                      aria-label="Remove speech bubble"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingBubbleIdx(null);
                        onRemoveOverlay(activeShotIndex, idx);
                      }}
                      className="absolute -top-3.5 -right-3.5 w-4 h-4 rounded-full bg-rose-600 text-white border border-white/80 flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            }

            if (ov.type === 'prop_sticker') {
              const stickerAnim = getAnimTransform(ov.animation);
              const widthPct = (ov.size / 1920) * 100;
              return (
                <div
                  key={idx}
                  data-testid={`stage-sticker-${idx}`}
                  onPointerDown={startOverlayDrag}
                  className={`absolute z-25 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center ${
                    onUpdateOverlay ? 'cursor-grab active:cursor-grabbing' : ''
                  } ${
                    isOverlaySelected
                      ? 'outline-[1.5px] outline-dashed outline-amber-400/95 outline-offset-[4px] rounded-xl'
                      : ''
                  }`}
                  style={{
                    left: `${(ov.x / 1920) * 100}%`,
                    top: `${(ov.y / 1080) * 100}%`,
                    width: `${widthPct.toFixed(2)}%`,
                  }}
                >
                  <div
                    className="w-full aspect-square flex items-center justify-center"
                    style={{
                      fontSize: `${((ov.size / 1920) * 86).toFixed(2)}cqw`,
                      transform: `${stickerAnim} rotate(${ov.rotation ?? 0}deg) ${
                        ov.flip_x ? 'scaleX(-1)' : ''
                      }`,
                    }}
                  >
                    <ComicStickerGraphic
                      propId={ov.propId}
                      customSrc={ov.customSrc}
                      icon={ov.icon}
                      badge={ov.badge || 'clean'}
                    />
                  </div>
                  {ov.label && (
                    <span className="mt-0.5 px-1.5 py-0.5 rounded bg-slate-950/85 border border-white/15 text-[9px] font-bold text-white whitespace-nowrap">
                      {ov.label}
                    </span>
                  )}
                  {editorMode && isOverlaySelected && onUpdateOverlay && (
                    <button
                      type="button"
                      aria-label="Resize sticker"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        dragRef.current = {
                          type: 'resize-overlay',
                          shotIndex: activeShotIndex,
                          overlayIndex: idx,
                          overlay: ov,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          origSizeOrScale: ov.size,
                        };
                      }}
                      className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-amber-500 text-slate-950 border border-slate-950 flex items-center justify-center shadow cursor-nwse-resize"
                      title="Drag to resize sticker"
                    >
                      <Maximize2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                  {editorMode && isOverlaySelected && onRemoveOverlay && (
                    <button
                      type="button"
                      aria-label="Remove sticker"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveOverlay(activeShotIndex, idx);
                      }}
                      className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-red-600 text-white flex items-center justify-center shadow cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              );
            }

            return null;
          })}

          {/* Draggable & Resizable RGBA Chibi Actors */}
          {(activeShot?.actors || []).map((actor, actorIdx) => {
            const sprite = project.sprites[actor.id];
            const imgUrl = sprite?.cleanDataUrl || sprite?.rawDataUrl;
            const isSelected = actorIdx === selectedActorIndex && selectedOverlayIndex === null;
            const heightPct = (actor.height / 1080) * 100;
            const leftPct = (actor.x / 1920) * 100;
            const topPct = (actor.y / 1080) * 100;
            const emote = emoteGlyph(actor.emote);
            const shotSpan = activeShot ? Math.max(0.4, activeShot.end - activeShot.start) : 3;
            const fadeState = computeActorTransitionState(actor, shotTiming.shotT, shotSpan);
            const fadeTransform =
              fadeState.translateX !== 0 || fadeState.translateY !== 0 || fadeState.scale !== 1
                ? `translate(${((fadeState.translateX / 1920) * 100).toFixed(2)}%, ${((fadeState.translateY / 1080) * 100).toFixed(2)}%) scale(${fadeState.scale})`
                : '';

            return (
              <div
                key={`${actor.id}-${actorIdx}`}
                data-testid={`stage-actor-${actor.id}`}
                onPointerDown={(e) => {
                  if (readOnly) return;
                  e.stopPropagation();
                  onSelectShotIndex(activeShotIndex);
                  onSelectActorIndex(actorIdx);
                  onSelectOverlayIndex?.(null);
                  dragRef.current = {
                    type: 'move-actor',
                    shotIndex: activeShotIndex,
                    actorIndex: actorIdx,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: actor.x,
                    origY: actor.y,
                    origHeight: actor.height,
                  };
                }}
                className={`absolute z-20 -translate-x-1/2 -translate-y-full group rounded-md ${
                  readOnly
                    ? 'pointer-events-none'
                    : isSelected && (showStageGuides || editorMode)
                      ? 'cursor-grab active:cursor-grabbing ring-2 ring-amber-400/90'
                      : 'cursor-grab active:cursor-grabbing hover:ring-2 hover:ring-amber-400/70'
                }`}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  height: `${heightPct}%`,
                  aspectRatio: '1 / 1',
                  opacity: isSelected && editorMode && fadeState.opacity < 0.25 ? 0.3 : fadeState.opacity,
                }}
              >
                <div
                  className="w-full h-full relative flex items-end justify-center"
                  style={{
                    transform: `${fadeTransform} ${getMotionOffset(actor)} rotate(${actor.rotation ?? 0}deg) ${
                      actor.flip_x ? 'scaleX(-1)' : ''
                    }`.trim(),
                    filter: `${actor.silhouette ? 'brightness(0) contrast(1.25) ' : ''}${
                      actor.glow && actor.glow > 0
                        ? `drop-shadow(0 0 ${Math.round(actor.glow * 14)}px rgba(251, 191, 36, ${actor.glow}))`
                        : 'drop-shadow(0 6px 10px rgba(0,0,0,0.45))'
                    }`,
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

                {/* Floating Quick-Action Toolbar on Selected Actor */}
                {isSelected && (editorMode || showStageGuides) && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="absolute -top-8 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-950/90 border border-amber-400/60 shadow-lg whitespace-nowrap"
                  >
                    <button
                      type="button"
                      title="Flip left / right"
                      aria-label={`Flip ${actor.id} horizontally`}
                      onClick={() => {
                        playUiClick('soft');
                        onUpdateActor(activeShotIndex, actorIdx, { flip_x: !actor.flip_x });
                      }}
                      className="p-1 rounded-full text-slate-200 hover:bg-amber-500 hover:text-slate-950 transition-colors cursor-pointer"
                    >
                      <FlipHorizontal className="w-3 h-3" aria-hidden="true" />
                    </button>
                    {onQuickAddBubbleForActor && (
                      <button
                        type="button"
                        title="Add speech bubble"
                        aria-label={`Add speech bubble for ${actor.id}`}
                        onClick={() => {
                          playUiClick('confirm');
                          onQuickAddBubbleForActor(activeShotIndex, actor);
                        }}
                        className="p-1 rounded-full text-slate-200 hover:bg-amber-500 hover:text-slate-950 transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    {onRemoveActor && (activeShot?.actors.length ?? 0) > 1 && (
                      <button
                        type="button"
                        title="Remove actor from shot"
                        aria-label={`Remove ${actor.id}`}
                        onClick={() => {
                          playUiClick('soft');
                          onRemoveActor(activeShotIndex, actorIdx);
                        }}
                        className="p-1 rounded-full text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}

                {/* Corner Resize Handle */}
                {isSelected && (
                  <button
                    type="button"
                    aria-label={`Resize ${actor.id}`}
                    title="Drag vertically to resize actor height (250–800 px)"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      dragRef.current = {
                        type: 'resize-actor',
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
                      showStageGuides || editorMode ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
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
                <p className="font-display text-xs sm:text-sm font-bold leading-snug tracking-tight flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
                  {activeCaption.words.map((word, wi) => {
                    const isLastWord = wi === activeCaption.words.length - 1;
                    const isSpoken =
                      project.storyboard.meta.captions_mode === 'karaoke' &&
                      currentTime >= word.start &&
                      (isLastWord ? currentTime <= word.end + 0.06 : currentTime < word.end);
                    return (
                      <span
                        key={`${word.w}-${wi}`}
                        className={`inline-block transition-transform duration-75 ${
                          isSpoken ? 'text-amber-300 scale-110' : 'text-white'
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
      <div className="px-4 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0F1626] space-y-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => jumpShot(-1)}
            aria-label="Previous shot"
            className="p-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <SkipBack className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? 'Pause stage preview' : 'Play stage preview'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
            className="p-1.5 rounded-lg border border-slate-200/90 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="flex-1 px-1.5">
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

          <button
            type="button"
            onClick={() => setLiveSfxEnabled((v) => !v)}
            title={liveSfxEnabled ? 'Live Timeline SFX On' : 'Live Timeline SFX Muted'}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
              liveSfxEnabled
                ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300'
            }`}
          >
            {liveSfxEnabled ? (
              <Volume2 className="w-3 h-3" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3 h-3" aria-hidden="true" />
            )}
            SFX
          </button>

          <span className="font-mono text-[11.5px] tabular-nums text-slate-600 dark:text-slate-300 bg-slate-100/90 dark:bg-slate-900 px-2 py-1 rounded-md border border-slate-200/70 dark:border-slate-800 whitespace-nowrap shrink-0">
            {currentTime.toFixed(2)}s / {duration.toFixed(1)}s
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/70">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {readOnly
              ? 'Preview your final timing, audio & captions before exporting.'
              : editorMode
                ? 'Drag actors, callouts, or bubbles directly on stage · top-left handle resizes.'
                : 'Drag any chibi actor to reposition · top-left handle resizes.'}
          </p>

          {!editorMode && ((selectedActor && !readOnly) || onOpenStageEditor) && (
            <div className="flex items-center gap-2 ml-auto">
              {selectedActor && !readOnly && (
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    onUpdateActor(activeShotIndex, resolvedActorIdx, {
                      flip_x: !selectedActor.flip_x,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <FlipHorizontal className="w-3 h-3" aria-hidden="true" />
                  Flip Actor
                </button>
              )}
              {onOpenStageEditor && (
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('step');
                    onOpenStageEditor();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-colors cursor-pointer"
                >
                  <Sliders className="w-3 h-3" aria-hidden="true" />
                  {readOnly ? 'Back to Stage Editor' : 'Full Stage Editor'}
                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
