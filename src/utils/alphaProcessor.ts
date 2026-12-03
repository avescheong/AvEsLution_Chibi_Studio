import type {
  AlphaAuditResult,
  AlphaCleanConfig,
  ChromaKeyColor,
} from '../types/studio';

export const DEFAULT_ALPHA_CONFIG: AlphaCleanConfig = {
  mode: 'auto',
  tolerance: 28,
  erosion: 1,
  feather: 1,
  despill: 0.72,
  pocketThreshold: 3800,
  showEyeSafeBox: true,
};

export interface BulkAlphaPreset {
  id: string;
  label: string;
  summary: string;
  patch: Partial<AlphaCleanConfig>;
}

export const BULK_ALPHA_PRESETS: BulkAlphaPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    summary: 'Default auto key',
    patch: { mode: 'auto', tolerance: 28, erosion: 1, feather: 1, despill: 0.72 },
  },
  {
    id: 'tight',
    label: 'Tight Cut',
    summary: 'Trims edge halos',
    patch: { mode: 'auto', tolerance: 36, erosion: 2, feather: 1, despill: 0.85 },
  },
  {
    id: 'soft',
    label: 'Soft Edge',
    summary: 'Keeps thin hair',
    patch: { mode: 'auto', tolerance: 22, erosion: 0, feather: 2, despill: 0.65 },
  },
  {
    id: 'heavy_despill',
    label: 'Max Despill',
    summary: 'Kills color fringe',
    patch: { mode: 'auto', tolerance: 32, erosion: 1, feather: 1, despill: 1.0 },
  },
];

export function mergeAlphaCleanConfig(
  base: AlphaCleanConfig,
  patch: Partial<AlphaCleanConfig>,
): AlphaCleanConfig {
  const next: AlphaCleanConfig = { ...base, ...patch };
  return {
    ...next,
    tolerance: Math.max(10, Math.min(50, Math.round(next.tolerance))),
    erosion: Math.max(0, Math.min(3, Math.round(next.erosion))),
    feather: Math.max(0, Math.min(3, Math.round(next.feather))),
    despill: Number(Math.max(0, Math.min(1, next.despill)).toFixed(2)),
    pocketThreshold: Math.max(200, Math.min(20000, Math.round(next.pocketThreshold))),
  };
}

export const EYE_SAFE_BOX = {
  xMin: 0.18,
  xMax: 0.82,
  yMin: 0.2,
  yMax: 0.56,
} as const;

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

/**
 * Auto-detects border chroma key color from corner pixels (mirrors alpha_clean.py)
 */
export function detectBorderChromaKey(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): ChromaKeyColor | 'white' {
  const sampleCoords = [
    [1, 1],
    [width - 2, 1],
    [1, height - 2],
    [width - 2, height - 2],
    [Math.floor(width / 2), 1],
    [1, Math.floor(height / 2)],
  ];

  let greenVotes = 0;
  let magentaVotes = 0;
  let whiteVotes = 0;

  for (const [sx, sy] of sampleCoords) {
    const x = Math.max(0, Math.min(width - 1, sx));
    const y = Math.max(0, Math.min(height - 1, sy));
    const idx = (y * width + x) * 4;
    const a = rgba[idx + 3];
    if (a < 20) continue;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];
    const [h, s, v] = rgbToHsv(r, g, b);

    if (s > 0.35 && v > 0.3 && h >= 75 && h <= 165) {
      greenVotes++;
    } else if (s > 0.35 && v > 0.3 && h >= 270 && h <= 335) {
      magentaVotes++;
    } else if (s < 0.14 && v > 0.85) {
      whiteVotes++;
    }
  }

  if (magentaVotes > greenVotes && magentaVotes >= whiteVotes) return 'magenta';
  if (greenVotes >= magentaVotes && greenVotes > whiteVotes) return 'green';
  if (whiteVotes > 0) return 'white';
  return 'green';
}

function isChromaMatch(
  r: number,
  g: number,
  b: number,
  key: ChromaKeyColor | 'white',
  tolerance: number,
): boolean {
  const [h, s, v] = rgbToHsv(r, g, b);
  const tolNorm = tolerance / 50; // 0.2 .. 1.0

  if (key === 'green') {
    const hueSpan = 22 + tolNorm * 32; // ~35..54 deg around 120
    const minSat = Math.max(0.18, 0.45 - tolNorm * 0.22);
    const minVal = Math.max(0.18, 0.38 - tolNorm * 0.18);
    const gDominance = g - Math.max(r, b);
    return (
      Math.abs(h - 120) <= hueSpan &&
      s >= minSat &&
      v >= minVal &&
      gDominance >= Math.max(10, 48 - tolerance)
    );
  }

  if (key === 'magenta') {
    const hueSpan = 22 + tolNorm * 32;
    const minSat = Math.max(0.18, 0.45 - tolNorm * 0.22);
    const minVal = Math.max(0.18, 0.38 - tolNorm * 0.18);
    const mDominance = Math.min(r, b) - g;
    return (
      Math.abs(h - 300) <= hueSpan &&
      s >= minSat &&
      v >= minVal &&
      mDominance >= Math.max(10, 48 - tolerance)
    );
  }

  // white_smart
  const maxSat = 0.08 + tolNorm * 0.12;
  const minVal = Math.max(0.7, 0.94 - tolNorm * 0.2);
  return s <= maxSat && v >= minVal;
}

/**
 * Pure pixel-buffer chroma keyer + trapped-pocket flood-fill (protecting Eye-Zone Safe Box
 * for pockets < pocketThreshold px) + edge erosion + feather + despill + 3px outer rim QA audit.
 */
export function processChromaAndAudit(
  sourceRgba: Uint8ClampedArray,
  width: number,
  height: number,
  config: AlphaCleanConfig,
): { cleaned: Uint8ClampedArray; audit: AlphaAuditResult } {
  const total = width * height;
  const cleaned = new Uint8ClampedArray(sourceRgba);

  const detected: ChromaKeyColor | 'white' =
    config.mode === 'auto'
      ? detectBorderChromaKey(sourceRgba, width, height)
      : config.mode === 'white_smart'
        ? 'white'
        : config.mode;

  // Step 1: Exterior flood fill from image edges for background pixels matching key
  const bgMask = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let qHead = 0;
  let qTail = 0;

  const enqueueIfKey = (x: number, y: number) => {
    const p = y * width + x;
    if (visited[p]) return;
    const idx = p * 4;
    if (cleaned[idx + 3] < 20 || isChromaMatch(cleaned[idx], cleaned[idx + 1], cleaned[idx + 2], detected, config.tolerance)) {
      visited[p] = 1;
      bgMask[p] = 1;
      queue[qTail++] = p;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfKey(x, 0);
    enqueueIfKey(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueueIfKey(0, y);
    enqueueIfKey(width - 1, y);
  }

  while (qHead < qTail) {
    const p = queue[qHead++];
    const x = p % width;
    const y = (p - x) / width;
    if (x > 0) enqueueIfKey(x - 1, y);
    if (x + 1 < width) enqueueIfKey(x + 1, y);
    if (y > 0) enqueueIfKey(x, y - 1);
    if (y + 1 < height) enqueueIfKey(x, y + 1);
  }

  // Step 2: Detect interior trapped key pockets (respecting Eye-Zone Safe Box < pocketThreshold)
  // Compute foreground bounding box for relative eye-zone coordinates
  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (!bgMask[p] && cleaned[p * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const fgW = Math.max(1, maxX - minX);
  const fgH = Math.max(1, maxY - minY);

  let trappedPocketsRemoved = 0;
  let eyeZonePreserved = true;
  const compVisited = new Uint8Array(total);
  const compQueue = new Int32Array(total);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const startP = y * width + x;
      if (bgMask[startP] || compVisited[startP]) continue;
      const idx = startP * 4;
      if (
        cleaned[idx + 3] > 20 &&
        isChromaMatch(cleaned[idx], cleaned[idx + 1], cleaned[idx + 2], detected, config.tolerance)
      ) {
        let ch = 0;
        let ct = 0;
        compVisited[startP] = 1;
        compQueue[ct++] = startP;

        let sumX = 0;
        let sumY = 0;
        while (ch < ct) {
          const cp = compQueue[ch++];
          const cx = cp % width;
          const cy = (cp - cx) / width;
          sumX += cx;
          sumY += cy;

          const neighbors = [
            cx > 0 ? cp - 1 : -1,
            cx + 1 < width ? cp + 1 : -1,
            cy > 0 ? cp - width : -1,
            cy + 1 < height ? cp + width : -1,
          ];
          for (const np of neighbors) {
            if (np < 0 || bgMask[np] || compVisited[np]) continue;
            const nIdx = np * 4;
            if (
              cleaned[nIdx + 3] > 20 &&
              isChromaMatch(
                cleaned[nIdx],
                cleaned[nIdx + 1],
                cleaned[nIdx + 2],
                detected,
                config.tolerance,
              )
            ) {
              compVisited[np] = 1;
              compQueue[ct++] = np;
            }
          }
        }

        const area = ct;
        const meanRx = (sumX / area - minX) / fgW;
        const meanRy = (sumY / area - minY) / fgH;
        const inEyeZone =
          meanRx >= EYE_SAFE_BOX.xMin &&
          meanRx <= EYE_SAFE_BOX.xMax &&
          meanRy >= EYE_SAFE_BOX.yMin &&
          meanRy <= EYE_SAFE_BOX.yMax;

        // Always-Follow Rule #4: preserve face/eye zone white pockets < pocketThreshold px
        const shouldProtectEyeWhite =
          detected === 'white' && inEyeZone && area < config.pocketThreshold;

        if (shouldProtectEyeWhite) {
          eyeZonePreserved = true;
        } else if (detected !== 'white' || area >= config.pocketThreshold || !inEyeZone) {
          for (let i = 0; i < ct; i++) {
            bgMask[compQueue[i]] = 1;
          }
          if (area >= 12) trappedPocketsRemoved++;
        }
      }
    }
  }

  // Apply background transparency
  const alpha = new Uint8ClampedArray(total);
  for (let p = 0; p < total; p++) {
    alpha[p] = bgMask[p] ? 0 : cleaned[p * 4 + 3];
  }

  // Step 3: Edge Erosion (0..3 px)
  const erosionSteps = Math.max(0, Math.min(3, Math.round(config.erosion)));
  for (let step = 0; step < erosionSteps; step++) {
    const prev = new Uint8ClampedArray(alpha);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (prev[p] === 0) continue;
        if (
          prev[p - 1] === 0 ||
          prev[p + 1] === 0 ||
          prev[p - width] === 0 ||
          prev[p + width] === 0
        ) {
          alpha[p] = 0;
        }
      }
    }
  }

  // Step 4: Edge Feather (0..2 px)
  const featherSteps = Math.max(0, Math.min(2, Math.round(config.feather)));
  for (let step = 0; step < featherSteps; step++) {
    const prev = new Uint8ClampedArray(alpha);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (prev[p] === 0) continue;
        const avg =
          (prev[p] * 4 +
            prev[p - 1] +
            prev[p + 1] +
            prev[p - width] +
            prev[p + width]) /
          8;
        if (avg < 248) {
          alpha[p] = Math.round(avg);
        }
      }
    }
  }

  // Step 5: Compute 3px outer silhouette rim (`edge_band`) & apply Despill
  const distToBg = new Uint8Array(total);
  distToBg.fill(99);
  for (let p = 0; p < total; p++) {
    if (alpha[p] < 16) distToBg[p] = 0;
  }

  for (let ring = 1; ring <= 3; ring++) {
    const prev = new Uint8Array(distToBg);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const p = y * width + x;
        if (prev[p] <= ring - 1) continue;
        if (
          prev[p - 1] === ring - 1 ||
          prev[p + 1] === ring - 1 ||
          prev[p - width] === ring - 1 ||
          prev[p + width] === ring - 1
        ) {
          distToBg[p] = ring;
        }
      }
    }
  }

  const despillStrength = Math.max(0, Math.min(1, config.despill));
  let rimTotalPixels = 0;
  let rimSpillPixels = 0;
  let rimWhiteHaloPixels = 0;

  for (let p = 0; p < total; p++) {
    const idx = p * 4;
    cleaned[idx + 3] = alpha[p];
    if (alpha[p] === 0) {
      cleaned[idx] = 0;
      cleaned[idx + 1] = 0;
      cleaned[idx + 2] = 0;
      continue;
    }

    const onRim = distToBg[p] >= 1 && distToBg[p] <= 3;
    if (onRim) {
      // Apply despill suppression on outer rim
      let r = cleaned[idx];
      let g = cleaned[idx + 1];
      let b = cleaned[idx + 2];

      if (despillStrength > 0) {
        if (detected === 'green') {
          const maxRB = Math.max(r, b);
          if (g > maxRB) {
            g = Math.round(g - (g - maxRB) * despillStrength);
            cleaned[idx + 1] = g;
          }
        } else if (detected === 'magenta') {
          const minRB = Math.min(r, b);
          if (minRB > g) {
            const excess = (minRB - g) * despillStrength;
            r = Math.round(Math.max(0, r - excess * 0.85));
            b = Math.round(Math.max(0, b - excess * 0.85));
            cleaned[idx] = r;
            cleaned[idx + 2] = b;
          }
        }
      }

      // Rim-calibrated QA measurement (Always-Follow Rule #4: ONLY 3px outer rim)
      rimTotalPixels++;
      const [h, s, v] = rgbToHsv(r, g, b);
      if (detected === 'green' && s > 0.35 && v > 0.25 && h >= 80 && h <= 160 && g - Math.max(r, b) > 28) {
        rimSpillPixels++;
      } else if (
        detected === 'magenta' &&
        s > 0.35 &&
        v > 0.25 &&
        h >= 275 &&
        h <= 330 &&
        Math.min(r, b) - g > 28
      ) {
        rimSpillPixels++;
      }

      if (s < 0.1 && v > 0.88 && alpha[p] < 245) {
        rimWhiteHaloPixels++;
      }
    }
  }

  const rimSpillPct = rimTotalPixels > 0 ? Number(((rimSpillPixels / rimTotalPixels) * 100).toFixed(2)) : 0;
  const whiteHaloPct =
    rimTotalPixels > 0 ? Number(((rimWhiteHaloPixels / rimTotalPixels) * 100).toFixed(2)) : 0;

  const passed = rimSpillPct <= 4.5 && whiteHaloPct <= 12.0;
  const notes: string[] = [];
  if (rimSpillPct > 4.5) {
    notes.push(`Outer 3px rim chroma spill (${rimSpillPct}%) exceeds 4.5% cap — raise Tolerance or Despill.`);
  }
  if (whiteHaloPct > 12.0) {
    notes.push(`White edge halo (${whiteHaloPct}%) exceeds 12% cap — increase Erosion by +1 px.`);
  }
  if (passed) {
    notes.push(
      `Rim-calibrated QA PASS (${rimSpillPixels} rim spill px / ${rimSpillPct}%, ${whiteHaloPct}% halo).`,
    );
  }

  return {
    cleaned,
    audit: {
      passed,
      status: passed ? 'PASS' : 'FAIL',
      keyDetected: detected,
      rimSpillPixels,
      rimSpillPct,
      whiteHaloPct,
      eyeZonePreserved,
      trappedPocketsRemoved,
      notes,
    },
  };
}
