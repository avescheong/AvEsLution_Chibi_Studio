import { renderToStaticMarkup } from 'react-dom/server';
import type {
  ChibiProject,
  ParallaxType,
  SfxType,
  SpeechBubbleOverlay,
  StageActor,
  StoryboardShot,
} from '../types/studio';
import { getComicPropById } from '../data/comicProps';
import { computeActorTransitionState } from './actorTransitions';
import { getBubblePalette } from './stageOverlays';
import {
  computeActorMotionState,
  computeImpactFlash,
  computeOverlayTimingState,
  computeShakeOffset,
  computeShotCameraTransform,
  resolveStageActorsWithMutualFacing,
  wrapTextToLines,
} from './stageFrameMath';
import { synthesizeStudioSfx } from './sfx';

export interface BrowserRenderProgress {
  percent: number;
  currentTimeSec: number;
  totalSec: number;
  stage: 'preparing' | 'rendering' | 'encoding' | 'done' | 'cancelled' | 'error';
  message: string;
}

export interface BrowserRenderResult {
  blob: Blob;
  url: string;
  filename: string;
  mimeType: string;
  durationSec: number;
  sizeMb: number;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function loadVectorPropImage(propId: string): Promise<HTMLImageElement | null> {
  const def = getComicPropById(propId);
  if (!def) return Promise.resolve(null);
  try {
    let markup = renderToStaticMarkup(def.renderSvg());
    if (!markup.includes('xmlns=')) {
      markup = markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    return loadImage(dataUrl);
  } catch {
    return Promise.resolve(null);
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawForegroundParallax(
  ctx: CanvasRenderingContext2D,
  mode: ParallaxType | undefined,
  t: number,
  width: number,
  height: number,
) {
  if (!mode || mode === 'none') return;
  ctx.save();

  if (mode === 'speedlines') {
    const cx = width / 2;
    const cy = height / 2;
    const maxR = Math.hypot(width, height) * 0.65;
    for (let i = 0; i < 18; i++) {
      const deg = i * 20 + ((t * 48) % 20);
      const rad = (deg * Math.PI) / 180;
      const innerR = maxR * (0.48 + ((i * 7) % 5) * 0.04);
      const grad = ctx.createLinearGradient(
        cx + Math.cos(rad) * innerR,
        cy + Math.sin(rad) * innerR,
        cx + Math.cos(rad) * maxR,
        cy + Math.sin(rad) * maxR,
      );
      grad.addColorStop(0, 'rgba(255,255,255,0)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1, 'rgba(255,255,255,0.68)');
      ctx.strokeStyle = grad;
      ctx.lineWidth = i % 3 === 0 ? 3 : 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * innerR, cy + Math.sin(rad) * innerR);
      ctx.lineTo(cx + Math.cos(rad) * maxR, cy + Math.sin(rad) * maxR);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const count = mode === 'clouds' ? 7 : 12;
  for (let i = 0; i < count; i++) {
    const speedX = mode === 'embers' || mode === 'petals' ? 9 : mode === 'clouds' ? 5 : 4;
    const pxFrac = (((i * 17 + t * speedX) % 100) + 100) % 100;
    const pyFrac =
      mode === 'embers' || mode === 'bubbles'
        ? (((i * 21 - t * 14) % 100) + 100) % 100
        : (((i * 23 + t * 8) % 100) + 100) % 100;
    const x = (pxFrac / 100) * width;
    const y = (pyFrac / 100) * height;

    if (mode === 'clouds') {
      const rw = width * (0.09 + (i % 3) * 0.03);
      const rh = height * 0.045;
      const g = ctx.createRadialGradient(x, y, 4, x, y, rw);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.28)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rw, rh, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mode === 'petals') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 1.4 + i);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(249, 168, 212, 0.82)' : 'rgba(254, 205, 211, 0.78)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 7, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (mode === 'bubbles') {
      const r = 6 + (i % 4) * 3;
      ctx.fillStyle = 'rgba(186, 230, 253, 0.18)';
      ctx.strokeStyle = 'rgba(165, 243, 252, 0.78)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (mode === 'embers' || mode === 'sparks') {
      const r = 2.6 + (i % 3) * 1.4;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 191, 36, 0.88)' : 'rgba(249, 115, 22, 0.85)';
      ctx.shadowColor = 'rgba(251, 146, 60, 0.9)';
      ctx.shadowBlur = 8;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
    } else if (mode === 'sparkles') {
      const r = 3.5 + Math.sin(t * 4 + i) * 1.5;
      ctx.fillStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.8);
      ctx.lineTo(x + r * 0.55, y - r * 0.55);
      ctx.lineTo(x + r * 1.8, y);
      ctx.lineTo(x + r * 0.55, y + r * 0.55);
      ctx.lineTo(x, y + r * 1.8);
      ctx.lineTo(x - r * 0.55, y + r * 0.55);
      ctx.lineTo(x - r * 1.8, y);
      ctx.lineTo(x - r * 0.55, y - r * 0.55);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
      ctx.beginPath();
      ctx.arc(x, y, 2.5 + (i % 2), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawActorEmoteBadge(
  ctx: CanvasRenderingContext2D,
  emote: StageActor['emote'],
  x: number,
  y: number,
  scale: number,
) {
  if (!emote || emote === 'none') return;
  const bgMap: Record<string, string> = {
    anger: '#DC2626',
    sweat: '#0EA5E9',
    sparkle: '#FBBF24',
    shock: '#FACC15',
    question: '#4F46E5',
    heart: '#F43F5E',
  };
  const bg = bgMap[emote];
  if (!bg) return;

  const r = Math.max(14, 19 * scale);
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = bg;
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (emote === 'sparkle') {
    const s = r * 0.62;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.quadraticCurveTo(s * 0.16, -s * 0.16, s, 0);
    ctx.quadraticCurveTo(s * 0.16, s * 0.16, 0, s);
    ctx.quadraticCurveTo(-s * 0.16, s * 0.16, -s, 0);
    ctx.quadraticCurveTo(-s * 0.16, -s * 0.16, 0, -s);
    ctx.closePath();
    ctx.fill();
  } else if (emote === 'shock') {
    // Crisp jagged lightning bolt
    const s = r * 0.62;
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.moveTo(s * 0.18, -s);
    ctx.lineTo(-s * 0.52, s * 0.08);
    ctx.lineTo(s * 0.04, s * 0.08);
    ctx.lineTo(-s * 0.22, s);
    ctx.lineTo(s * 0.52, -s * 0.12);
    ctx.lineTo(-s * 0.04, -s * 0.12);
    ctx.closePath();
    ctx.fill();
  } else if (emote === 'anger') {
    // Classic 4-corner comic anger vein
    const a = r * 0.2;
    const b = r * 0.56;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = Math.max(2, r * 0.16);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      ctx.beginPath();
      ctx.moveTo(sx * b, sy * a);
      ctx.quadraticCurveTo(sx * a, sy * a, sx * a, sy * b);
      ctx.stroke();
    }
  } else if (emote === 'sweat') {
    // Crisp anime water drop with white sheen
    const s = r * 0.58;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.72, 0, s * 0.72, s * 0.92, 0, s * 0.92);
    ctx.bezierCurveTo(-s * 0.72, s * 0.92, -s * 0.72, 0, 0, -s);
    ctx.closePath();
    ctx.fill();
  } else if (emote === 'heart') {
    const s = r * 0.55;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(0, s * 0.85);
    ctx.bezierCurveTo(-s * 1.25, s * 0.1, -s * 1.05, -s * 0.9, 0, -s * 0.25);
    ctx.bezierCurveTo(s * 1.05, -s * 0.9, s * 1.25, s * 0.1, 0, s * 0.85);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(r * 1.15)}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 1);
  }
  ctx.restore();
}

function drawComicBubbleOnCanvas(
  ctx: CanvasRenderingContext2D,
  ov: SpeechBubbleOverlay,
  cx: number,
  cy: number,
  maxWidth: number,
  baseScale: number,
  animTransform: { scale: number; dy: number; rotDeg: number },
) {
  const palette = getBubblePalette(ov.color);
  const scale = (ov.scale ?? 1) * baseScale * animTransform.scale;
  const text = ov.text.trim();
  if (!text || scale <= 0.05) return;

  ctx.save();
  ctx.translate(cx, cy + animTransform.dy);
  const totalRot = (ov.rotation ?? 0) + animTransform.rotDeg;
  if (totalRot) {
    ctx.rotate((totalRot * Math.PI) / 180);
  }
  ctx.scale(scale, scale);

  const isShout = ov.style === 'shout';
  const isThought = ov.style === 'thought';
  const isWhisper = ov.style === 'whisper';
  const isScroll = ov.style === 'scroll';
  const isNarration = ov.style === 'narration';

  const displayText = isShout ? text.toUpperCase() : text;
  const fontSize = isShout ? 18 : isWhisper ? 16 : 18;
  const lineHeight = Math.round(fontSize * 1.24);
  const fontFamily = isScroll
    ? 'Georgia, serif'
    : '"Plus Jakarta Sans", system-ui, sans-serif';
  const fontStyle = isThought || isWhisper ? 'italic ' : '';
  const fontWeight = isShout ? '900' : isWhisper ? '600' : '800';
  ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;

  const padX = isShout ? 36 : isScroll ? 28 : 22;
  const maxInnerW = Math.max(120, maxWidth / Math.max(0.55, scale) - padX * 2);
  const lines = wrapTextToLines(displayText, maxInnerW, (s) => ctx.measureText(s).width, 3);
  const widestLine = lines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
  const boxW = Math.max(136, Math.min(maxInnerW + padX * 2, widestLine + padX * 2));
  const textBlockH = lines.length * lineHeight;
  const padY = isShout ? 20 : isThought ? 18 : 14;
  const boxH = Math.max(isShout ? 58 : 46, textBlockH + padY * 2);
  const x = -boxW / 2;
  const y = -boxH / 2;

  if (isShout) {
    const spikes = 16;
    const rxOuter = boxW * 0.62;
    const ryOuter = boxH * 0.74;
    const rxInner = boxW * 0.49;
    const ryInner = boxH * 0.52;
    const traceStar = (ox: number, oy: number) => {
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const angle = (i * Math.PI) / spikes - Math.PI / 2;
        const rx = i % 2 === 0 ? rxOuter : rxInner;
        const ry = i % 2 === 0 ? ryOuter : ryInner;
        const px = ox + Math.cos(angle) * rx;
        const py = oy + Math.sin(angle) * ry;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
    };
    traceStar(4, 4.5);
    ctx.fillStyle = palette.shadow;
    ctx.fill();
    traceStar(0, 0);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'miter';
    ctx.stroke();
  } else if (isScroll) {
    ctx.shadowColor = 'rgba(69,26,3,0.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
    const grad = ctx.createLinearGradient(0, y, 0, y + boxH);
    grad.addColorStop(0, '#FEF3C7');
    grad.addColorStop(0.5, '#FDE68A');
    grad.addColorStop(1, '#F5D08A');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, boxW, boxH);
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#78350F';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + boxW, y);
    ctx.moveTo(x, y + boxH);
    ctx.lineTo(x + boxW, y + boxH);
    ctx.stroke();

    for (const dx of [x - 5, x + boxW - 5]) {
      drawRoundedRect(ctx, dx, y - 5, 11, boxH + 10, 5.5);
      ctx.fillStyle = '#B45309';
      ctx.fill();
      ctx.strokeStyle = '#451A03';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  } else if (isNarration) {
    drawRoundedRect(ctx, x, y, boxW, boxH, 9);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.8)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(x + 2, y + 1, boxW - 4, 3.5);
  } else if (isThought) {
    drawRoundedRect(ctx, x + 2, y + 3, boxW, boxH, boxH / 2);
    ctx.fillStyle = 'rgba(15,23,42,0.28)';
    ctx.fill();
    drawRoundedRect(ctx, x, y, boxW, boxH, boxH / 2);
    ctx.fillStyle = palette.fill;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2.8;
    ctx.stroke();
    if (ov.tail !== 'none') {
      const dir = ov.tail === 'bottom-right' || ov.tail === 'right' ? 1 : -1;
      const baseX = dir > 0 ? boxW * 0.25 : -boxW * 0.25;
      for (const [ox, oy, r] of [
        [baseX, boxH / 2 + 8, 6],
        [baseX + dir * 10, boxH / 2 + 18, 4.2],
        [baseX + dir * 18, boxH / 2 + 26, 2.8],
      ]) {
        ctx.beginPath();
        ctx.arc(ox, oy, r, 0, Math.PI * 2);
        ctx.fillStyle = palette.fill;
        ctx.fill();
        ctx.strokeStyle = palette.stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  } else {
    if (!isWhisper) {
      drawRoundedRect(ctx, x + 3.5, y + 4, boxW, boxH, 18);
      ctx.fillStyle = palette.shadow;
      ctx.fill();
    }
    drawRoundedRect(ctx, x, y, boxW, boxH, 18);
    ctx.fillStyle = palette.fill;
    ctx.globalAlpha = isWhisper ? 0.92 : 1;
    ctx.fill();
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = isWhisper ? 2 : 2.8;
    if (isWhisper) ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    if (ov.tail !== 'none') {
      const rightSide = ov.tail === 'bottom-right' || ov.tail === 'right';
      const tx = rightSide ? boxW * 0.24 : -boxW * 0.24;
      const tipX = tx + (rightSide ? 14 : -14);
      ctx.beginPath();
      ctx.moveTo(tx - 8, y + boxH - 1);
      ctx.quadraticCurveTo(tx, y + boxH + 10, tipX, y + boxH + 17);
      ctx.quadraticCurveTo(tx + (rightSide ? -2 : 2), y + boxH + 12, tx + 8, y + boxH - 1);
      ctx.closePath();
      ctx.fillStyle = palette.fill;
      ctx.fill();
      ctx.strokeStyle = palette.stroke;
      ctx.lineWidth = isWhisper ? 1.8 : 2.6;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = isScroll ? '#451A03' : isNarration ? '#FEF3C7' : palette.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const startY = -((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, li) => {
    ctx.fillText(line, 0, startY + li * lineHeight + 1, boxW - 24);
  });
  ctx.restore();
}

function getActiveShot(shots: StoryboardShot[], t: number): StoryboardShot | null {
  if (shots.length === 0) return null;
  return (
    shots.find((s) => t >= s.start && t < s.end) ||
    (t >= shots[shots.length - 1].start ? shots[shots.length - 1] : shots[0])
  );
}

/**
 * Renders the complete episode (16:9 HD or 9:16 Vertical Short) directly in the browser
 * using HTML5 Canvas + Web Audio API + MediaRecorder — with full visual & audio parity
 * for Stage Planning (camera pan/easing, transitions, parallax, all 10 actor motions,
 * emotes, glow, silhouette, comic bubbles, vector stickers, graphic FX, impacts, shakes,
 * multi-line karaoke captions, master VO, and timed SFX).
 */
export async function renderEpisodeInBrowser(
  project: ChibiProject,
  options: {
    aspect: '16:9' | '9:16';
    maxDurationSec?: number;
    signal?: AbortSignal;
    onProgress?: (progress: BrowserRenderProgress) => void;
  },
): Promise<BrowserRenderResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Your browser does not support MediaRecorder video export. Please try Chrome or Edge, or download the Episode Package ZIP.',
    );
  }

  const width = options.aspect === '9:16' ? 720 : 1280;
  const height = options.aspect === '9:16' ? 1280 : 720;
  const rawDuration = Math.max(
    1,
    project.vo.masterDurationSec || project.storyboard.meta.duration || 10,
  );
  const totalSec = options.maxDurationSec
    ? Math.min(rawDuration, options.maxDurationSec)
    : options.aspect === '9:16'
      ? Math.min(rawDuration, project.format.maxShortDur || 59.5)
      : rawDuration;

  options.onProgress?.({
    percent: 2,
    currentTimeSec: 0,
    totalSec,
    stage: 'preparing',
    message: 'Loading scenes, chibi cast sprites, stickers, SFX & voiceover audio…',
  });

  // Preload all scene backdrops, sprite PNGs, graphic assets, custom stickers, and vector prop SVGs
  const setImages = new Map<string, HTMLImageElement>();
  const spriteImages = new Map<string, HTMLImageElement>();
  const overlayImages = new Map<string, HTMLImageElement>();
  const vectorPropImages = new Map<string, HTMLImageElement>();

  const uniqueOverlaySrcs = new Set<string>();
  const uniquePropIds = new Set<string>();
  for (const shot of project.storyboard.shots) {
    for (const ov of shot.overlays || []) {
      if (ov.type === 'graphic_asset' && ov.src) uniqueOverlaySrcs.add(ov.src);
      if (ov.type === 'prop_sticker') {
        if (ov.customSrc) uniqueOverlaySrcs.add(ov.customSrc);
        if (ov.propId) uniquePropIds.add(ov.propId);
      }
    }
  }

  await Promise.all([
    ...Object.entries(project.sets).map(async ([id, asset]) => {
      if (asset?.dataUrl) {
        const img = await loadImage(asset.dataUrl);
        if (img) setImages.set(id, img);
      }
    }),
    ...Object.entries(project.sprites).map(async ([id, asset]) => {
      const src = asset?.cleanDataUrl || asset?.rawDataUrl;
      if (src) {
        const img = await loadImage(src);
        if (img) spriteImages.set(id, img);
      }
    }),
    ...Array.from(uniqueOverlaySrcs).map(async (src) => {
      const img = await loadImage(src);
      if (img) overlayImages.set(src, img);
    }),
    ...Array.from(uniquePropIds).map(async (propId) => {
      const img = await loadVectorPropImage(propId);
      if (img) vectorPropImages.set(propId, img);
    }),
  ]);

  if (options.signal?.aborted) {
    throw new Error('Render cancelled.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas renderer.');

  // Reusable offscreen canvas for clean actor silhouette rendering
  const silCanvas = document.createElement('canvas');
  const silCtx = silCanvas.getContext('2d');

  // Pre-render static documentary vignette + bottom caption scrim ONCE for smooth 25-30fps real-time encoding
  const overlayLayerCanvas = document.createElement('canvas');
  overlayLayerCanvas.width = width;
  overlayLayerCanvas.height = height;
  const ovLayerCtx = overlayLayerCanvas.getContext('2d');
  if (ovLayerCtx) {
    const vigAlpha = Math.min(0.62, (project.storyboard.meta.vignette ?? 0.14) * 2.5);
    if (vigAlpha > 0.02) {
      const rad = ovLayerCtx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.34,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.72,
      );
      rad.addColorStop(0, 'rgba(0,0,0,0)');
      rad.addColorStop(1, `rgba(0,0,0,${vigAlpha.toFixed(3)})`);
      ovLayerCtx.fillStyle = rad;
      ovLayerCtx.fillRect(0, 0, width, height);
    }
    const scrim = ovLayerCtx.createLinearGradient(0, height * 0.72, 0, height);
    scrim.addColorStop(0, 'rgba(0,0,0,0)');
    scrim.addColorStop(1, 'rgba(0,0,0,0.62)');
    ovLayerCtx.fillStyle = scrim;
    ovLayerCtx.fillRect(0, height * 0.72, width, height * 0.28);
  }

  const videoStream = canvas.captureStream(25);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  // Mix master voiceover + all timed Stage Planning SFX into the recording stream
  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  let masterVoBuffer: AudioBuffer | null = null;
  const sfxBuffers = new Map<SfxType, AudioBuffer>();
  const scheduledSources: AudioBufferSourceNode[] = [];

  const activeSfxCues = (project.storyboard.sfx || []).filter(
    (c) => c.t >= 0 && c.t < totalSec,
  );
  const needsAudio = Boolean(project.vo.masterAudioDataUrl) || activeSfxCues.length > 0;

  if (needsAudio) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      audioDest = audioCtx.createMediaStreamDestination();

      if (project.vo.masterAudioDataUrl) {
        try {
          const resp = await fetch(project.vo.masterAudioDataUrl);
          const arrBuf = await resp.arrayBuffer();
          masterVoBuffer = await audioCtx.decodeAudioData(arrBuf);
        } catch {
          masterVoBuffer = null;
        }
      }

      // Preload studio WAV SFX assets in parallel
      const uniqueSfxTypes = Array.from(new Set(activeSfxCues.map((c) => c.type)));
      await Promise.all(
        uniqueSfxTypes.map(async (sfxType) => {
          if (!audioCtx) return;
          try {
            const resp = await fetch(`/assets/sfx/${sfxType}.wav`);
            if (!resp.ok) return;
            const buf = await resp.arrayBuffer();
            const decoded = await audioCtx.decodeAudioData(buf);
            sfxBuffers.set(sfxType, decoded);
          } catch {
            // Synth fallback will fire automatically during scheduling
          }
        }),
      );

      if (masterVoBuffer || activeSfxCues.length > 0) {
        combinedTracks.push(...audioDest.stream.getAudioTracks());
      }
    } catch {
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
        audioDest = null;
      }
    }
  }

  const stream = new MediaStream(combinedTracks);
  // Prefer VP8+Opus first: encodes smoothly in real time on both laptops & CPU environments without VP9 frame-drop backpressure
  const preferredMimeTypes = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType =
    preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: options.aspect === '9:16' ? 2_800_000 : 3_200_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) chunks.push(evt.data);
  };

  const hasVoiceover = Boolean(project.vo.masterAudioDataUrl);
  const stageScaleX = width / 1920;
  const stageScaleY = height / 1080;
  const uniformScale = options.aspect === '9:16' ? height / 1380 : stageScaleY;

  const drawFrame = (t: number) => {
    ctx.fillStyle = '#070B14';
    ctx.fillRect(0, 0, width, height);

    const shot = getActiveShot(project.storyboard.shots, t);
    if (!shot) return;

    const shotDur = Math.max(0.1, shot.end - shot.start);
    const shotT = Math.max(0, t - shot.start);
    const localProgress = Math.max(0, Math.min(1, shotT / shotDur));
    const cam = computeShotCameraTransform(shot, shotT, shotDur);
    const shake = computeShakeOffset(project.storyboard.shakes, t);
    const impact = computeImpactFlash(project.storyboard.impacts, t);

    ctx.save();
    if (shake.active) {
      ctx.translate(shake.dx * stageScaleX * 0.85, shake.dy * stageScaleY * 0.85);
    }

    // 1. Background Scene with full camera zoom + pan_x/pan_y + easing + whip/punch transition
    const bgImg = setImages.get(shot.bg);
    if (bgImg && bgImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(
        width / 2 + cam.panX * stageScaleX,
        height / 2 + cam.panY * stageScaleY,
      );
      ctx.scale(cam.zoom, cam.zoom);
      const scale = Math.max(width / bgImg.naturalWidth, height / bgImg.naturalHeight);
      const dw = bgImg.naturalWidth * scale;
      const dh = bgImg.naturalHeight * scale;
      ctx.drawImage(bgImg, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#1e293b');
      grad.addColorStop(1, '#0f172a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    // Blit pre-rendered documentary vignette + cinematic bottom scrim
    ctx.drawImage(overlayLayerCanvas, 0, 0);

    // 2. Foreground Parallax Atmosphere
    drawForegroundParallax(ctx, shot.fg_parallax, t, width, height);

    // 3. Chibi Cast Sprites (all 10 motions, mutual eye-line facing parity, enter/exit transitions, glow, silhouette, emotes)
    const orientedActors = resolveStageActorsWithMutualFacing(shot.actors || [], project.sprites);
    for (const actor of orientedActors) {
      const spImg = spriteImages.get(actor.id);
      if (!spImg || spImg.naturalWidth <= 0) continue;

      const trans = computeActorTransitionState(actor, shotT, shotDur);
      const opacity = trans.opacity;
      if (opacity <= 0.01) continue;

      const motion = computeActorMotionState(actor, t, localProgress, hasVoiceover);
      const drawH = (actor.height || 600) * uniformScale * trans.scale;
      const aspectRatio = spImg.naturalWidth / spImg.naturalHeight;
      const drawW = drawH * aspectRatio;

      const cx =
        options.aspect === '9:16'
          ? width * 0.5 +
            (actor.x - 960) * 0.42 +
            (trans.translateX + motion.translateX) * uniformScale
          : (actor.x + trans.translateX + motion.translateX) * stageScaleX;
      const bottomY =
        options.aspect === '9:16'
          ? height * 0.78 +
            (actor.y - 940) * 0.45 +
            (trans.translateY + motion.translateY) * uniformScale
          : (actor.y + trans.translateY + motion.translateY) * stageScaleY;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
      ctx.translate(cx, bottomY - drawH / 2);

      const totalRot = (actor.rotation ?? 0) + motion.rotateDeg;
      if (totalRot) {
        ctx.rotate((totalRot * Math.PI) / 180);
      }
      ctx.scale(actor.flip_x ? -1 : 1, motion.scaleY);

      if (actor.glow && actor.glow > 0) {
        ctx.shadowColor = `rgba(251, 191, 36, ${Math.min(1, actor.glow).toFixed(2)})`;
        ctx.shadowBlur = Math.round(actor.glow * 18);
      } else {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 5;
      }

      if (actor.silhouette && silCtx) {
        const sw = Math.max(1, Math.round(drawW));
        const sh = Math.max(1, Math.round(drawH));
        if (silCanvas.width !== sw || silCanvas.height !== sh) {
          silCanvas.width = sw;
          silCanvas.height = sh;
        }
        silCtx.clearRect(0, 0, sw, sh);
        silCtx.globalCompositeOperation = 'source-over';
        silCtx.drawImage(spImg, 0, 0, sw, sh);
        silCtx.globalCompositeOperation = 'source-in';
        silCtx.fillStyle = '#090D16';
        silCtx.fillRect(0, 0, sw, sh);
        silCtx.globalCompositeOperation = 'source-over';
        ctx.drawImage(silCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        ctx.drawImage(spImg, -drawW / 2, -drawH / 2, drawW, drawH);
      }
      ctx.restore();

      if (actor.emote && actor.emote !== 'none' && opacity > 0.35) {
        drawActorEmoteBadge(
          ctx,
          actor.emote,
          cx + drawW * 0.34,
          bottomY - drawH * 0.92,
          uniformScale / 0.66,
        );
      }
    }

    // 4. Location Tag (top-left)
    if (shot.location_tag) {
      const tag = shot.location_tag.toUpperCase();
      ctx.save();
      ctx.font = `700 ${Math.round(16 * (width / 1280))}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const metrics = ctx.measureText(tag);
      const padX = 14;
      const boxW = metrics.width + padX * 2;
      const boxH = 34;
      drawRoundedRect(ctx, 24, 24, boxW, boxH, 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#FBBF24';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, 24 + padX, 24 + boxH / 2 + 1);
      ctx.restore();
    }

    // 5. Callouts, SFX Bursts, Graphic Assets, Hand-Inked Vector Stickers & Comic Speech Bubbles
    const mapOverlayCoords = (ox: number, oy: number) => ({
      cx:
        options.aspect === '9:16'
          ? Math.max(64, Math.min(width - 64, width * 0.5 + (ox - 960) * 0.44))
          : ox * stageScaleX,
      cy:
        options.aspect === '9:16'
          ? Math.max(88, Math.min(height - 160, height * 0.12 + oy * 0.7))
          : oy * stageScaleY,
    });

    for (const ov of shot.overlays || []) {
      const timing = computeOverlayTimingState(ov, shotT);
      if (!timing.visible) continue;

      if (ov.type === 'callout' && ov.main) {
        ctx.save();
        ctx.font = `800 ${Math.round(24 * (width / 1280))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const text = ov.main.toUpperCase();
        const tw = ctx.measureText(text).width;
        const padX = 22;
        const boxW = Math.min(width - 64, tw + padX * 2);
        const boxH = 48;
        const ox =
          options.aspect === '9:16'
            ? (width - boxW) / 2
            : Math.max(24, Math.min(width - boxW - 24, ov.x * stageScaleX - boxW / 2));
        const oy =
          options.aspect === '9:16'
            ? height * 0.14
            : Math.max(24, Math.min(height - boxH - 96, ov.y * stageScaleY - boxH / 2));
        drawRoundedRect(ctx, ox, oy, boxW, boxH, 10);
        ctx.fillStyle =
          ov.color === 'red'
            ? '#DC2626'
            : ov.color === 'cyan'
              ? '#0284C7'
              : ov.color === 'emerald'
                ? '#059669'
                : '#F59E0B';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle =
          ov.color === 'red' || ov.color === 'cyan' || ov.color === 'emerald'
            ? '#FFFFFF'
            : '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, ox + boxW / 2, oy + boxH / 2 + 1, boxW - 24);
        ctx.restore();
      } else if (ov.type === 'sfx_burst' && ov.text) {
        const { cx, cy } = mapOverlayCoords(ov.x, ov.y);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(timing.popScale, timing.popScale);
        ctx.rotate((-6 * Math.PI) / 180);
        ctx.font = `900 ${Math.round(20 * (width / 1280))}px "Plus Jakarta Sans", system-ui, sans-serif`;
        const tw = ctx.measureText(ov.text).width;
        const bw = tw + 26;
        const bh = 38;
        drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 8);
        ctx.fillStyle =
          ov.color === 'red'
            ? '#DC2626'
            : ov.color === 'cyan'
              ? '#06B6D4'
              : ov.color === 'emerald'
                ? '#059669'
                : '#FBBF24';
        ctx.fill();
        ctx.strokeStyle = '#0F172A';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = ov.color === 'red' || ov.color === 'emerald' ? '#FEF08A' : '#0F172A';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ov.text, 0, 1);
        ctx.restore();
      } else if (ov.type === 'graphic_asset') {
        const img = overlayImages.get(ov.src);
        if (img && img.naturalWidth > 0) {
          const { cx, cy } = mapOverlayCoords(ov.x, ov.y);
          const drawW = ov.size * (options.aspect === '9:16' ? uniformScale * 0.85 : stageScaleX);
          const drawH = drawW * (img.naturalHeight / img.naturalWidth);
          const animScale =
            ov.animation === 'pop'
              ? timing.popScale
              : ov.animation === 'pulse'
                ? 1 + Math.sin(t * 5) * 0.09
                : 1;
          const animY = ov.animation === 'float' ? Math.sin(t * 3) * 7 : 0;
          const animRot =
            ov.animation === 'spin'
              ? (t * 90) % 360
              : ov.animation === 'shake'
                ? Math.sin(t * 28) * 7
                : 0;

          ctx.save();
          ctx.translate(cx, cy + animY);
          ctx.rotate((((ov.rotation ?? 0) + animRot) * Math.PI) / 180);
          ctx.scale(ov.flip_x ? -animScale : animScale, animScale);
          ctx.shadowColor = 'rgba(0,0,0,0.42)';
          ctx.shadowBlur = 14;
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        }
      } else if (ov.type === 'prop_sticker') {
        const { cx, cy } = mapOverlayCoords(ov.x, ov.y);
        const drawSize = ov.size * (options.aspect === '9:16' ? uniformScale * 0.9 : stageScaleX);
        const animY = ov.animation === 'float' ? Math.sin(t * 3.1) * 7 : 0;
        const animScale =
          ov.animation === 'pulse'
            ? (1 + Math.sin(t * 5.2) * 0.08) * Math.min(1, timing.popScale)
            : Math.min(1, timing.popScale);
        const animRot =
          ov.animation === 'spin'
            ? (t * 90) % 360
            : ov.animation === 'shake'
              ? Math.sin(t * 28) * 6
              : 0;

        ctx.save();
        ctx.translate(cx, cy + animY);
        ctx.rotate((((ov.rotation ?? 0) + animRot) * Math.PI) / 180);
        ctx.scale(ov.flip_x ? -animScale : animScale, animScale);

        if (ov.badge === 'comic') {
          ctx.beginPath();
          ctx.arc(0, 0, drawSize * 0.56, 0, Math.PI * 2);
          ctx.fillStyle = '#FCD34D';
          ctx.fill();
          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = 3;
          ctx.stroke();
        } else if (ov.badge === 'glow') {
          ctx.shadowColor = 'rgba(251, 191, 36, 0.92)';
          ctx.shadowBlur = 20;
        } else if (ov.badge === 'diecut') {
          ctx.shadowColor = 'rgba(255, 255, 255, 0.98)';
          ctx.shadowBlur = 7;
        }

        const stickerImg =
          (ov.customSrc && overlayImages.get(ov.customSrc)) ||
          (ov.propId && vectorPropImages.get(ov.propId)) ||
          null;

        if (stickerImg && stickerImg.naturalWidth > 0) {
          ctx.drawImage(stickerImg, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        } else if (ov.icon) {
          ctx.font = `${Math.round(drawSize * 0.78)}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ov.icon, 0, 2);
        }

        if (ov.label) {
          ctx.shadowColor = 'transparent';
          ctx.font = `700 ${Math.max(11, Math.round(drawSize * 0.16))}px "Plus Jakarta Sans", system-ui, sans-serif`;
          const lw = ctx.measureText(ov.label).width + 12;
          drawRoundedRect(ctx, -lw / 2, drawSize * 0.48, lw, 20, 5);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.86)';
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(ov.label, 0, drawSize * 0.48 + 10);
        }
        ctx.restore();
      } else if (ov.type === 'speech_bubble' && ov.text) {
        const { cx, cy } = mapOverlayCoords(ov.x, ov.y);
        const bAnim = ov.animation || 'pop';
        const animTransform = {
          scale:
            bAnim === 'pop'
              ? timing.popScale
              : bAnim === 'pulse'
                ? 1 + Math.sin(t * 5) * 0.06
                : 1,
          dy: bAnim === 'float' ? Math.sin(t * 3) * 6 : 0,
          rotDeg: bAnim === 'shake' ? Math.sin(t * 28) * 4.5 : 0,
        };
        drawComicBubbleOnCanvas(
          ctx,
          ov,
          cx,
          cy,
          width * (options.aspect === '9:16' ? 0.78 : 0.44),
          options.aspect === '9:16' ? 0.92 : width / 1280,
          animTransform,
        );
      }
    }

    // 6. Impact Flash / Chromatic Frame Accent
    if (impact && impact.intensity > 0.02) {
      if (impact.style === 'flash') {
        ctx.fillStyle = `rgba(255, 255, 255, ${(0.36 * impact.intensity).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else if (impact.style === 'chromatic') {
        ctx.fillStyle = `rgba(34, 211, 238, ${(0.12 * impact.intensity).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = `rgba(244, 63, 94, ${(0.7 * impact.intensity).toFixed(3)})`;
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, width - 10, height - 10);
      }
    }

    ctx.restore();

    // 7. Synchronized Multi-Line Karaoke Captions (never clipped in 16:9 or 9:16)
    const captions = project.storyboard.captions || [];
    const activeCap =
      project.storyboard.meta.captions_mode === 'off'
        ? undefined
        : captions.find((c) => t >= c.start && t < c.end) ||
          captions.find((c) => t >= c.start && t <= c.end + 0.06);

    if (activeCap) {
      const words = activeCap.words?.length
        ? activeCap.words
        : [{ w: activeCap.text, start: activeCap.start, end: activeCap.end }];
      ctx.save();
      const fontSize = options.aspect === '9:16' ? 28 : 30;
      const lineHeight = Math.round(fontSize * 1.3);
      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const spaceW = ctx.measureText(' ').width;
      const maxLineW = width - (options.aspect === '9:16' ? 84 : 120);

      // Wrap timed words into balanced lines preserving exact word indices
      const wordLines: Array<Array<{ w: string; start: number; end: number; idx: number; width: number }>> = [];
      let curLine: Array<{ w: string; start: number; end: number; idx: number; width: number }> = [];
      let curW = 0;

      words.forEach((item, idx) => {
        const wWidth = ctx.measureText(item.w).width;
        const addW = curLine.length > 0 ? spaceW + wWidth : wWidth;
        if (curLine.length > 0 && curW + addW > maxLineW) {
          wordLines.push(curLine);
          curLine = [{ ...item, idx, width: wWidth }];
          curW = wWidth;
        } else {
          curLine.push({ ...item, idx, width: wWidth });
          curW += addW;
        }
      });
      if (curLine.length > 0) wordLines.push(curLine);

      const lineWidths = wordLines.map(
        (ln) => ln.reduce((s, w) => s + w.width, 0) + spaceW * Math.max(0, ln.length - 1),
      );
      const maxMeasuredLineW = Math.max(...lineWidths, 80);
      const padX = 24;
      const padY = 12;
      const boxW = Math.min(width - 40, maxMeasuredLineW + padX * 2);
      const boxH = wordLines.length * lineHeight + padY * 2;
      const boxX = (width - boxW) / 2;
      const boxY = height - boxH - (options.aspect === '9:16' ? 105 : 34);

      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 12);
      ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.textBaseline = 'middle';
      const activeIdx = words.findIndex((item) => t >= item.start && t < item.end);
      const isKaraoke = project.storyboard.meta.captions_mode !== 'clean';

      wordLines.forEach((ln, lIdx) => {
        const lw = lineWidths[lIdx];
        let curX = (width - lw) / 2;
        const textY = boxY + padY + lineHeight * (lIdx + 0.5);
        ln.forEach((item) => {
          const isCurrent =
            isKaraoke &&
            (activeIdx !== -1
              ? item.idx === activeIdx
              : t >= item.start && t <= item.end + 0.06);
          ctx.fillStyle = isCurrent ? '#FBBF24' : '#F8FAFC';
          ctx.fillText(item.w, curX, textY);
          curX += item.width + spaceW;
        });
      });
      ctx.restore();
    }
  };

  // Ensure AudioContext is resumed BEFORE starting MediaRecorder so first frames & VO never clip
  if (audioCtx && audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }

  return await new Promise<BrowserRenderResult>((resolve, reject) => {
    let rafId = 0;
    let finished = false;
    let startWallMs = 0;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      options.signal?.removeEventListener('abort', onAbort);
      scheduledSources.forEach((src) => {
        try {
          src.stop();
        } catch {
          // ignore if already stopped
        }
      });
      audioDest?.stream.getAudioTracks().forEach((tr) => tr.stop());
      audioCtx?.close().catch(() => {});
      videoStream.getTracks().forEach((tr) => tr.stop());
    };

    const onAbort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      options.onProgress?.({
        percent: 0,
        currentTimeSec: 0,
        totalSec,
        stage: 'cancelled',
        message: 'Video render cancelled.',
      });
      reject(new Error('Render cancelled.'));
    };

    options.signal?.addEventListener('abort', onAbort, { once: true });

    recorder.onstop = () => {
      if (finished && options.signal?.aborted) return;
      finished = true;
      cleanup();
      const blob = new Blob(chunks, { type: mimeType });
      const url = URL.createObjectURL(blob);
      const safeSlug = (project.storyboard.meta.slug || 'episode').replace(/[^a-zA-Z0-9_-]/g, '_');
      const suffix = options.aspect === '9:16' ? '_short_9x16' : '_16x9';
      options.onProgress?.({
        percent: 100,
        currentTimeSec: totalSec,
        totalSec,
        stage: 'done',
        message: 'Video ready to download!',
      });
      resolve({
        blob,
        url,
        filename: `${safeSlug}${suffix}.webm`,
        mimeType,
        durationSec: totalSec,
        sizeMb: Number((blob.size / (1024 * 1024)).toFixed(2)),
      });
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('Browser video encoder failed. Try downloading the Episode Package ZIP instead.'));
    };

    drawFrame(0);
    recorder.start(250);
    startWallMs = performance.now();

    // Schedule synchronized Master VO + all Stage Planning SFX cues on the same AudioContext clock
    if (audioCtx && audioDest) {
      const audioStart = audioCtx.currentTime + 0.04;
      if (masterVoBuffer) {
        const voSrc = audioCtx.createBufferSource();
        voSrc.buffer = masterVoBuffer;
        voSrc.connect(audioDest);
        voSrc.start(audioStart, 0, totalSec);
        scheduledSources.push(voSrc);
      }

      for (const cue of activeSfxCues) {
        const cueGain = audioCtx.createGain();
        cueGain.gain.setValueAtTime(Math.max(0.08, Math.min(1, cue.gain || 0.7)) * 0.52, audioStart + cue.t);
        cueGain.connect(audioDest);

        const sfxBuf = sfxBuffers.get(cue.type);
        if (sfxBuf) {
          const sfxSrc = audioCtx.createBufferSource();
          sfxSrc.buffer = sfxBuf;
          sfxSrc.connect(cueGain);
          sfxSrc.start(audioStart + cue.t);
          scheduledSources.push(sfxSrc);
        } else {
          synthesizeStudioSfx(audioCtx, audioStart + cue.t, cueGain, cue.type);
        }
      }
    }

    let lastProgressReport = 0;
    let lastDrawnMs = 0;
    const renderTick = () => {
      if (finished) return;
      const now = performance.now();
      const elapsedSec = (now - startWallMs) / 1000;
      if (elapsedSec >= totalSec) {
        try {
          drawFrame(totalSec);
        } catch {
          // ignore final frame error
        }
        options.onProgress?.({
          percent: 98,
          currentTimeSec: totalSec,
          totalSec,
          stage: 'encoding',
          message: 'Finalizing video file…',
        });
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }

      if (now - lastDrawnMs >= 32) {
        lastDrawnMs = now;
        try {
          drawFrame(elapsedSec);
        } catch {
          // keep recording alive even if an individual overlay fails
        }
      }
      if (now - lastProgressReport > 140) {
        lastProgressReport = now;
        const pct = Math.min(97, Math.max(3, Math.round((elapsedSec / totalSec) * 100)));
        options.onProgress?.({
          percent: pct,
          currentTimeSec: Number(elapsedSec.toFixed(1)),
          totalSec: Number(totalSec.toFixed(1)),
          stage: 'rendering',
          message: `Rendering ${options.aspect} video · ${elapsedSec.toFixed(1)}s / ${totalSec.toFixed(1)}s`,
        });
      }
      rafId = requestAnimationFrame(renderTick);
    };

    rafId = requestAnimationFrame(renderTick);
  });
}
