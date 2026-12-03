import { Check, FolderOpen, Save } from 'lucide-react';
import { playUiClick } from '../utils/sfx';

export interface WizardStepMeta {
  step: number;
  shortLabel: string;
  fullLabel: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { step: 1, shortLabel: 'Hero', fullLabel: '1. Hero' },
  { step: 2, shortLabel: 'Story', fullLabel: '2. Story & Script' },
  { step: 3, shortLabel: 'Voice', fullLabel: '3. Voice & Music' },
  { step: 4, shortLabel: 'Scene Plan', fullLabel: '4. Scene Planner (~3s)' },
  { step: 5, shortLabel: 'Scenes', fullLabel: '5. Background Scenes' },
  { step: 6, shortLabel: 'Cast', fullLabel: '6. Cast Characters' },
  { step: 7, shortLabel: 'Stage Plan', fullLabel: '7. AI Stage Plan' },
  { step: 8, shortLabel: 'Editor', fullLabel: '8. Stage Editor' },
  { step: 9, shortLabel: 'Export', fullLabel: '9. Export' },
];

interface TopBarProps {
  activeStep: number;
  onSelectStep: (step: number) => void;
  onSaveWork: () => void;
  justSaved?: boolean;
  onOpenProjects: () => void;
}

export function TopBar({
  activeStep,
  onSelectStep,
  onSaveWork,
  justSaved = false,
  onOpenProjects,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="h-full max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-6">
        {/* Zone 1: Brand Logo + Single-line Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            playUiClick('soft');
            onSelectStep(1);
          }}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 group"
        >
          <img
            src="/aveslution-logo-cobalt.svg"
            alt=""
            aria-hidden="true"
            width={30}
            height={30}
            className="w-[30px] h-[30px] rounded-[7px] shrink-0 shadow-xs ring-1 ring-slate-900/10 dark:ring-slate-700/80 transition-transform duration-150 group-hover:scale-105"
          />
          <span>AvEsLuTion Chibi Studio</span>
        </a>

        {/* Zone 2: Clean 9-step single-line text navigation */}
        <nav
          aria-label="Studio Workflow Steps"
          className="hidden md:flex items-center gap-1.5 lg:gap-2.5 xl:gap-3.5 text-[12px] xl:text-[13px] font-medium overflow-x-auto"
        >
          {WIZARD_STEPS.map((item) => {
            const isActive = item.step === activeStep;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => {
                  playUiClick('step');
                  onSelectStep(item.step);
                }}
                aria-current={isActive ? 'step' : undefined}
                className={`relative py-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-amber-600 dark:text-amber-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="font-mono tabular-nums text-xs opacity-60 mr-1.5">
                  {item.step}.
                </span>
                {item.shortLabel}
                {isActive && (
                  <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500 dark:bg-amber-400" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Save Work + Projects */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onSaveWork();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {justSaved ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {justSaved ? 'Saved' : 'Save Work'}
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onOpenProjects();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            Projects
          </button>
        </div>
      </div>
    </header>
  );
}
