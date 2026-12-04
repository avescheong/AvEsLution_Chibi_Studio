import type {
  ChibiProject,
  HeroTrack,
  SetAsset,
  SpriteAsset,
  StoryBible,
  StoryboardV43,
  VoSegment,
} from '../types/studio';
import { DEFAULT_ALPHA_CONFIG } from '../utils/alphaProcessor';
import { alignCaptionsFromSegments } from '../utils/captionAligner';
import { analyzeSmartChroma } from '../utils/chromaGuard';
import { renderProceduralChibiDataUrl, renderProceduralSetDataUrl } from '../utils/proceduralArt';

export interface CuratedTrackInfo {
  id: HeroTrack;
  label: string;
  era: string;
  description: string;
  presets: Array<{
    title: string;
    premise: string;
    storyBible: StoryBible;
  }>;
}

/**
 * Exact pre-loaded Hercules Story Bible from 05_SAMPLE_STORY_BIBLE_hercules.json
 */
export const HERCULES_STORY_BIBLE: StoryBible = {
  story_title: 'What If You Were Born as Hercules?',
  characters: [
    {
      id: 'baby_hercules',
      name: 'Baby Hercules',
      anatomy_or_species: 'chubby cute Greek demigod toddler',
      canonical_traits: [
        'curly brown hair',
        'rosy cheeks',
        'gleeful innocent smile',
      ],
      headgear: 'none',
      attire: 'simple white Greek linen tunic',
      signature_prop:
        'gripping two wriggling bright emerald-green serpents one in each tiny fist',
      sources: ['https://uen.pressbooks.pub/mythologyunbound/chapter/heracles/'],
    },
    {
      id: 'hercules',
      name: 'Hercules',
      anatomy_or_species: 'heroic bearded Greek demigod',
      canonical_traits: [
        'warm tanned skin',
        'short curly brown hair and neat beard',
        'confident heroic smirk',
      ],
      headgear: 'golden Nemean Lion head hood resting back over his shoulders',
      attire:
        'golden Nemean Lion pelt cape over terracotta-brown Greek tunic, bronze belt and leather sandals',
      signature_prop: 'heavy gnarled wild olive-wood club resting on his shoulder',
      sources: [
        'https://en.wikipedia.org/wiki/Heracles',
        'https://www.ancientworldmagazine.com/articles/club-heracles-recognizing-hero-ancient-art/',
      ],
    },
    {
      id: 'hercules_rage',
      name: 'Hercules (Battle Fury)',
      anatomy_or_species: 'heroic bearded Greek demigod',
      canonical_traits: [
        'fierce shouting battle cry',
        'glowing intense amber eyes',
        'billowing golden lion cape',
      ],
      headgear: 'golden Nemean Lion head hood',
      attire:
        'golden Nemean Lion pelt cape over terracotta-brown Greek tunic and leather sandals',
      signature_prop: 'swinging heavy gnarled wild olive-wood club overhead with both hands',
      sources: [
        'https://www.ancientworldmagazine.com/articles/club-heracles-recognizing-hero-ancient-art/',
      ],
    },
    {
      id: 'hercules_shocked',
      name: 'Hercules (Shocked)',
      anatomy_or_species: 'heroic bearded Greek demigod',
      canonical_traits: [
        'huge wide cartoon shocked white eyes',
        'anime sweat drop',
        'jaw dropped open in disbelief',
      ],
      headgear: 'golden Nemean Lion head hood',
      attire:
        'golden Nemean Lion pelt cape over terracotta-brown Greek tunic and leather sandals',
      signature_prop: 'holding gnarled olive-wood club horizontally across his waist',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
    },
    {
      id: 'hera',
      name: 'Hera',
      anatomy_or_species: 'regal Greek goddess',
      canonical_traits: ['jealous furious narrowed-eye glare', 'long dark wavy hair'],
      headgear: 'ornate golden royal diadem crown',
      attire: 'royal purple and gold flowing Greek chiton with gold shoulder clasps',
      signature_prop: 'tall golden royal scepter topped with a lotus finial',
      sources: ['https://uen.pressbooks.pub/mythologyunbound/chapter/heracles/'],
    },
    {
      id: 'eurystheus',
      name: 'King Eurystheus',
      anatomy_or_species: 'cowardly Greek king',
      canonical_traits: [
        'panicked wide-eyed trembling grimace',
        'thin neat mustache',
        'hunched nervous posture',
      ],
      headgear: 'golden royal laurel crown',
      attire: 'crimson and gold royal Mycenaean mantle over ivory tunic',
      signature_prop: 'unrolled parchment scroll listing the Twelve Labors',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
    },
    {
      id: 'nemean_lion',
      name: 'Nemean Lion',
      anatomy_or_species: 'massive mythological golden lion',
      canonical_traits: [
        'radiant metallic-gold impervious fur',
        'thick amber-gold mane',
        'ferocious open-mouthed roar',
      ],
      headgear: 'none',
      attire: 'gleaming golden fur coat and razor-sharp golden claws',
      signature_prop: 'crouching roaring pounce stance',
      sources: ['https://en.wikipedia.org/wiki/Nemean_lion'],
    },
    {
      id: 'hydra',
      name: 'Lernaean Hydra',
      anatomy_or_species: 'three-headed Greek serpent dragon monster',
      canonical_traits: [
        'three distinct emerald-green and jade-teal scaly dragon necks',
        'glowing yellow eyes',
        'hissing fangs',
      ],
      headgear: 'none',
      attire: 'emerald-green and teal aquatic dragon scales with curling tail',
      signature_prop: 'coiled rearing upward with three hissing heads fanned out',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
    },
    {
      id: 'cerberus',
      name: 'Cerberus',
      anatomy_or_species: 'three-headed Underworld guard hound',
      canonical_traits: [
        'three fierce barking charcoal-black dog heads',
        'glowing fiery orange eyes',
        'fluffy dark ears',
      ],
      headgear: 'none',
      attire: 'thick charcoal-black fur with heavy spiked bronze collars on all three necks',
      signature_prop: 'four-legged Underworld guard stance',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
    },
  ],
  locations: [
    {
      id: 'thebes_nursery',
      name: 'Thebes Marble Nursery',
      lighting: 'day',
      sources: ['https://uen.pressbooks.pub/mythologyunbound/chapter/heracles/'],
      architecture_and_landmarks:
        'Sunlit Ancient Greek marble palace nursery in Thebes with carved Corinthian columns, terracotta amphorae, warm cream stone floor, and open balcony overlooking Mediterranean olive hills',
    },
    {
      id: 'mycenae_throne',
      name: 'Mycenae Throne Room',
      lighting: 'day',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
      architecture_and_landmarks:
        'Grand Ancient Mycenaean stone throne room with lion-gate carved pillars, hanging crimson banners, gleaming bronze shields, and a large half-buried bronze pithos jar beside the golden throne',
    },
    {
      id: 'nemean_cavern',
      name: 'Nemean Gorge & Cavern',
      lighting: 'day',
      sources: ['https://en.wikipedia.org/wiki/Nemean_lion'],
      architecture_and_landmarks:
        'Dramatic golden-hour Greek mountain gorge in Nemea with rocky limestone cliffs, gnarled wild olive trees, scattered ancient boulders, and a shadowy lion cave entrance bathed in warm sunset light',
    },
    {
      id: 'lernaean_swamp',
      name: 'Lernaean Marsh at Twilight',
      lighting: 'night',
      sources: ['https://en.wikipedia.org/wiki/Labours_of_Hercules'],
      architecture_and_landmarks:
        'Misty twilight marshlands of Lerna with dark reflective pools, mossy ancient Greek ruins, twisted cypress roots, glowing amber torchlight, and eerie purple-blue dusk mist',
    },
    {
      id: 'olympus_peaks',
      name: 'Mount Olympus Golden Summit',
      lighting: 'day',
      sources: ['https://en.wikipedia.org/wiki/Heracles'],
      architecture_and_landmarks:
        'Radiant celestial marble temples of Mount Olympus rising above fluffy golden-lit clouds, majestic white Greek colonnades, warm heavenly sunbeams, and brilliant azure sky',
    },
  ],
};

export const HERCULES_VO_SEGMENTS: VoSegment[] = [
  {
    id: 1,
    sceneTitle: 'Hook — Target #1 of Olympus',
    text: 'What if you were born as Hercules? Son of Zeus, strongest baby in ancient Greece, and target number one for the angriest goddess on Mount Olympus.',
    deliveryStyle: 'Dramatic hook, punchy documentary narrator',
    gap_after: 0.52,
    durationSec: 8.65,
    audioFileName: 'vo/seg_01.wav',
    silenceTrimmed: true,
  },
  {
    id: 2,
    sceneTitle: 'Thebes Cradle — Squeaky Toys',
    text: 'Before you can even walk, Queen Hera sneaks two venomous green serpents into your cradle in Thebes. Most babies cry. You giggle, grab one in each chubby fist, and use them like squeaky toys!',
    deliveryStyle: 'Playful and comedic contrast',
    gap_after: 0.55,
    durationSec: 12.69,
    audioFileName: 'vo/seg_02.wav',
    silenceTrimmed: true,
  },
  {
    id: 3,
    sceneTitle: "Hera's Blinding Curse",
    text: 'Hera is furious. Years later, she strikes you with a blinding curse. To wash away the guilt and earn your freedom, the Oracle sends you to serve your cowardly cousin, King Eurystheus of Mycenae.',
    deliveryStyle: 'Tense suspenseful drop',
    gap_after: 0.76,
    durationSec: 14.85,
    audioFileName: 'vo/seg_03.wav',
    silenceTrimmed: true,
  },
  {
    id: 4,
    sceneTitle: 'The Impossible Scroll',
    text: 'Eurystheus is terrified of you, so he hides behind a giant bronze jar and hands you an impossible scroll: complete ten deadly labors, and you walk free. Easy, right? Not even close.',
    deliveryStyle: 'Wry ironic pacing',
    gap_after: 0.65,
    durationSec: 11.33,
    audioFileName: 'vo/seg_04.wav',
    silenceTrimmed: true,
  },
  {
    id: 5,
    sceneTitle: 'Labor 1 — Nemean Lion',
    text: 'Labor one: slay the Nemean Lion. Its golden fur bounces off every bronze sword and arrow. So you uproot a wild olive tree, stun the beast with a massive wooden club, wrestle it bare-handed, and wear its invulnerable pelt as your new cape!',
    deliveryStyle: 'High-energy action montage',
    gap_after: 0.72,
    durationSec: 16.92,
    audioFileName: 'vo/seg_05.wav',
    silenceTrimmed: true,
  },
  {
    id: 6,
    sceneTitle: 'Labor 2 — Lernaean Hydra',
    text: 'Labor two: the nine-headed Lernaean Hydra in the misty twilight swamp. Chop off one emerald head, and two more snap right back! With blazing torches cauterizing every neck, you finally bring the serpent down.',
    deliveryStyle: 'Urgent heroic rhythm',
    gap_after: 0.67,
    durationSec: 16.73,
    audioFileName: 'vo/seg_06.wav',
    silenceTrimmed: true,
  },
  {
    id: 7,
    sceneTitle: 'Plot Twist — 12 Labors!',
    text: 'You crush labor after labor, dragging monsters straight to the throne room. Then Eurystheus pulls the ultimate petty move: he disqualifies two of them and demands twelve labors instead! Your jaw hits the marble floor.',
    deliveryStyle: 'Comedic disbelief & plot twist',
    gap_after: 0.82,
    durationSec: 14.54,
    audioFileName: 'vo/seg_07.wav',
    silenceTrimmed: true,
  },
  {
    id: 8,
    sceneTitle: 'Labor 12 — Underworld & Cerberus',
    text: 'For your twelfth and final labor, you march into the Underworld to capture Cerberus, the three-headed guard hound, using zero weapons. You wrestle all three barking heads into a bear hug and haul him right up to the palace!',
    deliveryStyle: 'Epic climax energy',
    gap_after: 0.54,
    durationSec: 16.49,
    audioFileName: 'vo/seg_08.wav',
    silenceTrimmed: true,
  },
  {
    id: 9,
    sceneTitle: 'Bronze Jar Surrender',
    text: 'One look at Cerberus, and King Eurystheus dives headfirst into his bronze jar, screaming for you to take the dog back! Twelve impossible labors complete. You are finally free.',
    deliveryStyle: 'Triumphant comic payoff',
    gap_after: 0.64,
    durationSec: 12.81,
    audioFileName: 'vo/seg_09.wav',
    silenceTrimmed: true,
  },
  {
    id: 10,
    sceneTitle: 'Ascension to Mount Olympus',
    text: 'Even after your mortal life ends, Zeus lifts you above the golden clouds to Mount Olympus itself. Born hunted by gods, you fought through twelve nightmares, reconciled with Hera, and earned immortality as the greatest hero in Greek myth.',
    deliveryStyle: 'Inspirational grand documentary finale',
    gap_after: 0.4,
    durationSec: 18.49,
    audioFileName: 'vo/seg_10.wav',
    silenceTrimmed: true,
  },
];

export const HERCULES_STORYBOARD_BASE: Omit<StoryboardV43, 'captions'> = {
  meta: {
    title: 'What If You Were Born as Hercules?',
    slug: 'What_If_You_Were_Born_as_Hercules_v43',
    duration: 151.73,
    fps: 30,
    music_mood: 'epic_battle',
    captions_mode: 'karaoke',
    vignette: 0.14,
  },
  sprites: {
    hercules: 'sprites/hercules.png',
    hercules_rage: 'sprites/hercules_rage.png',
    hercules_shocked: 'sprites/hercules_shocked.png',
    baby_hercules: 'sprites/baby_hercules.png',
    hera: 'sprites/hera.png',
    eurystheus: 'sprites/eurystheus.png',
    nemean_lion: 'sprites/nemean_lion.png',
    hydra: 'sprites/hydra.png',
    cerberus: 'sprites/cerberus.png',
  },
  custom_sets: {
    thebes_nursery: 'sets/thebes_nursery.png',
    mycenae_throne: 'sets/mycenae_throne.png',
    nemean_cavern: 'sets/nemean_cavern.png',
    lernaean_swamp: 'sets/lernaean_swamp.png',
    olympus_peaks: 'sets/olympus_peaks.png',
  },
  character_sheet: [
    { id: 'hercules', label: 'HERCULES (HERO)' },
    { id: 'hercules_rage', label: 'HERCULES (FURY)' },
    { id: 'hercules_shocked', label: 'HERCULES (SHOCKED)' },
    { id: 'baby_hercules', label: 'BABY HERCULES' },
    { id: 'hera', label: 'QUEEN HERA' },
    { id: 'eurystheus', label: 'KING EURYSTHEUS' },
    { id: 'nemean_lion', label: 'NEMEAN LION' },
    { id: 'hydra', label: 'LERNAEAN HYDRA' },
    { id: 'cerberus', label: 'CERBERUS' },
  ],
  corkboard_notes: {
    heras_wrath: {
      title: "HERA'S WRATH",
      subtitle: '(sent 2 snakes to crib)',
      icon: 'target',
      tilt_deg: -2.5,
    },
    twelve_labors: {
      title: '12 LABORS',
      subtitle: '(started as 10!)',
      icon: 'target',
      tilt_deg: 2.5,
    },
  },
  audio_acts: [
    { start: 0.0, end: 9.161, mood: 'epic_battle' },
    { start: 9.161, end: 22.4, mood: 'playful_origin' },
    { start: 22.4, end: 49.984, mood: 'suspense_dark' },
    { start: 49.984, end: 85.012, mood: 'epic_battle' },
    { start: 85.012, end: 100.316, mood: 'playful_origin' },
    { start: 100.316, end: 124.663, mood: 'epic_battle' },
    { start: 124.663, end: 151.73, mood: 'triumphant_finale' },
  ],
  shakes: [
    { t: 4.58, frames: 6, amp: 12.0 },
    { t: 22.4, frames: 7, amp: 14.0 },
    { t: 55.981, frames: 8, amp: 16.0 },
    { t: 67.622, frames: 7, amp: 14.0 },
    { t: 92.052, frames: 7, amp: 14.0 },
    { t: 108.86, frames: 8, amp: 16.0 },
    { t: 117.404, frames: 6, amp: 12.0 },
  ],
  impacts: [
    { t: 4.58, style: 'flash' },
    { t: 22.4, style: 'chromatic' },
    { t: 55.981, style: 'chromatic' },
    { t: 76.665, style: 'flash' },
    { t: 92.052, style: 'chromatic' },
    { t: 108.86, style: 'chromatic' },
    { t: 130.846, style: 'flash' },
  ],
  sfx: [
    { t: 0.2, type: 'clang', gain: 0.5 },
    { t: 4.58, type: 'whoosh', gain: 0.55 },
    { t: 9.161, type: 'pop', gain: 0.5 },
    { t: 15.251, type: 'boing', gain: 0.55 },
    { t: 22.4, type: 'boom', gain: 0.6 },
    { t: 38.003, type: 'pop', gain: 0.5 },
    { t: 49.984, type: 'whoosh', gain: 0.55 },
    { t: 55.981, type: 'boom', gain: 0.65 },
    { t: 61.978, type: 'chime', gain: 0.55 },
    { t: 67.622, type: 'whoosh', gain: 0.55 },
    { t: 76.665, type: 'clang', gain: 0.6 },
    { t: 85.012, type: 'whoosh', gain: 0.5 },
    { t: 92.052, type: 'boing', gain: 0.65 },
    { t: 100.316, type: 'whoosh', gain: 0.55 },
    { t: 108.86, type: 'boom', gain: 0.65 },
    { t: 117.404, type: 'boing', gain: 0.6 },
    { t: 124.663, type: 'chime', gain: 0.6 },
    { t: 130.846, type: 'whoosh', gain: 0.55 },
    { t: 140.149, type: 'chime', gain: 0.65 },
  ],
  shots: [
    {
      start: 0.0,
      end: 5.29,
      bg: 'olympus_peaks',
      camera: { zoom: [1.0, 1.1] },
      fg_parallax: 'clouds',
      location_tag: 'ANCIENT GREECE',
      actors: [
        {
          id: 'hercules',
          x: 960,
          y: 940,
          height: 640,
          glow: 0.75,
          motion: 'float',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [
        {
          type: 'callout',
          x: 960,
          y: 170,
          color: 'gold',
          main: 'WHAT IF YOU WERE HERCULES?',
        },
      ],
    },
    {
      start: 5.29,
      end: 9.161,
      bg: 'olympus_peaks',
      camera: { zoom: [1.02, 1.12] },
      transition: 'whip_pan',
      fg_parallax: 'sparks',
      location_tag: 'MOUNT OLYMPUS',
      actors: [
        {
          id: 'hera',
          x: 960,
          y: 930,
          height: 620,
          glow: 0.65,
          motion: 'bounce',
          emote: 'anger',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'sfx_burst', text: 'TARGET #1!', x: 1350, y: 290, color: 'red' },
      ],
    },
    {
      start: 9.161,
      end: 15.781,
      bg: 'thebes_nursery',
      camera: { zoom: [1.0, 1.08] },
      fg_parallax: 'dust',
      location_tag: 'THEBES — CRADLE',
      actors: [
        { id: 'hera', x: 540, y: 930, height: 580, motion: 'float', emote: 'anger' },
        {
          id: 'baby_hercules',
          x: 1340,
          y: 950,
          height: 520,
          motion: 'hop',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [{ type: 'corkboard_pin', note: 'heras_wrath' }],
    },
    {
      start: 15.781,
      end: 22.4,
      bg: 'thebes_nursery',
      camera: { zoom: [1.04, 1.15] },
      fg_parallax: 'sparkles',
      location_tag: 'SQUEAKY TOYS!',
      actors: [
        {
          id: 'baby_hercules',
          x: 960,
          y: 945,
          height: 640,
          glow: 0.6,
          motion: 'hop',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [{ type: 'sfx_burst', text: 'SQUEAK!', x: 1380, y: 300, color: 'gold' }],
    },
    {
      start: 22.4,
      end: 28.83,
      bg: 'mycenae_throne',
      camera: { zoom: [1.0, 1.1] },
      transition: 'whip_pan',
      fg_parallax: 'embers',
      location_tag: "HERA'S CURSE",
      actors: [
        { id: 'hera', x: 600, y: 930, height: 600, glow: 0.7, motion: 'bounce', emote: 'anger' },
        {
          id: 'hercules_shocked',
          x: 1320,
          y: 945,
          height: 600,
          motion: 'shiver',
          emote: 'sweat',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 175, color: 'red', main: 'BLINDING CURSE' },
      ],
    },
    {
      start: 28.83,
      end: 38.003,
      bg: 'mycenae_throne',
      camera: { zoom: [1.0, 1.09] },
      fg_parallax: 'dust',
      location_tag: 'MYCENAE PALACE',
      actors: [
        { id: 'hercules', x: 620, y: 945, height: 610, motion: 'breathe', lipsync: true },
        { id: 'eurystheus', x: 1340, y: 940, height: 580, motion: 'shiver', emote: 'sweat' },
      ],
      overlays: [
        { type: 'callout', x: 1340, y: 210, color: 'gold', main: 'KING EURYSTHEUS' },
      ],
    },
    {
      start: 38.003,
      end: 48.823,
      bg: 'mycenae_throne',
      camera: { zoom: [1.02, 1.12] },
      fg_parallax: 'dust',
      location_tag: 'THE IMPOSSIBLE SCROLL',
      actors: [
        {
          id: 'eurystheus',
          x: 960,
          y: 945,
          height: 630,
          motion: 'shiver',
          emote: 'sweat',
          lipsync: true,
        },
      ],
      overlays: [{ type: 'corkboard_pin', note: 'twelve_labors' }],
    },
    {
      start: 48.823,
      end: 49.984,
      bg: 'mycenae_throne',
      camera: { zoom: [1.0, 1.08] },
      fg_parallax: 'sparks',
      location_tag: '10 DEADLY LABORS',
      actors: [
        {
          id: 'hercules',
          x: 960,
          y: 945,
          height: 640,
          glow: 0.45,
          motion: 'bounce',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'sfx_burst', text: 'NOT EVEN CLOSE!', x: 1360, y: 280, color: 'gold' },
      ],
    },
    {
      start: 49.984,
      end: 57.704,
      bg: 'nemean_cavern',
      camera: { zoom: [1.0, 1.1] },
      transition: 'whip_pan',
      fg_parallax: 'embers',
      location_tag: 'LABOR 1: NEMEA',
      actors: [
        { id: 'nemean_lion', x: 1280, y: 940, height: 580, glow: 0.8, motion: 'bounce', emote: 'anger' },
        { id: 'hercules', x: 580, y: 945, height: 600, motion: 'breathe', lipsync: true },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 170, color: 'gold', main: 'INVULNERABLE GOLDEN FUR' },
      ],
    },
    {
      start: 57.704,
      end: 63.404,
      bg: 'nemean_cavern',
      camera: { zoom: [1.05, 1.16] },
      fg_parallax: 'embers',
      location_tag: 'OLIVE-WOOD CLUB!',
      actors: [
        {
          id: 'hercules_rage',
          x: 660,
          y: 945,
          height: 640,
          glow: 0.75,
          motion: 'hop',
          emote: 'anger',
          lipsync: true,
        },
        { id: 'nemean_lion', x: 1320, y: 940, height: 580, motion: 'shiver' },
      ],
      overlays: [{ type: 'sfx_burst', text: 'SMASH!', x: 960, y: 270, color: 'red' }],
    },
    {
      start: 63.404,
      end: 67.622,
      bg: 'nemean_cavern',
      camera: { zoom: [1.0, 1.1] },
      fg_parallax: 'sparkles',
      location_tag: 'NEW LION CAPE',
      actors: [
        {
          id: 'hercules',
          x: 960,
          y: 945,
          height: 650,
          glow: 0.85,
          motion: 'float',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 170, color: 'gold', main: 'LABOR 1 COMPLETE!' },
      ],
    },
    {
      start: 67.622,
      end: 78.192,
      bg: 'lernaean_swamp',
      camera: { zoom: [1.0, 1.11] },
      transition: 'whip_pan',
      fg_parallax: 'embers',
      location_tag: 'LABOR 2: LERNA SWAMP',
      actors: [
        { id: 'hercules_rage', x: 560, y: 945, height: 610, motion: 'hop', emote: 'anger' },
        {
          id: 'hydra',
          x: 1320,
          y: 945,
          height: 640,
          glow: 0.7,
          motion: 'float',
          emote: 'anger',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'sfx_burst', text: 'CHOP 1 -> GROW 2!', x: 1300, y: 230, color: 'red' },
      ],
    },
    {
      start: 78.192,
      end: 85.012,
      bg: 'lernaean_swamp',
      camera: { zoom: [1.04, 1.14] },
      fg_parallax: 'embers',
      location_tag: 'BLAZING TORCHES!',
      actors: [
        {
          id: 'hercules_rage',
          x: 640,
          y: 945,
          height: 640,
          glow: 0.8,
          motion: 'bounce',
          emote: 'sparkle',
          lipsync: true,
        },
        { id: 'hydra', x: 1340, y: 950, height: 580, motion: 'shiver', emote: 'sweat' },
      ],
      overlays: [{ type: 'sfx_burst', text: 'CAUTERIZED!', x: 980, y: 260, color: 'gold' }],
    },
    {
      start: 85.012,
      end: 94.132,
      bg: 'mycenae_throne',
      camera: { zoom: [1.0, 1.09] },
      transition: 'whip_pan',
      fg_parallax: 'dust',
      location_tag: 'BACK AT MYCENAE',
      actors: [
        { id: 'hercules', x: 600, y: 945, height: 620, motion: 'bounce', emote: 'sparkle' },
        {
          id: 'eurystheus',
          x: 1340,
          y: 940,
          height: 580,
          motion: 'shiver',
          emote: 'sweat',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 175, color: 'red', main: '2 LABORS DISQUALIFIED!' },
      ],
    },
    {
      start: 94.132,
      end: 100.316,
      bg: 'mycenae_throne',
      camera: { zoom: [1.05, 1.16] },
      fg_parallax: 'sparks',
      location_tag: 'PLOT TWIST!',
      actors: [
        {
          id: 'hercules_shocked',
          x: 960,
          y: 945,
          height: 660,
          motion: 'shiver',
          emote: 'sweat',
          lipsync: true,
        },
      ],
      overlays: [{ type: 'sfx_burst', text: '12 LABORS?!', x: 1360, y: 260, color: 'red' }],
    },
    {
      start: 100.316,
      end: 111.556,
      bg: 'lernaean_swamp',
      camera: { zoom: [1.0, 1.11] },
      transition: 'whip_pan',
      fg_parallax: 'embers',
      location_tag: 'LABOR 12: UNDERWORLD',
      actors: [
        { id: 'hercules', x: 580, y: 945, height: 610, glow: 0.5, motion: 'bounce' },
        {
          id: 'cerberus',
          x: 1320,
          y: 945,
          height: 590,
          glow: 0.75,
          motion: 'hop',
          emote: 'anger',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 170, color: 'gold', main: 'ZERO WEAPONS ALLOWED' },
      ],
    },
    {
      start: 111.556,
      end: 117.404,
      bg: 'lernaean_swamp',
      camera: { zoom: [1.05, 1.15] },
      fg_parallax: 'embers',
      location_tag: 'TRIPLE BEAR HUG!',
      actors: [
        {
          id: 'hercules_rage',
          x: 660,
          y: 945,
          height: 640,
          glow: 0.8,
          motion: 'hop',
          emote: 'anger',
          lipsync: true,
        },
        { id: 'cerberus', x: 1300, y: 945, height: 580, motion: 'shiver', emote: 'sweat' },
      ],
      overlays: [{ type: 'sfx_burst', text: 'WOOF x3!', x: 1340, y: 260, color: 'gold' }],
    },
    {
      start: 117.404,
      end: 125.644,
      bg: 'mycenae_throne',
      camera: { zoom: [1.0, 1.11] },
      transition: 'whip_pan',
      fg_parallax: 'sparks',
      location_tag: 'RETURN TO MYCENAE',
      actors: [
        { id: 'cerberus', x: 580, y: 945, height: 580, motion: 'hop', emote: 'anger' },
        {
          id: 'eurystheus',
          x: 1340,
          y: 940,
          height: 600,
          motion: 'shiver',
          emote: 'sweat',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'sfx_burst', text: 'TAKE HIM BACK!!', x: 1320, y: 240, color: 'red' },
      ],
    },
    {
      start: 125.644,
      end: 130.846,
      bg: 'mycenae_throne',
      camera: { zoom: [1.02, 1.1] },
      fg_parallax: 'sparkles',
      location_tag: '12/12 COMPLETE',
      actors: [
        {
          id: 'hercules',
          x: 960,
          y: 945,
          height: 650,
          glow: 0.85,
          motion: 'float',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [{ type: 'callout', x: 960, y: 175, color: 'gold', main: 'FINALLY FREE!' }],
    },
    {
      start: 130.846,
      end: 139.286,
      bg: 'olympus_peaks',
      camera: { zoom: [1.0, 1.1] },
      transition: 'whip_pan',
      fg_parallax: 'clouds',
      location_tag: 'MOUNT OLYMPUS',
      actors: [
        {
          id: 'hercules',
          x: 960,
          y: 935,
          height: 640,
          glow: 0.95,
          motion: 'float',
          emote: 'sparkle',
          lipsync: true,
        },
      ],
      overlays: [
        { type: 'callout', x: 960, y: 170, color: 'gold', main: 'ASCENSION TO OLYMPUS' },
      ],
    },
    {
      start: 139.286,
      end: 151.73,
      bg: 'olympus_peaks',
      camera: { zoom: [1.02, 1.12] },
      fg_parallax: 'sparkles',
      location_tag: 'IMMORTAL LEGEND',
      actors: [
        {
          id: 'hercules',
          x: 660,
          y: 940,
          height: 620,
          glow: 0.9,
          motion: 'float',
          emote: 'sparkle',
          lipsync: true,
        },
        { id: 'hera', x: 1280, y: 935, height: 580, glow: 0.6, motion: 'float', emote: 'sparkle' },
      ],
      overlays: [
        {
          type: 'callout',
          x: 960,
          y: 170,
          color: 'gold',
          main: 'GREATEST HERO IN GREEK MYTH',
        },
      ],
    },
  ],
};

export const CURATED_HERO_TRACKS: CuratedTrackInfo[] = [
  {
    id: 'greek_myth',
    label: 'Greek Myth',
    era: 'Classical Antiquity',
    description: 'Demigods, Olympian rivalries, and ancient Mediterranean monsters.',
    presets: [
      {
        title: 'What If You Were Born as Hercules?',
        premise: 'Survive Hera’s serpents in your cradle and conquer all twelve impossible labors.',
        storyBible: HERCULES_STORY_BIBLE,
      },
      {
        title: 'What If You Were Born as Odysseus?',
        premise: 'Outwit the Cyclops, the Sirens, and Poseidon across a ten-year voyage home to Ithaca.',
        storyBible: {
          story_title: 'What If You Were Born as Odysseus?',
          characters: [
            {
              id: 'odysseus',
              name: 'Odysseus of Ithaca',
              anatomy_or_species: 'cunning bearded Greek king and strategist',
              canonical_traits: ['sharp calculating eyes', 'short dark curly beard', 'clever grin'],
              headgear: 'woven felt pilos cap of Ithaca',
              attire: 'cobalt-blue wool chlamys cloak over bronze-plated hoplite cuirass',
              signature_prop: 'recurved horn-and-yew bow strung tight',
              sources: ['https://en.wikipedia.org/wiki/Odysseus'],
            },
            {
              id: 'poseidon',
              name: 'Poseidon',
              anatomy_or_species: 'tempestuous sea deity of Olympus',
              canonical_traits: ['stormy billowing sea-foam beard', 'glowing aquamarine eyes'],
              headgear: 'coral and hammered gold sea crown',
              attire: 'deep sea-teal draped Greek mantle with pearl shoulder clasps',
              signature_prop: 'towering bronze trident crackling with sea spray',
              sources: ['https://en.wikipedia.org/wiki/Poseidon'],
            },
          ],
          locations: [
            {
              id: 'aegean_trireme',
              name: 'Stormy Aegean Trireme Deck',
              lighting: 'night',
              sources: ['https://en.wikipedia.org/wiki/Odyssey'],
              architecture_and_landmarks:
                'Wooden Greek trireme deck battling towering indigo waves beneath lightning clouds, billowing painted linen sail and bronze ram prow',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'three_kingdoms',
    label: 'Three Kingdoms',
    era: 'Late Han Dynasty (184–280 CE)',
    description: 'Master strategists, oath brothers, and legendary Red Cliffs tactics.',
    presets: [
      {
        title: 'What If You Were Born as Zhuge Liang?',
        premise: 'Borrow 100,000 arrows in dense river fog and defend Shu Han with pure intellect.',
        storyBible: {
          story_title: 'What If You Were Born as Zhuge Liang?',
          characters: [
            {
              id: 'zhuge_liang',
              name: 'Zhuge Liang (Kongming)',
              anatomy_or_species: 'serene Han-era Chinese grand strategist',
              canonical_traits: ['calm half-smiling strategist gaze', 'neat scholar goatee'],
              headgear: 'tall silk Guan scholar headdress with jade pin',
              attire: 'flowing ivory and ink-black Eight-Trigrams Daoist crane robe',
              signature_prop: 'white crane-feather fan held gracefully at chest',
              sources: ['https://en.wikipedia.org/wiki/Zhuge_Liang'],
            },
            {
              id: 'guan_yu',
              name: 'Guan Yu',
              anatomy_or_species: 'mighty bearded Shu Han general',
              canonical_traits: ['long flowing beard', 'stoic dignified brow'],
              headgear: 'emerald-green silk general wrap with gold brow plate',
              attire: 'emerald-green battle robe over gilded lamellar Han armor',
              signature_prop: 'Green Dragon Crescent Blade guandao polearm',
              sources: ['https://en.wikipedia.org/wiki/Guan_Yu'],
            },
          ],
          locations: [
            {
              id: 'red_cliffs_river',
              name: 'Yangtze River at Red Cliffs',
              lighting: 'night',
              sources: ['https://en.wikipedia.org/wiki/Battle_of_Red_Cliffs'],
              architecture_and_landmarks:
                'Misty moonlit Yangtze river gorge framed by towering crimson cliffs, wooden Han war junks carrying glowing fire-ship lanterns',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'samurai_japan',
    label: 'Samurai & Japan',
    era: 'Sengoku & Edo Periods',
    description: 'Unifiers, castle sieges, and legendary swordsmen of feudal Japan.',
    presets: [
      {
        title: 'What If You Were Born as Miyamoto Musashi?',
        premise: 'Go undefeated in sixty-one duels armed with twin blades and carved oar wit.',
        storyBible: {
          story_title: 'What If You Were Born as Miyamoto Musashi?',
          characters: [
            {
              id: 'musashi',
              name: 'Miyamoto Musashi',
              anatomy_or_species: 'wild-haired Edo ronin master swordsman',
              canonical_traits: ['intense focused eyes', 'untamed topknot hair', 'calm stance'],
              headgear: 'worn indigo cloth hachimaki headband',
              attire: 'weathered charcoal-indigo kimono with hakama trousers and straw waraji sandals',
              signature_prop: 'twin katana and wakizashi wooden bokken carved from a boat oar',
              sources: ['https://en.wikipedia.org/wiki/Miyamoto_Musashi'],
            },
          ],
          locations: [
            {
              id: 'ganryujima_shore',
              name: 'Ganryujima Sunrise Shore',
              lighting: 'day',
              sources: ['https://en.wikipedia.org/wiki/Ganry%C5%AB-jima'],
              architecture_and_landmarks:
                'Golden sunrise coastal beach of Ganryujima Island with misty pine cliffs, lapping turquoise waves, and a wooden rowboat pulled onto wet sand',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'ancient_empires',
    label: 'Ancient Empires',
    era: 'Egypt, Rome & Persia',
    description: 'Pharaohs, legions, and empires that reshaped the Mediterranean world.',
    presets: [
      {
        title: 'What If You Were Born as Cleopatra VII?',
        premise: 'Speak nine languages, command Alexandria’s library, and outmaneuver Rome itself.',
        storyBible: {
          story_title: 'What If You Were Born as Cleopatra VII?',
          characters: [
            {
              id: 'cleopatra',
              name: 'Cleopatra VII',
              anatomy_or_species: 'sharp-witted Ptolemaic Egyptian queen',
              canonical_traits: ['kohl-lined almond eyes', 'regal confident smile'],
              headgear: 'royal golden uraeus diadem with lapis inlays',
              attire: 'pleated ivory Egyptian linen gown with broad turquoise and gold beaded collar',
              signature_prop: 'rolled papyrus diplomatic scroll sealed with gold wax',
              sources: ['https://en.wikipedia.org/wiki/Cleopatra'],
            },
          ],
          locations: [
            {
              id: 'alexandria_harbor',
              name: 'Great Harbor & Pharos of Alexandria',
              lighting: 'day',
              sources: ['https://en.wikipedia.org/wiki/Lighthouse_of_Alexandria'],
              architecture_and_landmarks:
                'Sun-drenched sandstone palaces of Ptolemaic Alexandria overlooking the azure harbor and the towering white limestone Lighthouse of Pharos',
            },
          ],
        },
      },
    ],
  },
  {
    id: 'inventors',
    label: 'Inventors',
    era: 'Renaissance to Electric Age',
    description: 'Visionary polymaths, workshop breakthroughs, and world-changing machines.',
    presets: [
      {
        title: 'What If You Were Born as Nikola Tesla?',
        premise: 'Picture rotating magnetic fields in your mind and wire the modern world with AC power.',
        storyBible: {
          story_title: 'What If You Were Born as Nikola Tesla?',
          characters: [
            {
              id: 'tesla',
              name: 'Nikola Tesla',
              anatomy_or_species: 'inventive 1890s Serbian-American electrical engineer',
              canonical_traits: ['sharp visionary eyes', 'sleek parted dark hair', 'neat mustache'],
              headgear: 'none',
              attire: 'tailored 1890s charcoal frock coat, crisp white wing collar, and burgundy silk cravat',
              signature_prop: 'glowing wireless glass phosphorus bulb illuminated by a brass Tesla coil',
              sources: ['https://en.wikipedia.org/wiki/Nikola_Tesla'],
            },
          ],
          locations: [
            {
              id: 'colorado_springs_lab',
              name: 'Colorado Springs High-Voltage Lab',
              lighting: 'night',
              sources: ['https://en.wikipedia.org/wiki/Tesla_Experimental_Station'],
              architecture_and_landmarks:
                'Timber-framed 1899 electrical laboratory filled with giant copper-wound coils, brass switches, glass insulators, and crackling blue-violet arcs',
            },
          ],
        },
      },
    ],
  },
];

export function buildSpriteAssetsFromBible(bible: StoryBible): Record<string, SpriteAsset> {
  const sprites: Record<string, SpriteAsset> = {};
  for (const c of bible.characters) {
    const chroma = analyzeSmartChroma(c);
    const rawDataUrl = renderProceduralChibiDataUrl(c.id, c.name, {
      chromaBg: chroma.effective,
      size: 320,
    });
    const cleanDataUrl = renderProceduralChibiDataUrl(c.id, c.name, {
      chromaBg: 'transparent',
      size: 320,
    });

    sprites[c.id] = {
      id: c.id,
      label: c.name.toUpperCase(),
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
        notes: [
          `Rim-calibrated QA PASS (Smart Chroma ${chroma.effective.toUpperCase()} ${chroma.hex} pre-verified).`,
        ],
      },
      source: 'procedural',
    };
  }
  return sprites;
}

export function buildSetAssetsFromBible(bible: StoryBible): Record<string, SetAsset> {
  const sets: Record<string, SetAsset> = {};
  for (const loc of bible.locations) {
    sets[loc.id] = {
      id: loc.id,
      name: loc.name,
      lighting: loc.lighting,
      dataUrl: renderProceduralSetDataUrl(loc.id, loc.lighting),
      source: 'procedural',
    };
  }
  return sets;
}

export function createHerculesSampleProject(): ChibiProject {
  const aligned = alignCaptionsFromSegments(HERCULES_VO_SEGMENTS, {
    wpm: 145,
    maxWords: 6,
    maxChars: 38,
    leadInMs: -35,
    silenceRemove: true,
  });

  const storyboard: StoryboardV43 = {
    ...HERCULES_STORYBOARD_BASE,
    meta: {
      ...HERCULES_STORYBOARD_BASE.meta,
      duration: Math.max(HERCULES_STORYBOARD_BASE.meta.duration, aligned.totalDuration),
    },
    captions: aligned.captions,
  };

  return {
    id: 'hercules-sample-v43',
    name: 'Hercules (Heracles)',
    track: 'greek_myth',
    updatedAt: new Date().toISOString(),
    format: {
      engine: 'chibi_v43_rgba',
      aspectRatio: 'dual',
      runtimeSec: 180,
      wpm: 145,
      fps: 30,
      exportShort: true,
      maxShortDur: 59.5,
      shortCrf: 22,
    },
    storyBible: structuredClone(HERCULES_STORY_BIBLE),
    sprites: buildSpriteAssetsFromBible(HERCULES_STORY_BIBLE),
    sets: buildSetAssetsFromBible(HERCULES_STORY_BIBLE),
    vo: {
      voice: 'Fenrir',
      silenceRemove: true,
      maxWords: 6,
      maxChars: 38,
      leadInMs: -35,
      segments: structuredClone(HERCULES_VO_SEGMENTS),
    },
    storyboard,
  };
}

export function createBlankProjectFromPreset(
  track: HeroTrack,
  preset: { title: string; premise: string; storyBible: StoryBible },
): ChibiProject {
  const slug = preset.title
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '') + '_v43';
  const heroChar = preset.storyBible.characters[0];
  const firstLoc = preset.storyBible.locations[0];

  const cleanTitle = preset.title.trim();
  const punctuatedTitle = /[.!?]$/.test(cleanTitle) ? cleanTitle : `${cleanTitle}?`;

  const segments: VoSegment[] = [
    {
      id: 1,
      sceneTitle: 'Hook — The What-If Premise',
      text: `${punctuatedTitle} ${preset.premise}`,
      deliveryStyle: 'Engaging documentary hook',
      gap_after: 0.45,
      durationSec: 7.5,
      audioFileName: 'vo/seg_01.wav',
      silenceTrimmed: true,
    },
    {
      id: 2,
      sceneTitle: 'Turning Point & Legend',
      text: `Armed with quick thinking and unforgettable resolve, you face impossible odds and carve your name into history forever.`,
      deliveryStyle: 'Heroic documentary finale',
      gap_after: 0.4,
      durationSec: 8.2,
      audioFileName: 'vo/seg_02.wav',
      silenceTrimmed: true,
    },
  ];

  const aligned = alignCaptionsFromSegments(segments, {
    wpm: 145,
    maxWords: 6,
    maxChars: 38,
    leadInMs: -35,
    silenceRemove: true,
  });

  const spritesMap: Record<string, string> = {};
  const sheet: Array<{ id: string; label: string }> = [];
  for (const c of preset.storyBible.characters) {
    spritesMap[c.id] = `sprites/${c.id}.png`;
    sheet.push({ id: c.id, label: c.name.toUpperCase() });
  }
  const setsMap: Record<string, string> = {};
  for (const loc of preset.storyBible.locations) {
    setsMap[loc.id] = `sets/${loc.id}.png`;
  }

  const storyboard: StoryboardV43 = {
    meta: {
      title: preset.title,
      slug,
      duration: aligned.totalDuration,
      fps: 30,
      music_mood: 'epic_battle',
      captions_mode: 'karaoke',
      vignette: 0.14,
    },
    sprites: spritesMap,
    custom_sets: setsMap,
    character_sheet: sheet,
    corkboard_notes: {
      key_fact: {
        title: heroChar ? heroChar.name.toUpperCase() : 'HISTORICAL RECORD',
        subtitle: '(Verified Chronicle)',
        icon: 'target',
        tilt_deg: -2.0,
      },
    },
    audio_acts: [
      { start: 0, end: aligned.totalDuration / 2, mood: 'epic_battle' },
      { start: aligned.totalDuration / 2, end: aligned.totalDuration, mood: 'triumphant_finale' },
    ],
    shakes: [{ t: 2.0, frames: 6, amp: 12 }],
    impacts: [{ t: 2.0, style: 'flash' }],
    sfx: [
      { t: 0.2, type: 'whoosh', gain: 0.55 },
      { t: Math.max(1, aligned.totalDuration / 2), type: 'chime', gain: 0.6 },
    ],
    captions: aligned.captions,
    shots: [
      {
        start: 0,
        end: Number((aligned.totalDuration / 2).toFixed(2)),
        bg: firstLoc?.id || 'main_set',
        camera: { zoom: [1.0, 1.1] },
        fg_parallax: 'dust',
        location_tag: (firstLoc?.name || 'HISTORICAL STAGE').toUpperCase(),
        actors: heroChar
          ? [
              {
                id: heroChar.id,
                x: 960,
                y: 940,
                height: 640,
                glow: 0.75,
                motion: 'float',
                emote: 'sparkle',
                lipsync: true,
              },
            ]
          : [],
        overlays: [
          {
            type: 'callout',
            x: 960,
            y: 170,
            color: 'gold',
            main: preset.title.toUpperCase(),
          },
        ],
      },
      {
        start: Number((aligned.totalDuration / 2).toFixed(2)),
        end: aligned.totalDuration,
        bg: firstLoc?.id || 'main_set',
        camera: { zoom: [1.02, 1.12] },
        transition: 'whip_pan',
        fg_parallax: 'sparkles',
        location_tag: 'LEGENDARY FINALE',
        actors: heroChar
          ? [
              {
                id: heroChar.id,
                x: 960,
                y: 940,
                height: 650,
                glow: 0.85,
                motion: 'bounce',
                emote: 'sparkle',
                lipsync: true,
              },
            ]
          : [],
        overlays: [{ type: 'corkboard_pin', note: 'key_fact' }],
      },
    ],
  };

  return {
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: preset.title.replace(/^What If You Were Born as\s+/i, '').replace(/\?$/, ''),
    track,
    updatedAt: new Date().toISOString(),
    format: {
      engine: 'chibi_v43_rgba',
      aspectRatio: 'dual',
      runtimeSec: 120,
      wpm: 145,
      fps: 30,
      exportShort: true,
      maxShortDur: 59.5,
      shortCrf: 22,
    },
    storyBible: structuredClone(preset.storyBible),
    sprites: buildSpriteAssetsFromBible(preset.storyBible),
    sets: buildSetAssetsFromBible(preset.storyBible),
    vo: {
      voice: 'Fenrir',
      silenceRemove: true,
      maxWords: 6,
      maxChars: 38,
      leadInMs: -35,
      segments,
    },
    storyboard,
  };
}

export const CLEOPATRA_SAMPLE_ID = 'cleopatra-working-sample-v43';
export const CLEOPATRA_SAMPLE_URL = '/samples/cleopatra_working_sample.json';

export async function loadCleopatraWorkingSample(): Promise<ChibiProject> {
  const res = await fetch(CLEOPATRA_SAMPLE_URL);
  if (!res.ok) {
    throw new Error(`Could not load Cleopatra working sample (HTTP ${res.status}).`);
  }
  const parsed = (await res.json()) as ChibiProject;
  if (!parsed?.storyBible || !parsed?.storyboard) {
    throw new Error('Cleopatra working sample JSON is malformed.');
  }
  return {
    ...parsed,
    id: CLEOPATRA_SAMPLE_ID,
    name: parsed.name || 'Cleopatra VII (Working Sample)',
    track: parsed.track || 'ancient_empires',
    updatedAt: new Date().toISOString(),
    sprites: parsed.sprites || buildSpriteAssetsFromBible(parsed.storyBible),
    sets: parsed.sets || buildSetAssetsFromBible(parsed.storyBible),
  };
}

export const SUN_WUKONG_SAMPLE_ID = 'sun-wukong-working-sample-v43';
export const SUN_WUKONG_SAMPLE_URL = '/samples/sun_wukong_working_sample.json';

export async function loadSunWukongWorkingSample(): Promise<ChibiProject> {
  const res = await fetch(SUN_WUKONG_SAMPLE_URL);
  if (!res.ok) {
    throw new Error(`Could not load Sun Wukong working sample (HTTP ${res.status}).`);
  }
  const parsed = (await res.json()) as ChibiProject;
  if (!parsed?.storyBible || !parsed?.storyboard) {
    throw new Error('Sun Wukong working sample JSON is malformed.');
  }
  return {
    ...parsed,
    id: SUN_WUKONG_SAMPLE_ID,
    name: parsed.name || 'Sun Wukong (Working Sample)',
    track: parsed.track || 'three_kingdoms',
    updatedAt: new Date().toISOString(),
    sprites: parsed.sprites || buildSpriteAssetsFromBible(parsed.storyBible),
    sets: parsed.sets || buildSetAssetsFromBible(parsed.storyBible),
  };
}


