import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  ExternalLink,
  Layers,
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
  const [geminiReply, setGeminiReply] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedPlan, setAppliedPlan] = useState<ParsedStagePlacementPlan | null>(null);

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const stagePlanPrompt = useMemo(() => buildStagePlacementPlanPrompt(project), [project]);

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
      'Copied AI Stage Placement Prompt & opened Gemini! Paste Gemini’s JSON reply into Step B below.',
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
      const parsed = parseStagePlacementPlanResponse(trimmed, project);
      onApplyStagePlan(parsed);
      setAppliedPlan(parsed);
      setGeminiReply('');
      setStatusMsg(
        `Applied AI Stage Plan: ${parsed.summary.shotCount} shots · ${parsed.summary.actorPlacements} character placements · ${parsed.summary.speechBubbles} speech bubbles · ${parsed.summary.graphicAssets} Callouts/FX · ${parsed.summary.sfxCount} SFX!`,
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

      {/* Calm Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step5-planner-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
          >
            6. AI Stage Placement Plan
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Let Gemini choreograph character sizes, positions, speech bubbles, Comic FX, callouts, props, camera moves, and SFX using your locked scenes &amp; cast—then move to Voice &amp; Story and fine-tune in Stage Editor.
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
          Next: Voice &amp; Story
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Locked Assets & Studio Toolkit Readiness Strip */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Layers className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
            Locked Stage Inputs Sent to Gemini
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
              onJumpToStep(4);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {setList.length} Scenes
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ({uploadedScenes} uploaded)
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
              {spriteList.length} Cast Poses
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ({uploadedCast} uploaded)
            </span>
          </button>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300">
            {project.vo.segments.length} Narration Beats
          </span>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300">
            {CALLOUT_GRAPHIC_ASSETS.length} Callouts · {COMIC_FX_ASSETS.length} Comic FX · {SPEECH_BUBBLE_TEMPLATES.length} Bubble Styles · {SFX_LIBRARY.length} SFX
          </span>
        </div>
      </div>

      {/* 2-STEP GEMINI AI STAGE DIRECTOR CARD */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-5">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <Wand2 className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              Step A · Send Locked Scenes, Cast &amp; Asset Manifest to Gemini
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
                : '1. Copy AI Stage Plan Prompt & Open Gemini'}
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
              className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
            >
              Step B · Paste Gemini’s Stage Plan JSON Here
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
              2. Apply Stage Plan to Live Stage
            </button>
          </div>
        </div>

        {statusMsg && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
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
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Current Stage Choreography Preview ({currentStageTotals.shots} shots)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click any planned shot below to preview its characters, sizes, speech bubbles, and Comic FX on the Live Stage Monitor →
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              {currentStageTotals.actors} actors
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-100/70 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300">
              {currentStageTotals.bubbles} bubbles
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              {currentStageTotals.graphics + currentStageTotals.props} FX/props
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              {currentStageTotals.sfx} SFX
            </span>
          </div>
        </div>

        {appliedPlan?.directorNotes && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 text-xs text-slate-800 dark:text-slate-200">
            <strong className="text-amber-700 dark:text-amber-400">Gemini Director Note:</strong>{' '}
            {appliedPlan.directorNotes}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
          {project.storyboard.shots.map((shot, idx) => {
            const isSelected = idx === selectedShotIndex;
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

        {/* Guided Dual Next Step Footer */}
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onOpenStageEditor();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
            Jump Straight to 8. Stage Editor
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('step');
              onNextStep();
            }}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors cursor-pointer"
          >
            Next: 7. Voice &amp; Music
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
