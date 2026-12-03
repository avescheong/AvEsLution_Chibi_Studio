import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileAudio,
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
import {
  buildScriptBridgePrompt,
  buildVoiceoverGenerationPrompt,
  GEMINI_APP_URL,
  parseScriptBridgeResponse,
} from '../utils/geminiBridge';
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
  { id: 'Fenrir', tone: 'Deep heroic documentary' },
  { id: 'Kore', tone: 'Crisp modern storyteller' },
  { id: 'Puck', tone: 'Playful witty narrator' },
  { id: 'Charon', tone: 'Dramatic dark chronicle' },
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
  const { vo } = project;
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [masterAudioUrl, setMasterAudioUrl] = useState<string | null>(
    vo.segments[0]?.audioDataUrl || null,
  );
  const [masterAudioName, setMasterAudioName] = useState<string | null>(
    vo.segments[0]?.audioDataUrl ? vo.segments[0].audioFileName || 'voiceover.wav' : null,
  );
  const [isDragOver, setIsDragOver] = useState(false);
  const [showSceneEditor, setShowSceneEditor] = useState(studioMode === 'advanced');
  const [showScriptWriter, setShowScriptWriter] = useState(false);
  const [scriptBridgePaste, setScriptBridgePaste] = useState('');
  const [busySegId, setBusySegId] = useState<number | null>(null);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bulkVoInputRef = useRef<HTMLInputElement | null>(null);

  const voPromptForGemini = useMemo(() => buildVoiceoverGenerationPrompt(project), [project]);
  const scriptWriterPrompt = useMemo(() => buildScriptBridgePrompt(project), [project]);

  const fullReadableScript = useMemo(
    () =>
      vo.segments
        .map((seg, i) => `[Scene ${i + 1} · ${seg.sceneTitle}]\n${seg.text}`)
        .join('\n\n'),
    [vo.segments],
  );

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

  const copyPrompt = (key: string, text: string, msg: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setStatusMsg(msg);
    setErrorMsg(null);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2400);
  };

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
    const nextId = vo.segments.length + 1;
    const text = 'Add your next punchy historical revelation here.';
    onUpdateVo({
      segments: [
        ...vo.segments,
        {
          id: nextId,
          sceneTitle: `Scene ${nextId}`,
          text,
          deliveryStyle: 'Engaging documentary pace',
          gap_after: 0.4,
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
    onUpdateVo({ segments: vo.segments.filter((_, i) => i !== index) });
  };

  // Upload 1 master voiceover track OR multiple scene audio clips at once!
  const handleVoiceoverUploadFiles = (files: FileList | File[]) => {
    const audioFiles = Array.from(files).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm)$/i.test(f.name),
    );
    if (audioFiles.length === 0) {
      setErrorMsg('Please drop or select an audio file (.mp3, .wav, .m4a, or .ogg).');
      return;
    }
    setErrorMsg(null);

    if (audioFiles.length === 1) {
      const file = audioFiles[0];
      const reader = new FileReader();
      reader.onload = () => {
        const audioDataUrl = String(reader.result || '');
        setMasterAudioUrl(audioDataUrl);
        setMasterAudioName(file.name);

        const audio = new Audio(audioDataUrl);
        audio.onloadedmetadata = () => {
          const totalDur =
            Number.isFinite(audio.duration) && audio.duration > 1 ? audio.duration : totalEstDur;
          const totalWordCount = Math.max(1, totalWords);
          const nextSegs = vo.segments.map((seg, i) => {
            const segWords = Math.max(1, tokenizeWords(seg.text).length);
            const proportionalDur = Number(
              Math.max(1.2, (segWords / totalWordCount) * totalDur).toFixed(2),
            );
            return {
              ...seg,
              durationSec: proportionalDur,
              audioDataUrl: i === 0 ? audioDataUrl : seg.audioDataUrl,
              audioFileName: i === 0 ? file.name : seg.audioFileName,
            };
          });
          onUpdateVo({ segments: nextSegs });
          onRealignCaptions();
          setStatusMsg(
            `Uploaded master voiceover "${file.name}" (${totalDur.toFixed(1)}s) & synced verbatim captions!`,
          );
          playUiClick('confirm');
        };
        audio.onerror = () => {
          updateSegment(0, { audioDataUrl, audioFileName: file.name });
          setStatusMsg(`Uploaded "${file.name}" as your episode voiceover.`);
          playUiClick('confirm');
        };
      };
      reader.readAsDataURL(file);
      return;
    }

    // Multiple scene clips uploaded in bulk
    audioFiles.slice(0, vo.segments.length).forEach((file, idx) => {
      const reader = new FileReader();
      reader.onload = () => {
        const audioDataUrl = String(reader.result || '');
        if (idx === 0) {
          setMasterAudioUrl(audioDataUrl);
          setMasterAudioName(`${audioFiles.length} scene audio clips loaded`);
        }
        const audio = new Audio(audioDataUrl);
        audio.onloadedmetadata = () => {
          const measured = Number.isFinite(audio.duration)
            ? Number(audio.duration.toFixed(2))
            : vo.segments[idx].durationSec;
          updateSegment(idx, {
            audioDataUrl,
            audioFileName: file.name,
            durationSec: measured,
          });
        };
      };
      reader.readAsDataURL(file);
    });
    onRealignCaptions();
    setStatusMsg(`Loaded ${audioFiles.length} voiceover clips across scenes & synced captions!`);
    playUiClick('confirm');
  };

  const handleImportScriptBridge = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const segments = parseScriptBridgeResponse(
        scriptBridgePaste,
        project.format.wpm,
        vo.silenceRemove,
      );
      onUpdateVo({ segments });
      onRealignCaptions();
      setScriptBridgePaste('');
      setShowScriptWriter(false);
      setStatusMsg(
        `Imported ${segments.length} narration scenes from Gemini & locked verbatim captions!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid Gemini script reply.');
    }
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
        setErrorMsg(data.error || 'Could not generate script via API.');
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
        onRealignCaptions();
        setStatusMsg(`Generated ${mapped.length} scenes via API & synced captions.`);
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
        body: JSON.stringify({ text: seg.text, voice: vo.voice }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'TTS unavailable' }));
        setErrorMsg(err.error || 'Direct API TTS unavailable — use Gemini Voiceover Upload.');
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

  return (
    <section aria-labelledby="step3-heading" className="space-y-6">
      <input
        ref={bulkVoInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleVoiceoverUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Calm Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step3-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
          >
            3. Voiceover Script & Upload
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Review your full narration script below, copy it into Gemini to generate the voiceover, then drop the audio file right back here.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next: Music & SFX
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* THE 2-BUTTON VOICEOVER BRIDGE CARD + FULL SCRIPT PREVIEW */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-5">
        {/* Main 2-Button Pair */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={GEMINI_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              copyPrompt(
                'vo-script',
                voPromptForGemini,
                'Copied full Voiceover Script & opened Gemini! Paste in Gemini chat to generate voiceover, then drop the audio below.',
              )
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
          >
            {copiedKey === 'vo-script' ? (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {copiedKey === 'vo-script'
                ? 'Script Copied · Opening Gemini'
                : '1. Copy Voice Script & Open Gemini'}
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              bulkVoInputRef.current?.click();
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            2. Upload Voiceover (.mp3 / .wav)
          </button>
        </div>

        {/* Dedicated Voiceover Drag & Drop Upload Box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            if (e.dataTransfer.files?.length) handleVoiceoverUploadFiles(e.dataTransfer.files);
          }}
          onClick={() => bulkVoInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              bulkVoInputRef.current?.click();
            }
          }}
          className={`p-4 rounded-xl border-2 border-dashed transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-3 ${
            isDragOver
              ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-amber-500/70'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <FileAudio className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {masterAudioName
                  ? `Voiceover Ready: ${masterAudioName}`
                  : 'Drop your generated Voiceover audio here (1 full track or multiple scene clips)'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Supports MP3, WAV, M4A, OGG · Automatically syncs karaoke caption timing
              </div>
            </div>
          </div>

          {masterAudioUrl && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:w-56 shrink-0"
            >
              <audio controls src={masterAudioUrl} className="w-full h-8" />
            </div>
          )}
        </div>

        {/* Clean Readable Full Voiceover Script Preview */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Full Voiceover Script
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {vo.segments.length} scenes · {totalWords} words · ~{totalEstDur.toFixed(1)}s
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Narrator voice style"
                value={vo.voice}
                onChange={(e) => onUpdateVo({ voice: e.target.value as NarratorVoice })}
                className="text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 px-2 py-1"
              >
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id} ({v.tone})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            data-testid="full-voice-script-preview"
            className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/80 p-3.5 text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans"
          >
            {fullReadableScript}
          </div>
        </div>

        {/* Quiet Verbatim Caption Status Strip */}
        <div
          data-testid="verbatim-caption-gate"
          className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <div className="flex items-center gap-2">
            {audit.passed ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            )}
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {audit.passed
                ? `Captions Locked: 0 missing words · ${project.storyboard.captions.length} karaoke chunks`
                : `Captions out of sync (${audit.missingWords.length} words changed)`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!audit.passed && (
              <button
                type="button"
                onClick={() => {
                  playUiClick('confirm');
                  onRealignCaptions();
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Sync Captions
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                setShowScriptWriter((v) => !v);
              }}
              className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {showScriptWriter ? 'Hide Script Writer' : 'Write New Script with Gemini'}
            </button>
          </div>
        </div>

        {/* Optional: Ask Gemini to Write a Brand-New Script */}
        {showScriptWriter && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Generate a Fresh Narration Script with Gemini
              </span>
              {workMode === 'offline' ? (
                <a
                  href={GEMINI_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    copyPrompt(
                      'script-writer',
                      scriptWriterPrompt,
                      'Copied Script Writer prompt & opened Gemini! Paste Gemini’s JSON reply below.',
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy Script Writer Prompt & Open Gemini
                  <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={handleGenerateOnlineScript}
                  disabled={isGeneratingScript}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {isGeneratingScript ? 'Writing...' : 'Generate Script via API'}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <textarea
                aria-label="Paste Gemini App script JSON reply"
                rows={2}
                value={scriptBridgePaste}
                onChange={(e) => setScriptBridgePaste(e.target.value)}
                placeholder='Paste Gemini’s new script reply here...'
                className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2"
              />
              <button
                type="button"
                onClick={handleImportScriptBridge}
                disabled={!scriptBridgePaste.trim()}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap self-start cursor-pointer"
              >
                Import Script
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>
        )}
        {errorMsg && <p className="text-xs text-red-700 dark:text-red-400">{errorMsg}</p>}
      </div>

      {/* Collapsible Per-Scene Script Editor (keeps page clean & minimal!) */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            Edit Individual Scenes ({vo.segments.length} beats)
          </div>
          <div className="flex items-center gap-2">
            {showSceneEditor && (
              <button
                type="button"
                onClick={addSegment}
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Scene
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                setShowSceneEditor((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              {showSceneEditor ? 'Hide Scenes' : 'Edit Scenes'}
              {showSceneEditor ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {showSceneEditor && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
            {studioMode === 'advanced' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="cap-max-words" className="text-slate-600 dark:text-slate-300">
                      Max Words / Chunk
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {vo.maxWords}w
                    </span>
                  </div>
                  <input
                    id="cap-max-words"
                    type="range"
                    min={4}
                    max={8}
                    value={vo.maxWords}
                    onChange={(e) => onUpdateVo({ maxWords: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="cap-max-chars" className="text-slate-600 dark:text-slate-300">
                      Max Chars / Line
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {vo.maxChars}ch
                    </span>
                  </div>
                  <input
                    id="cap-max-chars"
                    type="range"
                    min={32}
                    max={48}
                    value={vo.maxChars}
                    onChange={(e) => onUpdateVo({ maxChars: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="cap-leadin" className="text-slate-600 dark:text-slate-300">
                      Attack Lead-In
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {vo.leadInMs}ms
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
            )}

            {vo.segments.map((seg, idx) => (
              <div
                key={`${seg.id}-${idx}`}
                className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        const offset = vo.segments
                          .slice(0, idx)
                          .reduce((acc, s) => acc + s.durationSec + s.gap_after, 0);
                        onSeekToTime(Number(offset.toFixed(2)));
                      }}
                      className="font-mono text-xs text-amber-600 dark:text-amber-400 hover:underline shrink-0 cursor-pointer"
                    >
                      #{seg.id}
                    </button>
                    <input
                      type="text"
                      aria-label={`Scene ${seg.id} title`}
                      value={seg.sceneTitle}
                      onChange={(e) => updateSegment(idx, { sceneTitle: e.target.value })}
                      className="text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 outline-none flex-1 min-w-0"
                    />
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {seg.durationSec.toFixed(1)}s
                    </span>
                    {workMode === 'online' && (
                      <button
                        type="button"
                        onClick={() => handleSynthesizeSegmentTts(seg, idx)}
                        disabled={busySegId === seg.id}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Mic className="w-3 h-3" aria-hidden="true" />
                        {busySegId === seg.id ? 'TTS…' : 'TTS'}
                      </button>
                    )}
                    {vo.segments.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSegment(idx)}
                        aria-label={`Delete Scene ${seg.id}`}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  rows={2}
                  aria-label={`Scene ${seg.id} narration text`}
                  value={seg.text}
                  onChange={(e) => updateSegment(idx, { text: e.target.value })}
                  className="w-full text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 p-2"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
