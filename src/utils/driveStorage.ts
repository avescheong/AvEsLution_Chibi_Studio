import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ChibiProject,
  DriveEpisodeSummary,
  EpisodeManifestV43,
  RenderReceipt,
  SetAsset,
  SpriteAsset,
  StoryBible,
  StoryboardV43,
} from '../types/studio';
import { DEFAULT_ALPHA_CONFIG } from './alphaProcessor';
import {
  isValidDriveRootFolderId,
  sanitizeDriveFolderName,
  sanitizeEpisodeSlug,
} from './episodeManifest';

export const DRIVE_OAUTH_SCOPES = ['https://www.googleapis.com/auth/drive'];
const DRIVE_ROOT_PREF_KEY = 'aveslution_drive_root_folder_v1';

export interface DriveRootFolderPref {
  id: string;
  name: string;
}

export function getSelectedDriveRootFolder(): DriveRootFolderPref | null {
  try {
    const raw = localStorage.getItem(DRIVE_ROOT_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DriveRootFolderPref>;
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      isValidDriveRootFolderId(parsed.id) &&
      typeof parsed.name === 'string'
    ) {
      return { id: parsed.id.trim(), name: parsed.name.trim() || 'Drive Folder' };
    }
  } catch {
    // ignore corrupted local preference
  }
  return null;
}

export function setSelectedDriveRootFolder(pref: DriveRootFolderPref | null): void {
  try {
    if (!pref) {
      localStorage.removeItem(DRIVE_ROOT_PREF_KEY);
      return;
    }
    if (!isValidDriveRootFolderId(pref.id)) return;
    localStorage.setItem(
      DRIVE_ROOT_PREF_KEY,
      JSON.stringify({ id: pref.id.trim(), name: pref.name.trim() || 'Drive Folder' }),
    );
  } catch {
    // ignore storage quota errors
  }
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of DRIVE_OAUTH_SCOPES) {
  provider.addScope(scope);
}

// Keep OAuth access token strictly in JS memory (never localStorage/sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export interface DriveStatusSnapshot {
  connected: boolean;
  authMode: 'bearer_oauth' | 'service_account' | 'none';
  rootFolderId: string;
  rootFolderName: string | null;
  episodeCount: number;
  folderAccessible?: boolean;
  error?: string;
}

export interface DriveFolderBrowseResult {
  currentFolder: { id: string; name: string; parentId: string | null };
  folders: Array<{ id: string; name: string; modifiedTime?: string }>;
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthCleared?: () => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
    } else if (!isSigningIn) {
      if (!user) cachedAccessToken = null;
      onAuthCleared?.();
    }
  });
}

export async function signInWithGoogleDrive(): Promise<{
  user: User;
  accessToken: string;
}> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google sign-in completed, but no Drive access token was returned.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getDriveAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedAccessToken = null;
}

export async function signOutGoogleDrive(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

function buildAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra || {}) };
  if (cachedAccessToken) {
    headers.Authorization = `Bearer ${cachedAccessToken}`;
  }
  const selectedRoot = getSelectedDriveRootFolder();
  if (selectedRoot?.id) {
    headers['X-Drive-Root-Folder-Id'] = selectedRoot.id;
  }
  return headers;
}

function buildDriveApiError(
  res: Response,
  data: { error?: string } | null | undefined,
  fallback: string,
): Error {
  if (res.status === 401) {
    cachedAccessToken = null;
    const raw = data?.error ? `${data.error} (401)` : 'Google Drive session expired (401). Please reconnect Google Drive.';
    return new Error(raw);
  }
  return new Error(data?.error || fallback);
}

export async function fetchDriveStatus(): Promise<DriveStatusSnapshot> {
  const res = await fetch('/api/drive/status', {
    headers: buildAuthHeaders(),
  });
  const data = (await res.json()) as DriveStatusSnapshot;
  if (res.status === 401) {
    cachedAccessToken = null;
    return {
      ...data,
      connected: false,
      error: data?.error || 'Google Drive session expired (401). Please reconnect Google Drive.',
    };
  }
  return data;
}

export async function browseDriveFoldersClient(
  parentId = 'root',
): Promise<DriveFolderBrowseResult> {
  const safeParent = isValidDriveRootFolderId(parentId) ? parentId.trim() : 'root';
  const res = await fetch(`/api/drive/folders?parentId=${encodeURIComponent(safeParent)}`, {
    headers: buildAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw buildDriveApiError(res, data, 'Could not browse Google Drive folders.');
  }
  return data as DriveFolderBrowseResult;
}

export async function createDriveFolderClient(
  name: string,
  parentId = 'root',
): Promise<{ id: string; name: string; parentId: string }> {
  const safeName = sanitizeDriveFolderName(name);
  if (!safeName) {
    throw new Error('Please enter a valid folder name.');
  }
  const safeParent = isValidDriveRootFolderId(parentId) ? parentId.trim() : 'root';
  const res = await fetch('/api/drive/folders', {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ parentId: safeParent, name: safeName }),
  });
  const data = await res.json();
  if (!res.ok || !data?.folder) {
    throw buildDriveApiError(res, data, 'Could not create Google Drive folder.');
  }
  return data.folder as { id: string; name: string; parentId: string };
}

export async function listDriveEpisodesClient(): Promise<DriveEpisodeSummary[]> {
  const res = await fetch('/api/drive/episodes', {
    headers: buildAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw buildDriveApiError(res, data, 'Could not list Google Drive episodes.');
  }
  return Array.isArray(data.episodes) ? (data.episodes as DriveEpisodeSummary[]) : [];
}

async function fetchProxyAsDataUrl(proxyUrl: string): Promise<string | undefined> {
  try {
    const res = await fetch(proxyUrl, { headers: buildAuthHeaders() });
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export async function loadDriveEpisodeAsProject(
  slug: string,
  baseTemplate: ChibiProject,
): Promise<ChibiProject> {
  const safeSlug = sanitizeEpisodeSlug(slug);
  const res = await fetch(`/api/drive/episodes/${encodeURIComponent(safeSlug)}`, {
    headers: buildAuthHeaders(),
  });
  const data = await res.json();
  if (!res.ok) {
    throw buildDriveApiError(res, data, `Failed to open '${safeSlug}' from Google Drive.`);
  }

  const manifest = (data.manifest || null) as EpisodeManifestV43 | null;
  const storyBible = (data.storyBible || baseTemplate.storyBible) as StoryBible;
  const storyboard = (data.storyboard || baseTemplate.storyboard) as StoryboardV43;
  const voManifest = (data.voManifest || null) as {
    voice?: ChibiProject['vo']['voice'];
    silence_remove?: boolean;
    max_words?: number;
    max_chars?: number;
    lead_in_ms?: number;
    segments?: Array<{ id: number; text: string; gap_after?: number; duration?: number; file?: string }>;
  } | null;

  const spriteProxyMap = (data.assetProxyUrls?.sprites || {}) as Record<
    string,
    { url: string; fileId: string; path: string; sha256?: string }
  >;
  const setProxyMap = (data.assetProxyUrls?.sets || {}) as Record<
    string,
    { url: string; fileId: string; path: string; sha256?: string }
  >;

  const sprites: Record<string, SpriteAsset> = {};
  for (const [id, info] of Object.entries(spriteProxyMap)) {
    const dataUrl = await fetchProxyAsDataUrl(info.url);
    const charMeta = storyBible.characters?.find((c) => c.id === id);
    sprites[id] = {
      id,
      label: (charMeta?.name || id).toUpperCase(),
      cleanDataUrl: dataUrl,
      rawDataUrl: dataUrl,
      assetPath: info.path,
      driveFileId: info.fileId,
      sha256: info.sha256,
      naturalFacing: manifest?.sprites?.[id]?.naturalFacing === -1 ? -1 : 1,
      config: { ...DEFAULT_ALPHA_CONFIG },
      audit: {
        passed: manifest?.sprites?.[id]?.alphaAuditPassed ?? true,
        status: (manifest?.sprites?.[id]?.alphaAuditPassed ?? true) ? 'PASS' : 'FAIL',
        keyDetected: manifest?.sprites?.[id]?.chroma === '#FF00FF' ? 'magenta' : 'green',
        rimSpillPixels: 0,
        rimSpillPct: 0,
        whiteHaloPct: 0,
        eyeZonePreserved: true,
        trappedPocketsRemoved: 0,
        notes: ['Loaded from Google Drive workspace.'],
      },
      source: 'uploaded',
    };
  }

  const sets: Record<string, SetAsset> = {};
  for (const [id, info] of Object.entries(setProxyMap)) {
    const dataUrl = await fetchProxyAsDataUrl(info.url);
    const locMeta = storyBible.locations?.find((l) => l.id === id);
    sets[id] = {
      id,
      name: locMeta?.name || id,
      lighting: locMeta?.lighting === 'night' ? 'night' : 'day',
      dataUrl,
      assetPath: info.path,
      driveFileId: info.fileId,
      sha256: info.sha256,
      source: 'uploaded',
    };
  }

  let masterAudioDataUrl: string | undefined;
  let masterAudioFileName: string | undefined;
  if (data.assetProxyUrls?.masterVo?.url) {
    masterAudioDataUrl = await fetchProxyAsDataUrl(data.assetProxyUrls.masterVo.url);
    masterAudioFileName = data.assetProxyUrls.masterVo.name;
  }

  const aspectRaw = manifest?.format?.aspectRatio;
  const aspectRatio: ChibiProject['format']['aspectRatio'] =
    aspectRaw === '16:9' || aspectRaw === '9:16' ? aspectRaw : 'dual';
  const rawDur = Number(
    manifest?.format?.targetDurationSec ||
      storyboard.meta?.duration ||
      baseTemplate.format.runtimeSec,
  );
  const presets: Array<ChibiProject['format']['runtimeSec']> = [60, 90, 120, 180, 300];
  const runtimeSec = presets.reduce((best, candidate) =>
    Math.abs(candidate - rawDur) < Math.abs(best - rawDur) ? candidate : best,
  );

  return {
    ...baseTemplate,
    id: `drive-${safeSlug}`,
    name: manifest?.title || storyboard.meta?.title || safeSlug,
    updatedAt: manifest?.updatedAt || new Date().toISOString(),
    format: {
      ...baseTemplate.format,
      aspectRatio,
      runtimeSec,
      fps: manifest?.format?.fps || storyboard.meta?.fps || baseTemplate.format.fps,
      exportShort: manifest?.format?.exportShort ?? baseTemplate.format.exportShort,
      maxShortDur: manifest?.format?.maxShortDur || baseTemplate.format.maxShortDur,
      shortCrf: manifest?.format?.shortCrf || baseTemplate.format.shortCrf,
    },
    storyBible,
    storyboard,
    sprites,
    sets,
    vo: {
      ...baseTemplate.vo,
      voice: voManifest?.voice || baseTemplate.vo.voice,
      silenceRemove: voManifest?.silence_remove ?? baseTemplate.vo.silenceRemove,
      maxWords: voManifest?.max_words || baseTemplate.vo.maxWords,
      maxChars: voManifest?.max_chars || baseTemplate.vo.maxChars,
      leadInMs: voManifest?.lead_in_ms ?? baseTemplate.vo.leadInMs,
      masterAudioDataUrl,
      masterAudioFileName,
      masterDurationSec: storyboard.meta?.duration || baseTemplate.vo.masterDurationSec,
      segments:
        Array.isArray(voManifest?.segments) && voManifest.segments.length > 0
          ? voManifest.segments.map((seg, idx) => ({
              id: seg.id || idx + 1,
              sceneTitle: `Beat ${idx + 1}`,
              text: seg.text || '',
              deliveryStyle: 'Clear Documentary Narration',
              gap_after: typeof seg.gap_after === 'number' ? seg.gap_after : 0.25,
              durationSec: typeof seg.duration === 'number' ? seg.duration : 4,
              silenceTrimmed: true,
            }))
          : baseTemplate.vo.segments,
    },
    driveSync: {
      slug: safeSlug,
      folderId: data.folderId,
      manifestFileId: data.manifestFileId,
      outputFolderId: data.outputFolderId,
      lastSyncedAt: manifest?.updatedAt || new Date().toISOString(),
      storageMode: 'drive',
      lastReceipt: (data.latestReceipt || undefined) as RenderReceipt | undefined,
    },
  };
}

export class DriveConflictClientError extends Error {
  status = 409;
  slug: string;
  expectedUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteUpdatedBy?: string;

  constructor(params: {
    message?: string;
    slug: string;
    expectedUpdatedAt: string;
    remoteUpdatedAt: string;
    remoteUpdatedBy?: string;
  }) {
    super(
      params.message ||
        `Drive conflict on "${params.slug}": remote episode (${params.remoteUpdatedAt}) is newer than your last sync (${params.expectedUpdatedAt}).`,
    );
    this.name = 'DriveConflictClientError';
    this.slug = params.slug;
    this.expectedUpdatedAt = params.expectedUpdatedAt;
    this.remoteUpdatedAt = params.remoteUpdatedAt;
    this.remoteUpdatedBy = params.remoteUpdatedBy;
  }
}

export async function saveProjectToDrive(
  project: ChibiProject,
  options?: { forceOverwrite?: boolean },
): Promise<{
  slug: string;
  folderId: string;
  outputFolderId: string;
  manifestFileId: string;
  uploadedFiles: number;
  skippedUnchanged: number;
  archivedFiles?: string[];
  manifest: EpisodeManifestV43;
}> {
  const slug = sanitizeEpisodeSlug(
    project.driveSync?.slug || project.storyboard.meta.slug || project.name,
  );
  const forceOverwrite = Boolean(options?.forceOverwrite);
  const expectedUpdatedAt = forceOverwrite ? undefined : project.driveSync?.lastSyncedAt;
  const res = await fetch(`/api/drive/episodes/${encodeURIComponent(slug)}/save`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      project,
      expectedUpdatedAt,
      forceOverwrite,
    }),
  });
  const data = await res.json();
  if (res.status === 409 && data?.code === 'DRIVE_CONFLICT') {
    throw new DriveConflictClientError({
      message: data.error,
      slug: data.slug || slug,
      expectedUpdatedAt: data.expectedUpdatedAt || expectedUpdatedAt || 'unknown',
      remoteUpdatedAt: data.remoteUpdatedAt || 'unknown',
      remoteUpdatedBy: data.remoteUpdatedBy,
    });
  }
  if (!res.ok) {
    throw buildDriveApiError(res, data, 'Failed to save episode to Google Drive.');
  }
  return data;
}

export async function startDriveBackedRenderClient(
  slug: string,
  options?: {
    exportShort?: boolean;
    maxShortDur?: number;
    shortCrf?: number;
    workers?: number;
    makeDrivePreview?: boolean;
  },
): Promise<{
  jobId: string;
  mode: 'drive_backed';
  slug: string;
}> {
  const safeSlug = sanitizeEpisodeSlug(slug);
  const res = await fetch(`/api/drive/episodes/${encodeURIComponent(safeSlug)}/render`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      exportShort: options?.exportShort !== false,
      maxShortDur: options?.maxShortDur,
      shortCrf: options?.shortCrf,
      workers: options?.workers ?? 2,
      makeDrivePreview: options?.makeDrivePreview !== false,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data?.jobId) {
    throw buildDriveApiError(res, data, 'Failed to start Drive-backed 1080p MP4 render.');
  }
  return data as { jobId: string; mode: 'drive_backed'; slug: string };
}

export async function uploadRenderJobToDrive(
  slug: string,
  jobId: string,
): Promise<{
  outputFolderId: string;
  uploadedFiles: Record<string, string>;
  receipt?: RenderReceipt;
}> {
  const safeSlug = sanitizeEpisodeSlug(slug);
  const res = await fetch(
    `/api/drive/episodes/${encodeURIComponent(safeSlug)}/upload-render/${encodeURIComponent(jobId)}`,
    {
      method: 'POST',
      headers: buildAuthHeaders(),
    },
  );
  const data = await res.json();
  if (!res.ok) {
    throw buildDriveApiError(res, data, 'Failed to upload render outputs to Google Drive.');
  }
  return data;
}
