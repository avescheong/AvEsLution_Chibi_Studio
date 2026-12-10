import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalSpaceAround,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Download,
  FlipHorizontal,
  HelpCircle,
  Layers,
  Lock,
  MessageCircle,
  Mic,
  Music,
  Plus,
  RectangleVertical,
  Sparkles,
  Subtitles,
  Trash2,
  Unlock,
  Upload,
  User,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ActorTransitionType,
  AudioMood,
  CameraPreset,
  ChibiProject,
  EmoteType,
  GraphicAssetOverlay,
  MotionStyle,
  ParallaxType,
  SfxType,
  ShotOverlay,
  SpeechBubbleOverlay,
  StageActor,
  StoryboardShot,
  TransitionType,
} from '../types/studio';
import {
  SFX_LIBRARY,
  type GraphicAssetItem,
} from '../data/studioAssets';
import { computeSpeakerBubblePlacement } from '../utils/stageOverlays';
import { resolveStageActorsWithMutualFacing } from '../utils/stageFrameMath';
import {
  applyShotStyleToAll,
  duplicateShotInline,
  editCaptionChunkText,
  extractShotStyle,
  nudgeCanvasCoords,
  pasteShotStyleToIndex,
  reorderShots,
  type ShotStyleClipboard,
} from '../utils/editorSpeedups';
import { auditionStudioSfx, playUiClick } from '../utils/sfx';
import { hasOpenForeignModal, isImeComposingEvent } from '../utils/modernWeb';
import { LiveChibiPreview } from './LiveChibiPreview';
import { StageOverlayStudio } from './StageOverlayStudio';
import { VisualTimeline } from './VisualTimeline';

interface Step6StageEditorProps {
  project: ChibiProject;
  currentTime: number;
  onTimeChange: (t: number) => void;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  selectedActorIndex: number;
  onSelectActorIndex: (idx: number) => void;
  selectedOverlayIndex: number | null;
  onSelectOverlayIndex: (idx: number | null) => void;
  onUpdateActor: (shotIndex: number, actorIndex: number, patch: Partial<StageActor>) => void;
  onUpdateStoryboard: (
    updater: (sb: ChibiProject['storyboard']) => ChibiProject['storyboard'],
  ) => void;
  onUploadVoiceoverFile: (file: File) => void;
  onClearVoiceover: () => void;
  onUpdateCaptionSync?: (patch: { offsetSec?: number; stretch?: number; reset?: boolean }) => void;
  voWaveform?: number[];
  onNextStep: () => void;
}

type InspectorTab = 'actors' | 'overlays' | 'camera' | 'audio';

const MOTIONS: Array<{ id: MotionStyle; label: string }> = [
  { id: 'none', label: 'Still' },
  { id: 'breathe', label: 'Breathe' },
  { id: 'hop', label: 'Hop' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'float', label: 'Float' },
  { id: 'shiver', label: 'Shiver' },
  { id: 'leap', label: 'Leap' },
  { id: 'walk_in_left', label: 'Walk ←' },
  { id: 'walk_in_right', label: 'Walk →' },
  { id: 'sway', label: 'Sway' },
];

const EMOTES: Array<{ id: EmoteType; label: string; icon: string }> = [
  { id: 'none', label: 'None', icon: '○' },
  { id: 'sparkle', label: 'Sparkle', icon: '✦' },
  { id: 'anger', label: 'Anger', icon: '✕' },
  { id: 'sweat', label: 'Sweat', icon: '◌' },
  { id: 'shock', label: 'Shock', icon: '!' },
  { id: 'question', label: 'Question', icon: '?' },
  { id: 'heart', label: 'Heart', icon: '♥' },
];

const ACTOR_TRANSITIONS: Array<{ id: ActorTransitionType; label: string }> = [
  { id: 'fade', label: 'Smooth Fade' },
  { id: 'fade_pop', label: 'Fade + Pop' },
  { id: 'slide_left', label: 'Slide ←' },
  { id: 'slide_right', label: 'Slide →' },
  { id: 'slide_up', label: 'Rise ↑' },
  { id: 'none', label: 'Instant' },
];

const CAMERA_PRESETS: Array<{
  id: CameraPreset;
  label: string;
  desc: string;
  zoom: [number, number];
  pan_x: [number, number];
  pan_y: [number, number];
  ease: 'linear' | 'ease_out' | 'ease_in_out';
}> = [
  { id: 'static', label: 'Static', desc: 'Locked frame', zoom: [1, 1], pan_x: [0, 0], pan_y: [0, 0], ease: 'linear' },
  { id: 'zoom_in', label: 'Slow Zoom In', desc: '1.0× → 1.14×', zoom: [1, 1.14], pan_x: [0, 0], pan_y: [0, 0], ease: 'linear' },
  { id: 'zoom_out', label: 'Zoom Out', desc: '1.16× → 1.0×', zoom: [1.16, 1], pan_x: [0, 0], pan_y: [0, 0], ease: 'ease_out' },
  { id: 'dramatic_push', label: 'Dramatic Push', desc: '1.0× → 1.24×', zoom: [1, 1.24], pan_x: [0, 0], pan_y: [0, -25], ease: 'ease_in_out' },
  { id: 'pan_right', label: 'Pan L → R', desc: 'Sweep right', zoom: [1.12, 1.12], pan_x: [90, -90], pan_y: [0, 0], ease: 'ease_in_out' },
  { id: 'pan_left', label: 'Pan R → L', desc: 'Sweep left', zoom: [1.12, 1.12], pan_x: [-90, 90], pan_y: [0, 0], ease: 'ease_in_out' },
  { id: 'ken_burns', label: 'Ken Burns', desc: 'Pan + Zoom', zoom: [1.02, 1.16], pan_x: [-60, 60], pan_y: [20, -25], ease: 'linear' },
  { id: 'tilt_up', label: 'Tilt Up', desc: 'Reveal upward', zoom: [1.14, 1.14], pan_x: [0, 0], pan_y: [-45, 45], ease: 'ease_out' },
];

const PARALLAX_OPTIONS: Array<{ id: ParallaxType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'embers', label: 'Embers' },
  { id: 'clouds', label: 'Clouds' },
  { id: 'sparkles', label: 'Sparkles' },
  { id: 'petals', label: 'Petals' },
  { id: 'bubbles', label: 'Bubbles' },
  { id: 'speedlines', label: 'Speedlines' },
  { id: 'dust', label: 'Dust' },
];

const TRANSITION_OPTIONS: Array<{ id: TransitionType; label: string }> = [
  { id: 'cut', label: 'Hard Cut' },
  { id: 'whip_left', label: 'Whip Left' },
  { id: 'whip_right', label: 'Whip Right' },
  { id: 'zoom_punch', label: 'Zoom Punch' },
];

const MOOD_OPTIONS: Array<{ id: AudioMood; label: string }> = [
  { id: 'epic_battle', label: 'Epic Battle' },
  { id: 'playful_origin', label: 'Playful Origin' },
  { id: 'suspense_dark', label: 'Suspense Dark' },
  { id: 'triumphant_finale', label: 'Triumphant Finale' },
];

export function Step6StageEditor({
  project,
  currentTime,
  onTimeChange,
  selectedShotIndex,
  onSelectShotIndex,
  selectedActorIndex,
  onSelectActorIndex,
  selectedOverlayIndex,
  onSelectOverlayIndex,
  onUpdateActor,
  onUpdateStoryboard,
  onUploadVoiceoverFile,
  onClearVoiceover,
  onUpdateCaptionSync,
  voWaveform,
  onNextStep,
}: Step6StageEditorProps) {
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('actors');
  const [isPlaying, setIsPlaying] = useState(false);
  const [showSafeGuide, setShowSafeGuide] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);
  const [copiedShotStyle, setCopiedShotStyle] = useState<ShotStyleClipboard | null>(null);
  const [batchFeedback, setBatchFeedback] = useState<string | null>(null);
  const [editingCaptionIdx, setEditingCaptionIdx] = useState<number | null>(null);
  const [captionDraft, setCaptionDraft] = useState<string>('');
  const [captionSavedFlash, setCaptionSavedFlash] = useState(false);
  const [autoPairSfx, setAutoPairSfx] = useState(true);
  const [addSpriteId, setAddSpriteId] = useState<string>(() => Object.keys(project.sprites)[0] || '');
  const voInputRef = useRef<HTMLInputElement | null>(null);
  const captionInputRef = useRef<HTMLInputElement | null>(null);

  const { storyboard } = project;
  const safeShotIdx = Math.min(selectedShotIndex, Math.max(0, storyboard.shots.length - 1));
  const activeShot: StoryboardShot | undefined = storyboard.shots[safeShotIdx];
  const safeActorIdx = Math.min(
    selectedActorIndex,
    Math.max(0, (activeShot?.actors.length ?? 1) - 1),
  );
  const activeActor: StageActor | undefined = activeShot?.actors[safeActorIdx];
  const orientedActors = useMemo(
    () => resolveStageActorsWithMutualFacing(activeShot?.actors || [], project.sprites),
    [activeShot?.actors, project.sprites],
  );
  const effectiveFlipX = orientedActors[safeActorIdx]?.flip_x ?? Boolean(activeActor?.flip_x);

  const spriteIds = Object.keys(project.sprites);
  const setIds = Object.keys(project.sets);
  const resolvedAddSpriteId =
    addSpriteId && project.sprites[addSpriteId] ? addSpriteId : spriteIds[0] || '';

  const activeVoFile =
    project.vo.masterAudioFileName ||
    project.vo.segments.find((s) => Boolean(s.audioFileName))?.audioFileName;
  const hasVoAudio = Boolean(
    project.vo.masterAudioDataUrl || project.vo.segments.some((s) => Boolean(s.audioDataUrl)),
  );

  // Resolve the active caption at playhead (or explicitly selected caption in timeline)
  const resolvedCaptionIdx = useMemo(() => {
    const caps = storyboard.captions || [];
    if (caps.length === 0) return -1;
    if (editingCaptionIdx !== null && editingCaptionIdx >= 0 && editingCaptionIdx < caps.length) {
      return editingCaptionIdx;
    }
    const atPlayhead = caps.findIndex((c) => currentTime >= c.start && currentTime <= c.end);
    if (atPlayhead !== -1) return atPlayhead;
    const nextIdx = caps.findIndex((c) => c.start >= currentTime);
    return nextIdx !== -1 ? nextIdx : caps.length - 1;
  }, [storyboard.captions, currentTime, editingCaptionIdx]);

  const activeCaption =
    resolvedCaptionIdx >= 0 ? storyboard.captions[resolvedCaptionIdx] : undefined;

  useEffect(() => {
    setCaptionDraft(activeCaption?.text || '');
  }, [resolvedCaptionIdx, activeCaption?.text]);

  const flashBatchFeedback = (msg: string) => {
    setBatchFeedback(msg);
    window.setTimeout(() => {
      setBatchFeedback((curr) => (curr === msg ? null : curr));
    }, 2200);
  };

  // Power-User Keyboard Shortcuts outside text/form inputs:
  // Space (play/pause), ←/→ (prev/next shot), Shift+Arrow (nudge actor/overlay),
  // Delete/Backspace (remove selected overlay/actor), F (flip actor), G (9:16 Safe Guide), ? (cheat-sheet)
  const shortcutDepsRef = useRef({
    storyboard,
    safeShotIdx,
    activeShot,
    safeActorIdx,
    activeActor,
    effectiveFlipX,
    selectedOverlayIndex,
    showShortcutsModal,
  });
  shortcutDepsRef.current = {
    storyboard,
    safeShotIdx,
    activeShot,
    safeActorIdx,
    activeActor,
    effectiveFlipX,
    selectedOverlayIndex,
    showShortcutsModal,
  };

  const shortcutsDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = shortcutsDialogRef.current;
    if (!dialog) return;
    if (showShortcutsModal) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [showShortcutsModal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (hasOpenForeignModal('step8-shortcuts-modal')) return;

      const el = document.activeElement as HTMLElement | null;
      const tag = (el?.tagName || '').toUpperCase();
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el?.isContentEditable);

      if (e.key === 'Escape' && shortcutDepsRef.current.showShortcutsModal) {
        e.preventDefault();
        setShowShortcutsModal(false);
        return;
      }

      if (isTextInput) return;

      const {
        storyboard: sb,
        safeShotIdx: shotIdx,
        activeShot: shot,
        safeActorIdx: actorIdx,
        activeActor: actor,
        effectiveFlipX: currentEffectiveFlipX,
        selectedOverlayIndex: ovIdx,
      } = shortcutDepsRef.current;

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        playUiClick('soft');
        setShowShortcutsModal((v) => !v);
        return;
      }

      if (e.code === 'Space') {
        if (tag === 'BUTTON') return;
        e.preventDefault();
        setIsPlaying((p) => !p);
        return;
      }

      if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        playUiClick('soft');
        setShowSafeGuide((v) => !v);
        return;
      }

      if ((e.key === 'f' || e.key === 'F') && shot && actor) {
        e.preventDefault();
        playUiClick('soft');
        onUpdateActor(shotIdx, actorIdx, { flip_x: !currentEffectiveFlipX, lockFacing: true });
        return;
      }

      if (e.shiftKey && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        if (!shot) return;
        e.preventDefault();
        const step = 20;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        if (ovIdx !== null) {
          const ov = (shot.overlays || [])[ovIdx];
          if (ov && 'x' in ov && 'y' in ov && typeof ov.x === 'number' && typeof ov.y === 'number') {
            const nextPos = nudgeCanvasCoords(ov.x, ov.y, dx, dy, { minX: 60, maxX: 1860, minY: 60, maxY: 1020 });
            onUpdateStoryboard((cur) => ({
              ...cur,
              shots: cur.shots.map((s, si) =>
                si === shotIdx
                  ? {
                      ...s,
                      overlays: (s.overlays || []).map((item, oi) =>
                        oi === ovIdx ? ({ ...item, ...nextPos } as ShotOverlay) : item,
                      ),
                    }
                  : s,
              ),
            }));
            return;
          }
        }
        if (actor) {
          const nextPos = nudgeCanvasCoords(actor.x, actor.y, dx, dy, { minX: 80, maxX: 1840, minY: 300, maxY: 1060 });
          onUpdateActor(shotIdx, actorIdx, nextPos);
        }
        return;
      }

      if (!e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        if (sb.shots.length <= 1) return;
        e.preventDefault();
        const delta = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(sb.shots.length - 1, shotIdx + delta));
        if (nextIdx !== shotIdx) {
          playUiClick('soft');
          onSelectShotIndex(nextIdx);
          onSelectOverlayIndex(null);
          onTimeChange(sb.shots[nextIdx].start + 0.05);
        }
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!shot) return;
        if (ovIdx !== null && (shot.overlays || [])[ovIdx]) {
          e.preventDefault();
          playUiClick('soft');
          onUpdateStoryboard((cur) => ({
            ...cur,
            shots: cur.shots.map((s, si) =>
              si === shotIdx
                ? { ...s, overlays: (s.overlays || []).filter((_, oi) => oi !== ovIdx) }
                : s,
            ),
          }));
          onSelectOverlayIndex(null);
        } else if (shot.actors.length > 1) {
          e.preventDefault();
          playUiClick('soft');
          onUpdateStoryboard((cur) => ({
            ...cur,
            shots: cur.shots.map((s, si) =>
              si === shotIdx ? { ...s, actors: s.actors.filter((_, ai) => ai !== actorIdx) } : s,
            ),
          }));
          onSelectActorIndex(Math.max(0, actorIdx - 1));
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onSelectActorIndex, onSelectOverlayIndex, onSelectShotIndex, onTimeChange, onUpdateActor, onUpdateStoryboard]);

  const updateShot = (shotIndex: number, patch: Partial<StoryboardShot>) => {
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: sb.shots.map((s, i) => (i === shotIndex ? { ...s, ...patch } : s)),
    }));
  };

  const updateActiveShot = (patch: Partial<StoryboardShot>) => {
    if (!activeShot) return;
    updateShot(safeShotIdx, patch);
  };

  const updateActiveActor = (patch: Partial<StageActor>) => {
    if (!activeShot) return;
    onUpdateActor(safeShotIdx, safeActorIdx, patch);
  };

  const handleUpdateOverlay = (
    shotIndex: number,
    overlayIndex: number,
    patch: Partial<ShotOverlay>,
  ) => {
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: sb.shots.map((shot, si) => {
        if (si !== shotIndex) return shot;
        return {
          ...shot,
          overlays: (shot.overlays || []).map((ov, oi) =>
            oi === overlayIndex ? ({ ...ov, ...patch } as ShotOverlay) : ov,
          ),
        };
      }),
    }));
  };

  const handleRemoveOverlay = (shotIndex: number, overlayIndex: number) => {
    playUiClick('soft');
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: sb.shots.map((shot, si) => {
        if (si !== shotIndex) return shot;
        return {
          ...shot,
          overlays: (shot.overlays || []).filter((_, oi) => oi !== overlayIndex),
        };
      }),
    }));
    if (selectedOverlayIndex === overlayIndex) {
      onSelectOverlayIndex(null);
    } else if (selectedOverlayIndex !== null && selectedOverlayIndex > overlayIndex) {
      onSelectOverlayIndex(selectedOverlayIndex - 1);
    }
  };

  const handleRemoveActor = (shotIndex: number, actorIndex: number) => {
    const targetShot = storyboard.shots[shotIndex];
    if (!targetShot || targetShot.actors.length <= 1) return;
    playUiClick('soft');
    updateShot(shotIndex, {
      actors: targetShot.actors.filter((_, i) => i !== actorIndex),
    });
    onSelectActorIndex(Math.max(0, actorIndex - 1));
  };

  const handleAddActorToShot = (spriteId: string) => {
    if (!activeShot || !spriteId) return;
    playUiClick('confirm');
    const offsetX =
      activeShot.actors.length === 0 ? 960 : 520 + ((activeShot.actors.length * 360) % 900);
    const nextActor: StageActor = {
      id: spriteId,
      x: offsetX,
      y: 945,
      height: 580,
      glow: 0.35,
      motion: 'breathe',
      emote: 'none',
      lipsync: false,
      bounce: true,
    };
    updateActiveShot({ actors: [...activeShot.actors, nextActor] });
    onSelectActorIndex(activeShot.actors.length);
  };

  const handleMoveActorLayer = (dir: 'back' | 'front') => {
    if (!activeShot || activeShot.actors.length <= 1) return;
    const actors = [...activeShot.actors];
    const [picked] = actors.splice(safeActorIdx, 1);
    if (dir === 'back') {
      actors.unshift(picked);
      updateActiveShot({ actors });
      onSelectActorIndex(0);
    } else {
      actors.push(picked);
      updateActiveShot({ actors });
      onSelectActorIndex(actors.length - 1);
    }
    playUiClick('soft');
  };

  const handleAutoSpaceCast = () => {
    if (!activeShot || activeShot.actors.length === 0) return;
    playUiClick('confirm');
    const count = activeShot.actors.length;
    const spaced = activeShot.actors.map((act, idx) => ({
      ...act,
      x: count === 1 ? 960 : Math.round(380 + (idx * (1540 - 380)) / (count - 1)),
    }));
    updateActiveShot({ actors: spaced });
  };

  const handleAddOverlaysBatch = (newOverlays: ShotOverlay[], pairSfx?: SfxType) => {
    if (!activeShot || newOverlays.length === 0) return;
    const nextIdx = (activeShot.overlays || []).length + newOverlays.length - 1;
    onUpdateStoryboard((sb) => {
      const nextShots = sb.shots.map((s, si) =>
        si === safeShotIdx
          ? { ...s, overlays: [...(s.overlays || []), ...newOverlays] }
          : s,
      );
      const nextSfx =
        pairSfx
          ? [...sb.sfx, { t: Number(currentTime.toFixed(2)), type: pairSfx, gain: 0.68 }].sort(
              (a, b) => a.t - b.t,
            )
          : sb.sfx;
      return { ...sb, shots: nextShots, sfx: nextSfx };
    });
    if (pairSfx) {
      auditionStudioSfx(pairSfx, 0.7);
    } else {
      playUiClick('confirm');
    }
    onSelectOverlayIndex(nextIdx);
    setInspectorTab('overlays');
  };

  const handleAddSpeechBubble = (shotIndex = safeShotIdx, anchorActor?: StageActor) => {
    const shot = storyboard.shots[shotIndex];
    if (!shot) return;
    const actorRef = anchorActor || activeActor;
    const existingCount = (shot.overlays || []).filter((o) => o.type === 'speech_bubble').length;
    const placement = computeSpeakerBubblePlacement(actorRef, existingCount);
    const newOverlay: SpeechBubbleOverlay = {
      type: 'speech_bubble',
      text: 'Wait—what just happened?!',
      x: placement.x,
      y: placement.y,
      style: 'speech',
      tail: placement.tail,
      color: 'white',
      scale: 1,
      rotation: 0,
      animation: 'pop',
      speakerId: actorRef?.id,
    };
    const nextIdx = (shot.overlays || []).length;
    updateShot(shotIndex, { overlays: [...(shot.overlays || []), newOverlay] });
    onSelectOverlayIndex(nextIdx);
    setInspectorTab('overlays');
    if (autoPairSfx) auditionStudioSfx('pop', 0.68);
    else playUiClick('confirm');
  };

  const handleAddGraphicAsset = (asset: GraphicAssetItem) => {
    if (!activeShot) return;
    const actorAnchor = activeActor;
    const nextOverlay: GraphicAssetOverlay = {
      type: 'graphic_asset',
      assetId: asset.id,
      src: asset.src,
      label: asset.label,
      category: asset.category,
      x:
        asset.category === 'comic_fx' && actorAnchor
          ? Math.max(220, Math.min(1700, actorAnchor.x + 130))
          : 960,
      y:
        asset.category === 'comic_fx' && actorAnchor
          ? Math.max(140, actorAnchor.y - actorAnchor.height - 20)
          : 260,
      size: asset.defaultSize,
      rotation: 0,
      flip_x: false,
      animation: asset.defaultAnim,
    };

    const nextIdx = (activeShot.overlays || []).length;
    onUpdateStoryboard((sb) => {
      const nextShots = sb.shots.map((s, si) =>
        si === safeShotIdx ? { ...s, overlays: [...(s.overlays || []), nextOverlay] } : s,
      );
      const nextSfx =
        autoPairSfx && asset.defaultSfx
          ? [...sb.sfx, { t: Number(currentTime.toFixed(2)), type: asset.defaultSfx, gain: 0.7 }].sort(
              (a, b) => a.t - b.t,
            )
          : sb.sfx;
      return { ...sb, shots: nextShots, sfx: nextSfx };
    });

    if (autoPairSfx && asset.defaultSfx) {
      auditionStudioSfx(asset.defaultSfx, 0.72);
    } else {
      playUiClick('confirm');
    }
    onSelectOverlayIndex(nextIdx);
  };

  const handleAddBurst = (text: string) => {
    if (!activeShot || !text.trim()) return;
    const nextIdx = (activeShot.overlays || []).length;
    updateActiveShot({
      overlays: [
        ...(activeShot.overlays || []),
        {
          type: 'sfx_burst',
          text: text.trim().toUpperCase(),
          x: 1320,
          y: 260,
          color: 'gold',
        },
      ],
    });
    onSelectOverlayIndex(nextIdx);
    playUiClick('confirm');
  };

  const handleAddCallout = (text: string) => {
    if (!activeShot || !text.trim()) return;
    const nextIdx = (activeShot.overlays || []).length;
    updateActiveShot({
      overlays: [
        ...(activeShot.overlays || []),
        {
          type: 'callout',
          x: 960,
          y: 220,
          color: 'gold',
          main: text.trim().toUpperCase(),
        },
      ],
    });
    onSelectOverlayIndex(nextIdx);
    playUiClick('confirm');
  };

  const handleAddCorkboardPin = () => {
    if (!activeShot) return;
    const noteKeys = Object.keys(storyboard.corkboard_notes);
    const key = noteKeys[0] || 'pin_note';
    const nextIdx = (activeShot.overlays || []).length;
    updateActiveShot({
      overlays: [...(activeShot.overlays || []), { type: 'corkboard_pin', note: key }],
    });
    onSelectOverlayIndex(nextIdx);
    playUiClick('confirm');
  };

  // Timeline CRUD handlers
  const handleAddShot = () => {
    playUiClick('soft');
    const last = storyboard.shots[storyboard.shots.length - 1];
    const start = last ? last.end : 0;
    const end = Number((start + 5).toFixed(2));
    const newShot: StoryboardShot = {
      start,
      end,
      bg: setIds[0] || activeShot?.bg || 'cliffs',
      camera: { zoom: [1.0, 1.1], pan_x: [0, 0], pan_y: [0, 0], ease: 'linear', preset: 'zoom_in' },
      transition: 'cut',
      fg_parallax: 'none',
      location_tag: 'NEW SCENE',
      actors: spriteIds[0]
        ? [
            {
              id: spriteIds[0],
              x: 960,
              y: 945,
              height: 580,
              glow: 0.4,
              motion: 'breathe',
              emote: 'none',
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
    onSelectOverlayIndex(null);
    onTimeChange(start + 0.05);
  };

  const handleDuplicateShot = () => {
    if (!activeShot) return;
    playUiClick('confirm');
    const result = duplicateShotInline(storyboard.shots, safeShotIdx);
    onUpdateStoryboard((sb) => ({
      ...sb,
      meta: { ...sb.meta, duration: Math.max(sb.meta.duration, result.totalDuration) },
      shots: result.shots,
    }));
    onSelectShotIndex(result.insertedIndex);
    onSelectOverlayIndex(null);
    const inserted = result.shots[result.insertedIndex];
    if (inserted) onTimeChange(inserted.start + 0.05);
  };

  const handleReorderShot = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= storyboard.shots.length || fromIndex === toIndex) return;
    const reordered = reorderShots(storyboard.shots, fromIndex, toIndex);
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: reordered,
    }));
    onSelectShotIndex(toIndex);
    onSelectOverlayIndex(null);
    const moved = reordered[toIndex];
    if (moved) onTimeChange(moved.start + 0.05);
  };

  const handleCopyShotStyle = () => {
    if (!activeShot) return;
    playUiClick('confirm');
    setCopiedShotStyle(extractShotStyle(activeShot));
    flashBatchFeedback(`Copied Shot ${safeShotIdx + 1} style`);
  };

  const handlePasteStyleToNextShot = () => {
    if (!activeShot || safeShotIdx >= storyboard.shots.length - 1) return;
    const styleToApply = copiedShotStyle || extractShotStyle(activeShot);
    playUiClick('confirm');
    const targetIdx = safeShotIdx + 1;
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: pasteShotStyleToIndex(sb.shots, targetIdx, styleToApply),
    }));
    flashBatchFeedback(`Pasted style to Shot ${targetIdx + 1}`);
  };

  const handleApplyStyleToAllShots = () => {
    if (!activeShot || storyboard.shots.length === 0) return;
    playUiClick('confirm');
    onUpdateStoryboard((sb) => ({
      ...sb,
      shots: applyShotStyleToAll(sb.shots, safeShotIdx),
    }));
    flashBatchFeedback(`Applied to all ${storyboard.shots.length} shots`);
  };

  const handleSaveInlineCaption = () => {
    if (resolvedCaptionIdx < 0 || !captionDraft.trim()) return;
    playUiClick('confirm');
    const idx = resolvedCaptionIdx;
    const nextText = captionDraft.trim();
    onUpdateStoryboard((sb) => ({
      ...sb,
      captions: editCaptionChunkText(sb.captions, idx, nextText),
    }));
    setCaptionSavedFlash(true);
    window.setTimeout(() => setCaptionSavedFlash(false), 1600);
  };

  const handleSplitShotAtPlayhead = () => {
    if (!activeShot) return;
    if (currentTime <= activeShot.start + 0.6 || currentTime >= activeShot.end - 0.6) return;
    playUiClick('confirm');
    const splitT = Number(currentTime.toFixed(2));
    const firstHalf: StoryboardShot = {
      ...structuredClone(activeShot),
      end: splitT,
    };
    const secondHalf: StoryboardShot = {
      ...structuredClone(activeShot),
      start: splitT,
    };
    onUpdateStoryboard((sb) => {
      const nextShots = [...sb.shots];
      nextShots.splice(safeShotIdx, 1, firstHalf, secondHalf);
      return { ...sb, shots: nextShots };
    });
    onSelectShotIndex(safeShotIdx + 1);
    onSelectOverlayIndex(null);
  };

  const handleDeleteShot = () => {
    if (storyboard.shots.length <= 1) return;
    playUiClick('soft');
    const remainingShots = storyboard.shots.filter((_, i) => i !== safeShotIdx);
    const maxShotEnd = remainingShots.reduce((m, s) => Math.max(m, s.end), 0);
    const nextDuration = Number(
      Math.max(project.vo.masterDurationSec || 0, maxShotEnd).toFixed(2),
    );
    onUpdateStoryboard((sb) => ({
      ...sb,
      meta: { ...sb.meta, duration: nextDuration || sb.meta.duration },
      shots: sb.shots.filter((_, i) => i !== safeShotIdx),
    }));
    const nextIdx = Math.max(0, safeShotIdx - 1);
    onSelectShotIndex(nextIdx);
    onSelectOverlayIndex(null);
    const nextShot = remainingShots[nextIdx];
    if (nextShot) onTimeChange(nextShot.start + 0.05);
  };

  const handleResizeShot = (shotIndex: number, edge: 'start' | 'end', nextTime: number) => {
    const shot = storyboard.shots[shotIndex];
    if (!shot) return;
    const minDur = 0.6;
    if (edge === 'start') {
      const clamped = Math.max(0, Math.min(shot.end - minDur, nextTime));
      updateShot(shotIndex, { start: Number(clamped.toFixed(2)) });
    } else {
      const clamped = Math.max(shot.start + minDur, nextTime);
      onUpdateStoryboard((sb) => ({
        ...sb,
        meta: { ...sb.meta, duration: Math.max(sb.meta.duration, clamped) },
        shots: sb.shots.map((s, i) =>
          i === shotIndex ? { ...s, end: Number(clamped.toFixed(2)) } : s,
        ),
      }));
    }
  };

  const dropImpactOrShake = (kind: 'shake' | 'flash' | 'chromatic') => {
    const t = Number(currentTime.toFixed(2));
    playUiClick('confirm');
    if (kind === 'shake') {
      onUpdateStoryboard((sb) => ({
        ...sb,
        shakes: [...sb.shakes, { t, frames: 8, amp: 14 }].sort((a, b) => a.t - b.t),
      }));
    } else {
      onUpdateStoryboard((sb) => ({
        ...sb,
        impacts: [...sb.impacts, { t, style: kind }].sort((a, b) => a.t - b.t),
      }));
    }
  };

  const applyCameraPreset = (presetId: CameraPreset) => {
    const p = CAMERA_PRESETS.find((c) => c.id === presetId);
    if (!p || !activeShot) return;
    playUiClick('soft');
    updateActiveShot({
      camera: {
        zoom: [...p.zoom],
        pan_x: [...p.pan_x],
        pan_y: [...p.pan_y],
        ease: p.ease,
        preset: p.id,
      },
    });
  };

  const currentMood =
    storyboard.audio_acts.find((a) => currentTime >= a.start && currentTime <= a.end)?.mood ||
    storyboard.meta.music_mood;

  return (
    <section aria-labelledby="step6-editor-heading" className="space-y-5">
      <input
        ref={voInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadVoiceoverFile(f);
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            Step 8 of 9 · Stage Direction &amp; Timeline
          </div>
          <h1
            id="step6-editor-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50"
          >
            Live Stage &amp; Final Editor
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Load your voiceover onto the stage, place comic callouts &amp; FX assets, add speech bubbles, direct cast poses, and polish your video timeline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="step8-shortcuts-btn"
            onClick={() => {
              playUiClick('soft');
              setShowShortcutsModal((v) => !v);
            }}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap cursor-pointer"
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="font-mono text-[11px]">?</span>
          </button>

          <button
            type="button"
            data-testid="step8-safe-guide-btn"
            aria-pressed={showSafeGuide}
            onClick={() => {
              playUiClick('soft');
              setShowSafeGuide((v) => !v);
            }}
            title="Toggle 9:16 Safe Guide (G)"
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
              showSafeGuide
                ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-300'
                : 'border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
            }`}
          >
            <RectangleVertical className="w-3.5 h-3.5" aria-hidden="true" />
            9:16 Safe Guide
          </button>

          <button
            type="button"
            onClick={handleAutoSpaceCast}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 transition-colors whitespace-nowrap cursor-pointer"
          >
            <AlignHorizontalSpaceAround className="w-3.5 h-3.5" aria-hidden="true" />
            Auto-Space Cast
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              playUiClick('step');
              onNextStep();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-sm shadow-amber-600/20 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
          >
            Next: Export
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Top Studio Split: 8-Col Live Stage Canvas + 4-Col Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-8 min-w-0">
          <LiveChibiPreview
            project={project}
            currentTime={currentTime}
            onTimeChange={onTimeChange}
            selectedShotIndex={safeShotIdx}
            onSelectShotIndex={(idx) => {
              onSelectShotIndex(idx);
              onSelectOverlayIndex(null);
            }}
            selectedActorIndex={safeActorIdx}
            onSelectActorIndex={onSelectActorIndex}
            onUpdateActor={onUpdateActor}
            showStageGuides={true}
            editorMode={true}
            showSafeGuide={showSafeGuide}
            selectedOverlayIndex={selectedOverlayIndex}
            onSelectOverlayIndex={(idx) => {
              onSelectOverlayIndex(idx);
              if (idx !== null) setInspectorTab('overlays');
            }}
            onUpdateOverlay={handleUpdateOverlay}
            onRemoveOverlay={handleRemoveOverlay}
            onRemoveActor={handleRemoveActor}
            onQuickAddBubbleForActor={(shotIdx, actor) => handleAddSpeechBubble(shotIdx, actor)}
            onUploadVoiceoverFile={onUploadVoiceoverFile}
            onClearVoiceover={onClearVoiceover}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
          />
        </div>

        {/* Right Inspector Panel */}
        <div className="xl:col-span-4 studio-card rounded-2xl overflow-hidden">
          <div
            role="tablist"
            aria-label="Stage editor inspector tabs"
            className="grid grid-cols-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B1120]/80 text-[11.5px] font-semibold"
          >
            {(
              [
                { id: 'actors', label: 'Actors', icon: User },
                { id: 'overlays', label: 'Assets', icon: MessageCircle },
                { id: 'camera', label: 'Camera', icon: Camera },
                { id: 'audio', label: 'Audio', icon: Music },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = inspectorTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    playUiClick('soft');
                    setInspectorTab(tab.id);
                  }}
                  className={`py-3 px-2 flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? 'border-amber-600 dark:border-amber-400 text-slate-950 dark:text-white bg-white dark:bg-[#0F1626]'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-4 pb-5 space-y-4 max-h-[690px] overflow-y-auto studio-scroll">
            {/* TAB 1: ACTORS */}
            {inspectorTab === 'actors' && activeShot && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Shot {safeShotIdx + 1} Cast ({activeShot.actors.length})
                    </span>
                    {activeShot.actors.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveActor(safeShotIdx, safeActorIdx)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        Remove
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {activeShot.actors.map((act, idx) => (
                      <button
                        key={`${act.id}-${idx}`}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          onSelectActorIndex(idx);
                        }}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md border cursor-pointer ${
                          idx === safeActorIdx
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {project.sprites[act.id]?.label || act.id}
                      </button>
                    ))}
                  </div>

                  {spriteIds.length > 0 && (
                    <div className="flex gap-2 pt-1">
                      <select
                        aria-label="Choose sprite to add"
                        value={resolvedAddSpriteId}
                        onChange={(e) => setAddSpriteId(e.target.value)}
                        className="flex-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2 py-1.5"
                      >
                        {spriteIds.map((id) => (
                          <option key={id} value={id}>
                            {project.sprites[id]?.label || id}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => handleAddActorToShot(resolvedAddSpriteId)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        Add Actor
                      </button>
                    </div>
                  )}
                </div>

                {activeActor && (
                  <>
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          updateActiveActor({ flip_x: !effectiveFlipX, lockFacing: true });
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                          effectiveFlipX
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <FlipHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                        {effectiveFlipX ? 'Flipped' : 'Flip L/R'}
                      </button>

                      <button
                        type="button"
                        data-testid="actor-lock-facing-btn"
                        aria-pressed={Boolean(activeActor.lockFacing)}
                        title="Keep this actor's exact facing direction even in 2-character shots (overrides auto Face Each Other)"
                        onClick={() => {
                          playUiClick('soft');
                          if (activeActor.lockFacing) {
                            updateActiveActor({ lockFacing: false });
                          } else {
                            updateActiveActor({ lockFacing: true, flip_x: effectiveFlipX });
                          }
                        }}
                        className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border cursor-pointer ${
                          activeActor.lockFacing
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-800 dark:text-indigo-300'
                            : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {activeActor.lockFacing ? (
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5 opacity-70" aria-hidden="true" />
                        )}
                        {activeActor.lockFacing ? 'Facing Locked' : 'Lock Facing'}
                      </button>

                      <button
                        type="button"
                        disabled={activeShot.actors.length <= 1}
                        onClick={() => handleMoveActorLayer('back')}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
                        Send Back
                      </button>

                      <button
                        type="button"
                        disabled={activeShot.actors.length <= 1}
                        onClick={() => handleMoveActorLayer('front')}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUpToLine className="w-3.5 h-3.5" aria-hidden="true" />
                        Bring Front
                      </button>
                    </div>

                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Size ({activeActor.height} px)
                        </span>
                        <div className="flex gap-1">
                          {[
                            { label: 'S', h: 420 },
                            { label: 'M', h: 580 },
                            { label: 'L', h: 720 },
                          ].map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() => updateActiveActor({ height: preset.h })}
                              className="px-2 py-0.5 text-[11px] font-bold rounded border border-slate-300 dark:border-slate-700 hover:border-amber-500 cursor-pointer"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="range"
                        aria-label="Actor height"
                        min={250}
                        max={800}
                        step={10}
                        value={activeActor.height}
                        onChange={(e) => updateActiveActor({ height: Number(e.target.value) })}
                        className="w-full"
                      />

                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { label: 'Left', x: 440 },
                          { label: 'Center', x: 960 },
                          { label: 'Right', x: 1480 },
                        ].map((pos) => (
                          <button
                            key={pos.label}
                            type="button"
                            onClick={() => updateActiveActor({ x: pos.x })}
                            className="py-1 text-[11px] font-semibold rounded border border-slate-200 dark:border-slate-700 hover:border-amber-500 cursor-pointer"
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-[11px]">
                        <div>
                          <div className="flex justify-between mb-0.5 text-slate-500">
                            <span>X Pos</span>
                            <span className="font-mono">{activeActor.x}</span>
                          </div>
                          <input
                            type="range"
                            min={80}
                            max={1840}
                            step={10}
                            value={activeActor.x}
                            onChange={(e) => updateActiveActor({ x: Number(e.target.value) })}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between mb-0.5 text-slate-500">
                            <span>Y Pos</span>
                            <span className="font-mono">{activeActor.y}</span>
                          </div>
                          <input
                            type="range"
                            min={300}
                            max={1060}
                            step={10}
                            value={activeActor.y}
                            onChange={(e) => updateActiveActor({ y: Number(e.target.value) })}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between mb-0.5 text-slate-500">
                            <span>Tilt</span>
                            <span className="font-mono">{activeActor.rotation ?? 0}°</span>
                          </div>
                          <input
                            type="range"
                            min={-45}
                            max={45}
                            step={1}
                            value={activeActor.rotation ?? 0}
                            onChange={(e) => updateActiveActor({ rotation: Number(e.target.value) })}
                            className="w-full"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between mb-0.5 text-slate-500">
                            <span>Opacity</span>
                            <span className="font-mono">{Math.round((activeActor.opacity ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={activeActor.opacity ?? 1}
                            onChange={(e) => updateActiveActor({ opacity: Number(e.target.value) })}
                            className="w-full"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Character Movement
                      </span>
                      <div className="grid grid-cols-5 gap-1">
                        {MOTIONS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              playUiClick('soft');
                              updateActiveActor({ motion: m.id });
                            }}
                            className={`py-1.5 px-1 text-[10px] font-semibold rounded border text-center cursor-pointer ${
                              (activeActor.motion || 'breathe') === m.id
                                ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                        Anime Emote
                      </span>
                      <div className="grid grid-cols-4 gap-1.5">
                        {EMOTES.map((em) => (
                          <button
                            key={em.id}
                            type="button"
                            onClick={() => {
                              playUiClick('soft');
                              updateActiveActor({ emote: em.id });
                            }}
                            className={`py-1 px-1.5 text-[11px] font-semibold rounded border flex items-center justify-center gap-1 cursor-pointer ${
                              (activeActor.emote || 'none') === em.id
                                ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            <span>{em.icon}</span>
                            <span className="truncate">{em.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 mb-0.5">
                          <span>Aura Glow</span>
                          <span className="font-mono">{(activeActor.glow ?? 0).toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={activeActor.glow ?? 0}
                          onChange={(e) => updateActiveActor({ glow: Number(e.target.value) })}
                          className="w-full"
                        />
                      </div>

                      <div className="flex flex-wrap gap-3 pt-1">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeActor.lipsync)}
                            onChange={(e) => updateActiveActor({ lipsync: e.target.checked })}
                            className="rounded accent-amber-600"
                          />
                          VO Lip-Sync
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={activeActor.bounce !== false}
                            onChange={(e) => updateActiveActor({ bounce: e.target.checked })}
                            className="rounded accent-amber-600"
                          />
                          Entry Pop-In
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(activeActor.silhouette)}
                            onChange={(e) => updateActiveActor({ silhouette: e.target.checked })}
                            className="rounded accent-amber-600"
                          />
                          Silhouette
                        </label>
                      </div>
                    </div>

                    {/* Smooth Character Enter & Exit Fade Controls */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                          Character Enter / Exit Fade
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playUiClick('confirm');
                            onUpdateStoryboard((sb) => ({
                              ...sb,
                              shots: sb.shots.map((s) => ({
                                ...s,
                                actors: s.actors.map((a) => ({
                                  ...a,
                                  enter_transition: a.enter_transition || 'fade',
                                  exit_transition: a.exit_transition || 'fade',
                                  fade_in: a.fade_in ?? 0.35,
                                  fade_out: a.fade_out ?? 0.35,
                                })),
                              })),
                            }));
                          }}
                          className="text-[10px] font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          Apply Fade to All Shots
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Enter Style
                          </label>
                          <select
                            aria-label="Character enter transition"
                            value={activeActor.enter_transition ?? 'fade'}
                            onChange={(e) =>
                              updateActiveActor({
                                enter_transition: e.target.value as ActorTransitionType,
                                fade_in:
                                  e.target.value === 'none' ? 0 : activeActor.fade_in || 0.35,
                              })
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1"
                          >
                            {ACTOR_TRANSITIONS.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                            Exit Style
                          </label>
                          <select
                            aria-label="Character exit transition"
                            value={activeActor.exit_transition ?? 'fade'}
                            onChange={(e) =>
                              updateActiveActor({
                                exit_transition: e.target.value as ActorTransitionType,
                                fade_out:
                                  e.target.value === 'none' ? 0 : activeActor.fade_out || 0.35,
                              })
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1"
                          >
                            {ACTOR_TRANSITIONS.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                            <span>Fade In</span>
                            <span className="font-mono">{(activeActor.fade_in ?? 0.35).toFixed(2)}s</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1.2}
                            step={0.05}
                            value={activeActor.fade_in ?? 0.35}
                            onChange={(e) =>
                              updateActiveActor({ fade_in: Number(e.target.value) })
                            }
                            className="w-full"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-slate-500 mb-0.5">
                            <span>Fade Out</span>
                            <span className="font-mono">{(activeActor.fade_out ?? 0.35).toFixed(2)}s</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1.2}
                            step={0.05}
                            value={activeActor.fade_out ?? 0.35}
                            onChange={(e) =>
                              updateActiveActor({ fade_out: Number(e.target.value) })
                            }
                            className="w-full"
                          />
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 2: SPEECH BUBBLE STUDIO, ILLUSTRATED STICKERS & FX */}
            {inspectorTab === 'overlays' && activeShot && (
              <StageOverlayStudio
                project={project}
                activeShot={activeShot}
                safeShotIdx={safeShotIdx}
                activeActor={activeActor}
                selectedOverlayIndex={selectedOverlayIndex}
                onSelectOverlayIndex={onSelectOverlayIndex}
                autoPairSfx={autoPairSfx}
                onToggleAutoPairSfx={setAutoPairSfx}
                onAddOverlays={handleAddOverlaysBatch}
                onUpdateOverlay={handleUpdateOverlay}
                onRemoveOverlay={handleRemoveOverlay}
                onAddGraphicAsset={handleAddGraphicAsset}
                onAddBurst={handleAddBurst}
                onAddCallout={handleAddCallout}
                onAddCorkboardPin={handleAddCorkboardPin}
              />
            )}

            {/* TAB 3: CAMERA & FX */}
            {inspectorTab === 'camera' && activeShot && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Camera Movement Presets
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CAMERA_PRESETS.map((preset) => {
                      const active = activeShot.camera.preset === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => applyCameraPreset(preset.id)}
                          className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                              : 'border-slate-200 dark:border-slate-800 hover:border-amber-400/60'
                          }`}
                        >
                          <div className="text-[11px] font-bold">{preset.label}</div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">{preset.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                  <div>
                    <div className="flex justify-between text-slate-500">
                      <span>Zoom Start</span>
                      <span className="font-mono">{activeShot.camera.zoom[0].toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.95}
                      max={1.35}
                      step={0.02}
                      value={activeShot.camera.zoom[0]}
                      onChange={(e) =>
                        updateActiveShot({
                          camera: {
                            ...activeShot.camera,
                            zoom: [Number(e.target.value), activeShot.camera.zoom[1]],
                          },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-500">
                      <span>Zoom End</span>
                      <span className="font-mono">{activeShot.camera.zoom[1].toFixed(2)}×</span>
                    </div>
                    <input
                      type="range"
                      min={0.95}
                      max={1.35}
                      step={0.02}
                      value={activeShot.camera.zoom[1]}
                      onChange={(e) =>
                        updateActiveShot({
                          camera: {
                            ...activeShot.camera,
                            zoom: [activeShot.camera.zoom[0], Number(e.target.value)],
                          },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-500">
                      <span>Pan X</span>
                      <span className="font-mono">
                        {activeShot.camera.pan_x?.[0] ?? 0}→{activeShot.camera.pan_x?.[1] ?? 0}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-150}
                      max={150}
                      step={10}
                      value={activeShot.camera.pan_x?.[1] ?? 0}
                      onChange={(e) =>
                        updateActiveShot({
                          camera: {
                            ...activeShot.camera,
                            pan_x: [activeShot.camera.pan_x?.[0] ?? 0, Number(e.target.value)],
                          },
                        })
                      }
                      className="w-full"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-500">
                      <span>Easing</span>
                    </div>
                    <select
                      aria-label="Camera easing"
                      value={activeShot.camera.ease || 'linear'}
                      onChange={(e) =>
                        updateActiveShot({
                          camera: {
                            ...activeShot.camera,
                            ease: e.target.value as 'linear' | 'ease_out' | 'ease_in_out',
                          },
                        })
                      }
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-1"
                    >
                      <option value="linear">Linear</option>
                      <option value="ease_out">Ease Out</option>
                      <option value="ease_in_out">Smooth</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Scene Backdrop & Tag
                  </span>
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {setIds.map((id) => {
                      const setObj = project.sets[id];
                      const active = activeShot.bg === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateActiveShot({ bg: id })}
                          className={`shrink-0 w-20 rounded-md overflow-hidden border text-left cursor-pointer ${
                            active ? 'border-amber-500 ring-2 ring-amber-400/50' : 'border-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {setObj?.dataUrl && (
                            <img src={setObj.dataUrl} alt={setObj.name} className="w-full h-10 object-cover" />
                          )}
                          <div className="px-1 py-0.5 text-[9px] truncate font-semibold">{setObj?.name || id}</div>
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    aria-label="Location tag stamp"
                    value={activeShot.location_tag || ''}
                    onChange={(e) => updateActiveShot({ location_tag: e.target.value })}
                    placeholder="Location stamp (e.g. MOUNT OLYMPUS)..."
                    className="w-full text-xs rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Transition
                    </label>
                    <select
                      value={activeShot.transition || 'cut'}
                      onChange={(e) => updateActiveShot({ transition: e.target.value as TransitionType })}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                    >
                      {TRANSITION_OPTIONS.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Atmosphere FX
                    </label>
                    <select
                      value={activeShot.fg_parallax || 'none'}
                      onChange={(e) => updateActiveShot({ fg_parallax: e.target.value as ParallaxType })}
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5"
                    >
                      {PARALLAX_OPTIONS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Batch Shot Styling Actions */}
                <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Batch Shot Style
                    </span>
                    {batchFeedback && (
                      <span
                        data-testid="batch-style-feedback"
                        className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400"
                      >
                        {batchFeedback}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="copy-shot-style-btn"
                      onClick={handleCopyShotStyle}
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                    >
                      <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Style
                    </button>
                    <button
                      type="button"
                      data-testid="paste-next-shot-style-btn"
                      disabled={safeShotIdx >= storyboard.shots.length - 1}
                      onClick={handlePasteStyleToNextShot}
                      title="Paste copied (or current) camera, atmosphere FX, and transition onto the next shot"
                      className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2 text-[11px] font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 disabled:opacity-40 cursor-pointer"
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                      Paste → Next Shot
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="apply-style-all-shots-btn"
                    onClick={handleApplyStyleToAllShots}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-[11px] font-semibold rounded-lg border border-amber-400/70 bg-amber-50/70 dark:bg-amber-500/10 text-amber-900 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    Apply Camera / FX / Transition to All Shots
                  </button>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Drop Cue at Playhead ({currentTime.toFixed(1)}s)
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => dropImpactOrShake('shake')}
                      className="py-1.5 px-2 rounded border border-rose-400/50 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                    >
                      💥 Shake
                    </button>
                    <button
                      type="button"
                      onClick={() => dropImpactOrShake('flash')}
                      className="py-1.5 px-2 rounded border border-amber-400/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                      ⚡ Flash
                    </button>
                    <button
                      type="button"
                      onClick={() => dropImpactOrShake('chromatic')}
                      className="py-1.5 px-2 rounded border border-cyan-400/50 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300 hover:bg-cyan-500/20 cursor-pointer"
                    >
                      🌈 Glitch
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: AUDIO, VOICEOVER & SFX LIBRARY */}
            {inspectorTab === 'audio' && (
              <div className="space-y-4">
                {/* Voiceover on Live Stage */}
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      Voiceover on Live Stage
                    </span>
                    {hasVoAudio && (
                      <button
                        type="button"
                        onClick={onClearVoiceover}
                        className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        Clear
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {hasVoAudio
                      ? `Loaded: ${activeVoFile || 'Audio'} (${(project.vo.masterDurationSec || storyboard.meta.duration).toFixed(1)}s synced)`
                      : 'Upload your episode .mp3 / .wav to play real voiceover audio & sync karaoke captions on the Live Stage.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => voInputRef.current?.click()}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-amber-500 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    {hasVoAudio ? 'Replace Voiceover Audio' : 'Load Voiceover (.mp3 / .wav)'}
                  </button>

                  {onUpdateCaptionSync && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
                      <div className="flex items-center justify-between text-slate-600 dark:text-slate-300 font-semibold">
                        <span>Caption Sync Offset</span>
                        <span className="font-mono">
                          {(project.vo.captionOffsetSec ?? 0) >= 0 ? '+' : ''}
                          {(project.vo.captionOffsetSec ?? 0).toFixed(2)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Caption sync offset seconds"
                        min={-2}
                        max={2}
                        step={0.05}
                        value={project.vo.captionOffsetSec ?? 0}
                        onChange={(e) => onUpdateCaptionSync({ offsetSec: Number(e.target.value) })}
                        className="w-full"
                      />
                      <div className="flex items-center justify-between gap-1">
                        {[-0.25, -0.05, 0, 0.05, 0.25].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => {
                              playUiClick('soft');
                              if (delta === 0) {
                                onUpdateCaptionSync({ offsetSec: 0, stretch: 1, reset: true });
                              } else {
                                onUpdateCaptionSync({
                                  offsetSec: Number(((project.vo.captionOffsetSec ?? 0) + delta).toFixed(2)),
                                });
                              }
                            }}
                            className="flex-1 py-1 rounded border border-slate-200 dark:border-slate-700 text-[10px] font-mono hover:border-amber-500 cursor-pointer"
                          >
                            {delta === 0 ? 'Reset' : `${delta > 0 ? '+' : ''}${delta}s`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Caption Style */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Caption Style
                  </span>
                  <div className="grid grid-cols-3 gap-1.5 text-xs">
                    {(
                      [
                        { id: 'karaoke', label: 'Gold Karaoke' },
                        { id: 'clean', label: 'Clean Bar' },
                        { id: 'off', label: 'Off' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          onUpdateStoryboard((sb) => ({
                            ...sb,
                            meta: { ...sb.meta, captions_mode: mode.id },
                          }));
                        }}
                        className={`py-1.5 px-2 font-semibold rounded-md border cursor-pointer ${
                          storyboard.meta.captions_mode === mode.id
                            ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Vignette */}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Cinematic Vignette
                    </span>
                    <span className="font-mono">{Math.round((storyboard.meta.vignette || 0) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.4}
                    step={0.02}
                    value={storyboard.meta.vignette}
                    onChange={(e) =>
                      onUpdateStoryboard((sb) => ({
                        ...sb,
                        meta: { ...sb.meta, vignette: Number(e.target.value) },
                      }))
                    }
                    className="w-full"
                  />
                </div>

                {/* Music Mood */}
                <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Music Mood (Active Act)
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    {MOOD_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          onUpdateStoryboard((sb) => {
                            const hasAct = sb.audio_acts.some(
                              (a) => currentTime >= a.start && currentTime <= a.end,
                            );
                            const nextActs = hasAct
                              ? sb.audio_acts.map((a) =>
                                  currentTime >= a.start && currentTime <= a.end
                                    ? { ...a, mood: m.id }
                                    : a,
                                )
                              : sb.audio_acts;
                            return {
                              ...sb,
                              meta: { ...sb.meta, music_mood: m.id },
                              audio_acts: nextActs,
                            };
                          });
                        }}
                        className={`py-1.5 px-2 font-semibold rounded-md border text-left cursor-pointer ${
                          currentMood === m.id
                            ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 14 Built-in Studio SFX Assets */}
                <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    Studio SFX Library (Drop at {currentTime.toFixed(1)}s)
                  </span>
                  {(['impact', 'comedy'] as const).map((cat) => (
                    <div key={cat} className="space-y-1">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        {cat === 'impact' ? 'Impact & Action' : 'Comedy & Drama'}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {SFX_LIBRARY.filter((s) => s.category === cat).map((s) => (
                          <div
                            key={s.type}
                            className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                auditionStudioSfx(s.type, 0.72);
                                onUpdateStoryboard((sb) => ({
                                  ...sb,
                                  sfx: [
                                    ...sb.sfx,
                                    { t: Number(currentTime.toFixed(2)), type: s.type, gain: 0.68 },
                                  ].sort((a, b) => a.t - b.t),
                                }));
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold hover:bg-amber-50 dark:hover:bg-amber-500/15 cursor-pointer"
                            >
                              <Volume2 className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                              {s.label}
                            </button>
                            <a
                              href={s.wavUrl}
                              download={`${s.type}.wav`}
                              title={`Download ${s.label} (.wav)`}
                              className="px-1.5 py-1 border-l border-slate-200 dark:border-slate-800 text-slate-400 hover:text-amber-600 dark:hover:text-amber-400"
                            >
                              <Download className="w-2.5 h-2.5" aria-hidden="true" />
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Quick Inline Caption Fix Bar */}
      {activeCaption && (
        <div
          data-testid="inline-caption-bar"
          className="studio-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2.5"
        >
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">
            <Subtitles className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>
              Caption #{resolvedCaptionIdx + 1}
              <span className="ml-1 font-mono text-[11px] font-normal text-slate-400">
                ({activeCaption.start.toFixed(1)}s–{activeCaption.end.toFixed(1)}s)
              </span>
            </span>
          </div>

          <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden shrink-0">
            <button
              type="button"
              disabled={resolvedCaptionIdx <= 0}
              onClick={() => {
                const prevIdx = Math.max(0, resolvedCaptionIdx - 1);
                setEditingCaptionIdx(prevIdx);
                onTimeChange(storyboard.captions[prevIdx].start + 0.02);
              }}
              aria-label="Previous caption"
              className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              disabled={resolvedCaptionIdx >= storyboard.captions.length - 1}
              onClick={() => {
                const nextIdx = Math.min(storyboard.captions.length - 1, resolvedCaptionIdx + 1);
                setEditingCaptionIdx(nextIdx);
                onTimeChange(storyboard.captions[nextIdx].start + 0.02);
              }}
              aria-label="Next caption"
              className="p-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <input
            ref={captionInputRef}
            type="text"
            data-testid="inline-caption-input"
            aria-label="Quick edit active caption text"
            value={captionDraft}
            onChange={(e) => setCaptionDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isImeComposingEvent(e)) {
                e.preventDefault();
                handleSaveInlineCaption();
              }
            }}
            placeholder="Fix caption wording inline..."
            className="flex-1 min-w-[200px] text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
          />

          <button
            type="button"
            data-testid="inline-caption-save-btn"
            disabled={!captionDraft.trim() || captionDraft.trim() === activeCaption.text}
            onClick={handleSaveInlineCaption}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-40 transition-colors cursor-pointer shrink-0"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            {captionSavedFlash ? 'Saved' : 'Update Caption'}
          </button>
        </div>
      )}

      {/* Bottom Full-Width Multi-Track Video Timeline */}
      <VisualTimeline
        project={project}
        currentTime={currentTime}
        isPlaying={isPlaying}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onTimeChange={(t) => {
          setEditingCaptionIdx(null);
          onTimeChange(t);
        }}
        selectedShotIndex={safeShotIdx}
        onSelectShotIndex={(idx) => {
          onSelectShotIndex(idx);
          onSelectOverlayIndex(null);
        }}
        onAddShot={handleAddShot}
        onDuplicateShot={handleDuplicateShot}
        onSplitShotAtPlayhead={handleSplitShotAtPlayhead}
        onReorderShot={handleReorderShot}
        onDeleteShot={handleDeleteShot}
        onResizeShot={handleResizeShot}
        onRemoveSfxCue={(idx) => {
          playUiClick('soft');
          onUpdateStoryboard((sb) => ({
            ...sb,
            sfx: sb.sfx.filter((_, i) => i !== idx),
          }));
        }}
        onRemoveImpactCue={(idx) => {
          playUiClick('soft');
          onUpdateStoryboard((sb) => ({
            ...sb,
            impacts: sb.impacts.filter((_, i) => i !== idx),
          }));
        }}
        onRemoveShakeCue={(idx) => {
          playUiClick('soft');
          onUpdateStoryboard((sb) => ({
            ...sb,
            shakes: sb.shakes.filter((_, i) => i !== idx),
          }));
        }}
        onJumpToInspectorTab={(tab) => setInspectorTab(tab)}
        onSelectCaptionIndex={(idx) => {
          setEditingCaptionIdx(idx);
          window.setTimeout(() => captionInputRef.current?.focus(), 40);
        }}
        voWaveform={voWaveform}
      />

      {/* Keyboard Shortcuts Cheat-Sheet Native Top-Layer Dialog */}
      {showShortcutsModal && (
        <dialog
          ref={shortcutsDialogRef}
          {...({ closedby: 'any' } as Record<string, string>)}
          aria-label="Stage Editor Keyboard Shortcuts"
          data-testid="step8-shortcuts-modal"
          onCancel={(e) => {
            e.preventDefault();
            setShowShortcutsModal(false);
          }}
          onClose={() => {
            if (showShortcutsModal) setShowShortcutsModal(false);
          }}
          onClick={(e) => {
            if (e.target === shortcutsDialogRef.current) setShowShortcutsModal(false);
          }}
          className="studio-dialog m-auto w-[min(28rem,calc(100vw-2rem))] overflow-visible"
        >
          <div className="w-full rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="font-display text-sm font-bold text-slate-950 dark:text-slate-50">
                Stage Editor Keyboard Shortcuts
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                aria-label="Close shortcuts cheat-sheet"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              {[
                { keys: 'Space', desc: 'Play / Pause stage preview' },
                { keys: '← / →', desc: 'Jump to previous / next shot' },
                { keys: 'Shift + Arrows', desc: 'Nudge selected actor or bubble (20 px)' },
                { keys: 'F', desc: 'Flip selected actor left / right' },
                { keys: 'G', desc: 'Toggle 9:16 Safe Guide overlay' },
                { keys: 'Delete', desc: 'Remove selected overlay or extra actor' },
                { keys: 'Ctrl + Z / Shift+Z', desc: 'Undo / Redo edit' },
                { keys: 'Ctrl + S', desc: 'Save project backup now' },
                { keys: '?', desc: 'Toggle this shortcut cheat-sheet' },
              ].map((row) => (
                <div key={row.keys} className="flex items-center justify-between gap-3 py-1 border-b border-slate-100 dark:border-slate-800/70 last:border-b-0">
                  <span className="text-slate-600 dark:text-slate-300">{row.desc}</span>
                  <kbd className="px-2 py-0.5 font-mono text-[11px] font-semibold rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {row.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </dialog>
      )}
    </section>
  );
}
