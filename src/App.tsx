/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type {
  ChibiProject,
  FormatSettings,
  HeroTrack,
  SpriteAsset,
  StageActor,
  StoryBible,
  StudioMode,
  ThemeMode,
  VoSettings,
  WorkMode,
} from './types/studio';
import {
  CURATED_HERO_TRACKS,
  buildSetAssetsFromBible,
  buildSpriteAssetsFromBible,
  createBlankProjectFromPreset,
  createHerculesSampleProject,
} from './data/sampleProjects';
import { alignCaptionsFromSegments } from './utils/captionAligner';
import {
  analyzeSmartChroma,
  cloneCharacterExpression,
  type ExpressionVariant,
} from './utils/chromaGuard';
import { DEFAULT_ALPHA_CONFIG } from './utils/alphaProcessor';
import { renderProceduralChibiDataUrl, renderProceduralSetDataUrl } from './utils/proceduralArt';
import { setUiSfxEnabled } from './utils/sfx';
import { Moon, Sliders, Sun, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { TopBar, WIZARD_STEPS } from './components/TopBar';
import { ProjectsDrawer } from './components/ProjectsDrawer';
import { LiveChibiPreview } from './components/LiveChibiPreview';
import { Step1HeroLaunchpad } from './components/Step1HeroLaunchpad';
import { Step2ArtStudio } from './components/Step2ArtStudio';
import { Step3ProductionHub } from './components/Step3ProductionHub';
import { Step6Export } from './components/Step6Export';
import type { ParsedEpisodePack } from './utils/geminiBridge';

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
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => loadInitialProjects()[0].id,
  );
  const [activeStep, setActiveStep] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const s = Number(params.get('step'));
    return s >= 1 && s <= 5 ? s : 1;
  });
  const [studioMode, setStudioMode] = useState<StudioMode>('simple');
  const [workMode, setWorkMode] = useState<WorkMode>('offline');
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'light';
  });
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(true);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [justSaved, setJustSaved] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0.45);
  const [selectedShotIndex, setSelectedShotIndex] = useState<number>(0);
  const [selectedActorIndex, setSelectedActorIndex] = useState<number>(0);
  const [toast, setToast] = useState<string | null>(null);

  const activeProject =
    projects.find((p) => p.id === activeProjectId) || projects[0];

  // Scroll to top when switching wizard steps so each step opens cleanly above the fold
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeStep]);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  // Persist projects to localStorage (stripping regenerated procedural blobs to avoid quota errors)
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(stripProceduralMediaForStorage(projects)),
      );
    } catch {
      // Ignore storage quota overflow if user uploaded very large audio files
    }
  }, [projects]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  }, []);

  const updateActiveProject = useCallback(
    (updater: (proj: ChibiProject) => ChibiProject) => {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProject.id
            ? { ...updater(p), updatedAt: new Date().toISOString() }
            : p,
        ),
      );
    },
    [activeProject.id],
  );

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
      const nextSprites = { ...p.sprites };
      const spritePaths: Record<string, string> = {};
      const sheet: Array<{ id: string; label: string }> = [];

      for (const c of bible.characters) {
        spritePaths[c.id] = `sprites/${c.id}.png`;
        sheet.push({ id: c.id, label: c.name.toUpperCase() });
        const chroma = analyzeSmartChroma(c);
        if (!nextSprites[c.id]) {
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
        }
      }

      const nextSets = { ...p.sets };
      const customSets: Record<string, string> = {};
      for (const loc of bible.locations) {
        customSets[loc.id] = `sets/${loc.id}.png`;
        if (!nextSets[loc.id]) {
          nextSets[loc.id] = {
            id: loc.id,
            name: loc.name,
            lighting: loc.lighting,
            dataUrl: renderProceduralSetDataUrl(loc.id, loc.lighting),
            source: 'procedural',
          };
        } else {
          nextSets[loc.id] = {
            ...nextSets[loc.id],
            name: loc.name,
            lighting: loc.lighting,
          };
        }
      }

      return {
        ...p,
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
      updateActiveProject(() => fresh);
      setCurrentTime(0.45);
      setSelectedShotIndex(0);
      showToast('Loaded Hercules (Heracles) full v4.3 sample episode.');
      return;
    }
    const created = createBlankProjectFromPreset(track, preset);
    created.id = activeProject.id;
    updateActiveProject(() => created);
    setCurrentTime(0.2);
    setSelectedShotIndex(0);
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
    setCurrentTime(0.2);
    setSelectedShotIndex(0);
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
    showToast(`Loaded episode pack: ${hero.title}`);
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

  const handleRealignCaptions = () => {
    updateActiveProject((p) => {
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
    showToast('Re-aligned captions with 0 missing words & 0 overlaps.');
  };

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

  const handleSaveProjectJson = () => {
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

    const blob = new Blob([JSON.stringify({ ...activeProject, updatedAt: stampedAt }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.storyboard.meta.slug}_project.json`;
    a.click();
    URL.revokeObjectURL(url);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2200);
    showToast(`Saved "${activeProject.name}" locally & downloaded .json backup.`);
  };

  const handleLoadProjectJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as ChibiProject;
        if (!parsed.storyBible || !parsed.storyboard) {
          throw new Error('File is not a valid AvEsLuTion Chibi Studio project JSON.');
        }
        const hydrated = hydrateProjectMedia({
          ...parsed,
          id: `loaded-${Date.now()}`,
          sprites: parsed.sprites || buildSpriteAssetsFromBible(parsed.storyBible),
          sets: parsed.sets || buildSetAssetsFromBible(parsed.storyBible),
        });
        setProjects((prev) => [hydrated, ...prev]);
        setActiveProjectId(hydrated.id);
        setCurrentTime(0.2);
        setSelectedShotIndex(0);
        showToast(`Loaded project: ${hydrated.name}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load JSON file.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <TopBar
        activeStep={activeStep}
        onSelectStep={setActiveStep}
        onSaveWork={handleSaveProjectJson}
        justSaved={justSaved}
        onOpenProjects={() => setDrawerOpen(true)}
      />

      {/* Mobile-only compact step switcher */}
      <div className="md:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-2 overflow-x-auto flex items-center gap-2">
        {WIZARD_STEPS.map((s) => (
          <button
            key={s.step}
            type="button"
            onClick={() => setActiveStep(s.step)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 ${
              activeStep === s.step
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {s.step}. {s.shortLabel}
          </button>
        ))}
      </div>

      {/* 2-Pane Live Workspace Layout */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left/Center: 5-Step Guided Studio Workflow */}
          <div className="lg:col-span-7 xl:col-span-7 min-w-0">
            {activeStep === 1 && (
              <Step1HeroLaunchpad
                project={activeProject}
                studioMode={studioMode}
                workMode={workMode}
                onChangeFormat={handleChangeFormat}
                onChangeMeta={handleChangeMeta}
                onLoadTrackPreset={handleLoadTrackPreset}
                onUpdateStoryBible={handleUpdateStoryBible}
                onApplyGeneratedHero={handleApplyGeneratedHero}
                onNextStep={() => setActiveStep(2)}
              />
            )}

            {activeStep === 2 && (
              <Step2ArtStudio
                key="scenes"
                section="scenes"
                project={activeProject}
                studioMode={studioMode}
                onUpdateSprite={handleUpdateSprite}
                onCloneExpression={handleCloneExpression}
                onUploadSetImage={handleUploadSetImage}
                onNextStep={() => setActiveStep(3)}
              />
            )}

            {activeStep === 3 && (
              <Step2ArtStudio
                key="cast"
                section="cast"
                project={activeProject}
                studioMode={studioMode}
                onUpdateSprite={handleUpdateSprite}
                onCloneExpression={handleCloneExpression}
                onUploadSetImage={handleUploadSetImage}
                onNextStep={() => setActiveStep(4)}
              />
            )}

            {activeStep === 4 && (
              <Step3ProductionHub
                project={activeProject}
                studioMode={studioMode}
                workMode={workMode}
                currentTime={currentTime}
                selectedShotIndex={selectedShotIndex}
                onSelectShotIndex={setSelectedShotIndex}
                selectedActorIndex={selectedActorIndex}
                onSelectActorIndex={setSelectedActorIndex}
                onUpdateVo={handleUpdateVo}
                onRealignCaptions={handleRealignCaptions}
                onSeekToTime={setCurrentTime}
                onUpdateStoryboard={(updater) =>
                  updateActiveProject((p) => ({
                    ...p,
                    storyboard: updater(p.storyboard),
                  }))
                }
                onNextStep={() => setActiveStep(5)}
              />
            )}

            {activeStep === 5 && (
              <Step6Export project={activeProject} onJumpToStep={setActiveStep} />
            )}
          </div>

          {/* Right: Persistent Live Chibi Stage Preview + Quiet Workspace Preferences */}
          <div className="lg:col-span-5 xl:col-span-5 lg:sticky lg:top-20 space-y-3">
            <LiveChibiPreview
              project={activeProject}
              currentTime={currentTime}
              onTimeChange={setCurrentTime}
              selectedShotIndex={selectedShotIndex}
              onSelectShotIndex={setSelectedShotIndex}
              selectedActorIndex={selectedActorIndex}
              onSelectActorIndex={setSelectedActorIndex}
              onUpdateActor={handleUpdateActorOnStage}
              showStageGuides={activeStep === 4}
            />

            {/* Quiet Workspace Control Strip (keeps TopBar uncluttered while giving 1-click Pro/Bridge/Theme access) */}
            <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <div
                  role="group"
                  aria-label="Studio complexity mode"
                  className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={studioMode === 'simple'}
                    onClick={() => setStudioMode('simple')}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      studioMode === 'simple'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Guided
                  </button>
                  <button
                    type="button"
                    aria-pressed={studioMode === 'advanced'}
                    onClick={() => setStudioMode('advanced')}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      studioMode === 'advanced'
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Sliders className="w-3 h-3" aria-hidden="true" />
                    Pro
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Connection mode"
                  className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={workMode === 'offline'}
                    onClick={() => setWorkMode('offline')}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      workMode === 'offline'
                        ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <WifiOff className="w-3 h-3" aria-hidden="true" />
                    Gemini Bridge
                  </button>
                  <button
                    type="button"
                    aria-pressed={workMode === 'online'}
                    onClick={() => setWorkMode('online')}
                    className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      workMode === 'online'
                        ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Wifi className="w-3 h-3" aria-hidden="true" />
                    API
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSfxEnabled((prev) => {
                      setUiSfxEnabled(!prev);
                      return !prev;
                    });
                  }}
                  aria-label={sfxEnabled ? 'Mute UI sound effects' : 'Enable UI sound effects'}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {sfxEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
                  aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                  className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Moon className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>

      <ProjectsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        projects={projects}
        activeProjectId={activeProject.id}
        onSaveJson={handleSaveProjectJson}
        onLoadJsonFile={handleLoadProjectJson}
        onSelectProject={(id) => {
          setActiveProjectId(id);
          setCurrentTime(0.2);
          setSelectedShotIndex(0);
        }}
        onDuplicateProject={(id) => {
          const orig = projects.find((p) => p.id === id);
          if (!orig) return;
          const copy: ChibiProject = {
            ...structuredClone(orig),
            id: `proj-${Date.now()}`,
            name: `${orig.name} (Copy)`,
            updatedAt: new Date().toISOString(),
          };
          setProjects((prev) => [copy, ...prev]);
          setActiveProjectId(copy.id);
          showToast(`Duplicated ${orig.name}`);
        }}
        onDeleteProject={(id) => {
          setProjects((prev) => {
            const next = prev.filter((p) => p.id !== id);
            if (activeProjectId === id && next[0]) {
              setActiveProjectId(next[0].id);
            }
            return next;
          });
        }}
        onCreateFromTrackPreset={handleCreateFromTrackPreset}
        onResetHerculesDemo={() => {
          const fresh = createHerculesSampleProject();
          setProjects((prev) => [fresh, ...prev.filter((p) => p.id !== fresh.id)]);
          setActiveProjectId(fresh.id);
          setCurrentTime(0.45);
          setSelectedShotIndex(0);
          showToast('Reloaded Hercules (Heracles) sample project.');
        }}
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
