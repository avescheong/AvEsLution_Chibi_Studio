import type {
  CaptionChunk,
  GraphicAssetOverlay,
  PropStickerOverlay,
  ShotOverlay,
  SpeechBubbleColor,
  SpeechBubbleOverlay,
  StageActor,
} from '../types/studio';

export interface SpeakerBubblePlacement {
  x: number;
  y: number;
  tail: SpeechBubbleOverlay['tail'];
}

/**
 * Computes an ideal, collision-resistant speech bubble position above a target
 * speaker actor on the 1920x1080 stage canvas and automatically chooses a tail
 * pointing straight toward the character's head without clipping off-screen.
 */
export function computeSpeakerBubblePlacement(
  actor: StageActor | undefined,
  existingBubbleCount = 0,
): SpeakerBubblePlacement {
  if (!actor) {
    const staggerX = ((existingBubbleCount % 3) - 1) * 320;
    const staggerY = Math.floor(existingBubbleCount / 3) * 140;
    return {
      x: Math.max(280, Math.min(1640, 960 + staggerX)),
      y: Math.max(150, Math.min(720, 260 + staggerY)),
      tail: staggerX >= 0 ? 'bottom-left' : 'bottom-right',
    };
  }

  // First bubble sits on the roomier side; subsequent bubbles alternate left/right so they never pile up
  const primaryRight = actor.x < 1040;
  const placeRight = existingBubbleCount % 2 === 0 ? primaryRight : !primaryRight;
  const horizontalSpread = existingBubbleCount === 0 ? 250 : 285 + Math.floor(existingBubbleCount / 2) * 70;
  const x = Math.round(
    Math.max(260, Math.min(1660, actor.x + (placeRight ? horizontalSpread : -horizontalSpread))),
  );

  // Place comfortably above shoulder/head level with clean vertical separation across pairs
  const headY = actor.y - actor.height;
  const verticalOffset = existingBubbleCount === 0 ? -75 : existingBubbleCount === 1 ? -15 : 85;
  const y = Math.round(Math.max(135, Math.min(540, headY + verticalOffset)));

  // Tail always points back toward the speaker's horizontal position
  const tail: SpeechBubbleOverlay['tail'] = x >= actor.x ? 'bottom-left' : 'bottom-right';

  return { x, y, tail };
}

/**
 * Extracts crisp, punchy dialogue suggestions from the active shot's synced
 * voiceover captions so creators can drop spoken comic bubbles in 1 click.
 */
export function extractShotDialogueSuggestions(
  captions: CaptionChunk[],
  shotStart: number,
  shotEnd: number,
  maxSuggestions = 4,
): string[] {
  const overlapping = captions.filter(
    (c) => c.end > shotStart + 0.05 && c.start < shotEnd - 0.05,
  );
  const seen = new Set<string>();
  const results: string[] = [];

  for (const chunk of overlapping) {
    const cleaned = chunk.text.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 3) continue;
    const truncated =
      cleaned.length > 44 ? `${cleaned.slice(0, 41).trimEnd()}…` : cleaned;
    const key = truncated.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      results.push(truncated);
      if (results.length >= maxSuggestions) break;
    }
  }

  return results;
}

/**
 * Pure drag-to-resize math for stage overlays (bubbles scale 0.65..1.85,
 * stickers resize 48..280px, graphic assets resize 70..780px).
 */
export function computeOverlayResizePatch(
  overlay: ShotOverlay,
  origSizeOrScale: number,
  dxStage: number,
  dyStage: number,
): Partial<SpeechBubbleOverlay> | Partial<PropStickerOverlay> | Partial<GraphicAssetOverlay> | null {
  const delta = (dxStage + dyStage) * 0.5;

  if (overlay.type === 'speech_bubble') {
    const nextScale = Number(
      Math.max(0.65, Math.min(1.85, origSizeOrScale + delta / 260)).toFixed(2),
    );
    return { scale: nextScale };
  }

  if (overlay.type === 'prop_sticker') {
    const nextSize = Math.round(Math.max(48, Math.min(280, origSizeOrScale + delta * 0.65)));
    return { size: nextSize };
  }

  if (overlay.type === 'graphic_asset') {
    const nextSize = Math.round(Math.max(70, Math.min(780, origSizeOrScale + delta * 0.85)));
    return { size: nextSize };
  }

  return null;
}

export interface PropFilterableItem {
  id: string;
  label: string;
  category: string;
  tags: string[];
}

/**
 * Filters illustrated comic props by category ('all' or specific pack id)
 * and free-text query across label, category, and tags.
 */
export function filterComicProps<T extends PropFilterableItem>(
  items: T[],
  category: string,
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  return items.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.tags.some((t) => t.toLowerCase().includes(q))
    );
  });
}

export const SPEECH_BUBBLE_PALETTES: Array<{
  id: SpeechBubbleColor;
  label: string;
  fill: string;
  stroke: string;
  text: string;
  shadow: string;
  accent: string;
  swatch: string;
}> = [
  {
    id: 'white',
    label: 'Comic Ink',
    fill: '#FFFFFF',
    stroke: '#0F172A',
    text: '#0F172A',
    shadow: '#0F172A',
    accent: '#F59E0B',
    swatch: '#FFFFFF',
  },
  {
    id: 'cream',
    label: 'Manga Cream',
    fill: '#FEF3C7',
    stroke: '#451A03',
    text: '#451A03',
    shadow: '#451A03',
    accent: '#D97706',
    swatch: '#FEF3C7',
  },
  {
    id: 'gold',
    label: 'Imperial Gold',
    fill: '#FCD34D',
    stroke: '#0F172A',
    text: '#0F172A',
    shadow: '#0F172A',
    accent: '#FFFFFF',
    swatch: '#FCD34D',
  },
  {
    id: 'sky',
    label: 'Electric Sky',
    fill: '#E0F2FE',
    stroke: '#0C4A6E',
    text: '#0C4A6E',
    shadow: '#0C4A6E',
    accent: '#0284C7',
    swatch: '#38BDF8',
  },
  {
    id: 'crimson',
    label: 'Alert Red',
    fill: '#E11D48',
    stroke: '#0F172A',
    text: '#FFFFFF',
    shadow: '#0F172A',
    accent: '#FDE047',
    swatch: '#E11D48',
  },
  {
    id: 'dark',
    label: 'Obsidian',
    fill: '#0F172A',
    stroke: '#F59E0B',
    text: '#F8FAFC',
    shadow: '#020617',
    accent: '#FBBF24',
    swatch: '#0F172A',
  },
];

export function getBubblePalette(color?: SpeechBubbleColor) {
  return (
    SPEECH_BUBBLE_PALETTES.find((p) => p.id === color) || SPEECH_BUBBLE_PALETTES[0]
  );
}
