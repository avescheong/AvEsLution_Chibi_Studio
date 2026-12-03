import { FolderOpen } from 'lucide-react';
import { playUiClick } from '../utils/sfx';

export interface WizardStepMeta {
  step: number;
  shortLabel: string;
  fullLabel: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { step: 1, shortLabel: 'Hero', fullLabel: '1. Hero' },
  { step: 2, shortLabel: 'Scenes', fullLabel: '2. Background Scenes' },
  { step: 3, shortLabel: 'Cast', fullLabel: '3. Cast Characters' },
  { step: 4, shortLabel: 'Voice & Story', fullLabel: '4. Voice, Story & Music' },
  { step: 5, shortLabel: 'Export', fullLabel: '5. Export' },
];

interface TopBarProps {
  activeStep: number;
  onSelectStep: (step: number) => void;
  onOpenProjects: () => void;
}

export function TopBar({ activeStep, onSelectStep, onOpenProjects }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="h-full max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            playUiClick('soft');
            onSelectStep(1);
          }}
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0"
        >
          AvEsLuTion Chibi Studio
        </a>

        {/* Zone 2: Clean 5-step single-line text navigation */}
        <nav
          aria-label="Studio Workflow Steps"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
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

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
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
