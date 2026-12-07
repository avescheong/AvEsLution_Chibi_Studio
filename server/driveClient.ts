import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ChibiProject,
  DriveEpisodeSummary,
  EpisodeManifestV43,
  RenderReceipt,
} from '../src/types/studio.ts';
import {
  buildEpisodeManifest,
  isValidDriveFileId,
  isValidDriveRootFolderId,
  resolveDriveUploadMime,
  sanitizeDriveFolderName,
  sanitizeEpisodeSlug,
} from '../src/utils/episodeManifest.ts';
import { serializeStoryBibleForEngine } from '../src/utils/chromaGuard.ts';
import { serializeVoManifestForEngine } from '../src/utils/captionAligner.ts';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB (multiple of 256 KiB)

export const DEFAULT_DRIVE_ROOT_FOLDER_ID = '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

let cachedServiceToken: { token: string; expiresAt: number } | null = null;

function base64Url(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function loadServiceAccountCredentials(): ServiceAccountCreds | null {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();

  try {
    let parsed: unknown = null;
    if (rawJson) {
      if (rawJson.startsWith('{')) {
        parsed = JSON.parse(rawJson);
      } else if (fs.existsSync(rawJson)) {
        parsed = JSON.parse(fs.readFileSync(rawJson, 'utf8'));
      }
    } else if (keyPath && fs.existsSync(keyPath)) {
      parsed = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    }

    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as ServiceAccountCreds).client_email === 'string' &&
      typeof (parsed as ServiceAccountCreds).private_key === 'string'
    ) {
      return parsed as ServiceAccountCreds;
    }
  } catch {
    return null;
  }
  return null;
}

export function getConfiguredDriveRootFolderId(): string {
  const envId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim();
  if (envId && isValidDriveRootFolderId(envId)) {
    return envId;
  }
  return DEFAULT_DRIVE_ROOT_FOLDER_ID;
}

export function resolveEffectiveDriveRootFolderId(override?: string | null): string {
  if (typeof override === 'string' && override.trim() && isValidDriveRootFolderId(override.trim())) {
    return override.trim();
  }
  return getConfiguredDriveRootFolderId();
}

export function hasServiceAccountConfigured(): boolean {
  return Boolean(loadServiceAccountCredentials());
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/i);
  if (!match) return null;
  return match[1];
}

/**
 * Resolves a valid Google Drive OAuth access token:
 * 1. Client-side Firebase Google Sign-In Bearer token (preferred in AI Studio / browser sessions)
 * 2. Self-hosted Service Account JWT exchange (for Docker / headless deployments)
 */
export async function resolveDriveAccessToken(
  authHeader?: string,
): Promise<{ token: string; authMode: 'bearer_oauth' | 'service_account' } | null> {
  const bearer = extractBearerToken(authHeader);
  if (bearer) {
    return { token: bearer, authMode: 'bearer_oauth' };
  }

  const creds = loadServiceAccountCredentials();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedServiceToken && cachedServiceToken.expiresAt > nowSec + 60) {
    return { token: cachedServiceToken.token, authMode: 'service_account' };
  }

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/drive',
      aud: creds.token_uri || GOOGLE_TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const unsignedJwt = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signature = base64Url(signer.sign(creds.private_key));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetch(creds.token_uri || GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Service account token exchange failed (${tokenRes.status})`);
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error('Service account token response missing access_token');
  }
  cachedServiceToken = {
    token: tokenData.access_token,
    expiresAt: nowSec + Number(tokenData.expires_in || 3600),
  };
  return { token: cachedServiceToken.token, authMode: 'service_account' };
}

function escapeDriveQuery(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'");
}

async function driveJsonFetch<T>(
  url: string,
  token: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Google Drive API error ${res.status}: ${text.slice(0, 240)}`);
  }
  return (await res.json()) as T;
}

interface DriveFileMeta {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  size?: string;
}

async function findChildByName(
  parentId: string,
  name: string,
  token: string,
  mimeType?: string,
): Promise<DriveFileMeta | null> {
  const clauses = [
    `'${escapeDriveQuery(parentId)}' in parents`,
    `name = '${escapeDriveQuery(name)}'`,
    'trashed = false',
  ];
  if (mimeType) {
    clauses.push(`mimeType = '${escapeDriveQuery(mimeType)}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,size)',
    pageSize: '1',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveJsonFetch<{ files?: DriveFileMeta[] }>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    token,
  );
  return data.files?.[0] || null;
}

async function listChildren(
  parentId: string,
  token: string,
  mimeType?: string,
): Promise<DriveFileMeta[]> {
  const clauses = [`'${escapeDriveQuery(parentId)}' in parents`, 'trashed = false'];
  if (mimeType) {
    clauses.push(`mimeType = '${escapeDriveQuery(mimeType)}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,modifiedTime,size)',
    orderBy: 'modifiedTime desc',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveJsonFetch<{ files?: DriveFileMeta[] }>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    token,
  );
  return data.files || [];
}

async function ensureSubfolder(
  parentId: string,
  name: string,
  token: string,
): Promise<DriveFileMeta> {
  const existing = await findChildByName(parentId, name, token, DRIVE_FOLDER_MIME);
  if (existing) return existing;

  return driveJsonFetch<DriveFileMeta>(`${DRIVE_API_BASE}/files?supportsAllDrives=true`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: DRIVE_FOLDER_MIME,
      parents: [parentId],
    }),
  });
}

async function downloadDriveJson<T>(fileId: string, token: string): Promise<T | null> {
  if (!isValidDriveFileId(fileId)) return null;
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Uploads or updates a file in Drive using multipart upload (<= 5 MB)
 * or Drive API v3 resumable chunked upload (8 MB chunks) for large media/MP4s.
 */
export async function uploadBufferToDrive(options: {
  parentId: string;
  name: string;
  data: Buffer;
  token: string;
  mimeType?: string;
}): Promise<DriveFileMeta> {
  const mimeType = resolveDriveUploadMime(options.name, options.mimeType);
  const existing = await findChildByName(options.parentId, options.name, options.token);

  // Use resumable upload for files larger than 4 MB (covers all large MP4s cleanly)
  if (options.data.length > 4 * 1024 * 1024) {
    const initUrl = existing
      ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existing.id)}?uploadType=resumable&supportsAllDrives=true`
      : `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&supportsAllDrives=true`;
    const metaBody = existing
      ? { name: options.name, mimeType }
      : { name: options.name, mimeType, parents: [options.parentId] };

    const initRes = await fetch(initUrl, {
      method: existing ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${options.token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(options.data.length),
      },
      body: JSON.stringify(metaBody),
    });
    if (!initRes.ok) {
      throw new Error(`Drive resumable init failed (${initRes.status})`);
    }
    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      throw new Error('Drive resumable init did not return upload Location header.');
    }

    let offset = 0;
    let finalMeta: DriveFileMeta | null = null;
    while (offset < options.data.length) {
      const end = Math.min(offset + RESUMABLE_CHUNK_BYTES, options.data.length);
      const chunk = options.data.subarray(offset, end);
      const putRes = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(chunk.length),
          'Content-Range': `bytes ${offset}-${end - 1}/${options.data.length}`,
        },
        body: new Uint8Array(chunk),
      });
      if (putRes.status === 308) {
        offset = end;
        continue;
      }
      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        throw new Error(`Drive resumable chunk failed (${putRes.status}): ${errText.slice(0, 200)}`);
      }
      finalMeta = (await putRes.json()) as DriveFileMeta;
      break;
    }
    if (!finalMeta) {
      throw new Error('Drive resumable upload finished without file metadata.');
    }
    return finalMeta;
  }

  // Multipart upload for JSON/manifests/sprites/sets/previews <= 4 MB
  const boundary = `aveslution_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = existing
    ? { name: options.name, mimeType }
    : { name: options.name, mimeType, parents: [options.parentId] };

  const headPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const tailPart = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([headPart, options.data, tailPart]);

  const url = existing
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existing.id)}?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,size`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,modifiedTime,size`;

  return driveJsonFetch<DriveFileMeta>(url, options.token, {
    method: existing ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: new Uint8Array(body),
  });
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function decodeDataUrlBuffer(dataUrl: string): { buffer: Buffer; mime: string } | null {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) return null;
  const mime = match[1] || 'application/octet-stream';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  try {
    return {
      buffer: isBase64 ? Buffer.from(payload, 'base64') : Buffer.from(decodeURIComponent(payload), 'utf8'),
      mime,
    };
  } catch {
    return null;
  }
}

export async function getDriveStatus(
  authHeader?: string,
  rootFolderIdOverride?: string | null,
): Promise<{
  connected: boolean;
  authMode: 'bearer_oauth' | 'service_account' | 'none';
  rootFolderId: string;
  rootFolderName: string | null;
  episodeCount: number;
  folderAccessible: boolean;
  error?: string;
}> {
  const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdOverride);
  let resolved: { token: string; authMode: 'bearer_oauth' | 'service_account' } | null = null;
  try {
    resolved = await resolveDriveAccessToken(authHeader);
  } catch (err) {
    return {
      connected: false,
      authMode: 'none',
      rootFolderId,
      rootFolderName: null,
      episodeCount: 0,
      folderAccessible: false,
      error: err instanceof Error ? err.message : 'Drive authentication failed.',
    };
  }

  if (!resolved) {
    return {
      connected: false,
      authMode: 'none',
      rootFolderId,
      rootFolderName: null,
      episodeCount: 0,
      folderAccessible: false,
    };
  }

  try {
    const rootMeta = await driveJsonFetch<DriveFileMeta>(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(rootFolderId)}?fields=id,name,mimeType&supportsAllDrives=true`,
      resolved.token,
    );
    const episodesFolder = await findChildByName(
      rootMeta.id || rootFolderId,
      'episodes',
      resolved.token,
      DRIVE_FOLDER_MIME,
    );
    const epFolders = episodesFolder
      ? await listChildren(episodesFolder.id, resolved.token, DRIVE_FOLDER_MIME)
      : [];
    return {
      connected: true,
      authMode: resolved.authMode,
      rootFolderId: rootFolderId === 'root' ? 'root' : rootMeta.id || rootFolderId,
      rootFolderName:
        rootFolderId === 'root' ? 'My Drive' : rootMeta.name || 'AvEsLuTion_Chibi_Studio',
      episodeCount: epFolders.length,
      folderAccessible: true,
    };
  } catch (err) {
    // If the user's token works on My Drive ('root'), keep them connected so they can pick a folder!
    try {
      await driveJsonFetch<DriveFileMeta>(
        `${DRIVE_API_BASE}/files/root?fields=id,name`,
        resolved.token,
      );
      return {
        connected: true,
        authMode: resolved.authMode,
        rootFolderId,
        rootFolderName: null,
        episodeCount: 0,
        folderAccessible: false,
        error: 'Choose or create a starting folder in your Google Drive below.',
      };
    } catch {
      return {
        connected: false,
        authMode: resolved.authMode,
        rootFolderId,
        rootFolderName: null,
        episodeCount: 0,
        folderAccessible: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Drive.',
      };
    }
  }
}

export interface DriveFolderItem {
  id: string;
  name: string;
  modifiedTime?: string;
}

export async function listDriveFolders(
  token: string,
  parentIdRaw?: string | null,
): Promise<{
  currentFolder: { id: string; name: string; parentId: string | null };
  folders: DriveFolderItem[];
}> {
  const parentId =
    parentIdRaw && isValidDriveRootFolderId(parentIdRaw) ? parentIdRaw.trim() : 'root';

  const currentMeta = await driveJsonFetch<DriveFileMeta & { parents?: string[] }>(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(parentId)}?fields=id,name,parents&supportsAllDrives=true`,
    token,
  );
  const queryParentId = parentId === 'root' ? 'root' : currentMeta.id || parentId;
  const clauses = [
    `'${escapeDriveQuery(queryParentId)}' in parents`,
    `mimeType = '${DRIVE_FOLDER_MIME}'`,
    'trashed = false',
  ];
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,modifiedTime)',
    orderBy: 'name',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveJsonFetch<{ files?: DriveFolderItem[] }>(
    `${DRIVE_API_BASE}/files?${params.toString()}`,
    token,
  );

  return {
    currentFolder: {
      id: parentId === 'root' ? 'root' : currentMeta.id || parentId,
      name: parentId === 'root' ? 'My Drive' : currentMeta.name || 'Folder',
      parentId: parentId === 'root' ? null : currentMeta.parents?.[0] || 'root',
    },
    folders: (data.files || []).map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTime: f.modifiedTime,
    })),
  };
}

export async function createDriveFolder(
  token: string,
  parentIdRaw: string | null | undefined,
  folderNameRaw: string,
): Promise<{ id: string; name: string; parentId: string }> {
  const parentId =
    parentIdRaw && isValidDriveRootFolderId(parentIdRaw) ? parentIdRaw.trim() : 'root';
  const safeName = sanitizeDriveFolderName(folderNameRaw);
  if (!safeName) {
    throw new Error('Please enter a valid folder name.');
  }
  const created = await ensureSubfolder(parentId, safeName, token);
  return {
    id: created.id,
    name: created.name || safeName,
    parentId,
  };
}

export async function listDriveEpisodes(
  token: string,
  rootFolderIdOverride?: string | null,
): Promise<DriveEpisodeSummary[]> {
  const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdOverride);
  const episodesFolder = await ensureSubfolder(rootFolderId, 'episodes', token);
  const subFolders = await listChildren(episodesFolder.id, token, DRIVE_FOLDER_MIME);

  const summaries: DriveEpisodeSummary[] = [];
  for (const folder of subFolders) {
    const manifestFile = await findChildByName(folder.id, 'episode.manifest.json', token);
    const manifest = manifestFile
      ? await downloadDriveJson<EpisodeManifestV43>(manifestFile.id, token)
      : null;

    let latestReceipt: RenderReceipt | undefined;
    const outputFolder = await findChildByName(folder.id, 'output', token, DRIVE_FOLDER_MIME);
    if (outputFolder) {
      const receiptFile = await findChildByName(outputFolder.id, 'RENDER_RECEIPT.json', token);
      if (receiptFile) {
        const parsedReceipt = await downloadDriveJson<RenderReceipt>(receiptFile.id, token);
        if (parsedReceipt) latestReceipt = parsedReceipt;
      }
    }

    summaries.push({
      slug: sanitizeEpisodeSlug(manifest?.slug || folder.name),
      title: manifest?.title || folder.name,
      folderId: folder.id,
      manifestFileId: manifestFile?.id,
      updatedAt: manifest?.updatedAt || folder.modifiedTime || new Date().toISOString(),
      updatedBy: manifest?.updatedBy,
      spriteCount: Object.keys(manifest?.sprites || {}).length,
      setCount: Object.keys(manifest?.sets || {}).length,
      durationSec: manifest?.format?.targetDurationSec,
      latestReceipt,
    });
  }
  return summaries;
}

export async function loadEpisodeFromDrive(
  slugRaw: string,
  token: string,
  rootFolderIdOverride?: string | null,
): Promise<{
  slug: string;
  folderId: string;
  manifestFileId?: string;
  outputFolderId?: string;
  manifest: EpisodeManifestV43 | null;
  storyBible: Record<string, any> | null;
  storyboard: Record<string, any> | null;
  voManifest: Record<string, any> | null;
  latestReceipt: RenderReceipt | null;
  assetProxyUrls: {
    sprites: Record<string, { url: string; fileId: string; path: string; sha256?: string }>;
    sets: Record<string, { url: string; fileId: string; path: string; sha256?: string }>;
    masterVo?: { url: string; fileId: string; name: string };
  };
} | null> {
  const slug = sanitizeEpisodeSlug(slugRaw);
  const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdOverride);
  const episodesFolder = await findChildByName(rootFolderId, 'episodes', token, DRIVE_FOLDER_MIME);
  if (!episodesFolder) return null;

  const epFolder = await findChildByName(episodesFolder.id, slug, token, DRIVE_FOLDER_MIME);
  if (!epFolder) return null;

  const [manifestFile, bibleFile, sbFile, voManifestFile, spritesFolder, setsFolder, voFolder, outputFolder] =
    await Promise.all([
      findChildByName(epFolder.id, 'episode.manifest.json', token),
      findChildByName(epFolder.id, 'story_bible.json', token),
      findChildByName(epFolder.id, 'storyboard.json', token),
      findChildByName(epFolder.id, 'vo_manifest.json', token),
      findChildByName(epFolder.id, 'sprites', token, DRIVE_FOLDER_MIME),
      findChildByName(epFolder.id, 'sets', token, DRIVE_FOLDER_MIME),
      findChildByName(epFolder.id, 'vo', token, DRIVE_FOLDER_MIME),
      findChildByName(epFolder.id, 'output', token, DRIVE_FOLDER_MIME),
    ]);

  const [manifest, storyBible, storyboard, voManifest] = await Promise.all([
    manifestFile ? downloadDriveJson<EpisodeManifestV43>(manifestFile.id, token) : Promise.resolve(null),
    bibleFile ? downloadDriveJson<Record<string, any>>(bibleFile.id, token) : Promise.resolve(null),
    sbFile ? downloadDriveJson<Record<string, any>>(sbFile.id, token) : Promise.resolve(null),
    voManifestFile ? downloadDriveJson<Record<string, any>>(voManifestFile.id, token) : Promise.resolve(null),
  ]);

  let latestReceipt: RenderReceipt | null = null;
  if (outputFolder) {
    const receiptFile = await findChildByName(outputFolder.id, 'RENDER_RECEIPT.json', token);
    if (receiptFile) {
      latestReceipt = await downloadDriveJson<RenderReceipt>(receiptFile.id, token);
    }
  }

  const spriteFiles = spritesFolder ? await listChildren(spritesFolder.id, token) : [];
  const setFiles = setsFolder ? await listChildren(setsFolder.id, token) : [];
  const voFiles = voFolder ? await listChildren(voFolder.id, token) : [];

  const spritesProxy: Record<string, { url: string; fileId: string; path: string; sha256?: string }> = {};
  for (const f of spriteFiles) {
    const id = path.parse(f.name).name;
    const manifestEntry = manifest?.sprites?.[id];
    spritesProxy[id] = {
      url: `/api/drive/asset/${encodeURIComponent(f.id)}`,
      fileId: f.id,
      path: `sprites/${f.name}`,
      sha256: manifestEntry?.sha256,
    };
  }
  for (const [id, entry] of Object.entries(manifest?.sprites || {})) {
    if (!spritesProxy[id] && entry.driveFileId && isValidDriveFileId(entry.driveFileId)) {
      spritesProxy[id] = {
        url: `/api/drive/asset/${encodeURIComponent(entry.driveFileId)}`,
        fileId: entry.driveFileId,
        path: entry.path,
        sha256: entry.sha256,
      };
    }
  }

  const setsProxy: Record<string, { url: string; fileId: string; path: string; sha256?: string }> = {};
  for (const f of setFiles) {
    const id = path.parse(f.name).name;
    const manifestEntry = manifest?.sets?.[id];
    setsProxy[id] = {
      url: `/api/drive/asset/${encodeURIComponent(f.id)}`,
      fileId: f.id,
      path: `sets/${f.name}`,
      sha256: manifestEntry?.sha256,
    };
  }
  for (const [id, entry] of Object.entries(manifest?.sets || {})) {
    if (!setsProxy[id] && entry.driveFileId && isValidDriveFileId(entry.driveFileId)) {
      setsProxy[id] = {
        url: `/api/drive/asset/${encodeURIComponent(entry.driveFileId)}`,
        fileId: entry.driveFileId,
        path: entry.path,
        sha256: entry.sha256,
      };
    }
  }

  const masterVoFile = voFiles.find((f) => /master_vo|master_voiceover/i.test(f.name)) || voFiles[0];

  return {
    slug,
    folderId: epFolder.id,
    manifestFileId: manifestFile?.id,
    outputFolderId: outputFolder?.id,
    manifest,
    storyBible,
    storyboard,
    voManifest,
    latestReceipt,
    assetProxyUrls: {
      sprites: spritesProxy,
      sets: setsProxy,
      masterVo: masterVoFile
        ? {
            url: `/api/drive/asset/${encodeURIComponent(masterVoFile.id)}`,
            fileId: masterVoFile.id,
            name: masterVoFile.name,
          }
        : undefined,
    },
  };
}

/**
 * Incremental SHA-256 diff save into Drive `episodes/<slug>/`:
 * skips re-uploading unchanged sprites/sets whose SHA-256 already matches Drive.
 */
export async function saveEpisodeToDrive(
  slugRaw: string,
  project: ChibiProject,
  token: string,
  rootFolderIdOverride?: string | null,
): Promise<{
  slug: string;
  folderId: string;
  outputFolderId: string;
  manifestFileId: string;
  uploadedFiles: number;
  skippedUnchanged: number;
  manifest: EpisodeManifestV43;
}> {
  const slug = sanitizeEpisodeSlug(slugRaw || project.storyboard.meta.slug || project.name);
  const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdOverride);
  const episodesFolder = await ensureSubfolder(rootFolderId, 'episodes', token);
  const epFolder = await ensureSubfolder(episodesFolder.id, slug, token);
  const [spritesFolder, setsFolder, voFolder, outputFolder] = await Promise.all([
    ensureSubfolder(epFolder.id, 'sprites', token),
    ensureSubfolder(epFolder.id, 'sets', token),
    ensureSubfolder(epFolder.id, 'vo', token),
    ensureSubfolder(epFolder.id, 'output', token),
  ]);

  // Load existing manifest so unchanged binary assets are skipped by SHA-256
  const existingManifestFile = await findChildByName(epFolder.id, 'episode.manifest.json', token);
  const existingManifest = existingManifestFile
    ? await downloadDriveJson<EpisodeManifestV43>(existingManifestFile.id, token)
    : null;

  let uploadedFiles = 0;
  let skippedUnchanged = 0;

  const spritePaths: Record<string, { path: string; driveFileId?: string; sha256?: string }> = {};
  for (const [id, sprite] of Object.entries(project.sprites || {})) {
    const src = sprite.cleanDataUrl || sprite.rawDataUrl;
    const prev = existingManifest?.sprites?.[id];
    if (src && src.startsWith('data:')) {
      const decoded = decodeDataUrlBuffer(src);
      if (!decoded) continue;
      const hash = sha256Buffer(decoded.buffer);
      const ext = decoded.mime.includes('jpeg') ? 'jpg' : decoded.mime.includes('webp') ? 'webp' : 'png';
      const safeName = `${id.replace(/[^a-zA-Z0-9._-]/g, '_') || 'sprite'}.${ext}`;
      if (prev && prev.sha256 === hash && prev.driveFileId) {
        spritePaths[id] = { path: `sprites/${safeName}`, driveFileId: prev.driveFileId, sha256: hash };
        skippedUnchanged++;
      } else {
        const up = await uploadBufferToDrive({
          parentId: spritesFolder.id,
          name: safeName,
          data: decoded.buffer,
          token,
          mimeType: decoded.mime,
        });
        spritePaths[id] = { path: `sprites/${safeName}`, driveFileId: up.id, sha256: hash };
        uploadedFiles++;
      }
    } else if (prev || sprite.driveFileId) {
      spritePaths[id] = {
        path: sprite.assetPath || prev?.path || `sprites/${id}.png`,
        driveFileId: sprite.driveFileId || prev?.driveFileId,
        sha256: sprite.sha256 || prev?.sha256,
      };
      skippedUnchanged++;
    }
  }

  const setPaths: Record<string, { path: string; driveFileId?: string; sha256?: string }> = {};
  for (const [id, setAsset] of Object.entries(project.sets || {})) {
    const src = setAsset.dataUrl;
    const prev = existingManifest?.sets?.[id];
    if (src && src.startsWith('data:')) {
      const decoded = decodeDataUrlBuffer(src);
      if (!decoded) continue;
      const hash = sha256Buffer(decoded.buffer);
      const ext = decoded.mime.includes('jpeg') ? 'jpg' : decoded.mime.includes('webp') ? 'webp' : 'png';
      const safeName = `${id.replace(/[^a-zA-Z0-9._-]/g, '_') || 'scene'}.${ext}`;
      if (prev && prev.sha256 === hash && prev.driveFileId) {
        setPaths[id] = { path: `sets/${safeName}`, driveFileId: prev.driveFileId, sha256: hash };
        skippedUnchanged++;
      } else {
        const up = await uploadBufferToDrive({
          parentId: setsFolder.id,
          name: safeName,
          data: decoded.buffer,
          token,
          mimeType: decoded.mime,
        });
        setPaths[id] = { path: `sets/${safeName}`, driveFileId: up.id, sha256: hash };
        uploadedFiles++;
      }
    } else if (prev || setAsset.driveFileId) {
      setPaths[id] = {
        path: setAsset.assetPath || prev?.path || `sets/${id}.jpg`,
        driveFileId: setAsset.driveFileId || prev?.driveFileId,
        sha256: setAsset.sha256 || prev?.sha256,
      };
      skippedUnchanged++;
    }
  }

  let masterVoPath = existingManifest?.files?.masterVo || 'vo/master_vo.wav';
  if (project.vo.masterAudioDataUrl && project.vo.masterAudioDataUrl.startsWith('data:')) {
    const decoded = decodeDataUrlBuffer(project.vo.masterAudioDataUrl);
    if (decoded) {
      const ext = decoded.mime.includes('mpeg') ? 'mp3' : decoded.mime.includes('webm') ? 'webm' : 'wav';
      const voName = `master_voiceover.${ext}`;
      masterVoPath = `vo/${voName}`;
      await uploadBufferToDrive({
        parentId: voFolder.id,
        name: voName,
        data: decoded.buffer,
        token,
        mimeType: decoded.mime,
      });
      uploadedFiles++;
    }
  }

  const manifest = buildEpisodeManifest(project, {
    updatedBy: 'studio-ui',
    spritePaths,
    setPaths,
    masterVoPath,
    episodeFolderId: epFolder.id,
    outputFolderId: outputFolder.id,
  });

  const storyBibleJson = JSON.stringify(serializeStoryBibleForEngine(project.storyBible), null, 2);
  const voManifestJson = JSON.stringify(serializeVoManifestForEngine(project.vo), null, 2);
  const storyboardJson = JSON.stringify(project.storyboard, null, 2);
  const alignedCaptionsJson = JSON.stringify(project.storyboard.captions || [], null, 2);
  const manifestJson = JSON.stringify(manifest, null, 2);

  const [manifestMeta] = await Promise.all([
    uploadBufferToDrive({
      parentId: epFolder.id,
      name: 'episode.manifest.json',
      data: Buffer.from(manifestJson, 'utf8'),
      token,
      mimeType: 'application/json',
    }),
    uploadBufferToDrive({
      parentId: epFolder.id,
      name: 'story_bible.json',
      data: Buffer.from(storyBibleJson, 'utf8'),
      token,
      mimeType: 'application/json',
    }),
    uploadBufferToDrive({
      parentId: epFolder.id,
      name: 'storyboard.json',
      data: Buffer.from(storyboardJson, 'utf8'),
      token,
      mimeType: 'application/json',
    }),
    uploadBufferToDrive({
      parentId: epFolder.id,
      name: 'vo_manifest.json',
      data: Buffer.from(voManifestJson, 'utf8'),
      token,
      mimeType: 'application/json',
    }),
    uploadBufferToDrive({
      parentId: epFolder.id,
      name: 'aligned_captions.json',
      data: Buffer.from(alignedCaptionsJson, 'utf8'),
      token,
      mimeType: 'application/json',
    }),
  ]);
  uploadedFiles += 5;

  return {
    slug,
    folderId: epFolder.id,
    outputFolderId: outputFolder.id,
    manifestFileId: manifestMeta.id,
    uploadedFiles,
    skippedUnchanged,
    manifest,
  };
}

/**
 * Uploads all completed render outputs (MP4 master, 9:16 Short, <6.4 MB preview,
 * contact sheet, alpha audit sheet, captions.srt, and RENDER_RECEIPT.json) to
 * `episodes/<slug>/output/` in Google Drive using resumable uploads for >4 MB files.
 */
export async function uploadRenderOutputsToDrive(options: {
  slug: string;
  outDir: string;
  token: string;
  receipt?: RenderReceipt;
  rootFolderId?: string | null;
}): Promise<{
  outputFolderId: string;
  uploadedFiles: Record<string, string>;
  receipt?: RenderReceipt;
}> {
  const slug = sanitizeEpisodeSlug(options.slug);
  const rootFolderId = resolveEffectiveDriveRootFolderId(options.rootFolderId);
  const episodesFolder = await ensureSubfolder(rootFolderId, 'episodes', options.token);
  const epFolder = await ensureSubfolder(episodesFolder.id, slug, options.token);
  const outputFolder = await ensureSubfolder(epFolder.id, 'output', options.token);

  const uploadedFiles: Record<string, string> = {};
  const entries = fs.existsSync(options.outDir) ? fs.readdirSync(options.outDir) : [];

  for (const name of entries) {
    if (name === 'RENDER_RECEIPT.json') continue;
    const fullPath = path.resolve(options.outDir, name);
    if (!fullPath.startsWith(path.resolve(options.outDir) + path.sep)) continue;
    if (!fs.statSync(fullPath).isFile()) continue;

    const data = fs.readFileSync(fullPath);
    const meta = await uploadBufferToDrive({
      parentId: outputFolder.id,
      name,
      data,
      token: options.token,
    });
    uploadedFiles[name] = meta.id;
  }

  let finalReceipt = options.receipt;
  const localReceiptPath = path.join(options.outDir, 'RENDER_RECEIPT.json');
  if (!finalReceipt && fs.existsSync(localReceiptPath)) {
    try {
      finalReceipt = JSON.parse(fs.readFileSync(localReceiptPath, 'utf8')) as RenderReceipt;
    } catch {
      finalReceipt = undefined;
    }
  }

  if (finalReceipt) {
    const attachDriveId = (entry?: { file: string; sizeMb?: number; sha256?: string; driveFileId?: string }) => {
      if (!entry) return undefined;
      return {
        ...entry,
        ...(uploadedFiles[entry.file] ? { driveFileId: uploadedFiles[entry.file] } : {}),
      };
    };
    finalReceipt = {
      ...finalReceipt,
      artifacts: {
        master1080p: attachDriveId(finalReceipt.artifacts.master1080p),
        short9x16: attachDriveId(finalReceipt.artifacts.short9x16),
        drivePreview: attachDriveId(finalReceipt.artifacts.drivePreview),
        contactSheet: attachDriveId(finalReceipt.artifacts.contactSheet),
        alphaAuditSheet: attachDriveId(finalReceipt.artifacts.alphaAuditSheet),
        captionsSrt: attachDriveId(finalReceipt.artifacts.captionsSrt),
      },
    };
    const receiptBuf = Buffer.from(JSON.stringify(finalReceipt, null, 2), 'utf8');
    fs.writeFileSync(localReceiptPath, receiptBuf);
    const receiptMeta = await uploadBufferToDrive({
      parentId: outputFolder.id,
      name: 'RENDER_RECEIPT.json',
      data: receiptBuf,
      token: options.token,
      mimeType: 'application/json',
    });
    uploadedFiles['RENDER_RECEIPT.json'] = receiptMeta.id;
  }

  return { outputFolderId: outputFolder.id, uploadedFiles, receipt: finalReceipt };
}

export async function fetchDriveAssetBinary(
  fileId: string,
  token: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isValidDriveFileId(fileId)) return null;
  const res = await fetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const arrayBuf = await res.arrayBuffer();
  return { buffer: Buffer.from(arrayBuf), contentType };
}
