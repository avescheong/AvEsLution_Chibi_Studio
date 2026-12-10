import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronRight,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  LogOut,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ChibiProject, DriveEpisodeSummary, HeroTrack } from '../types/studio';
import { CURATED_HERO_TRACKS } from '../data/sampleProjects';
import {
  filterAndSortDriveEpisodes,
  filterAndSortLocalProjects,
  type ProjectSortMode,
} from '../utils/editorSpeedups';
import { playUiClick } from '../utils/sfx';
import {
  browseDriveFoldersClient,
  type DriveFolderBrowseResult,
  type DriveRootFolderPref,
} from '../utils/driveStorage';
import { parseDriveFolderId, sanitizeDriveFolderName } from '../utils/episodeManifest';
import { isImeComposingEvent } from '../utils/modernWeb';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ProjectsDrawerProps {
  open: boolean;
  initialTab?: 'local' | 'drive';
  onClose: () => void;
  projects: ChibiProject[];
  activeProjectId: string;
  loadingSampleId?: 'cleopatra' | 'wukong' | null;
  onSelectProject: (id: string) => void;
  onRenameProject?: (id: string, nextName: string) => void;
  onDuplicateProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onCreateFromTrackPreset: (track: HeroTrack, presetIndex: number) => void;
  onOpenCleopatraSample: (forceReload?: boolean) => void;
  onOpenSunWukongSample: (forceReload?: boolean) => void;
  onResetHerculesDemo: () => void;
  onSaveJson: () => void;
  onLoadJsonFile: (file: File) => void;
  // Google Drive Closed-Loop Props
  driveConnected?: boolean;
  driveSessionExpired?: boolean;
  driveAuthMode?: 'bearer_oauth' | 'service_account' | 'none';
  driveUserEmail?: string | null;
  driveRootFolderId?: string | null;
  driveRootFolderName?: string | null;
  driveFolderAccessible?: boolean;
  driveHasCustomFolder?: boolean;
  driveEpisodes?: DriveEpisodeSummary[];
  driveLoading?: boolean;
  driveSyncing?: boolean;
  driveError?: string | null;
  onDriveSignIn?: () => void;
  onDriveSignOut?: () => void;
  onRefreshDriveEpisodes?: () => void;
  onOpenDriveEpisode?: (slug: string) => void;
  onSyncActiveToDrive?: () => void;
  onSelectDriveFolder?: (folder: DriveRootFolderPref | null) => void;
  onRequestCreateDriveFolder?: (
    name: string,
    parentId: string,
    parentName: string,
    onCreated?: () => void,
  ) => void;
}

export function ProjectsDrawer({
  open,
  initialTab = 'local',
  onClose,
  projects,
  activeProjectId,
  loadingSampleId = null,
  onSelectProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
  onCreateFromTrackPreset,
  onOpenCleopatraSample,
  onOpenSunWukongSample,
  onResetHerculesDemo,
  onSaveJson,
  onLoadJsonFile,
  driveConnected = false,
  driveSessionExpired = false,
  driveAuthMode = 'none',
  driveUserEmail = null,
  driveRootFolderId = null,
  driveRootFolderName = null,
  driveFolderAccessible = true,
  driveHasCustomFolder = false,
  driveEpisodes = [],
  driveLoading = false,
  driveSyncing = false,
  driveError = null,
  onDriveSignIn,
  onDriveSignOut,
  onRefreshDriveEpisodes,
  onOpenDriveEpisode,
  onSyncActiveToDrive,
  onSelectDriveFolder,
  onRequestCreateDriveFolder,
}: ProjectsDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeTab, setActiveTab] = useState<'local' | 'drive'>(initialTab);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [folderTrail, setFolderTrail] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [browseData, setBrowseData] = useState<DriveFolderBrowseResult | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [manualFolderInput, setManualFolderInput] = useState('');
  const [manualFolderError, setManualFolderError] = useState<string | null>(null);
  const [isFileDragOver, setIsFileDragOver] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<ProjectSortMode>('recent');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const visibleLocalProjects = useMemo(
    () => filterAndSortLocalProjects(projects, searchQuery, sortMode),
    [projects, searchQuery, sortMode],
  );
  const visibleDriveEpisodes = useMemo(
    () => filterAndSortDriveEpisodes(driveEpisodes, searchQuery, sortMode),
    [driveEpisodes, searchQuery, sortMode],
  );

  const commitRename = (id: string) => {
    const trimmed = renameDraft.trim();
    if (trimmed && onRenameProject) {
      playUiClick('confirm');
      onRenameProject(id, trimmed);
    }
    setRenamingId(null);
    setRenameDraft('');
  };

  const loadFolderLevel = useCallback(async (parentId: string) => {
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const result = await browseDriveFoldersClient(parentId);
      setBrowseData(result);
    } catch (err) {
      setBrowseError(err instanceof Error ? err.message : 'Unable to load Drive folders.');
    } finally {
      setBrowseLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    } else {
      setFolderPickerOpen(false);
    }
  }, [open, initialTab]);

  // Automatically open folder chooser if user signed in but default folder isn't accessible
  useEffect(() => {
    if (open && activeTab === 'drive' && driveConnected && !driveFolderAccessible) {
      setFolderPickerOpen(true);
    }
  }, [open, activeTab, driveConnected, driveFolderAccessible]);

  useEffect(() => {
    if (folderPickerOpen && driveConnected) {
      const current = folderTrail[folderTrail.length - 1] || { id: 'root', name: 'My Drive' };
      void loadFolderLevel(current.id);
    }
  }, [folderPickerOpen, driveConnected, folderTrail, loadFolderLevel]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, string>)}
      aria-label="Studio Projects Drawer"
      data-testid="projects-drawer-dialog"
      onCancel={(e) => {
        e.preventDefault();
        playUiClick('soft');
        if (renamingId !== null) {
          setRenamingId(null);
          setRenameDraft('');
          return;
        }
        if (folderPickerOpen) {
          setFolderPickerOpen(false);
          return;
        }
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          playUiClick('soft');
          onClose();
        }
      }}
      className="studio-dialog studio-drawer w-[min(28rem,100vw)] h-dvh overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.zip,application/json,application/zip,application/x-zip-compressed"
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
                {projects.length} local · {driveConnected ? `${driveEpisodes.length} on Drive` : 'Drive offline'}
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

        {/* Workspace Tab Switcher: Local & Samples vs. Google Drive Episodes */}
        <div className="px-5 pt-3 pb-2.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/40 space-y-2.5">
          <div
            role="tablist"
            aria-label="Project storage source"
            className="grid grid-cols-2 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'local'}
              onClick={() => {
                playUiClick('soft');
                setActiveTab('local');
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-[6px] transition-all cursor-pointer ${
                activeTab === 'local'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              Local &amp; Samples
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'drive'}
              onClick={() => {
                playUiClick('soft');
                setActiveTab('drive');
                if (driveConnected && onRefreshDriveEpisodes) {
                  onRefreshDriveEpisodes();
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-semibold rounded-[6px] transition-all cursor-pointer ${
                activeTab === 'drive'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Cloud
                className={`w-3.5 h-3.5 ${
                  driveConnected ? 'text-emerald-600 dark:text-emerald-400' : ''
                }`}
                aria-hidden="true"
              />
              Google Drive
            </button>
          </div>

          {activeTab === 'local' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('confirm');
                    onSaveJson();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Save (.json)
                </button>
                <button
                  type="button"
                  data-testid="load-project-file-btn"
                  onClick={() => {
                    playUiClick('soft');
                    fileInputRef.current?.click();
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 hover:text-slate-950 dark:hover:text-white transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  Import (.json / .zip)
                </button>
              </div>
              <div
                data-testid="project-import-dropzone"
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsFileDragOver(true);
                }}
                onDragLeave={() => setIsFileDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsFileDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) {
                    playUiClick('confirm');
                    onLoadJsonFile(file);
                    onClose();
                  }
                }}
                className={`px-3 py-2 rounded-xl border border-dashed text-center text-[11px] transition-colors ${
                  isFileDragOver
                    ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400'
                }`}
              >
                Drag &amp; drop a <strong>.json</strong> backup or exported Episode Package{' '}
                <strong>.zip</strong> here to open
              </div>
            </div>
          )}

          {/* Search & Sort Bar (applies to both Local & Google Drive episode libraries) */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                data-testid="projects-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search episodes..."
                aria-label="Search episodes"
                className="w-full pl-8 pr-7 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/35"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear episode search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              data-testid="projects-sort-toggle"
              onClick={() => {
                playUiClick('soft');
                setSortMode((m) => (m === 'recent' ? 'az' : 'recent'));
              }}
              title="Toggle episode sort order"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600 shrink-0 cursor-pointer"
            >
              <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
              <span>{sortMode === 'recent' ? 'Recent' : 'A–Z'}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto studio-scroll p-5 space-y-6">
          {activeTab === 'drive' ? (
            <section className="space-y-4" aria-label="Google Drive Episodes">
              {/* Connection Status Card */}
              <div className="p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-900/50 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-950 dark:text-slate-50 flex items-center gap-1.5">
                      <Cloud
                        className={`w-4 h-4 shrink-0 ${
                          driveConnected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {driveConnected
                          ? driveRootFolderName || 'Choose Starting Drive Folder'
                          : 'Closed-Loop Google Drive Workspace'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {driveConnected
                        ? driveAuthMode === 'service_account'
                          ? 'Connected via self-hosted Service Account. Sync episodes & renders directly to Drive.'
                          : `Signed in${driveUserEmail ? ` as ${driveUserEmail}` : ''}. Pick any folder in your Drive to store episodes and renders.`
                        : 'Sign in with Google to choose any starting folder in your Drive, open AI-generated drafts, and save manifests & renders.'}
                    </p>
                  </div>
                  {driveConnected && driveAuthMode === 'bearer_oauth' && onDriveSignOut && (
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        onDriveSignOut();
                      }}
                      title="Sign out of Google Drive"
                      aria-label="Sign out of Google Drive"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {(!driveConnected || driveSessionExpired) && onDriveSignIn ? (
                  <div className="space-y-2">
                    {driveSessionExpired && (
                      <div className="px-3 py-2 rounded-lg border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/35 text-[11px] text-amber-900 dark:text-amber-200">
                        Your Google Drive access token expired. Reconnect in 1 click to resume syncing.
                      </div>
                    )}
                    <GoogleSignInButton
                      onClick={onDriveSignIn}
                      loading={driveLoading}
                      label={driveSessionExpired ? 'Reconnect Google Drive' : 'Sign in with Google'}
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {/* Active Starting Folder Selector Row */}
                    {onSelectDriveFolder && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-950/60">
                        <div className="flex items-center gap-2 min-w-0">
                          <FolderOpen
                            className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0"
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                              Starting Folder
                            </div>
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {driveRootFolderName ||
                                (driveRootFolderId === 'root' ? 'My Drive' : 'Select a folder…')}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            playUiClick('soft');
                            setFolderTrail([{ id: 'root', name: 'My Drive' }]);
                            setFolderPickerOpen((prev) => !prev);
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                        >
                          {folderPickerOpen ? 'Hide' : 'Change Folder'}
                        </button>
                      </div>
                    )}

                    {/* Interactive Drive Folder Browser & Creator */}
                    {folderPickerOpen && onSelectDriveFolder && (
                      <div className="p-3 rounded-xl border border-amber-300/70 dark:border-amber-700/60 bg-white dark:bg-slate-950/80 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {folderTrail.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  playUiClick('soft');
                                  setFolderTrail((prev) => prev.slice(0, -1));
                                }}
                                aria-label="Go up one folder"
                                className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                              >
                                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                              {folderTrail[folderTrail.length - 1]?.name || 'My Drive'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              playUiClick('confirm');
                              const curr = folderTrail[folderTrail.length - 1] || {
                                id: 'root',
                                name: 'My Drive',
                              };
                              onSelectDriveFolder({ id: curr.id, name: curr.name });
                              setFolderPickerOpen(false);
                            }}
                            className="px-2.5 py-1 text-[11px] font-bold rounded-md bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white shrink-0 cursor-pointer"
                          >
                            Use This Folder
                          </button>
                        </div>

                        {/* Folder List */}
                        <div className="max-h-44 overflow-y-auto studio-scroll divide-y divide-slate-100 dark:divide-slate-800/80 border border-slate-200/80 dark:border-slate-800 rounded-lg">
                          {browseLoading ? (
                            <div className="p-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              <span>Loading folders…</span>
                            </div>
                          ) : browseError ? (
                            <div className="p-3 text-[11px] text-rose-600 dark:text-rose-400">
                              {browseError}
                            </div>
                          ) : !browseData || browseData.folders.length === 0 ? (
                            <div className="p-3 text-[11px] text-slate-500 text-center">
                              No subfolders here. Click <strong>Use This Folder</strong> or create one below.
                            </div>
                          ) : (
                            browseData.folders.map((folder) => {
                              const isSelected = driveRootFolderId === folder.id;
                              return (
                                <div
                                  key={folder.id}
                                  className={`px-2.5 py-2 flex items-center justify-between gap-2 ${
                                    isSelected
                                      ? 'bg-amber-50/70 dark:bg-amber-950/25'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playUiClick('soft');
                                      setFolderTrail((prev) => [
                                        ...prev,
                                        { id: folder.id, name: folder.name },
                                      ]);
                                    }}
                                    className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
                                  >
                                    <Folder
                                      className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span className="text-xs font-medium text-slate-800 dark:text-slate-100 truncate">
                                      {folder.name}
                                    </span>
                                    <ChevronRight
                                      className="w-3 h-3 text-slate-400 shrink-0"
                                      aria-hidden="true"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      playUiClick('confirm');
                                      onSelectDriveFolder({ id: folder.id, name: folder.name });
                                      setFolderPickerOpen(false);
                                    }}
                                    className={`px-2 py-1 text-[11px] font-semibold rounded-md shrink-0 cursor-pointer ${
                                      isSelected
                                        ? 'bg-emerald-600 text-white'
                                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                  >
                                    {isSelected ? 'Active' : 'Use'}
                                  </button>
                                </div>
                              );
                            })
                          )}
                        </div>

                        {/* Create New Folder Inside Current Directory */}
                        {onRequestCreateDriveFolder && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={newFolderName}
                              onChange={(e) => setNewFolderName(e.target.value)}
                              placeholder="New folder (e.g. AvEsLuTion_Chibi_Studio)"
                              aria-label="New Google Drive folder name"
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                            />
                            <button
                              type="button"
                              disabled={!sanitizeDriveFolderName(newFolderName)}
                              onClick={() => {
                                const safeName = sanitizeDriveFolderName(newFolderName);
                                if (!safeName) return;
                                playUiClick('confirm');
                                const curr = folderTrail[folderTrail.length - 1] || {
                                  id: 'root',
                                  name: 'My Drive',
                                };
                                onRequestCreateDriveFolder(safeName, curr.id, curr.name, () => {
                                  setNewFolderName('');
                                  setFolderPickerOpen(false);
                                });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                              Create
                            </button>
                          </div>
                        )}

                        {/* Or Paste a Drive Folder URL / ID */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={manualFolderInput}
                              onChange={(e) => {
                                setManualFolderInput(e.target.value);
                                setManualFolderError(null);
                              }}
                              placeholder="Or paste Drive folder link / ID"
                              aria-label="Paste Google Drive folder link or ID"
                              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                            />
                            <button
                              type="button"
                              disabled={!manualFolderInput.trim()}
                              onClick={() => {
                                const parsed = parseDriveFolderId(manualFolderInput);
                                if (!parsed) {
                                  setManualFolderError(
                                    'Paste a valid Google Drive folder URL or folder ID.',
                                  );
                                  return;
                                }
                                playUiClick('confirm');
                                onSelectDriveFolder({
                                  id: parsed,
                                  name: parsed === 'root' ? 'My Drive' : 'Selected Drive Folder',
                                });
                                setManualFolderInput('');
                                setManualFolderError(null);
                                setFolderPickerOpen(false);
                              }}
                              className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 shrink-0 cursor-pointer"
                            >
                              Set
                            </button>
                          </div>
                          {manualFolderError && (
                            <p className="text-[11px] text-rose-600 dark:text-rose-400">
                              {manualFolderError}
                            </p>
                          )}
                          {driveHasCustomFolder && (
                            <button
                              type="button"
                              onClick={() => {
                                playUiClick('soft');
                                onSelectDriveFolder(null);
                                setFolderPickerOpen(false);
                              }}
                              className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                            >
                              Reset to default studio folder
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {onSyncActiveToDrive && driveFolderAccessible && (
                        <button
                          type="button"
                          disabled={driveSyncing}
                          onClick={() => {
                            playUiClick('confirm');
                            onSyncActiveToDrive();
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          {driveSyncing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>{driveSyncing ? 'Syncing Episode…' : 'Sync Active Episode to Drive'}</span>
                        </button>
                      )}
                      {onRefreshDriveEpisodes && (
                        <button
                          type="button"
                          disabled={driveLoading}
                          onClick={() => {
                            playUiClick('soft');
                            onRefreshDriveEpisodes();
                          }}
                          aria-label="Refresh Drive episodes"
                          title="Refresh Drive episodes"
                          className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${driveLoading ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {driveError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-relaxed">
                    {driveError}
                  </p>
                )}
              </div>

              {/* Remote Episodes List */}
              {driveConnected && driveFolderAccessible && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Drive episodes/ Folder
                    </h3>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {visibleDriveEpisodes.length}
                      {searchQuery.trim() ? ` / ${driveEpisodes.length}` : ''} episode
                      {visibleDriveEpisodes.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  {driveLoading && driveEpisodes.length === 0 ? (
                    <div className="p-6 rounded-xl border border-slate-200/80 dark:border-slate-800 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Loading Drive episodes…</span>
                    </div>
                  ) : driveEpisodes.length === 0 ? (
                    <div className="p-5 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-1.5">
                      <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        No episodes in Drive yet
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Click <strong>Sync Active Episode to Drive</strong> above to save your current episode into{' '}
                        <span className="font-mono">episodes/</span> with a lightweight{' '}
                        <span className="font-mono">episode.manifest.json</span>.
                      </p>
                    </div>
                  ) : visibleDriveEpisodes.length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                      No Drive episodes match “{searchQuery}”.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border border-slate-200/85 dark:border-slate-800/85 rounded-xl overflow-hidden">
                      {visibleDriveEpisodes.map((ep) => (
                        <div
                          key={ep.folderId}
                          className="p-3.5 bg-white dark:bg-slate-900/40 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {ep.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                              <span className="font-mono">{ep.slug}</span> · {ep.setCount} scenes · {ep.spriteCount} cast
                              {ep.durationSec ? ` · ${ep.durationSec}s` : ''}
                            </div>
                            {ep.latestReceipt && (
                              <div className="inline-flex items-center gap-1 text-[10px] font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                <span>Rendered {ep.latestReceipt.totalFrames}f · QA Pass</span>
                              </div>
                            )}
                          </div>
                          {onOpenDriveEpisode && (
                            <button
                              type="button"
                              disabled={driveLoading}
                              onClick={() => {
                                playUiClick('confirm');
                                onOpenDriveEpisode(ep.slug);
                                onClose();
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white shrink-0 cursor-pointer disabled:opacity-60"
                            >
                              Open
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          ) : (
            <>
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
                        9 painted scenes · 9 chibi cast sprites · 42.3s narrated VO · full Stage Plan &amp; SFX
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
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                    Your Local Workspace
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {visibleLocalProjects.length}
                    {searchQuery.trim() ? ` / ${projects.length}` : ''}
                  </span>
                </div>
                {visibleLocalProjects.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center text-xs text-slate-500">
                    No local episodes match “{searchQuery}”.
                  </div>
                ) : (
                  <div
                    data-testid="local-projects-list"
                    className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border border-slate-200/85 dark:border-slate-800/85 rounded-xl overflow-hidden"
                  >
                    {visibleLocalProjects.map((proj) => {
                      const isActive = proj.id === activeProjectId;
                      const isRenaming = renamingId === proj.id;
                      return (
                        <div
                          key={proj.id}
                          data-testid={`local-project-row-${proj.id}`}
                          className={`p-3.5 flex items-center justify-between gap-2.5 ${
                            isActive
                              ? 'bg-amber-50/70 dark:bg-amber-950/20'
                              : 'bg-white dark:bg-slate-900/40'
                          }`}
                        >
                          {isRenaming ? (
                            <div className="flex-1 min-w-0 flex items-center gap-1.5">
                              <input
                                type="text"
                                data-testid="rename-project-input"
                                aria-label="Rename episode"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !isImeComposingEvent(e)) {
                                    e.preventDefault();
                                    commitRename(proj.id);
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    e.nativeEvent.stopImmediatePropagation?.();
                                    setRenamingId(null);
                                    setRenameDraft('');
                                  }
                                }}
                                className="flex-1 min-w-0 px-2.5 py-1 text-xs font-semibold rounded-md border border-amber-500 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none"
                              />
                              <button
                                type="button"
                                data-testid="rename-project-save-btn"
                                onClick={() => commitRename(proj.id)}
                                aria-label="Save episode name"
                                className="p-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer shrink-0"
                              >
                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(null);
                                  setRenameDraft('');
                                }}
                                aria-label="Cancel rename"
                                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          ) : (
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
                                {proj.driveSync?.storageMode === 'drive' ? ' · Drive' : ''}
                                {isActive ? ' · Active' : ''}
                              </div>
                            </button>
                          )}

                          {!isRenaming && (
                            <div className="flex items-center gap-1 shrink-0">
                              {onRenameProject && (
                                <button
                                  type="button"
                                  data-testid={`rename-project-btn-${proj.id}`}
                                  onClick={() => {
                                    playUiClick('soft');
                                    setRenamingId(proj.id);
                                    setRenameDraft(proj.name);
                                  }}
                                  aria-label={`Rename ${proj.name}`}
                                  title="Quick rename"
                                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                                </button>
                              )}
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
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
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
            </>
          )}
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
    </dialog>
  );
}
