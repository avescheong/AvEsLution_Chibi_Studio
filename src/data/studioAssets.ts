import type { SfxType, SpeechBubbleOverlay } from '../types/studio';

export interface GraphicAssetItem {
  id: string;
  label: string;
  src: string;
  category: 'callout' | 'comic_fx';
  defaultSize: number;
  defaultAnim: 'none' | 'pop' | 'float' | 'pulse' | 'shake' | 'spin';
  defaultSfx?: SfxType;
}

export interface SfxAssetItem {
  type: SfxType;
  label: string;
  category: 'impact' | 'comedy';
  wavUrl: string;
}

export interface SpeechBubbleTemplate {
  id: SpeechBubbleOverlay['style'];
  label: string;
  desc: string;
  defaultColor: SpeechBubbleOverlay['color'];
}

export const CALLOUT_GRAPHIC_ASSETS: GraphicAssetItem[] = [
  {
    id: 'callout_pow',
    label: 'POW!',
    src: '/assets/callouts/pow.png',
    category: 'callout',
    defaultSize: 420,
    defaultAnim: 'pop',
    defaultSfx: 'boom',
  },
  {
    id: 'callout_boom',
    label: 'BOOM!',
    src: '/assets/callouts/boom.png',
    category: 'callout',
    defaultSize: 440,
    defaultAnim: 'shake',
    defaultSfx: 'vine_boom',
  },
  {
    id: 'callout_gasps',
    label: 'GASPS!',
    src: '/assets/callouts/gasps.png',
    category: 'callout',
    defaultSize: 430,
    defaultAnim: 'pop',
    defaultSfx: 'gasp',
  },
  {
    id: 'callout_plot_twist',
    label: 'PLOT TWIST!',
    src: '/assets/callouts/plot_twist.png',
    category: 'callout',
    defaultSize: 440,
    defaultAnim: 'shake',
    defaultSfx: 'dramatic_dun',
  },
  {
    id: 'callout_betrayal',
    label: 'BETRAYAL!',
    src: '/assets/callouts/betrayal.png',
    category: 'callout',
    defaultSize: 440,
    defaultAnim: 'pulse',
    defaultSfx: 'sword_slash',
  },
];

export const COMIC_FX_ASSETS: GraphicAssetItem[] = [
  {
    id: 'fx_anime_anger',
    label: 'Anger Vein',
    src: '/assets/comic-fx/anime_anger.svg',
    category: 'comic_fx',
    defaultSize: 130,
    defaultAnim: 'pulse',
    defaultSfx: 'pop',
  },
  {
    id: 'fx_anime_sweat',
    label: 'Sweat Drop',
    src: '/assets/comic-fx/anime_sweat.svg',
    category: 'comic_fx',
    defaultSize: 120,
    defaultAnim: 'float',
    defaultSfx: 'boing',
  },
  {
    id: 'fx_shock_lines',
    label: 'Shock Zap',
    src: '/assets/comic-fx/shock_lines.svg',
    category: 'comic_fx',
    defaultSize: 165,
    defaultAnim: 'shake',
    defaultSfx: 'gasp',
  },
  {
    id: 'fx_lightbulb_idea',
    label: 'Bright Idea',
    src: '/assets/comic-fx/lightbulb_idea.svg',
    category: 'comic_fx',
    defaultSize: 140,
    defaultAnim: 'pop',
    defaultSfx: 'sparkle_ting',
  },
  {
    id: 'fx_dizzy_stars',
    label: 'Dizzy Stars',
    src: '/assets/comic-fx/dizzy_stars.svg',
    category: 'comic_fx',
    defaultSize: 170,
    defaultAnim: 'spin',
    defaultSfx: 'boing',
  },
  {
    id: 'fx_dramatic_arrow',
    label: 'Pointer Arrow',
    src: '/assets/comic-fx/dramatic_arrow.svg',
    category: 'comic_fx',
    defaultSize: 165,
    defaultAnim: 'float',
  },
  {
    id: 'fx_broken_heart',
    label: 'Heartbreak',
    src: '/assets/comic-fx/broken_heart.svg',
    category: 'comic_fx',
    defaultSize: 135,
    defaultAnim: 'shake',
    defaultSfx: 'sad_trombone',
  },
  {
    id: 'fx_crown_halo',
    label: 'Royal Crown',
    src: '/assets/comic-fx/crown_halo.svg',
    category: 'comic_fx',
    defaultSize: 145,
    defaultAnim: 'float',
    defaultSfx: 'chime',
  },
  {
    id: 'fx_menacing_kanji',
    label: 'Menacing',
    src: '/assets/comic-fx/menacing_kanji.svg',
    category: 'comic_fx',
    defaultSize: 145,
    defaultAnim: 'pulse',
    defaultSfx: 'dramatic_dun',
  },
  {
    id: 'fx_dust_cloud',
    label: 'Dash Puff',
    src: '/assets/comic-fx/dust_cloud.svg',
    category: 'comic_fx',
    defaultSize: 165,
    defaultAnim: 'pop',
    defaultSfx: 'whoosh',
  },
];

export const SFX_LIBRARY: SfxAssetItem[] = [
  { type: 'boom', label: 'Boom', category: 'impact', wavUrl: '/assets/sfx/boom.wav' },
  { type: 'vine_boom', label: 'Vine Boom', category: 'impact', wavUrl: '/assets/sfx/vine_boom.wav' },
  { type: 'dramatic_dun', label: 'Dun-Dun-Dun', category: 'impact', wavUrl: '/assets/sfx/dramatic_dun.wav' },
  { type: 'clang', label: 'Clang', category: 'impact', wavUrl: '/assets/sfx/clang.wav' },
  { type: 'sword_slash', label: 'Sword Slash', category: 'impact', wavUrl: '/assets/sfx/sword_slash.wav' },
  { type: 'whoosh', label: 'Whoosh', category: 'impact', wavUrl: '/assets/sfx/whoosh.wav' },
  { type: 'pop', label: 'Pop', category: 'comedy', wavUrl: '/assets/sfx/pop.wav' },
  { type: 'boing', label: 'Boing', category: 'comedy', wavUrl: '/assets/sfx/boing.wav' },
  { type: 'gasp', label: 'Gasp', category: 'comedy', wavUrl: '/assets/sfx/gasp.wav' },
  { type: 'record_scratch', label: 'Scratch', category: 'comedy', wavUrl: '/assets/sfx/record_scratch.wav' },
  { type: 'sad_trombone', label: 'Sad Wah', category: 'comedy', wavUrl: '/assets/sfx/sad_trombone.wav' },
  { type: 'chime', label: 'Chime', category: 'comedy', wavUrl: '/assets/sfx/chime.wav' },
  { type: 'sparkle_ting', label: 'Sparkle Ting', category: 'comedy', wavUrl: '/assets/sfx/sparkle_ting.wav' },
  { type: 'crowd_cheer', label: 'Crowd Cheer', category: 'comedy', wavUrl: '/assets/sfx/crowd_cheer.wav' },
];

export const SPEECH_BUBBLE_TEMPLATES: SpeechBubbleTemplate[] = [
  { id: 'speech', label: 'Comic Speech', desc: 'Classic rounded tail', defaultColor: 'white' },
  { id: 'thought', label: 'Thought Cloud', desc: 'Puffy inner thought', defaultColor: 'white' },
  { id: 'shout', label: 'Spiky Shout', desc: 'High-impact yell', defaultColor: 'gold' },
  { id: 'whisper', label: 'Whisper', desc: 'Dashed quiet aside', defaultColor: 'dark' },
  { id: 'scroll', label: 'Royal Scroll', desc: 'Historical edict', defaultColor: 'gold' },
  { id: 'narration', label: 'Narrator Box', desc: 'Documentary stamp', defaultColor: 'dark' },
];
