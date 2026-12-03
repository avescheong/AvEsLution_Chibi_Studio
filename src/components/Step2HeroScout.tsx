import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type {
  ChibiProject,
  ChromaKeyColor,
  HeroTrack,
  StoryBible,
  StoryBibleCharacter,
  StoryBibleLocation,
  StudioMode,
  WorkMode,
} from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import {
  analyzeSmartChroma,
  auditIpSafeCharacters,
  compileScoutPrompts,
} from '../utils/chromaGuard';
import { buildHeroBridgePrompt, parseHeroBridgeResponse } from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step2HeroScoutProps {
  project: ChibiProject;
  studioMode: StudioMode;
  workMode: WorkMode;
  onChangeTrack: (track: HeroTrack) => void;
  onLoadTrackPreset: (track: HeroTrack, presetIndex: number) => void;
  onUpdateStoryBible: (bible: StoryBible) => void;
  onApplyGeneratedHero: (hero: {
    title: string;
    premise: string;
    storyBible: StoryBible;
  }) => void;
  onNextStep: () => void;
}

export function Step2HeroScout({
  project,
  studioMode,
  workMode,
  onChangeTrack,
  onLoadTrackPreset,
  onUpdateStoryBible,
  onApplyGeneratedHero,
  onNextStep,
}: Step2HeroScoutProps) {
  const [isScouting, setIsScouting] = useState(false);
  const [scoutError, setScoutError] = useState<string | null>(null);
  const [generatedIdeas, setGeneratedIdeas] = useState<
    Array<{ title: string; premise: string; storyBible: StoryBible }>
  >([]);
  const [customHeroQuery, setCustomHeroQuery] = useState('');
  const [offlinePaste, setOfflinePaste] = useState('');
  const [bridgeImportedMsg, setBridgeImportedMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showPrompts, setShowPrompts] = useState(false);

  const { storyBible } = project;
  const activeTrackInfo =
    CURATED_HERO_TRACKS.find((t) => t.id === project.track) || CURATED_HERO_TRACKS[0];

  const ipIssues = useMemo(
    () => auditIpSafeCharacters(storyBible.characters),
    [storyBible.characters],
  );

  const scoutBundle = useMemo(() => compileScoutPrompts(storyBible), [storyBible]);

  const offlinePromptTemplate = useMemo(
    () =>
      buildHeroBridgePrompt(
        activeTrackInfo.label,
        project.format.runtimeSec,
        project.format.wpm,
        customHeroQuery,
      ),
    [activeTrackInfo.label, project.format.runtimeSec, project.format.wpm, customHeroQuery],
  );

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleOnlineScout = async () => {
    setIsScouting(true);
    setScoutError(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/topics', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track: project.track,
          targetSeconds: project.format.runtimeSec,
          wpm: project.format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScoutError(data.error || 'Could not generate heroes online.');
      } else if (Array.isArray(data.heroes) && data.heroes.length > 0) {
        setGeneratedIdeas(data.heroes);
        playUiClick('confirm');
      } else {
        setScoutError('No hero story bibles returned.');
      }
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Network error calling /api/topics.');
    } finally {
      setIsScouting(false);
    }
  };

  const handleImportOfflineJson = () => {
    setScoutError(null);
    setBridgeImportedMsg(null);
    try {
      const bible = parseHeroBridgeResponse(offlinePaste);
      onUpdateStoryBible(bible);
      setOfflinePaste('');
      setBridgeImportedMsg(
        `Imported "${bible.story_title}" (${bible.characters.length} cast · ${bible.locations.length} sets) from Gemini App.`,
      );
      playUiClick('confirm');
    } catch (err) {
      setScoutError(err instanceof Error ? err.message : 'Invalid Gemini App JSON reply.');
    }
  };

  const updateChar = (index: number, patch: Partial<StoryBibleCharacter>) => {
    const next = storyBible.characters.map((c, i) => (i === index ? { ...c, ...patch } : c));
    onUpdateStoryBible({ ...storyBible, characters: next });
  };

  const addCharacter = () => {
    playUiClick('soft');
    const num = storyBible.characters.length + 1;
    const nextChar: StoryBibleCharacter = {
      id: `hero_cast_${num}`,
      name: `Historical Figure ${num}`,
      anatomy_or_species: 'historical human figure, 2D editorial chibi',
      canonical_traits: ['determined expression', 'crisp dark-ink outlines'],
      headgear: 'none',
      attire: 'period-authentic woven tunic and leather sandals',
      signature_prop: 'ancient bronze scroll case',
      sources: [],
    };
    onUpdateStoryBible({
      ...storyBible,
      characters: [...storyBible.characters, nextChar],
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
    const next = storyBible.locations.map((loc, i) =>
      i === index ? { ...loc, ...patch } : loc,
    );
    onUpdateStoryBible({ ...storyBible, locations: next });
  };

  const addLocation = () => {
    playUiClick('soft');
    const num = storyBible.locations.length + 1;
    const nextLoc: StoryBibleLocation = {
      id: `set_location_${num}`,
      name: `Historical Stage ${num}`,
      lighting: 'day',
      sources: [],
      architecture_and_landmarks:
        'Detailed ancient stone courtyard with warm directional sunlight and architectural depth',
    };
    onUpdateStoryBible({
      ...storyBible,
      locations: [...storyBible.locations, nextLoc],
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

  const applyIpRewrite = (charId: string) => {
    const issue = ipIssues.find((i) => i.characterId === charId);
    if (!issue) return;
    playUiClick('confirm');
    onUpdateStoryBible({
      ...storyBible,
      characters: storyBible.characters.map((c) =>
        c.id === charId
          ? {
              ...c,
              name: issue.suggestedRewrite.name,
              anatomy_or_species: issue.suggestedRewrite.anatomy_or_species,
              attire: issue.suggestedRewrite.attire,
              signature_prop: issue.suggestedRewrite.signature_prop,
            }
          : c,
      ),
    });
  };

  return (
    <section aria-labelledby="step2-heading" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step2-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
          >
            2. Hero Scout & Story Bible
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Scout mythological or historical subjects, lock Smart Chroma Green/Magenta keys, and pass the IP-Safe Guard.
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
          Continue to Cast QA
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Curated 5 Myth & History Tracks */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Curated Myth & History Tracks
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {activeTrackInfo.era}
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Hero Tracks"
          className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
        >
          {CURATED_HERO_TRACKS.map((track) => {
            const active = project.track === track.id;
            return (
              <button
                key={track.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  playUiClick('soft');
                  onChangeTrack(track.id);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 shadow-xs font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {track.label}
              </button>
            );
          })}
        </div>

        {/* Presets + Online/Offline Autonomous Generator */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-400">
              {activeTrackInfo.description}
            </div>
            {workMode === 'online' ? (
              <button
                type="button"
                disabled={isScouting}
                onClick={handleOnlineScout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isScouting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {isScouting ? 'Scouting with Gemini...' : 'Scout New Heroes (Gemini)'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => copyText('offline-scout-prompt', offlinePromptTemplate)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedId === 'offline-scout-prompt' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copiedId === 'offline-scout-prompt'
                  ? 'Prompt Copied'
                  : 'Copy Offline Scout Prompt'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {activeTrackInfo.presets.map((preset, idx) => (
              <button
                key={preset.title}
                type="button"
                onClick={() => {
                  playUiClick('confirm');
                  onLoadTrackPreset(activeTrackInfo.id, idx);
                }}
                className="text-left px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 hover:border-amber-500 transition-colors cursor-pointer"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Load Preset: {preset.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 max-w-sm truncate">
                  {preset.premise}
                </div>
              </button>
            ))}
          </div>

          {scoutError && (
            <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {scoutError}
            </div>
          )}

          {generatedIdeas.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              {generatedIdeas.map((idea, idx) => (
                <button
                  key={`${idea.title}-${idx}`}
                  type="button"
                  onClick={() => {
                    playUiClick('confirm');
                    onApplyGeneratedHero(idea);
                    setGeneratedIdeas([]);
                  }}
                  className="text-left p-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/20 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-50">
                    {idea.title}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                    {idea.premise}
                  </p>
                  <div className="text-[11px] font-medium text-amber-700 dark:text-amber-400 mt-1.5">
                    Apply Story Bible ({idea.storyBible.characters.length} cast ·{' '}
                    {idea.storyBible.locations.length} sets)
                  </div>
                </button>
              ))}
            </div>
          )}

          {workMode === 'offline' && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Gemini App Bridge Relay (No API Key · Skill Pack Sealed)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  1. Copy Brief → 2. Run in Gemini App → 3. Paste Reply
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  aria-label="Custom hero or historical figure"
                  type="text"
                  value={customHeroQuery}
                  onChange={(e) => setCustomHeroQuery(e.target.value)}
                  placeholder="Optional custom hero (e.g. Sun Wukong, Cleopatra, Nikola Tesla)..."
                  className="flex-1 min-w-[220px] text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-3 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => copyText('offline-scout-prompt', offlinePromptTemplate)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedId === 'offline-scout-prompt' ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedId === 'offline-scout-prompt'
                    ? 'Copied Bridge Prompt'
                    : 'Copy Gemini Bridge Prompt'}
                </button>
              </div>

              <label
                htmlFor="offline-bible-json"
                className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
              >
                Paste Gemini App JSON reply (markdown code fences are stripped automatically)
              </label>
              <div className="flex gap-2">
                <textarea
                  id="offline-bible-json"
                  rows={2}
                  value={offlinePaste}
                  onChange={(e) => setOfflinePaste(e.target.value)}
                  placeholder='Paste Gemini App response here (```json { "story_title": "...", "characters": [...], "locations": [...] } ```)'
                  className="flex-1 font-mono text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2"
                />
                <button
                  type="button"
                  onClick={handleImportOfflineJson}
                  disabled={!offlinePaste.trim()}
                  className="px-3 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap shrink-0 self-start cursor-pointer"
                >
                  Import Reply
                </button>
              </div>

              {bridgeImportedMsg && (
                <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {bridgeImportedMsg}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* IP-Safe Mythological Prompt Guard Banner */}
      {ipIssues.length > 0 ? (
        <div
          role="alert"
          className="p-4 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/80 dark:bg-amber-950/30 space-y-2.5"
        >
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-300 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            IP-Safe Prompt Guard: {ipIssues.length} studio-trademarked phrase
            {ipIssues.length > 1 ? 's' : ''} detected
          </div>
          <div className="space-y-2">
            {ipIssues.map((issue) => (
              <div
                key={issue.characterId}
                className="flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950 dark:text-amber-100 pt-2 border-t border-amber-200/80 dark:border-amber-800/60"
              >
                <div className="max-w-xl">
                  <span className="font-semibold">“{issue.matchedTerm}”</span> in{' '}
                  <span className="font-mono">{issue.characterId}</span> — {issue.reason}
                </div>
                <button
                  type="button"
                  onClick={() => applyIpRewrite(issue.characterId)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Apply Neutral Historical Rewrite
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/20 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          IP-Safe Prompt Guard Passed — All {storyBible.characters.length} characters use neutral public-domain visual DNA.
        </div>
      )}

      {/* Episode Title */}
      <div>
        <label
          htmlFor="story-bible-title"
          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
        >
          Episode Story Title
        </label>
        <input
          id="story-bible-title"
          type="text"
          value={storyBible.story_title}
          onChange={(e) =>
            onUpdateStoryBible({ ...storyBible, story_title: e.target.value })
          }
          className="w-full text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 px-3.5 py-2"
        />
      </div>

      {/* Character Roster & Live Smart Chroma Badges */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Cast Visual DNA ({storyBible.characters.length} characters)
          </h2>
          <button
            type="button"
            onClick={addCharacter}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Character
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/50 overflow-hidden">
          {storyBible.characters.map((char, idx) => {
            const chroma = analyzeSmartChroma(char);
            const isMagenta = chroma.effective === 'magenta';
            return (
              <div key={`${char.id}-${idx}`} className="p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {char.id}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                      {char.name}
                    </span>
                  </div>

                  {/* Live Smart Chroma Indicator + Manual Override */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      data-testid={`chroma-badge-${char.id}`}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-semibold border ${
                        isMagenta
                          ? 'bg-fuchsia-50 dark:bg-fuchsia-950/40 text-fuchsia-800 dark:text-fuchsia-300 border-fuchsia-300 dark:border-fuchsia-800'
                          : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-xs border border-black/20"
                        style={{ backgroundColor: chroma.hex }}
                      />
                      {isMagenta ? 'Magenta #FF00FF' : 'Green #00FF00'}
                    </div>

                    <label className="sr-only" htmlFor={`chroma-override-${char.id}`}>
                      Chroma key override for {char.name}
                    </label>
                    <select
                      id={`chroma-override-${char.id}`}
                      value={char.chroma_override || 'auto'}
                      onChange={(e) =>
                        updateChar(idx, {
                          chroma_override: e.target.value as 'auto' | ChromaKeyColor,
                        })
                      }
                      className="text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 px-2 py-1"
                    >
                      <option value="auto">Smart Auto ({chroma.recommended})</option>
                      <option value="green">Force Green</option>
                      <option value="magenta">Force Magenta</option>
                    </select>

                    {storyBible.characters.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeCharacter(idx)}
                        aria-label={`Remove ${char.name}`}
                        className="p-1.5 rounded-md text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {chroma.matchedKeywords.length > 0 && (
                  <p className="text-[11px] text-fuchsia-700 dark:text-fuchsia-300">
                    Smart Chroma auto-switched to Magenta because{' '}
                    <span className="font-mono">{chroma.matchedFields.join(', ')}</span> matched:{' '}
                    <span className="font-semibold">{chroma.matchedKeywords.join(', ')}</span>
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor={`char-name-${idx}`}
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Display Name
                    </label>
                    <input
                      id={`char-name-${idx}`}
                      type="text"
                      value={char.name}
                      onChange={(e) => updateChar(idx, { name: e.target.value })}
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`char-anatomy-${idx}`}
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Anatomy / Species
                    </label>
                    <input
                      id={`char-anatomy-${idx}`}
                      type="text"
                      value={char.anatomy_or_species}
                      onChange={(e) =>
                        updateChar(idx, { anatomy_or_species: e.target.value })
                      }
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`char-attire-${idx}`}
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Attire (scanned by Smart Chroma)
                    </label>
                    <input
                      id={`char-attire-${idx}`}
                      type="text"
                      value={char.attire}
                      onChange={(e) => updateChar(idx, { attire: e.target.value })}
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`char-prop-${idx}`}
                      className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Signature Prop (scanned by Smart Chroma)
                    </label>
                    <input
                      id={`char-prop-${idx}`}
                      type="text"
                      value={char.signature_prop}
                      onChange={(e) => updateChar(idx, { signature_prop: e.target.value })}
                      className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                    />
                  </div>
                  {studioMode === 'advanced' && (
                    <>
                      <div>
                        <label
                          htmlFor={`char-headgear-${idx}`}
                          className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                        >
                          Headgear
                        </label>
                        <input
                          id={`char-headgear-${idx}`}
                          type="text"
                          value={char.headgear}
                          onChange={(e) => updateChar(idx, { headgear: e.target.value })}
                          className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`char-traits-${idx}`}
                          className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
                        >
                          Canonical Traits (comma-separated)
                        </label>
                        <input
                          id={`char-traits-${idx}`}
                          type="text"
                          value={char.canonical_traits.join(', ')}
                          onChange={(e) =>
                            updateChar(idx, {
                              canonical_traits: e.target.value
                                .split(',')
                                .map((t) => t.trim())
                                .filter(Boolean),
                            })
                          }
                          className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Historical Sets / Locations Editor */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            16:9 Documentary Sets ({storyBible.locations.length} locations)
          </h2>
          <button
            type="button"
            onClick={addLocation}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Location
          </button>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900/50 overflow-hidden">
          {storyBible.locations.map((loc, idx) => (
            <div key={`${loc.id}-${idx}`} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <input
                    aria-label={`Location ${idx + 1} name`}
                    type="text"
                    value={loc.name}
                    onChange={(e) => updateLocation(idx, { name: e.target.value })}
                    className="font-display text-sm font-bold bg-transparent text-slate-900 dark:text-slate-50 focus:outline-none border-b border-transparent focus:border-amber-500"
                  />
                  <span className="font-mono text-xs text-slate-400">({loc.id})</span>
                </div>

                <div className="flex items-center gap-2">
                  <div
                    role="group"
                    aria-label={`Lighting for ${loc.name}`}
                    className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-800"
                  >
                    {(['day', 'night'] as const).map((light) => (
                      <button
                        key={light}
                        type="button"
                        onClick={() => updateLocation(idx, { lighting: light })}
                        className={`px-2 py-0.5 text-xs font-medium rounded-xs capitalize cursor-pointer ${
                          loc.lighting === light
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {light}
                      </button>
                    ))}
                  </div>
                  {storyBible.locations.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeLocation(idx)}
                      aria-label={`Remove location ${loc.name}`}
                      className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <textarea
                aria-label={`Architecture and landmarks for ${loc.name}`}
                rows={2}
                value={loc.architecture_and_landmarks}
                onChange={(e) =>
                  updateLocation(idx, { architecture_and_landmarks: e.target.value })
                }
                className="w-full text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 p-2.5"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Compiled v4.3 Scout Image Prompts */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowPrompts((v) => !v)}
          aria-expanded={showPrompts}
          className="w-full px-4 py-3 text-left flex items-center justify-between text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          <span>
            Compiled v4.3 Scout Prompts ({Object.keys(scoutBundle.character_prompts).length} cast ·{' '}
            {Object.keys(scoutBundle.set_prompts).length} sets)
          </span>
          <span className="text-amber-700 dark:text-amber-400">
            {showPrompts ? 'Hide' : 'Inspect & Copy'}
          </span>
        </button>

        {showPrompts && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 max-h-72 overflow-y-auto">
            {Object.entries(scoutBundle.character_prompts).map(([id, prompt]) => (
              <div
                key={id}
                className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {id} · {scoutBundle.character_chroma[id].hex}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {prompt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(id, prompt)}
                  className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                  aria-label={`Copy prompt for ${id}`}
                >
                  {copiedId === id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
