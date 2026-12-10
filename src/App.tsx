/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChibiProject,
  DriveEpisodeSummary,
  FormatSettings,
  HeroTrack,
  ShotOverlay,
  SpriteAsset,
  StageActor,
  StoryBible,
  StudioMode,
  ThemeMode,
  VoSettings,
  WorkMode,
} from './types/studio';
import {
  CLEOPATRA_SAMPLE_ID,
  CURATED_HERO_TRACKS,
  SUN_WUKONG_SAMPLE_ID,
  buildSetAssetsFromBible,
  buildSpriteAssetsFromBible,
  createBlankProjectFromPreset,
  createHerculesSampleProject,
  loadCleopatraWorkingSample,
  loadSunWukongWorkingSample,
} from './data/sampleProjects';
import { alignCaptionsFromSegments } from './utils/captionAligner';
import {
  alignCaptionsToMasterAudio,
  analyzeAudioDataUrlInBrowser,
  analyzeAudioEnvelope,
  parseSrtOrVttCaptions,
} from './utils/audioSync';
import { loadProjectsFromIdb, saveProjectsToIdb } from './utils/projectStorage';
import {
  DriveConflictClientError,
  createDriveFolderClient,
  fetchDriveStatus,
  getSelectedDriveRootFolder,
  initDriveAuth,
  listDriveEpisodesClient,
  loadDriveEpisodeAsProject,
  saveProjectToDrive,
  setSelectedDriveRootFolder,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  type DriveRootFolderPref,
} from './utils/driveStorage';
import { sanitizeEpisodeSlug } from './utils/episodeManifest';
import {
  analyzeSmartChroma,
  cloneCharacterExpression,
  type ExpressionVariant,
} from './utils/chromaGuard';
import { DEFAULT_ALPHA_CONFIG } from './utils/alphaProcessor';
import { renderProceduralChibiDataUrl, renderProceduralSetDataUrl } from './utils/proceduralArt';
import { playUiClick, setUiSfxEnabled } from './utils/sfx';
import {
  createHistoryStack,
  recordHistorySnapshot,
  stepRedo,
  stepUndo,
  type HistoryStack,
} from './utils/historyStack';
import { importEpisodeZipBytes } from './utils/zip';
import {
  hasUnsyncedDriveChanges,
  isDriveAuthExpiredError,
  type PreFlightDeepLink,
} from './utils/editorSpeedups';
import { runWithViewTransition, syncDocumentColorScheme } from './utils/modernWeb';
import { TopBar } from './components/TopBar';
import { ProjectsDrawer } from './components/ProjectsDrawer';
import { DriveConfirmModal, type DriveConfirmPayload } from './components/DriveConfirmModal';
import { LiveChibiPreview } from './components/LiveChibiPreview';
import { HeroSelectionPanel } from './components/HeroSelectionPanel';
import { Step1HeroLaunchpad } from './components/Step1HeroLaunchpad';
import { Step2StoryBlueprint } from './components/Step2StoryBlueprint';
import { Step3ScenePlanner } from './components/Step3ScenePlanner';
import { Step2ArtStudio } from './components/Step2ArtStudio';
import { Step5StagePlanner } from './components/Step5StagePlanner';
import { Step3ProductionHub } from './components/Step3ProductionHub';
import { Step6StageEditor } from './components/Step6StageEditor';
import { Step6Export } from './components/Step6Export';
import {
  buildStarterStoryBibleFromIdea,
  extractHeroDisplayName,
  type HeroIdeaSuggestion,
  type ParsedEpisodePack,
  type ParsedScenePlanResult,
  type ParsedStagePlacementPlan,
} from './utils/geminiBridge';

const STORAGE_KEY = 'aveslution_chibi_studio_projects_v43';
const THEME_KEY = 'aveslution_chibi_studio_theme_v2';

function stripProceduralMediaForStorage(projects: ChibiProject[]): ChibiProject[] {
  return projects.map((p) => {
    const sprites: Record<string, SpriteAsset> = {};
    for (const [id, sp] of Object.entries(p.sprites)) {
      sprites[id] =
        sp.source === 'procedural'
          ? { ...sp, rawDataUrl: undefined, cleanDataUrl: undefined }
          : sp;
    }
    const sets: ChibiProject['sets'] = {};
    for (const [id, st] of Object.entries(p.sets)) {
      sets[id] = st.source === 'procedural' ? { ...st, dataUrl: undefined } : st;
    }
    return { ...p, sprites, sets };
  });
}

function hydrateProjectMedia(project: ChibiProject): ChibiProject {
  const sprites = { ...project.sprites };
  for (const char of project.storyBible.characters) {
    const existing = sprites[char.id];
    const chroma = analyzeSmartChroma(char);
    if (!existing) {
      sprites[char.id] = {
        id: char.id,
        label: char.name.toUpperCase(),
        rawDataUrl: renderProceduralChibiDataUrl(char.id, char.name, {
          chromaBg: chroma.effective,
        }),
        cleanDataUrl: renderProceduralChibiDataUrl(char.id, char.name, {
          chromaBg: 'transparent',
        }),
        config: { ...DEFAULT_ALPHA_CONFIG },
        audit: {
          passed: true,
          status: 'PASS',
          keyDetected: chroma.effective,
          rimSpillPixels: 0,
          rimSpillPct: 0,
          whiteHaloPct: 0.4,
          eyeZonePreserved: true,
          trappedPocketsRemoved: 0,
          notes: ['Pre-verified procedural RGBA sprite.'],
        },
        source: 'procedural',
      };
    } else if (!existing.cleanDataUrl || !existing.rawDataUrl) {
      sprites[char.id] = {
        ...existing,
        rawDataUrl:
          existing.rawDataUrl ||
          renderProceduralChibiDataUrl(char.id, char.name, {
            chromaBg: chroma.effective,
          }),
        cleanDataUrl:
          existing.cleanDataUrl ||
          renderProceduralChibiDataUrl(char.id, char.name, {
            chromaBg: 'transparent',
          }),
      };
    }
  }

  const sets = { ...project.sets };
  for (const loc of project.storyBible.locations) {
    const existing = sets[loc.id];
    if (!existing || !existing.dataUrl) {
      sets[loc.id] = {
        id: loc.id,
        name: loc.name,
        lighting: loc.lighting,
        dataUrl: existing?.dataUrl || renderProceduralSetDataUrl(loc.id, loc.lighting),
        source: existing?.source || 'procedural',
      };
    }
  }

  return { ...project, sprites, sets };
}

function loadInitialProjects(): ChibiProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ChibiProject[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(hydrateProjectMedia);
      }
    }
  } catch {
    // Fallback to clean Hercules demo
  }
  return [createHerculesSampleProject()];
}

export default function App() {
  const [projects, setProjects] = useState<ChibiProject[]>(() => loadInitialProjects());
  const [activeProjectId, setActiveProjectId] = useState<string>(() => projects[0]?.id ?? '');
  const [activeStep, setActiveStep] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const s = Number(params.get('step'));
    return s >= 1 && s <= 9 ? s : 1;
  });
  const [suggestedIdeas, setSuggestedIdeas] = useState<HeroIdeaSuggestion[]>([]);
  const [selectedIdeaTitle, setSelectedIdeaTitle] = useState<string | null>(null);
  const [hasExplicitHeroSelection, setHasExplicitHeroSelection] = useState<boolean>(false);
  const [stagePlannedIds, setStagePlannedIds] = useState<Record<string, boolean>>({});
  const studioMode: StudioMode = 'simple';
  const workMode: WorkMode = 'offline';
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(true);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'local' | 'drive'>('local');
  const [loadingSampleId, setLoadingSampleId] = useState<'cleopatra' | 'wukong' | null>(null);
  const [justSaved, setJustSaved] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0.45);
  const [selectedShotIndex, setSelectedShotIndex] = useState<number>(0);
  const [selectedActorIndex, setSelectedActorIndex] = useState<number>(0);
  const [selectedOverlayIndex, setSelectedOverlayIndex] = useState<number | null>(null);
  const [voWaveform, setVoWaveform] = useState<number[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  // Google Drive Closed-Loop Sync State
  const [driveConnected, setDriveConnected] = useState<boolean>(false);
  const [driveAuthMode, setDriveAuthMode] = useState<'bearer_oauth' | 'service_account' | 'none'>('none');
  const [driveUserEmail, setDriveUserEmail] = useState<string | null>(null);
  const [driveRootFolderId, setDriveRootFolderId] = useState<string | null>(
    () => getSelectedDriveRootFolder()?.id || null,
  );
  const [driveRootFolderName, setDriveRootFolderName] = useState<string | null>(
    () => getSelectedDriveRootFolder()?.name || null,
  );
  const [driveFolderAccessible, setDriveFolderAccessible] = useState<boolean>(true);
  const [driveHasCustomFolder, setDriveHasCustomFolder] = useState<boolean>(
    () => Boolean(getSelectedDriveRootFolder()),
  );
  const [driveEpisodes, setDriveEpisodes] = useState<DriveEpisodeSummary[]>([]);
  const [driveLoading, setDriveLoading] = useState<boolean>(false);
  const [driveSyncing, setDriveSyncing] = useState<boolean>(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveSessionExpired, setDriveSessionExpired] = useState<boolean>(false);
  const [driveConfirmRequest, setDriveConfirmRequest] = useState<DriveConfirmPayload | null>(null);
  const [exportBusy, setExportBusy] = useState<boolean>(false);
  const [deepLinkTarget, setDeepLinkTarget] = useState<PreFlightDeepLink | null>(null);

  // Per-project bounded Undo / Redo history stack
  const historyMapRef = useRef<Map<string, HistoryStack<ChibiProject>>>(new Map());
  const [, setHistoryVersion] = useState(0);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0];
  const activeHistory = historyMapRef.current.get(activeProject.id) || createHistoryStack<ChibiProject>();
  const canUndo = activeHistory.past.length > 0;
  const canRedo = activeHistory.future.length > 0;

  // Scroll to top when switching wizard steps so each step opens cleanly above the fold
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeStep]);

  // Sync Tailwind v4 dark class, root CSS color-scheme, and <meta name="color-scheme">
  useEffect(() => {
    syncDocumentColorScheme(theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const navigateToStep = useCallback((nextStep: number) => {
    runWithViewTransition(() => {
      setActiveStep(nextStep);
    });
  }, []);

  // Hydrate full projects (45 scenes, 36 sprites, VO audio) from IndexedDB on mount
  const [idbReady, setIdbReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadProjectsFromIdb()
      .then((stored) => {
        if (cancelled) return;
        if (stored && stored.length > 0) {
          const hydrated = stored.map(hydrateProjectMedia);
          setProjects(hydrated);
          setActiveProjectId((curr) =>
            hydrated.some((p) => p.id === curr) ? curr : hydrated[0].id,
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIdbReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist projects to IndexedDB (unlimited media) + lightweight metadata mirror in localStorage
  useEffect(() => {
    if (idbReady) {
      saveProjectsToIdb(projects);
    }
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(stripProceduralMediaForStorage(projects)),
      );
    } catch {
      // IndexedDB handles large 45-scene + 36-sprite bundles cleanly even if localStorage quota is full
    }
  }, [projects, idbReady]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  const refreshDriveState = useCallback(async () => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      const status = await fetchDriveStatus();
      const accessible = status.folderAccessible !== false;
      setDriveConnected(Boolean(status.connected));
      setDriveAuthMode(status.authMode || 'none');
      setDriveRootFolderId(status.rootFolderId || null);
      setDriveRootFolderName(status.rootFolderName || null);
      setDriveFolderAccessible(accessible);
      if (status.error) {
        setDriveError(status.error);
        if (isDriveAuthExpiredError(status.error)) {
          setDriveSessionExpired(true);
          setDriveConnected(false);
        }
      } else if (status.connected) {
        setDriveSessionExpired(false);
      }
      if (status.connected && accessible) {
        const list = await listDriveEpisodesClient();
        setDriveEpisodes(list);
      } else {
        setDriveEpisodes([]);
      }
    } catch (err) {
      if (isDriveAuthExpiredError(err)) {
        setDriveSessionExpired(true);
        setDriveConnected(false);
      }
      setDriveError(err instanceof Error ? err.message : 'Unable to refresh Google Drive episodes.');
    } finally {
      setDriveLoading(false);
    }
  }, []);

  // Initialize Firebase Google Drive auth state & check server-side Service Account on mount
  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (user) => {
        setDriveUserEmail(user.email || null);
        void refreshDriveState();
      },
      () => {
        setDriveUserEmail(null);
        void fetchDriveStatus()
          .then((status) => {
            const accessible = status.folderAccessible !== false;
            setDriveConnected(Boolean(status.connected));
            setDriveAuthMode(status.authMode || 'none');
            setDriveRootFolderId(status.rootFolderId || null);
            setDriveRootFolderName(status.rootFolderName || null);
            setDriveFolderAccessible(accessible);
            if (status.connected && accessible) {
              return listDriveEpisodesClient().then(setDriveEpisodes).catch(() => {});
            }
            setDriveEpisodes([]);
          })
          .catch(() => {});
      },
    );
    return () => unsubscribe();
  }, [refreshDriveState]);

  const handleSelectDriveFolder = useCallback(
    async (folder: DriveRootFolderPref | null) => {
      setSelectedDriveRootFolder(folder);
      setDriveHasCustomFolder(Boolean(folder));
      setDriveRootFolderId(folder?.id || null);
      setDriveRootFolderName(folder?.name || null);
      await refreshDriveState();
      showToast(
        folder
          ? `Google Drive starting folder set to "${folder.name}".`
          : 'Reset Google Drive starting folder to default.',
      );
    },
    [refreshDriveState, showToast],
  );

  const handleRequestCreateDriveFolder = useCallback(
    (name: string, parentId: string, parentName: string, onCreated?: () => void) => {
      setDriveConfirmRequest({
        title: 'Create New Google Drive Folder?',
        description: `This will create "${name}" inside "${parentName}" and set it as your starting Google Drive workspace folder.`,
        targetPath: `${parentName}/${name}/`,
        affectedItems: [
          `New folder: ${name}`,
          'Will store episodes/ manifests, assets, and rendered outputs when you sync',
        ],
        confirmLabel: 'Create & Use Folder',
        onConfirm: () => {
          setDriveConfirmRequest(null);
          setDriveLoading(true);
          setDriveError(null);
          void createDriveFolderClient(name, parentId)
            .then(async (created) => {
              setSelectedDriveRootFolder({ id: created.id, name: created.name });
              setDriveHasCustomFolder(true);
              setDriveRootFolderId(created.id);
              setDriveRootFolderName(created.name);
              await refreshDriveState();
              onCreated?.();
              showToast(`Created and selected "${created.name}" in Google Drive.`);
            })
            .catch((err) => {
              if (isDriveAuthExpiredError(err)) {
                setDriveSessionExpired(true);
                setDriveConnected(false);
              }
              const msg =
                err instanceof Error ? err.message : 'Could not create Google Drive folder.';
              setDriveError(msg);
              showToast(msg);
            })
            .finally(() => {
              setDriveLoading(false);
            });
        },
      });
    },
    [refreshDriveState, showToast],
  );

  const handleDriveSignIn = useCallback(async () => {
    setDriveLoading(true);
    setDriveError(null);
    try {
      const { user } = await signInWithGoogleDrive();
      setDriveUserEmail(user.email || null);
      setDriveSessionExpired(false);
      await refreshDriveState();
      showToast(`Connected Google Drive${user.email ? ` (${user.email})` : ''}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Drive sign-in failed.';
      setDriveError(msg);
    } finally {
      setDriveLoading(false);
    }
  }, [refreshDriveState, showToast]);

  const handleDriveSignOut = useCallback(async () => {
    await signOutGoogleDrive();
    setDriveConnected(false);
    setDriveSessionExpired(false);
    setDriveAuthMode('none');
    setDriveUserEmail(null);
    setDriveEpisodes([]);
    setDriveError(null);
    showToast('Signed out of Google Drive.');
  }, [showToast]);

  const handleOpenDriveEpisode = useCallback(
    async (slug: string) => {
      setDriveLoading(true);
      setDriveError(null);
      try {
        const baseTemplate = createHerculesSampleProject();
        const loaded = hydrateProjectMedia(await loadDriveEpisodeAsProject(slug, baseTemplate));
        setProjects((prev) => [loaded, ...prev.filter((p) => p.id !== loaded.id)]);
        setActiveProjectId(loaded.id);
        setSelectedIdeaTitle(null);
        setHasExplicitHeroSelection(true);
        setVoWaveform([]);
        setCurrentTime(0.2);
        setSelectedShotIndex(0);
        setSelectedActorIndex(0);
        setSelectedOverlayIndex(null);
        showToast(`Opened "${loaded.name}" from Google Drive.`);
      } catch (err) {
        if (isDriveAuthExpiredError(err)) {
          setDriveSessionExpired(true);
          setDriveConnected(false);
        }
        const msg = err instanceof Error ? err.message : 'Failed to open Drive episode.';
        setDriveError(msg);
        showToast(msg);
      } finally {
        setDriveLoading(false);
      }
    },
    [showToast],
  );

  const executeSaveActiveToDrive = useCallback(
    async (proj: ChibiProject, forceOverwrite = false) => {
      setDriveSyncing(true);
      setDriveError(null);
      try {
        const saved = await saveProjectToDrive(proj, { forceOverwrite });
        setDriveSessionExpired(false);
        setProjects((prev) =>
          prev.map((item) =>
            item.id === proj.id
              ? {
                  ...item,
                  driveSync: {
                    slug: saved.slug,
                    folderId: saved.folderId,
                    outputFolderId: saved.outputFolderId,
                    manifestFileId: saved.manifestFileId,
                    lastSyncedAt: saved.manifest.updatedAt,
                    storageMode: 'drive',
                    lastReceipt: item.driveSync?.lastReceipt,
                  },
                }
              : item,
          ),
        );
        await refreshDriveState();
        showToast(
          `Synced to Drive (${saved.uploadedFiles} updated, ${saved.skippedUnchanged} unchanged).`,
        );
      } catch (err) {
        if (err instanceof DriveConflictClientError) {
          setDriveConfirmRequest({
            title: 'Google Drive Has a Newer Version',
            description:
              'Another session or headless agent updated this episode in Google Drive after your last sync. Choose whether to reload the latest Drive version or force overwrite (previous files are safely archived in 99_Archive/).',
            targetPath: `${driveRootFolderName || 'AvEsLuTion_Chibi_Studio'}/episodes/${err.slug}/`,
            affectedItems: [
              `Your last sync: ${err.expectedUpdatedAt}`,
              `Latest on Drive: ${err.remoteUpdatedAt}${err.remoteUpdatedBy ? ` (by ${err.remoteUpdatedBy})` : ''}`,
              'Force Overwrite archives the prior manifest & storyboard into 99_Archive/ first.',
            ],
            secondaryLabel: 'Reload from Drive',
            onSecondary: () => {
              setDriveConfirmRequest(null);
              void handleOpenDriveEpisode(err.slug);
            },
            confirmLabel: 'Force Overwrite',
            onConfirm: () => {
              setDriveConfirmRequest(null);
              void executeSaveActiveToDrive(proj, true);
            },
          });
          showToast('Drive conflict detected — choose Reload from Drive or Force Overwrite.');
          return;
        }
        if (isDriveAuthExpiredError(err)) {
          setDriveSessionExpired(true);
          setDriveConnected(false);
        }
        const msg = err instanceof Error ? err.message : 'Failed to sync episode to Google Drive.';
        setDriveError(msg);
        showToast(msg);
      } finally {
        setDriveSyncing(false);
      }
    },
    [driveRootFolderName, handleOpenDriveEpisode, refreshDriveState, showToast],
  );

  const handleRequestSyncActiveToDrive = useCallback(() => {
    if (!driveConnected) {
      setDrawerInitialTab('drive');
      setDrawerOpen(true);
      return;
    }
    const slug = sanitizeEpisodeSlug(
      activeProject.driveSync?.slug || activeProject.storyboard.meta.slug || activeProject.name,
    );
    const spriteCount = Object.keys(activeProject.sprites).length;
    const setCount = Object.keys(activeProject.sets).length;
    setDriveConfirmRequest({
      title: 'Sync Episode to Google Drive?',
      description: `This will create or update "${activeProject.name}" in your Google Drive studio workspace using an incremental SHA-256 diff so unchanged assets are skipped.`,
      targetPath: `${driveRootFolderName || 'AvEsLuTion_Chibi_Studio'}/episodes/${slug}/`,
      affectedItems: [
        'episode.manifest.json, storyboard.json, story_bible.json, vo_manifest.json & aligned_captions.json',
        `${spriteCount} cast sprite(s) in sprites/ & ${setCount} background scene(s) in sets/`,
        activeProject.vo.masterAudioDataUrl ? 'Master voiceover audio in vo/' : 'Voiceover metadata (no audio file attached)',
      ],
      confirmLabel: 'Sync to Drive',
      onConfirm: () => {
        setDriveConfirmRequest(null);
        void executeSaveActiveToDrive(activeProject);
      },
    });
  }, [activeProject, driveConnected, driveRootFolderName, executeSaveActiveToDrive]);

  const updateActiveProject = useCallback(
    (updater: (proj: ChibiProject) => ChibiProject) => {
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== activeProject.id) return p;
          const prevStack = historyMapRef.current.get(p.id) || createHistoryStack<ChibiProject>();
          historyMapRef.current.set(p.id, recordHistorySnapshot(prevStack, p));
          setHistoryVersion((v) => v + 1);
          return { ...updater(p), updatedAt: new Date().toISOString() };
        }),
      );
    },
    [activeProject.id],
  );

  const handleUndo = useCallback(() => {
    const stack = historyMapRef.current.get(activeProject.id);
    if (!stack || stack.past.length === 0) return;
    setProjects((prev) => {
      const curr = prev.find((p) => p.id === activeProject.id);
      if (!curr) return prev;
      const result = stepUndo(stack, curr);
      if (!result) return prev;
      historyMapRef.current.set(activeProject.id, result.stack);
      setHistoryVersion((v) => v + 1);
      return prev.map((p) => (p.id === activeProject.id ? result.value : p));
    });
    showToast('Undid last change.');
  }, [activeProject.id, showToast]);

  const handleRedo = useCallback(() => {
    const stack = historyMapRef.current.get(activeProject.id);
    if (!stack || stack.future.length === 0) return;
    setProjects((prev) => {
      const curr = prev.find((p) => p.id === activeProject.id);
      if (!curr) return prev;
      const result = stepRedo(stack, curr);
      if (!result) return prev;
      historyMapRef.current.set(activeProject.id, result.stack);
      setHistoryVersion((v) => v + 1);
      return prev.map((p) => (p.id === activeProject.id ? result.value : p));
    });
    showToast('Redid change.');
  }, [activeProject.id, showToast]);

  // Handlers
  const handleChangeFormat = (patch: Partial<FormatSettings>) => {
    updateActiveProject((p) => ({
      ...p,
      format: { ...p.format, ...patch },
    }));
  };

  const handleChangeMeta = (patch: Partial<ChibiProject['storyboard']['meta']>) => {
    updateActiveProject((p) => ({
      ...p,
      storyboard: {
        ...p.storyboard,
        meta: { ...p.storyboard.meta, ...patch },
      },
    }));
  };

  const handleUpdateStoryBible = (bible: StoryBible) => {
    updateActiveProject((p) => {
      const nextSprites: Record<string, SpriteAsset> = {};
      const spritePaths: Record<string, string> = {};
      const sheet: Array<{ id: string; label: string }> = [];

      for (const c of bible.characters) {
        spritePaths[c.id] = `sprites/${c.id}.png`;
        sheet.push({ id: c.id, label: c.name.toUpperCase() });
        const chroma = analyzeSmartChroma(c);
        const existingSprite = p.sprites[c.id];
        if (!existingSprite) {
          nextSprites[c.id] = {
            id: c.id,
            label: c.name.toUpperCase(),
            rawDataUrl: renderProceduralChibiDataUrl(c.id, c.name, {
              chromaBg: chroma.effective,
            }),
            cleanDataUrl: renderProceduralChibiDataUrl(c.id, c.name, {
              chromaBg: 'transparent',
            }),
            config: { ...DEFAULT_ALPHA_CONFIG },
            audit: {
              passed: true,
              status: 'PASS',
              keyDetected: chroma.effective,
              rimSpillPixels: 0,
              rimSpillPct: 0,
              whiteHaloPct: 0.4,
              eyeZonePreserved: true,
              trappedPocketsRemoved: 0,
              notes: [`Smart Chroma ${chroma.effective.toUpperCase()} verified.`],
            },
            source: 'procedural',
          };
        } else {
          nextSprites[c.id] = {
            ...existingSprite,
            label: c.name.toUpperCase(),
          };
        }
      }

      const nextSets: ChibiProject['sets'] = {};
      const customSets: Record<string, string> = {};
      for (const loc of bible.locations) {
        customSets[loc.id] = `sets/${loc.id}.png`;
        const existingSet = p.sets[loc.id];
        if (!existingSet) {
          nextSets[loc.id] = {
            id: loc.id,
            name: loc.name,
            lighting: loc.lighting,
            dataUrl: renderProceduralSetDataUrl(loc.id, loc.lighting),
            source: 'procedural',
          };
        } else {
          nextSets[loc.id] = {
            ...existingSet,
            name: loc.name,
            lighting: loc.lighting,
          };
        }
      }

      return {
        ...p,
        name: bible.story_title.trim() || p.name,
        storyBible: bible,
        sprites: nextSprites,
        sets: nextSets,
        storyboard: {
          ...p.storyboard,
          meta: { ...p.storyboard.meta, title: bible.story_title },
          sprites: spritePaths,
          custom_sets: customSets,
          character_sheet: sheet,
        },
      };
    });
  };

  const handleLoadTrackPreset = (track: HeroTrack, presetIndex: number) => {
    const trackInfo = CURATED_HERO_TRACKS.find((t) => t.id === track);
    const preset = trackInfo?.presets[presetIndex];
    if (!preset) return;
    if (preset.title === 'What If You Were Born as Hercules?') {
      const fresh = createHerculesSampleProject();
      fresh.id = activeProject.id;
      fresh.format = { ...activeProject.format };
      updateActiveProject(() => fresh);
      setCurrentTime(0.45);
      setSelectedShotIndex(0);
      setSelectedActorIndex(0);
      setSelectedOverlayIndex(null);
      showToast('Loaded Hercules (Heracles) full v4.3 sample episode.');
      return;
    }
    const created = createBlankProjectFromPreset(track, preset);
    created.id = activeProject.id;
    created.format = { ...activeProject.format };
    updateActiveProject(() => created);
    setCurrentTime(0.2);
    setSelectedShotIndex(0);
    setSelectedActorIndex(0);
    setSelectedOverlayIndex(null);
    showToast(`Loaded preset: ${preset.title}`);
  };

  const handleCreateFromTrackPreset = (track: HeroTrack, presetIndex: number) => {
    const trackInfo = CURATED_HERO_TRACKS.find((t) => t.id === track);
    const preset = trackInfo?.presets[presetIndex];
    if (!preset) return;
    const created =
      preset.title === 'What If You Were Born as Hercules?'
        ? { ...createHerculesSampleProject(), id: `proj-${Date.now()}` }
        : createBlankProjectFromPreset(track, preset);
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setSelectedIdeaTitle(null);
    setHasExplicitHeroSelection(false);
    setCurrentTime(0.2);
    setSelectedShotIndex(0);
    setSelectedActorIndex(0);
    setSelectedOverlayIndex(null);
    showToast(`Created project: ${created.name}`);
  };

  const handleApplyGeneratedHero = (hero: {
    title: string;
    premise: string;
    storyBible: StoryBible;
    segments?: ParsedEpisodePack['segments'];
    musicMood?: ParsedEpisodePack['musicMood'];
    audioActs?: ParsedEpisodePack['audioActs'];
    shots?: ParsedEpisodePack['shots'];
  }) => {
    const created = createBlankProjectFromPreset(activeProject.track, {
      title: hero.title,
      premise: hero.premise,
      storyBible: hero.storyBible,
    });
    created.id = activeProject.id;
    created.format = { ...activeProject.format };

    // Apply full All-in-One Episode Pack fields (VO Script, Music Mood/Acts, Storyboard Shots)
    if (hero.segments && hero.segments.length > 0) {
      created.vo = {
        ...created.vo,
        segments: hero.segments,
      };
      const aligned = alignCaptionsFromSegments(hero.segments, {
        wpm: created.format.wpm,
        maxWords: created.vo.maxWords,
        maxChars: created.vo.maxChars,
        leadInMs: created.vo.leadInMs,
        silenceRemove: created.vo.silenceRemove,
      });
      created.storyboard.captions = aligned.captions;
      created.storyboard.meta.duration = Math.max(
        aligned.totalDuration,
        hero.shots?.at(-1)?.end ?? aligned.totalDuration,
      );
    }

    if (hero.musicMood) {
      created.storyboard.meta.music_mood = hero.musicMood;
    }
    if (hero.audioActs && hero.audioActs.length > 0) {
      created.storyboard.audio_acts = hero.audioActs;
    }
    if (hero.shots && hero.shots.length > 0) {
      created.storyboard.shots = hero.shots;
      created.storyboard.meta.duration = Math.max(
        created.storyboard.meta.duration,
        hero.shots.at(-1)?.end ?? created.storyboard.meta.duration,
      );
    }

    updateActiveProject(() => created);
    setCurrentTime(0.2);
    setSelectedShotIndex(0);
    setSelectedActorIndex(0);
    setSelectedOverlayIndex(null);
    showToast(`Loaded episode pack: ${hero.title}`);
  };

  const handleSelectHeroIdea = (idea: HeroIdeaSuggestion) => {
    const heroName = extractHeroDisplayName(idea.title);
    let matchedPreset = false;
    for (const track of CURATED_HERO_TRACKS) {
      const presetIdx = track.presets.findIndex((p) =>
        p.title.toLowerCase().includes(heroName.toLowerCase()),
      );
      if (presetIdx !== -1) {
        handleLoadTrackPreset(track.id, presetIdx);
        matchedPreset = true;
        break;
      }
    }

    if (!matchedPreset) {
      const starterBible = buildStarterStoryBibleFromIdea(idea);
      handleApplyGeneratedHero({
        title: starterBible.story_title,
        premise:
          idea.hook ||
          `What if you were born as ${heroName}? Starter blueprint ready for Story Blueprint.`,
        storyBible: starterBible,
      });
    }

    setSelectedIdeaTitle(idea.title);
    setHasExplicitHeroSelection(true);
  };

  const handleSelectHeroPreset = (track: HeroTrack, presetIndex: number) => {
    const trackInfo = CURATED_HERO_TRACKS.find((t) => t.id === track);
    const preset = trackInfo?.presets[presetIndex];
    if (!preset) return;
    handleLoadTrackPreset(track, presetIndex);
    setSelectedIdeaTitle(preset.title);
    setHasExplicitHeroSelection(true);
  };

  const handleSelectCustomHero = (heroName: string) => {
    const cleanName = heroName.trim();
    if (!cleanName) return;
    const fullTitle = /^what if\b/i.test(cleanName)
      ? cleanName
      : `What If You Were Born as ${cleanName}?`;
    const displayName = extractHeroDisplayName(fullTitle);

    for (const track of CURATED_HERO_TRACKS) {
      const presetIdx = track.presets.findIndex((p) =>
        p.title.toLowerCase().includes(displayName.toLowerCase()),
      );
      if (presetIdx !== -1) {
        handleLoadTrackPreset(track.id, presetIdx);
        setSelectedIdeaTitle(track.presets[presetIdx].title);
        setHasExplicitHeroSelection(true);
        return;
      }
    }

    const starterBible = buildStarterStoryBibleFromIdea({ index: 1, title: fullTitle });
    handleApplyGeneratedHero({
      title: starterBible.story_title,
      premise: `What if you were born as ${displayName}? Ready to generate your Episode Pack in Story Blueprint.`,
      storyBible: starterBible,
    });
    setSelectedIdeaTitle(starterBible.story_title);
    setHasExplicitHeroSelection(true);
  };

  const handleUpdateSprite = useCallback(
    (id: string, patch: Partial<SpriteAsset>) => {
      updateActiveProject((p) => {
        const current = p.sprites[id];
        if (!current) return p;
        return {
          ...p,
          sprites: {
            ...p.sprites,
            [id]: { ...current, ...patch },
          },
        };
      });
    },
    [updateActiveProject],
  );

  const handleBatchUpdateSprites = useCallback(
    (patches: Record<string, Partial<SpriteAsset>>) => {
      updateActiveProject((p) => {
        const nextSprites = { ...p.sprites };
        let changed = false;
        for (const [id, patch] of Object.entries(patches)) {
          const current = nextSprites[id];
          if (current) {
            nextSprites[id] = { ...current, ...patch };
            changed = true;
          }
        }
        return changed ? { ...p, sprites: nextSprites } : p;
      });
    },
    [updateActiveProject],
  );

  const handleCloneExpression = (baseId: string, variant: ExpressionVariant) => {
    const baseChar = activeProject.storyBible.characters.find((c) => c.id === baseId);
    if (!baseChar) return;
    const cloned = cloneCharacterExpression(baseChar, variant);
    if (activeProject.storyBible.characters.some((c) => c.id === cloned.id)) {
      showToast(`Variant ${cloned.id} already exists in cast.`);
      return;
    }

    const chroma = analyzeSmartChroma(cloned);
    const rawDataUrl = renderProceduralChibiDataUrl(cloned.id, cloned.name, {
      chromaBg: chroma.effective,
    });
    const cleanDataUrl = renderProceduralChibiDataUrl(cloned.id, cloned.name, {
      chromaBg: 'transparent',
    });

    updateActiveProject((p) => ({
      ...p,
      storyBible: {
        ...p.storyBible,
        characters: [...p.storyBible.characters, cloned],
      },
      sprites: {
        ...p.sprites,
        [cloned.id]: {
          id: cloned.id,
          label: cloned.name.toUpperCase(),
          rawDataUrl,
          cleanDataUrl,
          config: { ...DEFAULT_ALPHA_CONFIG },
          audit: {
            passed: true,
            status: 'PASS',
            keyDetected: chroma.effective,
            rimSpillPixels: 0,
            rimSpillPct: 0,
            whiteHaloPct: 0.4,
            eyeZonePreserved: true,
            trappedPocketsRemoved: 0,
            notes: [`Zero-drift clone of ${baseId} (${variant}).`],
          },
          source: 'cloned',
        },
      },
      storyboard: {
        ...p.storyboard,
        sprites: { ...p.storyboard.sprites, [cloned.id]: `sprites/${cloned.id}.png` },
        character_sheet: [
          ...p.storyboard.character_sheet,
          { id: cloned.id, label: cloned.name.toUpperCase() },
        ],
      },
    }));
    showToast(`Cloned zero-drift variant: ${cloned.id}`);
  };

  const handleUploadSetImage = (setId: string, dataUrl: string) => {
    updateActiveProject((p) => {
      const curr = p.sets[setId];
      if (!curr) return p;
      return {
        ...p,
        sets: {
          ...p.sets,
          [setId]: { ...curr, dataUrl, source: 'uploaded' },
        },
      };
    });
    showToast(`Updated 16:9 set image: ${setId}`);
  };

  const handleUpdateVo = (patch: Partial<VoSettings>) => {
    updateActiveProject((p) => ({
      ...p,
      vo: { ...p.vo, ...patch },
    }));
  };

  const handleUploadVoiceoverFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = async () => {
        const audioDataUrl = String(reader.result || '');
        if (!audioDataUrl) return;

        let measuredDur = 0;
        let speechStartSec: number | undefined;
        let speechEndSec: number | undefined;
        let detectedPauses: ChibiProject['vo']['detectedPauses'];
        let pauseCenters: number[] | undefined;
        let peaks: number[] = [];

        try {
          const arrBuf = await file.arrayBuffer();
          const Ctx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (Ctx) {
            const ctx = new Ctx();
            const decoded = await ctx.decodeAudioData(arrBuf);
            const env = analyzeAudioEnvelope(decoded.getChannelData(0), decoded.sampleRate);
            measuredDur = env.durationSec;
            speechStartSec = env.speechStartSec;
            speechEndSec = env.speechEndSec;
            detectedPauses = env.pauses;
            pauseCenters = env.pauseCenters;
            peaks = env.peaks120;
            await ctx.close().catch(() => {});
          }
        } catch {
          // Fallback to HTMLAudioElement metadata below
        }

        if (!measuredDur || !Number.isFinite(measuredDur)) {
          measuredDur = await new Promise<number>((resolve) => {
            const audio = new Audio(audioDataUrl);
            audio.onloadedmetadata = () =>
              resolve(Number.isFinite(audio.duration) ? Number(audio.duration.toFixed(2)) : 0);
            audio.onerror = () => resolve(0);
          });
        }

        if (peaks.length > 0) setVoWaveform(peaks);

        updateActiveProject((p) => {
          const effectiveDur =
            measuredDur > 0.5
              ? measuredDur
              : Math.max(
                  1,
                  p.vo.segments.reduce((acc, s) => acc + s.durationSec, 0),
                );
          const safeStart = speechStartSec ?? 0;
          const safeEnd = speechEndSec && speechEndSec > safeStart + 0.5 ? speechEndSec : effectiveDur;

          const aligned = alignCaptionsToMasterAudio(p.vo.segments, {
            totalDurationSec: effectiveDur,
            speechStartSec: safeStart,
            speechEndSec: safeEnd,
            pauses: detectedPauses,
            pauseCenters,
            maxWords: p.vo.maxWords,
            maxChars: p.vo.maxChars,
            leadInMs: p.vo.leadInMs,
            offsetSec: 0,
            stretch: 1,
          });

          const nextSegs = aligned.updatedSegments.map((seg, i) => ({
            ...seg,
            audioDataUrl: i === 0 ? audioDataUrl : seg.audioDataUrl,
            audioFileName: i === 0 ? file.name : seg.audioFileName,
          }));

          return {
            ...p,
            vo: {
              ...p.vo,
              segments: nextSegs,
              masterAudioDataUrl: audioDataUrl,
              masterAudioFileName: file.name,
              masterDurationSec: effectiveDur,
              captionOffsetSec: 0,
              captionStretch: 1,
              speechStartSec: safeStart,
              speechEndSec: safeEnd,
              detectedPauseTimes: pauseCenters,
              detectedPauses,
            },
            storyboard: {
              ...p.storyboard,
              meta: {
                ...p.storyboard.meta,
                duration: Number(Math.max(effectiveDur, aligned.totalDuration).toFixed(2)),
              },
              captions: aligned.captions,
            },
          };
        });

        showToast(
          `Synced voiceover "${file.name}"${measuredDur ? ` (${measuredDur.toFixed(1)}s)` : ''}${
            pauseCenters?.length ? ` · ${pauseCenters.length} speech pauses locked!` : ' onto Live Stage!'
          }`,
        );
      };
      reader.readAsDataURL(file);
    },
    [updateActiveProject, showToast],
  );

  const handleClearVoiceover = useCallback(() => {
    setVoWaveform([]);
    updateActiveProject((p) => ({
      ...p,
      vo: {
        ...p.vo,
        masterAudioDataUrl: undefined,
        masterAudioFileName: undefined,
        masterDurationSec: undefined,
        captionOffsetSec: 0,
        captionStretch: 1,
        speechStartSec: undefined,
        speechEndSec: undefined,
        detectedPauseTimes: undefined,
        detectedPauses: undefined,
        segments: p.vo.segments.map((s) => ({
          ...s,
          audioDataUrl: undefined,
        })),
      },
    }));
    showToast('Cleared voiceover audio from stage.');
  }, [updateActiveProject, showToast]);

  const handleRealignCaptions = useCallback(async () => {
    let analyzedEnv: Awaited<ReturnType<typeof analyzeAudioDataUrlInBrowser>> = null;
    if (
      activeProject.vo.masterAudioDataUrl &&
      (!activeProject.vo.detectedPauses || activeProject.vo.detectedPauses.length === 0)
    ) {
      analyzedEnv = await analyzeAudioDataUrlInBrowser(activeProject.vo.masterAudioDataUrl);
      if (analyzedEnv?.peaks120.length) {
        setVoWaveform(analyzedEnv.peaks120);
      }
    }

    updateActiveProject((p) => {
      const effectiveDur = analyzedEnv?.durationSec || p.vo.masterDurationSec;
      const effectiveStart = analyzedEnv?.speechStartSec ?? p.vo.speechStartSec ?? 0;
      const effectiveEnd = analyzedEnv?.speechEndSec ?? p.vo.speechEndSec ?? effectiveDur;
      const effectivePauses = analyzedEnv?.pauses ?? p.vo.detectedPauses;
      const effectivePauseCenters = analyzedEnv?.pauseCenters ?? p.vo.detectedPauseTimes;

      if (effectiveDur && effectiveDur > 1) {
        const aligned = alignCaptionsToMasterAudio(p.vo.segments, {
          totalDurationSec: effectiveDur,
          speechStartSec: effectiveStart,
          speechEndSec: effectiveEnd,
          pauses: effectivePauses,
          pauseCenters: effectivePauseCenters,
          maxWords: p.vo.maxWords,
          maxChars: p.vo.maxChars,
          leadInMs: p.vo.leadInMs,
          offsetSec: p.vo.captionOffsetSec ?? 0,
          stretch: p.vo.captionStretch ?? 1,
        });
        return {
          ...p,
          vo: {
            ...p.vo,
            segments: aligned.updatedSegments,
            masterDurationSec: effectiveDur,
            speechStartSec: effectiveStart,
            speechEndSec: effectiveEnd,
            detectedPauses: effectivePauses,
            detectedPauseTimes: effectivePauseCenters,
          },
          storyboard: {
            ...p.storyboard,
            meta: {
              ...p.storyboard.meta,
              duration: Math.max(aligned.totalDuration, p.storyboard.shots.at(-1)?.end ?? 10),
            },
            captions: aligned.captions,
          },
        };
      }
      const aligned = alignCaptionsFromSegments(p.vo.segments, {
        wpm: p.format.wpm,
        maxWords: p.vo.maxWords,
        maxChars: p.vo.maxChars,
        leadInMs: p.vo.leadInMs,
        silenceRemove: p.vo.silenceRemove,
      });
      return {
        ...p,
        storyboard: {
          ...p.storyboard,
          meta: {
            ...p.storyboard.meta,
            duration: Math.max(aligned.totalDuration, p.storyboard.shots.at(-1)?.end ?? 10),
          },
          captions: aligned.captions,
        },
      };
    });
    showToast('Precision-synced captions to voiceover pauses with 0 missing words.');
  }, [activeProject.vo.masterAudioDataUrl, activeProject.vo.detectedPauses, updateActiveProject, showToast]);

  const handleUpdateCaptionSync = useCallback(
    (patch: { offsetSec?: number; stretch?: number; reset?: boolean }) => {
      updateActiveProject((p) => {
        const nextOffset = patch.reset ? 0 : patch.offsetSec ?? p.vo.captionOffsetSec ?? 0;
        const nextStretch = patch.reset ? 1 : patch.stretch ?? p.vo.captionStretch ?? 1;

        if (p.vo.masterDurationSec && p.vo.masterDurationSec > 1) {
          const aligned = alignCaptionsToMasterAudio(p.vo.segments, {
            totalDurationSec: p.vo.masterDurationSec,
            speechStartSec: p.vo.speechStartSec ?? 0,
            speechEndSec: p.vo.speechEndSec ?? p.vo.masterDurationSec,
            pauses: p.vo.detectedPauses,
            pauseCenters: p.vo.detectedPauseTimes,
            maxWords: p.vo.maxWords,
            maxChars: p.vo.maxChars,
            leadInMs: p.vo.leadInMs,
            offsetSec: nextOffset,
            stretch: nextStretch,
          });
          return {
            ...p,
            vo: {
              ...p.vo,
              segments: aligned.updatedSegments,
              captionOffsetSec: nextOffset,
              captionStretch: nextStretch,
            },
            storyboard: {
              ...p.storyboard,
              captions: aligned.captions,
            },
          };
        }

        const totalEst = Math.max(
          1,
          p.vo.segments.reduce((acc, s) => acc + s.durationSec + s.gap_after, 0),
        );
        const aligned = alignCaptionsToMasterAudio(p.vo.segments, {
          totalDurationSec: totalEst,
          maxWords: p.vo.maxWords,
          maxChars: p.vo.maxChars,
          leadInMs: p.vo.leadInMs,
          offsetSec: nextOffset,
          stretch: nextStretch,
        });
        return {
          ...p,
          vo: {
            ...p.vo,
            captionOffsetSec: nextOffset,
            captionStretch: nextStretch,
          },
          storyboard: {
            ...p.storyboard,
            captions: aligned.captions,
          },
        };
      });
    },
    [updateActiveProject],
  );

  const handleImportSubtitleFile = useCallback(
    (file: File) => {
      const reader = new FileReader();
      reader.onload = () => {
        const chunks = parseSrtOrVttCaptions(String(reader.result || ''));
        if (chunks.length === 0) {
          showToast('No subtitle cues found in that .SRT / .VTT file.');
          return;
        }
        updateActiveProject((p) => ({
          ...p,
          storyboard: {
            ...p.storyboard,
            meta: {
              ...p.storyboard.meta,
              duration: Math.max(
                p.storyboard.meta.duration,
                chunks.at(-1)?.end ?? p.storyboard.meta.duration,
              ),
            },
            captions: chunks,
          },
        }));
        showToast(`Imported ${chunks.length} timestamped subtitle cues from "${file.name}"!`);
      };
      reader.readAsText(file);
    },
    [updateActiveProject, showToast],
  );

  const handleUpdateActorOnStage = useCallback(
    (shotIndex: number, actorIndex: number, patch: Partial<StageActor>) => {
      updateActiveProject((p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          shots: p.storyboard.shots.map((shot, si) => {
            if (si !== shotIndex) return shot;
            return {
              ...shot,
              actors: shot.actors.map((act, ai) =>
                ai === actorIndex ? { ...act, ...patch } : act,
              ),
            };
          }),
        },
      }));
    },
    [updateActiveProject],
  );

  const handleUpdateOverlayOnStage = useCallback(
    (shotIndex: number, overlayIndex: number, patch: Partial<ShotOverlay>) => {
      updateActiveProject((p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          shots: p.storyboard.shots.map((shot, si) => {
            if (si !== shotIndex) return shot;
            return {
              ...shot,
              overlays: (shot.overlays || []).map((ov, oi) =>
                oi === overlayIndex ? ({ ...ov, ...patch } as ShotOverlay) : ov,
              ),
            };
          }),
        },
      }));
    },
    [updateActiveProject],
  );

  const handleRemoveOverlayOnStage = useCallback(
    (shotIndex: number, overlayIndex: number) => {
      updateActiveProject((p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          shots: p.storyboard.shots.map((shot, si) => {
            if (si !== shotIndex) return shot;
            return {
              ...shot,
              overlays: (shot.overlays || []).filter((_, oi) => oi !== overlayIndex),
            };
          }),
        },
      }));
      setSelectedOverlayIndex((prev) =>
        prev === overlayIndex ? null : prev !== null && prev > overlayIndex ? prev - 1 : prev,
      );
    },
    [updateActiveProject],
  );

  const handleRemoveActorOnStage = useCallback(
    (shotIndex: number, actorIndex: number) => {
      updateActiveProject((p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          shots: p.storyboard.shots.map((shot, si) => {
            if (si !== shotIndex || shot.actors.length <= 1) return shot;
            return {
              ...shot,
              actors: shot.actors.filter((_, ai) => ai !== actorIndex),
            };
          }),
        },
      }));
      setSelectedActorIndex((prev) => Math.max(0, prev - 1));
    },
    [updateActiveProject],
  );

  const handleQuickAddBubbleForActor = useCallback(
    (shotIndex: number, actor: StageActor) => {
      updateActiveProject((p) => ({
        ...p,
        storyboard: {
          ...p.storyboard,
          shots: p.storyboard.shots.map((shot, si) => {
            if (si !== shotIndex) return shot;
            const nextOverlay: ShotOverlay = {
              type: 'speech_bubble',
              text: 'Wait—what?!',
              x: Math.max(260, Math.min(1660, actor.x + 120)),
              y: Math.max(150, actor.y - actor.height - 60),
              style: 'speech',
              tail: 'bottom-left',
              color: 'white',
              scale: 1,
            };
            return {
              ...shot,
              overlays: [...(shot.overlays || []), nextOverlay],
            };
          }),
        },
      }));
      setActiveStep(8);
      showToast('Added speech bubble — customize text & style in Stage Editor.');
    },
    [updateActiveProject, showToast],
  );

  const handleApplyScenePlan = useCallback(
    (plan: ParsedScenePlanResult) => {
      updateActiveProject((p) => {
        const nextBible: StoryBible = {
          ...p.storyBible,
          scene_pacing_sec: plan.scenePacingSec,
          locations: plan.locations,
          characters: plan.characters,
        };
        const freshSets = buildSetAssetsFromBible(nextBible);
        const freshSprites = buildSpriteAssetsFromBible(nextBible);

        // Preserve any already-uploaded artwork matching the same IDs
        for (const [id, st] of Object.entries(p.sets)) {
          if (st.source === 'uploaded' && freshSets[id]) {
            freshSets[id] = { ...freshSets[id], dataUrl: st.dataUrl, source: 'uploaded' };
          }
        }
        for (const [id, sp] of Object.entries(p.sprites)) {
          if (sp.source === 'uploaded' && freshSprites[id]) {
            freshSprites[id] = {
              ...freshSprites[id],
              rawDataUrl: sp.rawDataUrl,
              cleanDataUrl: sp.cleanDataUrl,
              config: sp.config,
              naturalFacing: sp.naturalFacing,
              audit: sp.audit,
              source: 'uploaded',
            };
          }
        }

        const spritePaths: Record<string, string> = {};
        const sheet: Array<{ id: string; label: string }> = [];
        for (const c of plan.characters) {
          spritePaths[c.id] = `sprites/${c.id}.png`;
          sheet.push({ id: c.id, label: c.name.toUpperCase() });
        }
        const customSets: Record<string, string> = {};
        for (const loc of plan.locations) {
          customSets[loc.id] = `sets/${loc.id}.png`;
        }

        const planEnd = plan.shots.at(-1)?.end ?? 0;
        const nextDur =
          p.vo.masterDurationSec && p.vo.masterDurationSec > 1
            ? Math.max(p.vo.masterDurationSec, planEnd)
            : planEnd > 1
              ? planEnd
              : p.storyboard.meta.duration;

        return {
          ...p,
          storyBible: nextBible,
          sets: freshSets,
          sprites: freshSprites,
          storyboard: {
            ...p.storyboard,
            meta: {
              ...p.storyboard.meta,
              duration: Number(nextDur.toFixed(2)),
            },
            sprites: spritePaths,
            custom_sets: customSets,
            character_sheet: sheet,
            shots: plan.shots,
          },
        };
      });
      setSelectedShotIndex(0);
      setSelectedActorIndex(0);
      setSelectedOverlayIndex(null);
      setCurrentTime(0.2);
      showToast(
        `Applied ~${plan.scenePacingSec}s Scenes Planning (${plan.locations.length} scenes in ${plan.batchCount}× 3×3 batches, ${plan.characters.length} cast poses, ${plan.shots.length} pre-timed shots)!`,
      );
    },
    [updateActiveProject, showToast],
  );

  const handleApplyStagePlan = useCallback(
    (plan: ParsedStagePlacementPlan) => {
      updateActiveProject((p) => {
        const planEnd = plan.shots.at(-1)?.end ?? 0;
        const nextDur =
          p.vo.masterDurationSec && p.vo.masterDurationSec > 1
            ? Math.max(p.vo.masterDurationSec, planEnd)
            : planEnd > 1
              ? planEnd
              : p.storyboard.meta.duration;
        return {
          ...p,
          storyboard: {
            ...p.storyboard,
            meta: {
              ...p.storyboard.meta,
              duration: Number(nextDur.toFixed(2)),
              music_mood: plan.musicMood || p.storyboard.meta.music_mood,
            },
            audio_acts:
              plan.audioActs && plan.audioActs.length > 0
                ? plan.audioActs
                : p.storyboard.audio_acts,
            shots: plan.shots,
            sfx: plan.sfx,
            impacts: plan.impacts,
            shakes: plan.shakes,
          },
        };
      });
      setStagePlannedIds((prev) => ({ ...prev, [activeProjectId]: true }));
      if (!plan.alignment?.isBatchMerge) {
        setSelectedShotIndex(0);
        setSelectedActorIndex(0);
        setSelectedOverlayIndex(null);
        setCurrentTime(0.25);
      } else if (plan.alignment.batchRange) {
        const firstIdx = Math.max(0, plan.alignment.batchRange[0] - 1);
        const firstShot = plan.shots[firstIdx];
        setSelectedShotIndex(firstIdx);
        setSelectedActorIndex(0);
        setSelectedOverlayIndex(null);
        if (firstShot) {
          setCurrentTime(Number((firstShot.start + 0.1).toFixed(2)));
        }
      }
      const batchNote =
        plan.alignment?.isBatchMerge && plan.alignment.batchRange
          ? ` (Shots ${plan.alignment.batchRange[0]}–${plan.alignment.batchRange[1]} merged · ${plan.alignment.matchedBgCount}/${plan.alignment.plannedShotCount} Scenes Planning aligned)`
          : plan.alignment
            ? ` (${plan.alignment.matchedBgCount}/${plan.alignment.plannedShotCount} Scenes Planning aligned)`
            : '';
      const fxAndCallouts =
        plan.summary.graphicAssets + plan.summary.propStickers + plan.summary.callouts;
      showToast(
        `Applied Stage Planning${batchNote}: ${plan.summary.shotCount} shots, ${plan.summary.speechBubbles} bubbles, ${fxAndCallouts} stickers/callouts.`,
      );
    },
    [activeProjectId, updateActiveProject, showToast],
  );

  const handleSaveProjectJson = useCallback(() => {
    const stampedAt = new Date().toISOString();
    const updatedList = projects.map((p) =>
      p.id === activeProject.id ? { ...p, updatedAt: stampedAt } : p,
    );
    setProjects(updatedList);
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(stripProceduralMediaForStorage(updatedList)),
      );
    } catch {
      // Ignore storage quota warning if user uploaded very large audio files
    }

    const safeSlug = (activeProject.storyboard.meta.slug || 'chibi_episode').replace(
      /[^a-zA-Z0-9_-]/g,
      '_',
    );
    const blob = new Blob([JSON.stringify({ ...activeProject, updatedAt: stampedAt }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeSlug}_project.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2200);
    showToast(`Saved "${activeProject.name}" locally & downloaded .json backup.`);
  }, [activeProject, projects, showToast]);

  // Warn before accidentally closing/refreshing tab during active video export or Drive sync
  useEffect(() => {
    if (!exportBusy && !driveSyncing) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [exportBusy, driveSyncing]);

  // Global keyboard shortcuts: Ctrl/Cmd+Z (Undo), Ctrl/Cmd+Shift+Z or Ctrl+Y (Redo), Ctrl/Cmd+S (Save)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();

      if (key === 's') {
        e.preventDefault();
        playUiClick('confirm');
        handleSaveProjectJson();
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const tag = (activeEl?.tagName || '').toUpperCase();
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        activeEl?.isContentEditable
      ) {
        return;
      }

      if (key === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          playUiClick('soft');
          handleUndo();
        }
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        if (canRedo) {
          e.preventDefault();
          playUiClick('soft');
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, canRedo, handleUndo, handleRedo, handleSaveProjectJson]);

  const handleOpenWorkingSample = useCallback(
    async (sampleKey: 'cleopatra' | 'wukong', forceReload = false) => {
      const targetId = sampleKey === 'cleopatra' ? CLEOPATRA_SAMPLE_ID : SUN_WUKONG_SAMPLE_ID;
      const displayLabel = sampleKey === 'cleopatra' ? 'Cleopatra VII' : 'Sun Wukong';
      const minShots = sampleKey === 'cleopatra' ? 20 : 6;
      const minDuration = sampleKey === 'cleopatra' ? 60 : 25;
      const existing = projects.find((p) => p.id === targetId);

      if (
        existing &&
        !forceReload &&
        existing.vo.masterAudioDataUrl &&
        (existing.vo.masterDurationSec || 0) >= minDuration &&
        existing.storyboard.shots.length >= minShots
      ) {
        setActiveProjectId(existing.id);
        setSelectedIdeaTitle(null);
        setHasExplicitHeroSelection(false);
        setCurrentTime(0.2);
        setSelectedShotIndex(0);
        setSelectedActorIndex(0);
        setSelectedOverlayIndex(null);
        setVoWaveform([]);
        setActiveStep(8);
        showToast(`Opened ${displayLabel} working sample — press Play or explore any step!`);
        return;
      }

      setLoadingSampleId(sampleKey);
      try {
        const loaded =
          sampleKey === 'cleopatra'
            ? await loadCleopatraWorkingSample()
            : await loadSunWukongWorkingSample();
        const sample = hydrateProjectMedia(loaded);
        setProjects((prev) => [sample, ...prev.filter((p) => p.id !== sample.id)]);
        setActiveProjectId(sample.id);
        setSelectedIdeaTitle(null);
        setHasExplicitHeroSelection(false);
        setCurrentTime(0.2);
        setSelectedShotIndex(0);
        setSelectedActorIndex(0);
        setSelectedOverlayIndex(null);
        setVoWaveform([]);
        setActiveStep(8);
        showToast(
          `Loaded ${displayLabel} working sample (${sample.storyboard.shots.length} shots · ${Object.keys(sample.sprites).length} sprites · ${(sample.vo.masterDurationSec || sample.storyboard.meta.duration).toFixed(1)}s VO).`,
        );

        // Extract waveform peaks in background for the timeline audio bar
        if (sample.vo.masterAudioDataUrl) {
          analyzeAudioDataUrlInBrowser(sample.vo.masterAudioDataUrl).then((env) => {
            if (env && env.peaks120.length > 0) setVoWaveform(env.peaks120);
          });
        }
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : `Could not load the ${displayLabel} working sample.`,
        );
      } finally {
        setLoadingSampleId(null);
      }
    },
    [projects, showToast],
  );

  const handleLoadProjectJson = (file: File) => {
    const finishHydratedImport = (hydrated: ChibiProject, sourceLabel: string) => {
      setProjects((prev) => [hydrated, ...prev]);
      setActiveProjectId(hydrated.id);
      setCurrentTime(0.2);
      setSelectedShotIndex(0);
      setSelectedActorIndex(0);
      setSelectedOverlayIndex(null);
      setVoWaveform([]);
      showToast(`Imported ${sourceLabel}: ${hydrated.name}`);

      // Automatically upgrade legacy saved projects with embedded master VO to precision pause-span caption sync
      if (
        hydrated.vo.masterAudioDataUrl &&
        (!hydrated.vo.detectedPauses || hydrated.vo.detectedPauses.length === 0)
      ) {
        const targetId = hydrated.id;
        analyzeAudioDataUrlInBrowser(hydrated.vo.masterAudioDataUrl).then((env) => {
          if (!env || env.durationSec <= 1) return;
          if (env.peaks120.length > 0) setVoWaveform(env.peaks120);
          setProjects((prev) =>
            prev.map((proj) => {
              if (proj.id !== targetId) return proj;
              const aligned = alignCaptionsToMasterAudio(proj.vo.segments, {
                totalDurationSec: env.durationSec,
                speechStartSec: env.speechStartSec,
                speechEndSec: env.speechEndSec,
                pauses: env.pauses,
                pauseCenters: env.pauseCenters,
                maxWords: proj.vo.maxWords,
                maxChars: proj.vo.maxChars,
                leadInMs: proj.vo.leadInMs,
                offsetSec: proj.vo.captionOffsetSec ?? 0,
                stretch: proj.vo.captionStretch ?? 1,
              });
              return {
                ...proj,
                vo: {
                  ...proj.vo,
                  segments: aligned.updatedSegments,
                  masterDurationSec: env.durationSec,
                  speechStartSec: env.speechStartSec,
                  speechEndSec: env.speechEndSec,
                  detectedPauses: env.pauses,
                  detectedPauseTimes: env.pauseCenters,
                },
                storyboard: {
                  ...proj.storyboard,
                  captions: aligned.captions,
                },
              };
            }),
          );
          showToast(`Loaded "${hydrated.name}" & precision-synced captions to ${env.pauses.length} voiceover pauses!`);
        });
      }
    };

    const isZipByName =
      /\.zip$/i.test(file.name) ||
      file.type === 'application/zip' ||
      file.type === 'application/x-zip-compressed';
    if (isZipByName) {
      file
        .arrayBuffer()
        .then((buf) => importEpisodeZipBytes(new Uint8Array(buf), activeProject.format))
        .then((imported) => {
          finishHydratedImport(hydrateProjectMedia(imported), 'Episode Package (.zip)');
        })
        .catch((err) => {
          showToast(
            err instanceof Error
              ? err.message
              : 'Could not import Episode Package (.zip). Please check the archive.',
          );
        });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as Partial<ChibiProject>;
        if (
          !parsed ||
          typeof parsed !== 'object' ||
          !parsed.storyBible ||
          typeof parsed.storyBible !== 'object' ||
          !Array.isArray(parsed.storyBible.characters) ||
          !Array.isArray(parsed.storyBible.locations) ||
          !parsed.storyboard ||
          typeof parsed.storyboard !== 'object' ||
          !parsed.storyboard.meta ||
          !Array.isArray(parsed.storyboard.shots)
        ) {
          throw new Error('File is not a valid AvEsLuTion Chibi Studio project JSON.');
        }
        const safeFormat = parsed.format || activeProject.format;
        const safeVo: ChibiProject['vo'] = {
          ...activeProject.vo,
          ...(parsed.vo || {}),
          segments: Array.isArray(parsed.vo?.segments) ? parsed.vo.segments : [],
        };
        const safeStoryboard: ChibiProject['storyboard'] = {
          ...parsed.storyboard,
          captions: Array.isArray(parsed.storyboard.captions) ? parsed.storyboard.captions : [],
          audio_acts: Array.isArray(parsed.storyboard.audio_acts) ? parsed.storyboard.audio_acts : [],
          sfx: Array.isArray(parsed.storyboard.sfx) ? parsed.storyboard.sfx : [],
          impacts: Array.isArray(parsed.storyboard.impacts) ? parsed.storyboard.impacts : [],
          shakes: Array.isArray(parsed.storyboard.shakes) ? parsed.storyboard.shakes : [],
          corkboard_notes: parsed.storyboard.corkboard_notes || {},
        };
        const hydrated = hydrateProjectMedia({
          ...parsed,
          id: `loaded-${Date.now()}`,
          name: String(parsed.name || parsed.storyBible.story_title || 'Imported Episode'),
          track: parsed.track || 'greek_myth',
          updatedAt: new Date().toISOString(),
          format: safeFormat,
          storyBible: parsed.storyBible,
          vo: safeVo,
          storyboard: safeStoryboard,
          sprites: parsed.sprites || buildSpriteAssetsFromBible(parsed.storyBible),
          sets: parsed.sets || buildSetAssetsFromBible(parsed.storyBible),
        } as ChibiProject);
        finishHydratedImport(hydrated, 'project (.json)');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load project file.');
      }
    };
    reader.readAsText(file);
  };

  const hasRealVo =
    Boolean(activeProject.vo.masterAudioDataUrl) ||
    activeProject.vo.segments.some((seg) => Boolean(seg.audioDataUrl));
  const hasUploadedSets = Object.values(activeProject.sets).some((s) => s.source === 'uploaded');
  const hasUploadedSprites = Object.values(activeProject.sprites).some(
    (s) => s.source === 'uploaded',
  );
  const hasRealScript =
    activeProject.vo.segments.length >= 3 || hasRealVo || hasUploadedSets || hasUploadedSprites;
  const hasScenePlan =
    activeProject.storyboard.shots.length >= 6 || activeProject.storyBible.locations.length >= 5;
  const hasStagePlan =
    Boolean(stagePlannedIds[activeProject.id]) ||
    (hasScenePlan &&
      (hasUploadedSets || hasUploadedSprites) &&
      (activeStep >= 8 ||
        activeProject.storyboard.shots.some((s) => Boolean(s.overlays && s.overlays.length > 0))));

  const completedSteps: Partial<Record<number, boolean>> = {
    1: hasExplicitHeroSelection || activeStep > 1 || hasRealScript,
    2:
      hasRealScript ||
      (activeStep > 2 &&
        activeProject.storyBible.characters.length > 0 &&
        activeProject.storyBible.locations.length > 0),
    3: hasRealVo,
    4: hasScenePlan,
    5: hasUploadedSets,
    6: hasUploadedSprites,
    7: hasStagePlan,
    8: activeProject.storyboard.shots.length > 0 && activeStep > 8,
  };

  const driveHasUnsyncedChanges = hasUnsyncedDriveChanges(
    activeProject,
    driveConnected && !driveSessionExpired,
  );

  const handleRenameProject = useCallback(
    (id: string, nextName: string) => {
      const cleaned = nextName.trim();
      if (!cleaned) return;
      setProjects((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                name: cleaned,
                updatedAt: new Date().toISOString(),
                storyBible: { ...p.storyBible, story_title: cleaned },
                storyboard: {
                  ...p.storyboard,
                  meta: { ...p.storyboard.meta, title: cleaned },
                },
              }
            : p,
        ),
      );
      showToast(`Renamed episode to "${cleaned}".`);
    },
    [showToast],
  );

  const handleFixPreFlight = useCallback(
    (target: PreFlightDeepLink) => {
      setDeepLinkTarget(target);
      if (target.shotIndex !== undefined) {
        const shot = activeProject.storyboard.shots[target.shotIndex];
        setSelectedShotIndex(target.shotIndex);
        setSelectedOverlayIndex(null);
        if (shot) {
          setCurrentTime(Number((shot.start + 0.08).toFixed(2)));
        }
      }
      setActiveStep(target.step);
      if (target.summary) {
        showToast(`Jumped to ${target.summary} (Step ${target.step}).`);
      }
    },
    [activeProject.storyboard.shots, showToast],
  );

  const clearDeepLinkTarget = useCallback(() => {
    setDeepLinkTarget(null);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900 dark:bg-[#080C16] dark:text-slate-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[70] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-slate-900 focus:text-white dark:focus:bg-amber-500 dark:focus:text-slate-950 focus:text-xs focus:font-bold focus:shadow-lg"
      >
        Skip to main content
      </a>
      <TopBar
        activeStep={activeStep}
        onSelectStep={navigateToStep}
        projectTitle={activeProject.storyBible.story_title || activeProject.name}
        completedSteps={completedSteps}
        sfxEnabled={sfxEnabled}
        onToggleSfx={() => {
          setSfxEnabled((prev) => {
            setUiSfxEnabled(!prev);
            return !prev;
          });
        }}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSaveWork={handleSaveProjectJson}
        justSaved={justSaved}
        canUndo={canUndo}
        canRedo={canRedo}
        onUndo={handleUndo}
        onRedo={handleRedo}
        driveConnected={driveConnected}
        driveHasUnsyncedChanges={driveHasUnsyncedChanges}
        driveSessionExpired={driveSessionExpired}
        isSyncingDrive={driveSyncing}
        onDriveAction={() => {
          if (driveSessionExpired) {
            void handleDriveSignIn();
          } else {
            handleRequestSyncActiveToDrive();
          }
        }}
        onOpenProjects={() => {
          setDrawerInitialTab('local');
          setDrawerOpen(true);
        }}
      />

      {/* Live Workspace Layout */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 focus:outline-none"
      >
        {driveSessionExpired && (
          <div
            data-testid="drive-reconnect-banner"
            className="mb-5 px-4 py-3 rounded-xl border border-amber-400/70 bg-amber-50 dark:bg-amber-500/15 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="text-xs sm:text-[13px] font-medium text-amber-950 dark:text-amber-100">
              Your Google Drive session expired mid-session. Reconnect in 1 click to keep syncing episodes and renders.
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="drive-reconnect-btn"
                onClick={() => {
                  playUiClick('confirm');
                  void handleDriveSignIn();
                }}
                disabled={driveLoading}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {driveLoading ? 'Reconnecting…' : 'Reconnect Google Drive'}
              </button>
              <button
                type="button"
                onClick={() => setDriveSessionExpired(false)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg text-amber-800 dark:text-amber-200 hover:bg-amber-200/50 dark:hover:bg-amber-500/20 whitespace-nowrap cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {activeStep === 8 ? (
          <div className="space-y-4">
            <Step6StageEditor
              project={activeProject}
              currentTime={currentTime}
              onTimeChange={setCurrentTime}
              selectedShotIndex={selectedShotIndex}
              onSelectShotIndex={(idx) => {
                setSelectedShotIndex(idx);
                setSelectedOverlayIndex(null);
              }}
              selectedActorIndex={selectedActorIndex}
              onSelectActorIndex={setSelectedActorIndex}
              selectedOverlayIndex={selectedOverlayIndex}
              onSelectOverlayIndex={setSelectedOverlayIndex}
              onUpdateActor={handleUpdateActorOnStage}
              onUpdateStoryboard={(updater) =>
                updateActiveProject((p) => ({
                  ...p,
                  storyboard: updater(p.storyboard),
                }))
              }
              onUploadVoiceoverFile={handleUploadVoiceoverFile}
              onClearVoiceover={handleClearVoiceover}
              onUpdateCaptionSync={handleUpdateCaptionSync}
              voWaveform={voWaveform}
              onNextStep={() => setActiveStep(9)}
            />
          </div>
        ) : activeStep === 1 || activeStep === 9 ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 xl:gap-8 items-start">
            {/* Left: Hero Setup (Step 1) or Export Hub (Step 9) */}
            <div className={`${activeStep === 1 ? 'lg:col-span-6' : 'lg:col-span-7'} min-w-0`}>
              {activeStep === 1 && (
                <Step1HeroLaunchpad
                  project={activeProject}
                  workMode={workMode}
                  suggestedIdeasCount={suggestedIdeas.length}
                  onChangeFormat={handleChangeFormat}
                  onImportSuggestedIdeas={(ideas) => {
                    setSuggestedIdeas(ideas);
                    setSelectedIdeaTitle(null);
                    setHasExplicitHeroSelection(false);
                  }}
                  onSelectCustomHero={handleSelectCustomHero}
                  onApplyGeneratedHero={(hero) => {
                    handleApplyGeneratedHero(hero);
                    setSelectedIdeaTitle(hero.title);
                    setHasExplicitHeroSelection(true);
                  }}
                  onNextStep={() => setActiveStep(2)}
                />
              )}

              {activeStep === 9 && (
                <Step6Export
                  project={activeProject}
                  onJumpToStep={setActiveStep}
                  onFixPreFlight={handleFixPreFlight}
                  driveConnected={driveConnected}
                  driveRootFolderName={driveRootFolderName}
                  onOpenDriveConnect={() => {
                    setDrawerInitialTab('drive');
                    setDrawerOpen(true);
                  }}
                  onDriveAuthExpired={() => {
                    setDriveSessionExpired(true);
                    setDriveConnected(false);
                  }}
                  onRequestDriveConfirm={(payload) =>
                    setDriveConfirmRequest({
                      ...payload,
                      onConfirm: () => {
                        setDriveConfirmRequest(null);
                        payload.onConfirm();
                      },
                    })
                  }
                  onBusyChange={setExportBusy}
                />
              )}
            </div>

            {/* Right: Hero Selection on Step 1, Final Stage Preview Monitor on Step 9 Export */}
            <div className={`${activeStep === 1 ? 'lg:col-span-6' : 'lg:col-span-5'} lg:sticky lg:top-[116px] space-y-3`}>
              {activeStep === 1 ? (
                <HeroSelectionPanel
                  project={activeProject}
                  suggestedIdeas={suggestedIdeas}
                  selectedIdeaTitle={selectedIdeaTitle}
                  hasExplicitSelection={hasExplicitHeroSelection}
                  loadingSampleId={loadingSampleId}
                  onSelectIdea={handleSelectHeroIdea}
                  onSelectPreset={handleSelectHeroPreset}
                  onOpenCleopatraSample={() => handleOpenWorkingSample('cleopatra', false)}
                  onOpenSunWukongSample={() => handleOpenWorkingSample('wukong', false)}
                  onProceedToBlueprint={() => setActiveStep(2)}
                />
              ) : (
                <LiveChibiPreview
                  project={activeProject}
                  currentTime={currentTime}
                  onTimeChange={setCurrentTime}
                  selectedShotIndex={selectedShotIndex}
                  onSelectShotIndex={(idx) => {
                    setSelectedShotIndex(idx);
                    setSelectedOverlayIndex(null);
                  }}
                  selectedActorIndex={selectedActorIndex}
                  onSelectActorIndex={setSelectedActorIndex}
                  onUpdateActor={handleUpdateActorOnStage}
                  showStageGuides={false}
                  readOnly={true}
                  selectedOverlayIndex={selectedOverlayIndex}
                  onSelectOverlayIndex={setSelectedOverlayIndex}
                  onUpdateOverlay={handleUpdateOverlayOnStage}
                  onRemoveOverlay={handleRemoveOverlayOnStage}
                  onRemoveActor={handleRemoveActorOnStage}
                  onQuickAddBubbleForActor={handleQuickAddBubbleForActor}
                  onOpenStageEditor={() => setActiveStep(8)}
                  onUploadVoiceoverFile={handleUploadVoiceoverFile}
                  onClearVoiceover={handleClearVoiceover}
                />
              )}
            </div>
          </div>
        ) : (
          /* Step 2: Focused centered canvas; Steps 3–7: Full-width 50/50 split studio workspaces */
          <div className={activeStep === 2 ? 'max-w-[1040px] mx-auto min-w-0' : 'w-full min-w-0'}>
            {activeStep === 2 && (
              <Step2StoryBlueprint
                project={activeProject}
                studioMode={studioMode}
                workMode={workMode}
                selectedIdeaTitle={selectedIdeaTitle}
                onChangeFormat={handleChangeFormat}
                onChangeMeta={handleChangeMeta}
                onUpdateStoryBible={handleUpdateStoryBible}
                onApplyGeneratedHero={(hero) => {
                  handleApplyGeneratedHero(hero);
                  setSelectedIdeaTitle(hero.title);
                  setHasExplicitHeroSelection(true);
                }}
                onBackToHero={() => setActiveStep(1)}
                onNextStep={() => setActiveStep(3)}
              />
            )}

            {activeStep === 3 && (
              <Step3ProductionHub
                project={activeProject}
                studioMode={studioMode}
                workMode={workMode}
                currentTime={currentTime}
                selectedShotIndex={selectedShotIndex}
                onSelectShotIndex={(idx) => {
                  setSelectedShotIndex(idx);
                  setSelectedOverlayIndex(null);
                }}
                selectedActorIndex={selectedActorIndex}
                onSelectActorIndex={setSelectedActorIndex}
                onUpdateVo={handleUpdateVo}
                onRealignCaptions={handleRealignCaptions}
                onUploadVoiceoverFile={handleUploadVoiceoverFile}
                onUpdateCaptionSync={handleUpdateCaptionSync}
                onImportSubtitleFile={handleImportSubtitleFile}
                onSeekToTime={setCurrentTime}
                onUpdateStoryboard={(updater) =>
                  updateActiveProject((p) => ({
                    ...p,
                    storyboard: updater(p.storyboard),
                  }))
                }
                focusSection={deepLinkTarget?.step === 3 ? deepLinkTarget.section || null : null}
                focusCaptionIndex={
                  deepLinkTarget?.step === 3 ? deepLinkTarget.captionIndex ?? null : null
                }
                onClearFocus={clearDeepLinkTarget}
                onNextStep={() => setActiveStep(4)}
              />
            )}

            {activeStep === 4 && (
              <Step3ScenePlanner
                project={activeProject}
                onApplyScenePlan={handleApplyScenePlan}
                onUploadVoiceoverFile={handleUploadVoiceoverFile}
                onJumpToStep={setActiveStep}
                onNextStep={() => setActiveStep(5)}
              />
            )}

            {activeStep === 5 && (
              <Step2ArtStudio
                key="scenes"
                section="scenes"
                project={activeProject}
                studioMode={studioMode}
                focusSetId={deepLinkTarget?.step === 5 ? deepLinkTarget.setId || null : null}
                onClearFocus={clearDeepLinkTarget}
                onUpdateSprite={handleUpdateSprite}
                onBatchUpdateSprites={handleBatchUpdateSprites}
                onCloneExpression={handleCloneExpression}
                onUploadSetImage={handleUploadSetImage}
                onNextStep={() => setActiveStep(6)}
              />
            )}

            {activeStep === 6 && (
              <Step2ArtStudio
                key="cast"
                section="cast"
                project={activeProject}
                studioMode={studioMode}
                focusSpriteId={deepLinkTarget?.step === 6 ? deepLinkTarget.spriteId || null : null}
                onClearFocus={clearDeepLinkTarget}
                onUpdateSprite={handleUpdateSprite}
                onBatchUpdateSprites={handleBatchUpdateSprites}
                onCloneExpression={handleCloneExpression}
                onUploadSetImage={handleUploadSetImage}
                onNextStep={() => setActiveStep(7)}
              />
            )}

            {activeStep === 7 && (
              <Step5StagePlanner
                project={activeProject}
                selectedShotIndex={selectedShotIndex}
                onSelectShotIndex={(idx) => {
                  setSelectedShotIndex(idx);
                  setSelectedOverlayIndex(null);
                }}
                onSeekToTime={setCurrentTime}
                onApplyStagePlan={handleApplyStagePlan}
                onJumpToStep={setActiveStep}
                onNextStep={() => setActiveStep(8)}
                onOpenStageEditor={() => setActiveStep(8)}
              />
            )}
          </div>
        )}
      </main>

      <ProjectsDrawer
        open={drawerOpen}
        initialTab={drawerInitialTab}
        onClose={() => setDrawerOpen(false)}
        projects={projects}
        activeProjectId={activeProject.id}
        loadingSampleId={loadingSampleId}
        onSaveJson={handleSaveProjectJson}
        onLoadJsonFile={handleLoadProjectJson}
        driveConnected={driveConnected}
        driveAuthMode={driveAuthMode}
        driveUserEmail={driveUserEmail}
        driveRootFolderId={driveRootFolderId}
        driveRootFolderName={driveRootFolderName}
        driveFolderAccessible={driveFolderAccessible}
        driveHasCustomFolder={driveHasCustomFolder}
        driveEpisodes={driveEpisodes}
        driveLoading={driveLoading}
        driveSyncing={driveSyncing}
        driveError={driveError}
        driveSessionExpired={driveSessionExpired}
        onDriveSignIn={handleDriveSignIn}
        onDriveSignOut={handleDriveSignOut}
        onRefreshDriveEpisodes={refreshDriveState}
        onOpenDriveEpisode={handleOpenDriveEpisode}
        onSyncActiveToDrive={handleRequestSyncActiveToDrive}
        onSelectDriveFolder={handleSelectDriveFolder}
        onRequestCreateDriveFolder={handleRequestCreateDriveFolder}
        onRenameProject={handleRenameProject}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          setSelectedIdeaTitle(null);
          setHasExplicitHeroSelection(false);
          setVoWaveform([]);
          setCurrentTime(0.2);
          setSelectedShotIndex(0);
          setSelectedActorIndex(0);
          setSelectedOverlayIndex(null);
        }}
        onDuplicateProject={(id) => {
          const orig = projects.find((p) => p.id === id);
          if (!orig) return;
          const cloned = structuredClone(orig);
          const origSlug = cloned.storyboard?.meta?.slug || 'episode';
          const copy: ChibiProject = {
            ...cloned,
            id: `proj-${Date.now()}`,
            name: `${orig.name} (Copy)`,
            updatedAt: new Date().toISOString(),
            driveSync: undefined,
            storyboard: {
              ...cloned.storyboard,
              meta: {
                ...cloned.storyboard.meta,
                slug: `${origSlug}_copy`,
              },
            },
          };
          setProjects((prev) => [copy, ...prev]);
          setActiveProjectId(copy.id);
          setSelectedShotIndex(0);
          setSelectedActorIndex(0);
          setSelectedOverlayIndex(null);
          showToast(`Duplicated ${orig.name}`);
        }}
        onDeleteProject={(id) => {
          if (projects.length <= 1) return;
          const next = projects.filter((p) => p.id !== id);
          if (next.length === 0) return;
          setProjects(next);
          if (activeProjectId === id) {
            setActiveProjectId(next[0].id);
            setSelectedShotIndex(0);
            setSelectedActorIndex(0);
            setSelectedOverlayIndex(null);
          }
        }}
        onCreateFromTrackPreset={handleCreateFromTrackPreset}
        onOpenCleopatraSample={(forceReload) => handleOpenWorkingSample('cleopatra', forceReload)}
        onOpenSunWukongSample={(forceReload) => handleOpenWorkingSample('wukong', forceReload)}
        onResetHerculesDemo={() => {
          const fresh = createHerculesSampleProject();
          setProjects((prev) => [fresh, ...prev.filter((p) => p.id !== fresh.id)]);
          setActiveProjectId(fresh.id);
          setSelectedIdeaTitle(null);
          setHasExplicitHeroSelection(false);
          setCurrentTime(0.45);
          setSelectedShotIndex(0);
          setSelectedActorIndex(0);
          setSelectedOverlayIndex(null);
          showToast('Reloaded Hercules (Heracles) sample project.');
        }}
      />

      <DriveConfirmModal
        request={driveConfirmRequest}
        onCancel={() => setDriveConfirmRequest(null)}
      />

      {/* Ephemeral Action Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 px-4 py-2.5 rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 text-xs font-semibold shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
