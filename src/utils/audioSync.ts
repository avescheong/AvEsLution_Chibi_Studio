import type { CaptionChunk, CaptionWord, VoSegment } from '../types/studio';
import {
  buildChunkedSegmentCaptions,
  computeWordWeightSum,
  estimateSegmentDuration,
  tokenizeWords,
} from './captionAligner';

export interface AudioEnvelopeAnalysis {
  durationSec: number;
  speechStartSec: number;
  speechEndSec: number;
  pauseCenters: number[];
  peaks120: number[];
}

/**
 * Pure 10ms RMS voice-activity & silence-valley detector.
 * Works directly on decoded WebAudio PCM samples in the browser AND in Bun/Node tests.
 */
export function analyzeAudioEnvelope(
  samples: Float32Array,
  sampleRate: number,
): AudioEnvelopeAnalysis {
  const safeRate = Math.max(8000, sampleRate || 24000);
  const durationSec = Number((samples.length / safeRate).toFixed(2));
  if (samples.length === 0 || durationSec <= 0) {
    return {
      durationSec: 0,
      speechStartSec: 0,
      speechEndSec: 0,
      pauseCenters: [],
      peaks120: [],
    };
  }

  // 10ms energy frames
  const frameSize = Math.max(80, Math.round(safeRate * 0.01));
  const frameCount = Math.max(1, Math.floor(samples.length / frameSize));
  const rmsFrames = new Float32Array(frameCount);
  let peakRms = 0;

  for (let fi = 0; fi < frameCount; fi++) {
    const start = fi * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sumSq = 0;
    const step = Math.max(1, Math.floor((end - start) / 40));
    let n = 0;
    for (let j = start; j < end; j += step) {
      const v = samples[j];
      sumSq += v * v;
      n++;
    }
    const rms = n > 0 ? Math.sqrt(sumSq / n) : 0;
    rmsFrames[fi] = rms;
    if (rms > peakRms) peakRms = rms;
  }

  const threshold = Math.max(0.008, peakRms * 0.055);

  // First sustained active frame (at least 2 consecutive frames above threshold)
  let firstSpeechIdx = 0;
  for (let i = 0; i < frameCount; i++) {
    if (rmsFrames[i] >= threshold && (i + 1 >= frameCount || rmsFrames[i + 1] >= threshold * 0.8)) {
      firstSpeechIdx = i;
      break;
    }
  }

  let lastSpeechIdx = frameCount - 1;
  for (let i = frameCount - 1; i >= 0; i--) {
    if (rmsFrames[i] >= threshold && (i - 1 < 0 || rmsFrames[i - 1] >= threshold * 0.8)) {
      lastSpeechIdx = i;
      break;
    }
  }
  if (lastSpeechIdx < firstSpeechIdx) {
    firstSpeechIdx = 0;
    lastSpeechIdx = frameCount - 1;
  }

  const frameDur = frameSize / safeRate;
  const speechStartSec = Number(Math.max(0, firstSpeechIdx * frameDur - 0.05).toFixed(3));
  const speechEndSec = Number(
    Math.min(durationSec, (lastSpeechIdx + 1) * frameDur + 0.08).toFixed(3),
  );

  // Detect internal silence valleys >= 0.16s (16 frames) strictly inside speech bounds
  const minPauseFrames = Math.max(12, Math.round(0.16 / frameDur));
  const pauseCenters: number[] = [];
  let quietStart = -1;
  for (let i = firstSpeechIdx + 20; i < lastSpeechIdx - 20; i++) {
    if (rmsFrames[i] < threshold) {
      if (quietStart === -1) quietStart = i;
    } else if (quietStart !== -1) {
      const len = i - quietStart;
      if (len >= minPauseFrames) {
        const centerSec = Number((((quietStart + i) * 0.5) * frameDur).toFixed(3));
        if (centerSec > speechStartSec + 0.35 && centerSec < speechEndSec - 0.35) {
          pauseCenters.push(centerSec);
        }
      }
      quietStart = -1;
    }
  }

  // 120-bar peak waveform for timeline strip
  const bars = 120;
  const barStep = Math.max(1, Math.floor(samples.length / bars));
  const peaks120 = Array.from({ length: bars }, (_, bi) => {
    let max = 0;
    const start = bi * barStep;
    const end = Math.min(samples.length, start + barStep);
    const innerStep = Math.max(1, Math.floor(barStep / 32));
    for (let j = start; j < end; j += innerStep) {
      const v = Math.abs(samples[j]);
      if (v > max) max = v;
    }
    return Number(Math.min(1, max).toFixed(3));
  });

  return { durationSec, speechStartSec, speechEndSec, pauseCenters, peaks120 };
}

export interface MasterAudioAlignResult {
  captions: CaptionChunk[];
  totalDuration: number;
  segmentTimings: Array<{ id: number; start: number; end: number }>;
  updatedSegments: VoSegment[];
}

/**
 * Synchronizes segmented narration script directly onto a continuous master audio file
 * using active speech onset/offset bounds, exact spoken character+punctuation weight,
 * and monotonic snapping onto detected acoustic pause valleys (NO phantom gap_after inflation!).
 */
export function alignCaptionsToMasterAudio(
  segments: VoSegment[],
  options: {
    totalDurationSec: number;
    speechStartSec?: number;
    speechEndSec?: number;
    pauseCenters?: number[];
    maxWords: number;
    maxChars: number;
    leadInMs: number;
    offsetSec?: number;
    stretch?: number;
  },
): MasterAudioAlignResult {
  const maxWords = Math.max(4, Math.min(8, Math.round(options.maxWords)));
  const maxChars = Math.max(32, Math.min(48, Math.round(options.maxChars)));
  const leadInSec = Math.max(-0.05, Math.min(0, options.leadInMs / 1000));
  const offsetSec = Math.max(-2.0, Math.min(2.0, Number(options.offsetSec) || 0));
  const stretch = Math.max(0.9, Math.min(1.1, Number(options.stretch) || 1.0));

  const rawDur = Math.max(1, options.totalDurationSec || 1);
  const baseStart = Math.max(
    0,
    Math.min(rawDur * 0.4, Number(options.speechStartSec ?? 0) || 0),
  );
  const rawEnd =
    options.speechEndSec && options.speechEndSec > baseStart + 0.6
      ? Math.min(rawDur, options.speechEndSec)
      : rawDur;
  const activeSpan = Math.max(0.8, (rawEnd - baseStart) * stretch);

  // Weight every segment identically to word-level timing (characters + punctuation cadence)
  const segWeights = segments.map((seg) => Math.max(4, computeWordWeightSum(seg.text)));
  const totalWeight = Math.max(1, segWeights.reduce((a, b) => a + b, 0));

  // Build ideal proportional boundary timestamps between segments inside [baseStart, baseStart + activeSpan]
  const boundaries: number[] = [baseStart];
  let wAcc = 0;
  const pauses = (options.pauseCenters || []).slice().sort((a, b) => a - b);

  for (let i = 0; i < segments.length; i++) {
    wAcc += segWeights[i];
    const isLast = i === segments.length - 1;
    let boundary = baseStart + (wAcc / totalWeight) * activeSpan;

    if (!isLast && pauses.length > 0) {
      const prevBound = boundaries[i];
      const approxSegDur = (segWeights[i] / totalWeight) * activeSpan;
      const maxSnapDist = Math.min(1.8, Math.max(0.35, approxSegDur * 0.35));
      const minNext = prevBound + 0.5;
      const remainingMin = (segments.length - 1 - i) * 0.5;
      const maxAllowed = baseStart + activeSpan - remainingMin;

      let bestPause: number | null = null;
      let bestDist = maxSnapDist;
      for (const p of pauses) {
        const mappedP = baseStart + (p - baseStart) * stretch;
        if (mappedP <= minNext || mappedP >= maxAllowed) continue;
        const dist = Math.abs(mappedP - boundary);
        if (dist < bestDist) {
          bestDist = dist;
          bestPause = mappedP;
        }
      }
      if (bestPause !== null) {
        boundary = bestPause;
      }
    }

    boundaries.push(Number(boundary.toFixed(3)));
  }

  const captions: CaptionChunk[] = [];
  const segmentTimings: Array<{ id: number; start: number; end: number }> = [];
  const updatedSegments: VoSegment[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const rawSegStart = boundaries[i] + offsetSec;
    const rawSegEnd = boundaries[i + 1] + offsetSec;
    const prevEnd = segmentTimings[i - 1]?.end ?? 0;
    const segStart = Number(Math.max(prevEnd, Math.max(0, rawSegStart)).toFixed(3));
    const segEnd = Number(Math.max(segStart + 0.3, Math.max(0.3, rawSegEnd)).toFixed(3));
    const segDur = Number(Math.max(0.3, segEnd - segStart).toFixed(2));

    segmentTimings.push({ id: seg.id, start: segStart, end: segEnd });
    updatedSegments.push({
      ...seg,
      durationSec: segDur > 0 ? segDur : estimateSegmentDuration(seg.text, 145),
    });

    const segCaptions = buildChunkedSegmentCaptions(
      seg.id,
      seg.text,
      segStart,
      segEnd,
      {
        maxWords,
        maxChars,
        leadInSec,
        minPrevEnd: captions[captions.length - 1]?.end ?? 0,
      },
    );
    captions.push(...segCaptions);
  }

  const totalDuration = Number(
    Math.max(rawDur, segmentTimings[segmentTimings.length - 1]?.end ?? 1).toFixed(2),
  );
  return { captions, totalDuration, segmentTimings, updatedSegments };
}

/**
 * Pure shift & stretch transform for instant caption sync fine-tuning.
 */
export function shiftAndStretchCaptions(
  captions: CaptionChunk[],
  offsetDeltaSec: number,
  stretchRatio = 1,
  anchorSec = 0,
): CaptionChunk[] {
  const safeStretch = Math.max(0.85, Math.min(1.15, stretchRatio || 1));
  const mapT = (t: number) =>
    Number(Math.max(0, anchorSec + (t - anchorSec) * safeStretch + offsetDeltaSec).toFixed(3));

  let prevEnd = 0;
  return captions.map((c) => {
    const start = Math.max(prevEnd, mapT(c.start));
    const end = Math.max(start + 0.08, mapT(c.end));
    prevEnd = end;
    const words = (c.words || []).map((w, idx) => {
      const ws = idx === 0 ? start : Math.max(start, mapT(w.start));
      const we = Math.min(end, Math.max(ws + 0.04, mapT(w.end)));
      return { ...w, start: Number(ws.toFixed(3)), end: Number(we.toFixed(3)) };
    });
    return {
      ...c,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      words,
    };
  });
}

function parseSrtTimestampToSec(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return Number((parts[0] * 3600 + parts[1] * 60 + parts[2]).toFixed(3));
  }
  if (parts.length === 2) {
    return Number((parts[0] * 60 + parts[1]).toFixed(3));
  }
  return Number(parts[0].toFixed(3));
}

/**
 * Parses standard .SRT or .VTT caption files directly into millisecond-locked karaoke chunks.
 */
export function parseSrtOrVttCaptions(rawText: string): CaptionChunk[] {
  const normalized = rawText
    .replace(/\r\n/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/i, '')
    .trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const chunks: CaptionChunk[] = [];
  let prevEnd = 0;

  blocks.forEach((block, bi) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) return;

    const [rawStart, rawEndRest] = lines[arrowIdx].split('-->');
    const rawEnd = rawEndRest.trim().split(/\s+/)[0];
    const start = Math.max(prevEnd, parseSrtTimestampToSec(rawStart));
    const end = Math.max(start + 0.12, parseSrtTimestampToSec(rawEnd));
    prevEnd = end;

    const text = lines
      .slice(arrowIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const tokens = tokenizeWords(text);
    if (tokens.length === 0) return;

    const span = end - start;
    const words: CaptionWord[] = tokens.map((tok, wi) => {
      const ws = start + (wi / tokens.length) * span;
      const we = start + ((wi + 1) / tokens.length) * span;
      return {
        w: tok,
        start: Number(ws.toFixed(3)),
        end: Number(Math.max(ws + 0.04, we).toFixed(3)),
      };
    });

    chunks.push({
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      text: tokens.join(' '),
      words,
      seg_id: bi + 1,
    });
  });

  return chunks;
}
