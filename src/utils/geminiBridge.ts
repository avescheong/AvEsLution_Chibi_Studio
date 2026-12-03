import type {
  AudioAct,
  AudioMood,
  ChibiProject,
  EmoteType,
  MotionStyle,
  ParallaxType,
  StoryBible,
  StoryBibleCharacter,
  StoryBibleLocation,
  StoryboardShot,
  VoSegment,
} from '../types/studio';
import { estimateSegmentDuration } from './captionAligner';
import { analyzeSmartChroma, compileScoutPrompts } from './chromaGuard';

export const GEMINI_APP_URL = 'https://gemini.google.com/app';

/**
 * Builds a Gemini App launch URL with the prompt pre-encoded in the `prompt` query parameter
 * (for direct prefill when supported or paired with URL-prompt helpers) while staying within
 * safe browser URL length limits. Always paired with clipboard copy on click.
 */
export function buildGeminiLaunchUrl(prompt: string): string {
  const clean = prompt.trim();
  if (!clean) return GEMINI_APP_URL;
  const encoded = encodeURIComponent(clean);
  if (encoded.length > 7200) {
    return GEMINI_APP_URL;
  }
  return `${GEMINI_APP_URL}?prompt=${encoded}`;
}

export interface HeroIdeaSuggestion {
  index: number;
  title: string;
  genre?: string;
  hook?: string;
}

export interface BridgeExportSafetyAudit {
  sealed: boolean;
  leakedFiles: string[];
  leakedPatterns: string[];
}

const FORBIDDEN_FILE_PATTERNS = [/\.py$/i, /skill\.md/i, /integrity_sha256/i, /engine_v43/i];
const FORBIDDEN_TEXT_PATTERNS = [
  /engine_v43\//i,
  /scripts\/[a-z0-9_]+\.py/i,
  /\bSKILL\.md\b/i,
  /\bvo_stitcher\.py\b/i,
  /\baudio_engine\.py\b/i,
  /\balpha_clean\.py\b/i,
  /\balpha_auditor\.py\b/i,
  /\bcaption_aligner\.py\b/i,
  /\breference_scout\.py\b/i,
  /\bshorts_export\.py\b/i,
  /\bengine\.py\b/i,
];

/**
 * Extracts a JSON object or array from a Gemini App chat reply,
 * tolerating markdown ```json fences and surrounding conversational text.
 */
export function extractJsonFromBridgeReply(rawText: string): unknown {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Paste Gemini App reply before importing.');
  }

  // 1. Prefer fenced JSON block if present
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    // 2. Fallback: find outermost { ... } or [ ... ]
    const objStart = candidate.indexOf('{');
    const objEnd = candidate.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      return JSON.parse(candidate.slice(objStart, objEnd + 1));
    }
    const arrStart = candidate.indexOf('[');
    const arrEnd = candidate.lastIndexOf(']');
    if (arrStart !== -1 && arrEnd > arrStart) {
      return JSON.parse(candidate.slice(arrStart, arrEnd + 1));
    }
    throw new Error('Could not find valid JSON inside the pasted Gemini App reply.');
  }
}

/**
 * 1-Prompt Hero Scout (Mirrors AvEsLuTion Stage 1 workflow without disclosing internal engine files).
 * User pastes this single prompt into Gemini App -> Gemini returns 20 numbered hero suggestions.
 */
export function buildOnePromptHeroScout(): string {
  return [
    `AvEsLuTion Studio — 1-Prompt Hero Idea Scout`,
    `--------------------------------------------`,
    `Present 20 numbered episode titles in the format "What If You Were Born as ___?" across at least 4 historical or mythological genres (e.g. Greek Myth, Three Kingdoms, Samurai & Japan, Ancient Empires, Brilliant Inventors).`,
    ``,
    `For each numbered item, include:`,
    `- The exact title: "What If You Were Born as [Hero]?"`,
    `- A punchy 1-sentence hook featuring 3 iconic feats plus an ironic twist.`,
    ``,
    `Format cleanly as a numbered list (1. through 20.). Keep all descriptions 100% public-domain historical or mythological.`,
  ].join('\n');
}

/**
 * Parses Gemini's numbered list (or JSON array) of hero suggestions into clickable HeroIdeaSuggestion cards.
 */
export function parseHeroIdeaSuggestions(rawText: string): HeroIdeaSuggestion[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // 1. Try JSON array / { ideas: [...] } first if it looks like JSON and NOT a full story bible
  if (trimmed.includes('{') || trimmed.includes('[')) {
    try {
      const parsed = extractJsonFromBridgeReply(trimmed) as any;
      if (parsed && typeof parsed === 'object' && 'characters' in parsed) {
        return [];
      }
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.ideas)
          ? parsed.ideas
          : Array.isArray(parsed?.titles)
            ? parsed.titles
            : null;
      if (arr && arr.length > 0) {
        return arr
          .map((item: any, idx: number) => {
            if (typeof item === 'string') {
              return { index: idx + 1, title: item.trim() };
            }
            const title = String(item?.title || item?.name || '').trim();
            if (!title) return null;
            return {
              index: Number(item?.index) || idx + 1,
              title,
              genre: item?.genre ? String(item.genre).trim() : undefined,
              hook: item?.hook || item?.premise ? String(item.hook || item.premise).trim() : undefined,
            };
          })
          .filter((x: HeroIdeaSuggestion | null): x is HeroIdeaSuggestion => Boolean(x));
      }
    } catch {
      // Fall through to markdown / numbered list parsing
    }
  }

  // 2. Parse numbered markdown / plain-text lines (e.g., "1. **What If You Were Born as Guan Yu?** — ...")
  const lines = trimmed.split(/\r?\n/);
  const suggestions: HeroIdeaSuggestion[] = [];
  let currentGenre: string | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Detect genre section headings like "### Greek Myth" or "**Samurai & Japan**"
    const headingMatch = line.match(/^(?:#{1,4}\s*|\*\*)([A-Za-z][^*\n:]{2,40})(?:\*\*)?:?$/);
    if (headingMatch && !/^\d+[.)]/.test(line) && !/what if you were born/i.test(line)) {
      currentGenre = headingMatch[1].trim();
      continue;
    }

    const numMatch = line.match(/^(\d{1,2})[.)]\s+(.+)$/);
    if (!numMatch) continue;

    const index = Number(numMatch[1]);
    let rest = numMatch[2].trim();
    // Strip markdown bold/quotes around the title
    rest = rest.replace(/^["'`*]+/, '');

    // Split title and hook on " — ", " - ", " – ", or ": " after "?"
    let title = rest;
    let hook: string | undefined;

    const qSplit = rest.match(/^(.+?\?)\**["'`]*\s*(?:[—–-]|[:|])?\s*(.*)$/);
    if (qSplit) {
      title = qSplit[1].replace(/\*+/g, '').replace(/^["'`]+|["'`]+$/g, '').trim();
      hook = qSplit[2].replace(/^\*+|\*+$/g, '').trim() || undefined;
    } else {
      const dashSplit = rest.split(/\s+[—–-]\s+|\s*:\s+/);
      title = dashSplit[0].replace(/\*+/g, '').replace(/^["'`]+|["'`]+$/g, '').trim();
      hook = dashSplit.slice(1).join(' — ').replace(/\*+/g, '').trim() || undefined;
    }

    if (title.length >= 4) {
      suggestions.push({ index, title, genre: currentGenre, hook });
    }
  }

  return suggestions;
}

/**
 * Extracts the clean hero name from a "What If You Were Born as [Hero]?" title.
 */
export function extractHeroDisplayName(title: string): string {
  const cleaned = title
    .replace(/^what if you were born as\s+/i, '')
    .replace(/^what if you were\s+/i, '')
    .replace(/[?!.]+$/g, '')
    .trim();
  return cleaned || title.trim() || 'Legendary Hero';
}

/**
 * Builds an instant starter Story Bible when the user clicks any Hero Idea Card from Gemini,
 * so the Live Stage, Cast, Scenes, and Voiceover immediately switch to that hero even before
 * fetching the full researched Cast & Scenes JSON from Gemini.
 */
export function buildStarterStoryBibleFromIdea(idea: HeroIdeaSuggestion): StoryBible {
  const heroName = extractHeroDisplayName(idea.title);
  const slug =
    heroName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'hero';
  const era = idea.genre?.trim() || 'Historical Legend';
  const hookNote = idea.hook?.trim() || `Rise through iconic feats and face an unforgettable turning point as ${heroName}.`;

  return {
    story_title: idea.title,
    characters: [
      {
        id: slug,
        name: heroName,
        anatomy_or_species: `${era} protagonist, 2D editorial chibi`,
        canonical_traits: ['expressive determined eyes', 'iconic silhouette', 'heroic posture'],
        headgear: 'historically accurate period headgear',
        attire: `distinctive ${era.toLowerCase()} attire with bold accent trim`,
        signature_prop: `signature artifact of ${heroName}`,
        sources: [],
      },
      {
        id: `${slug}_young`,
        name: `Young ${heroName}`,
        anatomy_or_species: `youthful origin version of ${heroName}, 2D editorial chibi`,
        canonical_traits: ['wide curious eyes', 'energetic stance'],
        headgear: 'none',
        attire: `simple early-life ${era.toLowerCase()} tunic`,
        signature_prop: 'wooden training keepsake',
        sources: [],
      },
      {
        id: `${slug}_rival`,
        name: `${heroName}'s Rival`,
        anatomy_or_species: `imposing ${era.toLowerCase()} adversary, 2D editorial chibi`,
        canonical_traits: ['sharp furrowed brows', 'commanding aura'],
        headgear: 'ornate rival crown or helm',
        attire: 'dark crimson and bronze ceremonial regalia',
        signature_prop: 'symbol of rival authority',
        sources: [],
      },
      {
        id: `${slug}_mentor`,
        name: 'Wise Chronicler',
        anatomy_or_species: `period scholar and witness, 2D editorial chibi`,
        canonical_traits: ['knowing smile', 'animated hand gestures'],
        headgear: 'scholarly cap',
        attire: 'layered woven historian cloak',
        signature_prop: 'rolled parchment scroll',
        sources: [],
      },
    ],
    locations: [
      {
        id: `${slug}_origin`,
        name: `${heroName}'s Homeland`,
        lighting: 'day',
        sources: [],
        architecture_and_landmarks: `Sunlit wide 16:9 ${era.toLowerCase()} birthplace courtyard with historic stonework and clear morning skies.`,
      },
      {
        id: `${slug}_trial`,
        name: 'The Great Turning Point',
        lighting: 'day',
        sources: [],
        architecture_and_landmarks: `Dramatic wide 16:9 historical landmark arena tied to: ${hookNote}`,
      },
      {
        id: `${slug}_climax`,
        name: 'Twilight Confrontation',
        lighting: 'night',
        sources: [],
        architecture_and_landmarks: `Luminous twilight blue-hour ${era.toLowerCase()} hall or battlefield lit by lanterns and moonlight.`,
      },
      {
        id: `${slug}_legacy`,
        name: 'Hall of Legacy',
        lighting: 'day',
        sources: [],
        architecture_and_landmarks: `Golden-hour panoramic ${era.toLowerCase()} skyline celebrating the enduring legend of ${heroName}.`,
      },
    ],
  };
}

export interface ParsedEpisodePack {
  storyBible: StoryBible;
  premise?: string;
  segments?: VoSegment[];
  musicMood?: AudioMood;
  audioActs?: AudioAct[];
  shots?: StoryboardShot[];
}

const VALID_MOODS: AudioMood[] = [
  'epic_battle',
  'playful_origin',
  'suspense_dark',
  'triumphant_finale',
];

function normalizeMood(val: unknown, fallback: AudioMood = 'epic_battle'): AudioMood {
  const s = String(val || '').toLowerCase().trim() as AudioMood;
  return VALID_MOODS.includes(s) ? s : fallback;
}

/**
 * Stage 1B All-in-One Episode Pack Bridge Request:
 * Returns Cast Characters, 16:9 Background Scenes, Full Spoken Voiceover Script,
 * Storyboard Shots, and Music Mood Plan in ONE Gemini reply!
 */
export function buildHeroBridgePrompt(
  trackLabel: string,
  runtimeSec: number,
  wpm: number,
  customHero?: string,
): string {
  const focus = customHero?.trim()
    ? `Hero / Episode: "${customHero.trim()}"`
    : `Genre Track: "${trackLabel}" (pick one vivid, iconic historical or mythological figure)`;
  const targetWords = Math.round((runtimeSec / 60) * wpm);
  const sceneCount = Math.max(6, Math.min(10, Math.round(runtimeSec / 20)));

  return [
    `AvEsLuTion Studio — All-in-One Episode Blueprint Request`,
    `--------------------------------------------------------`,
    focus,
    `Target Runtime: ${runtimeSec}s @ ${wpm} WPM (~${targetWords} spoken words across ${sceneCount} narration beats)`,
    ``,
    `Task: Research this historical/mythological figure and return ONLY ONE valid JSON object containing the complete Cast, 16:9 Background Scenes, Full Spoken Voiceover Script, Storyboard Shots, and Music Moods (no commentary outside the JSON):`,
    `{`,
    `  "story_title": "What If You Were Born as ...?",`,
    `  "premise": "One punchy hook sentence summarizing 3 iconic feats and the ironic twist.",`,
    `  "music_mood": "epic_battle",`,
    `  "characters": [`,
    `    {`,
    `      "id": "snake_case_id",`,
    `      "name": "Historical Display Name (or Hero (Expression))",`,
    `      "base_character": "Hero Base Name",`,
    `      "expression": "confident smirk / fierce shouting / wide cartoon shocked eyes",`,
    `      "emotion": "heroic / furious / shocked / calm / joyful / defeated",`,
    `      "action_pose": "standing ready / swinging weapon / recoiling in shock / pointing forward",`,
    `      "anatomy_or_species": "short neutral visual species/build description",`,
    `      "canonical_traits": ["trait 1", "trait 2", "trait 3"],`,
    `      "headgear": "historically accurate headgear or none",`,
    `      "attire": "historically accurate clothing & colors (keep identical across variants of same base_character)",`,
    `      "signature_prop": "iconic historical object/weapon",`,
    `      "sources": ["https://..."]`,
    `    }`,
    `  ],`,
    `  "locations": [`,
    `    {`,
    `      "id": "snake_case_set_id",`,
    `      "name": "Location Name",`,
    `      "lighting": "day",`,
    `      "sources": ["https://..."],`,
    `      "architecture_and_landmarks": "rich wide 16:9 architectural scene description with zero people"`,
    `    }`,
    `  ],`,
    `  "segments": [`,
    `    {`,
    `      "id": 1,`,
    `      "sceneTitle": "Hook — Opening Beat",`,
    `      "text": "Clean second-person spoken narration only. Zero brackets, zero labels, zero stage directions.",`,
    `      "deliveryStyle": "energetic documentary storyteller"`,
    `    }`,
    `  ],`,
    `  "music_acts": [`,
    `    { "start": 0, "end": 40, "mood": "playful_origin" },`,
    `    { "start": 40, "end": 120, "mood": "epic_battle" }`,
    `  ],`,
    `  "shots": [`,
    `    {`,
    `      "bg": "matching_location_id",`,
    `      "actors": ["matching_expressive_character_id"],`,
    `      "location_tag": "HISTORICAL ERA / REGION",`,
    `      "callout": "OPTIONAL SHORT BANNER",`,
    `      "motion": "hop",`,
    `      "emote": "sparkle"`,
    `    }`,
    `  ]`,
    `}`,
    ``,
    `Rules:`,
    `- Include 8 to 12 cast sprite entries in "characters": create 3 to 4 distinct expression/emotion/action variants for the main hero (e.g. "hero", "hero_rage", "hero_shocked", "hero_laughing") plus expressive supporting characters—keeping headgear, attire, and signature_prop consistent across variants of the same "base_character".`,
    `- Include 4 to 6 distinct 16:9 locations ("day" or "night").`,
    `- In "shots", pick the matching expressive character IDs from "characters", plus fitting "motion" ("hop", "bounce", "float", "breathe", "shiver", "leap", "walk_in_left", "walk_in_right", "sway") and "emote" ("sparkle", "anger", "sweat", "shock", "question", "heart", "none").`,
    `- Write ${sceneCount} engaging second-person spoken narration beats in "segments" (~${targetWords} total words). Every segment "text" must be 100% pure spoken narration ready for voiceover generation (NO brackets, NO scene labels, NO sound cues inside "text").`,
    `- Allowed moods for "music_mood" and "music_acts": "epic_battle", "playful_origin", "suspense_dark", "triumphant_finale".`,
    `- Keep all visual descriptions 100% public-domain historical or mythological (never reference modern movie or cartoon studio trademarks).`,
  ].join('\n');
}

/**
 * Parses a full Episode Pack JSON (or legacy Story-Bible-only JSON) from Gemini App.
 */
export function parseEpisodePackResponse(
  rawText: string,
  wpm = 145,
  silenceRemove = true,
): ParsedEpisodePack {
  const raw = extractJsonFromBridgeReply(rawText) as Record<string, unknown>;
  const root =
    raw && typeof raw === 'object' && 'storyBible' in raw
      ? { ...raw, ...(raw.storyBible as Record<string, unknown>) }
      : raw;

  const storyBible = parseHeroBridgeResponse(rawText);
  const premise = typeof root?.premise === 'string' && root.premise.trim() ? root.premise.trim() : undefined;
  const musicMood = root?.music_mood ? normalizeMood(root.music_mood) : undefined;

  // Optional Voiceover Script segments
  const rawSegments = Array.isArray(root?.segments)
    ? root.segments
    : Array.isArray((root as any)?.vo_script)
      ? (root as any).vo_script
      : Array.isArray((root as any)?.script)
        ? (root as any).script
        : [];

  let segments: VoSegment[] | undefined;
  if (rawSegments.length > 0) {
    const cleaned: VoSegment[] = [];
    rawSegments.forEach((item: any, idx: number) => {
      const text = sanitizeSpokenNarration(String(item?.text || item?.narration || item || ''));
      if (!text) return;
      const id = Number(item?.id) || cleaned.length + 1;
      cleaned.push({
        id,
        sceneTitle: String(item?.sceneTitle || item?.title || `Scene ${id}`),
        text,
        deliveryStyle: String(item?.deliveryStyle || 'Engaging documentary storyteller'),
        gap_after: Math.max(0.15, Math.min(0.8, Number(item?.gap_after) || 0.4)),
        durationSec: estimateSegmentDuration(text, wpm),
        audioFileName: `vo/seg_${String(id).padStart(2, '0')}.wav`,
        silenceTrimmed: silenceRemove,
      });
    });
    if (cleaned.length > 0) segments = cleaned;
  }

  // Optional Music Acts
  const rawActs = Array.isArray(root?.music_acts)
    ? root.music_acts
    : Array.isArray(root?.audio_acts)
      ? root.audio_acts
      : [];
  const audioActs: AudioAct[] | undefined =
    rawActs.length > 0
      ? rawActs.map((act: any, idx: number) => ({
          start: Math.max(0, Number(act?.start) || idx * 30),
          end: Math.max(5, Number(act?.end) || (idx + 1) * 30),
          mood: normalizeMood(act?.mood, musicMood || 'epic_battle'),
        }))
      : undefined;

  // Optional Storyboard Shots mapped safely onto the episode's locations & characters
  const rawShots = Array.isArray(root?.shots) ? root.shots : [];
  let shots: StoryboardShot[] | undefined;
  if (rawShots.length > 0) {
    const validLocIds = new Set(storyBible.locations.map((l) => l.id));
    const validCharIds = new Set(storyBible.characters.map((c) => c.id));
    const fallbackLoc = storyBible.locations[0]?.id || 'main_stage';
    const fallbackChar = storyBible.characters[0]?.id || 'hero';
    const totalDur =
      segments?.reduce((acc, s) => acc + s.durationSec + s.gap_after, 0) ||
      Math.max(45, rawShots.length * 8);
    const shotDur = Number((totalDur / rawShots.length).toFixed(2));

    shots = rawShots.map((sh: any, idx: number) => {
      const start = Number((idx * shotDur).toFixed(2));
      const end = Number(((idx + 1) * shotDur).toFixed(2));
      const bgCandidate = String(sh?.bg || sh?.location || '').trim();
      const bg = validLocIds.has(bgCandidate)
        ? bgCandidate
        : storyBible.locations[idx % storyBible.locations.length]?.id || fallbackLoc;

      const rawActorList = Array.isArray(sh?.actors) ? sh.actors : [fallbackChar];
      const actorIds = rawActorList
        .map((a: any) => (typeof a === 'string' ? a : String(a?.id || '')))
        .filter((id: string) => validCharIds.has(id));
      const finalActorIds = actorIds.length > 0 ? actorIds.slice(0, 3) : [fallbackChar];

      const motion = (
        [
          'hop',
          'bounce',
          'float',
          'breathe',
          'shiver',
          'leap',
          'walk_in_left',
          'walk_in_right',
          'sway',
          'none',
        ] as MotionStyle[]
      ).includes(sh?.motion)
        ? (sh.motion as MotionStyle)
        : 'hop';
      const emote = (
        ['sparkle', 'anger', 'sweat', 'shock', 'question', 'heart', 'none'] as EmoteType[]
      ).includes(sh?.emote)
        ? (sh.emote as EmoteType)
        : idx === 0
          ? 'sparkle'
          : 'none';
      const parallax = (
        [
          'clouds',
          'embers',
          'dust',
          'sparkles',
          'sparks',
          'petals',
          'bubbles',
          'speedlines',
          'none',
        ] as ParallaxType[]
      ).includes(sh?.fg_parallax)
        ? (sh.fg_parallax as ParallaxType)
        : 'sparkles';

      const actors = finalActorIds.map((id: string, aIdx: number) => {
        const x =
          finalActorIds.length === 1
            ? 960
            : finalActorIds.length === 2
              ? aIdx === 0
                ? 620
                : 1300
              : 460 + aIdx * 500;
        return {
          id,
          x,
          y: 650,
          height: finalActorIds.length === 1 ? 610 : 550,
          glow: aIdx === 0 ? 0.55 : 0.25,
          flip_x: aIdx === 1,
          motion,
          emote: aIdx === 0 ? emote : 'none',
          lipsync: aIdx === 0,
        };
      });

      const calloutText = typeof sh?.callout === 'string' ? sh.callout.trim() : '';
      return {
        start,
        end,
        bg,
        camera: { zoom: idx % 2 === 0 ? [1.0, 1.07] : [1.06, 1.0] },
        transition: idx === 0 ? 'cut' : 'whip_pan',
        fg_parallax: parallax,
        location_tag: String(sh?.location_tag || storyBible.locations.find((l) => l.id === bg)?.name || '')
          .toUpperCase()
          .slice(0, 32),
        actors,
        overlays: calloutText
          ? [
              {
                type: 'callout' as const,
                x: 960,
                y: 195,
                color: 'gold' as const,
                main: calloutText.toUpperCase().slice(0, 42),
              },
            ]
          : [],
      };
    });
  }

  return {
    storyBible,
    premise,
    segments,
    musicMood,
    audioActs,
    shots,
  };
}

export function parseHeroBridgeResponse(rawText: string): StoryBible {
  const raw = extractJsonFromBridgeReply(rawText) as Record<string, unknown>;
  const root =
    raw && typeof raw === 'object' && 'storyBible' in raw
      ? (raw.storyBible as Record<string, unknown>)
      : raw;

  if (!root || typeof root !== 'object') {
    throw new Error('Expected a JSON object containing story_title, characters, and locations.');
  }

  const storyTitle = String(root.story_title || root.title || '').trim();
  const rawChars = Array.isArray(root.characters) ? root.characters : [];
  const rawLocs = Array.isArray(root.locations) ? root.locations : [];

  if (!storyTitle || rawChars.length === 0) {
    throw new Error('Bridge JSON must include "story_title" and at least 1 item in "characters".');
  }

  const characters: StoryBibleCharacter[] = rawChars.map((c: any, idx: number) => ({
    id:
      String(c.id || `cast_${idx + 1}`)
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || `cast_${idx + 1}`,
    name: String(c.name || `Character ${idx + 1}`),
    anatomy_or_species: String(c.anatomy_or_species || 'historical human figure, 2D editorial chibi'),
    canonical_traits: Array.isArray(c.canonical_traits)
      ? c.canonical_traits.map((t: unknown) => String(t)).filter(Boolean)
      : ['expressive eyes', 'period-authentic silhouette'],
    headgear: String(c.headgear || 'none'),
    attire: String(c.attire || 'period-authentic woven tunic'),
    signature_prop: String(c.signature_prop || 'none'),
    sources: Array.isArray(c.sources) ? c.sources.map((s: unknown) => String(s)) : [],
    base_character: c.base_character ? String(c.base_character) : undefined,
    role: c.role ? String(c.role) : undefined,
    expression: c.expression ? String(c.expression) : undefined,
    emotion: c.emotion ? String(c.emotion) : undefined,
    action_pose: c.action_pose ? String(c.action_pose) : undefined,
  }));

  const locations: StoryBibleLocation[] =
    rawLocs.length > 0
      ? rawLocs.map((loc: any, idx: number) => ({
          id:
            String(loc.id || `set_${idx + 1}`)
              .toLowerCase()
              .replace(/[^a-z0-9_]+/g, '_')
              .replace(/^_+|_+$/g, '') || `set_${idx + 1}`,
          name: String(loc.name || `Location ${idx + 1}`),
          lighting: loc.lighting === 'night' ? 'night' : 'day',
          sources: Array.isArray(loc.sources) ? loc.sources.map((s: unknown) => String(s)) : [],
          architecture_and_landmarks: String(
            loc.architecture_and_landmarks || 'Wide 16:9 historical storybook stage.',
          ),
        }))
      : [
          {
            id: 'main_stage',
            name: 'Primary Historical Stage',
            lighting: 'day',
            sources: [],
            architecture_and_landmarks: 'Wide 16:9 sunlit historical architectural courtyard.',
          },
        ];

  return {
    story_title: storyTitle,
    characters,
    locations,
  };
}

/**
 * Stage 2 Art Bridge Request: Single-character image prompt with Smart Chroma locked automatically.
 */
export function buildSpriteArtBridgePrompt(character: StoryBibleCharacter): string {
  const chroma = analyzeSmartChroma(character);
  const bgLabel =
    chroma.effective === 'magenta'
      ? 'pure flat neon magenta (#FF00FF) solid backdrop'
      : 'pure flat bright neon green (#00FF00) solid backdrop';
  const traits = character.canonical_traits.join(', ');
  const headgear =
    character.headgear && character.headgear.toLowerCase() !== 'none'
      ? `, wearing ${character.headgear}`
      : '';
  const prop =
    character.signature_prop && character.signature_prop.toLowerCase() !== 'none'
      ? `, holding ${character.signature_prop}`
      : '';
  const expr = [
    character.expression ? `expression: ${character.expression}` : '',
    character.emotion ? `emotion: ${character.emotion}` : '',
    character.action_pose ? `pose: ${character.action_pose}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  return [
    `Generate a 1:1 square 2D flat-vector cute chibi character illustration (2.2H proportions, thick dark ink outlines #1F1A1A, bright flat cel shading, glossy expressive eyes, rosy cheeks):`,
    `Subject: ${character.name} (${character.anatomy_or_species}), ${traits}${headgear}, wearing ${character.attire}${prop}.${expr ? ` Expression & Action: ${expr}.` : ''}`,
    `Framing: Full body centered with generous breathing margin on a ${bgLabel}. No cast shadow, no ground plane, no text, no watermark.`,
  ].join('\n');
}

/**
 * Stage 2 Art Bridge Request: Single 16:9 background set art prompt for Gemini App.
 */
export function buildSetArtBridgePrompt(location: StoryBibleLocation): string {
  const lighting =
    location.lighting === 'night'
      ? 'luminous twilight blue-hour moonlight with bright readable silhouettes'
      : 'bright warm golden-hour sunlight with crisp readable colors';

  return [
    `Generate a wide 16:9 2D flat-vector animated storybook background illustration (clean dark ink outlines, vibrant cel-shaded documentary palette):`,
    `Location: ${location.name} — ${location.architecture_and_landmarks}.`,
    `Lighting: ${lighting}.`,
    `Strict Rule: Completely empty stage with zero people, zero characters, zero animals, zero text, and zero UI overlays.`,
  ].join('\n');
}

export interface BulkGridSpec {
  cols: number;
  rows: number;
  capacity: number;
  label: string;
}

/**
 * Computes the cleanest balanced contact-sheet grid dimensions for Gemini's single-image output.
 */
export function computeBulkGridSpec(count: number): BulkGridSpec {
  if (count <= 1) return { cols: 1, rows: 1, capacity: 1, label: '1×1' };
  if (count === 2) return { cols: 2, rows: 1, capacity: 2, label: '2×1' };
  if (count <= 4) return { cols: 2, rows: 2, capacity: 4, label: '2×2' };
  if (count <= 6) return { cols: 3, rows: 2, capacity: 6, label: '3×2' };
  if (count <= 9) return { cols: 3, rows: 3, capacity: 9, label: '3×3' };
  const cols = 4;
  const rows = Math.ceil(count / cols);
  return { cols, rows, capacity: cols * rows, label: `${cols}×${rows}` };
}

function describeGridCell(index: number, cols: number): string {
  const row = Math.floor(index / cols) + 1;
  const col = (index % cols) + 1;
  return `Row ${row}, Col ${col}`;
}

/**
 * Bulk Cast Prompt for Gemini App:
 * Engineered specifically for Gemini's single-image generation so one paste produces
 * a clean C×R uniform-chroma contact sheet that AvEsLuTion Studio auto-slices and keys.
 */
export function buildBulkCastArtPrompt(storyBible: StoryBible): string {
  const chars = storyBible.characters;
  const grid = computeBulkGridSpec(chars.length);

  // Use ONE uniform chroma color across the whole sheet so adjacent cells never bleed colors.
  // If ANY character has green attire/prop/traits, lock the entire sheet to Chroma Magenta (#FF00FF).
  const needsMagenta = chars.some((char) => analyzeSmartChroma(char).effective === 'magenta');
  const chromaHex = needsMagenta ? '#FF00FF' : '#00FF00';
  const chromaName = needsMagenta ? 'PURE FLAT NEON MAGENTA' : 'PURE FLAT BRIGHT NEON GREEN';

  const lines: string[] = [
    `Generate ONE high-resolution ${grid.cols === grid.rows ? '1:1 square' : 'wide 16:9'} 2D character sprite contact sheet arranged as an EXACT ${grid.cols} columns × ${grid.rows} rows equal-sized grid (${grid.capacity} equal rectangular panels).`,
    `Episode: ${storyBible.story_title}`,
    ``,
    `STRICT CONTACT-SHEET LAYOUT RULES (CRITICAL FOR AUTO-SLICING):`,
    `- Divide every panel with crisp, straight, uniform 20px solid PURE WHITE (#FFFFFF) horizontal and vertical divider lines. Zero outer border padding, zero rounded corners, zero overlapping panels.`,
    `- ZERO TEXT ANYWHERE: Do NOT draw character names, numbers, labels, titles, boxes, watermarks, or captions inside or outside any panel.`,
    `- UNIFORM SOLID CHROMA BACKDROP: Fill the entire background inside every active character panel with 100% flat solid ${chromaName} (${chromaHex}) — zero gradients, zero ground shadows, zero floor lines.`,
    `- ART STYLE & SAFE MARGIN: Consistent cute 2D flat-vector editorial chibi style across all panels (2.2H proportions, thick dark ink outlines #1F1A1A, bright flat cel shading, glossy expressive eyes, rosy cheeks). Keep each character FULL-BODY head-to-toe centered with generous empty ${chromaHex} breathing margin on all 4 sides so no head, weapon, or foot touches a white divider line.`,
    ``,
    `EXACT PANEL-BY-PANEL GRID MAP (Left-to-Right, Top-to-Bottom):`,
  ];

  for (let i = 0; i < grid.capacity; i++) {
    const pos = describeGridCell(i, grid.cols);
    const char = chars[i];
    if (!char) {
      lines.push(
        `- [${pos}]: EMPTY SOLID PURE WHITE (#FFFFFF) BLANK CELL — leave completely plain white with nothing drawn.`,
      );
      continue;
    }

    const traits = char.canonical_traits.join(', ');
    const headgear =
      char.headgear && char.headgear.toLowerCase() !== 'none' ? `, wearing ${char.headgear}` : '';
    const prop =
      char.signature_prop && char.signature_prop.toLowerCase() !== 'none'
        ? `, holding ${char.signature_prop}`
        : '';
    const exprPose = [
      char.expression ? `expression: ${char.expression}` : '',
      char.emotion ? `emotion: ${char.emotion}` : '',
      char.action_pose ? `pose: ${char.action_pose}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    lines.push(
      `- [${pos}] ${char.name} (${char.anatomy_or_species}): ${traits}${headgear}, wearing ${char.attire}${prop}.${exprPose ? ` (${exprPose})` : ''} Full-body centered on solid ${chromaHex}.`,
    );
  }

  return lines.join('\n');
}

/**
 * Bulk Background Scenes Prompt for Gemini App:
 * Engineered specifically for Gemini's single-image generation so one paste produces
 * a razor-sharp C×R 16:9 storybook contact sheet with pure white gutters that auto-slices cleanly.
 */
export function buildBulkBackgroundScenesPrompt(storyBible: StoryBible): string {
  const locs = storyBible.locations;
  const grid = computeBulkGridSpec(locs.length);

  const lines: string[] = [
    `Generate ONE high-resolution wide 16:9 composite background contact sheet arranged as an EXACT ${grid.cols} columns × ${grid.rows} rows equal-sized grid (${grid.capacity} equal widescreen panels).`,
    `Episode: ${storyBible.story_title}`,
    ``,
    `STRICT CONTACT-SHEET LAYOUT RULES (CRITICAL FOR AUTO-SLICING):`,
    `- Separate every panel with crisp, straight, uniform 20px solid PURE WHITE (#FFFFFF) horizontal and vertical divider lines. Sharp 90-degree corners only — zero rounded corners, zero frames, zero drop shadows, zero overlapping art.`,
    `- ZERO TEXT ANYWHERE: Do NOT draw scene titles, numbers, labels, captions, borders, or watermarks inside or outside any panel.`,
    `- ART STYLE: Consistent 2D flat-vector animated documentary storybook illustration across ALL panels — clean dark ink outlines (#1F1A1A), vibrant cel shading, rich historical architecture, wide cinematic camera angle.`,
    `- COMPLETELY EMPTY STAGES: Zero people, zero characters, zero animals, zero crowds, zero UI overlays in any panel.`,
    ``,
    `EXACT PANEL-BY-PANEL GRID MAP (Left-to-Right, Top-to-Bottom):`,
  ];

  for (let i = 0; i < grid.capacity; i++) {
    const pos = describeGridCell(i, grid.cols);
    const loc = locs[i];
    if (!loc) {
      lines.push(
        `- [${pos}]: EMPTY SOLID PURE WHITE (#FFFFFF) BLANK CELL — leave completely plain white with nothing drawn.`,
      );
      continue;
    }

    const lighting =
      loc.lighting === 'night'
        ? 'NIGHT / LUMINOUS TWILIGHT (deep indigo starry sky, glowing moonlight or warm candlelight)'
        : 'DAYLIGHT / GOLDEN HOUR (bright clear sky, crisp sunlight and warm shadows)';

    lines.push(
      `- [${pos}] ${loc.name} [${lighting}]: ${loc.architecture_and_landmarks}. Empty wide 16:9 architectural stage, zero characters.`,
    );
  }

  return lines.join('\n');
}

/**
 * Batch Art Sheet for Gemini App: Compiles all cast sprites + 16:9 sets in one clean copyable prompt.
 */
export function buildBatchArtPrompts(storyBible: StoryBible): string {
  return [
    buildBulkCastArtPrompt(storyBible),
    '',
    buildBulkBackgroundScenesPrompt(storyBible),
  ].join('\n');
}

/**
 * Strips any accidental bracketed stage directions or [Scene X] headers so Gemini Voiceover
 * only receives pure spoken narration text.
 */
export function sanitizeSpokenNarration(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure spoken narration paragraphs ONLY — zero headers, zero [Scene] tags, zero metadata.
 * Used for clean script preview and direct raw-text copying.
 */
export function buildCleanVoiceoverText(project: ChibiProject): string {
  return project.vo.segments
    .map((seg) => sanitizeSpokenNarration(seg.text))
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

const VOICE_STYLE_GUIDE: Record<string, string> = {
  Fenrir: 'Deep heroic documentary narrator',
  Kore: 'Crisp modern storyteller',
  Puck: 'Playful witty narrator',
  Charon: 'Dramatic dark chronicle narrator',
};

/**
 * Gemini Voiceover Generation Prompt:
 * Instructs Gemini to generate a complete studio-quality voiceover audio file (.mp3 / .wav)
 * reading ONLY the verbatim clean spoken script inside the markers AND provide a direct download link.
 */
export function buildVoiceoverGenerationPrompt(project: ChibiProject): string {
  const cleanScript = buildCleanVoiceoverText(project);
  const voiceTone = VOICE_STYLE_GUIDE[project.vo.voice] || 'Clear energetic documentary narrator';
  const targetWpm = project.format.wpm || 145;

  return [
    `Generate a complete, studio-quality spoken voiceover audio file (.mp3 or .wav) for the narration script below and create a direct download link (or downloadable audio file) so I can download it.`,
    ``,
    `Voiceover Rules:`,
    `- Narrator Style: ${project.vo.voice} (${voiceTone}) at an engaging ~${targetWpm} WPM documentary pace.`,
    `- Read ONLY the exact words between --- SPOKEN SCRIPT START --- and --- SPOKEN SCRIPT END --- verbatim, word for word.`,
    `- Do NOT speak any instructions, markers, headers, or extra commentary aloud.`,
    `- Voice only (no background music or sound effects), crisp pronunciation, brief natural pauses between paragraphs.`,
    `- After generating the voiceover audio, provide a direct download link to download the audio file.`,
    ``,
    `--- SPOKEN SCRIPT START ---`,
    cleanScript,
    `--- SPOKEN SCRIPT END ---`,
  ].join('\n');
}

/**
 * Storyboard Bridge Prompt: lets the user refine or regenerate shot blocking & music acts in Gemini.
 */
export function buildStoryboardBridgePrompt(project: ChibiProject): string {
  const charIds = project.storyBible.characters.map((c) => `${c.id} (${c.name})`).join(', ');
  const locIds = project.storyBible.locations.map((l) => `${l.id} (${l.name})`).join(', ');
  const scriptLines = project.vo.segments
    .map((s, i) => `Beat ${i + 1} (${s.sceneTitle}): ${sanitizeSpokenNarration(s.text)}`)
    .join('\n');

  return [
    `AvEsLuTion Studio — Episode Storyboard & Music Pacing Request`,
    `Episode: "${project.storyBible.story_title}"`,
    `Available Character IDs: ${charIds}`,
    `Available Background Scene IDs: ${locIds}`,
    ``,
    `Narration Beats:`,
    scriptLines,
    ``,
    `Return ONLY valid JSON matching this schema (use ONLY the Character IDs and Scene IDs listed above):`,
    `{`,
    `  "music_mood": "epic_battle",`,
    `  "music_acts": [`,
    `    { "start": 0, "end": 35, "mood": "playful_origin" },`,
    `    { "start": 35, "end": 110, "mood": "epic_battle" }`,
    `  ],`,
    `  "shots": [`,
    `    {`,
    `      "bg": "scene_id",`,
    `      "actors": ["character_id"],`,
    `      "location_tag": "SHORT PLACE TAG",`,
    `      "callout": "OPTIONAL 3-5 WORD BANNER",`,
    `      "motion": "hop",`,
    `      "emote": "sparkle"`,
    `    }`,
    `  ]`,
    `}`,
  ].join('\n');
}

/**
 * Parses a Storyboard-only or Episode Pack JSON reply from Gemini into updated shots & music acts.
 */
export function parseStoryboardBridgeResponse(
  rawText: string,
  project: ChibiProject,
): { shots: StoryboardShot[]; musicMood?: AudioMood; audioActs?: AudioAct[] } {
  const raw = extractJsonFromBridgeReply(rawText) as Record<string, unknown>;
  const rawShots = Array.isArray(raw?.shots) ? raw.shots : [];
  if (rawShots.length === 0) {
    throw new Error('Reply must contain a non-empty "shots" array.');
  }

  const fakePackJson = JSON.stringify({
    story_title: project.storyBible.story_title,
    characters: project.storyBible.characters,
    locations: project.storyBible.locations,
    music_mood: raw.music_mood || project.storyboard.meta.music_mood,
    music_acts: raw.music_acts || raw.audio_acts || project.storyboard.audio_acts,
    shots: rawShots,
  });

  const parsed = parseEpisodePackResponse(fakePackJson, project.format.wpm, project.vo.silenceRemove);
  if (!parsed.shots || parsed.shots.length === 0) {
    throw new Error('Could not build shots from Gemini reply.');
  }
  return {
    shots: parsed.shots,
    musicMood: parsed.musicMood,
    audioActs: parsed.audioActs,
  };
}

/**
 * Clean Music Generation Prompt for Gemini / Music AI matching the episode's era, mood & duration.
 */
export function buildMusicBridgePrompt(project: ChibiProject): string {
  const dur = Math.round(project.storyboard.meta.duration || project.format.runtimeSec);
  const moodLabel = project.storyboard.meta.music_mood.replace(/_/g, ' ');
  const acts = project.storyboard.audio_acts
    .map((a, i) => `- Act ${i + 1} (${Math.round(a.start)}s–${Math.round(a.end)}s): ${a.mood.replace(/_/g, ' ')}`)
    .join('\n');

  return [
    `Compose an instrumental background soundtrack audio file (.mp3 or .wav, NO vocals, NO lyrics) for an animated historical documentary titled "${project.storyBible.story_title}" and provide a direct download link so I can download the audio file.`,
    `Total Length: ~${dur} seconds | Primary Mood: ${moodLabel} | Clean headroom for voiceover narration.`,
    acts ? `Act Progression:\n${acts}` : '',
    `Style: Crisp cinematic orchestral percussion, period acoustic strings/winds, lively rhythm, clean loopable ending.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Stage 3 Voice Bridge Request: Segmented narration script prompt for Gemini App.
 */
export function buildScriptBridgePrompt(project: ChibiProject): string {
  const targetWords = Math.round((project.format.runtimeSec / 60) * project.format.wpm);
  const sceneCount = Math.max(6, Math.min(12, Math.round(project.format.runtimeSec / 18)));
  const castNames = project.storyBible.characters.map((c) => c.name).join(', ');
  const locNames = project.storyBible.locations.map((l) => l.name).join(', ');

  return [
    `AvEsLuTion Studio Bridge Request — Segmented Voiceover Script`,
    `-------------------------------------------------------------`,
    `Episode: "${project.storyBible.story_title}"`,
    `Cast: ${castNames}`,
    `Locations: ${locNames}`,
    `Target Length: ~${targetWords} spoken words across ${sceneCount} punchy scenes (${project.format.runtimeSec}s @ ${project.format.wpm} WPM).`,
    ``,
    `Return ONLY a valid JSON object matching this schema:`,
    `{`,
    `  "segments": [`,
    `    {`,
    `      "id": 1,`,
    `      "sceneTitle": "Short Beat Title",`,
    `      "text": "Clean second-person spoken narration only — zero brackets or stage directions.",`,
    `      "deliveryStyle": "energetic storytelling cadence"`,
    `    }`,
    `  ]`,
    `}`,
    ``,
    `Rules: Second-person ("What if you were born as...") hook in Scene 1, ironic twist in the middle, reflective final question in the last scene. Spoken narration words only.`,
  ].join('\n');
}

export function parseScriptBridgeResponse(
  rawText: string,
  wpm: number,
  silenceRemove: boolean,
): VoSegment[] {
  const raw = extractJsonFromBridgeReply(rawText) as any;
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.segments) ? raw.segments : [];

  if (list.length === 0) {
    throw new Error('Bridge JSON must include a non-empty "segments" array.');
  }

  return list.map((item: any, idx: number) => {
    const text = String(item.text || '').trim();
    if (!text) {
      throw new Error(`Segment ${idx + 1} is missing spoken "text".`);
    }
    const id = Number(item.id) || idx + 1;
    return {
      id,
      sceneTitle: String(item.sceneTitle || item.title || `Scene ${id}`),
      text,
      deliveryStyle: String(item.deliveryStyle || 'Clear documentary narrator'),
      gap_after: Math.max(0.1, Math.min(0.8, Number(item.gap_after) || 0.4)),
      durationSec: estimateSegmentDuration(text, wpm),
      audioFileName: `vo/seg_${String(id).padStart(2, '0')}.wav`,
      silenceTrimmed: silenceRemove,
    };
  });
}

/**
 * Stage 5 Protected Bridge Handoff Sheet (sanitized — ZERO skill-pack files, ZERO .py filenames, ZERO internal CLI commands).
 */
export function buildProtectedBridgeDirective(project: ChibiProject): string {
  const scout = compileScoutPrompts(project.storyBible);
  const totalWords = project.vo.segments
    .map((s) => s.text.trim())
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;

  const lines: string[] = [
    `AvEsLuTion What-If-Born Chibi Studio — Protected Episode Handoff`,
    `================================================================`,
    `Episode Title : ${project.storyboard.meta.title}`,
    `Episode Slug  : ${project.storyboard.meta.slug}`,
    `Delivery Spec : ${project.format.aspectRatio} | ${project.format.runtimeSec}s @ ${project.format.fps} FPS | ${project.format.wpm} WPM`,
    `Voice Profile : ${project.vo.voice} (${project.vo.segments.length} scenes · ${totalWords} words)`,
    `Vault Policy  : Sealed Studio Package (Episode data only — zero proprietary engine source included)`,
    ``,
    `1. INCLUDED EPISODE FILES:`,
    `   - story_bible.json   (Researched cast DNA & historical locations)`,
    `   - vo_manifest.json   (Per-scene timing, gaps & verbatim caption settings)`,
    `   - storyboard.json    (Shot list, camera moves, emotes, 7-act audio & karaoke cues)`,
    `   - sprites/*.png      (Rim-audited RGBA chibi sprites)`,
    `   - sets/*.png         (16:9 storybook sets)`,
    `   - vo/*.wav           (Optional segmented narration clips)`,
    ``,
    `2. GEMINI APP BRIDGE — CHARACTER ART BRIEFS (SMART CHROMA LOCKED):`,
    ...Object.entries(scout.character_prompts).map(
      ([id, prompt]) =>
        `   [${id}] (${scout.character_chroma[id].effective.toUpperCase()} ${scout.character_chroma[id].hex}): ${prompt}`,
    ),
    ``,
    `3. GEMINI APP BRIDGE — 16:9 SET BRIEFS:`,
    ...Object.entries(scout.set_prompts).map(([id, prompt]) => `   [${id}]: ${prompt}`),
    ``,
    `4. SEGMENTED NARRATION SCRIPT (VERBATIM):`,
    ...project.vo.segments.map(
      (seg) => `   [Scene ${String(seg.id).padStart(2, '0')} · ${seg.sceneTitle}] ${seg.text}`,
    ),
    ``,
    `5. QA & BRANDING CERTIFICATION:`,
    `   - 100% AvEsLuTion Studio branding`,
    `   - IP-Safe public-domain visual descriptions`,
    `   - 3px outer-rim chroma audit + Eye-Zone preservation`,
    `   - 0 missing words verbatim karaoke alignment`,
  ];

  return lines.join('\n');
}

/**
 * Verifies that an exported bridge bundle never leaks proprietary skill-pack files or script paths.
 */
export function auditBridgeExportSafety(
  fileNames: string[],
  directiveText: string,
): BridgeExportSafetyAudit {
  const leakedFiles = fileNames.filter((name) =>
    FORBIDDEN_FILE_PATTERNS.some((re) => re.test(name)),
  );
  const leakedPatterns = FORBIDDEN_TEXT_PATTERNS.filter((re) => re.test(directiveText)).map((re) =>
    re.source,
  );
  return {
    sealed: leakedFiles.length === 0 && leakedPatterns.length === 0,
    leakedFiles,
    leakedPatterns,
  };
}
