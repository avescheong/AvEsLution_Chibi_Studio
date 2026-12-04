import { renderToStaticMarkup } from 'react-dom/server';
import type { ChibiProject, SpeechBubbleOverlay, StoryboardShot } from '../types/studio';
import { getComicPropById } from '../data/comicProps';
import { computeActorTransitionState } from './actorTransitions';
import { getBubblePalette } from './stageOverlays';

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

function drawComicBubbleOnCanvas(
  ctx: CanvasRenderingContext2D,
  ov: SpeechBubbleOverlay,
  cx: number,
  cy: number,
  maxWidth: number,
  baseScale: number,
) {
  const palette = getBubblePalette(ov.color);
  const scale = (ov.scale ?? 1) * baseScale;
  const text = ov.text.trim();
  if (!text) return;

  ctx.save();
  ctx.translate(cx, cy);
  if (ov.rotation) {
    ctx.rotate((ov.rotation * Math.PI) / 180);
  }
  ctx.scale(scale, scale);

  const isShout = ov.style === 'shout';
  const isThought = ov.style === 'thought';
  const isWhisper = ov.style === 'whisper';
  const isScroll = ov.style === 'scroll';
  const isNarration = ov.style === 'narration';

  const displayText = isShout ? text.toUpperCase() : text;
  const fontSize = isShout ? 18 : isWhisper ? 16 : 18;
  const fontFamily = isScroll
    ? 'Georgia, serif'
    : '"Plus Jakarta Sans", system-ui, sans-serif';
  const fontStyle = isThought || isWhisper ? 'italic ' : '';
  const fontWeight = isShout ? '900' : isWhisper ? '600' : '800';
  ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;

  const rawTextW = ctx.measureText(displayText).width;
  const padX = isShout ? 34 : isScroll ? 28 : 22;
  const boxW = Math.max(130, Math.min(maxWidth / Math.max(0.5, scale), rawTextW + padX * 2));
  const boxH = isShout ? 58 : isThought ? 54 : 46;
  const x = -boxW / 2;
  const y = -boxH / 2;

  if (isShout) {
    const spikes = 16;
    const rxOuter = boxW * 0.6;
    const ryOuter = boxH * 0.72;
    const rxInner = boxW * 0.48;
    const ryInner = boxH * 0.5;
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
    // Parchment body + flush wooden dowels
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
    // Classic Speech or Whisper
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
  ctx.fillText(displayText, 0, 1, boxW - 22);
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
 * using HTML5 Canvas + Web Audio API + MediaRecorder — 100% free with zero local setup required.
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
    message: 'Loading scenes, chibi cast sprites, stickers & voiceover audio…',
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

  const videoStream = canvas.captureStream(30);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  // Mix master voiceover audio into the recording stream if present
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  if (project.vo.masterAudioDataUrl) {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioCtx();
      const resp = await fetch(project.vo.masterAudioDataUrl);
      const arrBuf = await resp.arrayBuffer();
      const decoded = await audioCtx.decodeAudioData(arrBuf);
      const dest = audioCtx.createMediaStreamDestination();
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = decoded;
      audioSource.connect(dest);
      combinedTracks.push(...dest.stream.getAudioTracks());
    } catch {
      // Proceed with video-only render if audio decode fails in browser
      if (audioCtx) {
        audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    }
  }

  const stream = new MediaStream(combinedTracks);
  const preferredMimeTypes = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const mimeType =
    preferredMimeTypes.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: options.aspect === '9:16' ? 4_500_000 : 5_500_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (evt) => {
    if (evt.data && evt.data.size > 0) chunks.push(evt.data);
  };

  const drawFrame = (t: number) => {
    ctx.fillStyle = '#070B14';
    ctx.fillRect(0, 0, width, height);

    const shot = getActiveShot(project.storyboard.shots, t);
    if (!shot) return;

    const shotDur = Math.max(0.1, shot.end - shot.start);
    const localProgress = Math.max(0, Math.min(1, (t - shot.start) / shotDur));
    const zoomRange = shot.camera?.zoom || [1.0, 1.06];
    const zoom = zoomRange[0] + (zoomRange[1] - zoomRange[0]) * localProgress;

    // 1. Background Scene (cover fit with subtle Ken Burns zoom)
    const bgImg = setImages.get(shot.bg);
    if (bgImg && bgImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(zoom, zoom);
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

    // Subtle cinematic bottom scrim for caption readability
    const scrim = ctx.createLinearGradient(0, height * 0.72, 0, height);
    scrim.addColorStop(0, 'rgba(0,0,0,0)');
    scrim.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, height * 0.72, width, height * 0.28);

    // 2. Chibi Cast Sprites
    const stageScaleX = width / 1920;
    const stageScaleY = height / 1080;
    const uniformScale = options.aspect === '9:16' ? height / 1380 : stageScaleY;

    for (const actor of shot.actors || []) {
      const spImg = spriteImages.get(actor.id);
      if (!spImg || spImg.naturalWidth <= 0) continue;

      const trans = computeActorTransitionState(actor, t - shot.start, shotDur);
      const opacity = trans.opacity;
      if (opacity <= 0.01) continue;

      const motion = actor.motion || 'breathe';
      let bobY = 0;
      if (motion === 'hop' || actor.bounce) {
        bobY = -Math.abs(Math.sin(t * 5.2)) * 18 * uniformScale;
      } else if (motion === 'float') {
        bobY = Math.sin(t * 2.6) * 14 * uniformScale;
      } else if (motion === 'breathe') {
        bobY = Math.sin(t * 3.1) * 4 * uniformScale;
      }

      const drawH = (actor.height || 600) * uniformScale * trans.scale;
      const aspectRatio = spImg.naturalWidth / spImg.naturalHeight;
      const drawW = drawH * aspectRatio;

      const cx =
        options.aspect === '9:16'
          ? width * 0.5 + (actor.x - 960) * 0.42 + trans.translateX * uniformScale
          : actor.x * stageScaleX + trans.translateX * stageScaleX;
      const bottomY =
        options.aspect === '9:16'
          ? height * 0.78 + (actor.y - 940) * 0.45 + bobY + trans.translateY * uniformScale
          : actor.y * stageScaleY + bobY + trans.translateY * stageScaleY;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, opacity));
      ctx.translate(cx, bottomY - drawH / 2);
      if (actor.rotation) {
        ctx.rotate((actor.rotation * Math.PI) / 180);
      }
      if (actor.flip_x) {
        ctx.scale(-1, 1);
      }
      ctx.drawImage(spImg, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();
    }

    // 3. Location Tag (top-left)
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

    // 4. Callouts, SFX Bursts, Graphic Assets, Hand-Inked Vector Stickers & Comic Speech Bubbles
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
          ctx.save();
          ctx.translate(cx, cy);
          if (ov.rotation) ctx.rotate((ov.rotation * Math.PI) / 180);
          if (ov.flip_x) ctx.scale(-1, 1);
          ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        }
      } else if (ov.type === 'prop_sticker') {
        const { cx, cy } = mapOverlayCoords(ov.x, ov.y);
        const drawSize = ov.size * (options.aspect === '9:16' ? uniformScale * 0.9 : stageScaleX);
        const animY = ov.animation === 'float' ? Math.sin(t * 3.1) * 7 : 0;
        const animScale = ov.animation === 'pulse' ? 1 + Math.sin(t * 5.2) * 0.08 : 1;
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
          ctx.fillStyle = '#FEF3C7';
          ctx.fill();
          ctx.strokeStyle = '#0F172A';
          ctx.lineWidth = 3;
          ctx.stroke();
        } else if (ov.badge === 'glow') {
          ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
          ctx.shadowBlur = 18;
        } else if (ov.badge === 'diecut') {
          ctx.shadowColor = 'rgba(255, 255, 255, 0.96)';
          ctx.shadowBlur = 6;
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
        drawComicBubbleOnCanvas(
          ctx,
          ov,
          cx,
          cy,
          width * (options.aspect === '9:16' ? 0.76 : 0.44),
          options.aspect === '9:16' ? 0.92 : width / 1280,
        );
      }
    }

    // 5. Synchronized Karaoke Captions
    const captions = project.storyboard.captions || [];
    const activeCap =
      captions.find((c) => t >= c.start && t < c.end) ||
      captions.find((c) => t >= c.start && t <= c.end + 0.05);

    if (activeCap) {
      const words = activeCap.words?.length
        ? activeCap.words
        : [{ w: activeCap.text, start: activeCap.start, end: activeCap.end }];
      ctx.save();
      const fontSize = options.aspect === '9:16' ? 30 : 32;
      ctx.font = `800 ${fontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const spaceW = ctx.measureText(' ').width;
      const wordWidths = words.map((item) => ctx.measureText(item.w).width);
      const totalTextW =
        wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, words.length - 1);
      const padX = 24;
      const boxW = Math.min(width - 48, totalTextW + padX * 2);
      const boxH = fontSize + 26;
      const boxX = (width - boxW) / 2;
      const boxY = height - boxH - (options.aspect === '9:16' ? 110 : 36);

      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 12);
      ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
      ctx.fill();

      let curX = (width - Math.min(totalTextW, boxW - padX * 2)) / 2;
      const textY = boxY + boxH / 2 + 1;
      ctx.textBaseline = 'middle';
      const activeIdx = words.findIndex((item) => t >= item.start && t < item.end);

      words.forEach((item, idx) => {
        const isCurrent =
          activeIdx !== -1 ? idx === activeIdx : t >= item.start && t <= item.end + 0.05;
        ctx.fillStyle = isCurrent ? '#FBBF24' : '#F8FAFC';
        ctx.fillText(item.w, curX, textY);
        curX += wordWidths[idx] + spaceW;
      });
      ctx.restore();
    }
  };

  return await new Promise<BrowserRenderResult>((resolve, reject) => {
    let rafId = 0;
    let finished = false;
    let startWallMs = 0;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      try {
        audioSource?.stop();
      } catch {
        // ignore if already stopped
      }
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
    if (audioSource && audioCtx) {
      audioCtx.resume().catch(() => {});
      audioSource.start(0, 0, totalSec);
    }

    let lastProgressReport = 0;
    const tick = () => {
      if (finished) return;
      const elapsedSec = (performance.now() - startWallMs) / 1000;
      if (elapsedSec >= totalSec) {
        drawFrame(totalSec);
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

      drawFrame(elapsedSec);
      const now = performance.now();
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
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}
