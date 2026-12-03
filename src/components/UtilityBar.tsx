import { useRef } from 'react';
import {
  Download,
  Moon,
  SlidersHorizontal,
  Sun,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { StudioMode, ThemeMode, WorkMode } from '../types/studio';
import { playUiClick } from '../utils/sfx';
import { WIZARD_STEPS } from './TopBar';

interface UtilityBarProps {
  projectName: string;
  activeStep: number;
  onSelectStep: (step: number) => void;
  studioMode: StudioMode;
  onToggleStudioMode: (mode: StudioMode) => void;
  workMode: WorkMode;
  onToggleWorkMode: (mode: WorkMode) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  sfxEnabled: boolean;
  onToggleSfx: () => void;
  onSaveJson: () => void;
  onLoadJsonFile: (file: File) => void;
}

export function UtilityBar({
  projectName,
  activeStep,
  onSelectStep,
  studioMode,
  onToggleStudioMode,
  workMode,
  onToggleWorkMode,
  theme,
  onToggleTheme,
  sfxEnabled,
  onToggleSfx,
  onSaveJson,
  onLoadJsonFile,
}: UtilityBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70">
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Left: Active Project & Mobile Step Picker */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
              {projectName}
            </span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap shrink-0 tabular-nums">
              Step {activeStep} of 6
            </span>
          </div>

          <label className="sr-only" htmlFor="mobile-step-select">
            Select workflow step
          </label>
          <select
            id="mobile-step-select"
            value={activeStep}
            onChange={(e) => {
              playUiClick('step');
              onSelectStep(Number(e.target.value));
            }}
            className="lg:hidden text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 px-2.5 py-1.5"
          >
            {WIZARD_STEPS.map((s) => (
              <option key={s.step} value={s.step}>
                {s.fullLabel}
              </option>
            ))}
          </select>
        </div>

        {/* Right: Mode Controls, Theme, SFX, JSON Persistence */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Simple vs Advanced Mode */}
          <div
            role="group"
            aria-label="Control Depth Mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onToggleStudioMode('simple');
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioMode === 'simple'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Simple
            </button>
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onToggleStudioMode('advanced');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                studioMode === 'advanced'
                  ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
              Advanced
            </button>
          </div>

          {/* Offline Gemini App Bridge vs Direct API Mode */}
          <div
            role="group"
            aria-label="Generation Connection Mode"
            className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800"
          >
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onToggleWorkMode('offline');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workMode === 'offline'
                  ? 'bg-white dark:bg-slate-950 text-amber-700 dark:text-amber-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <WifiOff className="w-3 h-3" aria-hidden="true" />
              Gemini Bridge
            </button>
            <button
              type="button"
              onClick={() => {
                playUiClick('soft');
                onToggleWorkMode('online');
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                workMode === 'online'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Wifi className="w-3 h-3" aria-hidden="true" />
              Direct API
            </button>
          </div>

          <span className="hidden sm:inline-block h-4 w-px bg-slate-300 dark:bg-slate-700" aria-hidden="true" />

          {/* Save / Load Project JSON */}
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onSaveJson();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Save JSON
          </button>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              fileInputRef.current?.click();
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Load JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onLoadJsonFile(file);
              e.target.value = '';
            }}
          />

          {/* SFX Toggle */}
          <button
            type="button"
            onClick={onToggleSfx}
            aria-label={sfxEnabled ? 'Mute UI sound effects' : 'Enable UI sound effects'}
            title={sfxEnabled ? 'UI Sound On' : 'UI Sound Muted'}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {sfxEnabled ? (
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
            )}
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onToggleTheme();
            }}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Light Theme' : 'Dark Theme'}
            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
