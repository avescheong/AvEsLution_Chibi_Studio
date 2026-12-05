import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Loader2, Play, Sparkles } from 'lucide-react';
import type { ChibiProject, HeroTrack } from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import { extractHeroDisplayName, type HeroIdeaSuggestion } from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface HeroSelectionPanelProps {
  project: ChibiProject;
  suggestedIdeas: HeroIdeaSuggestion[];
  selectedIdeaTitle: string | null;
  hasExplicitSelection: boolean;
  loadingSampleId?: 'cleopatra' | 'wukong' | null;
  onSelectIdea: (idea: HeroIdeaSuggestion) => void;
  onSelectPreset: (track: HeroTrack, presetIndex: number) => void;
  onOpenCleopatraSample: () => void;
  onOpenSunWukongSample: () => void;
  onProceedToBlueprint: () => void;
}

export function HeroSelectionPanel({
  project,
  suggestedIdeas,
  selectedIdeaTitle,
  hasExplicitSelection,
  loadingSampleId = null,
  onSelectIdea,
  onSelectPreset,
  onOpenCleopatraSample,
  onOpenSunWukongSample,
  onProceedToBlueprint,
}: HeroSelectionPanelProps) {
  const [activeSourceTab, setActiveSourceTab] = useState<'gemini' | 'curated'>(
    suggestedIdeas.length > 0 ? 'gemini' : 'curated',
  );

  useEffect(() => {
    if (suggestedIdeas.length > 0) {
      setActiveSourceTab('gemini');
    } else {
      setActiveSourceTab('curated');
    }
  }, [suggestedIdeas.length]);

  const curatedItems = useMemo(() => {
    const list: Array<{
      index: number;
      trackId: HeroTrack;
      trackLabel: string;
      presetIndex: number;
      title: string;
      premise: string;
    }> = [];
    let counter = 1;
    for (const track of CURATED_HERO_TRACKS) {
      track.presets.forEach((preset, presetIndex) => {
        list.push({
          index: counter++,
          trackId: track.id,
          trackLabel: track.label,
          presetIndex,
          title: preset.title,
          premise: preset.premise,
        });
      });
    }
    return list;
  }, []);

  const activeHeroTitle = selectedIdeaTitle || project.storyBible.story_title;
  const heroDisplayName = extractHeroDisplayName(activeHeroTitle);
  const showingGemini = suggestedIdeas.length > 0 && activeSourceTab === 'gemini';

  return (
    <aside
      aria-label="Hero Selection"
      className="studio-card rounded-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-[17px] font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
              Hero Catalog
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {showingGemini
              ? `Choose from ${suggestedIdeas.length} Gemini-scouted legends below.`
              : 'Pick a curated legend below, or scout 20 fresh ideas with Gemini.'}
          </p>
        </div>

        {suggestedIdeas.length > 0 && (
          <div
            role="tablist"
            aria-label="Hero selection source"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={showingGemini}
              onClick={() => {
                playUiClick('soft');
                setActiveSourceTab('gemini');
              }}
              className={`px-2.5 py-1 font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                showingGemini
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Gemini ({suggestedIdeas.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!showingGemini}
              onClick={() => {
                playUiClick('soft');
                setActiveSourceTab('curated');
              }}
              className={`px-2.5 py-1 font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                !showingGemini
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Curated ({curatedItems.length})
            </button>
          </div>
        )}
      </div>

      {/* Featured Complete Working Samples Strip */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-emerald-50/70 dark:bg-emerald-950/25 space-y-2.5">
        <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
          Complete Working Samples
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div className="p-2.5 rounded-xl border border-emerald-200/90 dark:border-emerald-900/70 bg-white/80 dark:bg-slate-950/60 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                Cleopatra VII
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                36 scenes · 30 sprites · 139.4s
              </div>
            </div>
            <button
              type="button"
              disabled={loadingSampleId !== null}
              onClick={() => {
                playUiClick('confirm');
                onOpenCleopatraSample();
              }}
              aria-label="Open Cleopatra Sample"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 disabled:opacity-60 shadow-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {loadingSampleId === 'cleopatra' ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              )}
              <span>{loadingSampleId === 'cleopatra' ? 'Loading…' : 'Open'}</span>
            </button>
          </div>

          <div className="p-2.5 rounded-xl border border-emerald-200/90 dark:border-emerald-900/70 bg-white/80 dark:bg-slate-950/60 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                Sun Wukong
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                9 scenes · 9 sprites · 42.3s VO
              </div>
            </div>
            <button
              type="button"
              disabled={loadingSampleId !== null}
              onClick={() => {
                playUiClick('confirm');
                onOpenSunWukongSample();
              }}
              aria-label="Open Sun Wukong Sample"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 disabled:opacity-60 shadow-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {loadingSampleId === 'wukong' ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="w-3 h-3 fill-current" aria-hidden="true" />
              )}
              <span>{loadingSampleId === 'wukong' ? 'Loading…' : 'Open'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2-Column Scrollable Hero Card Grid */}
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[430px] overflow-y-auto studio-scroll pr-1">
          {showingGemini
            ? suggestedIdeas.map((idea) => {
                const isSelected = selectedIdeaTitle
                  ? selectedIdeaTitle === idea.title
                  : project.storyBible.story_title === idea.title;
                return (
                  <button
                    key={`${idea.index}-${idea.title}`}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onSelectIdea(idea);
                    }}
                    className={`group text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-amber-500/90 bg-amber-50/75 dark:bg-amber-500/10 ring-1 ring-amber-500/30 shadow-xs'
                        : 'border-slate-200/85 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-[#0B1120]/70 hover:bg-slate-50/70 dark:hover:bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                        <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-400 mr-1.5">
                          {String(idea.index).padStart(2, '0')}
                        </span>
                        {idea.title}
                      </div>
                      {isSelected && (
                        <CheckCircle2
                          className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                          aria-label="Selected"
                        />
                      )}
                    </div>
                    {idea.hook && (
                      <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                        {idea.hook}
                      </p>
                    )}
                  </button>
                );
              })
            : curatedItems.map((item) => {
                const isSelected = selectedIdeaTitle
                  ? selectedIdeaTitle === item.title
                  : project.storyBible.story_title === item.title;
                return (
                  <button
                    key={`${item.trackId}-${item.presetIndex}-${item.title}`}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onSelectPreset(item.trackId, item.presetIndex);
                    }}
                    className={`group text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-amber-500/90 bg-amber-50/75 dark:bg-amber-500/10 ring-1 ring-amber-500/30 shadow-xs'
                        : 'border-slate-200/85 dark:border-slate-800/90 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-[#0B1120]/70 hover:bg-slate-50/70 dark:hover:bg-slate-900/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[13px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                        <span className="font-mono tabular-nums text-[11px] text-amber-700 dark:text-amber-400 mr-1.5">
                          {String(item.index).padStart(2, '0')}
                        </span>
                        {item.title}
                      </div>
                      {isSelected && (
                        <CheckCircle2
                          className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                          aria-label="Selected"
                        />
                      )}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400 mt-1.5 line-clamp-2">
                      {item.premise}
                    </p>
                  </button>
                );
              })}
        </div>
      </div>

      {/* Anchored Dominant Focal CTA -> Story Blueprint */}
      <div className="px-5 py-4 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/80 dark:bg-[#0B1120]/90 space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-slate-600 dark:text-slate-400">
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                hasExplicitSelection
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              Active Hero:{' '}
              <strong className="font-semibold text-slate-950 dark:text-slate-50">
                {activeHeroTitle}
              </strong>
            </span>
          </div>
          {hasExplicitSelection && (
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
              Selected
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onProceedToBlueprint();
          }}
          className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 text-[15px] font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-md shadow-amber-600/20 hover:shadow-lg hover:shadow-amber-600/25 active:scale-[0.99] transition-all cursor-pointer"
        >
          <span className="truncate">Continue to Story Blueprint: {heroDisplayName}</span>
          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>

        <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
          Next: copy the &ldquo;{heroDisplayName}&rdquo; Episode Pack prompt to build your cast, scenes &amp; script.
        </p>
      </div>
    </aside>
  );
}
