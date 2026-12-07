import { resolveConfinedAssetPath } from './serverSecurity';

/**
 * Translates UI StoryboardV43 enums and /assets/... graphic overlays into the
 * normalized schema expected by engine_v43/scripts/engine.py.
 * Kept in strict 1-to-1 parity with engine_v43/scripts/schema_adapter.py.
 */
export function stageStoryboardForEngine(
  storyboard: Record<string, any>,
  writtenSprites: Record<string, string>,
  writtenSets: Record<string, string>,
  rootDir: string,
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
        const nextShot: Record<string, any> = {
          ...shot,
          bg: stagedSets[shot.bg] ? shot.bg : 'cliffs',
          actors: Array.isArray(shot.actors)
            ? shot.actors.map((actor: Record<string, any>) => ({
                ...actor,
                facing: actor.flip_x ? -1 : Number(actor.facing || 1),
                motion: motionMap[String(actor.motion || 'breathe')] || 'idle',
                emote: actor.emote === 'none' ? null : actor.emote,
              }))
            : [],
          overlays: Array.isArray(shot.overlays)
            ? shot.overlays
                .filter((ov: Record<string, any>) => ov.type !== 'corkboard_pin')
                .map((ov: Record<string, any>) => {
                  if (ov.type === 'sfx_burst') {
                    return {
                      ...ov,
                      type: 'comic_sfx',
                      color: ov.color === 'red' ? 'crimson' : 'gold_light',
                    };
                  }
                  if (
                    ov.type === 'graphic_asset' &&
                    typeof ov.src === 'string' &&
                    ov.src.startsWith('/assets/')
                  ) {
                    const resolved = resolveConfinedAssetPath(rootDir, ov.src);
                    return resolved ? { ...ov, abs_path: resolved } : ov;
                  }
                  return ov;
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
