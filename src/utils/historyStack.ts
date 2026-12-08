/**
 * Pure bounded Undo / Redo history stack with rapid-edit coalescing
 * (so continuous canvas drags or slider scrubs collapse into a single undo step).
 */

export const DEFAULT_HISTORY_LIMIT = 30;
export const DEFAULT_COALESCE_WINDOW_MS = 450;

export interface HistoryStack<T> {
  past: T[];
  future: T[];
  lastPushAt: number;
}

export function createHistoryStack<T>(): HistoryStack<T> {
  return { past: [], future: [], lastPushAt: 0 };
}

export function shouldCoalesceHistoryEdit(
  lastPushAt: number,
  nowMs: number,
  windowMs: number = DEFAULT_COALESCE_WINDOW_MS,
): boolean {
  return lastPushAt > 0 && nowMs - lastPushAt < windowMs;
}

/**
 * Records `previousSnapshot` before a state mutation.
 * If another edit arrived within `coalesceWindowMs`, keeps the earlier base snapshot
 * so dragging a character or tuning a slider undoes cleanly in one step.
 */
export function recordHistorySnapshot<T>(
  stack: HistoryStack<T>,
  previousSnapshot: T,
  options: {
    nowMs?: number;
    maxDepth?: number;
    coalesceWindowMs?: number;
  } = {},
): HistoryStack<T> {
  const nowMs = options.nowMs ?? Date.now();
  const maxDepth = Math.max(1, options.maxDepth ?? DEFAULT_HISTORY_LIMIT);
  const coalesceWindowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;

  if (
    stack.past.length > 0 &&
    shouldCoalesceHistoryEdit(stack.lastPushAt, nowMs, coalesceWindowMs)
  ) {
    return {
      past: stack.past,
      future: [],
      lastPushAt: nowMs,
    };
  }

  const nextPast =
    stack.past.length >= maxDepth
      ? [...stack.past.slice(stack.past.length - maxDepth + 1), previousSnapshot]
      : [...stack.past, previousSnapshot];

  return {
    past: nextPast,
    future: [],
    lastPushAt: nowMs,
  };
}

export function stepUndo<T>(
  stack: HistoryStack<T>,
  currentSnapshot: T,
  maxDepth: number = DEFAULT_HISTORY_LIMIT,
): { stack: HistoryStack<T>; value: T } | null {
  if (stack.past.length === 0) return null;
  const previous = stack.past[stack.past.length - 1];
  const nextPast = stack.past.slice(0, -1);
  const nextFuture = [currentSnapshot, ...stack.future].slice(0, Math.max(1, maxDepth));
  return {
    value: previous,
    stack: {
      past: nextPast,
      future: nextFuture,
      lastPushAt: 0,
    },
  };
}

export function stepRedo<T>(
  stack: HistoryStack<T>,
  currentSnapshot: T,
  maxDepth: number = DEFAULT_HISTORY_LIMIT,
): { stack: HistoryStack<T>; value: T } | null {
  if (stack.future.length === 0) return null;
  const next = stack.future[0];
  const nextFuture = stack.future.slice(1);
  const nextPast = [...stack.past, currentSnapshot].slice(-Math.max(1, maxDepth));
  return {
    value: next,
    stack: {
      past: nextPast,
      future: nextFuture,
      lastPushAt: 0,
    },
  };
}
