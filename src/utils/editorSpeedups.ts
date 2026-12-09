import type {
  CaptionChunk,
  ChibiProject,
  DriveEpisodeSummary,
  ParallaxType,
  StoryboardShot,
  TransitionType,
} from '../types/studio';
import { auditVerbatimCaptions } from './captionAligner';

export interface ShotStyleClipboard {
  camera: StoryboardShot['camera'];
  fg_parallax: ParallaxType;
  transition: TransitionType;
}

export interface PreFlightDeepLink {
  step: number;
  gateId: 'vo' | 'captions' | 'assets' | 'alpha';
  spriteId?: string;
  setId?: string;
  shotIndex?: number;
  captionIndex?: number;
  section?: 'vo_upload' | 'captions';
  summary?: string;
}

/**
 * Reorders a shot from `fromIndex` to `toIndex` while keeping all shots
 * contiguous from the original first shot start time and preserving each shot's duration.
 */
export function reorderShots(
  shots: StoryboardShot[],
  fromIndex: number,
  toIndex: number,
): StoryboardShot[] {
  if (
    shots.length < 2 ||
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= shots.length ||
    toIndex >= shots.length
  ) {
    return shots;
  }

  const next = shots.map((s) => structuredClone(s));
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);

  let cursor = Number(Math.max(0, shots[0]?.start ?? 0).toFixed(2));
  return next.map((shot) => {
    const dur = Math.max(0.6, Number((shot.end - shot.start).toFixed(2)));
    const start = Number(cursor.toFixed(2));
    const end = Number((start + dur).toFixed(2));
    cursor = end;
    return { ...shot, start, end };
  });
}

/**
 * Duplicates the shot at `sourceIndex` right after it and reflows contiguous shot timings.
 */
export function duplicateShotInline(
  shots: StoryboardShot[],
  sourceIndex: number,
): { shots: StoryboardShot[]; insertedIndex: number; totalDuration: number } {
  if (sourceIndex < 0 || sourceIndex >= shots.length) {
    const maxEnd = shots.reduce((m, s) => Math.max(m, s.end), 0);
    return { shots, insertedIndex: Math.max(0, sourceIndex), totalDuration: maxEnd };
  }
  const source = shots[sourceIndex];
  const copy = structuredClone(source);
  const next = shots.map((s) => structuredClone(s));
  const insertedIndex = sourceIndex + 1;
  next.splice(insertedIndex, 0, copy);

  let cursor = Number(Math.max(0, shots[0]?.start ?? 0).toFixed(2));
  const reflowed = next.map((shot) => {
    const dur = Math.max(0.6, Number((shot.end - shot.start).toFixed(2)));
    const start = Number(cursor.toFixed(2));
    const end = Number((start + dur).toFixed(2));
    cursor = end;
    return { ...shot, start, end };
  });
  return {
    shots: reflowed,
    insertedIndex,
    totalDuration: Number(cursor.toFixed(2)),
  };
}

export function extractShotStyle(shot: StoryboardShot): ShotStyleClipboard {
  return {
    camera: {
      zoom: [...shot.camera.zoom] as [number, number],
      pan_x: shot.camera.pan_x ? ([...shot.camera.pan_x] as [number, number]) : [0, 0],
      pan_y: shot.camera.pan_y ? ([...shot.camera.pan_y] as [number, number]) : [0, 0],
      ease: shot.camera.ease || 'linear',
      preset: shot.camera.preset,
    },
    fg_parallax: shot.fg_parallax || 'none',
    transition: shot.transition || 'cut',
  };
}

export function applyShotStyleToShot(
  shot: StoryboardShot,
  style: ShotStyleClipboard,
): StoryboardShot {
  return {
    ...shot,
    camera: {
      zoom: [...style.camera.zoom] as [number, number],
      pan_x: style.camera.pan_x ? ([...style.camera.pan_x] as [number, number]) : [0, 0],
      pan_y: style.camera.pan_y ? ([...style.camera.pan_y] as [number, number]) : [0, 0],
      ease: style.camera.ease || 'linear',
      preset: style.camera.preset,
    },
    fg_parallax: style.fg_parallax,
    transition: style.transition,
  };
}

export function applyShotStyleToAll(
  shots: StoryboardShot[],
  sourceIndex: number,
): StoryboardShot[] {
  const source = shots[sourceIndex];
  if (!source) return shots;
  const style = extractShotStyle(source);
  return shots.map((shot) => applyShotStyleToShot(shot, style));
}

export function pasteShotStyleToIndex(
  shots: StoryboardShot[],
  targetIndex: number,
  style: ShotStyleClipboard,
): StoryboardShot[] {
  if (targetIndex < 0 || targetIndex >= shots.length) return shots;
  return shots.map((shot, idx) =>
    idx === targetIndex ? applyShotStyleToShot(shot, style) : shot,
  );
}

/**
 * Updates a caption chunk's text inline and redistributes per-word karaoke timestamps
 * cleanly across the chunk's existing [start, end] window.
 */
export function editCaptionChunkText(
  captions: CaptionChunk[],
  captionIndex: number,
  nextText: string,
): CaptionChunk[] {
  if (captionIndex < 0 || captionIndex >= captions.length) return captions;
  const cleaned = nextText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return captions;

  return captions.map((cap, idx) => {
    if (idx !== captionIndex) return cap;
    const rawWords = cleaned.split(' ').filter(Boolean);
    const totalSpan = Math.max(0.2, cap.end - cap.start);
    const totalChars = Math.max(
      1,
      rawWords.reduce((sum, w) => sum + Math.max(1, w.length), 0),
    );
    let cursor = cap.start;
    const words = rawWords.map((w, wi) => {
      const weight = Math.max(1, w.length) / totalChars;
      const start = Number(cursor.toFixed(3));
      const end =
        wi === rawWords.length - 1
          ? Number(cap.end.toFixed(3))
          : Number(Math.min(cap.end, cursor + totalSpan * weight).toFixed(3));
      cursor = end;
      return { w, start, end };
    });
    return {
      ...cap,
      text: cleaned,
      words,
    };
  });
}

export function nudgeCanvasCoords(
  x: number,
  y: number,
  dx: number,
  dy: number,
  bounds: { minX?: number; maxX?: number; minY?: number; maxY?: number } = {},
): { x: number; y: number } {
  const minX = bounds.minX ?? 80;
  const maxX = bounds.maxX ?? 1840;
  const minY = bounds.minY ?? 80;
  const maxY = bounds.maxY ?? 1060;
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x + dx))),
    y: Math.round(Math.max(minY, Math.min(maxY, y + dy))),
  };
}

/**
 * Returns true when local edits are newer than the last Google Drive sync
 * (or when connected to Drive and the active episode has never been synced yet).
 */
export function hasUnsyncedDriveChanges(
  project: ChibiProject,
  driveConnected: boolean,
): boolean {
  if (!driveConnected) return false;
  const syncedAt = project.driveSync?.lastSyncedAt;
  if (!syncedAt) return true;
  const syncedMs = Date.parse(syncedAt);
  const updatedMs = Date.parse(project.updatedAt);
  if (!Number.isFinite(syncedMs) || !Number.isFinite(updatedMs)) return false;
  return updatedMs - syncedMs > 1500;
}

/**
 * Detects whether a Google Drive error indicates an expired or revoked OAuth token.
 */
export function isDriveAuthExpiredError(errOrMessage: unknown): boolean {
  const msg =
    typeof errOrMessage === 'string'
      ? errOrMessage
      : errOrMessage instanceof Error
        ? errOrMessage.message
        : String(errOrMessage || '');
  const lower = msg.toLowerCase();
  return (
    /\b401\b/.test(lower) ||
    lower.includes('invalid credentials') ||
    lower.includes('invalid_token') ||
    lower.includes('token expired') ||
    lower.includes('session expired') ||
    lower.includes('unauthorized') ||
    lower.includes('authentication credentials') ||
    lower.includes('reconnect google drive')
  );
}

export type ProjectSortMode = 'recent' | 'az';

export function filterAndSortLocalProjects(
  projects: ChibiProject[],
  query: string,
  sortMode: ProjectSortMode,
): ChibiProject[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? projects.filter((p) => {
        const hay = `${p.name} ${p.storyBible.story_title || ''} ${p.track || ''}`.toLowerCase();
        return hay.includes(q);
      })
    : [...projects];

  return filtered.sort((a, b) => {
    if (sortMode === 'az') {
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    }
    const ta = Date.parse(a.updatedAt) || 0;
    const tb = Date.parse(b.updatedAt) || 0;
    return tb - ta;
  });
}

export function filterAndSortDriveEpisodes(
  episodes: DriveEpisodeSummary[],
  query: string,
  sortMode: ProjectSortMode,
): DriveEpisodeSummary[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? episodes.filter((ep) => {
        const hay = `${ep.title} ${ep.slug}`.toLowerCase();
        return hay.includes(q);
      })
    : [...episodes];

  return filtered.sort((a, b) => {
    if (sortMode === 'az') {
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    }
    const ta = Date.parse(a.updatedAt) || 0;
    const tb = Date.parse(b.updatedAt) || 0;
    return tb - ta;
  });
}

/**
 * Computes a direct deep-link fix target for each Step 9 Pre-Flight gate so
 * clicking "Fix" lands right on the exact failing sprite, missing scene/shot, or overlapping caption.
 */
export function findPreFlightFixTarget(
  project: ChibiProject,
  gateId: 'vo' | 'captions' | 'assets' | 'alpha',
): PreFlightDeepLink {
  if (gateId === 'vo') {
    return {
      step: 3,
      gateId,
      section: 'vo_upload',
      summary: 'Upload VO',
    };
  }

  if (gateId === 'alpha') {
    const failing = Object.values(project.sprites).find((s) => !s.audit.passed);
    if (failing) {
      return {
        step: 6,
        gateId,
        spriteId: failing.id,
        summary: failing.label || failing.id,
      };
    }
    const firstSprite = Object.values(project.sprites)[0];
    return {
      step: 6,
      gateId,
      spriteId: firstSprite?.id,
      summary: firstSprite?.label || 'Cast Sprites',
    };
  }

  if (gateId === 'assets') {
    for (let i = 0; i < project.storyboard.shots.length; i++) {
      const shot = project.storyboard.shots[i];
      if (!project.sets[shot.bg]) {
        return {
          step: 5,
          gateId,
          setId: shot.bg,
          shotIndex: i,
          summary: `Scene "${shot.bg}" (Shot ${i + 1})`,
        };
      }
      for (const actor of shot.actors) {
        if (!project.sprites[actor.id]) {
          return {
            step: 8,
            gateId,
            shotIndex: i,
            spriteId: actor.id,
            summary: `Shot ${i + 1} (${actor.id})`,
          };
        }
      }
    }
    return {
      step: 8,
      gateId,
      shotIndex: 0,
      summary: 'Shot 1',
    };
  }

  // gateId === 'captions'
  const captions = project.storyboard.captions || [];
  for (let i = 1; i < captions.length; i++) {
    if (captions[i].start < captions[i - 1].end - 0.001) {
      return {
        step: 3,
        gateId,
        section: 'captions',
        captionIndex: i,
        summary: `Overlap #${i + 1}`,
      };
    }
  }
  const audit = auditVerbatimCaptions(project.vo.segments, captions);
  if (audit.missingWords.length > 0) {
    return {
      step: 3,
      gateId,
      section: 'captions',
      captionIndex: 0,
      summary: `${audit.missingWords.length} missing word${audit.missingWords.length === 1 ? '' : 's'}`,
    };
  }
  return {
    step: 3,
    gateId,
    section: 'captions',
    summary: 'Captions',
  };
}
