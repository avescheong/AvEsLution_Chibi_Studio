import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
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
      const res = await fetch('/api/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track: project.track,
          trackLabel: customHero.trim() || 'Historical & Mythological Legends',
          runtimeSec: format.runtimeSec,
          wpm: format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Direct API scout unavailable — switch to Gemini Bridge.');
      } else if (Array.isArray(data.ideas) && data.ideas.length > 0 && data.ideas[0].storyBible) {
        onApplyGeneratedHero(data.ideas[0]);
        setLoadedPackDirect(true);
        setStatusMsg(`Loaded "${data.ideas[0].title}" via Direct API.`);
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

      {/* Calm Header */}
      <div>
        <h1
          id="step1-heading"
          className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
        >
          1. Pick Your Hero
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Set your video format, scout 20 fresh hero ideas from Gemini (or type your own), then click a hero on the right to open Page 2: Story Blueprint.
        </p>
      </div>

      {/* Compact Single-Row Format & Length Bar */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Format</span>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950">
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
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            Length <span className="font-mono font-normal text-slate-400">~{estimatedWords}w</span>
          </span>
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950">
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
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Scout 20 Hero Ideas Card */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              Scout 20 Hero Ideas with Gemini
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Copy the 1-Prompt Hero Scout, paste Gemini’s 20-hero list back, and choose your favorite on the right.
            </p>
          </div>
          {suggestedIdeasCount > 0 && (
            <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 whitespace-nowrap shrink-0">
              {suggestedIdeasCount} Ready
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
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
            >
              {copiedScout ? (
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {copiedScout
                  ? 'Scout Prompt Copied · Opening Gemini'
                  : '1. Copy 20-Hero Scout Prompt & Open Gemini'}
              </span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <button
              type="button"
              onClick={handleOnlineScout}
              disabled={isScoutingOnline}
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isScoutingOnline ? (
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              {isScoutingOnline ? 'Generating via API...' : '1. Generate Hero Episode'}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              setShowReplyBox(true);
              setTimeout(() => replyTextareaRef.current?.focus(), 60);
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            2. Paste / Upload Hero List
          </button>
        </div>

        {/* Paste / Upload Box for Gemini's Hero List */}
        {showReplyBox && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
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
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                <Upload className="w-3 h-3" aria-hidden="true" />
                Upload File
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <textarea
                ref={replyTextareaRef}
                id="gemini-hero-reply"
                rows={4}
                value={geminiReply}
                onChange={(e) => setGeminiReply(e.target.value)}
                placeholder="Paste Gemini’s numbered hero list here..."
                className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2.5"
              />
              <button
                type="button"
                onClick={() => processReplyText(geminiReply)}
                disabled={!geminiReply.trim()}
                className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap shrink-0 self-start cursor-pointer"
              >
                Import Hero List
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 space-y-2">
            <p className="text-sm font-medium leading-relaxed text-emerald-800 dark:text-emerald-200">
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
                Open Page 2: Story Blueprint
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="text-sm font-medium leading-relaxed text-red-700 dark:text-red-300">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Already Have a Hero in Mind? Card */}
      <form
        onSubmit={handleApplyCustomHero}
        className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3"
      >
        <div>
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
            Already Have a Hero in Mind?
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Type any historical or mythological hero to load them directly, then continue to Page 2: Story Blueprint.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            aria-label="Custom hero name"
            value={customHero}
            onChange={(e) => setCustomHero(e.target.value)}
            placeholder="Type any hero name, e.g. Sun Wukong, Cleopatra, Lü Bu..."
            className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2.5"
          />
          <button
            type="submit"
            disabled={!customHero.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Select Hero
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
