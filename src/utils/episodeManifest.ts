import type {
  ChibiProject,
  EpisodeManifestV43,
} from '../types/studio';
import { analyzeSmartChroma, auditIpSafeCharacters } from './chromaGuard';
import { auditVerbatimCaptions } from './captionAligner';

export const STUDIO_VERSION = '4.3.4';
export const EPISODE_MANIFEST_SCHEMA_VERSION = '4.3.1';

/**
 * Sanitizes an episode slug for Drive folders, local directories, and filenames.
 * Strictly allows lowercase alphanumeric, underscore, and hyphen (max 80 chars).
 */
export function sanitizeEpisodeSlug(raw: string, fallback = 'untitled_episode'): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 80);
  if (!cleaned || !/^[a-z0-9]/.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

/**
 * Validates a Google Drive file or folder ID format.
 */
export function isValidDriveFileId(rawId: string): boolean {
  return typeof rawId === 'string' && /^[a-zA-Z0-9_-]{10,128}$/.test(rawId);
}

/**
 * Validates a Google Drive root folder selector: either 'root' (My Drive) or a valid Drive folder ID.
 */
export function isValidDriveRootFolderId(rawId: string): boolean {
  if (typeof rawId !== 'string') return false;
  const trimmed = rawId.trim();
  return trimmed === 'root' || isValidDriveFileId(trimmed);
}

/**
 * Extracts a valid Google Drive folder ID from either a raw ID, 'root', or a Drive folder URL.
 * Returns null if the input is malformed or not a valid Drive folder reference.
 */
export function parseDriveFolderId(input: string): string | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (trimmed === 'root') return 'root';
  if (isValidDriveFileId(trimmed)) return trimmed;

  // Match https://drive.google.com/drive/folders/<ID> or /u/0/folders/<ID>
  const folderUrlMatch = trimmed.match(
    /^https?:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]{10,128})(?:[/?#].*)?$/i,
  );
  if (folderUrlMatch && isValidDriveFileId(folderUrlMatch[1])) {
    return folderUrlMatch[1];
  }
  // Match ?id=<ID> style Drive open links
  const openUrlMatch = trimmed.match(
    /^https?:\/\/drive\.google\.com\/open\?(?:.*&)?id=([a-zA-Z0-9_-]{10,128})(?:&.*|#.*)?$/i,
  );
  if (openUrlMatch && isValidDriveFileId(openUrlMatch[1])) {
    return openUrlMatch[1];
  }
  return null;
}

/**
 * Sanitizes a user-provided Google Drive folder name (1–80 chars, strips path separators/control chars).
 */
export function sanitizeDriveFolderName(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001f\u007f/\\<>:"|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

/**
 * Enforces Graft Rule 6 raw Drive upload MIME hygiene so Google Drive preserves
 * raw bytes and extensions instead of auto-converting Markdown/HTML/TOML.
 */
export function resolveDriveUploadMime(filename: string, fallbackMime = 'application/octet-stream'): string {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.md')) return 'application/x-markdown';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'application/octet-stream';
  if (lower.endsWith('.toml')) return 'application/toml';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.srt') || lower.endsWith('.vtt') || lower.endsWith('.txt')) return 'text/plain';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.py')) return 'text/x-python';
  return fallbackMime;
}

function inferImageExt(dataUrl?: string, assetPath?: string): string {
  const fromPath = (assetPath || '').match(/\.(png|jpg|jpeg|webp|svg)$/i)?.[1]?.toLowerCase();
  if (fromPath) return fromPath === 'jpeg' ? 'jpg' : fromPath;
  const fromMime = (dataUrl || '').match(/^data:image\/([a-z0-9+.-]+)/i)?.[1]?.toLowerCase();
  if (fromMime === 'jpeg' || fromMime === 'jpg') return 'jpg';
  if (fromMime === 'webp') return 'webp';
  if (fromMime === 'svg+xml') return 'svg';
  return 'png';
}

function inferAudioExt(fileName?: string, dataUrl?: string): string {
  const fromName = (fileName || '').match(/\.(mp3|wav|m4a|ogg|webm)$/i)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const fromMime = (dataUrl || '').match(/^data:audio\/([a-z0-9]+)/i)?.[1]?.toLowerCase();
  if (fromMime === 'mpeg') return 'mp3';
  if (fromMime === 'x-wav' || fromMime === 'wave') return 'wav';
  return fromMime || 'wav';
}

export interface ManifestBuildOptions {
  updatedBy?: 'studio-ui' | 'gemini-agent';
  spritePaths?: Record<string, { path: string; driveFileId?: string; sha256?: string }>;
  setPaths?: Record<string, { path: string; driveFileId?: string; sha256?: string }>;
  masterVoPath?: string;
  episodeFolderId?: string;
  outputFolderId?: string;
}

/**
 * Builds the lightweight (<50 KB) externalized episode.manifest.json (v4.3.1)
 * with zero inline base64 payloads so UI and AI agents can diff and co-edit cleanly.
 */
export function buildEpisodeManifest(
  project: ChibiProject,
  options: ManifestBuildOptions = {},
): EpisodeManifestV43 {
  const slug = sanitizeEpisodeSlug(
    project.driveSync?.slug || project.storyboard.meta.slug || project.name,
  );
  const aspectStr =
    project.format.aspectRatio === 'dual' ? '16:9+9:16' : project.format.aspectRatio;

  const spriteEntries: EpisodeManifestV43['sprites'] = {};
  for (const [id, sp] of Object.entries(project.sprites || {})) {
    const override = options.spritePaths?.[id];
    const charDef = project.storyBible.characters.find((c) => c.id === id);
    const chromaHex = charDef ? analyzeSmartChroma(charDef).hex : '#00FF00';
    const ext = inferImageExt(sp.cleanDataUrl || sp.rawDataUrl, sp.assetPath);
    const safeId = id.replace(/[^a-zA-Z0-9._-]/g, '_') || 'sprite';
    spriteEntries[id] = {
      path: override?.path || sp.assetPath || `sprites/${safeId}.${ext}`,
      ...(override?.driveFileId || sp.driveFileId
        ? { driveFileId: override?.driveFileId || sp.driveFileId }
        : {}),
      chroma: chromaHex,
      alphaAuditPassed: Boolean(sp.audit?.passed),
      naturalFacing: sp.naturalFacing === -1 ? -1 : 1,
      ...(override?.sha256 || sp.sha256 ? { sha256: override?.sha256 || sp.sha256 } : {}),
    };
  }

  const setEntries: EpisodeManifestV43['sets'] = {};
  for (const [id, st] of Object.entries(project.sets || {})) {
    const override = options.setPaths?.[id];
    const ext = inferImageExt(st.dataUrl, st.assetPath);
    const safeId = id.replace(/[^a-zA-Z0-9._-]/g, '_') || 'scene';
    setEntries[id] = {
      path: override?.path || st.assetPath || `sets/${safeId}.${ext}`,
      ...(override?.driveFileId || st.driveFileId
        ? { driveFileId: override?.driveFileId || st.driveFileId }
        : {}),
      ...(override?.sha256 || st.sha256 ? { sha256: override?.sha256 || st.sha256 } : {}),
    };
  }

  const masterVoExt = inferAudioExt(
    project.vo.masterAudioFileName,
    project.vo.masterAudioDataUrl,
  );
  const masterVoPath =
    options.masterVoPath ||
    (project.vo.masterAudioDataUrl ? `vo/master_voiceover.${masterVoExt}` : 'vo/master_vo.wav');

  const ipIssues = auditIpSafeCharacters(project.storyBible.characters || []);
  const spriteValues = Object.values(project.sprites || {});
  const alphaPass = spriteValues.length > 0 && spriteValues.every((s) => Boolean(s.audit?.passed));
  const captionAudit = auditVerbatimCaptions(
    project.vo.segments || [],
    project.storyboard.captions || [],
  );
  const shots = project.storyboard.shots || [];
  const shotsResolved =
    shots.length > 0 &&
    shots.every(
      (shot) =>
        Boolean(project.sets[shot.bg]) &&
        (shot.actors || []).every((actor) => Boolean(project.sprites[actor.id])),
    );

  return {
    schemaVersion: EPISODE_MANIFEST_SCHEMA_VERSION,
    slug,
    title: project.storyboard.meta.title || project.name,
    updatedAt: new Date().toISOString(),
    updatedBy: options.updatedBy || 'studio-ui',
    drive: {
      ...(options.episodeFolderId || project.driveSync?.folderId
        ? { episodeFolderId: options.episodeFolderId || project.driveSync?.folderId }
        : {}),
      ...(options.outputFolderId || project.driveSync?.outputFolderId
        ? { outputFolderId: options.outputFolderId || project.driveSync?.outputFolderId }
        : {}),
    },
    format: {
      aspectRatio: aspectStr,
      targetDurationSec: Number(project.format.runtimeSec || project.storyboard.meta.duration || 60),
      fps: Number(project.format.fps || project.storyboard.meta.fps || 30),
      exportShort: Boolean(project.format.exportShort),
      maxShortDur: Number(project.format.maxShortDur || 59.5),
      shortCrf: Number(project.format.shortCrf || 22),
    },
    files: {
      storyBible: 'story_bible.json',
      storyboard: 'storyboard.json',
      voManifest: 'vo_manifest.json',
      alignedCaptions: 'aligned_captions.json',
      masterVo: masterVoPath,
    },
    sprites: spriteEntries,
    sets: setEntries,
    qaGates: {
      ipSafeGuard: ipIssues.length === 0 ? 'pass' : 'fail',
      alphaAudit100: alphaPass ? 'pass' : 'fail',
      verbatimCaptionsZeroMissing: captionAudit.passed ? 'pass' : 'fail',
      shotAssetResolution: shotsResolved ? 'pass' : 'fail',
    },
  };
}
