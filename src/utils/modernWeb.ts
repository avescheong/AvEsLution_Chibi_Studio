/**
 * Modern Web Platform Utilities aligned with Google Chrome Modern Web Guidance:
 * - IME-safe Enter key detection (C/J/K composition safety)
 * - Synchronized `color-scheme` meta + root CSS property for Dark/Light FOUC prevention
 * - View Transitions API (`document.startViewTransition`) with reduced-motion guard
 * - Main-thread task yielding via `scheduler.yield()` with `setTimeout` fallback
 * - Native top-layer `<dialog>` + ARIA modal detection for global hotkey isolation
 */

export interface KeyboardEventLike {
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: {
    isComposing?: boolean;
    keyCode?: number;
  };
}

/**
 * Returns true when an Input Method Editor (IME) is actively composing characters
 * (e.g. Japanese, Chinese, Korean). Handlers acting on `Enter` must ignore these events
 * so pressing Enter to confirm an IME candidate never prematurely submits a form/input.
 */
export function isImeComposingEvent(event: KeyboardEventLike | null | undefined): boolean {
  if (!event) return false;
  if (event.isComposing === true) return true;
  if (event.nativeEvent?.isComposing === true) return true;
  if (event.keyCode === 229 || event.nativeEvent?.keyCode === 229) return true;
  return false;
}

/**
 * Keeps `<meta name="color-scheme">` and `document.documentElement.style.colorScheme`
 * synchronized with the active theme so native controls, scrollbars, and form widgets match.
 */
export function syncDocumentColorScheme(
  theme: 'light' | 'dark',
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): void {
  if (!doc) return;
  doc.documentElement.classList.toggle('dark', theme === 'dark');
  doc.documentElement.style.colorScheme = theme;
  let meta = doc.querySelector('meta[name="color-scheme"]');
  if (!meta && doc.head) {
    meta = doc.createElement('meta');
    meta.setAttribute('name', 'color-scheme');
    doc.head.appendChild(meta);
  }
  if (meta) {
    meta.setAttribute('content', theme);
  }
}

interface ViewTransitionDocument {
  startViewTransition?: (callback: () => void | Promise<void>) => { finished?: Promise<void> };
}

/**
 * Wraps a same-document SPA UI transition in `document.startViewTransition()` when supported
 * and the user has not requested reduced motion, falling back synchronously otherwise.
 */
export function runWithViewTransition(
  update: () => void,
  doc: ViewTransitionDocument | undefined = typeof document !== 'undefined'
    ? (document as unknown as ViewTransitionDocument)
    : undefined,
  win: { matchMedia?: (query: string) => { matches: boolean } } | undefined = typeof window !==
  'undefined'
    ? window
    : undefined,
): boolean {
  const prefersReducedMotion = Boolean(
    win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches,
  );
  if (!prefersReducedMotion && typeof doc?.startViewTransition === 'function') {
    try {
      doc.startViewTransition(() => {
        update();
      });
      return true;
    } catch {
      update();
      return false;
    }
  }
  update();
  return false;
}

interface SchedulerLike {
  yield?: () => Promise<void>;
}

/**
 * Yields control back to the browser main thread during long client-side batches
 * (e.g. bulk chroma keying or multi-file import) using `scheduler.yield()` when available
 * to preserve crisp Interaction to Next Paint (INP) responsiveness.
 */
export async function yieldToMainThread(
  globalObj: { scheduler?: SchedulerLike } = globalThis as unknown as {
    scheduler?: SchedulerLike;
  },
): Promise<'scheduler.yield' | 'timeout'> {
  if (typeof globalObj?.scheduler?.yield === 'function') {
    await globalObj.scheduler.yield();
    return 'scheduler.yield';
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  return 'timeout';
}

/**
 * Returns true if any native modal `<dialog open>` or ARIA modal dialog other than
 * `excludeTestId` is currently open in the document.
 */
export function hasOpenForeignModal(
  excludeTestId?: string,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): boolean {
  if (!doc) return false;
  const openModals = Array.from(
    doc.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]'),
  );
  return openModals.some((el) => !excludeTestId || el.getAttribute('data-testid') !== excludeTestId);
}
