import { useEffect, useRef } from 'react';
import {
  Check,
  Cloud,
  FolderOpen,
  Loader2,
  Moon,
  Redo2,
  Save,
  Sun,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { ThemeMode } from '../types/studio';
import { playUiClick } from '../utils/sfx';
import { STUDIO_VERSION } from '../utils/episodeManifest';

export interface WizardStepMeta {
  step: number;
  shortLabel: string;
  fullLabel: string;
}

export const WIZARD_STEPS: WizardStepMeta[] = [
  { step: 1, shortLabel: 'Hero', fullLabel: '1. Hero' },
  { step: 2, shortLabel: 'Story', fullLabel: '2. Story & Script' },
  { step: 3, shortLabel: 'Voice', fullLabel: '3. Voice & Music' },
  { step: 4, shortLabel: 'Scenes Planning', fullLabel: '4. Scenes Planning' },
  { step: 5, shortLabel: 'Scenes', fullLabel: '5. Background Scenes' },
  { step: 6, shortLabel: 'Cast', fullLabel: '6. Cast Characters' },
  { step: 7, shortLabel: 'Stage Planning', fullLabel: '7. Stage Planning' },
  { step: 8, shortLabel: 'Editor', fullLabel: '8. Stage Editor' },
  { step: 9, shortLabel: 'Export', fullLabel: '9. Export' },
];

interface TopBarProps {
  activeStep: number;
  onSelectStep: (step: number) => void;
  projectTitle: string;
  completedSteps?: Partial<Record<number, boolean>>;
  sfxEnabled: boolean;
  onToggleSfx: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSaveWork: () => void;
  justSaved?: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  driveConnected?: boolean;
  driveHasUnsyncedChanges?: boolean;
  driveSessionExpired?: boolean;
  isSyncingDrive?: boolean;
  onDriveAction?: () => void;
  onOpenProjects: () => void;
}

export function TopBar({
  activeStep,
  onSelectStep,
  projectTitle,
  completedSteps = {},
  sfxEnabled,
  onToggleSfx,
  theme,
  onToggleTheme,
  onSaveWork,
  justSaved = false,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  driveConnected = false,
  driveHasUnsyncedChanges = false,
  driveSessionExpired = false,
  isSyncingDrive = false,
  onDriveAction,
  onOpenProjects,
}: TopBarProps) {
  const activeStepBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    activeStepBtnRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [activeStep]);

  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-b border-slate-200/85 dark:border-slate-800/85 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* Row 1: Clean Studio Command Bar */}
      <div className="h-14 max-w-[1600px] mx-auto px-2.5 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
        {/* Left: Brand Identity + Active Episode Breadcrumb */}
        <div className="flex items-center gap-2 min-w-0 shrink">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onSelectStep(1);
            }}
            className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-[15px] sm:text-[17px] font-bold tracking-[-0.02em] text-slate-900 dark:text-slate-50 whitespace-nowrap min-w-0 cursor-pointer group"
          >
            <img
              src="/aveslution-logo-cobalt.svg"
              alt=""
              aria-hidden="true"
              width={28}
              height={28}
              className="w-7 h-7 rounded-[7px] shrink-0 ring-1 ring-slate-900/10 dark:ring-white/15 transition-transform duration-150 group-hover:scale-105"
            />
            <span className="flex flex-col sm:flex-row sm:items-baseline sm:gap-2 leading-tight min-w-0 text-left">
              <span className="truncate text-[13px] sm:text-[17px]">
                AvEsLuTion<span className="hidden sm:inline"> Chibi Studio</span>
              </span>
              <span
                className="text-[10px] sm:text-[11px] font-mono font-semibold text-slate-400 dark:text-slate-500 tracking-normal shrink-0"
                aria-label={`Version ${STUDIO_VERSION}`}
              >
                v{STUDIO_VERSION}
              </span>
            </span>
          </button>

          {projectTitle && (
            <div className="hidden md:flex items-center gap-2.5 min-w-0 pl-1">
              <span className="text-slate-300 dark:text-slate-700 select-none" aria-hidden="true">
                /
              </span>
              <span
                title={projectTitle}
                className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-[260px] lg:max-w-[340px]"
              >
                {projectTitle}
              </span>
            </div>
          )}
        </div>

        {/* Right: Sound, Theme, Save Work & Projects */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <div className="inline-flex items-center gap-0.5">
            {onUndo && onRedo && (
              <>
                <button
                  type="button"
                  data-testid="undo-btn"
                  disabled={!canUndo}
                  onClick={() => {
                    playUiClick('soft');
                    onUndo();
                  }}
                  title="Undo (Ctrl+Z)"
                  aria-label="Undo"
                  className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Undo2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="redo-btn"
                  disabled={!canRedo}
                  onClick={() => {
                    playUiClick('soft');
                    onRedo();
                  }}
                  title="Redo (Ctrl+Shift+Z)"
                  aria-label="Redo"
                  className="p-1.5 sm:p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/80 disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  <Redo2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <span
                  aria-hidden="true"
                  className="hidden sm:block h-4 w-px bg-slate-200 dark:bg-slate-800 mx-0.5"
                />
              </>
            )}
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

          {onDriveAction && (
            <button
              type="button"
              data-testid={driveSessionExpired ? 'topbar-reconnect-drive-btn' : 'topbar-drive-btn'}
              disabled={isSyncingDrive}
              onClick={() => {
                playUiClick('soft');
                onDriveAction();
              }}
              title={
                driveSessionExpired
                  ? 'Google Drive session expired — click to reconnect'
                  : driveConnected
                    ? driveHasUnsyncedChanges
                      ? 'Local edits are newer than your last Drive sync — click to sync'
                      : 'Sync active episode to Google Drive'
                    : 'Connect Google Drive workspace'
              }
              aria-label={
                driveSessionExpired
                  ? 'Reconnect Google Drive'
                  : driveConnected
                    ? driveHasUnsyncedChanges
                      ? 'Sync active episode to Google Drive (unsynced local changes)'
                      : 'Sync active episode to Google Drive'
                    : 'Connect Google Drive workspace'
              }
              className={`relative inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border transition-all whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                driveSessionExpired
                  ? 'border-amber-400/90 dark:border-amber-600/80 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 hover:border-amber-500'
                  : driveConnected
                    ? 'border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:border-emerald-300 dark:hover:border-emerald-700'
                    : 'border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
              }`}
            >
              {isSyncingDrive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Cloud
                  className={`w-3.5 h-3.5 shrink-0 ${
                    driveSessionExpired
                      ? 'text-amber-600 dark:text-amber-400'
                      : driveConnected
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span className="hidden md:inline">
                {isSyncingDrive
                  ? 'Syncing…'
                  : driveSessionExpired
                    ? 'Reconnect Drive'
                    : driveConnected
                      ? 'Sync Drive'
                      : 'Drive'}
              </span>
              {driveConnected && driveHasUnsyncedChanges && !isSyncingDrive && !driveSessionExpired && (
                <span
                  data-testid="drive-unsynced-dot"
                  aria-hidden="true"
                  className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#0B1120] shrink-0"
                />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onSaveWork();
            }}
            aria-label={justSaved ? 'Saved' : 'Save Work'}
            className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {justSaved ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">
              {justSaved ? 'Saved' : 'Save Work'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onOpenProjects();
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Projects</span>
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
                  ref={isActive ? activeStepBtnRef : undefined}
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
                    className={`inline-flex items-center justify-center w-4 h-4 rounded text-[10px] font-mono tabular-nums font-bold ${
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

          {/* Right: Quiet Step Counter */}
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
