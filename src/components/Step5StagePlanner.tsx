import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  ClipboardPaste,
  ExternalLink,
  Layers,
  Lock,
  MessageCircle,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  Wand2,
  Zap,
} from 'lucide-react';
import type { ChibiProject } from '../types/studio';
import {
  CALLOUT_GRAPHIC_ASSETS,
  COMIC_FX_ASSETS,
  SFX_LIBRARY,
} from '../data/studioAssets';
import {
  buildGeminiLaunchUrl,
  buildSmartAutoStagePlan,
  buildStagePlacementPlanPrompt,
  parseStagePlacementPlanResponse,
  type ParsedStagePlacementPlan,
  type StagePlanBatchOptions,
} from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step5StagePlannerProps {
  project: ChibiProject;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  onSeekToTime: (t: number) => void;
  onApplyStagePlan: (plan: ParsedStagePlacementPlan) => void;
  onJumpToStep: (step: number) => void;
  onNextStep: () => void;
  onOpenStageEditor: () => void;
}

export function Step5StagePlanner({
  project,
  selectedShotIndex,
  onSelectShotIndex,
  onSeekToTime,
  onApplyStagePlan,
  onJumpToStep,
  onNextStep,
  onOpenStageEditor,
}: Step5StagePlannerProps) {
  const totalShotCount = project.storyboard.shots.length;
  const stageBatchCount = Math.max(1, Math.ceil(totalShotCount / 9));

  const [geminiReply, setGeminiReply] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedPlan, setAppliedPlan] = useState<ParsedStagePlacementPlan | null>(null);
  const [lockToScenePlan, setLockToScenePlan] = useState<boolean>(true);
  const [stageBatchMode, setStageBatchMode] = useState<'all' | 'batch9'>(() =>
    totalShotCount > 18 ? 'batch9' : 'all',
  );
  const [activeStageBatch, setActiveStageBatch] = useState<number>(0);
  const [appliedBatches, setAppliedBatches] = useState<number[]>([]);

  useEffect(() => {
    setAppliedBatches([]);
    setAppliedPlan(null);
    setActiveStageBatch(0);
    setStageBatchMode(project.storyboard.shots.length > 18 ? 'batch9' : 'all');
  }, [project.id, project.storyboard.shots.length]);

  const safeStageBatch = Math.min(activeStageBatch, stageBatchCount - 1);
  const isBatchModeActive = totalShotCount > 9 && stageBatchMode === 'batch9';
  const batchStartIdx = isBatchModeActive ? safeStageBatch * 9 : 0;
  const batchShotCount = isBatchModeActive
    ? Math.min(9, Math.max(1, totalShotCount - batchStartIdx))
    : totalShotCount;

  const batchOptions = useMemo<StagePlanBatchOptions>(
    () =>
      isBatchModeActive
        ? {
            startShotIndex: batchStartIdx,
            shotCount: batchShotCount,
            batchNumber: safeStageBatch + 1,
            totalBatches: stageBatchCount,
            lockScenePlanLayout: lockToScenePlan,
          }
        : {
            lockScenePlanLayout: lockToScenePlan,
          },
    [
      isBatchModeActive,
      batchStartIdx,
      batchShotCount,
      safeStageBatch,
      stageBatchCount,
      lockToScenePlan,
    ],
  );

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const stagePlanPrompt = useMemo(
    () => buildStagePlacementPlanPrompt(project, batchOptions),
    [project, batchOptions],
  );

  const setList = Object.values(project.sets);
  const spriteList = Object.values(project.sprites);
  const uploadedScenes = setList.filter((s) => s.source === 'uploaded').length;
  const uploadedCast = spriteList.filter((s) => s.source === 'uploaded').length;

  const currentStageTotals = useMemo(() => {
    let actors = 0;
    let bubbles = 0;
    let graphics = 0;
    let props = 0;
    for (const sh of project.storyboard.shots) {
      actors += sh.actors.length;
      for (const ov of sh.overlays || []) {
        if (ov.type === 'speech_bubble') bubbles++;
        else if (ov.type === 'graphic_asset') graphics++;
        else if (ov.type === 'prop_sticker') props++;
      }
    }
    return {
      shots: project.storyboard.shots.length,
      actors,
      bubbles,
      graphics,
      props,
      sfx: project.storyboard.sfx.length,
      impacts: project.storyboard.impacts.length + project.storyboard.shakes.length,
    };
  }, [project.storyboard]);

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(stagePlanPrompt).catch(() => {});
    playUiClick('confirm');
    setCopiedPrompt(true);
    setErrorMsg(null);
    setStatusMsg(
      isBatchModeActive
        ? `Copied Stage Planning Batch ${safeStageBatch + 1}/${stageBatchCount} (Shots ${
            batchStartIdx + 1
          }–${batchStartIdx + batchShotCount}). Paste the JSON reply into 02 below.`
        : 'Copied Stage Planning Prompt (aligned 1-to-1 with Step 4 Scenes Planning). Paste the JSON reply into 02 below.',
    );
    setTimeout(() => replyTextareaRef.current?.focus(), 80);
    setTimeout(() => setCopiedPrompt(false), 2400);
  };

  const handleAutoChoreograph = () => {
    setErrorMsg(null);
    try {
      const plan = buildSmartAutoStagePlan(project, batchOptions);
      onApplyStagePlan(plan);
      setAppliedPlan(plan);
      setStatusMsg(
        `Auto-choreographed ${plan.summary.shotCount} shots · ${plan.summary.actorPlacements} staged actors · ${plan.summary.speechBubbles} comic bubbles · ${plan.summary.graphicAssets + plan.summary.propStickers} stickers/FX · ${plan.summary.sfxCount} SFX cues!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not auto-choreograph stage shots.',
      );
    }
  };

  const processStagePlanReply = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload a Stage Planning JSON reply first.');
      return;
    }

    try {
      const parsed = parseStagePlacementPlanResponse(trimmed, project, batchOptions);
      onApplyStagePlan(parsed);
      setAppliedPlan(parsed);
      setGeminiReply('');
      if (isBatchModeActive) {
        setAppliedBatches((prev) =>
          prev.includes(safeStageBatch) ? prev : [...prev, safeStageBatch],
        );
      }
      const alignMsg = parsed.alignment
        ? ` · Scenes Planning Aligned (${parsed.alignment.matchedBgCount}/${parsed.alignment.plannedShotCount} planned scenes)`
        : '';
      const rangeMsg =
        parsed.alignment?.isBatchMerge && parsed.alignment.batchRange
          ? `Shots ${parsed.alignment.batchRange[0]}–${parsed.alignment.batchRange[1]} merged`
          : `${parsed.summary.shotCount} shots`;
      setStatusMsg(
        `Applied Stage Planning (${rangeMsg}${alignMsg}) · ${parsed.summary.actorPlacements} character placements · ${parsed.summary.speechBubbles} bubbles · ${parsed.summary.graphicAssets + parsed.summary.propStickers} stickers/FX · ${parsed.summary.sfxCount} SFX!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not parse that Stage Planning JSON. Make sure you copied the full JSON reply.',
      );
    }
  };

  const handleUploadReplyFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => processStagePlanReply(String(reader.result || ''));
    reader.readAsText(file);
  };

  return (
    <section aria-labelledby="step5-planner-heading" className="space-y-6">
      <input
        ref={replyFileInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadReplyFile(f);
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            Step 7 of 9 · Stage Planning
          </div>
          <h1
            id="step5-planner-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            Stage Planning &amp; Choreography
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Choreograph character positions, facing, speech bubbles, hand-inked stickers, Comic FX, camera moves, parallax, and SFX inside your locked Scenes Planning timeline — then polish in Stage Editor.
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
          <span>Next: Stage Editor</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 50/50 Split Workspace: Left Controls · Right Current Stage Choreography Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT HALF (50%): Upstream Readiness, Alignment Lock & Stage Director */}
        <div className="space-y-5 min-w-0">
          {/* Locked Assets & Studio Toolkit Readiness Grid (Compact 2×2 Hairline Layout) */}
          <div className="studio-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Layers className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Locked Upstream Inputs
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {project.format.aspectRatio} · Toolkit: {CALLOUT_GRAPHIC_ASSETS.length} Callouts · {COMIC_FX_ASSETS.length} FX · {SFX_LIBRARY.length} SFX
              </span>
            </div>

            <div className="grid grid-cols-2 gap-px bg-slate-200/80 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onJumpToStep(3);
                }}
                className="px-4 py-3 bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-slate-900/70 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Step 3 · Voice
                </div>
                <div
                  className={`text-xs font-semibold mt-0.5 tabular-nums ${
                    project.vo.masterDurationSec && project.vo.masterDurationSec > 1
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {project.vo.masterDurationSec && project.vo.masterDurationSec > 1
                    ? `VO Locked · ${project.vo.masterDurationSec.toFixed(1)}s`
                    : `${project.vo.segments.length} VO Beats`}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onJumpToStep(4);
                }}
                className="px-4 py-3 bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-slate-900/70 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Step 4 · Scenes Planning
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {totalShotCount} Planned Shots
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onJumpToStep(5);
                }}
                className="px-4 py-3 bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-slate-900/70 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Step 5 · Scenes
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {uploadedScenes}/{setList.length} Uploaded
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onJumpToStep(6);
                }}
                className="px-4 py-3 bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-slate-900/70 text-left transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Step 6 · Cast Poses
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                  {uploadedCast}/{spriteList.length} Uploaded
                </div>
              </button>
            </div>

            {/* Scene Plan Alignment Lock & Batch Mode Bar */}
            <div className="p-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={lockToScenePlan}
                    onChange={(e) => setLockToScenePlan(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                  />
                  <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  <span>Lock shots &amp; timings 1-to-1 to Scenes Planning</span>
                </label>

                {totalShotCount > 9 && (
                  <div
                    role="group"
                    aria-label="Stage plan batch mode"
                    className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setStageBatchMode('all');
                      }}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        !isBatchModeActive
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      All {totalShotCount} Shots
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setStageBatchMode('batch9');
                      }}
                      className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isBatchModeActive
                          ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      9-Shot Batches
                    </button>
                  </div>
                )}
              </div>

              {isBatchModeActive && stageBatchCount > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {Array.from({ length: stageBatchCount }).map((_, bIdx) => {
                    const sIdx = bIdx * 9;
                    const eIdx = Math.min(totalShotCount, sIdx + 9);
                    const isCurr = bIdx === safeStageBatch;
                    const isDone = appliedBatches.includes(bIdx);
                    return (
                      <button
                        key={bIdx}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          setActiveStageBatch(bIdx);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          isCurr
                            ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                            : isDone
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                        }`}
                      >
                        <span>Batch {bIdx + 1}</span>
                        <span className="font-mono text-[10px] opacity-85">
                          ({sIdx + 1}–{eIdx})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 2-STEP STAGE DIRECTOR CARD */}
          <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-5">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-400">01</span>
                  Generate Stage Choreography
                </span>

                <button
                  type="button"
                  onClick={() => setShowPromptPreview((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 cursor-pointer"
                >
                  {showPromptPreview ? 'Hide prompt preview' : 'Inspect prompt'}
                  {showPromptPreview ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <a
                  href={buildGeminiLaunchUrl(stagePlanPrompt)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
                >
                  {copiedPrompt ? (
                    <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {copiedPrompt
                      ? 'Prompt Copied'
                      : isBatchModeActive
                        ? `1. Copy Batch ${safeStageBatch + 1}/${stageBatchCount}`
                        : `1. Copy Stage Prompt (${totalShotCount})`}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
                </a>

                <button
                  type="button"
                  data-testid="auto-choreograph-stage-btn"
                  onClick={handleAutoChoreograph}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-sm font-semibold rounded-xl border border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 transition-colors text-center cursor-pointer"
                >
                  <Wand2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Auto-Choreograph Stage</span>
                </button>
              </div>

              <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                Use <strong>Copy Stage Prompt</strong> for bespoke Gemini direction, or click <strong>Auto-Choreograph Stage</strong> for instant grounded staging, bubbles, stickers, camera moves &amp; SFX.
              </p>

              {showPromptPreview && (
                <pre className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-slate-700 dark:text-slate-300 max-h-56 overflow-y-auto whitespace-pre-wrap">
                  {stagePlanPrompt}
                </pre>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="gemini-stage-plan-input"
                  className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  <span className="font-mono font-bold text-slate-400 dark:text-slate-500">02</span>
                  Paste Stage Planning JSON Here
                </label>
                <button
                  type="button"
                  onClick={() => replyFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Or upload .json / .txt file
                </button>
              </div>

              <textarea
                ref={replyTextareaRef}
                id="gemini-stage-plan-input"
                value={geminiReply}
                onChange={(e) => setGeminiReply(e.target.value)}
                rows={4}
                placeholder='Paste Stage Planning JSON here ({ "shots": [...], "sfx": [...], ... })…'
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  Applies grounded actors, comic bubbles, vector stickers, camera presets, parallax &amp; SFX.
                </p>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    data-testid="step7-paste-apply-btn"
                    onClick={async () => {
                      playUiClick('soft');
                      try {
                        const text = await navigator.clipboard.readText();
                        if (!text.trim()) {
                          setErrorMsg('Clipboard is empty. Copy Gemini’s Stage Planning JSON first.');
                          replyTextareaRef.current?.focus();
                          return;
                        }
                        setGeminiReply(text);
                        processStagePlanReply(text);
                      } catch {
                        setErrorMsg('Browser blocked clipboard read — click the box and press Ctrl+V (or Cmd+V).');
                        replyTextareaRef.current?.focus();
                      }
                    }}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg border border-amber-400/70 dark:border-amber-500/50 bg-amber-50/80 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Paste &amp; Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => processStagePlanReply(geminiReply)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
                    {isBatchModeActive
                      ? `2. Merge Batch ${safeStageBatch + 1} Into Live Stage`
                      : '2. Apply Stage Planning to Live Stage'}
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
                {appliedPlan && (
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('step');
                      onOpenStageEditor();
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 shadow-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <span>Next: Stage Editor</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT HALF (50%): Visual Current Stage Choreography Preview */}
        <div
          data-testid="stage-plan-right-panel"
          className="studio-card rounded-2xl overflow-hidden flex flex-col min-w-0 lg:sticky lg:top-[116px]"
        >
          <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 space-y-1">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
                Current Stage Choreography ({currentStageTotals.shots} shots)
              </h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {currentStageTotals.actors} actors · {currentStageTotals.bubbles} bubbles · {currentStageTotals.graphics + currentStageTotals.props} FX · {currentStageTotals.sfx} SFX
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Visual breakdown of every staged shot — click any card to inspect and fine-tune it on the Live Stage Canvas.
            </p>
          </div>

          <div className="p-4 sm:p-5 space-y-4 flex-1 lg:max-h-[calc(100vh-340px)] overflow-y-auto studio-scroll">
            {appliedPlan?.directorNotes && (
              <div className="p-3.5 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-slate-800 dark:text-slate-200">
                <strong className="text-amber-700 dark:text-amber-400">Director Note:</strong>{' '}
                {appliedPlan.directorNotes}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {project.storyboard.shots.map((shot, idx) => {
                const isSelected = idx === selectedShotIndex;
                const inActiveBatch =
                  isBatchModeActive && idx >= batchStartIdx && idx < batchStartIdx + batchShotCount;
                const sceneAsset = project.sets[shot.bg];
                const sceneName = sceneAsset?.name || shot.bg;
                const bubbles = (shot.overlays || []).filter((o) => o.type === 'speech_bubble');
                const fxAndProps = (shot.overlays || []).filter(
                  (o) => o.type === 'graphic_asset' || o.type === 'prop_sticker' || o.type === 'sfx_burst',
                );
                const shotSfx = project.storyboard.sfx.filter(
                  (c) => c.t >= shot.start - 0.05 && c.t < shot.end,
                );
                const shotHits =
                  project.storyboard.impacts.filter((c) => c.t >= shot.start - 0.05 && c.t < shot.end)
                    .length +
                  project.storyboard.shakes.filter((c) => c.t >= shot.start - 0.05 && c.t < shot.end)
                    .length;

                return (
                  <button
                    key={`${shot.bg}-${idx}`}
                    type="button"
                    data-testid={`stage-plan-shot-card-${idx}`}
                    onClick={() => {
                      playUiClick('step');
                      onSelectShotIndex(idx);
                      onSeekToTime(
                        Number((shot.start + Math.min(0.6, (shot.end - shot.start) * 0.35)).toFixed(2)),
                      );
                      onOpenStageEditor();
                    }}
                    className={`rounded-xl border text-left overflow-hidden transition-colors cursor-pointer group ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-500/10'
                        : inActiveBatch
                          ? 'border-amber-300/70 dark:border-amber-800/70 bg-amber-50/25 dark:bg-amber-950/15 hover:border-amber-500'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 hover:border-amber-500/70'
                    }`}
                  >
                    {/* Visual Mini-Stage Preview Strip */}
                    <div className="relative h-24 bg-slate-900 overflow-hidden border-b border-slate-200/70 dark:border-slate-800/80">
                      {sceneAsset?.dataUrl ? (
                        <img
                          src={sceneAsset.dataUrl}
                          alt={sceneName}
                          className="w-full h-full object-cover opacity-85 group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950" />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />

                      {/* Shot Number & Duration */}
                      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
                        <span className="px-1.5 py-0.5 rounded bg-slate-950/85 border border-white/15 text-[10px] font-mono font-bold text-amber-300 truncate max-w-[66%]">
                          #{idx + 1} · {shot.location_tag || sceneName}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-950/85 text-[10px] font-mono tabular-nums text-slate-200 shrink-0">
                          {shot.start.toFixed(1)}–{shot.end.toFixed(1)}s
                        </span>
                      </div>

                      {/* Staged Cast Sprites Positioned Roughly on Mini-Stage */}
                      <div className="absolute inset-x-2 bottom-0 flex items-end justify-around pointer-events-none">
                        {shot.actors.slice(0, 3).map((actor, aIdx) => {
                          const sp = project.sprites[actor.id];
                          const src = sp?.cleanDataUrl || sp?.rawDataUrl;
                          return src ? (
                            <img
                              key={`${actor.id}-${aIdx}`}
                              src={src}
                              alt={actor.id}
                              className="h-14 w-auto object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)]"
                              style={{ transform: actor.flip_x ? 'scaleX(-1)' : undefined }}
                            />
                          ) : (
                            <span
                              key={`${actor.id}-${aIdx}`}
                              className="mb-1 px-1.5 py-0.5 rounded bg-slate-900/90 text-[9px] font-mono text-amber-200"
                            >
                              {actor.id}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Choreography Metadata */}
                    <div className="p-2.5 space-y-1.5">
                      <div className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                        {shot.actors
                          .map(
                            (a) =>
                              `${a.id}${a.flip_x ? ' ⇄' : ''} (${a.motion || 'breathe'})`,
                          )
                          .join(' · ')}
                      </div>

                      {bubbles.length > 0 && bubbles[0].type === 'speech_bubble' && (
                        <div className="flex items-center gap-1 text-[10.5px] text-amber-800 dark:text-amber-300 truncate">
                          <MessageCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate font-semibold">“{bubbles[0].text}”</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-mono">
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {shot.camera.preset || 'zoom_in'}
                        </span>
                        {shot.transition && shot.transition !== 'cut' && (
                          <span className="px-1.5 py-0.5 rounded bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300">
                            {shot.transition}
                          </span>
                        )}
                        {shot.fg_parallax && shot.fg_parallax !== 'none' && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 text-slate-600 dark:text-slate-400">
                            {shot.fg_parallax}
                          </span>
                        )}
                        {fxAndProps.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300">
                            {fxAndProps.length} FX/Prop
                          </span>
                        )}
                        {shotSfx.length > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                            <Volume2 className="w-2.5 h-2.5" aria-hidden="true" />
                            {shotSfx.map((s) => s.type).slice(0, 2).join(',')}
                          </span>
                        )}
                        {shotHits > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300">
                            <Zap className="w-2.5 h-2.5" aria-hidden="true" />
                            Impact
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Guided Dual Footer */}
          <div className="px-5 py-3.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onJumpToStep(4);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to 4. Scenes Planning
            </button>

            <button
              type="button"
              onClick={() => {
                playUiClick('step');
                onOpenStageEditor();
              }}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-colors cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              Next: Stage Editor
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

