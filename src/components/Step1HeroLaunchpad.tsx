import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AspectRatioMode,
  ChibiProject,
  ChromaKeyColor,
  FormatSettings,
  HeroTrack,
  ProductionEngine,
  RuntimePreset,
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
  buildOnePromptHeroScout,
  buildStarterStoryBibleFromIdea,
  extractHeroDisplayName,
  parseEpisodePackResponse,
  parseHeroIdeaSuggestions,
  type HeroIdeaSuggestion,
  type ParsedEpisodePack,
} from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step1HeroLaunchpadProps {
  project: ChibiProject;
  studioMode: StudioMode;
  workMode: WorkMode;
  onChangeFormat: (patch: Partial<FormatSettings>) => void;
  onChangeMeta: (patch: Partial<ChibiProject['storyboard']['meta']>) => void;
  onLoadTrackPreset: (track: HeroTrack, presetIndex: number) => void;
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
  onNextStep: () => void;
}

const QUICK_STARTS: Array<{
  label: string;
  track: HeroTrack;
  presetIndex: number;
}> = [
  { label: 'Hercules', track: 'greek_myth', presetIndex: 0 },
  { label: 'Guan Yu', track: 'three_kingdoms', presetIndex: 0 },
  { label: 'Miyamoto Musashi', track: 'samurai_japan', presetIndex: 0 },
  { label: 'Nikola Tesla', track: 'inventors', presetIndex: 0 },
];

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
  studioMode,
  workMode,
  onChangeFormat,
  onChangeMeta,
  onLoadTrackPreset,
  onUpdateStoryBible,
  onApplyGeneratedHero,
  onNextStep,
}: Step1HeroLaunchpadProps) {
  const [customHero, setCustomHero] = useState('');
  const [geminiReply, setGeminiReply] = useState('');
  const [showReplyBox, setShowReplyBox] = useState(false);
  const [suggestedIdeas, setSuggestedIdeas] = useState<HeroIdeaSuggestion[]>([]);
  const [selectedIdeaTitle, setSelectedIdeaTitle] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isScoutingOnline, setIsScoutingOnline] = useState(false);
  const [showCastEditor, setShowCastEditor] = useState(studioMode === 'advanced');

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const replyFileInputRef = useRef<HTMLInputElement | null>(null);

  const { storyBible, format } = project;

  const ipIssues = useMemo(
    () => auditIpSafeCharacters(storyBible.characters),
    [storyBible.characters],
  );

  const onePromptScoutText = useMemo(() => buildOnePromptHeroScout(), []);

  const activePromptText = useMemo(() => {
    const heroName = selectedIdeaTitle || customHero.trim();
    if (heroName) {
      return buildHeroBridgePrompt('Myth & History', format.runtimeSec, format.wpm, heroName);
    }
    return onePromptScoutText;
  }, [selectedIdeaTitle, customHero, format.runtimeSec, format.wpm, onePromptScoutText]);

  const primaryButtonLabel = selectedIdeaTitle
    ? `1. Copy "${extractHeroDisplayName(selectedIdeaTitle)}" Episode Pack & Open Gemini`
    : customHero.trim()
      ? `1. Copy "${customHero.trim()}" Episode Pack & Open Gemini`
      : '1. Copy Hero Prompt & Open Gemini';

  const copyPrompt = (key: string, text: string, feedback: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setStatusMsg(feedback);
    setErrorMsg(null);
    setShowReplyBox(true);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2400);
  };

  const processReplyText = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setErrorMsg('Paste or upload Gemini’s reply first.');
      return;
    }

    // 1. Try full All-in-One Episode Pack JSON (Cast + Scenes + VO Script + Storyboard + Music)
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
      setSuggestedIdeas([]);
      setSelectedIdeaTitle(null);
      setShowReplyBox(false);
      const summaryParts = [
        `${pack.storyBible.characters.length} cast`,
        `${pack.storyBible.locations.length} scenes`,
        pack.segments ? `${pack.segments.length} VO beats` : null,
        pack.shots ? `${pack.shots.length} shots` : null,
      ].filter(Boolean);
      setStatusMsg(
        `Loaded "${pack.storyBible.story_title}" (${summaryParts.join(' · ')}). Ready for Step 2: Art & Scenes!`,
      );
      playUiClick('confirm');
      return;
    } catch {
      // Fall through to idea list parser
    }

    // 2. Try numbered hero suggestions list
    const ideas = parseHeroIdeaSuggestions(trimmed);
    if (ideas.length > 0) {
      setSuggestedIdeas(ideas);
      setGeminiReply('');
      setStatusMsg(
        `Found ${ideas.length} hero ideas from Gemini! Click any card below to load it, then click Button 1 to generate its full Cast, Scenes, VO Script & Storyboard in one go.`,
      );
      playUiClick('confirm');
      return;
    }

    setErrorMsg(
      'Could not read that reply yet. Paste either Gemini’s numbered hero list or its Episode Pack JSON reply.',
    );
  };

  const handleUploadReplyFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      processReplyText(content);
    };
    reader.readAsText(file);
  };

  const handleOnlineScout = async () => {
    setIsScoutingOnline(true);
    setErrorMsg(null);
    setStatusMsg(null);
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
        setStatusMsg(`Loaded "${data.ideas[0].title}" via Direct API.`);
        playUiClick('confirm');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIsScoutingOnline(false);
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

  const estimatedWords = Math.round((format.runtimeSec / 60) * format.wpm);
  const currentPresetExists = CURATED_HERO_TRACKS.some((t) =>
    t.presets.some((p) => p.title === storyBible.story_title),
  );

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step1-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
          >
            1. Pick Your Hero
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Two clicks: open Gemini with our 1-prompt Hero Scout, then paste or upload Gemini’s reply.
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
          Next: Background Scenes
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Compact Single-Row Format & Length Bar (at top so length/format are set before copying prompt) */}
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

      {/* THE 2-BUTTON HERO BRIDGE CARD */}
      <div className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-5">
        {/* Main 2-Button Pair */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {workMode === 'offline' ? (
            <a
              href={buildGeminiLaunchUrl(activePromptText)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                copyPrompt(
                  'primary-hero',
                  activePromptText,
                  selectedIdeaTitle || customHero.trim()
                    ? `Copied Cast & Scenes prompt for "${selectedIdeaTitle || customHero.trim()}" & opened Gemini! Paste Gemini’s reply below.`
                    : 'Copied 1-Prompt Hero Scout & opened Gemini! Paste Gemini’s 20 hero suggestions below.',
                )
              }
              className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
            >
              {copiedKey === 'primary-hero' ? (
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {copiedKey === 'primary-hero' ? 'Prompt Copied · Opening Gemini' : primaryButtonLabel}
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
            2. Paste / Upload Gemini Reply
          </button>
        </div>

        {/* Optional Custom Hero Input (quiet, single line) */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            aria-label="Optional custom hero name"
            value={customHero}
            onChange={(e) => {
              setCustomHero(e.target.value);
              setSelectedIdeaTitle(null);
            }}
            placeholder="Optional: already have a hero in mind? Type e.g. Sun Wukong, Cleopatra..."
            className="flex-1 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-2"
          />
          {customHero.trim() && (
            <button
              type="button"
              onClick={() => setCustomHero('')}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1 cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>

        {/* Interactive Clickable Hero Idea Cards (when Gemini's 20 ideas are imported) */}
        {suggestedIdeas.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Click any hero ({suggestedIdeas.length} from Gemini) to load it now:
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
              {suggestedIdeas.map((idea) => {
                const isSelected = selectedIdeaTitle === idea.title;
                return (
                  <button
                    key={`${idea.index}-${idea.title}`}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      setSelectedIdeaTitle(idea.title);
                      setCustomHero('');
                      setErrorMsg(null);

                      const heroName = extractHeroDisplayName(idea.title);
                      // 1. If this hero matches a rich curated preset, load that full preset immediately!
                      let matchedPreset = false;
                      for (const track of CURATED_HERO_TRACKS) {
                        const presetIdx = track.presets.findIndex((p) =>
                          p.title.toLowerCase().includes(heroName.toLowerCase()),
                        );
                        if (presetIdx !== -1) {
                          onLoadTrackPreset(track.id, presetIdx);
                          matchedPreset = true;
                          break;
                        }
                      }

                      // 2. Otherwise build & apply an instant starter Story Bible for this hero!
                      if (!matchedPreset) {
                        const starterBible = buildStarterStoryBibleFromIdea(idea);
                        onApplyGeneratedHero({
                          title: starterBible.story_title,
                          premise:
                            idea.hook ||
                            `What if you were born as ${heroName}? Live starter cast & 4 scenes ready.`,
                          storyBible: starterBible,
                        });
                      }

                      setStatusMsg(
                        `Loaded "${idea.title}" onto your Live Stage! Click Button 1 to get full researched cast & scenes from Gemini, or jump straight to Step 2: Scenes.`,
                      );
                    }}
                    className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-amber-600 dark:text-amber-400 mr-1.5">
                          {idea.index}.
                        </span>
                        {idea.title}
                      </div>
                      {isSelected && (
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          Loaded
                        </span>
                      )}
                    </div>
                    {idea.hook && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                        {idea.hook}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Reply Paste / Upload Zone (expands cleanly when Button 1 or 2 is clicked) */}
        {showReplyBox && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gemini-hero-reply"
                className="text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                Paste Gemini’s Reply (or upload a .txt / .json file)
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
                rows={3}
                value={geminiReply}
                onChange={(e) => setGeminiReply(e.target.value)}
                placeholder="Paste Gemini’s numbered hero list OR full cast reply here..."
                className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2.5"
              />
              <button
                type="button"
                onClick={() => processReplyText(geminiReply)}
                disabled={!geminiReply.trim()}
                className="px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap shrink-0 self-start cursor-pointer"
              >
                Import Reply
              </button>
            </div>
          </div>
        )}

        {statusMsg && (
          <p className="text-base font-medium leading-relaxed text-emerald-700 dark:text-emerald-300">
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p className="text-base font-medium leading-relaxed text-red-700 dark:text-red-300">
            {errorMsg}
          </p>
        )}

        {/* Quiet Sample Episode Switcher */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Or test with a sample episode:
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {QUICK_STARTS.map((item) => {
              const isLoaded = storyBible.story_title
                .toLowerCase()
                .includes(item.label.toLowerCase());
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    playUiClick('confirm');
                    onLoadTrackPreset(item.track, item.presetIndex);
                    setSuggestedIdeas([]);
                    setSelectedIdeaTitle(null);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    isLoaded
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Collapsible Episode Cast & Scenes Summary */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
              {storyBible.story_title}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
              <span>{storyBible.characters.length} characters</span>
              <span aria-hidden="true">·</span>
              <span>{storyBible.locations.length} background scenes</span>
              <span aria-hidden="true">·</span>
              {ipIssues.length === 0 ? (
                <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  IP-Safe
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 inline-flex items-center gap-1">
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
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
            >
              {showCastEditor ? 'Hide Details' : 'Edit Cast & Scenes'}
              {showCastEditor ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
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
                        className="text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        aria-label={`Signature prop for ${char.name}`}
                        value={char.signature_prop}
                        onChange={(e) => updateCharacter(idx, { signature_prop: e.target.value })}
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
