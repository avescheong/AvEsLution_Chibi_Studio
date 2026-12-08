/**
 * AvEsLuTion What-If-Born Chibi Studio — v4.3 Domain & Engine Contracts
 * Exact schema parity with engine_v43/scripts/*.py
 */

export type StudioMode = 'simple' | 'advanced';
export type WorkMode = 'online' | 'offline';
export type ThemeMode = 'light' | 'dark';

export type ProductionEngine = 'chibi_v43_rgba' | 'procedural_fallback';
export type AspectRatioMode = '16:9' | '9:16' | 'dual';
export type RuntimePreset = 60 | 90 | 120 | 180 | 300;

export type HeroTrack =
  | 'greek_myth'
  | 'three_kingdoms'
  | 'samurai_japan'
  | 'ancient_empires'
  | 'inventors';

export type ChromaKeyColor = 'green' | 'magenta';
export type AlphaKeyMode = 'auto' | 'green' | 'magenta' | 'white_smart';
export type NarratorVoice = 'Fenrir' | 'Kore' | 'Puck' | 'Charon';

export type MotionStyle =
  | 'hop'
  | 'bounce'
  | 'float'
  | 'breathe'
  | 'shiver'
  | 'leap'
  | 'walk_in_left'
  | 'walk_in_right'
  | 'sway'
  | 'none';
export type ActorTransitionType =
  | 'fade'
  | 'fade_pop'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up'
  | 'none';
export type EmoteType =
  | 'sparkle'
  | 'anger'
  | 'sweat'
  | 'shock'
  | 'question'
  | 'heart'
  | 'none';
export type ParallaxType =
  | 'clouds'
  | 'embers'
  | 'dust'
  | 'sparkles'
  | 'sparks'
  | 'petals'
  | 'bubbles'
  | 'speedlines'
  | 'none';
export type TransitionType = 'cut' | 'whip_pan' | 'whip_left' | 'whip_right' | 'zoom_punch';
export type CameraPreset =
  | 'static'
  | 'zoom_in'
  | 'zoom_out'
  | 'pan_right'
  | 'pan_left'
  | 'ken_burns'
  | 'tilt_up'
  | 'dramatic_push';
export type ImpactStyle = 'none' | 'flash' | 'chromatic';
export type AudioMood =
  | 'epic_battle'
  | 'playful_origin'
  | 'suspense_dark'
  | 'triumphant_finale';

export type SfxType =
  | 'clang'
  | 'boom'
  | 'whoosh'
  | 'pop'
  | 'boing'
  | 'chime'
  | 'record_scratch'
  | 'gasp'
  | 'vine_boom'
  | 'dramatic_dun'
  | 'sword_slash'
  | 'crowd_cheer'
  | 'sad_trombone'
  | 'sparkle_ting';

export interface FormatSettings {
  engine: ProductionEngine;
  aspectRatio: AspectRatioMode;
  runtimeSec: RuntimePreset;
  wpm: number;
  fps: number;
  exportShort: boolean;
  maxShortDur: number;
  shortCrf: number;
}

export interface StoryBibleCharacter {
  id: string;
  name: string;
  anatomy_or_species: string;
  canonical_traits: string[];
  headgear: string;
  attire: string;
  signature_prop: string;
  sources: string[];
  chroma_override?: 'auto' | ChromaKeyColor;
  base_character?: string;
  role?: string;
  expression?: string;
  emotion?: string;
  action_pose?: string;
}

export interface StoryBibleLocation {
  id: string;
  name: string;
  lighting: 'day' | 'night';
  sources: string[];
  architecture_and_landmarks: string;
}

export interface StoryBible {
  story_title: string;
  scene_pacing_sec?: number;
  characters: StoryBibleCharacter[];
  locations: StoryBibleLocation[];
}

export interface SmartChromaReport {
  recommended: ChromaKeyColor;
  effective: ChromaKeyColor;
  hex: '#00FF00' | '#FF00FF';
  matchedKeywords: string[];
  matchedFields: string[];
  isOverridden: boolean;
}

export interface IpGuardIssue {
  characterId: string;
  characterName: string;
  matchedTerm: string;
  reason: string;
  suggestedRewrite: {
    name: string;
    anatomy_or_species: string;
    attire: string;
    signature_prop: string;
  };
}

export interface AlphaCleanConfig {
  mode: AlphaKeyMode;
  tolerance: number; // 10 - 50
  erosion: number; // 0 - 3 px
  feather: number; // 0 - 2 px
  despill: number; // 0.0 - 1.0
  pocketThreshold: number; // default 3800 px
  showEyeSafeBox: boolean;
}

export interface AlphaAuditResult {
  passed: boolean;
  status: 'PASS' | 'FAIL';
  keyDetected: ChromaKeyColor | 'white';
  rimSpillPixels: number;
  rimSpillPct: number;
  whiteHaloPct: number;
  eyeZonePreserved: boolean;
  trappedPocketsRemoved: number;
  notes: string[];
}

export interface SpriteAsset {
  id: string;
  label: string;
  rawDataUrl?: string;
  cleanDataUrl?: string;
  assetPath?: string;
  driveFileId?: string;
  sha256?: string;
  naturalFacing?: 1 | -1; // 1 = artwork faces right (default), -1 = artwork faces left
  config: AlphaCleanConfig;
  audit: AlphaAuditResult;
  source: 'procedural' | 'uploaded' | 'cloned';
}

export interface SetAsset {
  id: string;
  name: string;
  lighting: 'day' | 'night';
  dataUrl?: string;
  assetPath?: string;
  driveFileId?: string;
  sha256?: string;
  source: 'procedural' | 'uploaded';
}

export interface VoSegment {
  id: number;
  sceneTitle: string;
  text: string;
  deliveryStyle: string;
  gap_after: number; // 0.10 - 0.80 s
  durationSec: number;
  audioDataUrl?: string;
  audioFileName?: string;
  silenceTrimmed: boolean;
}

export interface AudioPauseSpan {
  start: number;
  end: number;
  dur: number;
  center: number;
}

export interface VoSettings {
  voice: NarratorVoice;
  silenceRemove: boolean;
  maxWords: number; // 4 - 8
  maxChars: number; // 32 - 48
  leadInMs: number; // -50 to 0, default -35
  segments: VoSegment[];
  masterAudioDataUrl?: string;
  masterAudioFileName?: string;
  masterDurationSec?: number;
  captionOffsetSec?: number; // -2.0 .. +2.0 (default 0)
  captionStretch?: number; // 0.90 .. 1.10 (default 1.0)
  speechStartSec?: number;
  speechEndSec?: number;
  detectedPauseTimes?: number[];
  detectedPauses?: AudioPauseSpan[];
}

export interface VoManifestExport {
  voice: NarratorVoice;
  silence_remove: boolean;
  max_words: number;
  max_chars: number;
  lead_in_ms: number;
  segments: Array<{
    id: number;
    file: string;
    text: string;
    gap_after: number;
    duration: number;
  }>;
}

export interface CaptionWord {
  w: string;
  start: number;
  end: number;
}

export interface CaptionChunk {
  start: number;
  end: number;
  text: string;
  words: CaptionWord[];
  seg_id: number;
}

export interface CaptionAuditResult {
  passed: boolean;
  totalScriptWords: number;
  totalCaptionWords: number;
  missingWords: string[];
  extraWords: string[];
  overlaps: number;
  avgWordsPerChunk: number;
}

export interface StageActor {
  id: string;
  x: number; // 0..1920
  y: number; // 0..1080
  height: number; // 250..800 px
  glow?: number; // 0.0..1.0
  flip_x?: boolean;
  lockFacing?: boolean; // When true, exempt from 2-character mutual eye-line auto-facing
  motion?: MotionStyle;
  emote?: EmoteType;
  lipsync?: boolean;
  bounce?: boolean;
  silhouette?: boolean;
  rotation?: number; // -45..45 deg
  opacity?: number; // 0.1..1.0
  enter_transition?: ActorTransitionType;
  exit_transition?: ActorTransitionType;
  fade_in?: number; // seconds (0.0..1.5, default 0.35)
  fade_out?: number; // seconds (0.0..1.5, default 0.35)
  enter_delay?: number; // seconds after shot start (0.0..2.0, default 0)
}

export interface CalloutOverlay {
  type: 'callout';
  x: number;
  y: number;
  color: 'gold' | 'red' | 'cyan' | 'emerald';
  main: string;
  sub?: string;
}

export interface SfxBurstOverlay {
  type: 'sfx_burst';
  text: string;
  x: number;
  y: number;
  color: 'gold' | 'red' | 'cyan' | 'emerald';
}

export interface CorkboardPinOverlay {
  type: 'corkboard_pin';
  note: string;
}

export type SpeechBubbleColor = 'white' | 'gold' | 'dark' | 'crimson' | 'cream' | 'sky';
export type SpeechBubbleAnimation = 'none' | 'pop' | 'float' | 'pulse' | 'shake';
export type PropStickerBadge = 'diecut' | 'comic' | 'glow' | 'clean';

export interface SpeechBubbleOverlay {
  type: 'speech_bubble';
  text: string;
  x: number;
  y: number;
  style: 'speech' | 'thought' | 'shout' | 'whisper' | 'scroll' | 'narration';
  tail: 'bottom-left' | 'bottom-right' | 'left' | 'right' | 'none';
  color: SpeechBubbleColor;
  scale?: number;
  rotation?: number;
  animation?: SpeechBubbleAnimation;
  speakerId?: string;
  at?: number;
}

export interface PropStickerOverlay {
  type: 'prop_sticker';
  icon: string;
  propId?: string;
  customSrc?: string;
  badge?: PropStickerBadge;
  label?: string;
  x: number;
  y: number;
  size: number;
  rotation?: number;
  flip_x?: boolean;
  animation?: 'none' | 'float' | 'pulse' | 'spin' | 'shake';
  at?: number;
}

export interface GraphicAssetOverlay {
  type: 'graphic_asset';
  assetId: string;
  src: string;
  label: string;
  category: 'callout' | 'comic_fx' | 'prop';
  x: number;
  y: number;
  size: number;
  rotation?: number;
  flip_x?: boolean;
  animation?: 'none' | 'pop' | 'float' | 'pulse' | 'shake' | 'spin';
  at?: number;
}

export type ShotOverlay =
  | CalloutOverlay
  | SfxBurstOverlay
  | CorkboardPinOverlay
  | SpeechBubbleOverlay
  | PropStickerOverlay
  | GraphicAssetOverlay;

export interface StoryboardShot {
  start: number;
  end: number;
  bg: string;
  camera: {
    zoom: [number, number];
    pan_x?: [number, number];
    pan_y?: [number, number];
    ease?: 'linear' | 'ease_out' | 'ease_in_out';
    preset?: CameraPreset;
  };
  transition?: TransitionType;
  fg_parallax?: ParallaxType;
  location_tag?: string;
  notes?: string;
  actors: StageActor[];
  overlays?: ShotOverlay[];
}

export interface CorkboardNote {
  title: string;
  subtitle: string;
  icon: string;
  tilt_deg: number;
}

export interface AudioAct {
  start: number;
  end: number;
  mood: AudioMood;
}

export interface ShakeCue {
  t: number;
  frames: number;
  amp: number;
}

export interface ImpactCue {
  t: number;
  style: ImpactStyle;
}

export interface SfxCue {
  t: number;
  type: SfxType;
  gain: number;
}

export interface StoryboardMeta {
  title: string;
  slug: string;
  duration: number;
  fps: number;
  music_mood: AudioMood;
  captions_mode: 'karaoke' | 'clean' | 'off';
  vignette: number;
}

export interface StoryboardV43 {
  meta: StoryboardMeta;
  sprites: Record<string, string>;
  custom_sets: Record<string, string>;
  character_sheet: Array<{ id: string; label: string }>;
  corkboard_notes: Record<string, CorkboardNote>;
  audio_acts: AudioAct[];
  shakes: ShakeCue[];
  impacts: ImpactCue[];
  sfx: SfxCue[];
  captions: CaptionChunk[];
  shots: StoryboardShot[];
}

export interface RenderReceiptArtifact {
  file: string;
  sizeMb?: number;
  sha256?: string;
  driveFileId?: string;
}

export interface RenderReceipt {
  slug: string;
  renderedAt: string;
  engineVersion: string;
  durationSec: number;
  fps: number;
  totalFrames: number;
  audioLufs: number;
  qa: {
    alphaAuditPass: boolean;
    missingCaptionWords: number;
    captionOverlaps: number;
    integritySha256Pass: boolean;
  };
  artifacts: {
    master1080p?: RenderReceiptArtifact;
    short9x16?: RenderReceiptArtifact;
    drivePreview?: RenderReceiptArtifact;
    contactSheet?: RenderReceiptArtifact;
    alphaAuditSheet?: RenderReceiptArtifact;
    captionsSrt?: RenderReceiptArtifact;
  };
}

export interface EpisodeManifestV43 {
  schemaVersion: string;
  slug: string;
  title: string;
  updatedAt: string;
  updatedBy: 'gemini-agent' | 'studio-ui';
  drive?: {
    episodeFolderId?: string;
    outputFolderId?: string;
  };
  format: {
    aspectRatio: string;
    targetDurationSec: number;
    fps: number;
    exportShort: boolean;
    maxShortDur: number;
    shortCrf: number;
  };
  files: {
    storyBible: string;
    storyboard: string;
    voManifest: string;
    alignedCaptions: string;
    masterVo: string;
  };
  sprites: Record<
    string,
    {
      path: string;
      driveFileId?: string;
      chroma: '#00FF00' | '#FF00FF';
      alphaAuditPassed: boolean;
      naturalFacing?: 1 | -1;
      sha256?: string;
    }
  >;
  sets: Record<
    string,
    {
      path: string;
      driveFileId?: string;
      sha256?: string;
    }
  >;
  qaGates: {
    ipSafeGuard: 'pass' | 'fail';
    alphaAudit100: 'pass' | 'fail';
    verbatimCaptionsZeroMissing: 'pass' | 'fail';
    shotAssetResolution: 'pass' | 'fail';
  };
}

export interface DriveEpisodeSummary {
  slug: string;
  title: string;
  folderId: string;
  manifestFileId?: string;
  updatedAt: string;
  updatedBy?: 'gemini-agent' | 'studio-ui';
  spriteCount: number;
  setCount: number;
  durationSec?: number;
  latestReceipt?: RenderReceipt;
}

export interface DriveSyncMetadata {
  folderId?: string;
  manifestFileId?: string;
  outputFolderId?: string;
  slug?: string;
  lastSyncedAt?: string;
  storageMode?: 'idb' | 'drive';
  lastReceipt?: RenderReceipt;
}

export interface ServerHealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  textModel: string;
  ttsModel: string;
  pythonReady: boolean;
  pythonDepsReady?: boolean;
  missingPythonDeps?: string[];
  ffmpegReady: boolean;
  engineScriptsReady: boolean;
  engineScriptCount?: number;
  engineVersion: string;
  storageBackend?: 'drive' | 'local';
  driveConfigured?: boolean;
  driveAuthMode?: 'service_account' | 'bearer_oauth' | 'none';
  driveRootFolderId?: string;
}

export interface RenderJobProgress {
  jobId: string;
  stage: 'queued' | 'audio_engine' | 'engine_render' | 'shorts_export' | 'done' | 'error';
  message: string;
  frame: number;
  totalFrames: number;
  percent: number;
  mp4Url?: string;
  shortUrl?: string;
  drivePreviewUrl?: string;
  drivePreviewMb?: number;
  contactSheetUrl?: string;
  receiptUrl?: string;
  driveUploadStatus?: 'idle' | 'uploading' | 'synced' | 'error';
  driveUploadMessage?: string;
  driveUploadedFiles?: Record<string, string>;
  error?: string;
  logs: string[];
}

export interface ChibiProject {
  id: string;
  name: string;
  track: HeroTrack;
  updatedAt: string;
  format: FormatSettings;
  storyBible: StoryBible;
  sprites: Record<string, SpriteAsset>;
  sets: Record<string, SetAsset>;
  vo: VoSettings;
  storyboard: StoryboardV43;
  driveSync?: DriveSyncMetadata;
}
