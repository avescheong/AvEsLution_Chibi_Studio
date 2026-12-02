import { FolderOpen } from 'lucide-react';
import { playUiClick } from '../utils/sfx';

export interface WizardStepMeta {
  step: number;
  shortLabel: string;
  fullLabel: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { step: 1, shortLabel: 'Format', fullLabel: '1. Format & Pace' },
  { step: 2, shortLabel: 'Hero Scout', fullLabel: '2. Hero Scout & Bible' },
  { step: 3, shortLabel: 'Cast QA', fullLabel: '3. Cast Chroma QA' },
  { step: 4, shortLabel: 'Voice Sync', fullLabel: '4. Voice & Captions' },
  { step: 5, shortLabel: 'Stage Mix', fullLabel: '5. Stage & Audio Mix' },
  { step: 6, shortLabel: 'Export', fullLabel: '6. QA & Export' },
];

interface TopBarProps {
  activeStep: number;
  onSelectStep: (step: number) => void;
  onOpenProjects: () => void;
}

export function TopBar({ activeStep, onSelectStep, onOpenProjects }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-sm">
      <div className="h-full max-w-[1680px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-8">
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

        {/* Zone 2: Clean single-line Step Navigation */}
        <nav
          aria-label="Studio Workflow Steps"
          className="hidden lg:flex items-center gap-6 text-sm font-medium"
        >
          {WIZARD_STEPS.map((item) => {
            const isActive = activeStep === item.step;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => {
                  playUiClick('step');
                  onSelectStep(item.step);
                }}
                aria-current={isActive ? 'step' : undefined}
                className={`relative py-4 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'text-amber-700 dark:text-amber-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="tabular-nums mr-1.5 opacity-60">{item.step}.</span>
                {item.shortLabel}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-600 dark:bg-amber-400"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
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
