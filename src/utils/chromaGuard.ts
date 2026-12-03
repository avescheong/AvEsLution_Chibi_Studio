import type {
  ChromaKeyColor,
  IpGuardIssue,
  SmartChromaReport,
  StoryBible,
  StoryBibleCharacter,
} from '../types/studio';

/**
 * Always-Follow Rule #3: Smart Chroma Green (#00FF00) / Magenta (#FF00FF).
 * Scans attire, headgear, signature_prop, and canonical_traits for green-family
 * keywords so chroma keying never eats emerald/jade/teal/olive/sage elements.
 */
const GREEN_CHROMA_KEYWORDS = [
  'green',
  'emerald',
  'jade',
  'teal',
  'olive',
  'sage',
  'moss',
  'forest',
  'lime',
  'mint',
  'viridian',
  'chartreuse',
  'leafy',
  'verdigris',
  'turquoise',
  'serpent',
  'bamboo',
];

const GREEN_KEYWORD_REGEX = new RegExp(
  `\\b(${GREEN_CHROMA_KEYWORDS.join('|')})([a-z-]*)\\b`,
  'gi',
);

export function analyzeSmartChroma(character: StoryBibleCharacter): SmartChromaReport {
  const fieldsToScan: Array<{ label: string; value: string }> = [
    { label: 'attire', value: character.attire || '' },
    { label: 'headgear', value: character.headgear || '' },
    { label: 'signature_prop', value: character.signature_prop || '' },
    { label: 'canonical_traits', value: (character.canonical_traits || []).join(' ') },
  ];

  const matchedKeywords = new Set<string>();
  const matchedFields = new Set<string>();

  for (const field of fieldsToScan) {
    const matches = field.value.match(GREEN_KEYWORD_REGEX);
    if (matches && matches.length > 0) {
      matchedFields.add(field.label);
      for (const m of matches) {
        matchedKeywords.add(m.toLowerCase());
      }
    }
  }

  const recommended: ChromaKeyColor = matchedKeywords.size > 0 ? 'magenta' : 'green';
  const override = character.chroma_override;
  const isOverridden = Boolean(override && override !== 'auto' && override !== recommended);
  const effective: ChromaKeyColor =
    override && override !== 'auto' ? override : recommended;

  return {
    recommended,
    effective,
    hex: effective === 'magenta' ? '#FF00FF' : '#00FF00',
    matchedKeywords: Array.from(matchedKeywords),
    matchedFields: Array.from(matchedFields),
    isOverridden,
  };
}

/**
 * Always-Follow Rule #2: IP-Safe Mythological Prompt Guard.
 * Detects studio-trademarked or copyright-associated character phrasing and
 * generates neutral historical / public-domain visual DNA rewrites.
 */
interface IpGuardRule {
  pattern: RegExp;
  label: string;
  reason: string;
  rewrite: (c: StoryBibleCharacter) => IpGuardIssue['suggestedRewrite'];
}

const IP_GUARD_RULES: IpGuardRule[] = [
  {
    pattern: /\bbaby\s+hercules\b/i,
    label: 'Baby Hercules',
    reason:
      'Phrase closely matches trademarked animated film marketing. Rewrite to neutral Classical Greek infant visual DNA.',
    rewrite: (c) => ({
      name: 'Infant Heracles of Thebes',
      anatomy_or_species:
        'chubby Classical Greek demigod infant toddler, 2D storybook chibi proportions',
      attire: c.attire || 'simple unbleached white Ancient Greek linen swaddle tunic',
      signature_prop:
        c.signature_prop ||
        'gripping two coiled emerald-green Mediterranean vipers one in each tiny fist',
    }),
  },
  {
    pattern: /\b(disney|pixar|dreamworks|ghibli|marvel|dc comics)\b/i,
    label: 'Studio Trademark Reference',
    reason:
      'Direct studio style or brand reference violates IP-safe generation guidelines.',
    rewrite: (c) => ({
      name: c.name.replace(/\b(disney|pixar|dreamworks|ghibli|marvel|dc comics)\b/gi, '').trim() || c.name,
      anatomy_or_species: c.anatomy_or_species
        .replace(/\b(disney|pixar|dreamworks|ghibli|marvel|dc comics)\b/gi, '2D editorial chibi')
        .trim(),
      attire: c.attire
        .replace(/\b(disney|pixar|dreamworks|ghibli|marvel|dc comics)\b/gi, 'historical')
        .trim(),
      signature_prop: c.signature_prop,
    }),
  },
  {
    pattern: /\bmulan\b/i,
    label: 'Mulan',
    reason:
      'Single-word title can trigger studio-trademarked likeness. Specify Northern Wei Ballad folk-heroine visual DNA.',
    rewrite: (c) => ({
      name: 'Northern Wei Ballad Warrior Maiden (Hua Mulan)',
      anatomy_or_species: 'young Northern Wei Dynasty Chinese folk warrior maiden, 2D chibi',
      attire: c.attire || 'Northern Wei lamellar iron armor over crimson quilted silk tunic',
      signature_prop: c.signature_prop || 'forged Han-style straight jian sword with bronze pommel',
    }),
  },
  {
    pattern: /\bsnow\s+white\b/i,
    label: 'Snow White',
    reason:
      'Phrase triggers studio-trademarked costume imagery. Use 19th-century German folklore visual DNA.',
    rewrite: (c) => ({
      name: 'Bavarian Folklore Princess',
      anatomy_or_species: '19th-century German folktale young noblewoman, 2D chibi',
      attire: 'historical velvet bodice in deep navy and linen apron, zero trademarked collar',
      signature_prop: 'wicker basket holding a single glossy crimson orchard apple',
    }),
  },
  {
    pattern: /\baladdin\b/i,
    label: 'Aladdin',
    reason:
      'Triggers trademarked purple-vest cartoon design. Rewrite to Abbasid-era Arabian Nights folk visual DNA.',
    rewrite: (c) => ({
      name: 'Baghdad Folk-Tale Street Youth',
      anatomy_or_species: 'Abbasid-era Middle Eastern folklore youth, 2D chibi',
      attire: 'woven desert ochre linen tunic with sash and leather sandals',
      signature_prop: 'antique tarnished brass oil lamp with engraved calligraphy',
    }),
  },
  {
    pattern: /\bpinocchio\b/i,
    label: 'Pinocchio',
    reason:
      'Triggers trademarked film silhouette. Rewrite to 1883 Tuscan carved wooden marionette visual DNA.',
    rewrite: (c) => ({
      name: 'Tuscan Carved Wood Marionette',
      anatomy_or_species: '19th-century Italian hand-carved pinewood puppet figure, 2D chibi',
      attire: '1880s Tuscan village linen shirt, wool waistcoat, and carved wooden joints',
      signature_prop: 'artisan carpenter chisel and curled wood shavings',
    }),
  },
];

export function auditIpSafeCharacters(characters: StoryBibleCharacter[]): IpGuardIssue[] {
  const issues: IpGuardIssue[] = [];

  for (const char of characters) {
    const combined = [
      char.name,
      char.anatomy_or_species,
      char.attire,
      char.headgear,
      char.signature_prop,
      ...(char.canonical_traits || []),
    ].join(' ');

    for (const rule of IP_GUARD_RULES) {
      if (rule.pattern.test(combined)) {
        issues.push({
          characterId: char.id,
          characterName: char.name,
          matchedTerm: rule.label,
          reason: rule.reason,
          suggestedRewrite: rule.rewrite(char),
        });
        break;
      }
    }
  }

  return issues;
}

export type ExpressionVariant =
  | 'rage'
  | 'shocked'
  | 'sage'
  | 'heroic'
  | 'laughing'
  | 'sad'
  | 'sneaky'
  | 'pointing';

/**
 * Zero-Drift Expression Cloner: preserves anatomy, headgear, attire, and prop
 * while injecting expression-locked canonical traits, emotion, and action pose.
 */
export function cloneCharacterExpression(
  base: StoryBibleCharacter,
  variant: ExpressionVariant,
): StoryBibleCharacter {
  const baseId = base.id.replace(/_(rage|shocked|sage|heroic|laughing|sad|sneaky|pointing)$/i, '');
  const cleanName = base.name.replace(
    /\s*\((Battle Fury|Shocked|Sage Wisdom|Heroic Stance|Laughing|Defeated|Sneaky|Pointing)\)$/i,
    '',
  );

  const variantSpecs: Record<
    ExpressionVariant,
    {
      suffix: string;
      titleTag: string;
      expression: string;
      emotion: string;
      action_pose: string;
      traits: string[];
    }
  > = {
    rage: {
      suffix: 'rage',
      titleTag: 'Battle Fury',
      expression: 'fierce shouting battle cry',
      emotion: 'furious',
      action_pose: 'charging forward with weapon raised overhead',
      traits: [
        'fierce shouting battle cry',
        'glowing intense amber eyes',
        'dynamic billowing cloak and clenched grip',
      ],
    },
    shocked: {
      suffix: 'shocked',
      titleTag: 'Shocked',
      expression: 'wide cartoon shocked eyes and dropped jaw',
      emotion: 'shocked',
      action_pose: 'recoiling backward with hands raised in disbelief',
      traits: [
        'huge wide cartoon shocked white eyes',
        'anime sweat drop on temple',
        'jaw dropped open in comic disbelief',
      ],
    },
    sage: {
      suffix: 'sage',
      titleTag: 'Sage Wisdom',
      expression: 'calm knowing half-closed eyes and serene smile',
      emotion: 'calm',
      action_pose: 'composed contemplative stance holding prop near chest',
      traits: [
        'calm knowing half-closed eyes',
        'serene strategic smile',
        'composed contemplative posture',
      ],
    },
    heroic: {
      suffix: 'heroic',
      titleTag: 'Heroic Stance',
      expression: 'confident resolute grin and gleaming eyes',
      emotion: 'triumphant',
      action_pose: 'standing tall chest-out with cape billowing dramatically',
      traits: [
        'confident resolute hero grin',
        'gleaming determined eyes',
        'proud chest-out heroic stance',
      ],
    },
    laughing: {
      suffix: 'laughing',
      titleTag: 'Laughing',
      expression: 'joyful crescent eyes and hearty open laugh',
      emotion: 'joyful',
      action_pose: 'leaning back happily with fist on hip',
      traits: [
        'happy closed crescent laughing eyes',
        'big cheerful open mouth laugh',
        'lively celebratory posture',
      ],
    },
    sad: {
      suffix: 'sad',
      titleTag: 'Defeated',
      expression: 'drooping teary anime eyes and quivering frown',
      emotion: 'defeated',
      action_pose: 'slumped shoulders looking down in exhaustion',
      traits: [
        'teary anime eyes with comic gloom lines',
        'quivering downturned frown',
        'slumped defeated posture',
      ],
    },
    sneaky: {
      suffix: 'sneaky',
      titleTag: 'Sneaky',
      expression: 'mischievous sidelong smirk and raised eyebrow',
      emotion: 'cunning',
      action_pose: 'crouched tiptoeing stealth pose finger to lips',
      traits: [
        'mischievous sidelong smirk',
        'raised scheming eyebrow',
        'crouched tiptoeing stealth pose',
      ],
    },
    pointing: {
      suffix: 'pointing',
      titleTag: 'Pointing',
      expression: 'sharp focused eyes and bold commanding shout',
      emotion: 'commanding',
      action_pose: 'dramatic forward-pointing arm thrust',
      traits: [
        'sharp focused eyes',
        'bold commanding declaration',
        'dramatic forward-pointing arm gesture',
      ],
    },
  };

  const spec = variantSpecs[variant];
  return {
    ...base,
    id: `${baseId}_${spec.suffix}`,
    name: `${cleanName} (${spec.titleTag})`,
    base_character: base.base_character || cleanName,
    expression: spec.expression,
    emotion: spec.emotion,
    action_pose: spec.action_pose,
    canonical_traits: [...spec.traits],
    sources: [...(base.sources || [])],
  };
}

/**
 * Compiles v4.3-compatible character & set generation prompts (mirrors reference_scout.py)
 */
export function compileScoutPrompts(bible: StoryBible): {
  character_prompts: Record<string, string>;
  character_chroma: Record<string, SmartChromaReport>;
  set_prompts: Record<string, string>;
} {
  const character_prompts: Record<string, string> = {};
  const character_chroma: Record<string, SmartChromaReport> = {};
  const set_prompts: Record<string, string> = {};

  for (const c of bible.characters) {
    const chroma = analyzeSmartChroma(c);
    character_chroma[c.id] = chroma;
    const bgLabel =
      chroma.effective === 'magenta'
        ? 'solid flat pure Chroma Key Magenta (#FF00FF) studio background with zero shadows or gradients'
        : 'solid flat pure Chroma Key Green (#00FF00) studio background with zero shadows or gradients';

    const traits = (c.canonical_traits || []).join(', ');
    character_prompts[c.id] = [
      `AvEsLuTion 2D chibi documentary character sprite, full-body centered standing view, crisp thick dark-ink outline, vibrant cel-shaded historical illustration.`,
      `Subject: ${c.name} (${c.anatomy_or_species}).`,
      `Traits & expression: ${traits}.`,
      c.headgear && c.headgear.toLowerCase() !== 'none' ? `Headgear: ${c.headgear}.` : '',
      `Attire: ${c.attire}.`,
      `Signature prop: ${c.signature_prop}.`,
      `Background: ${bgLabel}. No text, no watermark, no floor shadow.`,
    ]
      .filter(Boolean)
      .join(' ');
  }

  for (const loc of bible.locations) {
    set_prompts[loc.id] = [
      `AvEsLuTion 2D stylized historical documentary background set, 16:9 widescreen composition (1920x1080), painterly architectural illustration with crisp foreground-midground-background depth.`,
      `Location: ${loc.name} (${loc.lighting === 'night' ? 'twilight / night lighting' : 'daylight illumination'}).`,
      `Architecture & landmarks: ${loc.architecture_and_landmarks}.`,
      `Empty stage with no characters, no text, no watermark.`,
    ].join(' ');
  }

  return { character_prompts, character_chroma, set_prompts };
}

/**
 * Produces a clean story_bible.json payload matching engine_v43/scripts/reference_scout.py
 */
export function serializeStoryBibleForEngine(bible: StoryBible): Record<string, unknown> {
  return {
    story_title: bible.story_title,
    characters: bible.characters.map((c) => ({
      id: c.id,
      name: c.name,
      anatomy_or_species: c.anatomy_or_species,
      canonical_traits: c.canonical_traits,
      headgear: c.headgear,
      attire: c.attire,
      signature_prop: c.signature_prop,
      sources: c.sources,
    })),
    locations: bible.locations.map((loc) => ({
      id: loc.id,
      name: loc.name,
      lighting: loc.lighting,
      sources: loc.sources,
      architecture_and_landmarks: loc.architecture_and_landmarks,
    })),
  };
}
