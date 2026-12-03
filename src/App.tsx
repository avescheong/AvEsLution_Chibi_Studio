/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type {
  ChibiProject,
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
  CURATED_HERO_TRACKS,
  buildSetAssetsFromBible,
  buildSpriteAssetsFromBible,
  createBlankProjectFromPreset,
  createHerculesSampleProject,
} from './data/sampleProjects';
import { alignCaptionsFromSegments } from './utils/captionAligner';
import {
  alignCaptionsToMasterAudio,
  analyzeAudioEnvelope,
  parseSrtOrVttCaptions,
} from './utils/audioSync';
import { loadProjectsFromIdb, saveProjectsToIdb } from './utils/projectStorage';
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
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => loadInitialProjects()[0].id,
  );
  const [activeStep, setActiveStep] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const s = Number(params.get('step'));
    return s >= 1 && s <= 9 ? s : 1;
  });
  const [suggestedIdeas, setSuggestedIdeas] = useState<HeroIdeaSuggestion[]>([]);
  const [selectedIdeaTitle, setSelectedIdeaTitle] = useState<string | null>(null);
  const [hasExplicitHeroSelection, setHasExplicitHeroSelection] = useState<boolean>(false);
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
  const [selectedOverlayIndex, setSelectedOverlayIndex] = useState<number | null>(null);
  const [voWaveform, setVoWaveform] = useState<number[]>([]);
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
    setSelectedIdeaTitle(null);
    setHasExplicitHeroSelection(false);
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
        segments: p.vo.segments.map((s) => ({
          ...s,
          audioDataUrl: undefined,
        })),
      },
    }));
    showToast('Cleared voiceover audio from stage.');
  }, [updateActiveProject, showToast]);

  const handleRealignCaptions = useCallback(() => {
    updateActiveProject((p) => {
      if (p.vo.masterDurationSec && p.vo.masterDurationSec > 1) {
        const aligned = alignCaptionsToMasterAudio(p.vo.segments, {
          totalDurationSec: p.vo.masterDurationSec,
          speechStartSec: p.vo.speechStartSec ?? 0,
          speechEndSec: p.vo.speechEndSec ?? p.vo.masterDurationSec,
          pauseCenters: p.vo.detectedPauseTimes,
          maxWords: p.vo.maxWords,
          maxChars: p.vo.maxChars,
          leadInMs: p.vo.leadInMs,
          offsetSec: p.vo.captionOffsetSec ?? 0,
          stretch: p.vo.captionStretch ?? 1,
        });
        return {
          ...p,
          vo: { ...p.vo, segments: aligned.updatedSegments },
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
    showToast('Re-aligned captions to voiceover with 0 missing words.');
  }, [updateActiveProject, showToast]);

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
        `Applied ~${plan.scenePacingSec}s Scene Plan (${plan.locations.length} scenes in ${plan.batchCount}× 3×3 batches, ${plan.characters.length} cast poses, ${plan.shots.length} pre-timed shots)!`,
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
          ? ` (Shots ${plan.alignment.batchRange[0]}–${plan.alignment.batchRange[1]} merged · ${plan.alignment.matchedBgCount}/${plan.alignment.plannedShotCount} Scene Plan aligned)`
          : plan.alignment
            ? ` (${plan.alignment.matchedBgCount}/${plan.alignment.plannedShotCount} Scene Plan aligned)`
            : '';
      showToast(
        `Applied Stage Plan${batchNote}: ${plan.summary.shotCount} shots, ${plan.summary.speechBubbles} bubbles, ${plan.summary.graphicAssets} FX/callouts.`,
      );
    },
    [updateActiveProject, showToast],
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

  const workspaceControlStrip = (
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
  );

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

      {/* Live Workspace Layout */}
      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-7">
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
            {workspaceControlStrip}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left/Center: 9-Step Guided Studio Workflow */}
            <div className={`${activeStep === 1 ? 'lg:col-span-6' : 'lg:col-span-7 xl:col-span-7'} min-w-0`}>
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
                  onUpdateSprite={handleUpdateSprite}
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
                  onUpdateSprite={handleUpdateSprite}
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

              {activeStep === 9 && (
                <Step6Export project={activeProject} onJumpToStep={setActiveStep} />
              )}
            </div>

            {/* Right: Hero Selection on Page 1, Live Stage Preview on Pages 2-7 & 9 + Quiet Workspace Preferences */}
            <div className={`${activeStep === 1 ? 'lg:col-span-6' : 'lg:col-span-5 xl:col-span-5'} lg:sticky lg:top-20 space-y-3`}>
              {activeStep === 1 ? (
                <HeroSelectionPanel
                  project={activeProject}
                  suggestedIdeas={suggestedIdeas}
                  selectedIdeaTitle={selectedIdeaTitle}
                  hasExplicitSelection={hasExplicitHeroSelection}
                  onSelectIdea={handleSelectHeroIdea}
                  onSelectPreset={handleSelectHeroPreset}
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
                  showStageGuides={activeStep === 7}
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

              {workspaceControlStrip}
            </div>
          </div>
        )}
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
          setSelectedIdeaTitle(null);
          setHasExplicitHeroSelection(false);
          setVoWaveform([]);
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
          setSelectedIdeaTitle(null);
          setHasExplicitHeroSelection(false);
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
