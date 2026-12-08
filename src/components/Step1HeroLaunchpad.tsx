import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ClipboardPaste,
  ExternalLink,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  AspectRatioMode,
  ChibiProject,
  FormatSettings,
  RuntimePreset,
  StoryBible,
  WorkMode,
} from '../types/studio';
import {
  buildGeminiLaunchUrl,
  buildOnePromptHeroScout,
  extractHeroDisplayName,
  parseEpisodePackResponse,
  parseHeroIdeaSuggestions,
  type HeroIdeaSuggestion,
  type ParsedEpisodePack,
} from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step1HeroLaunchpadProps {
  project: ChibiProject;
  workMode: WorkMode;
  suggestedIdeasCount: number;
  onChangeFormat: (patch: Partial<FormatSettings>) => void;
  onImportSuggestedIdeas: (ideas: HeroIdeaSuggestion[]) => void;
  onSelectCustomHero: (heroName: string) => void;
  onApplyGeneratedHero: (hero: {
    title: string;
    premise: string;
    storyBible: StoryBible;
    segments?: ParsedEpisodePack['segments'];
    musicMood?: ParsedEpisodePack['musicMood'];
    audioActs?: ParsedEpisodePack['audioActs'];
    shots?: ParsedEpisodePack['shots'];
  }) => void;
  onNextStep: () => void;
}

const RUNTIME_OPTIONS: Array<{ value: RuntimePreset; label: string }> = [
  { value: 60, label: '60s' },
  { value: 90, label: '90s' },
  { value: 120, label: '2 min' },
  { value: 180, label: '3 min' },
  { value: 300, label: '5 min' },
];

const ASPECT_OPTIONS: Array<{ value: AspectRatioMode; label: string }> = [
  { value: 'dual', label: 'YouTube + Short' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
];

export function Step1HeroLaunchpad({
  project,
  workMode,
  suggestedIdeasCount,
  onChangeFormat,
  onImportSuggestedIdeas,
  onSelectCustomHero,
  onApplyGeneratedHero,
  onNextStep,
}: Step1HeroLaunchpadProps) {
  const [customHero, setCustomHero] = useState('');
  const [geminiReply, setGeminiReply] = useState('');
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [copiedScout, setCopiedScout] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loadedPackDirect, setLoadedPackDirect] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isScoutingOnline, setIsScoutingOnline] = useState(false);

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const { format } = project;
  const onePromptScoutText = useMemo(() => buildOnePromptHeroScout(), []);
  const estimatedWords = Math.round((format.runtimeSec / 60) * format.wpm);

  const handleCopyScoutPrompt = () => {
    navigator.clipboard?.writeText(onePromptScoutText).catch(() => {});
    playUiClick('confirm');
    setCopiedScout(true);
    setShowReplyBox(true);
    setLoadedPackDirect(false);
    setErrorMsg(null);
    setStatusMsg(
      'Copied 20-Hero Scout Prompt & opened Gemini! Paste Gemini’s numbered hero list below.',
    );
    setTimeout(() => setCopiedScout(false), 2400);
  };

  const processReplyText = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setLoadedPackDirect(false);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload Gemini’s hero list first.');
      return;
    }

    // 1. Primary expectation on Page 1: numbered hero suggestions list
    const ideas = parseHeroIdeaSuggestions(trimmed);
    if (ideas.length > 0) {
      onImportSuggestedIdeas(ideas);
      setGeminiReply('');
      setShowReplyBox(false);
      setStatusMsg(
        `Imported ${ideas.length} hero ideas! Click any hero on the Hero Selection panel to the right, then continue to Page 2: Story Blueprint.`,
      );
      playUiClick('confirm');
      return;
    }

    // 2. Graceful fallback if user pastes a full Episode Pack JSON directly here
    try {
      const pack = parseEpisodePackResponse(trimmed, format.wpm, project.vo.silenceRemove);
      const heroName = extractHeroDisplayName(pack.storyBible.story_title);
      const cleanPremise =
        pack.premise ||
        `Step into the sandals of ${heroName}, navigate legendary trials, and discover the twist that shaped history.`;
      onApplyGeneratedHero({
        title: pack.storyBible.story_title,
        premise: cleanPremise,
        storyBible: pack.storyBible,
        segments: pack.segments,
        musicMood: pack.musicMood,
        audioActs: pack.audioActs,
        shots: pack.shots,
      });
      setGeminiReply('');
      setShowReplyBox(false);
      setLoadedPackDirect(true);
      setStatusMsg(
        `Loaded Episode Pack for "${pack.storyBible.story_title}". Continue to Page 2: Story Blueprint to review or adjust cast & scenes.`,
      );
      playUiClick('confirm');
      return;
    } catch {
      // Not an Episode Pack JSON either
    }

    setErrorMsg(
      'Could not read that reply yet. Paste Gemini’s numbered 20-hero list (or an Episode Pack JSON).',
    );
  };

  const handleUploadReplyFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      processReplyText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleOnlineScout = async () => {
    setIsScoutingOnline(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setLoadedPackDirect(false);
    playUiClick('soft');
    try {
      const res = await fetch('/api/topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track: customHero.trim() || project.track,
          targetSeconds: format.runtimeSec,
          wpm: format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Direct API scout unavailable — switch to Gemini Bridge.');
      } else if (Array.isArray(data.heroes) && data.heroes.length > 0 && data.heroes[0].storyBible) {
        onApplyGeneratedHero(data.heroes[0]);
        setLoadedPackDirect(true);
        setStatusMsg(`Loaded "${data.heroes[0].title}" via Direct API.`);
        playUiClick('confirm');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsScoutingOnline(false);
    }
  };

  const handleApplyCustomHero = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customHero.trim();
    if (!trimmed) return;
    playUiClick('confirm');
    onSelectCustomHero(trimmed);
    setErrorMsg(null);
    setLoadedPackDirect(false);
    setStatusMsg(
      `Selected "${trimmed}". Click the big "Continue to Story Blueprint" button on the right to generate your Episode Pack.`,
    );
    setCustomHero('');
  };

  return (
    <section aria-labelledby="step1-heading" className="space-y-6">
      <input
        ref={replyFileInputRef}
        type="file"
        accept=".txt,.json,.md,text/plain,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadReplyFile(f);
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
          Step 1 of 9 · Episode Setup
        </div>
        <h1
          id="step1-heading"
          className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
        >
          Pick Your Hero
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
          Set your aspect ratio and target runtime, scout 20 fresh legends in Gemini or type your own, then select a hero on the right to open the Story Blueprint.
        </p>
      </div>

      {/* Unified Setup & Gemini Scout Workspace Card */}
      <div className="studio-card rounded-2xl overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800/80">
        {/* Format & Length Control Bar */}
        <div className="px-5 py-4 bg-slate-50/60 dark:bg-slate-900/40 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Format
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              {ASPECT_OPTIONS.map((opt) => {
                const active = format.aspectRatio === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onChangeFormat({
                        aspectRatio: opt.value,
                        exportShort: opt.value !== '16:9',
                      });
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Length{' '}
              <span className="font-mono font-normal tabular-nums text-slate-400 dark:text-slate-500 ml-0.5">
                ~{estimatedWords}w
              </span>
            </span>
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
              {RUNTIME_OPTIONS.map((opt) => {
                const active = format.runtimeSec === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      onChangeFormat({ runtimeSec: opt.value });
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Scout 20 Hero Ideas Section */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
                Scout 20 Hero Ideas with Gemini
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                Copy the 1-prompt scout to Gemini, paste the numbered list back, and pick your favorite on the right.
              </p>
            </div>
            {suggestedIdeasCount > 0 && (
              <span className="text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0 pt-0.5">
                {suggestedIdeasCount} ideas ready
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {workMode === 'offline' ? (
              <a
                href={buildGeminiLaunchUrl(onePromptScoutText)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleCopyScoutPrompt}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-[13px] font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white shadow-xs transition-all active:scale-[0.99] whitespace-nowrap cursor-pointer"
              >
                {copiedScout ? (
                  <Check className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4 text-amber-400 dark:text-amber-600 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {copiedScout ? 'Copied · Opening Gemini' : '1. Copy 20-Hero Prompt'}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70 shrink-0" aria-hidden="true" />
              </a>
            ) : (
              <button
                type="button"
                onClick={handleOnlineScout}
                disabled={isScoutingOnline}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-[13px] font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white shadow-xs transition-all disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                {isScoutingOnline ? (
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4 text-amber-400 dark:text-amber-600 shrink-0" aria-hidden="true" />
                )}
                <span>{isScoutingOnline ? 'Generating via API...' : '1. Generate Hero Episode'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                setShowReplyBox(true);
                setTimeout(() => replyTextareaRef.current?.focus(), 60);
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 text-[13px] font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900/80 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-all whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
              <span>2. Paste / Upload Hero List</span>
            </button>
          </div>

          {/* Paste / Upload Box for Gemini's Hero List */}
          {showReplyBox && (
            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="gemini-hero-reply"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  Paste Gemini’s 20-Hero List (or upload a .txt / .json file)
                </label>
                <button
                  type="button"
                  onClick={() => replyFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  Upload File
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <textarea
                  ref={replyTextareaRef}
                  id="gemini-hero-reply"
                  rows={4}
                  value={geminiReply}
                  onChange={(e) => setGeminiReply(e.target.value)}
                  placeholder="Paste Gemini’s numbered hero list here..."
                  className="flex-1 text-xs rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100 p-3 leading-relaxed placeholder:text-slate-400"
                />
                <div className="flex sm:flex-col gap-2 shrink-0 self-start">
                  <button
                    type="button"
                    data-testid="step1-paste-apply-btn"
                    onClick={async () => {
                      playUiClick('soft');
                      try {
                        const text = await navigator.clipboard.readText();
                        if (!text.trim()) {
                          setErrorMsg('Clipboard is empty. Copy Gemini’s reply first, then click Paste & Apply.');
                          replyTextareaRef.current?.focus();
                          return;
                        }
                        setGeminiReply(text);
                        processReplyText(text);
                      } catch {
                        setErrorMsg('Browser blocked clipboard read — click the box and press Ctrl+V (or Cmd+V).');
                        replyTextareaRef.current?.focus();
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-amber-400/70 dark:border-amber-500/50 bg-amber-50/80 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    Paste &amp; Apply
                  </button>
                  <button
                    type="button"
                    onClick={() => processReplyText(geminiReply)}
                    disabled={!geminiReply.trim()}
                    className="px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white disabled:opacity-40 whitespace-nowrap transition-colors cursor-pointer"
                  >
                    Import Hero List
                  </button>
                </div>
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="p-3.5 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 space-y-2">
              <p className="text-[13px] font-medium leading-relaxed text-emerald-900 dark:text-emerald-200">
                {statusMsg}
              </p>
              {loadedPackDirect && (
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('step');
                    onNextStep();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:underline cursor-pointer"
                >
                  Open Story Blueprint
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}

          {errorMsg && (
            <p className="text-[13px] font-medium leading-relaxed text-rose-700 dark:text-rose-300">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Already Have a Hero in Mind? Integrated Section */}
        <form
          onSubmit={handleApplyCustomHero}
          className="px-5 sm:px-6 py-4 bg-slate-50/50 dark:bg-slate-900/30 space-y-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Or Type Any Custom Hero
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Historical, mythological, or legendary figure
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              aria-label="Custom hero name"
              value={customHero}
              onChange={(e) => setCustomHero(e.target.value)}
              placeholder="e.g. Sun Wukong, Cleopatra, Zhuge Liang, Miyamoto Musashi..."
              className="flex-1 text-xs rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100 px-3.5 py-2.5 placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={!customHero.trim()}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 disabled:opacity-40 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              Select Hero
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </form>

        {/* Quiet 3-Phase Studio Workflow Overview */}
        <div className="px-5 sm:px-6 py-4 bg-white dark:bg-[#0F172A]/60 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="space-y-0.5">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Steps 1–4 · Plan
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Pick a hero, lock your script &amp; voiceover, and build a timed scene plan.
            </p>
          </div>
          <div className="space-y-0.5">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Steps 5–6 · Artwork
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Generate 16:9 scenes and transparent chibi cast sprites in bulk sheets.
            </p>
          </div>
          <div className="space-y-0.5">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Steps 7–9 · Direct
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Stage your shots, fine-tune in the live editor, and render playable video.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
