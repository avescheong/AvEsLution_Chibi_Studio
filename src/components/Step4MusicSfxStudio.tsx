import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Clapperboard,
  Music,
  Play,
  Square,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AudioMood,
  ChibiProject,
  SfxType,
  StudioMode,
} from '../types/studio';
import {
  auditionStudioSfx,
  playUiClick,
  setMoodMusicVolume,
  startMoodMusicPreview,
  stopMoodMusicPreview,
} from '../utils/sfx';
import { Step5StageMix } from './Step5StageMix';

interface Step4MusicSfxStudioProps {
  project: ChibiProject;
  studioMode: StudioMode;
  currentTime: number;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  selectedActorIndex: number;
  onSelectActorIndex: (idx: number) => void;
  onSeekToTime: (t: number) => void;
  onUpdateStoryboard: (
    updater: (sb: ChibiProject['storyboard']) => ChibiProject['storyboard'],
  ) => void;
  onNextStep: () => void;
}

const SOUNDTRACK_MOODS: Array<{
  id: AudioMood;
  title: string;
  vibe: string;
  bpm: string;
  accent: string;
}> = [
  {
    id: 'epic_battle',
    title: 'Epic Battle',
    vibe: 'Driving orchestral brass & taiko drums',
    bpm: '128 BPM',
    accent: 'border-red-500/70 bg-red-500/10 text-red-600 dark:text-red-400',
  },
  {
    id: 'playful_origin',
    title: 'Playful Origin',
    vibe: 'Bouncy pizzicato harp & bright marimba',
    bpm: '118 BPM',
    accent: 'border-amber-500/70 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  {
    id: 'suspense_dark',
    title: 'Suspense Dark',
    vibe: 'Low tension pulse & mysterious plucks',
    bpm: '92 BPM',
    accent: 'border-indigo-500/70 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
  },
  {
    id: 'triumphant_finale',
    title: 'Triumphant Finale',
    vibe: 'Soaring heroic fanfare & uplifting rhythm',
    bpm: '124 BPM',
    accent: 'border-emerald-500/70 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
];

const SFX_PADS: Array<{
  type: SfxType;
  label: string;
  hint: string;
}> = [
  { type: 'boom', label: 'Boom', hint: 'Cinema impact drop' },
  { type: 'clang', label: 'Clang', hint: 'Sword & armor clash' },
  { type: 'whoosh', label: 'Whoosh', hint: 'Whip-pan transition' },
  { type: 'pop', label: 'Pop', hint: 'Chibi emote bubble' },
  { type: 'boing', label: 'Boing', hint: 'Comic bounce jump' },
  { type: 'chime', label: 'Chime', hint: 'Sparkle & legend' },
  { type: 'record_scratch', label: 'Scratch', hint: 'Ironic plot twist' },
];

export function Step4MusicSfxStudio({
  project,
  studioMode,
  currentTime,
  selectedShotIndex,
  onSelectShotIndex,
  selectedActorIndex,
  onSelectActorIndex,
  onSeekToTime,
  onUpdateStoryboard,
  onNextStep,
}: Step4MusicSfxStudioProps) {
  const [viewMode, setViewMode] = useState<'sound' | 'stage'>('sound');
  const [playingMood, setPlayingMood] = useState<AudioMood | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [sfxVolume, setSfxVolume] = useState(0.8);
  const [autoDropSfx, setAutoDropSfx] = useState(true);
  const [pulsingPad, setPulsingPad] = useState<SfxType | null>(null);
  const [customMusicUrl, setCustomMusicUrl] = useState<string | null>(null);
  const [customMusicName, setCustomMusicName] = useState<string | null>(null);
  const [isDragOverMusic, setIsDragOverMusic] = useState(false);

  const musicFileInputRef = useRef<HTMLInputElement | null>(null);
  const { storyboard } = project;

  // Cleanly stop synth loop when leaving this page
  useEffect(() => {
    return () => {
      stopMoodMusicPreview();
    };
  }, []);

  // Revoke object URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (customMusicUrl) URL.revokeObjectURL(customMusicUrl);
    };
  }, [customMusicUrl]);

  const handleToggleMoodPlayback = (mood: AudioMood) => {
    if (playingMood === mood) {
      stopMoodMusicPreview();
      setPlayingMood(null);
      return;
    }
    startMoodMusicPreview(mood, musicVolume);
    setPlayingMood(mood);
  };

  const handleSelectEpisodeMood = (mood: AudioMood) => {
    playUiClick('confirm');
    onUpdateStoryboard((sb) => ({
      ...sb,
      meta: { ...sb.meta, music_mood: mood },
    }));
  };

  const handleSfxPadClick = (type: SfxType) => {
    auditionStudioSfx(type, sfxVolume);
    setPulsingPad(type);
    setTimeout(() => setPulsingPad((prev) => (prev === type ? null : prev)), 260);

    if (autoDropSfx) {
      onUpdateStoryboard((sb) => ({
        ...sb,
        sfx: [
          ...sb.sfx,
          { t: Number(currentTime.toFixed(2)), type, gain: Number(sfxVolume.toFixed(2)) },
        ].sort((a, b) => a.t - b.t),
      }));
    }
  };

  const handleUploadCustomMusic = (file: File) => {
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg)$/i.test(file.name)) return;
    stopMoodMusicPreview();
    setPlayingMood(null);
    const url = URL.createObjectURL(file);
    setCustomMusicUrl(url);
    setCustomMusicName(file.name);
    playUiClick('confirm');
  };

  const cycleActMood = (actIndex: number) => {
    const order: AudioMood[] = [
      'playful_origin',
      'epic_battle',
      'suspense_dark',
      'triumphant_finale',
    ];
    const currentMood = storyboard.audio_acts[actIndex]?.mood || 'epic_battle';
    const nextMood = order[(order.indexOf(currentMood) + 1) % order.length];
    onUpdateStoryboard((sb) => ({
      ...sb,
      audio_acts: sb.audio_acts.map((act, i) =>
        i === actIndex ? { ...act, mood: nextMood } : act,
      ),
    }));
    startMoodMusicPreview(nextMood, musicVolume);
    setPlayingMood(nextMood);
  };

  const removeSfxCue = (idx: number) => {
    playUiClick('soft');
    onUpdateStoryboard((sb) => ({
      ...sb,
      sfx: sb.sfx.filter((_, i) => i !== idx),
    }));
  };

  if (viewMode === 'stage') {
    return (
      <div className="space-y-5">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              setViewMode('sound');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <Music className="w-3.5 h-3.5" aria-hidden="true" />
            Music & SFX Studio
          </button>
          <button
            type="button"
            onClick={() => setViewMode('stage')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm cursor-pointer"
          >
            <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
            Shot Director ({storyboard.shots.length})
          </button>
        </div>

        <Step5StageMix
          project={project}
          studioMode={studioMode}
          currentTime={currentTime}
          selectedShotIndex={selectedShotIndex}
          onSelectShotIndex={onSelectShotIndex}
          selectedActorIndex={selectedActorIndex}
          onSelectActorIndex={onSelectActorIndex}
          onSeekToTime={onSeekToTime}
          onUpdateStoryboard={onUpdateStoryboard}
          onNextStep={onNextStep}
        />
      </div>
    );
  }

  return (
    <section aria-labelledby="step4-music-heading" className="space-y-6">
      <input
        ref={musicFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleUploadCustomMusic(f);
          e.target.value = '';
        }}
      />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step4-music-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
          >
            4. Music & SFX Soundboard
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Audition playable soundtrack moods, upload your own background music, and fire comic SFX cues directly onto your episode timeline.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            stopMoodMusicPreview();
            setPlayingMood(null);
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next: Export
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Mode Switch: Music & SFX Studio vs Shot Director */}
      <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setViewMode('sound')}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm cursor-pointer"
        >
          <Music className="w-3.5 h-3.5" aria-hidden="true" />
          Music & SFX Studio
        </button>
        <button
          type="button"
          onClick={() => {
            stopMoodMusicPreview();
            setPlayingMood(null);
            playUiClick('soft');
            setViewMode('stage');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
        >
          <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
          Shot Director ({storyboard.shots.length})
        </button>
      </div>

      {/* 1. INTERACTIVE PLAYABLE SOUNDTRACK MOOD DECK */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
              Playable Background Score Deck
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Click Play to hear each score live, or lock it as your episode theme.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <Volume2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <input
              type="range"
              aria-label="Music preview volume"
              min={10}
              max={100}
              value={Math.round(musicVolume * 100)}
              onChange={(e) => {
                const v = Number(e.target.value) / 100;
                setMusicVolume(v);
                setMoodMusicVolume(v);
              }}
              className="w-24"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {SOUNDTRACK_MOODS.map((mood) => {
            const isPlaying = playingMood === mood.id;
            const isSelected = storyboard.meta.music_mood === mood.id;
            return (
              <div
                key={mood.id}
                className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                  isSelected
                    ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-50">
                      {mood.title}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {mood.bpm}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{mood.vibe}</p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleMoodPlayback(mood.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      isPlaying
                        ? 'bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isPlaying ? (
                      <>
                        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                        Stop Score
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        Play Score
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectEpisodeMood(mood.id)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-amber-500 text-amber-700 dark:text-amber-300'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                    }`}
                  >
                    {isSelected ? 'Active Theme' : 'Use Theme'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Upload Custom Background Music Box */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOverMusic(true);
          }}
          onDragLeave={() => setIsDragOverMusic(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOverMusic(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleUploadCustomMusic(f);
          }}
          onClick={() => musicFileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              musicFileInputRef.current?.click();
            }
          }}
          className={`p-3.5 rounded-xl border border-dashed transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-3 ${
            isDragOverMusic
              ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-500/10'
              : 'border-slate-300 dark:border-slate-700 hover:border-amber-500/70'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs">
            <Upload className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {customMusicName
                ? `Custom Track: ${customMusicName}`
                : 'Or drop / upload your own background music track (.mp3 / .wav)'}
            </span>
          </div>
          {customMusicUrl && (
            <div onClick={(e) => e.stopPropagation()} className="w-full sm:w-52 shrink-0">
              <audio controls src={customMusicUrl} className="w-full h-8" />
            </div>
          )}
        </div>
      </div>

      {/* 2. FUN INTERACTIVE COMIC SFX SOUNDBOARD */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-500" aria-hidden="true" />
              Comic SFX Soundboard
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Tap any pad to hear it live. Playhead at{' '}
              <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {currentTime.toFixed(2)}s
              </span>
              .
            </p>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoDropSfx}
                onChange={(e) => setAutoDropSfx(e.target.checked)}
              />
              Stamp onto timeline
            </label>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Vol</span>
              <input
                type="range"
                aria-label="SFX pad volume"
                min={20}
                max={100}
                value={Math.round(sfxVolume * 100)}
                onChange={(e) => setSfxVolume(Number(e.target.value) / 100)}
                className="w-20"
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {SFX_PADS.map((pad) => {
            const isPulsing = pulsingPad === pad.type;
            return (
              <button
                key={pad.type}
                type="button"
                onClick={() => handleSfxPadClick(pad.type)}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer active:scale-95 ${
                  isPulsing
                    ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-md scale-[0.98]'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500/80 text-slate-900 dark:text-slate-100'
                }`}
              >
                <div className="text-sm font-bold">{pad.label}</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    isPulsing ? 'text-slate-900/80' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {pad.hint}
                </div>
              </button>
            );
          })}
        </div>

        {/* Stamped SFX Timeline Cues */}
        {storyboard.sfx.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Timeline SFX Cues ({storyboard.sfx.length})
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {storyboard.sfx.map((cue, idx) => (
                <div
                  key={`${cue.type}-${cue.t}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSeekToTime(cue.t);
                      auditionStudioSfx(cue.type, sfxVolume);
                    }}
                    className="font-mono tabular-nums text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {cue.t.toFixed(1)}s
                  </button>
                  <span className="font-medium text-slate-800 dark:text-slate-200">{cue.type}</span>
                  <button
                    type="button"
                    onClick={() => removeSfxCue(idx)}
                    aria-label={`Remove ${cue.type} cue at ${cue.t}s`}
                    className="text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 3. CLICK-TO-CYCLE ACT MOOD TIMELINE */}
      {storyboard.audio_acts.length > 0 && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Episode Music Acts (click any act to switch & audition mood)
            </span>
            <span className="font-mono tabular-nums text-slate-500">
              {storyboard.audio_acts.length} acts
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {storyboard.audio_acts.map((act, idx) => (
              <button
                key={`act-${idx}`}
                type="button"
                onClick={() => cycleActMood(idx)}
                className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-amber-500 text-left transition-colors cursor-pointer"
              >
                <div className="font-mono text-[10px] tabular-nums text-slate-400">
                  {act.start.toFixed(0)}s – {act.end.toFixed(0)}s
                </div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                  {act.mood.replace(/_/g, ' ')}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
