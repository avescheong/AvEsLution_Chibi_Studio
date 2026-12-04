import { useEffect, useRef } from 'react';
import { Copy, Download, Loader2, Play, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import type { ChibiProject, HeroTrack } from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import { playUiClick } from '../utils/sfx';

interface ProjectsDrawerProps {
  open: boolean;
  onClose: () => void;
  projects: ChibiProject[];
  activeProjectId: string;
  loadingSampleId?: 'cleopatra' | 'wukong' | null;
  onSelectProject: (id: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onCreateFromTrackPreset: (
    track: HeroTrack,
    presetIndex: number,
  ) => void;
  onOpenCleopatraSample: (forceReload?: boolean) => void;
  onOpenSunWukongSample: (forceReload?: boolean) => void;
  onResetHerculesDemo: () => void;
  onSaveJson: () => void;
  onLoadJsonFile: (file: File) => void;
}

export function ProjectsDrawer({
  open,
  onClose,
  projects,
  activeProjectId,
  loadingSampleId = null,
  onSelectProject,
  onDuplicateProject,
  onDeleteProject,
  onCreateFromTrackPreset,
  onOpenCleopatraSample,
  onOpenSunWukongSample,
  onResetHerculesDemo,
  onSaveJson,
  onLoadJsonFile,
}: ProjectsDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        playUiClick('soft');
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          playUiClick('soft');
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Studio Projects Drawer"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onLoadJsonFile(f);
            onClose();
          }
          e.target.value = '';
        }}
      />
      <div className="w-full max-w-md h-full bg-white dark:bg-[#0B1120] border-l border-slate-200/90 dark:border-slate-800/90 shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/aveslution-logo-cobalt.svg"
              alt=""
              aria-hidden="true"
              width={28}
              height={28}
              className="w-7 h-7 rounded-[7px] shrink-0 ring-1 ring-slate-900/10 dark:ring-white/15"
            />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
                Studio Projects
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Auto-saved locally · {projects.length} project{projects.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              onClose();
            }}
            aria-label="Close projects drawer"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-950 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/40 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onSaveJson();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Save Project (.json)
          </button>
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              fileInputRef.current?.click();
            }}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Load Project (.json)
          </button>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-5 space-y-6">
          {/* Featured Full Working Samples */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Complete Working Samples
            </h3>
            <div className="space-y-2.5">
              <div className="p-3.5 rounded-xl border border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/75 dark:bg-emerald-950/30 space-y-2.5">
                <div>
                  <div className="text-sm font-bold text-slate-950 dark:text-slate-50">
                    What If You Were Born as Cleopatra VII?
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                    36 painted scenes · 30 chibi cast sprites · 139.4s voiceover · synced captions
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingSampleId !== null}
                  onClick={() => {
                    playUiClick('confirm');
                    onOpenCleopatraSample(false);
                    onClose();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingSampleId === 'cleopatra' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  )}
                  <span>
                    {loadingSampleId === 'cleopatra'
                      ? 'Loading Cleopatra Sample…'
                      : 'Open Cleopatra Working Sample'}
                  </span>
                </button>
              </div>

              <div className="p-3.5 rounded-xl border border-emerald-200/90 dark:border-emerald-900/70 bg-emerald-50/75 dark:bg-emerald-950/30 space-y-2.5">
                <div>
                  <div className="text-sm font-bold text-slate-950 dark:text-slate-50">
                    What If You Were Born as Sun Wukong?
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                    9 painted scenes · 9 chibi cast sprites · 9.6s VO · comic bubbles &amp; vector stickers
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingSampleId !== null}
                  onClick={() => {
                    playUiClick('confirm');
                    onOpenSunWukongSample(false);
                    onClose();
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingSampleId === 'wukong' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  )}
                  <span>
                    {loadingSampleId === 'wukong'
                      ? 'Loading Sun Wukong Sample…'
                      : 'Open Sun Wukong Working Sample'}
                  </span>
                </button>
              </div>
            </div>
          </section>

          {/* Saved Projects List */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Your Local Workspace
            </h3>
            <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border border-slate-200/85 dark:border-slate-800/85 rounded-xl overflow-hidden">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                return (
                  <div
                    key={proj.id}
                    className={`p-3.5 flex items-center justify-between gap-3 ${
                      isActive
                        ? 'bg-amber-50/70 dark:bg-amber-950/20'
                        : 'bg-white dark:bg-slate-900/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('step');
                        onSelectProject(proj.id);
                        onClose();
                      }}
                      className="text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {proj.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                        {proj.storyboard.shots.length} shots · {proj.storyBible.characters.length} cast ·{' '}
                        {proj.storyboard.meta.duration.toFixed(1)}s
                        {isActive ? ' · Active' : ''}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          onDuplicateProject(proj.id);
                        }}
                        aria-label={`Duplicate ${proj.name}`}
                        title="Duplicate project"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            playUiClick('soft');
                            onDeleteProject(proj.id);
                          }}
                          aria-label={`Delete ${proj.name}`}
                          title="Delete project"
                          className="p-1.5 rounded-md text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Quick-Start from Curated Myth & History Tracks */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Start New Episode from Track Preset
            </h3>
            <div className="space-y-2">
              {CURATED_HERO_TRACKS.map((track) => {
                const preset = track.presets[0];
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onCreateFromTrackPreset(track.id, 0);
                      onClose();
                    }}
                    className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-amber-500/70 dark:hover:border-amber-500/60 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {preset.title}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {track.label} · {track.era}
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              playUiClick('confirm');
              onResetHerculesDemo();
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-400 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reload Hercules Demo
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
