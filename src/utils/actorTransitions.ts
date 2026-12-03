import type { ActorTransitionType, StageActor } from '../types/studio';

export interface ActorTransitionState {
  opacity: number;
  translateX: number;
  translateY: number;
  scale: number;
}

function easeOutCubic(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return 1 - Math.pow(1 - c, 3);
}

function easeInCubic(u: number): number {
  const c = Math.max(0, Math.min(1, u));
  return c * c * c;
}

/**
 * Pure per-frame enter/exit transition evaluator (Fade, Fade+Pop, Slide, Instant).
 * Automatically proportionally scales fade durations on short (~2-3s) shots so every
 * character cleanly reaches full opacity before fading out.
 */
export function computeActorTransitionState(
  actor: Pick<
    StageActor,
    'opacity' | 'enter_transition' | 'exit_transition' | 'fade_in' | 'fade_out' | 'enter_delay'
  >,
  shotT: number,
  shotDuration: number,
): ActorTransitionState {
  const baseOpacity = Math.max(0.05, Math.min(1, actor.opacity ?? 1));
  const safeDur = Math.max(0.4, shotDuration || 3.0);
  const delay = Math.max(0, Math.min(safeDur * 0.5, actor.enter_delay ?? 0));

  const enterType: ActorTransitionType = actor.enter_transition ?? 'fade';
  const exitType: ActorTransitionType = actor.exit_transition ?? 'fade';

  let fadeIn = enterType === 'none' ? 0 : Math.max(0, Math.min(1.5, actor.fade_in ?? 0.35));
  let fadeOut = exitType === 'none' ? 0 : Math.max(0, Math.min(1.5, actor.fade_out ?? 0.35));

  const avail = Math.max(0.2, safeDur - delay);
  const maxSum = avail * 0.85;
  if (fadeIn + fadeOut > maxSum && fadeIn + fadeOut > 0) {
    const ratio = maxSum / (fadeIn + fadeOut);
    fadeIn *= ratio;
    fadeOut *= ratio;
  }

  let enterAlpha = 1;
  let dx = 0;
  let dy = 0;
  let scale = 1;

  if (shotT < delay) {
    return { opacity: 0, translateX: 0, translateY: 0, scale: 0.92 };
  }

  const activeT = shotT - delay;
  if (fadeIn > 0.01 && activeT < fadeIn) {
    const p = easeOutCubic(activeT / fadeIn);
    enterAlpha = p;
    if (enterType === 'fade_pop') {
      scale *= 0.84 + 0.16 * p;
      dy += Math.round((1 - p) * 28);
    } else if (enterType === 'slide_left') {
      dx += Math.round((1 - p) * -140);
    } else if (enterType === 'slide_right') {
      dx += Math.round((1 - p) * 140);
    } else if (enterType === 'slide_up') {
      dy += Math.round((1 - p) * 80);
    }
  }

  let exitAlpha = 1;
  const remaining = Math.max(0, safeDur - shotT);
  if (fadeOut > 0.01 && remaining < fadeOut) {
    const outProgress = 1 - remaining / fadeOut; // 0 -> 1
    const e = easeInCubic(outProgress);
    exitAlpha = Math.max(0, 1 - e);
    if (exitType === 'fade_pop') {
      scale *= 1 - 0.14 * e;
      dy += Math.round(e * 20);
    } else if (exitType === 'slide_left') {
      dx += Math.round(-140 * e);
    } else if (exitType === 'slide_right') {
      dx += Math.round(140 * e);
    } else if (exitType === 'slide_up') {
      dy += Math.round(80 * e);
    }
  }

  return {
    opacity: Number(Math.max(0, Math.min(1, baseOpacity * enterAlpha * exitAlpha)).toFixed(3)),
    translateX: dx,
    translateY: dy,
    scale: Number(scale.toFixed(3)),
  };
}
