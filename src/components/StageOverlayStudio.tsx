import { useMemo, useRef, useState } from 'react';
import {
  Copy,
  Layers,
  MessageCircle,
  Pin,
  RotateCcw,
  Search,
  Sparkles,
  Sticker,
  Trash2,
  Upload,
  UserCheck,
  Wand2,
  Zap,
} from 'lucide-react';
import type {
  ChibiProject,
  GraphicAssetOverlay,
  PropStickerBadge,
  PropStickerOverlay,
  SfxType,
  ShotOverlay,
  SpeechBubbleAnimation,
  SpeechBubbleColor,
  SpeechBubbleOverlay,
  StageActor,
  StoryboardShot,
} from '../types/studio';
import {
  CALLOUT_GRAPHIC_ASSETS,
  COMIC_FX_ASSETS,
  SPEECH_BUBBLE_TEMPLATES,
  type GraphicAssetItem,
} from '../data/studioAssets';
import {
  COMIC_PROP_CATEGORIES,
  COMIC_VECTOR_PROPS,
  ComicStickerGraphic,
  PROP_BADGE_FINISHES,
  SCENE_PROP_COMBOS,
  getComicPropById,
  type ComicPropCategory,
  type ComicVectorProp,
  type ScenePropCombo,
} from '../data/comicProps';
import {
  SPEECH_BUBBLE_PALETTES,
  computeSpeakerBubblePlacement,
  extractShotDialogueSuggestions,
  filterComicProps,
} from '../utils/stageOverlays';
import { BubbleShapeGlyph, ComicSpeechBubble } from './ComicSpeechBubble';
import { auditionStudioSfx, playUiClick } from '../utils/sfx';
import { isImeComposingEvent } from '../utils/modernWeb';

type AssetsSubTab = 'bubbles' | 'props' | 'fx';

const CURATED_EMOJIS = [
  '👑', '⚔️', '🛡️', '🔥', '💥', '⚡',
  '📜', '💰', '😱', '💀', '🏆', '❤️',
];

const QUICK_BURSTS = ['POW!', 'BOOM!', 'GASPS!', 'PLOT TWIST!', 'BETRAYAL!'];

const QUICK_PUNCHLINES = [
  'Wait—what just happened?!',
  'Plot twist!',
  'Nobody saw this coming...',
  'Hold everything!',
];

const BUBBLE_ANIM_OPTIONS: Array<{ id: SpeechBubbleAnimation; label: string }> = [
  { id: 'pop', label: 'Pop In' },
  { id: 'float', label: 'Float' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'shake', label: 'Shake' },
  { id: 'none', label: 'Still' },
];

const TAIL_OPTIONS: Array<{ id: SpeechBubbleOverlay['tail']; label: string; title: string }> = [
  { id: 'bottom-left', label: '↙', title: 'Tail bottom-left' },
  { id: 'bottom-right', label: '↘', title: 'Tail bottom-right' },
  { id: 'left', label: '←', title: 'Tail left' },
  { id: 'right', label: '→', title: 'Tail right' },
  { id: 'none', label: '○', title: 'No tail' },
];

interface StageOverlayStudioProps {
  project: ChibiProject;
  activeShot: StoryboardShot;
  safeShotIdx: number;
  activeActor?: StageActor;
  selectedOverlayIndex: number | null;
  onSelectOverlayIndex: (idx: number | null) => void;
  autoPairSfx: boolean;
  onToggleAutoPairSfx: (next: boolean) => void;
  onAddOverlays: (overlays: ShotOverlay[], pairSfx?: SfxType) => void;
  onUpdateOverlay: (shotIndex: number, overlayIndex: number, patch: Partial<ShotOverlay>) => void;
  onRemoveOverlay: (shotIndex: number, overlayIndex: number) => void;
  onAddGraphicAsset: (asset: GraphicAssetItem) => void;
  onAddBurst: (text: string) => void;
  onAddCallout: (text: string) => void;
  onAddCorkboardPin: () => void;
}

export function StageOverlayStudio({
  project,
  activeShot,
  safeShotIdx,
  activeActor,
  selectedOverlayIndex,
  onSelectOverlayIndex,
  autoPairSfx,
  onToggleAutoPairSfx,
  onAddOverlays,
  onUpdateOverlay,
  onRemoveOverlay,
  onAddGraphicAsset,
  onAddBurst,
  onAddCallout,
  onAddCorkboardPin,
}: StageOverlayStudioProps) {
  const [subTab, setSubTab] = useState<AssetsSubTab>('bubbles');

  // Speech Bubble Composer State
  const [bubbleText, setBubbleText] = useState('Wait—what just happened?!');
  const [bubbleStyle, setBubbleStyle] = useState<SpeechBubbleOverlay['style']>('speech');
  const [bubbleTail, setBubbleTail] = useState<SpeechBubbleOverlay['tail']>('bottom-left');
  const [bubbleColor, setBubbleColor] = useState<SpeechBubbleColor>('white');
  const [bubbleAnim, setBubbleAnim] = useState<SpeechBubbleAnimation>('pop');
  const [bubbleTilt, setBubbleTilt] = useState<number>(0);
  const [speakerIdx, setSpeakerIdx] = useState<number | 'free'>(0);

  // Comic Prop & Sticker Studio State
  const [propCategory, setPropCategory] = useState<'all' | ComicPropCategory>('all');
  const [propQuery, setPropQuery] = useState('');
  const [propBadge, setPropBadge] = useState<PropStickerBadge>('diecut');
  const [propAnim, setPropAnim] = useState<PropStickerOverlay['animation']>('float');
  const [customEmoji, setCustomEmoji] = useState('🔥');
  const [customLabel, setCustomLabel] = useState('');
  const customStickerInputRef = useRef<HTMLInputElement | null>(null);

  // FX / Callout State
  const [burstText, setBurstText] = useState('POW!');
  const [calloutText, setCalloutText] = useState('PLOT TWIST');

  const overlays = activeShot.overlays || [];
  const activeOverlay =
    selectedOverlayIndex !== null ? overlays[selectedOverlayIndex] : undefined;

  const resolvedSpeakerIdx: number | 'free' =
    speakerIdx === 'free'
      ? 'free'
      : speakerIdx < activeShot.actors.length
        ? speakerIdx
        : 0;

  const targetSpeaker: StageActor | undefined =
    resolvedSpeakerIdx === 'free'
      ? undefined
      : activeShot.actors[resolvedSpeakerIdx] || activeActor;

  const voSuggestions = useMemo(
    () =>
      extractShotDialogueSuggestions(
        project.storyboard.captions,
        activeShot.start,
        activeShot.end,
        3,
      ),
    [project.storyboard.captions, activeShot.start, activeShot.end],
  );

  const filteredProps = useMemo(
    () => filterComicProps(COMIC_VECTOR_PROPS, propCategory, propQuery),
    [propCategory, propQuery],
  );

  const handleSelectSpeaker = (idx: number | 'free') => {
    playUiClick('soft');
    setSpeakerIdx(idx);
    if (idx !== 'free') {
      const actor = activeShot.actors[idx];
      if (actor) {
        const placement = computeSpeakerBubblePlacement(actor, 0);
        setBubbleTail(placement.tail);
      }
    }
  };

  const handleDropSpeechBubble = () => {
    const existingBubbles = overlays.filter((o) => o.type === 'speech_bubble').length;
    const placement = computeSpeakerBubblePlacement(targetSpeaker, existingBubbles);
    const resolvedTail =
      bubbleStyle === 'scroll' || bubbleStyle === 'narration'
        ? 'none'
        : targetSpeaker && existingBubbles > 0
          ? placement.tail
          : bubbleTail;

    const nextBubble: SpeechBubbleOverlay = {
      type: 'speech_bubble',
      text: bubbleText.trim() || 'Wait—what just happened?!',
      x: placement.x,
      y: placement.y,
      style: bubbleStyle,
      tail: resolvedTail,
      color: bubbleColor,
      scale: 1,
      rotation: bubbleTilt,
      animation: bubbleAnim,
      speakerId: targetSpeaker?.id,
    };

    const pairedSfx: SfxType | undefined = autoPairSfx
      ? bubbleStyle === 'shout'
        ? 'gasp'
        : bubbleStyle === 'thought'
          ? 'chime'
          : 'pop'
      : undefined;

    onAddOverlays([nextBubble], pairedSfx);
  };

  const handleDropVectorProp = (prop: ComicVectorProp) => {
    const anchor = activeActor;
    const propCount = overlays.filter((o) => o.type === 'prop_sticker').length;
    const px = anchor
      ? Math.max(180, Math.min(1740, anchor.x + (propCount % 2 === 0 ? 135 : -135)))
      : 960 + ((propCount % 3) - 1) * 160;
    const py = anchor
      ? Math.max(150, anchor.y - anchor.height - 10)
      : 320;

    const sticker: PropStickerOverlay = {
      type: 'prop_sticker',
      icon: prop.emojiFallback,
      propId: prop.id,
      badge: propBadge,
      label: customLabel.trim() || undefined,
      x: Math.round(px),
      y: Math.round(py),
      size: 118,
      rotation: propCount % 2 === 0 ? 6 : -6,
      flip_x: false,
      animation: propAnim || prop.defaultAnim,
    };
    onAddOverlays([sticker], autoPairSfx ? prop.defaultSfx || 'pop' : undefined);
  };

  const handleDropCombo = (combo: ScenePropCombo) => {
    const anchorX = activeActor?.x ?? 960;
    const anchorY = activeActor ? Math.max(210, activeActor.y - activeActor.height + 10) : 360;

    const batch: PropStickerOverlay[] = combo.items.map((item) => {
      const def = getComicPropById(item.propId);
      return {
        type: 'prop_sticker',
        icon: def?.emojiFallback || '✨',
        propId: item.propId,
        badge: propBadge,
        x: Math.round(Math.max(160, Math.min(1760, anchorX + item.dx))),
        y: Math.round(Math.max(130, Math.min(820, anchorY + item.dy))),
        size: item.size,
        rotation: item.rotation,
        flip_x: false,
        animation: item.animation,
      };
    });

    onAddOverlays(batch, autoPairSfx ? combo.sfx : undefined);
  };

  const handleDropCustomEmoji = (emoji: string) => {
    if (!emoji.trim()) return;
    const sticker: PropStickerOverlay = {
      type: 'prop_sticker',
      icon: emoji.trim(),
      badge: propBadge,
      label: customLabel.trim() || undefined,
      x: activeActor ? Math.max(180, Math.min(1740, activeActor.x + 125)) : 960,
      y: activeActor ? Math.max(150, activeActor.y - activeActor.height - 20) : 340,
      size: 110,
      rotation: 0,
      flip_x: false,
      animation: propAnim,
    };
    onAddOverlays([sticker], autoPairSfx ? 'pop' : undefined);
  };

  const handleUploadCustomSticker = (file: File) => {
    if (!file.type.startsWith('image/') || file.size > 4 * 1024 * 1024) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl.startsWith('data:image/')) return;
      const baseName = file.name.replace(/\.[^.]+$/, '').slice(0, 22);
      const sticker: PropStickerOverlay = {
        type: 'prop_sticker',
        icon: '🎨',
        customSrc: dataUrl,
        badge: propBadge,
        label: customLabel.trim() || baseName,
        x: activeActor ? Math.max(200, Math.min(1720, activeActor.x + 140)) : 960,
        y: activeActor ? Math.max(160, activeActor.y - activeActor.height) : 340,
        size: 150,
        rotation: 0,
        flip_x: false,
        animation: propAnim,
      };
      onAddOverlays([sticker], autoPairSfx ? 'pop' : undefined);
    };
    reader.readAsDataURL(file);
  };

  const handleDuplicateSelectedOverlay = () => {
    if (!activeOverlay) return;
    const clone = structuredClone(activeOverlay);
    if ('x' in clone && typeof clone.x === 'number') {
      clone.x = Math.min(1760, clone.x + 60);
    }
    if ('y' in clone && typeof clone.y === 'number') {
      clone.y = Math.min(920, clone.y + 45);
    }
    onAddOverlays([clone]);
  };

  return (
    <div className="space-y-3.5">
      <input
        ref={customStickerInputRef}
        type="file"
        accept="image/png,image/svg+xml,image/webp,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadCustomSticker(f);
          e.target.value = '';
        }}
      />

      {/* Sticky Focused 3-Mode Studio Switcher */}
      <div className="sticky -top-4 z-20 -mx-4 px-4 pt-3 pb-2.5 -mt-4 bg-white/95 dark:bg-[#0F1626]/95 backdrop-blur-sm border-b border-slate-200/75 dark:border-slate-800/75 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Asset studio modes"
          className="flex-1 grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
        >
          {(
            [
              { id: 'bubbles', label: 'Bubbles', icon: MessageCircle },
              { id: 'props', label: 'Stickers', icon: Sticker },
              { id: 'fx', label: 'FX & Art', icon: Zap },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playUiClick('soft');
                  setSubTab(item.id);
                }}
                className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <label
          title="Automatically trigger a matching comic sound effect when dropping bubbles or stickers"
          className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 cursor-pointer select-none"
        >
          <input
            type="checkbox"
            checked={autoPairSfx}
            onChange={(e) => onToggleAutoPairSfx(e.target.checked)}
            className="rounded accent-amber-600"
          />
          Auto SFX
        </label>
      </div>

      {/* ===================================================================== */}
      {/* SELECTED OVERLAY QUICK-EDIT DOCK (Refined neutral card + Done button) */}
      {/* ===================================================================== */}
      {activeOverlay && selectedOverlayIndex !== null && (
        <div className="p-3 rounded-xl border border-amber-500/45 bg-slate-50/95 dark:bg-slate-900/90 space-y-2.5 text-xs shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 truncate">
              Editing ·{' '}
              {activeOverlay.type === 'speech_bubble'
                ? 'Speech Bubble'
                : activeOverlay.type === 'prop_sticker'
                  ? getComicPropById(activeOverlay.propId)?.label || activeOverlay.label || 'Sticker'
                  : activeOverlay.type === 'graphic_asset'
                    ? activeOverlay.label
                    : 'Overlay'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleDuplicateSelectedOverlay}
                title="Duplicate overlay"
                className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
              >
                <Copy className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onRemoveOverlay(safeShotIdx, selectedOverlayIndex)}
                title="Delete selected overlay"
                className="p-1 rounded-md border border-rose-200 dark:border-rose-900/80 bg-white dark:bg-slate-950 text-rose-600 dark:text-rose-400 hover:bg-rose-50 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onSelectOverlayIndex(null);
                }}
                className="px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          {activeOverlay.type === 'speech_bubble' && (
            <div className="space-y-2">
              <input
                type="text"
                aria-label="Edit selected bubble text"
                value={activeOverlay.text}
                onChange={(e) =>
                  onUpdateOverlay(safeShotIdx, selectedOverlayIndex, { text: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <select
                  aria-label="Selected bubble style"
                  value={activeOverlay.style}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      style: e.target.value as SpeechBubbleOverlay['style'],
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                >
                  {SPEECH_BUBBLE_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Selected bubble tail"
                  value={activeOverlay.tail}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      tail: e.target.value as SpeechBubbleOverlay['tail'],
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                >
                  <option value="bottom-left">Tail ↙</option>
                  <option value="bottom-right">Tail ↘</option>
                  <option value="left">Tail ←</option>
                  <option value="right">Tail →</option>
                  <option value="none">No Tail</option>
                </select>
                <select
                  aria-label="Selected bubble animation"
                  value={activeOverlay.animation || 'pop'}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      animation: e.target.value as SpeechBubbleAnimation,
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                >
                  {BUBBLE_ANIM_OPTIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <div className="flex items-center gap-1.5">
                  {SPEECH_BUBBLE_PALETTES.map((pal) => (
                    <button
                      key={pal.id}
                      type="button"
                      title={pal.label}
                      aria-label={`Set bubble palette ${pal.label}`}
                      onClick={() =>
                        onUpdateOverlay(safeShotIdx, selectedOverlayIndex, { color: pal.id })
                      }
                      className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                        activeOverlay.color === pal.id
                          ? 'border-amber-600 scale-110 ring-2 ring-amber-400/40'
                          : 'border-slate-300 dark:border-slate-600'
                      }`}
                      style={{ backgroundColor: pal.swatch }}
                    />
                  ))}
                </div>
                <span className="text-[10px] text-slate-400 whitespace-nowrap">
                  Double-click on stage to edit
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Scale</span>
                    <span className="font-mono tabular-nums">{(activeOverlay.scale ?? 1).toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.65}
                    max={1.8}
                    step={0.05}
                    value={activeOverlay.scale ?? 1}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        scale: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Tilt</span>
                    <span className="font-mono tabular-nums">{activeOverlay.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-18}
                    max={18}
                    step={1}
                    value={activeOverlay.rotation ?? 0}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        rotation: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>
            </div>
          )}

          {activeOverlay.type === 'prop_sticker' && (
            <div className="space-y-2">
              {!activeOverlay.propId && !activeOverlay.customSrc && (() => {
                const match = COMIC_VECTOR_PROPS.find((p) => p.emojiFallback === activeOverlay.icon);
                if (!match) return null;
                return (
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        propId: match.id,
                        badge: 'diecut',
                      });
                    }}
                    className="w-full py-1.5 px-2.5 rounded-lg border border-amber-500/60 bg-amber-500/12 text-amber-800 dark:text-amber-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 hover:bg-amber-500/20 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    Upgrade {activeOverlay.icon} to Hand-Inked Vector ({match.label})
                  </button>
                );
              })()}
              <div className="grid grid-cols-4 gap-1">
                {PROP_BADGE_FINISHES.map((fin) => (
                  <button
                    key={fin.id}
                    type="button"
                    onClick={() =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, { badge: fin.id })
                    }
                    className={`py-1 px-1.5 rounded-md border text-[10px] font-semibold cursor-pointer ${
                      (activeOverlay.badge || 'clean') === fin.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {fin.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={activeOverlay.label || ''}
                  placeholder="Optional tag..."
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      label: e.target.value || undefined,
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                />
                <select
                  value={activeOverlay.animation || 'none'}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      animation: e.target.value as PropStickerOverlay['animation'],
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px]"
                >
                  <option value="none">Still</option>
                  <option value="float">Float</option>
                  <option value="pulse">Pulse</option>
                  <option value="spin">Spin</option>
                  <option value="shake">Shake</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Size</span>
                    <span className="font-mono tabular-nums">{activeOverlay.size}px</span>
                  </div>
                  <input
                    type="range"
                    min={48}
                    max={280}
                    step={4}
                    value={activeOverlay.size}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        size: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Rotate</span>
                    <span className="font-mono tabular-nums">{activeOverlay.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={5}
                    value={activeOverlay.rotation ?? 0}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        rotation: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(activeOverlay.flip_x)}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      flip_x: e.target.checked,
                    })
                  }
                  className="rounded accent-amber-600"
                />
                Flip Sticker Left/Right
              </label>
            </div>
          )}

          {activeOverlay.type === 'graphic_asset' && (
            <div className="space-y-2 text-[11px]">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Size</span>
                    <span className="font-mono tabular-nums">{activeOverlay.size}px</span>
                  </div>
                  <input
                    type="range"
                    min={70}
                    max={760}
                    step={10}
                    value={activeOverlay.size}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        size: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-slate-500">
                    <span>Rotate</span>
                    <span className="font-mono tabular-nums">{activeOverlay.rotation ?? 0}°</span>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={45}
                    step={1}
                    value={activeOverlay.rotation ?? 0}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        rotation: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <select
                  value={activeOverlay.animation || 'none'}
                  onChange={(e) =>
                    onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                      animation: e.target.value as GraphicAssetOverlay['animation'],
                    })
                  }
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
                >
                  <option value="none">Still</option>
                  <option value="pop">Pop In</option>
                  <option value="float">Float</option>
                  <option value="pulse">Pulse</option>
                  <option value="shake">Shake</option>
                  <option value="spin">Spin</option>
                </select>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(activeOverlay.flip_x)}
                    onChange={(e) =>
                      onUpdateOverlay(safeShotIdx, selectedOverlayIndex, {
                        flip_x: e.target.checked,
                      })
                    }
                    className="rounded accent-amber-600"
                  />
                  Flip L/R
                </label>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 1: WYSIWYG SPEECH BUBBLE STUDIO                               */}
      {/* ===================================================================== */}
      {subTab === 'bubbles' && (
        <div className="space-y-3">
          {/* Live Interactive Comic Bubble Stage Preview */}
          <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-[radial-gradient(circle_at_50%_30%,#1e293b_0%,#0b1120_100%)] px-4 py-4 min-h-[104px] flex items-center justify-center overflow-hidden">
            <span className="absolute top-2 left-2.5 text-[9.5px] font-mono uppercase tracking-wider text-slate-400">
              Live Preview
            </span>
            {targetSpeaker && (
              <span className="absolute top-2 right-2.5 text-[9.5px] font-mono text-amber-300/90 truncate max-w-[55%]">
                → {project.sprites[targetSpeaker.id]?.label || targetSpeaker.id}
              </span>
            )}
            <div
              className="transition-transform duration-150 pt-2"
              style={{ transform: `rotate(${bubbleTilt}deg)` }}
            >
              <ComicSpeechBubble
                text={bubbleText}
                style={bubbleStyle}
                tail={bubbleTail}
                color={bubbleColor}
                compact
              />
            </div>
          </div>

          {/* 6 Visual SVG Bubble Shape Cards */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              Bubble Shape
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {SPEECH_BUBBLE_TEMPLATES.map((tpl) => {
                const active = bubbleStyle === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      setBubbleStyle(tpl.id);
                      setBubbleColor(tpl.defaultColor);
                    }}
                    className={`py-2 px-1.5 rounded-xl border flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      active
                        ? 'border-amber-500 bg-amber-500/12 text-amber-800 dark:text-amber-300 shadow-xs'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <BubbleShapeGlyph style={tpl.id} active={active} />
                    <span className="text-[10.5px] font-semibold leading-none">{tpl.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Smart Speaker Snap Selector */}
          {activeShot.actors.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  <UserCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  Snap Above Speaker
                </span>
                <span className="text-[10px] text-slate-400">Auto-aims tail</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeShot.actors.map((act, idx) => {
                  const selected = resolvedSpeakerIdx === idx;
                  return (
                    <button
                      key={`${act.id}-${idx}`}
                      type="button"
                      onClick={() => handleSelectSpeaker(idx)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                      }`}
                    >
                      {project.sprites[act.id]?.label || act.id}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleSelectSpeaker('free')}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                    resolvedSpeakerIdx === 'free'
                      ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  Center Stage
                </button>
              </div>
            </div>
          )}

          {/* Dialogue Input + 1-Click Shot Voiceover Chips */}
          <div className="space-y-1.5">
            <label
              htmlFor="speech-bubble-composer-input"
              className="block text-[11px] font-bold text-slate-700 dark:text-slate-300"
            >
              Dialogue Text
            </label>
            <input
              id="speech-bubble-composer-input"
              type="text"
              value={bubbleText}
              onChange={(e) => setBubbleText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isImeComposingEvent(e)) {
                  e.preventDefault();
                  handleDropSpeechBubble();
                }
              }}
              placeholder="Type dialogue or tap a VO line below..."
              className="w-full text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
            />
            <div className="flex flex-wrap gap-1 pt-0.5">
              {(voSuggestions.length > 0 ? voSuggestions : QUICK_PUNCHLINES).map((line) => (
                <button
                  key={line}
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setBubbleText(line);
                  }}
                  title={voSuggestions.length > 0 ? 'Use line from this shot’s voiceover' : 'Use comic punchline'}
                  className="max-w-full truncate px-2 py-0.5 text-[10px] font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-800 dark:hover:text-amber-300 transition-colors cursor-pointer"
                >
                  {voSuggestions.length > 0 ? `VO: “${line}”` : line}
                </button>
              ))}
            </div>
          </div>

          {/* Palette Swatches + Tail Compass + Animation & Tilt */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Ink Palette
              </span>
              <div className="flex items-center gap-1.5">
                {SPEECH_BUBBLE_PALETTES.map((pal) => (
                  <button
                    key={pal.id}
                    type="button"
                    title={pal.label}
                    aria-label={`Bubble palette ${pal.label}`}
                    onClick={() => {
                      playUiClick('soft');
                      setBubbleColor(pal.id);
                    }}
                    className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                      bubbleColor === pal.id
                        ? 'border-amber-600 scale-110 ring-2 ring-amber-400/45'
                        : 'border-slate-300 dark:border-slate-600 hover:scale-105'
                    }`}
                    style={{ backgroundColor: pal.swatch }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Tail Direction
              </span>
              <div className="grid grid-cols-5 gap-1">
                {TAIL_OPTIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    title={t.title}
                    disabled={bubbleStyle === 'scroll' || bubbleStyle === 'narration'}
                    onClick={() => {
                      playUiClick('soft');
                      setBubbleTail(t.id);
                    }}
                    className={`py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer disabled:opacity-35 ${
                      bubbleTail === t.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Entrance</label>
              <select
                aria-label="Bubble entrance animation"
                value={bubbleAnim}
                onChange={(e) => setBubbleAnim(e.target.value as SpeechBubbleAnimation)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs"
              >
                {BUBBLE_ANIM_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <div className="flex justify-between font-semibold text-slate-500 mb-1">
                <span>Comic Tilt</span>
                <button
                  type="button"
                  onClick={() => setBubbleTilt(0)}
                  className="inline-flex items-center gap-0.5 font-mono text-[10px] hover:text-amber-600 cursor-pointer"
                >
                  {bubbleTilt}°
                  {bubbleTilt !== 0 && <RotateCcw className="w-2.5 h-2.5" />}
                </button>
              </div>
              <input
                type="range"
                min={-14}
                max={14}
                step={1}
                value={bubbleTilt}
                onChange={(e) => setBubbleTilt(Number(e.target.value))}
                className="w-full"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleDropSpeechBubble}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-sm shadow-amber-600/20 active:scale-[0.99] transition-all cursor-pointer"
          >
            <MessageCircle className="w-4 h-4" aria-hidden="true" />
            Drop Speech Bubble on Stage
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: ILLUSTRATED COMIC PROPS & STICKER STUDIO                   */}
      {/* ===================================================================== */}
      {subTab === 'props' && (
        <div className="space-y-3">
          {/* 1-Click Scene Prop Combos */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
                <Wand2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                1-Click Scene Prop Kits
              </span>
              <span className="text-[10px] text-slate-400">Snaps to active actor</span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SCENE_PROP_COMBOS.map((combo) => {
                const p1 = getComicPropById(combo.previewPropIds[0]);
                const p2 = getComicPropById(combo.previewPropIds[1]);
                return (
                  <button
                    key={combo.id}
                    type="button"
                    onClick={() => handleDropCombo(combo)}
                    className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-all text-left flex items-center gap-2 cursor-pointer group"
                  >
                    <div className="relative w-8 h-7 shrink-0">
                      <div className="w-5.5 h-5.5 absolute top-0 left-0 transition-transform group-hover:-rotate-6">
                        {p1?.renderSvg()}
                      </div>
                      <div className="w-4.5 h-4.5 absolute bottom-0 right-0 transition-transform group-hover:rotate-12">
                        {p2?.renderSvg()}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-900 dark:text-slate-100 truncate">
                        {combo.label}
                      </div>
                      <div className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate">
                        {combo.subtitle}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sticker Finish Selector + Motion */}
          <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Sticker Finish
              </span>
              <select
                aria-label="New sticker animation"
                value={propAnim}
                onChange={(e) => setPropAnim(e.target.value as PropStickerOverlay['animation'])}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="float">Float</option>
                <option value="pulse">Pulse</option>
                <option value="shake">Shake</option>
                <option value="spin">Spin</option>
                <option value="none">Still</option>
              </select>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {PROP_BADGE_FINISHES.map((fin) => (
                <button
                  key={fin.id}
                  type="button"
                  title={fin.desc}
                  onClick={() => {
                    playUiClick('soft');
                    setPropBadge(fin.id);
                  }}
                  className={`py-1 px-1 rounded-lg border text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    propBadge === fin.id
                      ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-400 hover:border-slate-300'
                  }`}
                >
                  {fin.label}
                </button>
              ))}
            </div>
          </div>

          {/* Search & Category Pack Filter */}
          <div className="space-y-2">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Search illustrated comic props"
                value={propQuery}
                onChange={(e) => setPropQuery(e.target.value)}
                placeholder="Search crown, sword, shock, clue..."
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {COMIC_PROP_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setPropCategory(cat.id);
                  }}
                  className={`px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer ${
                    propCategory === cat.id
                      ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* Illustrated Vector Comic Sticker Grid */}
            <div className="grid grid-cols-4 gap-1.5">
              {filteredProps.map((prop) => (
                <button
                  key={prop.id}
                  type="button"
                  onClick={() => handleDropVectorProp(prop)}
                  title={`Drop ${prop.label} (${propBadge} finish)`}
                  className="p-2 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/70 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-500/10 transition-all flex flex-col items-center gap-1 cursor-pointer group"
                >
                  <div className="w-9 h-9 transition-transform duration-150 group-hover:scale-110">
                    <ComicStickerGraphic
                      propId={prop.id}
                      icon={prop.emojiFallback}
                      badge={propBadge}
                      compact
                    />
                  </div>
                  <span className="text-[9.5px] font-semibold text-slate-700 dark:text-slate-300 truncate w-full text-center">
                    {prop.label.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
            {filteredProps.length === 0 && (
              <p className="text-[11px] text-slate-500 text-center py-3">
                No illustrated props match “{propQuery}”. Try uploading a custom sticker below.
              </p>
            )}
          </div>

          {/* Custom PNG/SVG Upload + Quick Emoji Stamp */}
          <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                Custom Stamp or PNG Upload
              </span>
              <button
                type="button"
                onClick={() => customStickerInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
              >
                <Upload className="w-3 h-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Upload PNG/SVG
              </button>
            </div>

            <div className="grid grid-cols-6 gap-1">
              {CURATED_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleDropCustomEmoji(emoji)}
                  title={`Drop ${emoji} stamp`}
                  className="py-1 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 hover:border-amber-500 cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className="flex gap-1.5 text-xs">
              <input
                type="text"
                aria-label="Custom emoji or symbol"
                value={customEmoji}
                onChange={(e) => setCustomEmoji(e.target.value)}
                className="w-11 text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1 py-1.5"
              />
              <input
                type="text"
                aria-label="Optional sticker tag"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="Optional label tag..."
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => handleDropCustomEmoji(customEmoji)}
                className="px-3 py-1.5 font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 whitespace-nowrap cursor-pointer"
              >
                Drop
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: COMIC CALLOUT ARTWORKS, FX PACK & BURSTS                   */}
      {/* ===================================================================== */}
      {subTab === 'fx' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Comic Callout Artworks
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {CALLOUT_GRAPHIC_ASSETS.map((asset) => (
                <button
                  key={asset.id}
                  type="button"
                  onClick={() => onAddGraphicAsset(asset)}
                  title={`Add ${asset.label} artwork`}
                  className="p-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950/85 hover:border-amber-500 transition-colors flex flex-col items-center gap-1 cursor-pointer"
                >
                  <img
                    src={asset.src}
                    alt={asset.label}
                    className="h-10 w-full object-contain"
                  />
                  <span className="text-[9.5px] font-bold text-amber-300 truncate w-full text-center">
                    + {asset.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Comic FX Studio Pack
            </span>
            <div className="grid grid-cols-5 gap-1.5">
              {COMIC_FX_ASSETS.map((fx) => (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => onAddGraphicAsset(fx)}
                  title={`Add ${fx.label}`}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 flex flex-col items-center gap-0.5 cursor-pointer"
                >
                  <img src={fx.src} alt={fx.label} className="w-7 h-7 object-contain" />
                  <span className="text-[9px] text-slate-600 dark:text-slate-400 truncate w-full text-center">
                    {fx.label.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
              Text Bursts &amp; Callout Banners
            </span>
            <div className="flex flex-wrap gap-1">
              {QUICK_BURSTS.map((txt) => (
                <button
                  key={txt}
                  type="button"
                  onClick={() => {
                    onAddBurst(txt);
                    if (autoPairSfx) auditionStudioSfx('boom', 0.65);
                  }}
                  className="px-2 py-0.5 text-[10px] font-extrabold rounded border border-amber-400/60 bg-amber-400/15 text-amber-800 dark:text-amber-300 hover:bg-amber-400/30 cursor-pointer"
                >
                  + {txt}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5 text-xs">
              <input
                type="text"
                aria-label="Burst text"
                value={burstText}
                onChange={(e) => setBurstText(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => onAddBurst(burstText)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                <Zap className="w-3 h-3 text-amber-500" aria-hidden="true" />
                Burst
              </button>
            </div>
            <div className="flex gap-1.5 text-xs">
              <input
                type="text"
                aria-label="Callout banner text"
                value={calloutText}
                onChange={(e) => setCalloutText(e.target.value)}
                className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2.5 py-1.5"
              />
              <button
                type="button"
                onClick={() => onAddCallout(calloutText)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                <Sparkles className="w-3 h-3 text-amber-500" aria-hidden="true" />
                Callout
              </button>
              <button
                type="button"
                onClick={onAddCorkboardPin}
                title="Add corkboard pin card"
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold cursor-pointer"
              >
                <Pin className="w-3 h-3 text-rose-500" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ALWAYS-VISIBLE SHOT OVERLAY LAYERS STRIP                              */}
      {/* ===================================================================== */}
      {overlays.length > 0 && (
        <div className="space-y-1.5 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-slate-100">
              <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              On Stage ({overlays.length})
            </span>
            <span className="text-[10px] text-slate-400">Click to edit · Drag corner to resize</span>
          </div>
          <div className="space-y-1 max-h-[155px] overflow-y-auto studio-scroll pr-0.5">
            {overlays.map((ov, i) => {
              const propDef = ov.type === 'prop_sticker' ? getComicPropById(ov.propId) : undefined;
              const label =
                ov.type === 'speech_bubble'
                  ? `Bubble: ${ov.text}`
                  : ov.type === 'prop_sticker'
                    ? `${propDef ? propDef.label : ov.customSrc ? ov.label || 'Custom Sticker' : `${ov.icon} ${ov.label || 'Emoji Sticker'}`}`
                    : ov.type === 'graphic_asset'
                      ? ov.label
                      : ov.type === 'callout'
                        ? ov.main
                        : ov.type === 'sfx_burst'
                          ? ov.text
                          : ov.note;
              const badge =
                ov.type === 'speech_bubble'
                  ? ov.style
                  : ov.type === 'prop_sticker'
                    ? !ov.propId && !ov.customSrc
                      ? 'emoji'
                      : ov.badge || 'sticker'
                    : ov.type === 'graphic_asset'
                      ? 'art'
                      : 'fx';
              return (
                <div
                  key={i}
                  onClick={() => onSelectOverlayIndex(i)}
                  className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 text-[11.5px] transition-colors cursor-pointer ${
                    selectedOverlayIndex === i
                      ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-500/15 text-slate-950 dark:text-white'
                      : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[9.5px] font-mono uppercase tracking-wider text-slate-400 shrink-0">
                      {badge}
                    </span>
                    <span className="truncate font-medium">{label}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete overlay ${i + 1}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemoveOverlay(safeShotIdx, i);
                    }}
                    className="text-slate-400 hover:text-rose-500 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
