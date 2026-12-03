import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Sparkles } from 'lucide-react';
import type { ChibiProject, HeroTrack } from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import { extractHeroDisplayName, type HeroIdeaSuggestion } from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface HeroSelectionPanelProps {
  project: ChibiProject;
  suggestedIdeas: HeroIdeaSuggestion[];
  selectedIdeaTitle: string | null;
  hasExplicitSelection: boolean;
  onSelectIdea: (idea: HeroIdeaSuggestion) => void;
  onSelectPreset: (track: HeroTrack, presetIndex: number) => void;
  onProceedToBlueprint: () => void;
}

export function HeroSelectionPanel({
  project,
  suggestedIdeas,
  selectedIdeaTitle,
  hasExplicitSelection,
  onSelectIdea,
  onSelectPreset,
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
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden shadow-xs"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              Hero Selection
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {showingGemini
              ? `Click any hero (${suggestedIdeas.length} from Gemini) to load it now:`
              : 'Pick a curated hero below, or scout 20 fresh ideas from Gemini on the left.'}
          </p>
        </div>

        {suggestedIdeas.length > 0 && (
          <div
            role="tablist"
            aria-label="Hero selection source"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={showingGemini}
              onClick={() => {
                playUiClick('soft');
                setActiveSourceTab('gemini');
              }}
              className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                showingGemini
                  ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Gemini Ideas ({suggestedIdeas.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={!showingGemini}
              onClick={() => {
                playUiClick('soft');
                setActiveSourceTab('curated');
              }}
              className={`px-2.5 py-1 font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !showingGemini
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Curated ({curatedItems.length})
            </button>
          </div>
        )}
      </div>

      {/* 2-Column Scrollable Hero Card Grid */}
      <div className="p-4 sm:p-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[440px] overflow-y-auto pr-1">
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
                    className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10 ring-1 ring-amber-500/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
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
                    className={`text-left p-3 rounded-lg border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-500/10 ring-1 ring-amber-500/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-amber-600 dark:text-amber-400 mr-1.5">
                          {item.index}.
                        </span>
                        {item.title}
                      </div>
                      {isSelected && (
                        <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                          Loaded
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {item.premise}
                    </p>
                  </button>
                );
              })}
        </div>
      </div>

      {/* Prominent Anchored Footer CTA -> Page 2: Story Blueprint */}
      <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0 text-slate-600 dark:text-slate-300">
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                hasExplicitSelection
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              Selected Hero:{' '}
              <strong className="font-semibold text-slate-900 dark:text-slate-50">
                {activeHeroTitle}
              </strong>
            </span>
          </div>
          {hasExplicitSelection && (
            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 shrink-0">
              Ready
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onProceedToBlueprint();
          }}
          className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-4 text-base font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-lg shadow-amber-600/20 transition-all cursor-pointer"
        >
          <span className="truncate">Continue to Story Blueprint: {heroDisplayName}</span>
          <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
        </button>

        <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
          Page 2 guides you to copy the &ldquo;{heroDisplayName}&rdquo; Episode Pack prompt for Gemini.
        </p>
      </div>
    </aside>
  );
}
