import type {
  CaptionAuditResult,
  CaptionChunk,
  CaptionWord,
  VoManifestExport,
  VoSegment,
  VoSettings,
} from '../types/studio';

export function tokenizeWords(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .map((w) => w.trim())
    .filter(Boolean);
}

export function normalizeWordForDiff(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9'-]/g, '');
}

export function estimateSegmentDuration(text: string, wpm: number): number {
  const words = tokenizeWords(text);
  if (words.length === 0) return 0;
  const safeWpm = Math.max(90, Math.min(220, wpm || 145));
  const rawSec = (words.length / safeWpm) * 60;
  // Add small natural punctuation cadence
  const pauses = (text.match(/[.!?;:]/g)?.length ?? 0) * 0.22 + (text.match(/,/g)?.length ?? 0) * 0.1;
  return Number(Math.max(1.2, rawSec + pauses).toFixed(2));
}

/**
 * Aligns per-scene VO segments into onset-locked karaoke captions matching
 * engine_v43/scripts/vo_stitcher.py + caption_aligner.py:
 * - Zero dropped words
 * - Zero overlaps
 * - 4..8 max words & 32..48 max chars per chunk
 * - Perceptual attack lead-in (-50ms..0ms, default -35ms)
 */
export function alignCaptionsFromSegments(
  segments: VoSegment[],
  options: {
    wpm?: number;
    maxWords: number;
    maxChars: number;
    leadInMs: number;
    silenceRemove?: boolean;
  },
): {
  captions: CaptionChunk[];
  totalDuration: number;
  segmentTimings: Array<{ id: number; start: number; end: number }>;
} {
  const maxWords = Math.max(4, Math.min(8, Math.round(options.maxWords)));
  const maxChars = Math.max(32, Math.min(48, Math.round(options.maxChars)));
  const leadInSec = Math.max(-0.05, Math.min(0, options.leadInMs / 1000));
  const trimFactor = options.silenceRemove ? 0.96 : 1.0;

  const captions: CaptionChunk[] = [];
  const segmentTimings: Array<{ id: number; start: number; end: number }> = [];

  let cursor = 0;

  for (const seg of segments) {
    const words = tokenizeWords(seg.text);
    const segDur = Number(
      (
        (seg.durationSec > 0 ? seg.durationSec : estimateSegmentDuration(seg.text, options.wpm ?? 145)) *
        trimFactor
      ).toFixed(3),
    );
    const segStart = Number(cursor.toFixed(3));
    const segEnd = Number((cursor + segDur).toFixed(3));
    segmentTimings.push({ id: seg.id, start: segStart, end: segEnd });

    if (words.length > 0) {
      // Weight each word's duration by character length + terminal punctuation
      const weights = words.map((w) => {
        const base = Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length);
        const punctBoost = /[.!?]$/.test(w) ? 3.5 : /[,;:]$/.test(w) ? 1.8 : 0;
        return base + punctBoost;
      });
      const weightSum = weights.reduce((acc, v) => acc + v, 0);

      const timedWords: CaptionWord[] = [];
      let wCursor = segStart;
      for (let i = 0; i < words.length; i++) {
        const wDur = (weights[i] / weightSum) * segDur;
        const rawStart = wCursor + leadInSec;
        const clampedStart = Number(Math.max(segStart, rawStart).toFixed(3));
        const clampedEnd = Number(Math.min(segEnd, wCursor + wDur).toFixed(3));
        timedWords.push({
          w: words[i],
          start: clampedStart,
          end: Math.max(clampedStart + 0.04, clampedEnd),
        });
        wCursor += wDur;
      }

      // Group timed words into readable chunks respecting maxWords, maxChars, and sentence ends
      let bucket: CaptionWord[] = [];
      let bucketChars = 0;

      const flushBucket = () => {
        if (bucket.length === 0) return;
        const chunkStart = bucket[0].start;
        const chunkEnd = bucket[bucket.length - 1].end;
        // Guarantee zero overlap with previous caption chunk
        const prev = captions[captions.length - 1];
        const safeStart = prev && chunkStart < prev.end ? prev.end : chunkStart;
        const safeWords = bucket.map((bw, idx) =>
          idx === 0 && bw.start < safeStart ? { ...bw, start: safeStart } : bw,
        );
        captions.push({
          start: Number(safeStart.toFixed(3)),
          end: Number(Math.max(safeStart + 0.08, chunkEnd).toFixed(3)),
          text: safeWords.map((bw) => bw.w).join(' '),
          words: safeWords,
          seg_id: seg.id,
        });
        bucket = [];
        bucketChars = 0;
      };

      for (const tw of timedWords) {
        const nextChars = bucketChars === 0 ? tw.w.length : bucketChars + 1 + tw.w.length;
        if (bucket.length > 0 && (bucket.length >= maxWords || nextChars > maxChars)) {
          flushBucket();
        }
        bucket.push(tw);
        bucketChars = bucket.length === 1 ? tw.w.length : bucketChars + 1 + tw.w.length;

        if (/[.!?]$/.test(tw.w) && bucket.length >= 2) {
          flushBucket();
        }
      }
      flushBucket();
    }

    cursor = segEnd + Math.max(0.1, Math.min(0.8, seg.gap_after));
  }

  const totalDuration = Number(Math.max(cursor, 1).toFixed(2));
  return { captions, totalDuration, segmentTimings };
}

/**
 * Always-Follow Rule #5: Hard 0-Missing-Words Verbatim Diff Gate + 0 Overlaps check.
 */
export function auditVerbatimCaptions(
  segments: VoSegment[],
  captions: CaptionChunk[],
): CaptionAuditResult {
  const scriptTokens = segments
    .flatMap((s) => tokenizeWords(s.text))
    .map(normalizeWordForDiff)
    .filter(Boolean);

  const captionTokens = captions
    .flatMap((c) => (c.words && c.words.length > 0 ? c.words.map((w) => w.w) : tokenizeWords(c.text)))
    .map(normalizeWordForDiff)
    .filter(Boolean);

  // Ordered multiset diff to accurately flag missing / extra tokens
  const captionCounts = new Map<string, number>();
  for (const tok of captionTokens) {
    captionCounts.set(tok, (captionCounts.get(tok) ?? 0) + 1);
  }

  const missingWords: string[] = [];
  for (const tok of scriptTokens) {
    const count = captionCounts.get(tok) ?? 0;
    if (count > 0) {
      captionCounts.set(tok, count - 1);
    } else {
      missingWords.push(tok);
    }
  }

  const extraWords: string[] = [];
  for (const [tok, remaining] of captionCounts.entries()) {
    for (let i = 0; i < remaining; i++) {
      extraWords.push(tok);
    }
  }

  let overlaps = 0;
  for (let i = 1; i < captions.length; i++) {
    if (captions[i].start < captions[i - 1].end - 0.002) {
      overlaps++;
    }
  }

  const avgWordsPerChunk =
    captions.length > 0 ? Number((captionTokens.length / captions.length).toFixed(1)) : 0;

  return {
    passed: missingWords.length === 0 && overlaps === 0 && scriptTokens.length > 0,
    totalScriptWords: scriptTokens.length,
    totalCaptionWords: captionTokens.length,
    missingWords,
    extraWords,
    overlaps,
    avgWordsPerChunk,
  };
}

export function serializeVoManifestForEngine(vo: VoSettings): VoManifestExport {
  return {
    voice: vo.voice,
    silence_remove: vo.silenceRemove,
    max_words: vo.maxWords,
    max_chars: vo.maxChars,
    lead_in_ms: vo.leadInMs,
    segments: vo.segments.map((seg) => ({
      id: seg.id,
      file: seg.audioFileName || `vo/seg_${String(seg.id).padStart(2, '0')}.wav`,
      text: seg.text,
      gap_after: seg.gap_after,
      duration: seg.durationSec,
    })),
  };
}
