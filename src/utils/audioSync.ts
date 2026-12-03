import type {
  AudioPauseSpan,
  CaptionChunk,
  CaptionWord,
  VoSegment,
} from '../types/studio';
import {
  buildChunkedSegmentCaptions,
  estimateSegmentDuration,
  tokenizeWords,
} from './captionAligner';

export interface AudioEnvelopeAnalysis {
  durationSec: number;
  speechStartSec: number;
  speechEndSec: number;
  pauses: AudioPauseSpan[];
  pauseCenters: number[];
  peaks120: number[];
}

/**
 * Pure 10ms RMS voice-activity & silence-valley detector.
 * Works directly on decoded WebAudio PCM samples in the browser AND in Bun/Node tests.
 * Captures exact silence start/end/duration spans so captions never bleed across pauses.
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
      pauses: [],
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

  const threshold = Math.max(0.008, peakRms * 0.048);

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
  const speechStartSec = Number(Math.max(0, firstSpeechIdx * frameDur - 0.02).toFixed(3));
  const speechEndSec = Number(
    Math.min(durationSec, (lastSpeechIdx + 1) * frameDur + 0.04).toFixed(3),
  );

  // Detect internal silence valleys >= 0.14s strictly inside speech bounds
  const minPauseFrames = Math.max(10, Math.round(0.14 / frameDur));
  const pauses: AudioPauseSpan[] = [];
  let quietStart = -1;
  for (let i = firstSpeechIdx + 15; i < lastSpeechIdx - 15; i++) {
    if (rmsFrames[i] < threshold) {
      if (quietStart === -1) quietStart = i;
    } else if (quietStart !== -1) {
      const len = i - quietStart;
      if (len >= minPauseFrames) {
        const pStart = Number((quietStart * frameDur).toFixed(3));
        const pEnd = Number((i * frameDur).toFixed(3));
        const dur = Number((pEnd - pStart).toFixed(3));
        const center = Number(((pStart + pEnd) * 0.5).toFixed(3));
        if (center > speechStartSec + 0.3 && center < speechEndSec - 0.3) {
          pauses.push({ start: pStart, end: pEnd, dur, center });
        }
      }
      quietStart = -1;
    }
  }

  const pauseCenters = pauses.map((p) => p.center);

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

  return { durationSec, speechStartSec, speechEndSec, pauses, pauseCenters, peaks120 };
}

/**
 * Decodes an embedded audio data URL (e.g. from a loaded project .json) via Web Audio
 * and runs full 10ms RMS envelope & pause-span extraction in the browser.
 */
export async function analyzeAudioDataUrlInBrowser(
  dataUrl: string,
): Promise<AudioEnvelopeAnalysis | null> {
  if (!dataUrl || typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  const ctx = new Ctx();
  try {
    const res = await fetch(dataUrl);
    const arrBuf = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrBuf);
    return analyzeAudioEnvelope(decoded.getChannelData(0), decoded.sampleRate);
  } catch {
    return null;
  } finally {
    await ctx.close().catch(() => {});
  }
}

export interface MasterAudioAlignResult {
  captions: CaptionChunk[];
  totalDuration: number;
  segmentTimings: Array<{ id: number; start: number; end: number }>;
  updatedSegments: VoSegment[];
}

function estimateSyllables(word: string): number {
  const clean = word.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!clean) return 1;
  if (/^\d+$/.test(clean)) return Math.max(1, Math.min(4, clean.length));
  const groups = clean.match(/[aeiouy]+/g);
  let count = groups ? groups.length : 1;
  if (clean.length > 3 && clean.endsWith('e') && !clean.endsWith('le') && count > 1) {
    count--;
  }
  return Math.max(1, count);
}

function computeSpokenSentenceWeight(text: string): number {
  const words = tokenizeWords(text);
  if (words.length === 0) return 1;
  let total = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const letters = w.replace(/[^a-zA-Z0-9]/g, '').length;
    const syl = estimateSyllables(w);
    const isLast = i === words.length - 1;
    // Internal comma/semicolon adds slight spoken hesitation; terminal period pause is handled by acoustic silence spans
    const internalPunct = !isLast && /[,;:—-]$/.test(w) ? 1.8 : 0;
    total += syl * 2.1 + letters * 0.32 + 0.9 + internalPunct;
  }
  return Math.max(2, total);
}

interface SentenceUnit {
  segIdx: number;
  segId: number;
  text: string;
  weight: number;
  isSegEnd: boolean;
}

function splitSegmentsIntoSentences(segments: VoSegment[]): SentenceUnit[] {
  const out: SentenceUnit[] = [];
  for (let segIdx = 0; segIdx < segments.length; segIdx++) {
    const seg = segments[segIdx];
    const cleaned = seg.text.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    const parts = cleaned
      .split(/(?<=[.!?]["']?)\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const list = parts.length > 0 ? parts : [cleaned];
    list.forEach((part, pi) => {
      out.push({
        segIdx,
        segId: seg.id,
        text: part,
        weight: computeSpokenSentenceWeight(part),
        isSegEnd: pi === list.length - 1,
      });
    });
  }
  return out;
}

/**
 * Computes exact [start, end] speech windows for every sentence using Viterbi Dynamic Programming
 * over detected acoustic silence spans. Sentences start when voice resumes (prevPause.end) and
 * end when voice stops (curPause.start), eliminating pause-bleed and cumulative drift.
 */
function alignSentencesWithAcousticPauses(
  sentences: SentenceUnit[],
  baseStart: number,
  activeEnd: number,
  pauses: AudioPauseSpan[],
): Array<{ start: number; end: number }> {
  const M = sentences.length;
  const activeSpan = Math.max(0.5, activeEnd - baseStart);
  if (M === 0) return [];
  if (M === 1) {
    return [{ start: baseStart, end: activeEnd }];
  }

  const filteredPauses = pauses
    .filter((p) => p.start > baseStart + 0.25 && p.end < activeEnd - 0.25 && p.dur >= 0.14)
    .sort((a, b) => a.start - b.start);

  if (filteredPauses.length === 0) {
    // Pure proportional fallback when audio has no internal pauses
    const totalW = Math.max(1, sentences.reduce((a, s) => a + s.weight, 0));
    const windows: Array<{ start: number; end: number }> = [];
    let cursor = baseStart;
    for (let i = 0; i < M; i++) {
      const dur = (sentences[i].weight / totalW) * activeSpan;
      const next = i === M - 1 ? activeEnd : cursor + dur;
      windows.push({ start: cursor, end: next });
      cursor = next;
    }
    return windows;
  }

  // Estimate active speech duration excluding the top (M - 1) major inter-sentence silences
  const majorPauseSum = filteredPauses
    .filter((p) => p.dur >= 0.34)
    .map((p) => p.dur)
    .sort((a, b) => b - a)
    .slice(0, M - 1)
    .reduce((a, b) => a + b, 0);
  const estActiveSpeech = Math.max(activeSpan * 0.52, activeSpan - Math.min(activeSpan * 0.35, majorPauseSum));
  const totalWeight = Math.max(1, sentences.reduce((a, s) => a + s.weight, 0));
  const expDur = sentences.map((s) => Math.max(0.35, (s.weight / totalWeight) * estActiveSpeech));

  // Anchors: 0 = speech start, 1..P = detected pauses, P+1 = speech end
  const anchors: AudioPauseSpan[] = [
    { start: baseStart, end: baseStart, dur: 0, center: baseStart },
    ...filteredPauses,
    { start: activeEnd, end: activeEnd, dur: 0, center: activeEnd },
  ];
  const A = anchors.length;
  const INF = 1e12;

  // dp[i][a] = min cost to align first i sentences ending at anchor a (sentence i-1 ends at anchors[a].start)
  const dp: number[][] = Array.from({ length: M + 1 }, () => new Array(A).fill(INF));
  const parentS: number[][] = Array.from({ length: M + 1 }, () => new Array(A).fill(-1));
  const parentA: number[][] = Array.from({ length: M + 1 }, () => new Array(A).fill(-1));
  dp[0][0] = 0;

  // Precompute prefix expected durations for fast multi-sentence span cost
  const prefExp = new Array<number>(M + 1).fill(0);
  for (let i = 0; i < M; i++) prefExp[i + 1] = prefExp[i] + expDur[i];

  const maxSpanSentences = Math.min(4, Math.max(2, Math.ceil(M / Math.max(1, filteredPauses.length)) + 1));

  for (let i = 0; i < M; i++) {
    for (let prevA = 0; prevA < A - 1; prevA++) {
      const baseCost = dp[i][prevA];
      if (baseCost >= INF * 0.5) continue;

      const tStart = anchors[prevA].end;

      for (let span = 1; span <= maxSpanSentences && i + span <= M; span++) {
        const nextI = i + span;
        const expectedSpanDur = prefExp[nextI] - prefExp[i];
        const isFinal = nextI === M;
        const isSegBoundary = sentences[nextI - 1].isSegEnd;

        const minNextA = isFinal ? A - 1 : prevA + 1;
        const maxNextA = isFinal ? A - 1 : A - 2;

        for (let nextA = minNextA; nextA <= maxNextA; nextA++) {
          const tEnd = anchors[nextA].start;
          const actualDur = tEnd - tStart;
          if (actualDur < 0.25) continue;
          // Prune wildly impossible stretch ratios
          if (!isFinal && (actualDur < expectedSpanDur * 0.3 || actualDur > expectedSpanDur * 2.8)) {
            continue;
          }

          const ratio = Math.max(0.15, actualDur / Math.max(0.35, expectedSpanDur));
          const logErr = Math.abs(Math.log(ratio));
          const absErr = Math.abs(actualDur - expectedSpanDur);
          let stepCost = logErr * 3.8 + absErr * 0.22;

          // Unsnapped interior sentence penalty when spanning > 1 sentence across a single acoustic block
          if (span > 1) {
            stepCost += (span - 1) * 1.45;
          }

          // Reward real sentence pauses; strongly favor >= 0.42s pauses for sentence/segment breaks
          if (!isFinal) {
            const pDur = anchors[nextA].dur;
            if (pDur >= 0.42) {
              stepCost -= Math.min(1.05, pDur) * (isSegBoundary ? 2.8 : 2.3);
            } else if (pDur >= 0.26) {
              stepCost -= pDur * (isSegBoundary ? 1.0 : 0.8);
            } else {
              stepCost += isSegBoundary ? 0.95 : 0.65;
            }
          }

          const cand = baseCost + stepCost;
          if (cand < dp[nextI][nextA]) {
            dp[nextI][nextA] = cand;
            parentS[nextI][nextA] = i;
            parentA[nextI][nextA] = prevA;
          }
        }
      }
    }
  }

  // Fallback if DP couldn't reach (M, A-1) under tight pruning
  if (dp[M][A - 1] >= INF * 0.5) {
    const totalW = Math.max(1, sentences.reduce((a, s) => a + s.weight, 0));
    const windows: Array<{ start: number; end: number }> = [];
    let cursor = baseStart;
    for (let i = 0; i < M; i++) {
      const dur = (sentences[i].weight / totalW) * activeSpan;
      const next = i === M - 1 ? activeEnd : cursor + dur;
      windows.push({ start: cursor, end: next });
      cursor = next;
    }
    return windows;
  }

  // Backtrack snapped blocks
  const blocks: Array<{ sStart: number; sEnd: number; tStart: number; tEnd: number }> = [];
  let ci = M;
  let ca = A - 1;
  while (ci > 0) {
    const pi = parentS[ci][ca];
    const pa = parentA[ci][ca];
    blocks.push({
      sStart: pi,
      sEnd: ci,
      tStart: anchors[pa].end,
      tEnd: anchors[ca].start,
    });
    ci = pi;
    ca = pa;
  }
  blocks.reverse();

  const windows: Array<{ start: number; end: number }> = new Array(M);
  for (const b of blocks) {
    const spanCount = b.sEnd - b.sStart;
    if (spanCount === 1) {
      windows[b.sStart] = { start: b.tStart, end: Math.max(b.tStart + 0.2, b.tEnd) };
    } else {
      let wSum = 0;
      for (let k = b.sStart; k < b.sEnd; k++) wSum += sentences[k].weight;
      let cursor = b.tStart;
      const totalSpan = Math.max(0.2 * spanCount, b.tEnd - b.tStart);
      for (let k = b.sStart; k < b.sEnd; k++) {
        const d = (sentences[k].weight / Math.max(1, wSum)) * totalSpan;
        const next = k === b.sEnd - 1 ? b.tEnd : cursor + d;
        windows[k] = { start: cursor, end: Math.max(cursor + 0.18, next) };
        cursor = windows[k].end;
      }
    }
  }

  return windows;
}

/**
 * Aligns clauses inside a single sentence onto internal comma/semicolon pauses if present,
 * returning timed word chunks without bleeding words across internal breath pauses.
 */
function buildSentenceCaptionsWithInternalPauses(
  segId: number,
  sentenceText: string,
  sentStart: number,
  sentEnd: number,
  internalPauses: AudioPauseSpan[],
  opts: {
    maxWords: number;
    maxChars: number;
    leadInSec: number;
    minPrevEnd: number;
  },
): CaptionChunk[] {
  // Split into comma/semicolon clauses if there are internal pauses inside this sentence
  const clauses = sentenceText
    .split(/(?<=[,;:])\s+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const usablePauses = internalPauses.filter(
    (p) => p.start > sentStart + 0.45 && p.end < sentEnd - 0.45 && p.dur >= 0.16,
  );

  if (clauses.length >= 2 && usablePauses.length > 0) {
    const clauseUnits: SentenceUnit[] = clauses.map((c, idx) => ({
      segIdx: 0,
      segId,
      text: c,
      weight: computeSpokenSentenceWeight(c),
      isSegEnd: idx === clauses.length - 1,
    }));
    const clauseWindows = alignSentencesWithAcousticPauses(
      clauseUnits,
      sentStart,
      sentEnd,
      usablePauses,
    );

    const out: CaptionChunk[] = [];
    let prevEnd = opts.minPrevEnd;
    for (let ci = 0; ci < clauses.length; ci++) {
      const wStart = Math.max(prevEnd, clauseWindows[ci].start);
      const wEnd = Math.max(wStart + 0.15, clauseWindows[ci].end);
      const chunks = buildChunkedSegmentCaptions(segId, clauses[ci], wStart, wEnd, {
        maxWords: opts.maxWords,
        maxChars: opts.maxChars,
        leadInSec: opts.leadInSec,
        minPrevEnd: prevEnd,
      });
      out.push(...chunks);
      if (chunks.length > 0) {
        prevEnd = chunks[chunks.length - 1].end;
      }
    }
    if (out.length > 0) return out;
  }

  return buildChunkedSegmentCaptions(segId, sentenceText, sentStart, sentEnd, {
    maxWords: opts.maxWords,
    maxChars: opts.maxChars,
    leadInSec: opts.leadInSec,
    minPrevEnd: opts.minPrevEnd,
  });
}

/**
 * Synchronizes segmented narration script directly onto a continuous master audio file
 * using active speech onset/offset bounds, syllable-aware spoken weights, and global
 * Viterbi DP alignment onto exact acoustic pause spans (eliminating pause-bleed & drift).
 */
export function alignCaptionsToMasterAudio(
  segments: VoSegment[],
  options: {
    totalDurationSec: number;
    speechStartSec?: number;
    speechEndSec?: number;
    pauses?: AudioPauseSpan[];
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
  const activeEnd = baseStart + activeSpan;

  const mapTime = (t: number) => baseStart + (t - baseStart) * stretch;

  // Build normalized acoustic pause spans (prefer rich AudioPauseSpan[], fallback to legacy pauseCenters)
  const rawPauses: AudioPauseSpan[] =
    options.pauses && options.pauses.length > 0
      ? options.pauses.map((p) => {
          const s = mapTime(p.start);
          const e = mapTime(p.end);
          return {
            start: s,
            end: Math.max(s + 0.05, e),
            dur: Math.max(0.05, e - s),
            center: (s + e) * 0.5,
          };
        })
      : (options.pauseCenters || []).map((c) => {
          const mc = mapTime(c);
          return {
            start: Math.max(baseStart, mc - 0.14),
            end: Math.min(activeEnd, mc + 0.14),
            dur: 0.28,
            center: mc,
          };
        });

  const sentences = splitSegmentsIntoSentences(segments);
  const sentenceWindows = alignSentencesWithAcousticPauses(
    sentences,
    baseStart,
    activeEnd,
    rawPauses,
  );

  const captions: CaptionChunk[] = [];
  const segBounds = new Map<number, { start: number; end: number }>();

  for (let i = 0; i < sentences.length; i++) {
    const unit = sentences[i];
    const win = sentenceWindows[i];
    const prevCapEnd = captions[captions.length - 1]?.end ?? 0;
    const shiftedStart = Number(Math.max(prevCapEnd, Math.max(0, win.start + offsetSec)).toFixed(3));
    const shiftedEnd = Number(Math.max(shiftedStart + 0.2, Math.max(0.25, win.end + offsetSec)).toFixed(3));

    const existingBound = segBounds.get(unit.segIdx);
    if (!existingBound) {
      segBounds.set(unit.segIdx, { start: shiftedStart, end: shiftedEnd });
    } else {
      existingBound.end = Math.max(existingBound.end, shiftedEnd);
    }

    const internalPauses = rawPauses
      .map((p) => ({
        start: p.start + offsetSec,
        end: p.end + offsetSec,
        dur: p.dur,
        center: p.center + offsetSec,
      }))
      .filter((p) => p.start > shiftedStart + 0.4 && p.end < shiftedEnd - 0.4);

    const sentCaptions = buildSentenceCaptionsWithInternalPauses(
      unit.segId,
      unit.text,
      shiftedStart,
      shiftedEnd,
      internalPauses,
      {
        maxWords,
        maxChars,
        leadInSec,
        minPrevEnd: prevCapEnd,
      },
    );
    captions.push(...sentCaptions);
  }

  const segmentTimings: Array<{ id: number; start: number; end: number }> = [];
  const updatedSegments: VoSegment[] = [];

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const b = segBounds.get(i);
    const prevEnd = segmentTimings[i - 1]?.end ?? 0;
    const segStart = b ? b.start : prevEnd;
    const segEnd = b ? Math.max(segStart + 0.3, b.end) : segStart + 0.5;
    const segDur = Number(Math.max(0.3, segEnd - segStart).toFixed(2));

    segmentTimings.push({ id: seg.id, start: segStart, end: segEnd });
    updatedSegments.push({
      ...seg,
      durationSec: segDur > 0 ? segDur : estimateSegmentDuration(seg.text, 145),
    });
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
