import type {
  ActorTransitionType,
  AudioAct,
  AudioMood,
  CameraPreset,
  ChibiProject,
  EmoteType,
  GraphicAssetOverlay,
  ImpactCue,
  ImpactStyle,
  MotionStyle,
  ParallaxType,
  PropStickerOverlay,
  SfxCue,
  SfxType,
  ShakeCue,
  ShotOverlay,
  SpeechBubbleOverlay,
  StageActor,
  StoryBible,
  StoryBibleCharacter,
  StoryBibleLocation,
  StoryboardShot,
  TransitionType,
  VoSegment,
} from '../types/studio';
import {
  CALLOUT_GRAPHIC_ASSETS,
  COMIC_FX_ASSETS,
  SFX_LIBRARY,
  SPEECH_BUBBLE_TEMPLATES,
} from '../data/studioAssets';
import { estimateSegmentDuration } from './captionAligner';
import { analyzeSmartChroma, compileScoutPrompts } from './chromaGuard';
import {
  normalizePropStickerBadge,
  resolveVectorPropMeta,
  STAGE_VECTOR_PROP_META,
} from './stageFrameMath';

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
    `- Include 4 to 9 distinct starter 16:9 locations ("day" or "night") tailored to key story chapters (Step 3 locks spoken Voiceover audio & real duration, and Step 4's ~3s Scene Planner will expand every locked voiceover beat into full 3×3 scene batches!).`,
    `- In "shots", pick the matching expressive character IDs from "characters", plus fitting "motion" ("hop", "bounce", "float", "breathe", "shiver", "leap", "walk_in_left", "walk_in_right", "sway") and "emote" ("sparkle", "anger", "sweat", "shock", "question", "heart", "none").`,
    `- Write ${sceneCount} engaging second-person spoken narration beats in "segments" (~${targetWords} total words). Step 3 immediately sends these exact "segments" lines to Voiceover generation — every segment "text" must be 100% pure spoken narration ready for voiceover generation (NO brackets, NO scene labels, NO sound cues inside "text").`,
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
      : Array.isArray((root as any)?.script_beats)
        ? (root as any).script_beats
        : Array.isArray((root as any)?.beats)
          ? (root as any).beats
          : Array.isArray((root as any)?.vo_segments)
            ? (root as any).vo_segments
            : Array.isArray((root as any)?.script)
              ? (root as any).script
              : [];

  let segments: VoSegment[] | undefined;
  if (rawSegments.length > 0) {
    const cleaned: VoSegment[] = [];
    rawSegments.forEach((item: any, idx: number) => {
      const text = sanitizeSpokenNarration(
        String(item?.text || item?.spoken_vo || item?.narration || item?.vo || (typeof item === 'string' ? item : '')),
      );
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
 * Computes the cleanest balanced contact-sheet grid dimensions for Gemini's single-image output (up to 6×6 = 36 panels).
 */
export function computeBulkGridSpec(count: number): BulkGridSpec {
  if (count <= 1) return { cols: 1, rows: 1, capacity: 1, label: '1×1' };
  if (count === 2) return { cols: 2, rows: 1, capacity: 2, label: '2×1' };
  if (count <= 4) return { cols: 2, rows: 2, capacity: 4, label: '2×2' };
  if (count <= 6) return { cols: 3, rows: 2, capacity: 6, label: '3×2' };
  if (count <= 9) return { cols: 3, rows: 3, capacity: 9, label: '3×3' };
  if (count <= 12) return { cols: 4, rows: 3, capacity: 12, label: '4×3' };
  if (count <= 16) return { cols: 4, rows: 4, capacity: 16, label: '4×4' };
  if (count <= 25) return { cols: 5, rows: 5, capacity: 25, label: '5×5' };
  if (count <= 36) return { cols: 6, rows: 6, capacity: 36, label: '6×6' };
  const cols = 6;
  const rows = Math.ceil(count / cols);
  return { cols, rows, capacity: cols * rows, label: `${cols}×${rows}` };
}

function describeGridCell(index: number, cols: number): string {
  const row = Math.floor(index / cols) + 1;
  const col = (index % cols) + 1;
  return `Row ${row}, Col ${col}`;
}

function computeSceneSheetAspectHint(cols: number, rows: number): string {
  if (cols === rows) {
    return 'wide 16:9';
  }
  if (cols === 3 && rows === 2) {
    return 'ultra-wide 21:9 (8:3 panoramic)';
  }
  return cols > rows ? 'ultra-wide panoramic' : 'wide 16:9';
}

/**
 * Bulk Cast Prompt for Gemini App:
 * Engineered specifically for Gemini's single-image generation so one paste produces
 * a clean C×R uniform-chroma contact sheet that AvEsLuTion Studio auto-slices and keys.
 */
export function buildBulkCastArtPrompt(
  storyBible: StoryBible,
  forceChroma?: 'green' | 'magenta',
): string {
  const chars = storyBible.characters;
  const grid = computeBulkGridSpec(chars.length);

  // Use ONE uniform chroma color across the whole sheet so adjacent cells never bleed colors.
  // If ANY character has green attire/prop/traits, lock the entire sheet to Chroma Magenta (#FF00FF).
  const needsMagenta =
    forceChroma !== undefined
      ? forceChroma === 'magenta'
      : chars.some((char) => analyzeSmartChroma(char).effective === 'magenta');
  const chromaHex = needsMagenta ? '#FF00FF' : '#00FF00';
  const chromaName = needsMagenta ? 'PURE FLAT NEON MAGENTA' : 'PURE FLAT BRIGHT NEON GREEN';

  const lines: string[] = [
    `Generate ONE high-resolution ${grid.cols === grid.rows ? '1:1 square' : 'wide 16:9'} 2D character sprite contact sheet arranged as an EXACT ${grid.cols} columns × ${grid.rows} rows uniform table grid (${grid.capacity} equal-width, equal-height rectangular panels).`,
    `Episode: ${storyBible.story_title}`,
    ``,
    `STRICT MATHEMATICAL GRID GEOMETRY RULES (CRITICAL FOR AUTO-SLICING):`,
    `- IDENTICAL CELL DIMENSIONS: ALL ${grid.capacity} cells MUST have the EXACT SAME width (1/${grid.cols} of total width) and the EXACT SAME height (1/${grid.rows} of total height). Row 1 height MUST equal Row 2 height; Column 1 width MUST equal Column 2 width.`,
    `- UNBROKEN EDGE-TO-EDGE CROSSHAIR DIVIDERS: Draw crisp, straight, uniform 20px solid PURE WHITE (#FFFFFF) horizontal and vertical divider lines that run CONTINUOUSLY straight from edge to edge forming clean + intersections. NEVER use a brick/masonry/staggered collage layout, NEVER create T-junctions, NEVER merge two cells or widen Row 2 panels across a ${grid.cols}-column row.`,
    `- ZERO TEXT ANYWHERE: Do NOT draw character names, numbers, labels, titles, boxes, watermarks, or captions inside or outside any panel. Sharp 90-degree corners only — zero rounded corners.`,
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
        `- [${pos}]: EMPTY SOLID PURE WHITE (#FFFFFF) BLANK CELL — keep this exact 1/${grid.cols} × 1/${grid.rows} slot strictly plain white inside the unbroken white grid dividers; do NOT widen or stretch neighboring panels into this slot.`,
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
  const sheetAspect = computeSceneSheetAspectHint(grid.cols, grid.rows);

  const lines: string[] = [
    `Generate ONE high-resolution ${sheetAspect} composite 16:9 background contact sheet arranged as an EXACT ${grid.cols} columns × ${grid.rows} rows uniform table grid (${grid.capacity} equal-width, equal-height widescreen 16:9 panels).`,
    `Episode: ${storyBible.story_title}`,
    ``,
    `STRICT MATHEMATICAL GRID GEOMETRY RULES (CRITICAL FOR AUTO-SLICING):`,
    `- IDENTICAL CELL DIMENSIONS: ALL ${grid.capacity} panels MUST have the EXACT SAME width (1/${grid.cols} of total width) and the EXACT SAME height (1/${grid.rows} of total height) so every panel keeps the exact same 16:9 rectangle shape. Row 1 height MUST strictly equal Row 2 height.`,
    `- UNBROKEN EDGE-TO-EDGE CROSSHAIR DIVIDERS: Separate every panel with crisp, straight, uniform 20px solid PURE WHITE (#FFFFFF) horizontal and vertical divider lines that run CONTINUOUSLY straight from edge to edge forming clean + intersections. NEVER make an asymmetric collage, NEVER offset vertical dividers between rows, NEVER stretch 2 wider panels across a ${grid.cols}-column row.`,
    `- ZERO TEXT OR FRAMES: Sharp 90-degree corners only — zero rounded corners, zero photo frames, zero drop shadows, zero scene titles, zero numbers, zero watermarks.`,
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
        `- [${pos}]: EMPTY SOLID PURE WHITE (#FFFFFF) BLANK CELL — keep this exact 1/${grid.cols} × 1/${grid.rows} slot strictly plain white inside the unbroken white grid dividers; do NOT widen or merge neighboring panels into this slot.`,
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
 * Generates an exact-grid batch prompt for a slice of Background Scenes (default 9 scenes = exact 3×3 16:9 grid, or 4 = exact 2×2).
 * Adds a Shared Series Style Lock header when generating Batch 1..5 so visual style matches seamlessly across batches.
 */
export function buildBulkBackgroundSceneBatchPrompt(
  storyBible: StoryBible,
  startIndex = 0,
  batchSize = 9,
  batchNumber?: number,
  totalBatches?: number,
): string {
  const slice = storyBible.locations.slice(startIndex, startIndex + batchSize);
  const safeSlice = slice.length > 0 ? slice : storyBible.locations.slice(0, batchSize);
  if (safeSlice.length === 1) {
    return buildSetArtBridgePrompt(safeSlice[0]);
  }
  const basePrompt = buildBulkBackgroundScenesPrompt({
    ...storyBible,
    locations: safeSlice,
  });
  if (totalBatches && totalBatches > 1 && batchNumber) {
    return [
      `SERIES VISUAL CONTINUITY LOCK — SCENE BATCH ${batchNumber} OF ${totalBatches} (Scenes ${startIndex + 1}–${startIndex + safeSlice.length}):`,
      `Maintain the EXACT SAME 2D flat-vector storybook ink line weight (#1F1A1A), warm color palette, architectural texture style, and documentary cel shading as Batch 1 so every batch cuts together seamlessly.`,
      ``,
      basePrompt,
    ].join('\n');
  }
  return basePrompt;
}

/**
 * Generates a crisp 3×3 (9-character) Cast Batch prompt sharing the GLOBAL uniform chroma key color across all batches.
 */
export function buildBulkCastBatchPrompt(
  storyBible: StoryBible,
  startIndex = 0,
  batchSize = 9,
  batchNumber = 1,
  totalBatches = 1,
): string {
  const slice = storyBible.characters.slice(startIndex, startIndex + batchSize);
  const safeSlice = slice.length > 0 ? slice : storyBible.characters.slice(0, batchSize);
  const globalNeedsMagenta = storyBible.characters.some(
    (char) => analyzeSmartChroma(char).effective === 'magenta',
  );
  const chromaChoice = globalNeedsMagenta ? 'magenta' : 'green';
  const chromaHex = globalNeedsMagenta ? '#FF00FF' : '#00FF00';
  const grid = computeBulkGridSpec(safeSlice.length);
  const basePrompt = buildBulkCastArtPrompt(
    {
      ...storyBible,
      characters: safeSlice,
    },
    chromaChoice,
  );

  if (totalBatches > 1) {
    return [
      `CAST CONTINUITY LOCK — BATCH ${batchNumber} OF ${totalBatches} (Characters ${startIndex + 1}–${startIndex + safeSlice.length}, ${grid.label} grid on ${chromaHex}):`,
      `Keep identical face proportions (2.2H chibi), thick #1F1A1A outlines, clothing colors, and ${chromaHex} chroma backdrop as Batch 1.`,
      ``,
      basePrompt,
    ].join('\n');
  }
  return basePrompt;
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
  const dur = Math.round(
    project.vo.masterDurationSec && project.vo.masterDurationSec > 1
      ? project.vo.masterDurationSec
      : project.storyboard.meta.duration || project.format.runtimeSec,
  );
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

export interface StagePlacementPlanSummary {
  shotCount: number;
  actorPlacements: number;
  speechBubbles: number;
  graphicAssets: number;
  propStickers: number;
  callouts: number;
  sfxCount: number;
  impactCount: number;
  shakeCount: number;
}

export interface StagePlanBatchOptions {
  startShotIndex?: number;
  shotCount?: number;
  batchNumber?: number;
  totalBatches?: number;
  lockScenePlanLayout?: boolean;
}

export interface StagePlanAlignmentReport {
  plannedShotCount: number;
  matchedBgCount: number;
  timingAligned: boolean;
  isBatchMerge: boolean;
  batchRange?: [number, number];
}

export interface ParsedStagePlacementPlan {
  directorNotes?: string;
  shots: StoryboardShot[];
  musicMood?: AudioMood;
  audioActs?: AudioAct[];
  sfx: SfxCue[];
  impacts: ImpactCue[];
  shakes: ShakeCue[];
  summary: StagePlacementPlanSummary;
  alignment?: StagePlanAlignmentReport;
}

const VALID_MOTIONS: MotionStyle[] = [
  'none',
  'breathe',
  'hop',
  'bounce',
  'float',
  'shiver',
  'leap',
  'walk_in_left',
  'walk_in_right',
  'sway',
];

const VALID_EMOTES: EmoteType[] = [
  'none',
  'sparkle',
  'anger',
  'sweat',
  'shock',
  'question',
  'heart',
];

const VALID_TRANSITIONS: TransitionType[] = [
  'cut',
  'whip_pan',
  'whip_left',
  'whip_right',
  'zoom_punch',
];

const VALID_PARALLAX: ParallaxType[] = [
  'none',
  'clouds',
  'embers',
  'dust',
  'sparkles',
  'sparks',
  'petals',
  'bubbles',
  'speedlines',
];

const VALID_ACTOR_TRANSITIONS: ActorTransitionType[] = [
  'fade',
  'fade_pop',
  'slide_left',
  'slide_right',
  'slide_up',
  'none',
];

const VALID_CAMERA_PRESETS: Record<
  CameraPreset,
  {
    zoom: [number, number];
    pan_x: [number, number];
    pan_y: [number, number];
    ease: 'linear' | 'ease_out' | 'ease_in_out';
  }
> = {
  static: { zoom: [1, 1], pan_x: [0, 0], pan_y: [0, 0], ease: 'linear' },
  zoom_in: { zoom: [1, 1.14], pan_x: [0, 0], pan_y: [0, 0], ease: 'linear' },
  zoom_out: { zoom: [1.16, 1], pan_x: [0, 0], pan_y: [0, 0], ease: 'ease_out' },
  dramatic_push: { zoom: [1, 1.24], pan_x: [0, 0], pan_y: [0, -25], ease: 'ease_in_out' },
  pan_right: { zoom: [1.12, 1.12], pan_x: [90, -90], pan_y: [0, 0], ease: 'ease_in_out' },
  pan_left: { zoom: [1.12, 1.12], pan_x: [-90, 90], pan_y: [0, 0], ease: 'ease_in_out' },
  ken_burns: { zoom: [1.02, 1.16], pan_x: [-60, 60], pan_y: [20, -25], ease: 'linear' },
  tilt_up: { zoom: [1.14, 1.14], pan_x: [0, 0], pan_y: [-45, 45], ease: 'ease_out' },
};

const VALID_BUBBLE_STYLES: SpeechBubbleOverlay['style'][] = [
  'speech',
  'thought',
  'shout',
  'whisper',
  'scroll',
  'narration',
];

const VALID_BUBBLE_TAILS: SpeechBubbleOverlay['tail'][] = [
  'bottom-left',
  'bottom-right',
  'left',
  'right',
  'none',
];

const VALID_BUBBLE_COLORS: SpeechBubbleOverlay['color'][] = [
  'white',
  'cream',
  'gold',
  'dark',
  'crimson',
  'sky',
];

const VALID_BADGE_COLORS: Array<'gold' | 'red' | 'cyan' | 'emerald'> = [
  'gold',
  'red',
  'cyan',
  'emerald',
];

const VALID_GRAPHIC_ANIMS: Array<'none' | 'pop' | 'float' | 'pulse' | 'shake' | 'spin'> = [
  'none',
  'pop',
  'float',
  'pulse',
  'shake',
  'spin',
];

const ALL_GRAPHIC_ASSETS = [...CALLOUT_GRAPHIC_ASSETS, ...COMIC_FX_ASSETS];
const VALID_SFX_TYPES = new Set<SfxType>(SFX_LIBRARY.map((s) => s.type));

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function computeTimedVoBeats(project: ChibiProject): {
  beats: Array<{ id: number; start: number; end: number; sceneTitle: string; text: string }>;
  totalDuration: number;
  isMasterAudioLocked: boolean;
} {
  const hasMasterDur = Boolean(project.vo.masterDurationSec && project.vo.masterDurationSec > 1);
  if (hasMasterDur) {
    const totalDuration = Number(project.vo.masterDurationSec!.toFixed(2));
    let cursor = Math.max(0, Number(project.vo.speechStartSec ?? 0) || 0);
    const beats = project.vo.segments.map((seg) => {
      const matchingChunks = project.storyboard.captions.filter((c) => c.seg_id === seg.id);
      if (
        matchingChunks.length > 0 &&
        matchingChunks[0].start >= cursor - 0.5 &&
        matchingChunks[matchingChunks.length - 1].end <= totalDuration + 0.5
      ) {
        const start = Number(Math.max(0, matchingChunks[0].start).toFixed(2));
        const end = Number(
          Math.min(
            totalDuration,
            Math.max(start + 0.3, matchingChunks[matchingChunks.length - 1].end),
          ).toFixed(2),
        );
        cursor = end;
        return {
          id: seg.id,
          start,
          end,
          sceneTitle: seg.sceneTitle,
          text: sanitizeSpokenNarration(seg.text),
        };
      }

      const start = Number(Math.min(cursor, Math.max(0, totalDuration - 0.3)).toFixed(2));
      const dur = Math.max(
        0.4,
        Number(seg.durationSec) || estimateSegmentDuration(seg.text, project.format.wpm),
      );
      const end = Number(Math.min(totalDuration, start + dur).toFixed(2));
      cursor = end;
      return {
        id: seg.id,
        start,
        end,
        sceneTitle: seg.sceneTitle,
        text: sanitizeSpokenNarration(seg.text),
      };
    });
    return { beats, totalDuration, isMasterAudioLocked: true };
  }

  let cursor = 0;
  const beats = project.vo.segments.map((seg) => {
    const start = Number(cursor.toFixed(2));
    const dur = Math.max(
      1.2,
      Number(seg.durationSec) || estimateSegmentDuration(seg.text, project.format.wpm),
    );
    const end = Number((start + dur).toFixed(2));
    cursor = end + Math.max(0.1, Number(seg.gap_after) || 0.35);
    return {
      id: seg.id,
      start,
      end,
      sceneTitle: seg.sceneTitle,
      text: sanitizeSpokenNarration(seg.text),
    };
  });
  const totalDuration = Number(
    Math.max(project.storyboard.meta.duration || 0, cursor, 12).toFixed(2),
  );
  return { beats, totalDuration, isMasterAudioLocked: false };
}

/**
 * Extracts the exact spoken narration words falling inside [start, end] from aligned captions
 * (or proportional VO beat fallback) so Step 7 AI Stage Plan aligns SFX & bubbles to what is actually spoken.
 */
export function getSpokenTextForWindow(
  project: ChibiProject,
  start: number,
  end: number,
  isFinalWindow = false,
): string {
  const words: string[] = [];
  for (const chunk of project.storyboard.captions) {
    if (chunk.words && chunk.words.length > 0) {
      for (const w of chunk.words) {
        const mid = (w.start + w.end) * 0.5;
        if (mid >= start && (isFinalWindow ? mid <= end + 0.2 : mid < end)) {
          words.push(w.w);
        }
      }
    } else {
      const mid = (chunk.start + chunk.end) * 0.5;
      if (mid >= start && (isFinalWindow ? mid <= end + 0.2 : mid < end)) {
        words.push(chunk.text);
      }
    }
  }

  const fromCaptions = words.join(' ').replace(/\s+/g, ' ').trim();
  if (fromCaptions) {
    return fromCaptions.slice(0, 220);
  }

  const { beats } = computeTimedVoBeats(project);
  const fallbackWords: string[] = [];
  for (const b of beats) {
    const overlapStart = Math.max(b.start, start);
    const overlapEnd = Math.min(b.end, end);
    if (overlapEnd - overlapStart <= 0.05) continue;
    const tokens = b.text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const span = Math.max(0.2, b.end - b.start);
    const i0 = Math.max(0, Math.floor(((overlapStart - b.start) / span) * tokens.length));
    const i1 = Math.min(
      tokens.length,
      Math.max(i0 + 1, Math.ceil(((overlapEnd - b.start) / span) * tokens.length)),
    );
    fallbackWords.push(...tokens.slice(i0, i1));
  }
  return fallbackWords.join(' ').replace(/\s+/g, ' ').trim().slice(0, 220);
}

/**
 * Step 7 AI Stage Director & Asset Placement Prompt:
 * Gives Gemini the locked 1920x1080 frame rules, locked Step 4 Scene Plan shot skeleton,
 * locked Step 3 spoken VO lines per shot, locked Step 5 Scenes, locked Step 6 Cast IDs,
 * and built-in Studio Assets so Gemini choreographs directly inside the planned scenes.
 */
export function buildStagePlacementPlanPrompt(
  project: ChibiProject,
  options?: StagePlanBatchOptions,
): string {
  const { beats, totalDuration, isMasterAudioLocked } = computeTimedVoBeats(project);
  const allPlannedShots = project.storyboard.shots;
  const hasBatchSlice =
    options?.startShotIndex !== undefined &&
    options?.shotCount !== undefined &&
    allPlannedShots.length > 0;
  const startIdx = hasBatchSlice
    ? Math.max(0, Math.min(allPlannedShots.length - 1, options!.startShotIndex!))
    : 0;
  const targetShots = hasBatchSlice
    ? allPlannedShots.slice(startIdx, startIdx + Math.max(1, options!.shotCount!))
    : allPlannedShots;
  const isBatchMode = targetShots.length > 0 && targetShots.length < allPlannedShots.length;
  const windowStart = targetShots[0]?.start ?? 0;
  const windowEnd = targetShots[targetShots.length - 1]?.end ?? totalDuration;

  const aspectHint =
    project.format.aspectRatio === '9:16'
      ? '9:16 vertical crop — keep primary hero/action inside center safe band x=680..1240'
      : project.format.aspectRatio === 'dual'
        ? '16:9 + 9:16 Dual Export — frame hero action near x=680..1240 when possible, side props at x=300..1620'
        : '16:9 widescreen — full horizontal stage x=240..1680 available';

  const usedBgIds = new Set(targetShots.map((s) => s.bg));
  const locCatalogRows: string[] = [];
  const otherLocIds: string[] = [];

  for (const loc of project.storyBible.locations) {
    if (!isBatchMode || usedBgIds.has(loc.id)) {
      locCatalogRows.push(
        `- "${loc.id}" | ${loc.name} [${loc.lighting}] — ${loc.architecture_and_landmarks}`,
      );
    } else {
      otherLocIds.push(loc.id);
    }
  }
  const fallbackSetIds = Object.keys(project.sets).filter(
    (id) => !project.storyBible.locations.some((l) => l.id === id),
  );
  fallbackSetIds.forEach((id) => {
    const st = project.sets[id];
    if (!isBatchMode || usedBgIds.has(id)) {
      locCatalogRows.push(`- "${id}" | ${st.name} [${st.lighting}]`);
    } else {
      otherLocIds.push(id);
    }
  });
  if (isBatchMode && otherLocIds.length > 0) {
    locCatalogRows.push(
      `- (Other episode scenes outside this batch: ${otherLocIds.slice(0, 12).join(', ')}${
        otherLocIds.length > 12 ? ` +${otherLocIds.length - 12} more` : ''
      })`,
    );
  }

  const castCatalog = project.storyBible.characters.map((c) => {
    const expr = [c.expression, c.emotion, c.action_pose].filter(Boolean).join(' · ');
    return `- "${c.id}" | ${c.name}${c.base_character ? ` (variant of ${c.base_character})` : ''}${expr ? ` — ${expr}` : ''}`;
  });
  const extraSpriteIds = Object.keys(project.sprites).filter(
    (id) => !project.storyBible.characters.some((c) => c.id === id),
  );
  extraSpriteIds.forEach((id) => {
    castCatalog.push(`- "${id}" | ${project.sprites[id].label}`);
  });

  const calloutList = CALLOUT_GRAPHIC_ASSETS.map((a) => `${a.id} (${a.label})`).join(', ');
  const comicFxList = COMIC_FX_ASSETS.map((a) => `${a.id} (${a.label})`).join(', ');
  const bubbleStyles = SPEECH_BUBBLE_TEMPLATES.map((b) => b.id).join(' | ');
  const sfxList = SFX_LIBRARY.map((s) => s.type).join(', ');

  const section5Title =
    targetShots.length > 0
      ? `5. LOCKED STEP 4 SCENE PLAN SHOT SKELETON & MATCHED STEP 3 VOICEOVER:`
      : `5. TIMED NARRATION BEATS (align shot start/end & SFX timings to these beats):`;

  const section5Lines =
    targetShots.length > 0
      ? targetShots.map((shot, localIdx) => {
          const globalNum = startIdx + localIdx + 1;
          const sceneName =
            project.storyBible.locations.find((l) => l.id === shot.bg)?.name ||
            project.sets[shot.bg]?.name ||
            shot.bg;
          const plannedActors =
            shot.actors.map((a) => a.id).join(', ') ||
            project.storyBible.characters[0]?.id ||
            'hero';
          const spoken = getSpokenTextForWindow(
            project,
            shot.start,
            shot.end,
            startIdx + localIdx === allPlannedShots.length - 1,
          );
          return `- Shot ${globalNum} [${shot.start.toFixed(2)}s–${shot.end.toFixed(2)}s] | LOCKED bg: "${shot.bg}" (${sceneName}) | planned_actors: [${plannedActors}] | tag: "${shot.location_tag || sceneName}"${
            shot.notes ? ` | scene_note: "${shot.notes}"` : ''
          }${spoken ? ` | VO spoken: "${spoken}"` : ''}`;
        })
      : beats.length > 0
        ? beats.map(
            (b) =>
              `- Beat ${b.id} [${b.start.toFixed(1)}s–${b.end.toFixed(1)}s] ${b.sceneTitle}: "${b.text}"`,
          )
        : [
            `- Beat 1 [0.0s–${totalDuration.toFixed(1)}s] Episode Opening: "${project.storyBible.story_title}"`,
          ];

  const firstTargetShot = targetShots[0];
  const exampleStart = firstTargetShot ? Number(firstTargetShot.start.toFixed(2)) : 0.0;
  const exampleEnd = firstTargetShot
    ? Number(firstTargetShot.end.toFixed(2))
    : Math.min(3.5, totalDuration);
  const exampleBg =
    firstTargetShot?.bg ||
    project.storyBible.locations[0]?.id ||
    Object.keys(project.sets)[0] ||
    'main_stage';
  const exampleActor =
    firstTargetShot?.actors[0]?.id ||
    project.storyBible.characters[0]?.id ||
    Object.keys(project.sprites)[0] ||
    'hero';
  const exampleSfxT = Number((exampleStart + Math.min(1.2, Math.max(0.3, (exampleEnd - exampleStart) * 0.4))).toFixed(2));
  const exampleHitT = Number((exampleStart + Math.min(2.2, Math.max(0.5, (exampleEnd - exampleStart) * 0.7))).toFixed(2));

  const headerTitle = isBatchMode
    ? `AvEsLuTion Studio — Step 7: AI Stage Director & Visual Placement Plan — Batch ${
        options?.batchNumber ?? Math.floor(startIdx / Math.max(1, targetShots.length)) + 1
      } of ${options?.totalBatches ?? Math.ceil(allPlannedShots.length / Math.max(1, targetShots.length))} (Shots ${
        startIdx + 1
      }–${startIdx + targetShots.length} of ${allPlannedShots.length})`
    : `AvEsLuTion Studio — Step 7: AI Stage Director & Visual Placement Plan (Aligned 1-to-1 with Step 4 Scene Plan)`;

  const includeMusicFields = !isBatchMode || startIdx === 0;
  const jsonLines: string[] = [
    `6. REQUIRED OUTPUT — RETURN ONLY VALID JSON (NO MARKDOWN PROSE OUTSIDE JSON):`,
    `{`,
    `  "director_notes": "Brief 1-2 sentence staging concept explaining sizes, callout timing, and comedic/dramatic contrast.",`,
  ];
  if (includeMusicFields) {
    jsonLines.push(
      `  "music_mood": "${project.storyboard.meta.music_mood}",`,
      `  "music_acts": [`,
      `    { "start": 0, "end": ${(totalDuration * 0.45).toFixed(1)}, "mood": "playful_origin" },`,
      `    { "start": ${(totalDuration * 0.45).toFixed(1)}, "end": ${totalDuration.toFixed(1)}, "mood": "epic_battle" }`,
      `  ],`,
    );
  }
  jsonLines.push(
    `  "shots": [`,
    `    {`,
    `      "shot_number": ${startIdx + 1},`,
    `      "start": ${exampleStart},`,
    `      "end": ${exampleEnd},`,
    `      "bg": "${exampleBg}",`,
    `      "location_tag": "SHORT PLACE / YEAR TAG",`,
    `      "transition": "cut",`,
    `      "fg_parallax": "sparkles",`,
    `      "camera": { "preset": "dramatic_push" },`,
    `      "actors": [`,
    `        { "id": "${exampleActor}", "x": 640, "y": 935, "height": 610, "flip_x": false, "motion": "hop", "emote": "sparkle", "glow": 0.6, "lipsync": true, "enter_transition": "fade_pop", "exit_transition": "fade", "fade_in": 0.35, "fade_out": 0.35 }`,
    `      ],`,
    `      "overlays": [`,
    `        { "type": "callout", "main": "2-4 WORD HOOK", "x": 960, "y": 175, "color": "gold" },`,
    `        { "type": "speech_bubble", "text": "WAIT—WHAT?!", "x": 980, "y": 330, "style": "shout", "tail": "bottom-left", "color": "gold", "scale": 1.0, "animation": "pop" },`,
    `        { "type": "graphic_asset", "assetId": "fx_shock_lines", "x": 790, "y": 390, "size": 160, "animation": "shake" },`,
    `        { "type": "prop_sticker", "propId": "imperial_crown", "icon": "👑", "badge": "diecut", "x": 450, "y": 540, "size": 120, "rotation": -10, "animation": "float" }`,
    `      ]`,
    `    }`,
    `  ],`,
    `  "sfx": [`,
    `    { "t": ${exampleSfxT}, "type": "pop", "gain": 0.7 }`,
    `  ],`,
    `  "impacts": [`,
    `    { "t": ${exampleHitT}, "style": "flash" }`,
    `  ],`,
    `  "shakes": [`,
    `    { "t": ${exampleHitT}, "frames": 8, "amp": 14 }`,
    `  ]`,
    `}`,
  );

  const directorRules =
    targetShots.length > 0
      ? [
          `Strict Director Alignment Rules (DO NOT BREAK SCENE PLAN ALIGNMENT):`,
          `- Return EXACTLY ${targetShots.length} shot(s) matching Shots ${startIdx + 1}–${
            startIdx + targetShots.length
          } from Section 5 IN EXACT ORDER (${windowStart.toFixed(2)}s through ${windowEnd.toFixed(
            2,
          )}s).`,
          `- Preserve every shot's exact "shot_number", "start", "end", and LOCKED "bg" scene ID from Section 5. NEVER merge, drop, skip, or invent extra shots, and NEVER replace a planned "bg" with another scene.`,
          `- Start from each shot's "planned_actors" and optionally swap to a better expression/action variant from Section 3 or add a reacting 2nd/3rd actor (1–3 actors/shot). Set "fade_in": 0 and "enter_transition": "none" if the SAME character stays standing from the immediately previous shot so they never blink.`,
          `- Keep ~3s shots clean and readable: at most 1 short speech bubble + 1–2 Comic FX / Callout PNGs / props on peak beats (leave calmer beats clean without clutter).`,
          `- Place "sfx", "impacts", and "shakes" at exact timestamps inside [${windowStart.toFixed(
            2,
          )}s..${windowEnd.toFixed(2)}s] synced to key spoken words and Callout PNGs (callout_pow, callout_boom, callout_plot_twist, callout_betrayal, callout_gasps).`,
        ]
      : [
          `Director Pacing Rules:`,
          `- Produce 6 to ${Math.max(8, beats.length + 2)} well-paced shots covering 0.0s through ${totalDuration.toFixed(1)}s with contiguous start/end times.`,
          `- Keep each shot clean and readable: 1–3 actors, at most 1 speech bubble + 1–2 Comic FX / Callout PNGs / props per shot. Never overcrowd.`,
          `- Use expression variants from Section 3 (e.g. rage/shocked/laughing) whenever tone shifts, vary character height (560–680 for hero close-ups vs 440–540 for wider two-shots), and pair "graphic_asset" callouts (callout_pow, callout_boom, callout_plot_twist, callout_betrayal, callout_gasps) with matching "sfx" & "shakes" timestamps.`,
        ];

  return [
    headerTitle,
    `=====================================================================`,
    `Episode: "${project.storyBible.story_title}" (${totalDuration.toFixed(1)}s total${
      isMasterAudioLocked && project.vo.masterAudioFileName
        ? ` · Locked Step 3 VO: "${project.vo.masterAudioFileName}"`
        : ''
    })`,
    `Locked Frame Coordinate System: 1920×1080 virtual canvas (${aspectHint}).`,
    `Note: Step 3 (Voiceover), Step 4 (Scene Plan), Step 5 (Background Scenes), and Step 6 (Cast Sprites) are ALREADY LOCKED. Your job is to choreograph character variants, screen positions (x, y), sizes (height px), facing (flip_x), motion, emotes, speech bubbles, Callout PNGs, Comic FX, props, camera moves, and SFX directly INSIDE the locked shot skeleton in Section 5.`,
    ``,
    `1. STAGE COORDINATE & SIZING RULES (1920×1080):`,
    `- Actor horizontal x: 260 (far left) | 600 (left-center) | 960 (dead center) | 1320 (right-center) | 1660 (far right).`,
    `- Actor ground baseline y (feet anchor): 860 to 970 (or ~760–880 when elevated/floating).`,
    `- Actor visual height (px): Hero close-up = 620–720, Standard lead = 520–620, Supporting/midground = 400–520, Small/background cameo = 320–400.`,
    `- 2-CHARACTER MUTUAL EYE-LINE RULE (MANDATORY): Whenever a shot has exactly 2 actors, the LEFT actor (smaller x) MUST face RIGHT toward the right actor, and the RIGHT actor (larger x) MUST face LEFT toward the left actor (compute flip_x relative to each sprite's naturalFacing; default naturalFacing = 1 means artwork faces right, so left actor uses flip_x: false and right actor uses flip_x: true; never turn 2 characters' backs to each other unless you explicitly set "lockFacing": true for dramatic back-turned betrayal).`,
    `- Keep y=940..1055 CLEAR of overlays (bottom karaoke caption safe zone). Place Speech Bubbles & Comic FX around y=180..540 near the speaker.`,
    ``,
    `2. LOCKED BACKGROUND SCENE IDs ("bg" — use ONLY the locked ID assigned to each shot):`,
    ...locCatalogRows,
    ``,
    `3. LOCKED CAST SPRITE IDs ("actors[].id" — swap expression/action variants across shots):`,
    ...castCatalog,
    ``,
    `4. BUILT-IN STUDIO ASSETS AVAILABLE FOR OVERLAYS & MOTION:`,
    `- Graphic Callout PNGs ("type": "graphic_asset"): ${calloutList}`,
    `- Comic FX SVG Icons ("type": "graphic_asset"): ${comicFxList}`,
    `- Speech Bubbles ("type": "speech_bubble"): style = ${bubbleStyles} | tail = bottom-left | bottom-right | left | right | none | color = white | gold | dark | crimson | cream | sky | animation = pop | float | shake | none`,
    `- Hand-Inked Vector Prop Stickers ("type": "prop_sticker"): use propId from [${STAGE_VECTOR_PROP_META.map((p) => p.id).join(', ')}] + badge = diecut | comic | glow | clean (size 90–160, animation: none|float|pulse|spin|shake)`,
    `- Top Banner Callout ("type": "callout"): punchy 2–4 word documentary stamp at y=160–220 (color: gold|red|cyan|emerald)`,
    `- Actor Motion ("motion"): ${VALID_MOTIONS.join(' | ')}`,
    `- Actor Enter / Exit Transition ("enter_transition" / "exit_transition"): ${VALID_ACTOR_TRANSITIONS.join(' | ')} with "fade_in" / "fade_out" in seconds (default 0.35s; set "fade_in": 0 if the SAME character stays standing across consecutive shots so they never blink!)`,
    `- Actor Emote ("emote"): ${VALID_EMOTES.join(' | ')}`,
    `- Camera Preset ("camera.preset"): ${Object.keys(VALID_CAMERA_PRESETS).join(' | ')}`,
    `- Transition ("transition"): ${VALID_TRANSITIONS.join(' | ')}`,
    `- Foreground Parallax ("fg_parallax"): ${VALID_PARALLAX.join(' | ')}`,
    `- Sound Effects ("sfx[].type"): ${sfxList}`,
    `- Music Moods ("music_mood" / "music_acts[].mood"): ${VALID_MOODS.join(' | ')}`,
    ``,
    section5Title,
    ...section5Lines,
    ``,
    ...jsonLines,
    ``,
    ...directorRules,
  ].join('\n');
}

function resolveGraphicAssetItem(rawId: unknown, rawLabel?: unknown) {
  const key = String(rawId || rawLabel || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!key) return undefined;
  return (
    ALL_GRAPHIC_ASSETS.find((a) => a.id === key) ||
    ALL_GRAPHIC_ASSETS.find(
      (a) =>
        a.label.toLowerCase().replace(/[^a-z0-9]+/g, '_') === key ||
        a.id.includes(key) ||
        key.includes(a.id.replace(/^(callout_|fx_)/, '')),
    )
  );
}

/**
 * Parses Gemini's Step 7 AI Stage Placement Plan JSON and validates all scene IDs,
 * cast IDs, Studio Graphic Assets, Speech Bubbles, Props, Camera Presets, and SFX cues.
 * When `lockScenePlanLayout` or batch options are provided, locks shots 1-to-1 to the
 * Step 4 Scene Plan's exact timings and background scenes (and merges batch slices safely).
 */
export function parseStagePlacementPlanResponse(
  rawText: string,
  project: ChibiProject,
  options?: StagePlanBatchOptions,
): ParsedStagePlacementPlan {
  const raw = extractJsonFromBridgeReply(rawText) as Record<string, unknown>;
  const root =
    raw && typeof raw === 'object' && 'storyboard' in raw && raw.storyboard && typeof raw.storyboard === 'object'
      ? (raw.storyboard as Record<string, unknown>)
      : raw;

  const rawShots = Array.isArray(root?.shots) ? root.shots : [];
  if (rawShots.length === 0) {
    throw new Error('Stage Plan JSON must include a non-empty "shots" array.');
  }

  const locIds = Array.from(
    new Set([
      ...project.storyBible.locations.map((l) => l.id),
      ...Object.keys(project.sets),
    ]),
  );
  const locLowerMap = new Map(locIds.map((id) => [id.toLowerCase(), id]));
  const fallbackBg = locIds[0] || 'main_stage';

  const charIds = Array.from(
    new Set([
      ...project.storyBible.characters.map((c) => c.id),
      ...Object.keys(project.sprites),
    ]),
  );
  const charLowerMap = new Map(charIds.map((id) => [id.toLowerCase(), id]));
  const fallbackChar = charIds[0] || 'hero';

  const resolveBg = (candidate: unknown, shotIdx: number): string => {
    const s = String(candidate || '').trim();
    if (s && locIds.includes(s)) return s;
    const lc = s.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (locLowerMap.has(lc)) return locLowerMap.get(lc)!;
    return locIds[shotIdx % Math.max(1, locIds.length)] || fallbackBg;
  };

  const resolveActorId = (candidate: unknown): string => {
    const s = String(candidate || '').trim();
    if (s && charIds.includes(s)) return s;
    const lc = s.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (charLowerMap.has(lc)) return charLowerMap.get(lc)!;
    const baseMatch = project.storyBible.characters.find(
      (c) =>
        c.name.toLowerCase() === s.toLowerCase() ||
        (c.base_character && c.base_character.toLowerCase() === s.toLowerCase()),
    );
    return baseMatch?.id || fallbackChar;
  };

  const { totalDuration } = computeTimedVoBeats(project);
  const plannedShots = project.storyboard.shots;
  const isBatchMode =
    options?.startShotIndex !== undefined &&
    options?.shotCount !== undefined &&
    plannedShots.length > 0;
  const lockLayout = Boolean((options?.lockScenePlanLayout || isBatchMode) && plannedShots.length > 0);

  let actorPlacements = 0;
  let speechBubbles = 0;
  let graphicAssets = 0;
  let propStickers = 0;
  let callouts = 0;

  const parseSingleShot = (
    sh: any,
    idx: number,
    start: number,
    end: number,
    lockedBg?: string,
    plannedRef?: StoryboardShot,
  ): StoryboardShot => {
    const bg = lockedBg || resolveBg(sh?.bg ?? sh?.location ?? sh?.scene ?? plannedRef?.bg, idx);
    const locObj = project.storyBible.locations.find((l) => l.id === bg);

    // Actors
    const fallbackActors =
      plannedRef && plannedRef.actors.length > 0
        ? plannedRef.actors.map((a) => a.id)
        : [fallbackChar];
    const rawActors = Array.isArray(sh?.actors) && sh.actors.length > 0 ? sh.actors : fallbackActors;
    const actors: StageActor[] = (rawActors.length > 0 ? rawActors : [fallbackChar])
      .slice(0, 4)
      .map((a: any, aIdx: number, arr: any[]) => {
        const isObj = a && typeof a === 'object';
        const defaultX =
          arr.length === 1
            ? 960
            : arr.length === 2
              ? aIdx === 0
                ? 620
                : 1300
              : 440 + aIdx * 520;
        const motionCandidate = (isObj ? a.motion : sh?.motion) as MotionStyle;
        const emoteCandidate = (isObj ? a.emote : sh?.emote) as EmoteType;
        const enterTrans = (isObj ? a.enter_transition : sh?.enter_transition) as ActorTransitionType;
        const exitTrans = (isObj ? a.exit_transition : sh?.exit_transition) as ActorTransitionType;

        return {
          id: resolveActorId(isObj ? a.id ?? a.character : a),
          x: Math.round(clampNum(isObj ? a.x : defaultX, 80, 1840, defaultX)),
          y: Math.round(clampNum(isObj ? a.y : 935, 300, 1060, 935)),
          height: Math.round(
            clampNum(
              isObj ? (a.height ?? a.size) : arr.length === 1 ? 610 : 540,
              250,
              800,
              arr.length === 1 ? 610 : 540,
            ),
          ),
          flip_x: isObj ? Boolean(a.flip_x ?? a.flipX) : aIdx === 1,
          lockFacing: isObj && (a.lockFacing === true || a.lock_facing === true) ? true : undefined,
          motion: VALID_MOTIONS.includes(motionCandidate) ? motionCandidate : 'breathe',
          emote: VALID_EMOTES.includes(emoteCandidate) ? emoteCandidate : 'none',
          glow: Number(
            clampNum(isObj ? a.glow : aIdx === 0 ? 0.5 : 0.25, 0, 1, aIdx === 0 ? 0.5 : 0.25).toFixed(2),
          ),
          lipsync: isObj && a.lipsync !== undefined ? Boolean(a.lipsync) : aIdx === 0,
          rotation:
            isObj && a.rotation !== undefined
              ? Math.round(clampNum(a.rotation, -45, 45, 0))
              : undefined,
          opacity:
            isObj && a.opacity !== undefined
              ? Number(clampNum(a.opacity, 0.1, 1, 1).toFixed(2))
              : undefined,
          enter_transition: VALID_ACTOR_TRANSITIONS.includes(enterTrans) ? enterTrans : 'fade',
          exit_transition: VALID_ACTOR_TRANSITIONS.includes(exitTrans) ? exitTrans : 'fade',
          fade_in: Number(clampNum(isObj ? a.fade_in : 0.35, 0, 1.5, 0.35).toFixed(2)),
          fade_out: Number(clampNum(isObj ? a.fade_out : 0.35, 0, 1.5, 0.35).toFixed(2)),
          enter_delay:
            isObj && a.enter_delay !== undefined
              ? Number(clampNum(a.enter_delay, 0, 2.0, 0).toFixed(2))
              : undefined,
        };
      });
    // Enforce 2-character mutual eye-line rule relative to each sprite's naturalFacing
    if (actors.length === 2) {
      const leftIdx = actors[0].x <= actors[1].x ? 0 : 1;
      const rightIdx = leftIdx === 0 ? 1 : 0;
      if (!actors[leftIdx].lockFacing) {
        const nat = project.sprites[actors[leftIdx].id]?.naturalFacing === -1 ? -1 : 1;
        actors[leftIdx].flip_x = 1 * nat === -1;
      }
      if (!actors[rightIdx].lockFacing) {
        const nat = project.sprites[actors[rightIdx].id]?.naturalFacing === -1 ? -1 : 1;
        actors[rightIdx].flip_x = -1 * nat === -1;
      }
    }
    actorPlacements += actors.length;

    // Camera (accepts either { preset: "..." } object or shorthand string preset)
    const camRaw =
      typeof sh?.camera === 'string'
        ? { preset: sh.camera }
        : sh?.camera && typeof sh.camera === 'object'
          ? sh.camera
          : {};
    const presetKey = String(camRaw.preset || plannedRef?.camera?.preset || '')
      .trim()
      .toLowerCase() as CameraPreset;
    const presetSpec = VALID_CAMERA_PRESETS[presetKey] || VALID_CAMERA_PRESETS.zoom_in;
    const zoomArr: [number, number] =
      Array.isArray(camRaw.zoom) && camRaw.zoom.length >= 2
        ? [clampNum(camRaw.zoom[0], 0.75, 1.8, 1), clampNum(camRaw.zoom[1], 0.75, 1.8, 1.1)]
        : [...presetSpec.zoom];
    const panXArr: [number, number] =
      Array.isArray(camRaw.pan_x) && camRaw.pan_x.length >= 2
        ? [clampNum(camRaw.pan_x[0], -220, 220, 0), clampNum(camRaw.pan_x[1], -220, 220, 0)]
        : [...presetSpec.pan_x];
    const panYArr: [number, number] =
      Array.isArray(camRaw.pan_y) && camRaw.pan_y.length >= 2
        ? [clampNum(camRaw.pan_y[0], -160, 160, 0), clampNum(camRaw.pan_y[1], -160, 160, 0)]
        : [...presetSpec.pan_y];

    const camera: StoryboardShot['camera'] = {
      zoom: zoomArr,
      pan_x: panXArr,
      pan_y: panYArr,
      ease:
        camRaw.ease === 'ease_out' || camRaw.ease === 'ease_in_out' || camRaw.ease === 'linear'
          ? camRaw.ease
          : presetSpec.ease,
      preset: presetKey in VALID_CAMERA_PRESETS ? presetKey : 'zoom_in',
    };

    // Overlays
    const overlays: ShotOverlay[] = [];
    const rawOverlays = Array.isArray(sh?.overlays) ? sh.overlays : [];
    for (const ov of rawOverlays) {
      if (!ov || typeof ov !== 'object') continue;
      const ovType = String(ov.type || ov.kind || '').toLowerCase();

      if (ovType === 'speech_bubble' || ovType === 'bubble') {
        const text = String(ov.text || ov.main || '').trim();
        if (!text) continue;
        const rawStyle = String(ov.style || ov.bubbleStyle || '').toLowerCase();
        const normalizedStyle =
          rawStyle === 'burst' || rawStyle === 'spiky'
            ? 'shout'
            : rawStyle === 'classic'
              ? 'speech'
              : rawStyle;
        const rawColor = String(ov.color || ov.bubblePalette || '').toLowerCase();
        const normalizedColor =
          rawColor === 'paper' || rawColor === 'parchment'
            ? 'cream'
            : rawColor === 'midnight'
              ? 'dark'
              : rawColor === 'cyan' || rawColor === 'teal' || rawColor === 'blue'
                ? 'sky'
                : rawColor;
        const rawAnim = String(ov.animation || '').trim().toLowerCase();
        const bubbleAnim: SpeechBubbleOverlay['animation'] =
          rawAnim === 'none' || rawAnim === 'pop' || rawAnim === 'float' || rawAnim === 'shake'
            ? rawAnim
            : 'pop';
        const bubble: SpeechBubbleOverlay = {
          type: 'speech_bubble',
          text: text.slice(0, 120),
          x: Math.round(clampNum(ov.x, 140, 1780, 960)),
          y: Math.round(clampNum(ov.y, 110, 760, 320)),
          style: VALID_BUBBLE_STYLES.includes(normalizedStyle as SpeechBubbleOverlay['style'])
            ? (normalizedStyle as SpeechBubbleOverlay['style'])
            : 'speech',
          tail: VALID_BUBBLE_TAILS.includes(ov.tail) ? ov.tail : 'bottom-left',
          color: VALID_BUBBLE_COLORS.includes(normalizedColor as SpeechBubbleOverlay['color'])
            ? (normalizedColor as SpeechBubbleOverlay['color'])
            : 'white',
          scale: Number(clampNum(ov.scale, 0.6, 1.8, 1).toFixed(2)),
          rotation:
            ov.rotation !== undefined
              ? Math.round(clampNum(ov.rotation, -30, 30, 0))
              : undefined,
          animation: bubbleAnim,
          speakerId: ov.speakerId ? resolveActorId(ov.speakerId) : undefined,
          at:
            ov.at !== undefined
              ? Number(clampNum(ov.at, 0, Math.max(0.5, end - start), 0).toFixed(2))
              : undefined,
        };
        overlays.push(bubble);
        speechBubbles++;
        continue;
      }

      if (ovType === 'graphic_asset' || ovType === 'comic_fx' || ovType === 'callout_graphic') {
        const asset = resolveGraphicAssetItem(ov.assetId ?? ov.id, ov.label);
        if (!asset) continue;
        const graphic: GraphicAssetOverlay = {
          type: 'graphic_asset',
          assetId: asset.id,
          src: asset.src,
          label: String(ov.label || asset.label),
          category: asset.category,
          x: Math.round(clampNum(ov.x, 120, 1800, 960)),
          y: Math.round(clampNum(ov.y, 110, 820, asset.category === 'callout' ? 280 : 410)),
          size: Math.round(clampNum(ov.size, 64, 640, asset.defaultSize)),
          rotation:
            ov.rotation !== undefined ? Math.round(clampNum(ov.rotation, -45, 45, 0)) : undefined,
          flip_x: Boolean(ov.flip_x ?? ov.flipX),
          animation: VALID_GRAPHIC_ANIMS.includes(ov.animation) ? ov.animation : asset.defaultAnim,
          at:
            ov.at !== undefined
              ? Number(clampNum(ov.at, 0, Math.max(0.5, end - start), 0).toFixed(2))
              : undefined,
        };
        overlays.push(graphic);
        graphicAssets++;
        continue;
      }

      if (ovType === 'prop_sticker' || ovType === 'prop' || ovType === 'sticker') {
        const resolvedProp = resolveVectorPropMeta(ov.propId, ov.icon ?? ov.emoji, ov.label);
        const propId = resolvedProp?.id;
        const icon = String(ov.icon || ov.emoji || resolvedProp?.emojiFallback || '').trim();
        if (!icon && !propId) continue;
        const sticker: PropStickerOverlay = {
          type: 'prop_sticker',
          icon: (icon || resolvedProp?.emojiFallback || '✨').slice(0, 8),
          propId,
          badge: normalizePropStickerBadge(ov.badge, Boolean(propId)),
          label: ov.label ? String(ov.label).slice(0, 28) : undefined,
          x: Math.round(clampNum(ov.x, 100, 1820, 480)),
          y: Math.round(clampNum(ov.y, 110, 860, 520)),
          size: Math.round(clampNum(ov.size, 48, 300, 120)),
          rotation:
            ov.rotation !== undefined ? Math.round(clampNum(ov.rotation, -180, 180, 0)) : undefined,
          flip_x: Boolean(ov.flip_x ?? ov.flipX),
          animation:
            ov.animation === 'none' ||
            ov.animation === 'float' ||
            ov.animation === 'pulse' ||
            ov.animation === 'spin' ||
            ov.animation === 'shake'
              ? ov.animation
              : resolvedProp?.defaultAnim || 'float',
          at:
            ov.at !== undefined
              ? Number(clampNum(ov.at, 0, Math.max(0.5, end - start), 0).toFixed(2))
              : undefined,
        };
        overlays.push(sticker);
        propStickers++;
        continue;
      }

      if (ovType === 'callout') {
        const main = String(ov.main || ov.text || '').trim();
        if (!main) continue;
        overlays.push({
          type: 'callout',
          x: Math.round(clampNum(ov.x, 200, 1720, 960)),
          y: Math.round(clampNum(ov.y, 100, 760, 185)),
          color: VALID_BADGE_COLORS.includes(ov.color) ? ov.color : 'gold',
          main: main.toUpperCase().slice(0, 42),
          sub: ov.sub ? String(ov.sub).slice(0, 56) : undefined,
        });
        callouts++;
        continue;
      }

      if (ovType === 'sfx_burst') {
        const text = String(ov.text || ov.main || '').trim();
        if (!text) continue;
        overlays.push({
          type: 'sfx_burst',
          text: text.toUpperCase().slice(0, 24),
          x: Math.round(clampNum(ov.x, 140, 1780, 1260)),
          y: Math.round(clampNum(ov.y, 120, 760, 280)),
          color: VALID_BADGE_COLORS.includes(ov.color) ? ov.color : 'gold',
        });
        callouts++;
        continue;
      }

      if (ovType === 'corkboard_pin' && ov.note) {
        overlays.push({ type: 'corkboard_pin', note: String(ov.note) });
      }
    }

    // Legacy shorthand string `shot.callout`
    if (typeof sh?.callout === 'string' && sh.callout.trim()) {
      const hasCalloutAlready = overlays.some((o) => o.type === 'callout');
      if (!hasCalloutAlready) {
        overlays.push({
          type: 'callout',
          x: 960,
          y: 185,
          color: 'gold',
          main: sh.callout.trim().toUpperCase().slice(0, 42),
        });
        callouts++;
      }
    }

    const noteStr = String(sh?.scene_note || sh?.notes || plannedRef?.notes || '').trim();
    return {
      start,
      end,
      bg,
      camera,
      transition: VALID_TRANSITIONS.includes(sh?.transition)
        ? sh.transition
        : idx === 0
          ? 'cut'
          : 'whip_pan',
      fg_parallax: VALID_PARALLAX.includes(sh?.fg_parallax) ? sh.fg_parallax : 'sparkles',
      location_tag: String(
        sh?.location_tag || plannedRef?.location_tag || locObj?.name || '',
      )
        .toUpperCase()
        .slice(0, 32),
      ...(noteStr ? { notes: noteStr } : {}),
      actors,
      overlays,
    };
  };

  let shots: StoryboardShot[];
  let alignment: StagePlanAlignmentReport | undefined;
  let batchWindowRange: [number, number] | null = null;

  if (lockLayout) {
    const startIdx = isBatchMode
      ? Math.max(0, Math.min(plannedShots.length - 1, options!.startShotIndex!))
      : 0;
    const sliceCount = isBatchMode
      ? Math.max(1, Math.min(options!.shotCount!, plannedShots.length - startIdx))
      : plannedShots.length;
    const targetPlannedSlice = plannedShots.slice(startIdx, startIdx + sliceCount);

    const slotMap = new Map<number, any>();
    const unmatched: any[] = [];
    for (const sh of rawShots) {
      const num = Number((sh as any)?.shot_number);
      if (
        Number.isInteger(num) &&
        num >= startIdx + 1 &&
        num <= startIdx + targetPlannedSlice.length &&
        !slotMap.has(num - 1 - startIdx)
      ) {
        slotMap.set(num - 1 - startIdx, sh);
      } else {
        unmatched.push(sh);
      }
    }
    let uIdx = 0;
    for (let li = 0; li < targetPlannedSlice.length && uIdx < unmatched.length; li++) {
      if (!slotMap.has(li)) {
        slotMap.set(li, unmatched[uIdx++]);
      }
    }

    let matchedBgCount = 0;
    const parsedSlice: StoryboardShot[] = targetPlannedSlice.map((plannedRef, localIdx) => {
      const globalIdx = startIdx + localIdx;
      const sh = slotMap.get(localIdx);
      if (!sh) {
        actorPlacements += plannedRef.actors.length;
        return structuredClone(plannedRef);
      }
      if (!sh.bg || resolveBg(sh.bg, globalIdx) === plannedRef.bg) {
        matchedBgCount++;
      }
      return parseSingleShot(
        sh,
        globalIdx,
        Number(plannedRef.start.toFixed(2)),
        Number(plannedRef.end.toFixed(2)),
        plannedRef.bg,
        plannedRef,
      );
    });

    if (isBatchMode) {
      shots = [
        ...plannedShots.slice(0, startIdx),
        ...parsedSlice,
        ...plannedShots.slice(startIdx + sliceCount),
      ];
      batchWindowRange = [
        targetPlannedSlice[0]?.start ?? 0,
        targetPlannedSlice[targetPlannedSlice.length - 1]?.end ?? totalDuration,
      ];
      alignment = {
        plannedShotCount: targetPlannedSlice.length,
        matchedBgCount,
        timingAligned: true,
        isBatchMerge: true,
        batchRange: [startIdx + 1, startIdx + targetPlannedSlice.length],
      };
    } else {
      shots = parsedSlice;
      alignment = {
        plannedShotCount: targetPlannedSlice.length,
        matchedBgCount,
        timingAligned: true,
        isBatchMerge: false,
      };
    }
  } else {
    const evenShotDur = Number((totalDuration / rawShots.length).toFixed(2));
    let cursor = 0;
    let matchedBgCount = 0;
    shots = rawShots.map((sh: any, idx: number) => {
      const rawStart = Number(sh?.start);
      const rawEnd = Number(sh?.end);
      const start =
        Number.isFinite(rawStart) && rawStart >= cursor - 0.5
          ? Number(Math.max(0, idx === 0 ? Math.min(rawStart, 0.25) : cursor).toFixed(2))
          : Number(cursor.toFixed(2));
      const plannedDur =
        Number.isFinite(rawEnd) && rawEnd > start + 0.5 ? rawEnd - start : evenShotDur;
      const end = Number((start + Math.max(0.8, plannedDur)).toFixed(2));
      cursor = end;

      const shotNum = Number(sh?.shot_number);
      const plannedRef =
        Number.isInteger(shotNum) && shotNum >= 1 && shotNum <= plannedShots.length
          ? plannedShots[shotNum - 1]
          : plannedShots[idx];
      const built = parseSingleShot(sh, idx, start, end, undefined, plannedRef);
      if (plannedRef && built.bg === plannedRef.bg) matchedBgCount++;
      return built;
    });

    // Ensure final shot reaches episode totalDuration cleanly
    if (shots.length > 0 && shots[shots.length - 1].end < totalDuration - 0.5) {
      shots[shots.length - 1].end = Number(totalDuration.toFixed(2));
    }

    if (plannedShots.length > 0) {
      alignment = {
        plannedShotCount: plannedShots.length,
        matchedBgCount,
        timingAligned: shots.length === plannedShots.length,
        isBatchMerge: false,
      };
    }
  }

  const maxTime = shots[shots.length - 1]?.end || totalDuration;
  const minCueTime = batchWindowRange ? batchWindowRange[0] : 0;
  const maxCueTime = batchWindowRange ? batchWindowRange[1] : maxTime;

  const parsedSfx: SfxCue[] = Array.isArray(root?.sfx)
    ? root.sfx
        .map((c: any): SfxCue | null => {
          const sfxType = String(c?.type || '').toLowerCase() as SfxType;
          if (!VALID_SFX_TYPES.has(sfxType)) return null;
          return {
            t: Number(clampNum(c?.t, minCueTime, maxCueTime, minCueTime).toFixed(2)),
            type: sfxType,
            gain: Number(clampNum(c?.gain, 0.1, 1.0, 0.7).toFixed(2)),
          };
        })
        .filter((x): x is SfxCue => x !== null)
    : [];

  const parsedImpacts: ImpactCue[] = Array.isArray(root?.impacts)
    ? root.impacts
        .map((c: any): ImpactCue | null => {
          const style: ImpactStyle =
            c?.style === 'chromatic' ? 'chromatic' : c?.style === 'flash' ? 'flash' : 'none';
          if (style === 'none') return null;
          return {
            t: Number(clampNum(c?.t, minCueTime, maxCueTime, minCueTime).toFixed(2)),
            style,
          };
        })
        .filter((x): x is ImpactCue => x !== null)
    : [];

  const parsedShakes: ShakeCue[] = Array.isArray(root?.shakes)
    ? root.shakes.map((c: any) => ({
        t: Number(clampNum(c?.t, minCueTime, maxCueTime, minCueTime).toFixed(2)),
        frames: Math.round(clampNum(c?.frames, 3, 24, 8)),
        amp: Math.round(clampNum(c?.amp, 4, 36, 14)),
      }))
    : [];

  const sfx: SfxCue[] = (
    batchWindowRange
      ? [
          ...project.storyboard.sfx.filter(
            (c) => c.t < batchWindowRange![0] - 0.01 || c.t > batchWindowRange![1] + 0.01,
          ),
          ...parsedSfx,
        ]
      : parsedSfx
  ).sort((a, b) => a.t - b.t);

  const impacts: ImpactCue[] = (
    batchWindowRange
      ? [
          ...project.storyboard.impacts.filter(
            (c) => c.t < batchWindowRange![0] - 0.01 || c.t > batchWindowRange![1] + 0.01,
          ),
          ...parsedImpacts,
        ]
      : parsedImpacts
  ).sort((a, b) => a.t - b.t);

  const shakes: ShakeCue[] = (
    batchWindowRange
      ? [
          ...project.storyboard.shakes.filter(
            (c) => c.t < batchWindowRange![0] - 0.01 || c.t > batchWindowRange![1] + 0.01,
          ),
          ...parsedShakes,
        ]
      : parsedShakes
  ).sort((a, b) => a.t - b.t);

  const allowMusicUpdate = !isBatchMode || (options?.startShotIndex ?? 0) === 0;
  const musicMood =
    allowMusicUpdate && root?.music_mood
      ? normalizeMood(root.music_mood, project.storyboard.meta.music_mood)
      : undefined;
  const rawActs = allowMusicUpdate
    ? Array.isArray(root?.music_acts)
      ? root.music_acts
      : Array.isArray(root?.audio_acts)
        ? root.audio_acts
        : []
    : [];
  const audioActs: AudioAct[] | undefined =
    rawActs.length > 0
      ? rawActs.map((act: any, idx: number) => ({
          start: Number(clampNum(act?.start, 0, maxTime, idx * 30).toFixed(2)),
          end: Number(clampNum(act?.end, 1, maxTime + 5, (idx + 1) * 30).toFixed(2)),
          mood: normalizeMood(act?.mood, musicMood || project.storyboard.meta.music_mood),
        }))
      : undefined;

  const directorNotes =
    typeof root?.director_notes === 'string' && root.director_notes.trim()
      ? root.director_notes.trim()
      : undefined;

  return {
    directorNotes,
    shots,
    musicMood,
    audioActs,
    sfx,
    impacts,
    shakes,
    summary: {
      shotCount: shots.length,
      actorPlacements,
      speechBubbles,
      graphicAssets,
      propStickers,
      callouts,
      sfxCount: sfx.length,
      impactCount: impacts.length,
      shakeCount: shakes.length,
    },
    alignment,
  };
}

/**
 * Deterministic, scene-aware 1-click Stage Choreographer.
 * Inspects every locked Scenes Planning shot, its scene lighting/name, cast variants, and
 * matched VO narration window to produce grounded actor staging, facing flips, varied
 * camera presets, whip/punch transitions, atmosphere-matched parallax, comic bubbles,
 * hand-inked vector stickers, graphic FX/callouts, SFX, impacts, and shakes — then passes
 * the payload through `parseStagePlacementPlanResponse` for 1-to-1 Scene Plan alignment.
 */
export function buildSmartAutoStagePlan(
  project: ChibiProject,
  options?: StagePlanBatchOptions,
): ParsedStagePlacementPlan {
  const plannedShots = project.storyboard.shots;
  const fallbackChar =
    project.storyBible.characters[0]?.id || Object.keys(project.sprites)[0] || 'hero';
  const cameraCycle: CameraPreset[] = [
    'dramatic_push',
    'pan_right',
    'zoom_in',
    'ken_burns',
    'zoom_out',
    'tilt_up',
    'pan_left',
  ];
  const transitionCycle: TransitionType[] = [
    'cut',
    'whip_right',
    'zoom_punch',
    'whip_left',
    'cut',
    'whip_right',
  ];

  const inferParallax = (text: string): ParallaxType => {
    const s = text.toLowerCase();
    if (/sea|ocean|underwater|coral|dragon|water|river|palace/.test(s)) return 'bubbles';
    if (/cloud|sky|heaven|flight|soar|celestial|somersault|mountain|peak/.test(s)) return 'clouds';
    if (/battle|fight|clash|rage|fury|army|war|storm|explode|lightning|furnace|fire|peach/.test(s))
      return /fire|furnace|lava|ember|burn/.test(s) ? 'embers' : 'speedlines';
    if (/flower|fruit|garden|blossom|spring|birth|stone|forest/.test(s)) return 'petals';
    if (/magic|treasure|crown|golden|throne|star|hero|legend/.test(s)) return 'sparkles';
    return 'dust';
  };

  const inferTone = (text: string) => {
    const s = text.toLowerCase();
    return {
      isAction: /battle|fight|clash|smite|strike|boom|shatter|explode|staff|army|rebel|attack/.test(s),
      isShock: /shock|gasp|alarm|panic|steal|stole|wait|what|impossible|beware|trap|betray/.test(s),
      isFlying: /cloud|soar|fly|flight|leap|sky|somersault|leap/.test(s),
      isRoyal: /king|queen|emperor|throne|crown|palace|court|heaven|immortal|peach/.test(s),
      isAnger: /rage|angry|fury|furious|mad|wrath|defy|banish/.test(s),
    };
  };

  const extractShortQuote = (spoken: string, tone: ReturnType<typeof inferTone>, idx: number): string => {
    const clean = spoken.replace(/["'“”]/g, '').trim();
    if (clean) {
      const words = clean.split(/\s+/).filter(Boolean);
      if (words.length <= 5) return clean.toUpperCase();
      // Pull a punchy 3–4 word highlight from the spoken beat
      const punctSplit = clean.split(/[.!?,—–]/).map((p) => p.trim()).filter((p) => p.length >= 4);
      const shortClause = punctSplit.find((p) => p.split(/\s+/).length <= 5);
      if (shortClause) return shortClause.toUpperCase().slice(0, 34);
    }
    if (tone.isAction) return 'STAND BACK!';
    if (tone.isShock) return 'WAIT—WHAT?!';
    if (tone.isAnger) return 'ENOUGH!';
    if (tone.isRoyal) return 'BOW DOWN!';
    return idx === 0 ? 'LEGEND BEGINS!' : 'WATCH THIS!';
  };

  const sfx: Array<{ t: number; type: SfxType; gain: number }> = [];
  const impacts: Array<{ t: number; style: ImpactStyle }> = [];
  const shakes: Array<{ t: number; frames: number; amp: number }> = [];
  let prevPrimaryId = '';

  const builtShots = plannedShots.map((shot, idx) => {
    const sceneName =
      project.storyBible.locations.find((l) => l.id === shot.bg)?.name ||
      project.sets[shot.bg]?.name ||
      shot.bg;
    const spoken = getSpokenTextForWindow(
      project,
      shot.start,
      shot.end,
      idx === plannedShots.length - 1,
    );
    const contextText = `${shot.location_tag || ''} ${sceneName} ${shot.notes || ''} ${spoken}`;
    const tone = inferTone(contextText);
    const parallax = inferParallax(contextText);
    const dur = Math.max(0.8, shot.end - shot.start);

    const baseActors =
      shot.actors && shot.actors.length > 0
        ? shot.actors
        : [{ id: fallbackChar, x: 960, y: 935, height: 610, flip_x: false, motion: 'breathe' as MotionStyle }];

    const primaryId = baseActors[0]?.id || fallbackChar;
    const isSameLead = primaryId === prevPrimaryId && idx > 0;
    prevPrimaryId = primaryId;

    const stagedActors = baseActors.slice(0, 3).map((actor, aIdx, arr) => {
      const isLead = aIdx === 0;
      const defaultX =
        arr.length === 1
          ? idx % 2 === 0
            ? 880
            : 1020
          : arr.length === 2
            ? aIdx === 0
              ? 610
              : 1320
            : 430 + aIdx * 520;
      const y = tone.isFlying && isLead ? 790 : 935;
      const height = arr.length === 1 ? 630 : isLead ? 585 : 555;
      const flip_x = arr.length >= 2 ? aIdx === 1 : false;
      const motion: MotionStyle = tone.isFlying && isLead
        ? 'float'
        : tone.isAction && isLead
          ? 'hop'
          : tone.isShock && !isLead
            ? 'shiver'
            : tone.isAnger
              ? 'bounce'
              : isLead
                ? idx % 3 === 0
                  ? 'hop'
                  : 'breathe'
                : 'breathe';
      const emote: EmoteType = tone.isAnger
        ? 'anger'
        : tone.isShock && !isLead
          ? 'shock'
          : tone.isAction && isLead
            ? 'sparkle'
            : idx === 0
              ? 'sparkle'
              : 'none';

      return {
        id: actor.id,
        x: defaultX,
        y,
        height,
        flip_x,
        motion,
        emote,
        glow: isLead ? 0.55 : 0.25,
        lipsync: isLead,
        enter_transition: isSameLead && isLead ? 'none' : aIdx === 1 ? 'slide_right' : 'fade_pop',
        exit_transition: 'fade',
        fade_in: isSameLead && isLead ? 0 : Math.min(0.32, Number((dur * 0.14).toFixed(2))),
        fade_out: Math.min(0.28, Number((dur * 0.12).toFixed(2))),
      };
    });

    const overlays: Array<Record<string, unknown>> = [];
    const leadActor = stagedActors[0];
    const secondActor = stagedActors[1];

    // Add crisp top hook callout on shot 0 and climax/final beats
    if (idx === 0 || idx === plannedShots.length - 1 || (tone.isAction && idx % 2 === 1)) {
      const hookText =
        idx === 0
          ? (shot.location_tag || sceneName).toUpperCase().slice(0, 26)
          : idx === plannedShots.length - 1
            ? 'LEGEND UNLEASHED'
            : (shot.location_tag || 'EPIC CLASH').toUpperCase().slice(0, 26);
      overlays.push({
        type: 'callout',
        main: hookText,
        x: 960,
        y: 155,
        color: tone.isAction ? 'red' : 'gold',
      });
    }

    // Place a well-positioned speech bubble on alternating/expressive shots
    const shouldAddBubble =
      idx === 0 || tone.isAction || tone.isShock || tone.isAnger || idx % 2 === 1;
    if (shouldAddBubble) {
      const speaker = tone.isShock && secondActor ? secondActor : leadActor;
      const bubbleOnRight = speaker.x <= 960;
      overlays.push({
        type: 'speech_bubble',
        text: extractShortQuote(spoken, tone, idx),
        x: bubbleOnRight ? Math.min(1440, speaker.x + 310) : Math.max(480, speaker.x - 310),
        y: tone.isFlying ? 275 : 320,
        style: tone.isAction || tone.isAnger ? 'shout' : tone.isRoyal ? 'scroll' : 'speech',
        tail: bubbleOnRight ? 'bottom-left' : 'bottom-right',
        color: tone.isAction ? 'gold' : tone.isAnger ? 'crimson' : tone.isRoyal ? 'cream' : 'white',
        scale: 1.0,
        animation: tone.isAction || tone.isShock ? 'shake' : 'pop',
        speakerId: speaker.id,
        at: Number(Math.min(0.35, dur * 0.12).toFixed(2)),
      });
    }

    // Add a hand-inked vector sticker on every shot (non-overlapping side)
    const propId = tone.isAction
      ? 'explosion_boom'
      : tone.isAnger
        ? 'anger_vein'
        : tone.isShock
          ? 'comic_alert'
          : tone.isRoyal
            ? 'imperial_crown'
            : tone.isFlying
              ? 'lightning_bolt'
              : 'sparkle_star';
    const stickerX = leadActor.x >= 900 ? 410 : 1510;
    overlays.push({
      type: 'prop_sticker',
      propId,
      badge: tone.isAction || tone.isRoyal ? 'glow' : 'diecut',
      x: stickerX,
      y: 440,
      size: 118,
      rotation: idx % 2 === 0 ? -10 : 10,
      animation: tone.isAction || tone.isShock ? 'shake' : 'float',
      at: Number(Math.min(0.45, dur * 0.18).toFixed(2)),
    });

    // Add Studio Graphic Callout/FX on high-energy shots
    if (tone.isAction) {
      overlays.push({
        type: 'graphic_asset',
        assetId: idx % 2 === 0 ? 'callout_pow' : 'callout_boom',
        x: secondActor ? 960 : 1380,
        y: 260,
        size: 250,
        animation: 'pop',
        at: Number(Math.min(0.65, dur * 0.25).toFixed(2)),
      });
    } else if (tone.isShock) {
      overlays.push({
        type: 'graphic_asset',
        assetId: 'fx_shock_lines',
        x: (secondActor || leadActor).x,
        y: 350,
        size: 165,
        animation: 'shake',
        at: Number(Math.min(0.4, dur * 0.18).toFixed(2)),
      });
    }

    // Synced SFX + Impacts + Shakes
    const hitT = Number((shot.start + Math.min(0.6, dur * 0.22)).toFixed(2));
    if (idx > 0 && transitionCycle[idx % transitionCycle.length] !== 'cut') {
      sfx.push({ t: Number(shot.start.toFixed(2)), type: 'whoosh', gain: 0.62 });
    }
    if (tone.isAction) {
      sfx.push({ t: hitT, type: idx % 2 === 0 ? 'boom' : 'vine_boom', gain: 0.85 });
      impacts.push({ t: hitT, style: 'flash' });
      shakes.push({ t: hitT, frames: 9, amp: 15 });
    } else if (tone.isShock) {
      sfx.push({ t: hitT, type: 'gasp', gain: 0.78 });
      impacts.push({ t: hitT, style: 'chromatic' });
      shakes.push({ t: hitT, frames: 7, amp: 12 });
    } else if (tone.isRoyal || idx === 0) {
      sfx.push({ t: hitT, type: 'sparkle_ting', gain: 0.72 });
    } else {
      sfx.push({ t: hitT, type: 'pop', gain: 0.68 });
    }

    return {
      shot_number: idx + 1,
      start: shot.start,
      end: shot.end,
      bg: shot.bg,
      location_tag: shot.location_tag || sceneName.toUpperCase().slice(0, 26),
      scene_note: shot.notes,
      transition: idx === 0 ? 'cut' : tone.isAction ? 'zoom_punch' : transitionCycle[idx % transitionCycle.length],
      fg_parallax: parallax,
      camera: {
        preset: tone.isAction ? 'dramatic_push' : cameraCycle[idx % cameraCycle.length],
      },
      actors: stagedActors,
      overlays,
    };
  });

  const payload = {
    director_notes:
      'Auto-choreographed with grounded hero staging, facing dialogue flips, varied camera pushes/pans, scene-matched parallax, hand-inked vector stickers, comic bubbles, and synced SFX impacts.',
    music_mood: project.storyboard.meta.music_mood,
    shots: builtShots,
    sfx,
    impacts,
    shakes,
  };

  return parseStagePlacementPlanResponse(JSON.stringify(payload), project, {
    ...options,
    lockScenePlanLayout: true,
  });
}

export interface ScenePlanTargets {
  pacingSec: number;
  totalDurationSec: number;
  rawBeatCount: number;
  batchCount: number;
  targetSceneCount: number;
  recommendedCastCount: number;
}

export interface ParsedScenePlanResult {
  locations: StoryBibleLocation[];
  characters: StoryBibleCharacter[];
  shots: StoryboardShot[];
  scenePacingSec: number;
  batchCount: number;
}

/**
 * Computes exact 3×3 scene batch counts (1..5 batches = 9..45 scenes) and cast pose target (up to 36)
 * from the episode's VO script / master audio duration and desired scene pacing (~3s default).
 */
export function computeRecommendedScenePlanTargets(
  totalDurationSec: number,
  pacingSec = 3,
): ScenePlanTargets {
  const safePacing = Math.max(2, Math.min(6, Number(pacingSec) || 3));
  const safeDur = Math.max(9, Number(totalDurationSec) || 60);
  const rawBeatCount = Math.max(9, Math.round(safeDur / safePacing));
  const batchCount = Math.max(1, Math.min(5, Math.ceil(rawBeatCount / 9)));
  const targetSceneCount = batchCount * 9;
  const recommendedCastCount = Math.min(36, Math.max(9, batchCount * 6 + 6));
  return {
    pacingSec: safePacing,
    totalDurationSec: Number(safeDur.toFixed(1)),
    rawBeatCount,
    batchCount,
    targetSceneCount,
    recommendedCastCount,
  };
}

/**
 * Step 4 Detailed ~3s Scene & Cast Planner Prompt:
 * Takes the locked spoken VO script & real audio timing from Step 3 and breaks it into ~3s visual scenes
 * aligned cleanly into 3×3 scene batches (9..45 scenes) + up to 36 expressive chibi cast sprites,
 * producing the exact shot skeleton that Step 5, Step 6, and Step 7 (AI Stage Plan) follow 1-to-1.
 */
export function buildDetailedScenePlanPrompt(
  project: ChibiProject,
  pacingSec = 3,
  forcedBatchCount?: number,
): string {
  const { beats, totalDuration, isMasterAudioLocked } = computeTimedVoBeats(project);
  const effectiveDuration = isMasterAudioLocked
    ? totalDuration
    : project.vo.masterDurationSec && project.vo.masterDurationSec > 1
      ? project.vo.masterDurationSec
      : totalDuration;

  const baseTargets = computeRecommendedScenePlanTargets(effectiveDuration, pacingSec);
  const batchCount = forcedBatchCount
    ? Math.max(1, Math.min(5, Math.round(forcedBatchCount)))
    : baseTargets.batchCount;
  const targetSceneCount = batchCount * 9;
  const targetCastCount = Math.min(36, Math.max(12, batchCount * 6 + 6));

  const coreCast = project.storyBible.characters
    .map(
      (c) =>
        `- "${c.id}" | ${c.name} | traits: ${c.canonical_traits.join(', ')} | headgear: ${c.headgear} | attire: ${c.attire} | prop: ${c.signature_prop}`,
    )
    .join('\n');

  const beatLines =
    beats.length > 0
      ? beats.map((b) => `- Beat ${b.id} [${b.start.toFixed(1)}s–${b.end.toFixed(1)}s] ${b.sceneTitle}: "${b.text}"`)
      : [`- Beat 1 [0.0s–${effectiveDuration.toFixed(1)}s] "${project.storyBible.story_title}"`];

  const durationSourceLine = isMasterAudioLocked
    ? `Locked Step 3 Voiceover: "${project.vo.masterAudioFileName || 'Master Audio'}" (${effectiveDuration.toFixed(1)}s exact duration)`
    : `Estimated Script Duration: ~${effectiveDuration.toFixed(1)}s (from Step 2/3 script beats)`;

  return [
    `AvEsLuTion Studio — Step 4: Detailed ~${baseTargets.pacingSec}-Second Visual Scene & Cast Planner`,
    `====================================================================================`,
    `Episode: "${project.storyBible.story_title}"`,
    `${durationSourceLine} | Scene Pacing: ~${baseTargets.pacingSec}s per visual scene`,
    `Exact Visual Targets: ${targetSceneCount} distinct 16:9 Scenes (${batchCount} batches of 3×3 = ${batchCount}×9 scenes) + ${targetCastCount} expressive Cast Poses (fits up to 6×6 sheet)`,
    `Pipeline Contract: Step 5 paints every scene in "locations" (3×3 batches), Step 6 renders every pose in "characters" (up to 6×6 sheet), and Step 7 (AI Stage Plan) choreographs coordinates, sizes, camera moves, speech bubbles, Comic FX, props, and SFX directly inside these exact planned "shots".`,
    ``,
    `1. CORE CAST TO EXPAND (keep headgear, attire, and signature_prop consistent across variants):`,
    coreCast || `- "hero" | Lead Hero`,
    ``,
    `2. LOCKED STEP 3 VOICEOVER SCRIPT BEATS (plan every ~${baseTargets.pacingSec}s visual cut directly to these timed lines):`,
    ...beatLines,
    ``,
    `3. RETURN ONLY ONE VALID JSON OBJECT (zero commentary outside JSON):`,
    `{`,
    `  "scene_pacing_sec": ${baseTargets.pacingSec},`,
    `  "locations": [`,
    `    {`,
    `      "id": "scene_01_establishing",`,
    `      "name": "Short Scene Name",`,
    `      "lighting": "day",`,
    `      "architecture_and_landmarks": "Rich wide 16:9 storybook angle, lighting, architecture — zero people, zero text"`,
    `    }`,
    `  ],`,
    `  "characters": [`,
    `    {`,
    `      "id": "hero_determined",`,
    `      "name": "Hero (Determined)",`,
    `      "base_character": "${project.storyBible.characters[0]?.name || 'Hero'}",`,
    `      "expression": "fierce confident grin",`,
    `      "emotion": "heroic",`,
    `      "action_pose": "raising weapon skyward",`,
    `      "anatomy_or_species": "${project.storyBible.characters[0]?.anatomy_or_species || 'historical human figure, 2D chibi'}",`,
    `      "canonical_traits": ["same face/hair", "expressive eyes"],`,
    `      "headgear": "${project.storyBible.characters[0]?.headgear || 'none'}",`,
    `      "attire": "${project.storyBible.characters[0]?.attire || 'period hero attire'}",`,
    `      "signature_prop": "${project.storyBible.characters[0]?.signature_prop || 'signature prop'}"`,
    `    }`,
    `  ],`,
    `  "shots": [`,
    `    {`,
    `      "shot_number": 1,`,
    `      "start": 0.0,`,
    `      "end": ${baseTargets.pacingSec.toFixed(1)},`,
    `      "bg": "scene_01_establishing",`,
    `      "actors": ["hero_determined"],`,
    `      "location_tag": "SHORT PLACE TAG",`,
    `      "scene_note": "Concise 1-line staging & action intent for Step 7 AI Stage Plan",`,
    `      "motion": "hop",`,
    `      "emote": "sparkle",`,
    `      "callout": "OPTIONAL 2-4 WORD HOOK"`,
    `    }`,
    `  ]`,
    `}`,
    ``,
    `Strict Creative Rules:`,
    `- Generate EXACTLY ${targetSceneCount} distinct 16:9 "locations" ordered chronologically across Batch 1..${batchCount} (${targetSceneCount} = ${batchCount} × 9 scenes so every 3×3 batch sheet fills evenly!). Never repeat identical angles — vary wide vistas, dramatic close-up architectural corners, sunlit vs torchlit night frames, and action vantage points.`,
    `- Generate ${Math.min(36, Math.max(9, targetCastCount))} expressive chibi entries in "characters" (max 36 so they fit on a single 6×6 sheet or 3×3 batches) covering heroic, furious, shocked, sneaking, laughing, scheming, and defeated expressions/action poses needed by the ~${baseTargets.pacingSec}s shots.`,
    `- Generate EXACTLY ${targetSceneCount} contiguous ~${baseTargets.pacingSec}s "shots" from 0.0s to ${effectiveDuration.toFixed(1)}s mapped 1-to-1 chronologically to your "locations" (Shot 1 -> locations[0].id, ..., Shot ${targetSceneCount} -> locations[${targetSceneCount - 1}].id), referencing ONLY your "locations[].id" and "characters[].id".`,
    `- Keep all descriptions 100% public-domain historical or mythological and completely free of modern movie trademarks.`,
  ].join('\n');
}

/**
 * Parses Gemini's Detailed ~3s Scene Plan JSON into up to 45 scenes, up to 36 cast poses,
 * and contiguous ~3s storyboard shots with smooth character fade transitions.
 */
export function parseDetailedScenePlanResponse(
  rawText: string,
  project: ChibiProject,
  defaultPacingSec = 3,
): ParsedScenePlanResult {
  const raw = extractJsonFromBridgeReply(rawText) as Record<string, unknown>;
  const root =
    raw && typeof raw === 'object' && 'storyBible' in raw && raw.storyBible && typeof raw.storyBible === 'object'
      ? { ...raw, ...(raw.storyBible as Record<string, unknown>) }
      : raw;

  const rawLocs = Array.isArray(root?.locations)
    ? root.locations
    : Array.isArray((root as any)?.scenes)
      ? (root as any).scenes
      : [];

  if (rawLocs.length === 0) {
    throw new Error('Scene Plan JSON must include a non-empty "locations" array.');
  }

  const seenLocIds = new Set<string>();
  const locations: StoryBibleLocation[] = rawLocs.slice(0, 45).map((loc: any, idx: number) => {
    const baseId =
      String(loc?.id || `scene_${String(idx + 1).padStart(2, '0')}`)
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || `scene_${String(idx + 1).padStart(2, '0')}`;
    let id = baseId;
    let dup = 2;
    while (seenLocIds.has(id)) {
      id = `${baseId}_${dup++}`;
    }
    seenLocIds.add(id);

    return {
      id,
      name: String(loc?.name || `Scene ${idx + 1}`),
      lighting: loc?.lighting === 'night' ? 'night' : 'day',
      sources: Array.isArray(loc?.sources) ? loc.sources.map((s: unknown) => String(s)) : [],
      architecture_and_landmarks: String(
        loc?.architecture_and_landmarks ||
          loc?.description ||
          'Wide 16:9 animated storybook stage with zero characters.',
      ),
    };
  });

  const rawChars = Array.isArray(root?.characters)
    ? root.characters
    : Array.isArray((root as any)?.cast)
      ? (root as any).cast
      : Array.isArray((root as any)?.cast_sprites)
        ? (root as any).cast_sprites
        : [];

  let characters: StoryBibleCharacter[];
  if (rawChars.length > 0) {
    const seenCharIds = new Set<string>();
    characters = rawChars.slice(0, 36).map((c: any, idx: number) => {
      const baseId =
        String(c?.id || `cast_${String(idx + 1).padStart(2, '0')}`)
          .toLowerCase()
          .replace(/[^a-z0-9_]+/g, '_')
          .replace(/^_+|_+$/g, '') || `cast_${String(idx + 1).padStart(2, '0')}`;
      let id = baseId;
      let dup = 2;
      while (seenCharIds.has(id)) {
        id = `${baseId}_${dup++}`;
      }
      seenCharIds.add(id);
      return {
        id,
        name: String(c?.name || c?.label || `Character ${idx + 1}`),
        anatomy_or_species: String(c?.anatomy_or_species || 'historical human figure, 2D editorial chibi'),
        canonical_traits: Array.isArray(c?.canonical_traits)
          ? c.canonical_traits.map((t: unknown) => String(t)).filter(Boolean)
          : ['expressive eyes', 'period silhouette'],
        headgear: String(c?.headgear || 'none'),
        attire: String(c?.attire || 'period attire'),
        signature_prop: String(c?.signature_prop || 'none'),
        sources: Array.isArray(c?.sources) ? c.sources.map((s: unknown) => String(s)) : [],
        base_character: c?.base_character || c?.character_id ? String(c.base_character || c.character_id) : undefined,
        role: c?.role ? String(c.role) : undefined,
        expression: c?.expression ? String(c.expression) : undefined,
        emotion: c?.emotion ? String(c.emotion) : undefined,
        action_pose: c?.action_pose || c?.pose ? String(c.action_pose || c.pose) : undefined,
      };
    });
  } else {
    characters = project.storyBible.characters.slice(0, 36);
  }

  const scenePacingSec = Math.max(
    2,
    Math.min(6, Number(root?.scene_pacing_sec) || defaultPacingSec),
  );
  const { totalDuration, isMasterAudioLocked } = computeTimedVoBeats(project);
  const effectiveDuration = isMasterAudioLocked
    ? totalDuration
    : project.vo.masterDurationSec && project.vo.masterDurationSec > 1
      ? project.vo.masterDurationSec
      : totalDuration;

  const locSet = new Set(locations.map((l) => l.id));
  const charSet = new Set(characters.map((c) => c.id));
  const fallbackChar = characters[0]?.id || 'hero';

  const rawShots = Array.isArray(root?.shots) ? root.shots : [];
  let shots: StoryboardShot[];
  if (rawShots.length > 0) {
    const defaultDur = Number((effectiveDuration / rawShots.length).toFixed(2));
    let cursor = 0;
    shots = rawShots.map((sh: any, idx: number) => {
      const start = Number(cursor.toFixed(2));
      const plannedDur =
        Number.isFinite(Number(sh?.end)) &&
        Number.isFinite(Number(sh?.start)) &&
        Number(sh.end) > Number(sh.start) + 0.4
          ? Number(sh.end) - Number(sh.start)
          : defaultDur;
      const end = Number((start + Math.max(0.8, plannedDur)).toFixed(2));
      cursor = end;

      const bgCandidate = String(sh?.bg || sh?.location || '').trim();
      const bg = locSet.has(bgCandidate)
        ? bgCandidate
        : locations[idx % locations.length].id;

      const rawActors = Array.isArray(sh?.actors) ? sh.actors : [fallbackChar];
      const actorEntries = (rawActors.length > 0 ? rawActors : [fallbackChar]).slice(0, 3);
      const actors: StageActor[] = actorEntries.map((a: any, aIdx: number, arr: any[]) => {
        const isObj = a && typeof a === 'object';
        const cid = String(isObj ? a.id : a || '');
        const resolvedId = charSet.has(cid)
          ? cid
          : characters[(idx + aIdx) % characters.length]?.id || fallbackChar;
        const x =
          arr.length === 1
            ? 960
            : arr.length === 2
              ? aIdx === 0
                ? 620
                : 1300
              : 460 + aIdx * 500;
        const motionCandidate = (isObj ? a.motion : sh?.motion) as MotionStyle;
        const emoteCandidate = (isObj ? a.emote : sh?.emote) as EmoteType;
        return {
          id: resolvedId,
          x: isObj && a.x !== undefined ? Math.round(clampNum(a.x, 80, 1840, x)) : x,
          y: isObj && a.y !== undefined ? Math.round(clampNum(a.y, 300, 1060, 935)) : 935,
          height:
            isObj && a.height !== undefined
              ? Math.round(clampNum(a.height, 250, 800, 580))
              : arr.length === 1
                ? 600
                : 530,
          flip_x: isObj && a.flip_x !== undefined ? Boolean(a.flip_x) : aIdx === 1,
          motion: VALID_MOTIONS.includes(motionCandidate) ? motionCandidate : 'breathe',
          emote: VALID_EMOTES.includes(emoteCandidate) ? emoteCandidate : 'none',
          glow: aIdx === 0 ? 0.5 : 0.2,
          lipsync: aIdx === 0,
          enter_transition: 'fade',
          exit_transition: 'fade',
          fade_in: 0.35,
          fade_out: 0.35,
        };
      });

      const calloutText = typeof sh?.callout === 'string' ? sh.callout.trim() : '';
      const noteText = String(sh?.scene_note || sh?.notes || sh?.visual_note || '').trim();
      return {
        start,
        end,
        bg,
        camera: {
          zoom: idx % 2 === 0 ? [1.0, 1.09] : [1.08, 1.0],
          ease: 'linear',
          preset: idx % 2 === 0 ? 'zoom_in' : 'zoom_out',
        },
        transition: idx === 0 ? 'cut' : 'whip_pan',
        fg_parallax: 'sparkles',
        location_tag: String(
          sh?.location_tag || locations.find((l) => l.id === bg)?.name || '',
        )
          .toUpperCase()
          .slice(0, 32),
        ...(noteText ? { notes: noteText } : {}),
        actors,
        overlays: calloutText
          ? [
              {
                type: 'callout',
                x: 960,
                y: 185,
                color: 'gold',
                main: calloutText.toUpperCase().slice(0, 42),
              },
            ]
          : [],
      };
    });

    if (shots.length > 0 && cursor > 1 && Math.abs(cursor - effectiveDuration) > 0.25) {
      const scale = effectiveDuration / cursor;
      let prevEnd = 0;
      shots = shots.map((sh, idx) => {
        const start = Number(prevEnd.toFixed(2));
        const isLast = idx === shots.length - 1;
        const rawEnd = isLast
          ? effectiveDuration
          : Math.max(start + 0.5, sh.end * scale);
        const end = Number(rawEnd.toFixed(2));
        prevEnd = end;
        return { ...sh, start, end };
      });
    }
  } else {
    // Auto-build contiguous ~3s shots 1:1 from all planned scenes
    const perShot = effectiveDuration / Math.max(1, locations.length);
    shots = locations.map((loc, idx) => {
      const isLast = idx === locations.length - 1;
      const start = Number((idx * perShot).toFixed(2));
      const end = Number((isLast ? effectiveDuration : (idx + 1) * perShot).toFixed(2));
      return {
        start,
        end: Math.max(start + 0.5, end),
        bg: loc.id,
        camera: {
          zoom: idx % 2 === 0 ? [1.0, 1.09] : [1.08, 1.0],
          ease: 'linear',
          preset: idx % 2 === 0 ? 'zoom_in' : 'zoom_out',
        },
        transition: idx === 0 ? 'cut' : 'whip_pan',
        fg_parallax: 'sparkles',
        location_tag: loc.name.toUpperCase().slice(0, 32),
        actors: [
          {
            id: characters[idx % characters.length]?.id || fallbackChar,
            x: 960,
            y: 935,
            height: 590,
            flip_x: false,
            motion: 'breathe',
            emote: 'none',
            glow: 0.5,
            lipsync: true,
            enter_transition: 'fade',
            exit_transition: 'fade',
            fade_in: 0.35,
            fade_out: 0.35,
          },
        ],
        overlays: [],
      };
    });
  }

  return {
    locations,
    characters,
    shots,
    scenePacingSec,
    batchCount: Math.max(1, Math.ceil(locations.length / 9)),
  };
}
