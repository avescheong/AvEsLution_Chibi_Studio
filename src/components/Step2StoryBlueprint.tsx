import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ChibiProject,
  ChromaKeyColor,
  FormatSettings,
  ProductionEngine,
  StoryBible,
  StoryBibleCharacter,
  StoryBibleLocation,
  StudioMode,
  WorkMode,
} from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import { analyzeSmartChroma, auditIpSafeCharacters } from '../utils/chromaGuard';
import {
  buildGeminiLaunchUrl,
  buildHeroBridgePrompt,
  extractHeroDisplayName,
  parseEpisodePackResponse,
  type ParsedEpisodePack,
} from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step2StoryBlueprintProps {
  project: ChibiProject;
  studioMode: StudioMode;
  workMode: WorkMode;
  selectedIdeaTitle: string | null;
  onChangeFormat: (patch: Partial<FormatSettings>) => void;
  onChangeMeta: (patch: Partial<ChibiProject['storyboard']['meta']>) => void;
  onUpdateStoryBible: (bible: StoryBible) => void;
  onApplyGeneratedHero: (hero: {
    title: string;
    premise: string;
    storyBible: StoryBible;
    segments?: ParsedEpisodePack['segments'];
    musicMood?: ParsedEpisodePack['musicMood'];
    audioActs?: ParsedEpisodePack['audioActs'];
    shots?: ParsedEpisodePack['shots'];
  }) => void;
  onBackToHero: () => void;
  onNextStep: () => void;
}

export function Step2StoryBlueprint({
  project,
  studioMode,
  workMode,
  selectedIdeaTitle,
  onChangeFormat,
  onChangeMeta,
  onUpdateStoryBible,
  onApplyGeneratedHero,
  onBackToHero,
  onNextStep,
}: Step2StoryBlueprintProps) {
  const [geminiReply, setGeminiReply] = useState('');
  const [copiedPack, setCopiedPack] = useState(false);
  const [isGeneratingOnline, setIsGeneratingOnline] = useState(false);
  const [packSummary, setPackSummary] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showCastEditor, setShowCastEditor] = useState(studioMode === 'advanced');

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const { storyBible, format } = project;
  const targetHeroTitle = selectedIdeaTitle || storyBible.story_title;
  const heroDisplayName = extractHeroDisplayName(targetHeroTitle);

  const episodePackPrompt = useMemo(
    () =>
      buildHeroBridgePrompt('Myth & History', format.runtimeSec, format.wpm, targetHeroTitle),
    [format.runtimeSec, format.wpm, targetHeroTitle],
  );

  const ipIssues = useMemo(
    () => auditIpSafeCharacters(storyBible.characters),
    [storyBible.characters],
  );

  const estimatedWords = Math.round((format.runtimeSec / 60) * format.wpm);
  const currentPresetExists = CURATED_HERO_TRACKS.some((t) =>
    t.presets.some((p) => p.title === storyBible.story_title),
  );

  const handleCopyEpisodePack = () => {
    navigator.clipboard?.writeText(episodePackPrompt).catch(() => {});
    playUiClick('confirm');
    setCopiedPack(true);
    setErrorMsg(null);
    setStatusMsg(
      `Copied "${heroDisplayName}" Episode Pack prompt & opened Gemini! Paste Gemini’s full reply into 02 below.`,
    );
    setTimeout(() => replyTextareaRef.current?.focus(), 80);
    setTimeout(() => setCopiedPack(false), 2400);
  };

  const processEpisodePackReply = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setPackSummary(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload Gemini’s Episode Pack reply first.');
      return;
    }

    try {
      const pack = parseEpisodePackResponse(trimmed, format.wpm, project.vo.silenceRemove);
      const parsedHero = extractHeroDisplayName(pack.storyBible.story_title);
      const cleanPremise =
        pack.premise ||
        `Step into the sandals of ${parsedHero}, navigate legendary trials, and discover the twist that shaped history.`;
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
      const summaryParts = [
        `${pack.storyBible.characters.length} cast`,
        `${pack.storyBible.locations.length} scenes`,
        pack.segments ? `${pack.segments.length} VO beats` : null,
        pack.shots ? `${pack.shots.length} shots` : null,
      ].filter(Boolean);
      setPackSummary(
        `Loaded "${pack.storyBible.story_title}" (${summaryParts.join(' · ')}).`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not parse that Episode Pack reply. Make sure you copied Gemini’s full JSON/Episode Pack response.',
      );
    }
  };

  const handleUploadReplyFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      processEpisodePackReply(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleOnlineGenerate = async () => {
    setIsGeneratingOnline(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setPackSummary(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track: targetHeroTitle || project.track,
          targetSeconds: format.runtimeSec,
          wpm: format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Direct API generation unavailable — switch to Gemini Bridge.');
      } else if (Array.isArray(data.heroes) && data.heroes.length > 0 && data.heroes[0].storyBible) {
        const idea = data.heroes[0];
        onApplyGeneratedHero(idea);
        setPackSummary(
          `Loaded "${idea.title}" (${idea.storyBible.characters.length} cast · ${idea.storyBible.locations.length} scenes) via Direct API.`,
        );
        playUiClick('confirm');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsGeneratingOnline(false);
    }
  };

  const handleFixAllIp = () => {
    if (ipIssues.length === 0) return;
    const byId = new Map(ipIssues.map((i) => [i.characterId, i]));
    const updated = storyBible.characters.map((c) => {
      const issue = byId.get(c.id);
      return issue ? { ...c, ...issue.suggestedRewrite } : c;
    });
    onUpdateStoryBible({ ...storyBible, characters: updated });
    playUiClick('confirm');
    setStatusMsg('Updated all cast descriptions to public-domain history.');
  };

  const updateCharacter = (index: number, patch: Partial<StoryBibleCharacter>) => {
    const next = storyBible.characters.map((c, i) => (i === index ? { ...c, ...patch } : c));
    onUpdateStoryBible({ ...storyBible, characters: next });
  };

  const addCharacter = () => {
    const idx = storyBible.characters.length + 1;
    playUiClick('soft');
    onUpdateStoryBible({
      ...storyBible,
      characters: [
        ...storyBible.characters,
        {
          id: `cast_${idx}`,
          name: `New Character ${idx}`,
          anatomy_or_species: 'historical human figure',
          canonical_traits: ['expressive eyes', 'period hairstyle'],
          headgear: 'none',
          attire: 'traditional period tunic',
          signature_prop: 'none',
          sources: [],
        },
      ],
    });
  };

  const removeCharacter = (index: number) => {
    if (storyBible.characters.length <= 1) return;
    playUiClick('soft');
    onUpdateStoryBible({
      ...storyBible,
      characters: storyBible.characters.filter((_, i) => i !== index),
    });
  };

  const updateLocation = (index: number, patch: Partial<StoryBibleLocation>) => {
    const next = storyBible.locations.map((loc, i) => (i === index ? { ...loc, ...patch } : loc));
    onUpdateStoryBible({ ...storyBible, locations: next });
  };

  const addLocation = () => {
    const idx = storyBible.locations.length + 1;
    playUiClick('soft');
    onUpdateStoryBible({
      ...storyBible,
      locations: [
        ...storyBible.locations,
        {
          id: `set_${idx}`,
          name: `Background Scene ${idx}`,
          lighting: 'day',
          sources: [],
          architecture_and_landmarks: 'Wide 16:9 sunlit historical architectural courtyard.',
        },
      ],
    });
  };

  const removeLocation = (index: number) => {
    if (storyBible.locations.length <= 1) return;
    playUiClick('soft');
    onUpdateStoryBible({
      ...storyBible,
      locations: storyBible.locations.filter((_, i) => i !== index),
    });
  };

  return (
    <section aria-labelledby="step2-blueprint-heading" className="space-y-6">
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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            Step 2 of 9 · Episode Pack
          </div>
          <h1
            id="step2-blueprint-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            Story Blueprint
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Copy the Episode Pack prompt to Gemini, then paste the reply below to generate your cast, starter scenes, and spoken narration script.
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
          <span>Next: Voice &amp; Music</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Unified Episode Pack Studio Card */}
      <div className="studio-card rounded-2xl overflow-hidden divide-y divide-slate-200/80 dark:divide-slate-800/80">
        {/* Quiet Active Hero Context Bar (single Change Hero action) */}
        <div className="px-5 py-3.5 bg-slate-50/75 dark:bg-slate-900/45 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 shrink-0">
              Hero
            </span>
            <span className="text-sm font-bold text-slate-950 dark:text-slate-50 truncate">
              {targetHeroTitle}
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 shrink-0">
            <span className="font-mono tabular-nums">
              {format.aspectRatio === 'dual' ? '16:9 + 9:16' : format.aspectRatio} · {format.runtimeSec}s · ~{estimatedWords}w
            </span>
            <span className="h-3.5 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onBackToHero();
              }}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3 h-3" aria-hidden="true" />
              Change Hero
            </button>
          </div>
        </div>

        {/* 01 · Generate in Gemini */}
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
                01
              </span>
              <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
                Generate Episode Pack in Gemini
              </h2>
            </div>
            <span className="text-[11.5px] text-slate-500 dark:text-slate-400">
              Builds Cast · Starter Scenes · Narration Script
            </span>
          </div>

          {workMode === 'offline' ? (
            <a
              href={buildGeminiLaunchUrl(episodePackPrompt)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleCopyEpisodePack}
              className="w-full inline-flex items-center justify-center gap-2.5 py-3.5 px-6 text-[15px] font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-md shadow-amber-600/20 hover:shadow-lg hover:shadow-amber-600/25 active:scale-[0.99] transition-all text-center cursor-pointer"
            >
              {copiedPack ? (
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {copiedPack
                  ? `Copied "${heroDisplayName}" Pack`
                  : `1. Copy "${heroDisplayName}" Episode Pack`}
              </span>
              <ExternalLink className="w-4 h-4 opacity-85 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <button
              type="button"
              onClick={handleOnlineGenerate}
              disabled={isGeneratingOnline}
              className="w-full inline-flex items-center justify-center gap-2.5 py-3.5 px-6 text-[15px] font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-md shadow-amber-600/20 active:scale-[0.99] transition-all disabled:opacity-50 cursor-pointer"
            >
              {isGeneratingOnline ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {isGeneratingOnline
                  ? `Generating "${heroDisplayName}" Episode Pack...`
                  : `1. Generate "${heroDisplayName}" Episode Pack via API`}
              </span>
            </button>
          )}
        </div>

        {/* 02 · Paste or Upload Gemini Reply */}
        <div className="p-5 sm:p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-400 dark:text-slate-500">
                02
              </span>
              <label
                htmlFor="blueprint-gemini-reply"
                className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50"
              >
                Paste or Upload Gemini Reply
              </label>
            </div>
            <button
              type="button"
              onClick={() => replyFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload .txt / .json
            </button>
          </div>

          <textarea
            ref={replyTextareaRef}
            id="blueprint-gemini-reply"
            rows={4}
            value={geminiReply}
            onChange={(e) => setGeminiReply(e.target.value)}
            placeholder={`Paste Gemini’s full "${heroDisplayName}" Episode Pack JSON reply here...`}
            className="w-full text-xs rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100 p-3.5 leading-relaxed placeholder:text-slate-400"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              Copy the full JSON code block from Gemini and click Paste &amp; Apply — or paste directly above.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="step2-paste-apply-btn"
                onClick={async () => {
                  playUiClick('soft');
                  try {
                    const text = await navigator.clipboard.readText();
                    if (!text.trim()) {
                      setErrorMsg('Clipboard is empty. Copy Gemini’s Episode Pack JSON first.');
                      replyTextareaRef.current?.focus();
                      return;
                    }
                    setGeminiReply(text);
                    processEpisodePackReply(text);
                  } catch {
                    setErrorMsg('Browser blocked clipboard read — click the box and press Ctrl+V (or Cmd+V).');
                    replyTextareaRef.current?.focus();
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-xl border border-amber-400/70 dark:border-amber-500/50 bg-amber-50/80 dark:bg-amber-500/10 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 dark:hover:bg-amber-500/20 whitespace-nowrap transition-colors cursor-pointer"
              >
                <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Paste &amp; Apply
              </button>
              <button
                type="button"
                onClick={() => processEpisodePackReply(geminiReply)}
                disabled={!geminiReply.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white disabled:bg-slate-200/90 disabled:text-slate-400 dark:disabled:bg-slate-800/90 dark:disabled:text-slate-500 disabled:cursor-not-allowed whitespace-nowrap transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                2. Load Episode Pack Into Studio
              </button>
            </div>
          </div>

          {packSummary && (
            <div className="p-4 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <p className="text-[13px] font-semibold text-emerald-900 dark:text-emerald-200">
                  {packSummary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playUiClick('step');
                  onNextStep();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Continue to Voice &amp; Music
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {statusMsg && !packSummary && (
            <p className="text-[13px] font-medium leading-relaxed text-emerald-700 dark:text-emerald-300">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-[13px] font-medium leading-relaxed text-rose-700 dark:text-rose-300">
              {errorMsg}
            </p>
          )}
        </div>
      </div>

      {/* Collapsible Episode Cast & Scenes Summary */}
      <div className="studio-card p-5 rounded-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50 truncate">
              {storyBible.story_title}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
              <span>{storyBible.characters.length} characters</span>
              <span aria-hidden="true">·</span>
              <span>{storyBible.locations.length} background scenes</span>
              <span aria-hidden="true">·</span>
              {ipIssues.length === 0 ? (
                <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  IP-Safe
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 inline-flex items-center gap-1 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  {ipIssues.length} trademark term flagged
                </span>
              )}
              {!currentPresetExists && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Custom Episode</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {ipIssues.length > 0 && (
              <button
                type="button"
                onClick={handleFixAllIp}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 whitespace-nowrap cursor-pointer"
              >
                Auto-Fix IP Terms
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                setShowCastEditor((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap transition-colors cursor-pointer"
            >
              {showCastEditor ? 'Hide Details' : 'Edit Cast & Scenes'}
              {showCastEditor ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
            {storyBible.characters.length > 0 && storyBible.locations.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  playUiClick('step');
                  onNextStep();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 whitespace-nowrap transition-colors cursor-pointer"
              >
                Continue to Voice
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {showCastEditor && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-5">
            <div>
              <label
                htmlFor="episode-title-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Episode Title
              </label>
              <input
                id="episode-title-input"
                type="text"
                value={storyBible.story_title}
                onChange={(e) =>
                  onUpdateStoryBible({ ...storyBible, story_title: e.target.value })
                }
                className="w-full text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Cast Characters ({storyBible.characters.length})
                </h2>
                <button
                  type="button"
                  onClick={addCharacter}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Character
                </button>
              </div>
              {storyBible.characters.map((char, idx) => {
                const chroma = analyzeSmartChroma(char);
                return (
                  <div
                    key={`${char.id}-${idx}`}
                    className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        aria-label={`Character ${idx + 1} name`}
                        value={char.name}
                        onChange={(e) => updateCharacter(idx, { name: e.target.value })}
                        className="text-xs font-semibold bg-transparent border-b border-transparent focus:border-amber-500 text-slate-900 dark:text-slate-100 outline-none"
                      />
                      <div className="flex items-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                        <span
                          className={
                            chroma.effective === 'magenta'
                              ? 'text-fuchsia-600 dark:text-fuchsia-400 font-medium'
                              : 'text-emerald-600 dark:text-emerald-400 font-medium'
                          }
                        >
                          {chroma.effective === 'magenta' ? 'Magenta' : 'Green'}
                        </span>
                        {studioMode === 'advanced' && (
                          <select
                            aria-label={`Chroma override for ${char.name}`}
                            value={char.chroma_override || 'auto'}
                            onChange={(e) =>
                              updateCharacter(idx, {
                                chroma_override:
                                  e.target.value === 'auto'
                                    ? undefined
                                    : (e.target.value as ChromaKeyColor),
                              })
                            }
                            className="text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5"
                          >
                            <option value="auto">Auto</option>
                            <option value="green">Green</option>
                            <option value="magenta">Magenta</option>
                          </select>
                        )}
                        {storyBible.characters.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeCharacter(idx)}
                            aria-label={`Remove ${char.name}`}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        aria-label={`Attire for ${char.name}`}
                        value={char.attire}
                        onChange={(e) => updateCharacter(idx, { attire: e.target.value })}
                        placeholder="Attire..."
                        className="text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        aria-label={`Signature prop for ${char.name}`}
                        value={char.signature_prop}
                        onChange={(e) => updateCharacter(idx, { signature_prop: e.target.value })}
                        placeholder="Signature prop..."
                        className="text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        aria-label={`Expression or emotion for ${char.name}`}
                        value={char.expression || char.emotion || ''}
                        onChange={(e) => updateCharacter(idx, { expression: e.target.value })}
                        placeholder="Expression / emotion (e.g. fierce battle cry)..."
                        className="text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        aria-label={`Action pose for ${char.name}`}
                        value={char.action_pose || ''}
                        onChange={(e) => updateCharacter(idx, { action_pose: e.target.value })}
                        placeholder="Action pose (e.g. pointing forward)..."
                        className="text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  16:9 Background Scenes ({storyBible.locations.length})
                </h2>
                <button
                  type="button"
                  onClick={addLocation}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Scene
                </button>
              </div>
              {storyBible.locations.map((loc, idx) => (
                <div
                  key={`${loc.id}-${idx}`}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      aria-label={`Scene ${idx + 1} name`}
                      value={loc.name}
                      onChange={(e) => updateLocation(idx, { name: e.target.value })}
                      className="text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 outline-none flex-1"
                    />
                    <select
                      aria-label={`Lighting for ${loc.name}`}
                      value={loc.lighting}
                      onChange={(e) =>
                        updateLocation(idx, {
                          lighting: e.target.value === 'night' ? 'night' : 'day',
                        })
                      }
                      className="text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-slate-700 dark:text-slate-200"
                    >
                      <option value="day">Daylight</option>
                      <option value="night">Twilight</option>
                    </select>
                    {storyBible.locations.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeLocation(idx)}
                        aria-label={`Remove ${loc.name}`}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    aria-label={`Description for ${loc.name}`}
                    value={loc.architecture_and_landmarks}
                    onChange={(e) =>
                      updateLocation(idx, { architecture_and_landmarks: e.target.value })
                    }
                    className="w-full text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Pro Engineering Overrides (Pro Mode only) */}
      {studioMode === 'advanced' && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Pro Render & Pacing Overrides
            </h2>
            <select
              aria-label="Production engine"
              value={format.engine}
              onChange={(e) => onChangeFormat({ engine: e.target.value as ProductionEngine })}
              className="text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
            >
              <option value="chibi_v43_rgba">Chibi v4.3 Full RGBA</option>
              <option value="procedural_fallback">Procedural Fallback</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="wpm-slider" className="text-slate-600 dark:text-slate-300">
                  Speaking Rate
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {format.wpm} WPM
                </span>
              </div>
              <input
                id="wpm-slider"
                type="range"
                min={110}
                max={180}
                value={format.wpm}
                onChange={(e) => onChangeFormat({ wpm: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="vignette-slider" className="text-slate-600 dark:text-slate-300">
                  Vignette Depth
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {Math.round(project.storyboard.meta.vignette * 100)}%
                </span>
              </div>
              <input
                id="vignette-slider"
                type="range"
                min={0}
                max={0.4}
                step={0.02}
                value={project.storyboard.meta.vignette}
                onChange={(e) => onChangeMeta({ vignette: Number(e.target.value) })}
                className="w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs mb-1">
                <label htmlFor="crf-slider" className="text-slate-600 dark:text-slate-300">
                  Shorts Quality (CRF)
                </label>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  CRF {format.shortCrf}
                </span>
              </div>
              <input
                id="crf-slider"
                type="range"
                min={18}
                max={26}
                value={format.shortCrf}
                onChange={(e) => onChangeFormat({ shortCrf: Number(e.target.value) })}
                className="w-full"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
