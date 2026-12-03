import {
  Check,
  FolderOpen,
  Moon,
  Save,
  Sliders,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { StudioMode, ThemeMode, WorkMode } from '../types/studio';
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
  projectTitle: string;
  completedSteps?: Partial<Record<number, boolean>>;
  studioMode: StudioMode;
  onChangeStudioMode: (mode: StudioMode) => void;
  workMode: WorkMode;
  onChangeWorkMode: (mode: WorkMode) => void;
  sfxEnabled: boolean;
  onToggleSfx: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSaveWork: () => void;
  justSaved?: boolean;
  onOpenProjects: () => void;
}

export function TopBar({
  activeStep,
  onSelectStep,
  projectTitle,
  completedSteps = {},
  studioMode,
  onChangeStudioMode,
  workMode,
  onChangeWorkMode,
  sfxEnabled,
  onToggleSfx,
  theme,
  onToggleTheme,
  onSaveWork,
  justSaved = false,
  onOpenProjects,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-b border-slate-200/85 dark:border-slate-800/85 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* Row 1: Primary Studio Command Bar */}
      <div className="h-14 max-w-[1600px] mx-auto px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Brand Identity + Active Episode Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onSelectStep(1);
            }}
            className="inline-flex items-center gap-2 font-display text-[15px] sm:text-[17px] font-bold tracking-[-0.02em] text-slate-900 dark:text-slate-50 whitespace-nowrap min-w-0 cursor-pointer group"
          >
            <img
              src="/aveslution-logo-cobalt.svg"
              alt=""
              aria-hidden="true"
              width={28}
              height={28}
              className="w-7 h-7 rounded-[7px] shrink-0 ring-1 ring-slate-900/10 dark:ring-white/15 transition-transform duration-150 group-hover:scale-105"
            />
            <span className="truncate">
              AvEsLuTion<span className="hidden sm:inline"> Chibi Studio</span>
            </span>
          </button>

          {projectTitle && (
            <div className="hidden xl:flex items-center gap-2.5 min-w-0 pl-1">
              <span className="text-slate-300 dark:text-slate-700 select-none" aria-hidden="true">
                /
              </span>
              <span
                title={projectTitle}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[220px]"
              >
                {projectTitle}
              </span>
            </div>
          )}
        </div>

        {/* Right: Moved Workspace Controls (Guided/Pro, Bridge/API, Sound, Theme) + Save & Projects */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Guided | Pro Segmented Toggle (Desktop/Tablet) */}
          <div
            role="group"
            aria-label="Studio complexity mode"
            className="hidden md:inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5"
          >
            <button
              type="button"
              aria-pressed={studioMode === 'simple'}
              onClick={() => {
                playUiClick('soft');
                onChangeStudioMode('simple');
              }}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                studioMode === 'simple'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              Guided
            </button>
            <button
              type="button"
              aria-pressed={studioMode === 'advanced'}
              onClick={() => {
                playUiClick('soft');
                onChangeStudioMode('advanced');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                studioMode === 'advanced'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Sliders className="w-3 h-3" aria-hidden="true" />
              Pro
            </button>
          </div>

          {/* Gemini Bridge | API Segmented Toggle (Desktop/Tablet) */}
          <div
            role="group"
            aria-label="Connection mode"
            className="hidden md:inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5"
          >
            <button
              type="button"
              aria-pressed={workMode === 'offline'}
              onClick={() => {
                playUiClick('soft');
                onChangeWorkMode('offline');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                workMode === 'offline'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <WifiOff
                className={`w-3 h-3 ${
                  workMode === 'offline' ? 'text-amber-600 dark:text-amber-400' : ''
                }`}
                aria-hidden="true"
              />
              Gemini Bridge
            </button>
            <button
              type="button"
              aria-pressed={workMode === 'online'}
              onClick={() => {
                playUiClick('soft');
                onChangeWorkMode('online');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                workMode === 'online'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Wifi
                className={`w-3 h-3 ${
                  workMode === 'online' ? 'text-emerald-600 dark:text-emerald-400' : ''
                }`}
                aria-hidden="true"
              />
              API
            </button>
          </div>

          {/* Sound + Theme Utility Icons */}
          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              onClick={onToggleSfx}
              title={sfxEnabled ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              aria-label={sfxEnabled ? 'Mute UI sound effects' : 'Enable UI sound effects'}
              className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              {sfxEnabled ? (
                <Volume2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4 h-4 opacity-60" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onToggleTheme();
              }}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <span
            aria-hidden="true"
            className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-800 mx-0.5"
          />

          {/* Save Work + Projects Actions */}
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onSaveWork();
            }}
            aria-label={justSaved ? 'Saved' : 'Save Work'}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {justSaved ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            )}
            <span>
              {justSaved ? 'Saved' : (
                <>
                  Save<span className="hidden sm:inline"> Work</span>
                </>
              )}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onOpenProjects();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Projects</span>
          </button>
        </div>
      </div>

      {/* Mobile Compact Mode Controls Strip (< md only) */}
      <div className="md:hidden border-t border-slate-200/70 dark:border-slate-800/70 bg-white/90 dark:bg-[#0B1120]/90 px-3 py-1.5 flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Studio complexity mode mobile"
          className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5"
        >
          <button
            type="button"
            aria-pressed={studioMode === 'simple'}
            onClick={() => {
              playUiClick('soft');
              onChangeStudioMode('simple');
            }}
            className={`px-2 py-0.5 text-[11px] font-semibold rounded-[5px] transition-all cursor-pointer ${
              studioMode === 'simple'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            Guided
          </button>
          <button
            type="button"
            aria-pressed={studioMode === 'advanced'}
            onClick={() => {
              playUiClick('soft');
              onChangeStudioMode('advanced');
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-[5px] transition-all cursor-pointer ${
              studioMode === 'advanced'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Sliders className="w-3 h-3" aria-hidden="true" />
            Pro
          </button>
        </div>

        <div
          role="group"
          aria-label="Connection mode mobile"
          className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5"
        >
          <button
            type="button"
            aria-pressed={workMode === 'offline'}
            onClick={() => {
              playUiClick('soft');
              onChangeWorkMode('offline');
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-[5px] transition-all cursor-pointer ${
              workMode === 'offline'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <WifiOff
              className={`w-3 h-3 ${
                workMode === 'offline' ? 'text-amber-600 dark:text-amber-400' : ''
              }`}
              aria-hidden="true"
            />
            Gemini Bridge
          </button>
          <button
            type="button"
            aria-pressed={workMode === 'online'}
            onClick={() => {
              playUiClick('soft');
              onChangeWorkMode('online');
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-[5px] transition-all cursor-pointer ${
              workMode === 'online'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Wifi
              className={`w-3 h-3 ${
                workMode === 'online' ? 'text-emerald-600 dark:text-emerald-400' : ''
              }`}
              aria-hidden="true"
            />
            API
          </button>
        </div>
      </div>

      {/* Row 2: Dedicated 9-Step Production Pipeline Rail */}
      <div className="border-t border-slate-200/75 dark:border-slate-800/75 bg-slate-50/85 dark:bg-[#090F1E]/95">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 flex items-center justify-between gap-4">
          <nav
            aria-label="Studio Workflow Steps"
            className="flex items-center gap-1 sm:gap-2 lg:gap-3 overflow-x-auto no-scrollbar -mb-px"
          >
            {WIZARD_STEPS.map((item) => {
              const isActive = item.step === activeStep;
              const isDone = Boolean(completedSteps[item.step]) && !isActive;
              return (
                <button
                  key={item.step}
                  type="button"
                  onClick={() => {
                    playUiClick('step');
                    onSelectStep(item.step);
                  }}
                  aria-current={isActive ? 'step' : undefined}
                  className={`relative h-10 inline-flex items-center gap-1.5 px-2 sm:px-2.5 text-[12.5px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-slate-950 dark:text-white font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                  }`}
                >
                  <span
                    className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-mono tabular-nums font-bold transition-colors ${
                      isActive
                        ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                        : isDone
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-200/75 dark:bg-slate-800/90 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {isDone ? <Check className="w-2.5 h-2.5 stroke-[2.75]" aria-hidden="true" /> : item.step}
                  </span>
                  <span>{item.shortLabel}</span>
                  {isActive && (
                    <span className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-amber-600 dark:bg-amber-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Quiet Step Counter + Mobile Mode Switchers */}
          <div className="hidden lg:flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
            <span>
              Step <strong className="text-slate-700 dark:text-slate-300 font-semibold">{activeStep}</strong> / {WIZARD_STEPS.length}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
