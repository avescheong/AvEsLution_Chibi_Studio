import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Mic,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ChibiProject,
  NarratorVoice,
  StudioMode,
  VoSegment,
  VoSettings,
  WorkMode,
} from '../types/studio';
import {
  auditVerbatimCaptions,
  estimateSegmentDuration,
  tokenizeWords,
} from '../utils/captionAligner';
import { playUiClick } from '../utils/sfx';

interface Step4VoiceSyncProps {
  project: ChibiProject;
  studioMode: StudioMode;
  workMode: WorkMode;
  onUpdateVo: (patch: Partial<VoSettings>) => void;
  onRealignCaptions: () => void;
  onSeekToTime: (t: number) => void;
  onNextStep: () => void;
}

const VOICES: Array<{ id: NarratorVoice; tone: string }> = [
  { id: 'Fenrir', tone: 'Deep epic storyteller' },
  { id: 'Kore', tone: 'Crisp documentary narrator' },
  { id: 'Puck', tone: 'Playful lively host' },
  { id: 'Charon', tone: 'Dramatic baritone chronicler' },
];

export function Step4VoiceSync({
  project,
  studioMode,
  workMode,
  onUpdateVo,
  onRealignCaptions,
  onSeekToTime,
  onNextStep,
}: Step4VoiceSyncProps) {
  const [busySegId, setBusySegId] = useState<number | null>(null);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { vo } = project;
  const audit = useMemo(
    () => auditVerbatimCaptions(vo.segments, project.storyboard.captions),
    [vo.segments, project.storyboard.captions],
  );

  const totalWords = useMemo(
    () => vo.segments.reduce((acc, s) => acc + tokenizeWords(s.text).length, 0),
    [vo.segments],
  );
  const totalEstDur = useMemo(
    () =>
      vo.segments.reduce(
        (acc, s) =>
          acc +
          (s.durationSec || estimateSegmentDuration(s.text, project.format.wpm)) +
          s.gap_after,
        0,
      ),
    [vo.segments, project.format.wpm],
  );

  const updateSegment = (index: number, patch: Partial<VoSegment>) => {
    const next = vo.segments.map((seg, i) => {
      if (i !== index) return seg;
      const merged = { ...seg, ...patch };
      if (patch.text !== undefined && !merged.audioDataUrl) {
        merged.durationSec = estimateSegmentDuration(merged.text, project.format.wpm);
      }
      return merged;
    });
    onUpdateVo({ segments: next });
  };

  const addSegment = () => {
    playUiClick('soft');
    const nextId = Math.max(0, ...vo.segments.map((s) => s.id)) + 1;
    const text = 'Add your next vivid historical beat here to keep viewers hooked.';
    onUpdateVo({
      segments: [
        ...vo.segments,
        {
          id: nextId,
          sceneTitle: `Scene ${nextId}`,
          text,
          deliveryStyle: 'Engaging documentary cadence',
          gap_after: 0.45,
          durationSec: estimateSegmentDuration(text, project.format.wpm),
          audioFileName: `vo/seg_${String(nextId).padStart(2, '0')}.wav`,
          silenceTrimmed: vo.silenceRemove,
        },
      ],
    });
  };

  const removeSegment = (index: number) => {
    if (vo.segments.length <= 1) return;
    playUiClick('soft');
    onUpdateVo({
      segments: vo.segments.filter((_, i) => i !== index),
    });
  };

  const handleGenerateOnlineScript = async () => {
    setIsGeneratingScript(true);
    setErrorMsg(null);
    setStatusMsg(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: project.storyBible.story_title,
          storyBible: project.storyBible,
          targetSeconds: project.format.runtimeSec,
          wpm: project.format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not generate script.');
      } else if (Array.isArray(data.segments) && data.segments.length > 0) {
        const mapped: VoSegment[] = data.segments.map(
          (s: { id?: number; sceneTitle?: string; text: string; deliveryStyle?: string }, i: number) => ({
            id: s.id ?? i + 1,
            sceneTitle: s.sceneTitle || `Scene ${i + 1}`,
            text: s.text,
            deliveryStyle: s.deliveryStyle || 'Punchy documentary narrator',
            gap_after: 0.45,
            durationSec: estimateSegmentDuration(s.text, project.format.wpm),
            audioFileName: `vo/seg_${String(i + 1).padStart(2, '0')}.wav`,
            silenceTrimmed: vo.silenceRemove,
          }),
        );
        onUpdateVo({ segments: mapped });
        setStatusMsg(`Generated ${mapped.length} segmented scenes via Gemini.`);
        playUiClick('confirm');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Script request failed.');
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleSynthesizeSegmentTts = async (seg: VoSegment, index: number) => {
    setBusySegId(seg.id);
    setErrorMsg(null);
    setStatusMsg(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: seg.text,
          voice: vo.voice,
          style: seg.deliveryStyle,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({ error: 'TTS synthesis failed.' }));
        setErrorMsg(errJson.error || 'TTS failed.');
        return;
      }
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onload = () => {
        const audioDataUrl = String(reader.result || '');
        const audio = new Audio(audioDataUrl);
        audio.onloadedmetadata = () => {
          const measured = Number.isFinite(audio.duration)
            ? Number(audio.duration.toFixed(2))
            : estimateSegmentDuration(seg.text, project.format.wpm);
          updateSegment(index, {
            audioDataUrl,
            audioFileName: `vo/seg_${String(seg.id).padStart(2, '0')}.wav`,
            durationSec: measured,
          });
          setStatusMsg(`Synthesized Scene ${seg.id} (${measured}s) with ${vo.voice}.`);
          playUiClick('confirm');
        };
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'TTS network error.');
    } finally {
      setBusySegId(null);
    }
  };

  const handleUploadAudioClip = (index: number, file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const audioDataUrl = String(reader.result || '');
      const audio = new Audio(audioDataUrl);
      audio.onloadedmetadata = () => {
        const measured = Number.isFinite(audio.duration)
          ? Number(audio.duration.toFixed(2))
          : vo.segments[index].durationSec;
        updateSegment(index, {
          audioDataUrl,
          audioFileName: file.name,
          durationSec: measured,
        });
        setStatusMsg(`Loaded ${file.name} (${measured}s) into Scene ${vo.segments[index].id}.`);
        playUiClick('confirm');
      };
      audio.onerror = () => {
        updateSegment(index, {
          audioDataUrl,
          audioFileName: file.name,
        });
      };
    };
    reader.readAsDataURL(file);
  };

  return (
    <section aria-labelledby="step4-heading" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step4-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
          >
            4. Voiceover & Onset-Locked Captions
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Edit per-scene narration, synthesize via Gemini TTS or upload WAV/MP3 clips, and enforce the 0-Missing-Words Verbatim Gate.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Continue to Stage Mix
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Live 0-Missing-Words Verbatim Diff Gate */}
      <div
        data-testid="verbatim-caption-gate"
        className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 ${
          audit.passed
            ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25'
            : 'border-red-300 dark:border-red-900/80 bg-red-50/80 dark:bg-red-950/30'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {audit.passed ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-50">
              {audit.passed
                ? 'Verbatim Caption Gate: PASS (0 Missing Words · 0 Overlaps)'
                : `Verbatim Caption Gate: FAIL (${audit.missingWords.length} missing · ${audit.overlaps} overlaps)`}
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
              Script: {audit.totalScriptWords} words · Captions: {audit.totalCaptionWords} words ·{' '}
              {project.storyboard.captions.length} chunks (avg {audit.avgWordsPerChunk} w/chunk) · Est.{' '}
              {totalEstDur.toFixed(1)}s
            </div>
            {!audit.passed && audit.missingWords.length > 0 && (
              <p className="text-xs text-red-700 dark:text-red-300 mt-1">
                Missing: {audit.missingWords.slice(0, 10).join(', ')}
                {audit.missingWords.length > 10 ? '…' : ''} — click Re-align Captions to sync.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('confirm');
            onRealignCaptions();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          Re-align Captions
        </button>
      </div>

      {/* Narrator Voice & Caption Aligner Controls */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <label
                htmlFor="narrator-voice"
                className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Gemini TTS Narrator Voice
              </label>
              <select
                id="narrator-voice"
                value={vo.voice}
                onChange={(e) =>
                  onUpdateVo({ voice: e.target.value as NarratorVoice })
                }
                className="text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-1.5"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} — {v.tone}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 pt-4 cursor-pointer">
              <input
                type="checkbox"
                checked={vo.silenceRemove}
                onChange={(e) => onUpdateVo({ silenceRemove: e.target.checked })}
                className="rounded accent-amber-600"
              />
              FFmpeg `silenceremove` trim
            </label>
          </div>

          <div className="flex items-center gap-2">
            {workMode === 'online' && (
              <button
                type="button"
                disabled={isGeneratingScript}
                onClick={handleGenerateOnlineScript}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                {isGeneratingScript ? 'Writing Script...' : 'Draft Script (Gemini)'}
              </button>
            )}
            <button
              type="button"
              onClick={addSegment}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Add Scene
            </button>
          </div>
        </div>

        {/* v4.3 Caption Aligner Sliders */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="cap-max-words" className="text-slate-700 dark:text-slate-300">
                Max Words / Chunk
              </label>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {vo.maxWords} words
              </span>
            </div>
            <input
              id="cap-max-words"
              type="range"
              min={4}
              max={8}
              step={1}
              value={vo.maxWords}
              onChange={(e) => onUpdateVo({ maxWords: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="cap-max-chars" className="text-slate-700 dark:text-slate-300">
                Max Chars / Line
              </label>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {vo.maxChars} ch
              </span>
            </div>
            <input
              id="cap-max-chars"
              type="range"
              min={32}
              max={48}
              step={1}
              value={vo.maxChars}
              onChange={(e) => onUpdateVo({ maxChars: Number(e.target.value) })}
              className="w-full"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <label htmlFor="cap-leadin" className="text-slate-700 dark:text-slate-300">
                Attack Lead-In
              </label>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {vo.leadInMs} ms
              </span>
            </div>
            <input
              id="cap-leadin"
              type="range"
              min={-50}
              max={0}
              step={5}
              value={vo.leadInMs}
              onChange={(e) => onUpdateVo({ leadInMs: Number(e.target.value) })}
              className="w-full"
            />
          </div>
        </div>

        {statusMsg && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>
        )}
        {errorMsg && (
          <p className="text-xs text-red-700 dark:text-red-400">{errorMsg}</p>
        )}
      </div>

      {/* Per-Scene Segmented Script & Audio List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Segmented Narration Scenes ({vo.segments.length} scenes · {totalWords} words)
          </span>
          <span className="font-mono tabular-nums">Target {project.format.wpm} WPM</span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/50 overflow-hidden">
          {vo.segments.map((seg, idx) => {
            const wordsCount = tokenizeWords(seg.text).length;
            const isBusy = busySegId === seg.id;
            return (
              <div key={seg.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      S{String(seg.id).padStart(2, '0')}
                    </span>
                    <input
                      aria-label={`Scene ${seg.id} title`}
                      type="text"
                      value={seg.sceneTitle}
                      onChange={(e) => updateSegment(idx, { sceneTitle: e.target.value })}
                      className="text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 border-b border-transparent focus:border-amber-500 focus:outline-none"
                    />
                    <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      · {wordsCount}w · {seg.durationSec.toFixed(2)}s
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {workMode === 'online' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSynthesizeSegmentTts(seg, idx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Mic className="w-3 h-3" aria-hidden="true" />
                        {isBusy ? 'Synthesizing...' : 'Gemini TTS'}
                      </button>
                    )}

                    <label className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer">
                      <Upload className="w-3 h-3" aria-hidden="true" />
                      {seg.audioDataUrl ? 'Replace WAV/MP3' : 'Upload WAV/MP3'}
                      <input
                        type="file"
                        accept="audio/wav,audio/mpeg,audio/mp3,audio/*"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleUploadAudioClip(idx, f);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    {vo.segments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSegment(idx)}
                        aria-label={`Remove scene ${seg.id}`}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  aria-label={`Narration text for scene ${seg.id}`}
                  rows={2}
                  value={seg.text}
                  onChange={(e) => updateSegment(idx, { text: e.target.value })}
                  className="w-full text-xs leading-relaxed rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2.5"
                />

                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3 flex-1 min-w-[200px]">
                    <label
                      htmlFor={`gap-${seg.id}`}
                      className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap"
                    >
                      Breathing Gap
                    </label>
                    <input
                      id={`gap-${seg.id}`}
                      type="range"
                      min={0.1}
                      max={0.8}
                      step={0.02}
                      value={seg.gap_after}
                      onChange={(e) =>
                        updateSegment(idx, { gap_after: Number(e.target.value) })
                      }
                      className="w-32"
                    />
                    <span className="font-mono text-[11px] tabular-nums text-slate-700 dark:text-slate-300">
                      {seg.gap_after.toFixed(2)}s
                    </span>
                  </div>

                  {studioMode === 'advanced' && (
                    <input
                      aria-label={`Delivery style for scene ${seg.id}`}
                      type="text"
                      value={seg.deliveryStyle}
                      onChange={(e) =>
                        updateSegment(idx, { deliveryStyle: e.target.value })
                      }
                      placeholder="Vocal delivery direction..."
                      className="text-[11px] rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 px-2.5 py-1 flex-1 min-w-[180px]"
                    />
                  )}
                </div>

                {seg.audioDataUrl && (
                  <audio
                    controls
                    src={seg.audioDataUrl}
                    className="w-full h-8 mt-1"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Clickable Caption Chunk Strip */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 space-y-2">
        <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          Onset-Locked Karaoke Preview ({project.storyboard.captions.length} chunks — click any chunk to preview on Stage)
        </div>
        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
          {project.storyboard.captions.map((chunk, ci) => (
            <button
              key={ci}
              type="button"
              onClick={() => {
                playUiClick('soft');
                onSeekToTime(chunk.start + 0.02);
              }}
              className="text-left px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 text-[11px] transition-colors cursor-pointer"
            >
              <span className="font-mono text-amber-700 dark:text-amber-400 mr-1.5 tabular-nums">
                {chunk.start.toFixed(2)}s
              </span>
              <span className="text-slate-800 dark:text-slate-200">{chunk.text}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
