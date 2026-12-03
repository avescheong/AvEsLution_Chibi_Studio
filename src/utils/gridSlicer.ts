/**
 * Pure Contact-Sheet Grid Detector & Slicer for Gemini Bulk Images.
 * Automatically detects pure white or black dividing gutters in multi-panel Gemini
 * contact sheets (2x2, 3x2, 3x3, etc.), trims outer borders & JPEG anti-aliasing fringes,
 * skips blank placeholder cells, and slices each panel cleanly in the browser Canvas.
 */

export interface GridCellRect {
  row: number;
  col: number;
  x: number;
  y: number;
  width: number;
  height: number;
  isBlankPlaceholder: boolean;
}

export interface DetectedGridResult {
  isGrid: boolean;
  rows: number;
  cols: number;
  gutterColor: 'white' | 'black' | 'none';
  cells: GridCellRect[];
}

export interface SlicedSheetOutput {
  detected: DetectedGridResult;
  panels: Array<{
    rect: GridCellRect;
    dataUrl: string;
  }>;
}

function isNearWhite(r: number, g: number, b: number): boolean {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  return r >= 230 && g >= 230 && b >= 230 && maxC - minC <= 24;
}

function isNearBlack(r: number, g: number, b: number): boolean {
  return r <= 24 && g <= 24 && b <= 24;
}

interface Interval {
  start: number;
  end: number; // exclusive
}

function findContiguousRuns(flags: boolean[]): Interval[] {
  const runs: Interval[] = [];
  let i = 0;
  while (i < flags.length) {
    if (!flags[i]) {
      i++;
      continue;
    }
    const start = i;
    while (i < flags.length && flags[i]) i++;
    runs.push({ start, end: i });
  }
  return runs;
}

function extractContentIntervals(
  gutterFlags: boolean[],
  totalSize: number,
  edgeShavePx: number,
): Interval[] {
  const runs = findContiguousRuns(gutterFlags);

  // Determine inner bounds after trimming outer margin gutters (up to 8% of dimension)
  let minBound = 0;
  let maxBound = totalSize;

  const validInternalGutters: Interval[] = [];
  const maxOuterTrim = Math.floor(totalSize * 0.08);
  const maxGutterThickness = Math.max(4, Math.floor(totalSize * 0.08));

  for (const run of runs) {
    const thickness = run.end - run.start;
    if (run.start === 0) {
      if (thickness <= maxOuterTrim) {
        minBound = run.end;
      }
      continue;
    }
    if (run.end === totalSize) {
      if (thickness <= maxOuterTrim) {
        maxBound = run.start;
      }
      continue;
    }
    // Internal dividing gutter must be at least 2px thick and not swallow half the image
    if (thickness >= 2 && thickness <= maxGutterThickness) {
      validInternalGutters.push(run);
    }
  }

  // Build content segments between internal gutters
  const rawSegments: Interval[] = [];
  let cursor = minBound;
  for (const g of validInternalGutters) {
    if (g.start > cursor) {
      rawSegments.push({ start: cursor, end: g.start });
    }
    cursor = g.end;
  }
  if (maxBound > cursor) {
    rawSegments.push({ start: cursor, end: maxBound });
  }

  // Keep only substantial panels (at least 9% of total size — supports up to 6x6 / 7x7 grids) and shave anti-aliasing fringe
  const minPanelSize = Math.max(12, Math.floor(totalSize * 0.09));
  const panels: Interval[] = [];
  for (const seg of rawSegments) {
    if (seg.end - seg.start < minPanelSize) continue;
    const shavedStart = Math.min(seg.end - 4, seg.start + edgeShavePx);
    const shavedEnd = Math.max(shavedStart + 4, seg.end - edgeShavePx);
    panels.push({ start: shavedStart, end: shavedEnd });
  }

  return panels;
}

function isCellBlank(
  rgba: Uint8ClampedArray,
  imgWidth: number,
  x: number,
  y: number,
  width: number,
  height: number,
  gutterColor: 'white' | 'black' | 'none',
): boolean {
  if (gutterColor === 'none') return false;
  const stepX = Math.max(1, Math.floor(width / 24));
  const stepY = Math.max(1, Math.floor(height / 24));
  let total = 0;
  let matching = 0;

  for (let py = y + 2; py < y + height - 2; py += stepY) {
    for (let px = x + 2; px < x + width - 2; px += stepX) {
      const idx = (py * imgWidth + px) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      total++;
      if (gutterColor === 'white' ? isNearWhite(r, g, b) : isNearBlack(r, g, b)) {
        matching++;
      }
    }
  }

  return total > 0 && matching / total >= 0.94;
}

function detectRowCollageGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  color: 'white' | 'black',
  yIntervals: Interval[],
  edgeShavePx: number,
  threshold: number,
): DetectedGridResult | null {
  if (yIntervals.length < 2 || yIntervals.length > 7) return null;
  const ySizes = yIntervals.map((iv) => iv.end - iv.start);
  if (Math.min(...ySizes) / Math.max(...ySizes) < 0.45) return null;

  const sampleStepX = width > 1200 ? 2 : 1;
  const isMatch = color === 'white' ? isNearWhite : isNearBlack;
  const rowCells: GridCellRect[] = [];
  let maxRowCols = 1;

  for (let r = 0; r < yIntervals.length; r++) {
    const yv = yIntervals[r];
    const rowHeight = yv.end - yv.start;
    const rowSampleStepY = rowHeight > 600 ? 2 : 1;
    const colFrac = new Float32Array(width);
    const colSamples = Math.max(1, Math.ceil(rowHeight / rowSampleStepY));

    for (let x = 0; x < width; x += sampleStepX) {
      let matchCount = 0;
      for (let y = yv.start; y < yv.end; y += rowSampleStepY) {
        const idx = (y * width + x) * 4;
        if (isMatch(rgba[idx], rgba[idx + 1], rgba[idx + 2])) matchCount++;
      }
      const frac = matchCount / colSamples;
      colFrac[x] = frac;
      if (sampleStepX === 2 && x + 1 < width) colFrac[x + 1] = frac;
    }

    const rowXIntervals = extractContentIntervals(
      Array.from(colFrac, (v) => v >= threshold),
      width,
      edgeShavePx,
    );
    if (rowXIntervals.length === 0 || rowXIntervals.length > 7) return null;
    if (rowXIntervals.length >= 2) {
      const rxSizes = rowXIntervals.map((iv) => iv.end - iv.start);
      if (Math.min(...rxSizes) / Math.max(...rxSizes) < 0.5) return null;
    }

    maxRowCols = Math.max(maxRowCols, rowXIntervals.length);
    for (let c = 0; c < rowXIntervals.length; c++) {
      const xv = rowXIntervals[c];
      const cw = xv.end - xv.start;
      rowCells.push({
        row: r,
        col: c,
        x: xv.start,
        y: yv.start,
        width: cw,
        height: rowHeight,
        isBlankPlaceholder: isCellBlank(rgba, width, xv.start, yv.start, cw, rowHeight, color),
      });
    }
  }

  if (maxRowCols < 2 || rowCells.length < 2) return null;

  return {
    isGrid: true,
    rows: yIntervals.length,
    cols: maxRowCols,
    gutterColor: color,
    cells: rowCells,
  };
}

/**
 * Pure pixel-level contact sheet detector. Works cleanly in Node tests & browser Canvas.
 */
export function detectContactSheetGrid(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): DetectedGridResult {
  const wholeCell: GridCellRect = {
    row: 0,
    col: 0,
    x: 0,
    y: 0,
    width,
    height,
    isBlankPlaceholder: false,
  };

  if (width < 32 || height < 32) {
    return { isGrid: false, rows: 1, cols: 1, gutterColor: 'none', cells: [wholeCell] };
  }

  // Sample every 2nd pixel on very large images for fast sub-10ms detection
  const sampleStepX = width > 1200 ? 2 : 1;
  const sampleStepY = height > 1200 ? 2 : 1;

  const colWhite = new Float32Array(width);
  const colBlack = new Float32Array(width);
  const rowWhite = new Float32Array(height);
  const rowBlack = new Float32Array(height);

  // Compute column gutter fractions
  const colSamples = Math.ceil(height / sampleStepY);
  for (let x = 0; x < width; x++) {
    let wCount = 0;
    let bCount = 0;
    for (let y = 0; y < height; y += sampleStepY) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      if (isNearWhite(r, g, b)) wCount++;
      else if (isNearBlack(r, g, b)) bCount++;
    }
    colWhite[x] = wCount / colSamples;
    colBlack[x] = bCount / colSamples;
  }

  // Compute row gutter fractions
  const rowSamples = Math.ceil(width / sampleStepX);
  for (let y = 0; y < height; y++) {
    let wCount = 0;
    let bCount = 0;
    for (let x = 0; x < width; x += sampleStepX) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      if (isNearWhite(r, g, b)) wCount++;
      else if (isNearBlack(r, g, b)) bCount++;
    }
    rowWhite[y] = wCount / rowSamples;
    rowBlack[y] = bCount / rowSamples;
  }

  // Evaluate both white and black gutter hypotheses and pick whichever produces a clean grid
  const threshold = 0.88;
  const edgeShavePx = Math.min(4, Math.max(1, Math.round(Math.min(width, height) * 0.002)));

  const candidates: Array<{
    color: 'white' | 'black';
    xIntervals: Interval[];
    yIntervals: Interval[];
  }> = [
    {
      color: 'white',
      xIntervals: extractContentIntervals(
        Array.from(colWhite, (v) => v >= threshold),
        width,
        edgeShavePx,
      ),
      yIntervals: extractContentIntervals(
        Array.from(rowWhite, (v) => v >= threshold),
        height,
        edgeShavePx,
      ),
    },
    {
      color: 'black',
      xIntervals: extractContentIntervals(
        Array.from(colBlack, (v) => v >= threshold),
        width,
        edgeShavePx,
      ),
      yIntervals: extractContentIntervals(
        Array.from(rowBlack, (v) => v >= threshold),
        height,
        edgeShavePx,
      ),
    },
  ];

  // Prefer white gutters if both match, or whichever produces >= 2 balanced panels (max 7x7 for up to 6x6 cast sheets)
  let best: (typeof candidates)[number] | null = null;
  for (const cand of candidates) {
    const cols = cand.xIntervals.length;
    const rows = cand.yIntervals.length;
    if (cols * rows < 2 || cols > 7 || rows > 7) continue;

    // Allow mild aspect drift (ratio >= 0.52) so slightly uneven Gemini grids still auto-slice cleanly
    const xSizes = cand.xIntervals.map((iv) => iv.end - iv.start);
    const ySizes = cand.yIntervals.map((iv) => iv.end - iv.start);
    const xRatio = Math.min(...xSizes) / Math.max(...xSizes);
    const yRatio = Math.min(...ySizes) / Math.max(...ySizes);
    if (xRatio < 0.52 || yRatio < 0.52) continue;

    if (!best || cols * rows > best.xIntervals.length * best.yIntervals.length) {
      best = cand;
    }
  }

  // Fallback for asymmetrical collage sheets (e.g., 3 panels on Row 1 + 2 wider panels on Row 2)
  const uniformCellCount = best ? best.xIntervals.length * best.yIntervals.length : 0;
  if (!best || (best.xIntervals.length === 1 && best.yIntervals.length >= 2)) {
    for (const cand of candidates) {
      const collage = detectRowCollageGrid(
        rgba,
        width,
        height,
        cand.color,
        cand.yIntervals,
        edgeShavePx,
        threshold,
      );
      if (collage && collage.cells.length > uniformCellCount) {
        return collage;
      }
    }
  }

  if (!best) {
    return { isGrid: false, rows: 1, cols: 1, gutterColor: 'none', cells: [wholeCell] };
  }

  const cells: GridCellRect[] = [];
  best.yIntervals.forEach((yv, row) => {
    best!.xIntervals.forEach((xv, col) => {
      const cw = xv.end - xv.start;
      const ch = yv.end - yv.start;
      cells.push({
        row,
        col,
        x: xv.start,
        y: yv.start,
        width: cw,
        height: ch,
        isBlankPlaceholder: isCellBlank(rgba, width, xv.start, yv.start, cw, ch, best!.color),
      });
    });
  });

  return {
    isGrid: true,
    rows: best.yIntervals.length,
    cols: best.xIntervals.length,
    gutterColor: best.color,
    cells,
  };
}

/**
 * Computes uniform grid cells for manual split overrides (e.g., borderless Gemini sheets).
 */
export function buildManualGridCells(
  width: number,
  height: number,
  cols: number,
  rows: number,
  trimPct = 0.008,
): GridCellRect[] {
  const safeCols = Math.max(1, Math.min(7, cols));
  const safeRows = Math.max(1, Math.min(7, rows));
  const cellW = width / safeCols;
  const cellH = height / safeRows;
  const trimX = safeCols > 1 ? Math.round(cellW * trimPct) : 0;
  const trimY = safeRows > 1 ? Math.round(cellH * trimPct) : 0;

  const cells: GridCellRect[] = [];
  for (let r = 0; r < safeRows; r++) {
    for (let c = 0; c < safeCols; c++) {
      const x = Math.round(c * cellW) + trimX;
      const y = Math.round(r * cellH) + trimY;
      const right = Math.round((c + 1) * cellW) - trimX;
      const bottom = Math.round((r + 1) * cellH) - trimY;
      cells.push({
        row: r,
        col: c,
        x,
        y,
        width: Math.max(8, right - x),
        height: Math.max(8, bottom - y),
        isBlankPlaceholder: false,
      });
    }
  }
  return cells;
}

/**
 * Browser Canvas helper: decodes a data URL, auto-detects (or applies manual) grid split,
 * and returns individual cropped panel data URLs ready for scenes or chroma-keying.
 */
export async function sliceImageDataUrlWithGrid(
  dataUrl: string,
  mode: 'auto' | { cols: number; rows: number } = 'auto',
  outputMime: 'image/png' | 'image/jpeg' = 'image/jpeg',
): Promise<SlicedSheetOutput> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);

      let detected: DetectedGridResult;
      if (mode === 'auto') {
        const imageData = ctx.getImageData(0, 0, w, h);
        detected = detectContactSheetGrid(imageData.data, w, h);
      } else if (mode.cols === 1 && mode.rows === 1) {
        detected = {
          isGrid: false,
          rows: 1,
          cols: 1,
          gutterColor: 'none',
          cells: [
            { row: 0, col: 0, x: 0, y: 0, width: w, height: h, isBlankPlaceholder: false },
          ],
        };
      } else {
        const imageData = ctx.getImageData(0, 0, w, h);
        const auto = detectContactSheetGrid(imageData.data, w, h);
        // If auto-detection already matched the exact requested cols×rows, use its razor-sharp gutter rects!
        if (auto.isGrid && auto.cols === mode.cols && auto.rows === mode.rows) {
          detected = auto;
        } else {
          detected = {
            isGrid: true,
            rows: mode.rows,
            cols: mode.cols,
            gutterColor: 'none',
            cells: buildManualGridCells(w, h, mode.cols, mode.rows),
          };
        }
      }

      const activeCells = detected.cells.filter((c) => !c.isBlankPlaceholder);
      const panels = activeCells.map((rect) => {
        const outCanvas = document.createElement('canvas');
        outCanvas.width = rect.width;
        outCanvas.height = rect.height;
        const outCtx = outCanvas.getContext('2d')!;
        outCtx.drawImage(
          canvas,
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          0,
          0,
          rect.width,
          rect.height,
        );
        const panelUrl =
          outputMime === 'image/png'
            ? outCanvas.toDataURL('image/png')
            : outCanvas.toDataURL('image/jpeg', 0.92);
        return { rect, dataUrl: panelUrl };
      });

      resolve({ detected, panels });
    };
    img.onerror = () => reject(new Error('Could not decode uploaded sheet image.'));
    img.src = dataUrl;
  });
}
