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
  ExternalLink,
  Layers,
  Lock,
  MessageCircle,
  Sliders,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import type { ChibiProject } from '../types/studio';
import {
  CALLOUT_GRAPHIC_ASSETS,
  COMIC_FX_ASSETS,
  SFX_LIBRARY,
  SPEECH_BUBBLE_TEMPLATES,
} from '../data/studioAssets';
import {
  buildGeminiLaunchUrl,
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
    };
  }, [project.storyboard]);

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(stagePlanPrompt).catch(() => {});
    playUiClick('confirm');
    setCopiedPrompt(true);
    setErrorMsg(null);
    setStatusMsg(
      isBatchModeActive
        ? `Copied AI Stage Plan Batch ${safeStageBatch + 1}/${stageBatchCount} (Shots ${
            batchStartIdx + 1
          }–${batchStartIdx + batchShotCount}) & opened Gemini! Paste Gemini’s JSON reply into 02 below.`
        : 'Copied AI Stage Placement Prompt (aligned 1-to-1 with Step 4 Scene Plan) & opened Gemini! Paste Gemini’s JSON reply into 02 below.',
    );
    setTimeout(() => replyTextareaRef.current?.focus(), 80);
    setTimeout(() => setCopiedPrompt(false), 2400);
  };

  const processStagePlanReply = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload Gemini’s Stage Plan JSON reply first.');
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
        ? ` · Scene Plan Aligned (${parsed.alignment.matchedBgCount}/${parsed.alignment.plannedShotCount} planned scenes)`
        : '';
      const rangeMsg =
        parsed.alignment?.isBatchMerge && parsed.alignment.batchRange
          ? `Shots ${parsed.alignment.batchRange[0]}–${parsed.alignment.batchRange[1]} merged`
          : `${parsed.summary.shotCount} shots`;
      setStatusMsg(
        `Applied AI Stage Plan (${rangeMsg}${alignMsg}) · ${parsed.summary.actorPlacements} character placements · ${parsed.summary.speechBubbles} bubbles · ${parsed.summary.graphicAssets} Callouts/FX · ${parsed.summary.sfxCount} SFX!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not parse that Stage Plan JSON. Make sure you copied Gemini’s full JSON reply.',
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
            Step 7 of 9 · Stage Choreography
          </div>
          <h1
            id="step5-planner-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            AI Stage Placement Plan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Choreograph character positions, sizes, speech bubbles, Comic FX, callouts, props, camera moves, and SFX inside your locked Scene Plan — then polish in Stage Editor.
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

      {/* Locked Assets & Studio Toolkit Readiness Strip */}
      <div className="studio-card p-5 rounded-2xl space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Layers className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Locked Upstream Inputs Sent to Gemini
          </span>
          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            Frame: 1920×1080 ({project.format.aspectRatio})
          </span>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onJumpToStep(3);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
              project.vo.masterDurationSec && project.vo.masterDurationSec > 1
                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 text-slate-700 dark:text-slate-300'
            }`}
          >
            <span className="font-semibold">3. Voice:</span>
            <span>
              {project.vo.masterDurationSec && project.vo.masterDurationSec > 1
                ? `VO Locked (${project.vo.masterDurationSec.toFixed(1)}s)`
                : `${project.vo.segments.length} VO Beats`}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onJumpToStep(4);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              4. Scene Plan: {totalShotCount} Planned Shots
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onJumpToStep(5);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              5. {setList.length} Scenes
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ({uploadedScenes} uploaded)
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onJumpToStep(6);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              6. {spriteList.length} Cast Poses
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ({uploadedCast} uploaded)
            </span>
          </button>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300">
            {CALLOUT_GRAPHIC_ASSETS.length} Callouts · {COMIC_FX_ASSETS.length} Comic FX · {SPEECH_BUBBLE_TEMPLATES.length} Bubble Styles · {SFX_LIBRARY.length} SFX
          </span>
        </div>

        {/* Scene Plan Alignment Lock & Batch Mode Bar */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="inline-flex items-center gap-2 font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={lockToScenePlan}
              onChange={(e) => setLockToScenePlan(e.target.checked)}
              className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
            />
            <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <span>Lock shots, timings &amp; scenes 1-to-1 to Step 4 Scene Plan (recommended)</span>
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
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  !isBatchModeActive
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All {totalShotCount} Shots (1 Prompt)
              </button>
              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  setStageBatchMode('batch9');
                }}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                  isBatchModeActive
                    ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                9-Shot Batches (Matches 3×3 Scenes)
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
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    isCurr
                      ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                      : isDone
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                  }`}
                >
                  <span>Batch {bIdx + 1}</span>
                  <span className="font-mono text-[10px] opacity-85">
                    (Shots {sIdx + 1}–{eIdx})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2-STEP GEMINI AI STAGE DIRECTOR CARD */}
      <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <span className="font-mono font-bold text-amber-700 dark:text-amber-400">01</span>
              <Wand2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              Send Locked Scene Plan, Voiceover &amp; Asset Manifest to Gemini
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

          <a
            href={buildGeminiLaunchUrl(stagePlanPrompt)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleCopyPrompt}
            className="w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
          >
            {copiedPrompt ? (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {copiedPrompt
                ? 'AI Stage Plan Prompt Copied · Opening Gemini'
                : isBatchModeActive
                  ? `1. Copy Stage Plan Batch ${safeStageBatch + 1}/${stageBatchCount} (Shots ${
                      batchStartIdx + 1
                    }–${batchStartIdx + batchShotCount}) & Open Gemini`
                  : `1. Copy AI Stage Plan Prompt (${totalShotCount} Planned Shots) & Open Gemini`}
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
          </a>

          {showPromptPreview && (
            <pre className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-mono text-slate-700 dark:text-slate-300 max-h-60 overflow-y-auto whitespace-pre-wrap">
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
              Paste Gemini’s Stage Plan JSON Here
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
            rows={5}
            placeholder='Paste Gemini’s full JSON reply here ({ "shots": [...], "sfx": [...], ... })…'
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500"
          />

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => processStagePlanReply(geminiReply)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors cursor-pointer"
            >
              <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
              {isBatchModeActive
                ? `2. Merge Batch ${safeStageBatch + 1} Into Live Stage`
                : '2. Apply Stage Plan to Live Stage'}
            </button>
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
                  onNextStep();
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

      {/* Applied AI Director Notes + Live Click-to-Inspect Shot Plan */}
      <div className="studio-card p-5 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
              Current Stage Choreography Preview ({currentStageTotals.shots} shots)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click any planned shot below to preview its characters, sizes, speech bubbles, and Comic FX on the Live Stage Monitor.
            </p>
          </div>
          <div className="text-[11.5px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {currentStageTotals.actors} actors · {currentStageTotals.bubbles} bubbles · {currentStageTotals.graphics + currentStageTotals.props} FX/props · {currentStageTotals.sfx} SFX
          </div>
        </div>

        {appliedPlan?.directorNotes && (
          <div className="p-3.5 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-slate-800 dark:text-slate-200">
            <strong className="text-amber-700 dark:text-amber-400">Gemini Director Note:</strong>{' '}
            {appliedPlan.directorNotes}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto studio-scroll pr-1">
          {project.storyboard.shots.map((shot, idx) => {
            const isSelected = idx === selectedShotIndex;
            const inActiveBatch =
              isBatchModeActive && idx >= batchStartIdx && idx < batchStartIdx + batchShotCount;
            const bubbleCount = (shot.overlays || []).filter((o) => o.type === 'speech_bubble').length;
            const fxCount = (shot.overlays || []).filter(
              (o) => o.type === 'graphic_asset' || o.type === 'prop_sticker',
            ).length;
            const sceneName = project.sets[shot.bg]?.name || shot.bg;

            return (
              <button
                key={`${shot.bg}-${idx}`}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  onSelectShotIndex(idx);
                  onSeekToTime(Number((shot.start + Math.min(0.4, (shot.end - shot.start) * 0.25)).toFixed(2)));
                }}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-amber-500 bg-amber-50/60 dark:bg-amber-500/10'
                    : inActiveBatch
                      ? 'border-amber-300/70 dark:border-amber-800/70 bg-amber-50/25 dark:bg-amber-950/15 hover:border-amber-500'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <span className="truncate">
                    #{idx + 1} · {shot.location_tag || sceneName}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">
                    {shot.start.toFixed(1)}s–{shot.end.toFixed(1)}s
                  </span>
                </div>
                <div className="mt-1 text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  Scene: {sceneName} ({shot.bg})
                </div>
                {shot.notes && (
                  <div className="mt-0.5 text-[10px] text-slate-600 dark:text-slate-300 truncate">
                    {shot.notes}
                  </div>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <span>{shot.actors.map((a) => `${a.id} (${a.height}px)`).join(', ')}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {shot.camera.preset || 'zoom_in'}
                  </span>
                  {bubbleCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                      <MessageCircle className="w-2.5 h-2.5" aria-hidden="true" />
                      {bubbleCount}
                    </span>
                  )}
                  {fxCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-300">
                      {fxCount} FX/Prop
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Guided Dual Footer */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onJumpToStep(4);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to 4. Scene Plan
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('step');
              onOpenStageEditor();
              onNextStep();
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-colors cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            Next: Stage Editor
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
