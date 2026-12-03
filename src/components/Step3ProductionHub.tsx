import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  ExternalLink,
  FileAudio,
  Mic,
  Music,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  AudioMood,
  ChibiProject,
  NarratorVoice,
  SfxType,
  StudioMode,
  VoSegment,
  VoSettings,
  WorkMode,
} from '../types/studio';
import {
  auditVerbatimCaptions,
  estimateSegmentDuration,
  tokenizeWords,
} from '../utils/captionAligner';
import {
  buildCleanVoiceoverText,
  buildGeminiLaunchUrl,
  buildMusicBridgePrompt,
  buildScriptBridgePrompt,
  buildStoryboardBridgePrompt,
  buildVoiceoverGenerationPrompt,
  parseScriptBridgeResponse,
  parseStoryboardBridgeResponse,
} from '../utils/geminiBridge';
import {
  auditionStudioSfx,
  playUiClick,
  setMoodMusicVolume,
  startMoodMusicPreview,
  stopMoodMusicPreview,
} from '../utils/sfx';
import { Step5StageMix } from './Step5StageMix';

interface Step3ProductionHubProps {
  project: ChibiProject;
  studioMode: StudioMode;
  workMode: WorkMode;
  currentTime: number;
  selectedShotIndex: number;
  onSelectShotIndex: (idx: number) => void;
  selectedActorIndex: number;
  onSelectActorIndex: (idx: number) => void;
  onUpdateVo: (patch: Partial<VoSettings>) => void;
  onRealignCaptions: () => void;
  onUploadVoiceoverFile?: (file: File) => void;
  onUpdateCaptionSync?: (patch: { offsetSec?: number; stretch?: number; reset?: boolean }) => void;
  onImportSubtitleFile?: (file: File) => void;
  onSeekToTime: (t: number) => void;
  onUpdateStoryboard: (
    updater: (sb: ChibiProject['storyboard']) => ChibiProject['storyboard'],
  ) => void;
  onNextStep: () => void;
}

const VOICES: Array<{ id: NarratorVoice; tone: string }> = [
  { id: 'Fenrir', tone: 'Deep heroic documentary' },
  { id: 'Kore', tone: 'Crisp modern storyteller' },
  { id: 'Puck', tone: 'Playful witty narrator' },
  { id: 'Charon', tone: 'Dramatic dark chronicle' },
];

const SOUNDTRACK_MOODS: Array<{
  id: AudioMood;
  title: string;
  vibe: string;
  bpm: string;
}> = [
  {
    id: 'epic_battle',
    title: 'Epic Battle',
    vibe: 'Driving orchestral brass & taiko drums',
    bpm: '128 BPM',
  },
  {
    id: 'playful_origin',
    title: 'Playful Origin',
    vibe: 'Bouncy pizzicato harp & bright marimba',
    bpm: '118 BPM',
  },
  {
    id: 'suspense_dark',
    title: 'Suspense Dark',
    vibe: 'Low tension pulse & mysterious plucks',
    bpm: '92 BPM',
  },
  {
    id: 'triumphant_finale',
    title: 'Triumphant Finale',
    vibe: 'Soaring heroic fanfare & uplifting rhythm',
    bpm: '124 BPM',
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
  { type: 'dramatic_dun', label: 'Dramatic Dun', hint: 'Plot reveal sting' },
];

export function Step3ProductionHub({
  project,
  studioMode,
  workMode,
  currentTime,
  selectedShotIndex,
  onSelectShotIndex,
  selectedActorIndex,
  onSelectActorIndex,
  onUpdateVo,
  onRealignCaptions,
  onUploadVoiceoverFile,
  onUpdateCaptionSync,
  onImportSubtitleFile,
  onSeekToTime,
  onUpdateStoryboard,
  onNextStep,
}: Step3ProductionHubProps) {
  const { vo, storyboard } = project;
  const [activeTab, setActiveTab] = useState<'voice' | 'storyboard' | 'music'>('voice');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Voiceover states
  const [masterAudioUrl, setMasterAudioUrl] = useState<string | null>(
    vo.masterAudioDataUrl || vo.segments[0]?.audioDataUrl || null,
  );
  const [masterAudioName, setMasterAudioName] = useState<string | null>(
    vo.masterAudioFileName ||
      (vo.segments[0]?.audioDataUrl ? vo.segments[0].audioFileName || 'voiceover.wav' : null),
  );
  const srtInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const nextUrl = vo.masterAudioDataUrl || vo.segments[0]?.audioDataUrl || null;
    const nextName =
      vo.masterAudioFileName ||
      (vo.segments[0]?.audioDataUrl ? vo.segments[0].audioFileName || 'voiceover.wav' : null);
    setMasterAudioUrl(nextUrl);
    setMasterAudioName(nextName);
  }, [vo.masterAudioDataUrl, vo.masterAudioFileName, vo.segments]);
  const [isDragOverVo, setIsDragOverVo] = useState(false);
  const [showSceneEditor, setShowSceneEditor] = useState(studioMode === 'advanced');
  const [showScriptWriter, setShowScriptWriter] = useState(false);
  const [scriptBridgePaste, setScriptBridgePaste] = useState('');
  const [busySegId, setBusySegId] = useState<number | null>(null);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);

  // Storyboard paste/upload states
  const [showStoryboardPaste, setShowStoryboardPaste] = useState(false);
  const [storyboardPaste, setStoryboardPaste] = useState('');

  // Music & SFX states
  const [playingMood, setPlayingMood] = useState<AudioMood | null>(null);
  const [musicVolume, setMusicVolume] = useState(0.7);
  const [sfxVolume, setSfxVolume] = useState(0.8);
  const [autoDropSfx, setAutoDropSfx] = useState(true);
  const [pulsingPad, setPulsingPad] = useState<SfxType | null>(null);
  const [customMusicUrl, setCustomMusicUrl] = useState<string | null>(null);
  const [customMusicName, setCustomMusicName] = useState<string | null>(null);
  const [isDragOverMusic, setIsDragOverMusic] = useState(false);

  const bulkVoInputRef = useRef<HTMLInputElement | null>(null);
  const storyboardFileInputRef = useRef<HTMLInputElement | null>(null);
  const musicFileInputRef = useRef<HTMLInputElement | null>(null);

  // Cleanly stop synth loop when switching away from Music tab or unmounting
  useEffect(() => {
    if (activeTab !== 'music') {
      stopMoodMusicPreview();
      setPlayingMood(null);
    }
    return () => {
      stopMoodMusicPreview();
    };
  }, [activeTab]);

  // Revoke custom music blob URL when replaced or unmounted
  useEffect(() => {
    return () => {
      if (customMusicUrl) URL.revokeObjectURL(customMusicUrl);
    };
  }, [customMusicUrl]);

  // Full Gemini Voiceover generation prompt (asks Gemini to generate audio & provide download link)
  const voGenerationPrompt = useMemo(() => buildVoiceoverGenerationPrompt(project), [project]);
  // Pure clean spoken narration ONLY — zero headers, zero [Scene] tags — for preview & raw copy
  const cleanVoScript = useMemo(() => buildCleanVoiceoverText(project), [project]);
  const scriptWriterPrompt = useMemo(() => buildScriptBridgePrompt(project), [project]);
  const storyboardPrompt = useMemo(() => buildStoryboardBridgePrompt(project), [project]);
  const musicPrompt = useMemo(() => buildMusicBridgePrompt(project), [project]);

  const audit = useMemo(
    () => auditVerbatimCaptions(vo.segments, storyboard.captions),
    [vo.segments, storyboard.captions],
  );

  const totalWords = useMemo(
    () => vo.segments.reduce((acc, s) => acc + tokenizeWords(s.text).length, 0),
    [vo.segments],
  );
  const totalEstDur = useMemo(
    () =>
      vo.segments.reduce(
        (acc, s) =>
          acc +
          (s.durationSec || estimateSegmentDuration(s.text, project.format.wpm)) +
          s.gap_after,
        0,
      ),
    [vo.segments, project.format.wpm],
  );

  const copyPrompt = (key: string, text: string, msg: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setStatusMsg(msg);
    setErrorMsg(null);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2400);
  };

  const updateSegment = (index: number, patch: Partial<VoSegment>) => {
    const next = vo.segments.map((seg, i) => {
      if (i !== index) return seg;
      const merged = { ...seg, ...patch };
      if (patch.text !== undefined && !merged.audioDataUrl) {
        merged.durationSec = estimateSegmentDuration(merged.text, project.format.wpm);
      }
      return merged;
    });
    onUpdateVo({ segments: next });
  };

  const addSegment = () => {
    playUiClick('soft');
    const nextId = vo.segments.length + 1;
    const text = 'Add your next punchy historical revelation here.';
    onUpdateVo({
      segments: [
        ...vo.segments,
        {
          id: nextId,
          sceneTitle: `Scene ${nextId}`,
          text,
          deliveryStyle: 'Engaging documentary pace',
          gap_after: 0.4,
          durationSec: estimateSegmentDuration(text, project.format.wpm),
          audioFileName: `vo/seg_${String(nextId).padStart(2, '0')}.wav`,
          silenceTrimmed: vo.silenceRemove,
        },
      ],
    });
  };

  const removeSegment = (index: number) => {
    if (vo.segments.length <= 1) return;
    playUiClick('soft');
    onUpdateVo({ segments: vo.segments.filter((_, i) => i !== index) });
  };

  const handleVoiceoverUploadFiles = async (files: FileList | File[]) => {
    const audioFiles = Array.from(files).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg|webm)$/i.test(f.name),
    );
    if (audioFiles.length === 0) {
      setErrorMsg('Please drop or select an audio file (.mp3, .wav, .m4a, or .ogg).');
      return;
    }
    setErrorMsg(null);

    if (audioFiles.length === 1) {
      const file = audioFiles[0];
      if (onUploadVoiceoverFile) {
        onUploadVoiceoverFile(file);
        setMasterAudioName(file.name);
        setStatusMsg(
          `Uploaded "${file.name}" & synced captions to audio waveform! Use Caption Sync below if you want fine adjustments.`,
        );
        playUiClick('confirm');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const audioDataUrl = String(reader.result || '');
        setMasterAudioUrl(audioDataUrl);
        setMasterAudioName(file.name);
        updateSegment(0, { audioDataUrl, audioFileName: file.name });
        onRealignCaptions();
        playUiClick('confirm');
      };
      reader.readAsDataURL(file);
      return;
    }

    // Properly await all multi-clip metadata loads before aligning captions
    const clips = audioFiles.slice(0, vo.segments.length);
    const loadedClips = await Promise.all(
      clips.map(
        (file, idx) =>
          new Promise<{ idx: number; audioDataUrl: string; name: string; durationSec: number }>(
            (resolve) => {
              const reader = new FileReader();
              reader.onload = () => {
                const audioDataUrl = String(reader.result || '');
                const audio = new Audio(audioDataUrl);
                audio.onloadedmetadata = () => {
                  const measured = Number.isFinite(audio.duration) && audio.duration > 0.2
                    ? Number(audio.duration.toFixed(2))
                    : vo.segments[idx].durationSec;
                  resolve({ idx, audioDataUrl, name: file.name, durationSec: measured });
                };
                audio.onerror = () =>
                  resolve({
                    idx,
                    audioDataUrl,
                    name: file.name,
                    durationSec: vo.segments[idx].durationSec,
                  });
              };
              reader.onerror = () =>
                resolve({
                  idx,
                  audioDataUrl: '',
                  name: file.name,
                  durationSec: vo.segments[idx].durationSec,
                });
              reader.readAsDataURL(file);
            },
          ),
      ),
    );

    const nextSegs = vo.segments.map((seg, idx) => {
      const match = loadedClips.find((c) => c.idx === idx && c.audioDataUrl);
      return match
        ? {
            ...seg,
            audioDataUrl: match.audioDataUrl,
            audioFileName: match.name,
            durationSec: match.durationSec,
          }
        : seg;
    });

    if (loadedClips[0]?.audioDataUrl) {
      setMasterAudioUrl(loadedClips[0].audioDataUrl);
      setMasterAudioName(`${loadedClips.length} scene audio clips loaded`);
    }
    onUpdateVo({
      segments: nextSegs,
      masterAudioDataUrl: undefined,
      masterAudioFileName: undefined,
      masterDurationSec: undefined,
      speechStartSec: undefined,
      speechEndSec: undefined,
      detectedPauseTimes: undefined,
    });
    setTimeout(() => onRealignCaptions(), 0);
    setStatusMsg(`Loaded ${loadedClips.length} voiceover clips across scenes & synced captions!`);
    playUiClick('confirm');
  };

  const handleImportScriptBridge = () => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const segments = parseScriptBridgeResponse(
        scriptBridgePaste,
        project.format.wpm,
        vo.silenceRemove,
      );
      onUpdateVo({ segments });
      onRealignCaptions();
      setScriptBridgePaste('');
      setShowScriptWriter(false);
      setStatusMsg(
        `Imported ${segments.length} clean narration beats from Gemini & locked verbatim captions!`,
      );
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid Gemini script reply.');
    }
  };

  const handleImportStoryboardReply = (rawText: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const parsed = parseStoryboardBridgeResponse(rawText, project);
      onUpdateStoryboard((sb) => ({
        ...sb,
        meta: {
          ...sb.meta,
          music_mood: parsed.musicMood || sb.meta.music_mood,
        },
        audio_acts: parsed.audioActs || sb.audio_acts,
        shots: parsed.shots,
      }));
      onSelectShotIndex(0);
      setStoryboardPaste('');
      setShowStoryboardPaste(false);
      setStatusMsg(`Loaded ${parsed.shots.length} storyboard shots from Gemini!`);
      playUiClick('confirm');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read Storyboard JSON.');
    }
  };

  const handleGenerateOnlineScript = async () => {
    setIsGeneratingScript(true);
    setErrorMsg(null);
    setStatusMsg(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: project.storyBible.story_title,
          storyBible: project.storyBible,
          targetSeconds: project.format.runtimeSec,
          wpm: project.format.wpm,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not generate script via API.');
      } else if (Array.isArray(data.segments) && data.segments.length > 0) {
        const mapped: VoSegment[] = data.segments.map(
          (
            s: { id?: number; sceneTitle?: string; text: string; deliveryStyle?: string },
            i: number,
          ) => ({
            id: s.id ?? i + 1,
            sceneTitle: s.sceneTitle || `Scene ${i + 1}`,
            text: s.text,
            deliveryStyle: s.deliveryStyle || 'Punchy documentary narrator',
            gap_after: 0.45,
            durationSec: estimateSegmentDuration(s.text, project.format.wpm),
            audioFileName: `vo/seg_${String(i + 1).padStart(2, '0')}.wav`,
            silenceTrimmed: vo.silenceRemove,
          }),
        );
        onUpdateVo({ segments: mapped });
        onRealignCaptions();
        setStatusMsg(`Generated ${mapped.length} scenes via API & synced captions.`);
        playUiClick('confirm');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Script request failed.');
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleSynthesizeSegmentTts = async (seg: VoSegment, index: number) => {
    setBusySegId(seg.id);
    setErrorMsg(null);
    setStatusMsg(null);
    playUiClick('soft');
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: seg.text, voice: vo.voice }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'TTS unavailable' }));
        setErrorMsg(err.error || 'Direct API TTS unavailable — use Gemini Voiceover Upload.');
        return;
      }
      const blob = await res.blob();
      const reader = new FileReader();
      reader.onload = () => {
        const audioDataUrl = String(reader.result || '');
        const audio = new Audio(audioDataUrl);
        audio.onloadedmetadata = () => {
          const measured = Number.isFinite(audio.duration)
            ? Number(audio.duration.toFixed(2))
            : estimateSegmentDuration(seg.text, project.format.wpm);
          updateSegment(index, {
            audioDataUrl,
            audioFileName: `vo/seg_${String(seg.id).padStart(2, '0')}.wav`,
            durationSec: measured,
          });
          setStatusMsg(`Synthesized Scene ${seg.id} (${measured}s) with ${vo.voice}.`);
          playUiClick('confirm');
        };
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'TTS network error.');
    } finally {
      setBusySegId(null);
    }
  };

  // Music & SFX handlers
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
    setStatusMsg(`Loaded custom soundtrack "${file.name}".`);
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

  return (
    <section aria-labelledby="step3-hub-heading" className="space-y-6">
      {/* Hidden File Pickers */}
      <input
        ref={bulkVoInputRef}
        type="file"
        multiple
        accept="audio/*,.mp3,.wav,.m4a,.ogg"
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) handleVoiceoverUploadFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={storyboardFileInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            const reader = new FileReader();
            reader.onload = () => handleImportStoryboardReply(String(reader.result || ''));
            reader.readAsText(f);
          }
          e.target.value = '';
        }}
      />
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
      <input
        ref={srtInputRef}
        type="file"
        accept=".srt,.vtt,text/vtt,text/plain"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && onImportSubtitleFile) onImportSubtitleFile(f);
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            Step 3 of 9 · Audio &amp; Narration
          </div>
          <h1
            id="step3-hub-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            Voice &amp; Music
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Generate or upload your spoken voiceover audio to lock exact episode duration &amp; synced captions, and pick your soundtrack before Scene Planning.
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
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-end cursor-pointer"
        >
          <span>Next: Scene Planner</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 3-TAB HUB SWITCHER: Voiceover Script | Music & SFX | Storyboard */}
      <div className="inline-flex flex-wrap items-center gap-0.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            stopMoodMusicPreview();
            setPlayingMood(null);
            playUiClick('soft');
            setActiveTab('voice');
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'voice'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Mic className="w-3.5 h-3.5" aria-hidden="true" />
          Voiceover ({totalWords}w)
        </button>
        <button
          type="button"
          onClick={() => {
            playUiClick('soft');
            setActiveTab('music');
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'music'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Music className="w-3.5 h-3.5" aria-hidden="true" />
          Music &amp; SFX
        </button>
        <button
          type="button"
          onClick={() => {
            stopMoodMusicPreview();
            setPlayingMood(null);
            playUiClick('soft');
            setActiveTab('storyboard');
          }}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer ${
            activeTab === 'storyboard'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
          }`}
        >
          <Clapperboard className="w-3.5 h-3.5" aria-hidden="true" />
          Storyboard ({storyboard.shots.length})
        </button>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: CLEAN VOICEOVER SCRIPT & UPLOAD                              */}
      {/* =================================================================== */}
      {activeTab === 'voice' && (
        <div className="space-y-5">
          <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-5">
            {/* Crisp 2-Button Pair (single-line, zero truncation) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                href={buildGeminiLaunchUrl(voGenerationPrompt)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  copyPrompt(
                    'vo-script',
                    voGenerationPrompt,
                    'Copied Voiceover Generation Prompt (asks Gemini to create downloadable audio) & opened Gemini! Press Ctrl+V in Gemini, download the file, then drop it below.',
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'vo-script' ? (
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {copiedKey === 'vo-script'
                    ? 'VO Prompt Copied · Opening Gemini'
                    : '1. Copy VO Prompt & Open Gemini'}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  bulkVoInputRef.current?.click();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>2. Upload Voiceover (.mp3 / .wav)</span>
              </button>
            </div>

            {/* Dedicated Drag & Drop Voiceover Upload Box */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOverVo(true);
              }}
              onDragLeave={() => setIsDragOverVo(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOverVo(false);
                if (e.dataTransfer.files?.length) handleVoiceoverUploadFiles(e.dataTransfer.files);
              }}
              onClick={() => bulkVoInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  bulkVoInputRef.current?.click();
                }
              }}
              className={`p-4 rounded-xl border-2 border-dashed transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-between gap-3 ${
                isDragOverVo
                  ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 hover:border-amber-500/70'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <FileAudio className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {masterAudioName
                      ? `Voiceover Ready: ${masterAudioName}`
                      : 'Drop your generated Voiceover audio here (1 full track or scene clips)'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Supports MP3, WAV, M4A, OGG · Automatically syncs karaoke caption timing
                  </div>
                </div>
              </div>

              {masterAudioUrl && (
                <div onClick={(e) => e.stopPropagation()} className="w-full sm:w-56 shrink-0">
                  <audio controls src={masterAudioUrl} className="w-full h-8" />
                </div>
              )}
            </div>

            {/* Clean Spoken VO Script Box (100% pure spoken text, ZERO [Scene] headers!) */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Clean Spoken VO Script
                  </span>
                  <span className="text-slate-400" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {vo.segments.length} beats · {totalWords} words ·{' '}
                    {vo.masterDurationSec && vo.masterDurationSec > 1 ? (
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {vo.masterDurationSec.toFixed(1)}s locked
                      </strong>
                    ) : (
                      `~${totalEstDur.toFixed(1)}s est`
                    )}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      copyPrompt(
                        'raw-vo',
                        cleanVoScript,
                        'Copied pure spoken VO script text only (no instructions or headers).',
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                  >
                    {copiedKey === 'raw-vo' ? (
                      <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="w-3 h-3" aria-hidden="true" />
                    )}
                    {copiedKey === 'raw-vo' ? 'Copied' : 'Copy Script Only'}
                  </button>
                  <select
                    aria-label="Narrator voice style"
                    value={vo.voice}
                    onChange={(e) => onUpdateVo({ voice: e.target.value as NarratorVoice })}
                    className="text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 px-2 py-1"
                  >
                    {VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.id} ({v.tone})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div
                data-testid="full-voice-script-preview"
                className="max-h-60 overflow-y-auto studio-scroll rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/80 dark:bg-[#0A0F1C] p-4 text-[13px] leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap font-sans"
              >
                {cleanVoScript}
              </div>
            </div>

            {/* Quiet Verbatim Caption Status Strip */}
            <div
              data-testid="verbatim-caption-gate"
              className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2">
                {audit.passed ? (
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle
                    className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {audit.passed
                    ? `Captions Locked: 0 missing words · ${storyboard.captions.length} karaoke chunks`
                    : `Captions out of sync (${audit.missingWords.length} words changed)`}
                </span>
              </div>

              <div className="flex items-center gap-3">
                {!audit.passed && (
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onRealignCaptions();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-amber-600 text-white dark:bg-amber-500 dark:text-slate-950 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Sync Captions
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setShowScriptWriter((v) => !v);
                  }}
                  className="text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  {showScriptWriter ? 'Hide Script Writer' : 'Rewrite Script with Gemini'}
                </button>
              </div>
            </div>

            {/* Caption & Voiceover Sync Fine-Tune Strip */}
            {onUpdateCaptionSync && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Caption ↔ Voiceover Sync Fine-Tune
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {vo.speechStartSec !== undefined && vo.speechEndSec !== undefined && (
                      <span>
                        Speech: {vo.speechStartSec.toFixed(1)}s–{vo.speechEndSec.toFixed(1)}s ·{' '}
                        {vo.detectedPauseTimes?.length ?? 0} pauses
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('confirm');
                        onRealignCaptions();
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      Re-Sync to VO
                    </button>
                    {onImportSubtitleFile && (
                      <button
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          srtInputRef.current?.click();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                      >
                        <Upload className="w-3 h-3" aria-hidden="true" />
                        Import .SRT/.VTT
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                      <span>Start Offset (Earlier ← → Later)</span>
                      <span className="font-mono font-semibold">
                        {(vo.captionOffsetSec ?? 0) >= 0 ? '+' : ''}
                        {(vo.captionOffsetSec ?? 0).toFixed(2)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Caption start offset seconds"
                      min={-2}
                      max={2}
                      step={0.05}
                      value={vo.captionOffsetSec ?? 0}
                      onChange={(e) => onUpdateCaptionSync({ offsetSec: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                      <span>Timing Speed / Stretch</span>
                      <span className="font-mono font-semibold">
                        {(vo.captionStretch ?? 1).toFixed(2)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Caption timing stretch"
                      min={0.9}
                      max={1.1}
                      step={0.01}
                      value={vo.captionStretch ?? 1}
                      onChange={(e) => onUpdateCaptionSync({ stretch: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Optional: Ask Gemini to Rewrite Script */}
            {showScriptWriter && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Write a Fresh Narration Script with Gemini
                  </span>
                  {workMode === 'offline' ? (
                    <a
                      href={buildGeminiLaunchUrl(scriptWriterPrompt)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        copyPrompt(
                          'script-writer',
                          scriptWriterPrompt,
                          'Copied Script Writer prompt & opened Gemini! Paste Gemini’s JSON reply below.',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Script Prompt & Open Gemini
                      <ExternalLink className="w-3 h-3 opacity-75" aria-hidden="true" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={handleGenerateOnlineScript}
                      disabled={isGeneratingScript}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      {isGeneratingScript ? 'Writing...' : 'Generate Script via API'}
                    </button>
                  )}
                </div>
                <div className="flex gap-2">
                  <textarea
                    aria-label="Paste Gemini App script JSON reply"
                    rows={2}
                    value={scriptBridgePaste}
                    onChange={(e) => setScriptBridgePaste(e.target.value)}
                    placeholder="Paste Gemini’s new script reply here..."
                    className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2"
                  />
                  <button
                    type="button"
                    onClick={handleImportScriptBridge}
                    disabled={!scriptBridgePaste.trim()}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap self-start cursor-pointer"
                  >
                    Import Script
                  </button>
                </div>
              </div>
            )}

            {statusMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>
            )}
            {errorMsg && <p className="text-xs text-red-700 dark:text-red-400">{errorMsg}</p>}
          </div>

          {/* Collapsible Per-Scene Script Editor */}
          <div className="studio-card p-5 rounded-2xl space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Edit Individual Beats ({vo.segments.length} scenes)
              </div>
              <div className="flex items-center gap-2">
                {showSceneEditor && (
                  <button
                    type="button"
                    onClick={addSegment}
                    className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add Beat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setShowSceneEditor((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {showSceneEditor ? 'Hide Beats' : 'Edit Beats'}
                  {showSceneEditor ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {showSceneEditor && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                {studioMode === 'advanced' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor="cap-max-words" className="text-slate-600 dark:text-slate-300">
                          Max Words / Chunk
                        </label>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {vo.maxWords}w
                        </span>
                      </div>
                      <input
                        id="cap-max-words"
                        type="range"
                        min={4}
                        max={8}
                        value={vo.maxWords}
                        onChange={(e) => onUpdateVo({ maxWords: Number(e.target.value) })}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor="cap-max-chars" className="text-slate-600 dark:text-slate-300">
                          Max Chars / Line
                        </label>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {vo.maxChars}ch
                        </span>
                      </div>
                      <input
                        id="cap-max-chars"
                        type="range"
                        min={32}
                        max={48}
                        value={vo.maxChars}
                        onChange={(e) => onUpdateVo({ maxChars: Number(e.target.value) })}
                        className="w-full"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <label htmlFor="cap-leadin" className="text-slate-600 dark:text-slate-300">
                          Attack Lead-In
                        </label>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {vo.leadInMs}ms
                        </span>
                      </div>
                      <input
                        id="cap-leadin"
                        type="range"
                        min={-50}
                        max={0}
                        step={5}
                        value={vo.leadInMs}
                        onChange={(e) => onUpdateVo({ leadInMs: Number(e.target.value) })}
                        className="w-full"
                      />
                    </div>
                  </div>
                )}

                {vo.segments.map((seg, idx) => (
                  <div
                    key={`${seg.id}-${idx}`}
                    className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            const offset = vo.segments
                              .slice(0, idx)
                              .reduce((acc, s) => acc + s.durationSec + s.gap_after, 0);
                            onSeekToTime(Number(offset.toFixed(2)));
                          }}
                          className="font-mono text-xs text-amber-600 dark:text-amber-400 hover:underline shrink-0 cursor-pointer"
                        >
                          #{seg.id}
                        </button>
                        <input
                          type="text"
                          aria-label={`Scene ${seg.id} title`}
                          value={seg.sceneTitle}
                          onChange={(e) => updateSegment(idx, { sceneTitle: e.target.value })}
                          className="text-xs font-semibold bg-transparent text-slate-900 dark:text-slate-100 outline-none flex-1 min-w-0"
                        />
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] tabular-nums text-slate-500">
                          {seg.durationSec.toFixed(1)}s
                        </span>
                        {workMode === 'online' && (
                          <button
                            type="button"
                            onClick={() => handleSynthesizeSegmentTts(seg, idx)}
                            disabled={busySegId === seg.id}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            <Mic className="w-3 h-3" aria-hidden="true" />
                            {busySegId === seg.id ? 'TTS…' : 'TTS'}
                          </button>
                        )}
                        {vo.segments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeSegment(idx)}
                            aria-label={`Delete Scene ${seg.id}`}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      aria-label={`Scene ${seg.id} narration text`}
                      value={seg.text}
                      onChange={(e) => updateSegment(idx, { text: e.target.value })}
                      className="w-full text-xs rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 p-2"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                stopMoodMusicPreview();
                setPlayingMood(null);
                playUiClick('step');
                onNextStep();
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors cursor-pointer"
            >
              Continue to 4. Scene Planner
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: STORYBOARD BRIDGE + INTERACTIVE SHOT DIRECTOR                */}
      {/* =================================================================== */}
      {activeTab === 'storyboard' && (
        <div className="space-y-5">
          <div className="studio-card p-5 rounded-2xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                href={buildGeminiLaunchUrl(storyboardPrompt)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  copyPrompt(
                    'storyboard',
                    storyboardPrompt,
                    'Copied Storyboard Prompt & opened Gemini! Paste Gemini’s JSON reply into Button 2 to update your shot list.',
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'storyboard' ? (
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {copiedKey === 'storyboard'
                    ? 'Storyboard Copied · Opening Gemini'
                    : '1. Copy Storyboard & Open Gemini'}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  setShowStoryboardPaste((v) => !v);
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>2. Paste / Upload Storyboard Reply</span>
              </button>
            </div>

            {showStoryboardPaste && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">
                    Paste Gemini’s Storyboard JSON (or upload file)
                  </span>
                  <button
                    type="button"
                    onClick={() => storyboardFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    <Upload className="w-3 h-3" aria-hidden="true" />
                    Upload File
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    rows={3}
                    value={storyboardPaste}
                    onChange={(e) => setStoryboardPaste(e.target.value)}
                    placeholder="Paste Gemini’s Storyboard JSON here..."
                    className="flex-1 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-2.5"
                  />
                  <button
                    type="button"
                    onClick={() => handleImportStoryboardReply(storyboardPaste)}
                    disabled={!storyboardPaste.trim()}
                    className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 disabled:opacity-40 whitespace-nowrap self-start cursor-pointer"
                  >
                    Apply Shots
                  </button>
                </div>
              </div>
            )}

            {statusMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>
            )}
            {errorMsg && <p className="text-xs text-red-700 dark:text-red-400">{errorMsg}</p>}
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
            embedded
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: MUSIC & COMIC SFX SOUNDBOARD                                 */}
      {/* =================================================================== */}
      {activeTab === 'music' && (
        <div className="space-y-5">
          {/* 2-Button Music Bridge + Playable Background Score Deck */}
          <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <a
                href={buildGeminiLaunchUrl(musicPrompt)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  copyPrompt(
                    'music-prompt',
                    musicPrompt,
                    'Copied Instrumental Music Brief & opened Gemini! Upload your music track with Button 2 or play a built-in score below.',
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedKey === 'music-prompt' ? (
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {copiedKey === 'music-prompt'
                    ? 'Music Brief Copied · Opening Gemini'
                    : '1. Copy Music Prompt & Open Gemini'}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  musicFileInputRef.current?.click();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>2. Upload Music Track (.mp3 / .wav)</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                  Playable Background Score Deck
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Click Play to audition each score live, or lock it as your episode theme.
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

            {/* Drag & Drop Custom Music Track */}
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
                    : 'Or drop your own background music track (.mp3 / .wav) here'}
                </span>
              </div>
              {customMusicUrl && (
                <div onClick={(e) => e.stopPropagation()} className="w-full sm:w-52 shrink-0">
                  <audio controls src={customMusicUrl} className="w-full h-8" />
                </div>
              )}
            </div>

            {statusMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{statusMsg}</p>
            )}
          </div>

          {/* Interactive Comic SFX Soundboard */}
          <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-4">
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

            {storyboard.sfx.length > 0 && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Timeline SFX Cues ({storyboard.sfx.length})
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto studio-scroll pb-1">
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
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {cue.type}
                      </span>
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

          {/* Click-to-Cycle Episode Music Acts */}
          {storyboard.audio_acts.length > 0 && (
            <div className="studio-card p-5 rounded-2xl space-y-3">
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
        </div>
      )}
    </section>
  );
}
