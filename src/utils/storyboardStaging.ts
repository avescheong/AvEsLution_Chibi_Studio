import { resolveConfinedAssetPath } from './serverSecurity';

const STAGE_WIDTH_PX = 1920;
const STAGE_HEIGHT_PX = 1080;

function roundHalfUp(val: number): number {
  return Math.floor(val + 0.5);
}

/**
 * Normalizes fractional 0.0 < val <= 1.0 coordinates (scalar or 2-element
 * [start, end] keyframes) to 1920x1080 pixels while preserving existing pixel
 * coordinates (> 1.0). Kept 1-to-1 identical with schema_adapter._norm_coord.
 */
export function normalizeStageCoord(val: unknown, axisPx: number): unknown {
  if (typeof val === 'number' && Number.isFinite(val)) {
    if (val > 0 && val <= 1.0) {
      return roundHalfUp(val * axisPx);
    }
    return val;
  }
  if (Array.isArray(val) && val.length === 2) {
    return val.map((item) =>
      typeof item === 'number' && Number.isFinite(item) && item > 0 && item <= 1.0
        ? roundHalfUp(item * axisPx)
        : item,
    );
  }
  return val;
}

function extractActorScalarX(actor: Record<string, any>): number {
  const x = actor.x;
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  if (Array.isArray(x) && x.length > 0 && typeof x[0] === 'number' && Number.isFinite(x[0])) {
    return x[0];
  }
  return STAGE_WIDTH_PX / 2;
}

function resolveNaturalFacing(
  actor: Record<string, any>,
  spriteNaturalFacings?: Record<string, 1 | -1>,
): 1 | -1 {
  const id = String(actor.id || '');
  const fromMap = spriteNaturalFacings?.[id];
  if (fromMap === -1 || fromMap === 1) return fromMap;
  const fromActor = actor.naturalFacing ?? actor.natural_facing;
  if (fromActor === -1 || fromActor === 1) return fromActor;
  return 1;
}

function isFacingLocked(actor: Record<string, any>): boolean {
  return actor.lockFacing === true || actor.lock_facing === true;
}

/**
 * Enforces the 2-character mutual eye-line rule: when a shot has exactly 2 actors,
 * sort by x so the left actor faces RIGHT toward the right actor and the right actor
 * faces LEFT toward the left actor, computing flip_x & facing relative to each
 * sprite's naturalFacing (1 = faces right, -1 = faces left). Respects lockFacing: true.
 */
export function applyMutualEyeLineFacing<T extends Record<string, any>>(
  actors: T[],
  spriteNaturalFacings?: Record<string, 1 | -1>,
): T[] {
  if (actors.length !== 2) return actors;
  const x0 = extractActorScalarX(actors[0]);
  const x1 = extractActorScalarX(actors[1]);
  const leftIdx = x0 <= x1 ? 0 : 1;
  const rightIdx = leftIdx === 0 ? 1 : 0;

  const next = actors.map((a) => ({ ...a }));
  const leftActor = next[leftIdx] as Record<string, any>;
  const rightActor = next[rightIdx] as Record<string, any>;

  if (!isFacingLocked(leftActor)) {
    const nat = resolveNaturalFacing(leftActor, spriteNaturalFacings);
    const facing = (1 * nat) as 1 | -1; // desired world dir = +1 (RIGHT)
    leftActor.facing = facing;
    leftActor.flip_x = facing === -1;
  }

  if (!isFacingLocked(rightActor)) {
    const nat = resolveNaturalFacing(rightActor, spriteNaturalFacings);
    const facing = (-1 * nat) as 1 | -1; // desired world dir = -1 (LEFT)
    rightActor.facing = facing;
    rightActor.flip_x = facing === -1;
  }

  return next;
}

/**
 * Translates UI StoryboardV43 enums, normalized coordinates, 2-character mutual
 * eye-line facing, and /assets/... graphic overlays into the normalized schema
 * expected by engine_v43/scripts/engine.py.
 * Kept in strict 1-to-1 parity with engine_v43/scripts/schema_adapter.py.
 */
export function stageStoryboardForEngine(
  storyboard: Record<string, any>,
  writtenSprites: Record<string, string>,
  writtenSets: Record<string, string>,
  rootDir: string,
  spriteNaturalFacings?: Record<string, 1 | -1>,
): Record<string, any> {
  const moodMap: Record<string, string> = {
    epic_battle: 'epic_battle',
    playful_origin: 'playful_baby',
    suspense_dark: 'tense_pulse',
    triumphant_finale: 'warm_sunrise',
  };
  const sfxMap: Record<string, string> = {
    clang: 'clang',
    boom: 'impact_boom',
    whoosh: 'whoosh',
    pop: 'pop',
    boing: 'pop',
    chime: 'ding',
    record_scratch: 'record_scratch',
    gasp: 'pop',
    vine_boom: 'impact_boom',
    dramatic_dun: 'impact_boom',
    sword_slash: 'whoosh',
    crowd_cheer: 'ding',
    sad_trombone: 'record_scratch',
    sparkle_ting: 'ding',
  };
  const motionMap: Record<string, string> = {
    hop: 'hop',
    bounce: 'hop',
    float: 'float',
    breathe: 'idle',
    shiver: 'shake_nervous',
    leap: 'leap',
    walk_in_left: 'walk_in_left',
    walk_in_right: 'walk_in_right',
    sway: 'sway',
    none: 'none',
  };
  const parallaxMap: Record<string, string | undefined> = {
    clouds: 'clouds',
    embers: 'embers',
    sparks: 'embers',
    sparkles: 'petals',
    petals: 'petals',
    bubbles: 'bubbles',
    speedlines: 'speedlines',
    dust: 'clouds',
    none: undefined,
  };
  const transitionMap: Record<string, string | undefined> = {
    cut: undefined,
    whip_pan: 'whip_left',
    whip_left: 'whip_left',
    whip_right: 'whip_right',
    zoom_punch: 'zoom_punch',
  };

  const stagedSprites: Record<string, string> = {};
  for (const [id, absPath] of Object.entries(writtenSprites)) {
    stagedSprites[id] = absPath;
  }

  const stagedSets: Record<string, string> = {};
  for (const [id, absPath] of Object.entries(writtenSets)) {
    stagedSets[id] = absPath;
  }

  const shots = Array.isArray(storyboard.shots)
    ? storyboard.shots.map((shot: Record<string, any>) => {
        const mappedTransition = transitionMap[String(shot.transition || 'cut')];
        const mappedParallax = parallaxMap[String(shot.fg_parallax || 'none')];
        const mappedActors = Array.isArray(shot.actors)
          ? shot.actors.map((actor: Record<string, any>) => {
              const outActor: Record<string, any> = {
                ...actor,
                facing: actor.flip_x ? -1 : Number(actor.facing || 1),
                motion: motionMap[String(actor.motion || 'breathe')] || 'idle',
                emote: actor.emote === 'none' ? null : actor.emote,
              };
              if (outActor.x !== undefined) {
                outActor.x = normalizeStageCoord(outActor.x, STAGE_WIDTH_PX);
              }
              if (outActor.y !== undefined) {
                outActor.y = normalizeStageCoord(outActor.y, STAGE_HEIGHT_PX);
              }
              if (
                (outActor.height === undefined || outActor.height === null) &&
                typeof outActor.scale === 'number' &&
                Number.isFinite(outActor.scale) &&
                outActor.scale >= 0.1 &&
                outActor.scale <= 2.0
              ) {
                outActor.height = Math.max(320, Math.min(780, roundHalfUp(outActor.scale * 960)));
              }
              return outActor;
            })
          : [];

        const orientedActors = applyMutualEyeLineFacing(mappedActors, spriteNaturalFacings);

        const nextShot: Record<string, any> = {
          ...shot,
          bg: stagedSets[shot.bg] ? shot.bg : 'cliffs',
          actors: orientedActors,
          overlays: Array.isArray(shot.overlays)
            ? shot.overlays
                .filter((ov: Record<string, any>) => ov.type !== 'corkboard_pin')
                .map((ov: Record<string, any>) => {
                  const outOv: Record<string, any> = { ...ov };
                  if (outOv.x !== undefined) {
                    outOv.x = normalizeStageCoord(outOv.x, STAGE_WIDTH_PX);
                  }
                  if (outOv.y !== undefined) {
                    outOv.y = normalizeStageCoord(outOv.y, STAGE_HEIGHT_PX);
                  }
                  if (outOv.type === 'sfx_burst') {
                    outOv.type = 'comic_sfx';
                    outOv.color = outOv.color === 'red' ? 'crimson' : 'gold_light';
                    return outOv;
                  }
                  if (outOv.type === 'speech') {
                    outOv.type = 'speech_bubble';
                    return outOv;
                  }
                  if (
                    outOv.type === 'graphic_asset' &&
                    typeof outOv.src === 'string' &&
                    outOv.src.startsWith('/assets/')
                  ) {
                    const resolved = resolveConfinedAssetPath(rootDir, outOv.src);
                    if (resolved) {
                      outOv.abs_path = resolved;
                    }
                    return outOv;
                  }
                  return outOv;
                })
            : [],
        };
        if (mappedTransition !== undefined) {
          nextShot.transition = mappedTransition;
        } else {
          delete nextShot.transition;
        }
        if (mappedParallax !== undefined) {
          nextShot.fg_parallax = mappedParallax;
        } else {
          delete nextShot.fg_parallax;
        }
        return nextShot;
      })
    : [];

  return {
    ...storyboard,
    meta: {
      ...storyboard.meta,
      music_mood: moodMap[String(storyboard.meta?.music_mood || '')] || 'epic_minor',
    },
    sprites: stagedSprites,
    custom_sets: stagedSets,
    audio_acts: Array.isArray(storyboard.audio_acts)
      ? storyboard.audio_acts.map((act: Record<string, any>) => ({
          ...act,
          mood: moodMap[String(act.mood || '')] || 'epic_minor',
        }))
      : [],
    sfx: Array.isArray(storyboard.sfx)
      ? storyboard.sfx.map((ev: Record<string, any>) => ({
          ...ev,
          type: sfxMap[String(ev.type || '')] || ev.type || 'pop',
        }))
      : [],
    impacts: Array.isArray(storyboard.impacts)
      ? storyboard.impacts.filter((imp: Record<string, any>) => imp.style !== 'none')
      : [],
    shots,
  };
}
