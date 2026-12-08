import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  ExternalLink,
  FileAudio,
  Layers,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ChibiProject } from '../types/studio';
import {
  buildDetailedScenePlanPrompt,
  buildGeminiLaunchUrl,
  computeRecommendedScenePlanTargets,
  parseDetailedScenePlanResponse,
  type ParsedScenePlanResult,
} from '../utils/geminiBridge';
import { estimateSegmentDuration } from '../utils/captionAligner';
import { playUiClick } from '../utils/sfx';

interface Step3ScenePlannerProps {
  project: ChibiProject;
  onApplyScenePlan: (plan: ParsedScenePlanResult) => void;
  onUploadVoiceoverFile: (file: File) => void;
  onJumpToStep?: (step: number) => void;
  onNextStep: () => void;
}

const PACING_OPTIONS = [
  { sec: 2, title: '2s', sub: 'Ultra-Fast' },
  { sec: 3, title: '3s', sub: 'Best' },
  { sec: 4, title: '4s', sub: 'Balanced' },
  { sec: 5, title: '5s', sub: 'Calm' },
];

export function Step3ScenePlanner({
  project,
  onApplyScenePlan,
  onUploadVoiceoverFile,
  onJumpToStep,
  onNextStep,
}: Step3ScenePlannerProps) {
  const [pacingSec, setPacingSec] = useState<number>(project.storyBible.scene_pacing_sec || 3);
  const estDuration = useMemo(() => {
    if (project.vo.masterDurationSec && project.vo.masterDurationSec > 1) {
      return project.vo.masterDurationSec;
    }
    return Math.max(
      project.storyboard.meta.duration || 0,
      project.vo.segments.reduce(
        (acc, s) =>
          acc + (s.durationSec || estimateSegmentDuration(s.text, project.format.wpm)) + s.gap_after,
        0,
      ),
      project.format.runtimeSec || 60,
    );
  }, [project]);

  const autoTargets = useMemo(
    () => computeRecommendedScenePlanTargets(estDuration, pacingSec),
    [estDuration, pacingSec],
  );
  const [batchCountOverride, setBatchCountOverride] = useState<number | null>(null);
  const activeBatches = batchCountOverride ?? autoTargets.batchCount;
  const targetSceneCount = activeBatches * 9;

  const [geminiReply, setGeminiReply] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [appliedSuccess, setAppliedSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);
  const voEarlyInputRef = useRef<HTMLInputElement | null>(null);

  const plannerPrompt = useMemo(
    () => buildDetailedScenePlanPrompt(project, pacingSec, activeBatches),
    [project, pacingSec, activeBatches],
  );

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(plannerPrompt).catch(() => {});
    playUiClick('confirm');
    setCopiedPrompt(true);
    setErrorMsg(null);
    setAppliedSuccess(false);
    setStatusMsg(
      `Copied ~${pacingSec}s Scenes Planning Prompt (${targetSceneCount} scenes in ${activeBatches}× 3×3 batches) & opened Gemini! Paste Gemini’s JSON reply in 02 below.`,
    );
    setTimeout(() => replyTextareaRef.current?.focus(), 80);
    setTimeout(() => setCopiedPrompt(false), 2400);
  };

  const processPlanReply = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setAppliedSuccess(false);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload Gemini’s Scenes Planning JSON reply first.');
      return;
    }
    try {
      const parsed = parseDetailedScenePlanResponse(trimmed, project, pacingSec);
      onApplyScenePlan(parsed);
      setGeminiReply('');
      setAppliedSuccess(true);
      setStatusMsg(
        `Applied ~${parsed.scenePacingSec}s Scenes Planning: ${parsed.locations.length} scenes (${parsed.batchCount}× 3×3 batches) · ${parsed.characters.length} cast sprites · ${parsed.shots.length} pre-timed shots!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not parse that Scenes Planning JSON. Make sure you copied Gemini’s full JSON reply.',
      );
    }
  };

  const groupedSceneBatches = useMemo(() => {
    const locs = project.storyBible.locations;
    const groups: Array<{ batchNum: number; items: typeof locs }> = [];
    for (let i = 0; i < locs.length; i += 9) {
      groups.push({ batchNum: Math.floor(i / 9) + 1, items: locs.slice(i, i + 9) });
    }
    return groups;
  }, [project.storyBible.locations]);

  return (
    <section aria-labelledby="step3-scene-planner-heading" className="space-y-6">
      <input
        ref={replyFileInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            const reader = new FileReader();
            reader.onload = () => processPlanReply(String(reader.result || ''));
            reader.readAsText(f);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={voEarlyInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadVoiceoverFile(f);
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            Step 4 of 9 · Scenes Planning
          </div>
          <h1
            id="step3-scene-planner-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            Scenes Planning (~{pacingSec}s Cuts)
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Break your locked Voiceover timeline into rich ~{pacingSec}-second visual scenes (9 to 45 scenes across 1–5 clean 3×3 batches) + expanded cast poses.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-end cursor-pointer"
        >
          <span>Next: Background Scenes</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 50/50 Split Workspace: Left = Pacing & Gemini Prompt/Paste | Right = Current Planned Scenes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT HALF (50%): Pacing, VO Lock, Copy Prompt & Paste Plan */}
        <div className="space-y-5 min-w-0">
          {/* Pacing + 3x3 Batch Count + Optional Early VO Strip */}
          <div className="studio-card p-5 rounded-2xl space-y-4">
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Clock className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                  Scene Cut Pacing
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {PACING_OPTIONS.map((opt) => (
                    <button
                      key={opt.sec}
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setPacingSec(opt.sec);
                        setBatchCountOverride(null);
                      }}
                      className={`py-1.5 px-1.5 rounded-lg border flex flex-col items-center justify-center leading-tight transition-colors cursor-pointer ${
                        pacingSec === opt.sec
                          ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      <span className="text-xs font-bold">{opt.title}</span>
                      <span className="text-[10px] font-medium opacity-80">{opt.sub}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Layers className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                  3×3 Scene Batches ({targetSceneCount} scenes)
                </span>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setBatchCountOverride(b);
                      }}
                      className={`py-1.5 px-1 text-[11px] font-semibold rounded-lg border text-center transition-colors cursor-pointer ${
                        activeBatches === b
                          ? 'border-amber-500 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
                      }`}
                    >
                      {b}× ({b * 9})
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Step 3 Voiceover Lock Status */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <FileAudio
                  className={`w-4 h-4 shrink-0 ${
                    project.vo.masterAudioFileName
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`truncate ${
                    project.vo.masterAudioFileName
                      ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {project.vo.masterAudioFileName
                    ? `VO Locked (${project.vo.masterAudioFileName} · ${(project.vo.masterDurationSec || estDuration).toFixed(1)}s)`
                    : `Script estimate (~${estDuration.toFixed(1)}s · ${project.vo.segments.length} beats) — lock VO in Step 3 for exact sync`}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onJumpToStep && (
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onJumpToStep(3);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 font-semibold cursor-pointer"
                  >
                    {project.vo.masterAudioFileName ? '3. Voice' : 'Go to 3. Voice'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    voEarlyInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 hover:border-amber-500 font-semibold cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {project.vo.masterAudioFileName ? 'Replace VO' : 'Load VO'}
                </button>
              </div>
            </div>
          </div>

          {/* 2-Step Gemini Scene Planner Bridge Card */}
          <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400">01</span>
                  Generate Detailed ~{pacingSec}s Scene Breakdown in Gemini
                </span>

                <button
                  type="button"
                  onClick={() => setShowPromptPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                >
                  {showPromptPreview ? 'Hide prompt' : 'Inspect prompt'}
                  {showPromptPreview ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>

              <a
                href={buildGeminiLaunchUrl(plannerPrompt)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleCopyPrompt}
                className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 text-sm font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-md shadow-amber-600/20 active:scale-[0.99] transition-all text-center cursor-pointer"
              >
                {copiedPrompt ? <Check className="w-4 h-4 shrink-0" /> : <Sparkles className="w-4 h-4 shrink-0" />}
                <span>
                  {copiedPrompt
                    ? 'Scenes Planning Prompt Copied'
                    : `1. Copy Scenes Planning (${targetSceneCount} Scenes · ${activeBatches}× 3×3)`}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>

              {showPromptPreview && (
                <pre className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0A0F1C] text-[11px] font-mono text-slate-700 dark:text-slate-300 max-h-56 overflow-y-auto studio-scroll whitespace-pre-wrap">
                  {plannerPrompt}
                </pre>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="gemini-scene-plan-input"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  <span className="font-mono font-bold text-slate-400 dark:text-slate-500">02</span>
                  Paste Gemini’s Scenes Planning JSON
                </label>
                <button
                  type="button"
                  onClick={() => replyFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Upload .json / .txt
                </button>
              </div>

              <textarea
                ref={replyTextareaRef}
                id="gemini-scene-plan-input"
                value={geminiReply}
                onChange={(e) => setGeminiReply(e.target.value)}
                rows={6}
                placeholder='Paste Gemini’s full JSON reply here ({ "locations": [...], "characters": [...], "shots": [...] })…'
                className="w-full px-3.5 py-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  Updates your scenes, cast poses, and shot timings on the right.
                </p>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    data-testid="step4-paste-apply-btn"
                    onClick={async () => {
                      playUiClick('soft');
                      try {
                        const text = await navigator.clipboard.readText();
                        if (!text.trim()) {
                          setErrorMsg('Clipboard is empty. Copy Gemini’s Scenes Planning JSON first.');
                          replyTextareaRef.current?.focus();
                          return;
                        }
                        setGeminiReply(text);
                        processPlanReply(text);
                      } catch {
                        setErrorMsg('Browser blocked clipboard read — click the box and press Ctrl+V (or Cmd+V).');
                        replyTextareaRef.current?.focus();
                      }
                    }}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl border border-amber-400/70 dark:border-amber-500/50 bg-amber-50/80 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Paste &amp; Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => processPlanReply(geminiReply)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                    2. Apply Scenes Planning to Project
                  </button>
                </div>
              </div>
            </div>

            {statusMsg && (
              <div className="p-3.5 rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/85 dark:bg-emerald-950/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-800 dark:text-emerald-300">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="font-medium">{statusMsg}</span>
                </div>
                {appliedSuccess && (
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('step');
                      onNextStep();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 shadow-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <span>Next: Background Scenes</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="p-3.5 rounded-xl border border-rose-200/80 dark:border-rose-900/70 bg-rose-50/80 dark:bg-rose-950/30 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT HALF (50%): Dedicated Current Planned Scenes Overview */}
        <div
          data-testid="scene-plan-right-panel"
          className="studio-card rounded-2xl overflow-hidden lg:sticky lg:top-[116px] flex flex-col"
        >
          <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
                Current Planned Scenes
              </h2>
              <p className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                {project.storyBible.locations.length} scenes · {groupedSceneBatches.length} batch{groupedSceneBatches.length === 1 ? '' : 'es'} · {project.storyBible.characters.length} cast poses
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                playUiClick('step');
                onNextStep();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Continue to Scenes
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-3.5 lg:max-h-[calc(100vh-230px)] overflow-y-auto studio-scroll">
            {groupedSceneBatches.map((group) => (
              <div
                key={group.batchNum}
                className="p-3.5 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-950/45 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono font-bold text-amber-700 dark:text-amber-400">
                  <span>
                    Batch {group.batchNum} · Scenes {(group.batchNum - 1) * 9 + 1}–{(group.batchNum - 1) * 9 + group.items.length}
                  </span>
                  <span className="text-slate-400 dark:text-slate-500 font-normal">
                    3×3 Sheet
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {group.items.map((loc, idx) => (
                    <div
                      key={loc.id}
                      className="p-2.5 rounded-lg border border-slate-200/85 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-xs"
                    >
                      <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        <span className="font-mono text-[10.5px] text-slate-400 mr-1">
                          #{(group.batchNum - 1) * 9 + idx + 1}
                        </span>
                        {loc.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-relaxed">
                        {loc.architecture_and_landmarks}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
