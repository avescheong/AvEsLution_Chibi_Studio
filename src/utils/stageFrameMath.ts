import type {
  ImpactCue,
  ImpactStyle,
  PropStickerBadge,
  ShakeCue,
  ShotOverlay,
  StageActor,
  StoryboardShot,
} from '../types/studio';
import { applyMutualEyeLineFacing } from './storyboardStaging';

export { applyMutualEyeLineFacing };

/**
 * Resolves live stage actor facing with 1-to-1 parity to the Python v4.3.5 renderer.
 * When two actors share a shot (and neither has `lockFacing: true`), each actor
 * automatically faces toward the other based on sprite `naturalFacing` (`1` = right, `-1` = left).
 */
export function resolveStageActorsWithMutualFacing<T extends StageActor>(
  actors: T[],
  spritesOrFacings?: Record<string, (1 | -1) | { naturalFacing?: 1 | -1 } | undefined>,
): T[] {
  if (!Array.isArray(actors) || actors.length < 2) {
    return Array.isArray(actors) ? actors : [];
  }
  const naturalFacings: Record<string, 1 | -1> = {};
  if (spritesOrFacings) {
    for (const [id, entry] of Object.entries(spritesOrFacings)) {
      if (entry === -1 || entry === 1) {
        naturalFacings[id] = entry;
      } else if (entry && (entry.naturalFacing === -1 || entry.naturalFacing === 1)) {
        naturalFacings[id] = entry.naturalFacing;
      }
    }
  }
  return applyMutualEyeLineFacing(actors, naturalFacings);
}

export interface VectorPropMeta {
  id: string;
  label: string;
  emojiFallback: string;
  aliases: string[];
  defaultAnim: 'none' | 'float' | 'pulse' | 'spin' | 'shake';
}

/**
 * Pure metadata catalog matching all 20 hand-inked vector stickers in `src/data/comicProps.tsx`.
 * Kept free of JSX/DOM imports so parsers, auto-choreographers, and Node unit tests can use it directly.
 */
export const STAGE_VECTOR_PROP_META: VectorPropMeta[] = [
  { id: 'imperial_crown', label: 'Imperial Crown', emojiFallback: '👑', aliases: ['crown', 'king', 'queen', 'royal_crown', 'emperor_crown'], defaultAnim: 'float' },
  { id: 'golden_scroll', label: 'Royal Decree', emojiFallback: '📜', aliases: ['scroll', 'decree', 'royal_scroll', 'treaty'], defaultAnim: 'float' },
  { id: 'gold_coins', label: 'Treasure Stack', emojiFallback: '💰', aliases: ['coins', 'treasure', 'gold', 'money'], defaultAnim: 'pulse' },
  { id: 'laurel_wreath', label: 'Victory Wreath', emojiFallback: '🏆', aliases: ['wreath', 'trophy', 'victory', 'laurel'], defaultAnim: 'float' },
  { id: 'hourglass', label: 'Sands of Time', emojiFallback: '⏳', aliases: ['time', 'sands', 'clock', 'countdown'], defaultAnim: 'float' },
  { id: 'gladius_sword', label: 'Hero Blade', emojiFallback: '⚔️', aliases: ['sword', 'blade', 'weapon', 'staff', 'battle'], defaultAnim: 'shake' },
  { id: 'iron_shield', label: 'Battle Shield', emojiFallback: '🛡️', aliases: ['shield', 'armor', 'defense', 'guard'], defaultAnim: 'pulse' },
  { id: 'comic_flame', label: 'Blaze Fire', emojiFallback: '🔥', aliases: ['fire', 'flame', 'blaze', 'burn', 'inferno'], defaultAnim: 'pulse' },
  { id: 'lightning_bolt', label: 'Zeus Bolt', emojiFallback: '⚡', aliases: ['lightning', 'bolt', 'thunder', 'electric', 'zap'], defaultAnim: 'shake' },
  { id: 'explosion_boom', label: 'Impact Burst', emojiFallback: '💥', aliases: ['boom', 'explosion', 'crash', 'impact', 'burst'], defaultAnim: 'pulse' },
  { id: 'comic_alert', label: 'Shock Alert!', emojiFallback: '❗', aliases: ['alert', 'exclamation', 'shock', 'warning', 'gasp'], defaultAnim: 'shake' },
  { id: 'comic_question', label: 'Huh?! Mark', emojiFallback: '❓', aliases: ['question', 'huh', 'confused', 'mystery'], defaultAnim: 'float' },
  { id: 'sweat_drop', label: 'Nervous Sweat', emojiFallback: '💧', aliases: ['sweat', 'drop', 'nervous', 'panic', 'water'], defaultAnim: 'float' },
  { id: 'anger_vein', label: 'Anime Rage', emojiFallback: '💢', aliases: ['anger', 'rage', 'vein', 'mad', 'furious'], defaultAnim: 'shake' },
  { id: 'sparkle_star', label: 'Hero Sparkle', emojiFallback: '✨', aliases: ['star_sparkle', 'sparkle', 'star', 'magic', 'shine', 'twinkle'], defaultAnim: 'pulse' },
  { id: 'heart_burst', label: 'Heart Pop', emojiFallback: '❤️', aliases: ['heart', 'love', 'romance'], defaultAnim: 'pulse' },
  { id: 'idea_bulb', label: 'Eureka Bulb', emojiFallback: '💡', aliases: ['idea', 'bulb', 'lightbulb', 'eureka', 'genius'], defaultAnim: 'pulse' },
  { id: 'spyglass', label: 'Spyglass Clue', emojiFallback: '🔍', aliases: ['magnifying_glass', 'clue', 'search', 'investigate'], defaultAnim: 'float' },
  { id: 'wax_letter', label: 'Secret Letter', emojiFallback: '✉️', aliases: ['letter', 'envelope', 'mail', 'message'], defaultAnim: 'float' },
  { id: 'skull_stamp', label: 'Danger Skull', emojiFallback: '💀', aliases: ['skull', 'danger', 'doom', 'poison', 'trap'], defaultAnim: 'shake' },
];

export function resolveVectorPropMeta(
  rawPropId?: unknown,
  rawIcon?: unknown,
  rawLabel?: unknown,
): VectorPropMeta | undefined {
  const cleanId = String(rawPropId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (cleanId) {
    const exact = STAGE_VECTOR_PROP_META.find((p) => p.id === cleanId);
    if (exact) return exact;
    const alias = STAGE_VECTOR_PROP_META.find((p) => p.aliases.includes(cleanId));
    if (alias) return alias;
    const partial = STAGE_VECTOR_PROP_META.find(
      (p) => p.id.includes(cleanId) || cleanId.includes(p.id) || p.aliases.some((a) => cleanId.includes(a)),
    );
    if (partial) return partial;
  }

  const iconStr = String(rawIcon || '').trim();
  if (iconStr) {
    const byEmoji = STAGE_VECTOR_PROP_META.find(
      (p) => p.emojiFallback === iconStr || iconStr.startsWith(p.emojiFallback.slice(0, 1)) && p.emojiFallback === iconStr.replace(/\uFE0F/g, ''),
    );
    if (byEmoji) return byEmoji;
    const stripped = iconStr.replace(/\uFE0F/g, '');
    const byStripped = STAGE_VECTOR_PROP_META.find(
      (p) => p.emojiFallback.replace(/\uFE0F/g, '') === stripped,
    );
    if (byStripped) return byStripped;
  }

  const cleanLabel = String(rawLabel || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (cleanLabel) {
    return STAGE_VECTOR_PROP_META.find(
      (p) =>
        p.id === cleanLabel ||
        p.aliases.some((a) => cleanLabel.includes(a)),
    );
  }
  return undefined;
}

export function normalizePropStickerBadge(
  rawBadge: unknown,
  hasVectorProp: boolean,
): PropStickerBadge | undefined {
  const b = String(rawBadge || '').trim().toLowerCase();
  if (b === 'diecut' || b === 'die_cut' || b === 'die-cut' || b === 'sticker' || b === 'vinyl') {
    return 'diecut';
  }
  if (b === 'comic' || b === 'badge' || b === 'medallion') {
    return 'comic';
  }
  if (b === 'glow' || b === 'rim_glow' || b === 'backlight') {
    return 'glow';
  }
  if (b === 'clean' || b === 'none' || b === 'flat') {
    return 'clean';
  }
  return hasVectorProp ? 'diecut' : undefined;
}

export function easeCameraProgress(
  u: number,
  ease?: 'linear' | 'ease_out' | 'ease_in_out',
): number {
  const c = Math.max(0, Math.min(1, u));
  if (ease === 'ease_out') return 1 - Math.pow(1 - c, 3);
  if (ease === 'ease_in_out') {
    return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
  }
  return c;
}

export interface ShotCameraTransform {
  zoom: number;
  panX: number;
  panY: number;
  entryBlurPx: number;
}

/**
 * Computes exact camera zoom, panX, panY (in 1920x1080 virtual stage px), and
 * whip-pan entry motion blur for both LiveChibiPreview and Browser Video Export.
 */
export function computeShotCameraTransform(
  shot: Pick<StoryboardShot, 'camera' | 'transition'>,
  shotT: number,
  shotDur: number,
): ShotCameraTransform {
  const span = Math.max(0.1, shotDur);
  const prog = Math.max(0, Math.min(1, shotT / span));
  const eased = easeCameraProgress(prog, shot.camera?.ease);
  const [z0, z1] = shot.camera?.zoom ?? [1, 1.08];
  const [px0, px1] = shot.camera?.pan_x ?? [0, 0];
  const [py0, py1] = shot.camera?.pan_y ?? [0, 0];

  let zoom = z0 + (z1 - z0) * eased;
  let panX = px0 + (px1 - px0) * eased;
  const panY = py0 + (py1 - py0) * eased;
  let entryBlurPx = 0;

  if (shot.transition && shot.transition !== 'cut' && shotT >= 0 && shotT < 0.16) {
    const rem = 1 - shotT / 0.16;
    if (shot.transition === 'zoom_punch') {
      zoom += 0.08 * rem;
    } else if (shot.transition === 'whip_right') {
      panX -= 110 * rem;
    } else {
      panX += 110 * rem;
    }
    if (shot.transition !== 'zoom_punch' && shotT < 0.14) {
      entryBlurPx = Number((2.5 * (1 - shotT / 0.14)).toFixed(2));
    }
  }

  return { zoom, panX, panY, entryBlurPx };
}

export interface ActorMotionTransform {
  translateX: number; // in 1920x1080 virtual px
  translateY: number; // in 1920x1080 virtual px
  rotateDeg: number;
  scaleY: number;
}

/**
 * Shared actor motion solver supporting all 10 Stage Planning motions plus lipsync
 * without legacy `actor.bounce` hijacking explicit motion styles.
 */
export function computeActorMotionState(
  actor: Pick<StageActor, 'motion' | 'bounce' | 'flip_x' | 'lipsync'>,
  t: number,
  shotProg: number,
  isSpeaking = false,
): ActorMotionTransform {
  const motion = actor.motion || (actor.bounce ? 'bounce' : 'breathe');
  let translateX = 0;
  let translateY = 0;
  let rotateDeg = 0;
  let scaleY = 1;

  if (motion === 'hop') {
    translateY = -Math.abs(Math.sin(t * 7)) * 18;
  } else if (motion === 'bounce') {
    translateY = Math.sin(t * 5) * 10;
  } else if (motion === 'float') {
    translateY = Math.sin(t * 2.4) * 12;
  } else if (motion === 'shiver') {
    translateX = Math.sin(t * 32) * 5;
  } else if (motion === 'leap') {
    const arc = Math.sin(Math.max(0, Math.min(1, shotProg)) * Math.PI);
    translateY = -arc * 54;
    rotateDeg = arc * (actor.flip_x ? -8 : 8);
  } else if (motion === 'walk_in_left') {
    translateX = (1 - Math.min(1, Math.max(0, shotProg) * 2.2)) * -140;
    translateY = -Math.abs(Math.sin(t * 9)) * 8;
  } else if (motion === 'walk_in_right') {
    translateX = (1 - Math.min(1, Math.max(0, shotProg) * 2.2)) * 140;
    translateY = -Math.abs(Math.sin(t * 9)) * 8;
  } else if (motion === 'sway') {
    rotateDeg = Math.sin(t * 3) * 5;
  } else if (motion === 'breathe') {
    scaleY = 1 + Math.sin(t * 3) * 0.018;
  }

  if (actor.lipsync && isSpeaking) {
    const lipPulse = Math.abs(Math.sin(t * 14));
    translateY -= lipPulse * 4;
    scaleY *= 1 + lipPulse * 0.032;
  }

  return {
    translateX: Number(translateX.toFixed(2)),
    translateY: Number(translateY.toFixed(2)),
    rotateDeg: Number(rotateDeg.toFixed(2)),
    scaleY: Number(scaleY.toFixed(4)),
  };
}

export interface OverlayTimingState {
  visible: boolean;
  localT: number;
  popScale: number;
}

/**
 * Evaluates delayed overlay entrance (`ov.at`) and pop-in overshoot curve.
 */
export function computeOverlayTimingState(
  overlay: ShotOverlay,
  shotT: number,
): OverlayTimingState {
  const at =
    'at' in overlay && typeof overlay.at === 'number' && Number.isFinite(overlay.at)
      ? Math.max(0, overlay.at)
      : 0;
  const localT = shotT - at;
  if (localT < 0) {
    return { visible: false, localT, popScale: 0 };
  }
  const p = Math.min(1, localT / 0.25);
  const popScale = p < 0.7 ? 0.5 + (p / 0.7) * 0.68 : 1.18 - ((p - 0.7) / 0.3) * 0.18;
  return {
    visible: true,
    localT,
    popScale: Number(popScale.toFixed(3)),
  };
}

/**
 * Evaluates active camera shake cues at time `t` (in virtual 1920x1080 pixels).
 */
export function computeShakeOffset(
  shakes: ShakeCue[],
  t: number,
): { dx: number; dy: number; active: boolean } {
  for (const sh of shakes || []) {
    const dur = Math.max(0.18, (sh.frames || 8) / 30);
    const dt = t - sh.t;
    if (dt >= -0.02 && dt <= dur) {
      const decay = 1 - Math.max(0, dt) / dur;
      const amp = Math.min(28, Math.max(4, sh.amp || 12)) * decay;
      return {
        dx: Number((Math.sin(t * 95) * amp).toFixed(2)),
        dy: Number((Math.cos(t * 115) * amp * 0.75).toFixed(2)),
        active: true,
      };
    }
  }
  return { dx: 0, dy: 0, active: false };
}

/**
 * Evaluates active impact flash / chromatic cues at time `t`.
 */
export function computeImpactFlash(
  impacts: ImpactCue[],
  t: number,
): { style: ImpactStyle; intensity: number } | null {
  for (const imp of impacts || []) {
    if (!imp.style || imp.style === 'none') continue;
    const dist = Math.abs(t - imp.t);
    if (dist <= 0.18) {
      const intensity = Number((1 - dist / 0.18).toFixed(3));
      return { style: imp.style, intensity };
    }
  }
  return null;
}

/**
 * Wraps text into balanced multi-line arrays for Canvas bubbles and captions
 * so long text never squishes horizontally or overflows 16:9 / 9:16 frames.
 */
export function wrapTextToLines(
  text: string,
  maxWidth: number,
  measureWidth: (s: string) => number,
  maxLines = 3,
): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (let wi = 0; wi < words.length; wi++) {
    const word = words[wi];
    const candidate = current ? `${current} ${word}` : word;
    if (!current || measureWidth(candidate) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) {
        const rest = words.slice(wi).join(' ');
        if (rest) {
          lines.push(rest);
          current = '';
        }
        break;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}
