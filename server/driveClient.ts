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
export const DRIVE_RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

export const DEFAULT_DRIVE_ROOT_FOLDER_ID = '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS';

export class DriveApiHttpError extends Error {
  status: number;
  responseText: string;
  constructor(status: number, message: string, responseText = '') {
    super(message);
    this.name = 'DriveApiHttpError';
    this.status = status;
    this.responseText = responseText;
  }
}

export class DriveConflictError extends Error {
  statusCode = 409 as const;
  code = 'DRIVE_CONFLICT' as const;
  slug: string;
  expectedUpdatedAt: string;
  remoteUpdatedAt: string;
  remoteUpdatedBy?: string;

  constructor(info: {
    slug: string;
    expectedUpdatedAt: string;
    remoteUpdatedAt: string;
    remoteUpdatedBy?: string;
  }) {
    super(
      `Drive episode '${info.slug}' was modified more recently (${info.remoteUpdatedAt}) than your last sync (${info.expectedUpdatedAt}). Reload from Drive or force overwrite.`,
    );
    this.name = 'DriveConflictError';
    this.slug = info.slug;
    this.expectedUpdatedAt = info.expectedUpdatedAt;
    this.remoteUpdatedAt = info.remoteUpdatedAt;
    this.remoteUpdatedBy = info.remoteUpdatedBy;
  }
}

export function hasNewerRemoteTimestamp(
  expectedUpdatedAt?: string | null,
  remoteUpdatedAt?: string | null,
): boolean {
  if (!expectedUpdatedAt || !remoteUpdatedAt) return false;
  const expectedMs = Date.parse(expectedUpdatedAt);
  const remoteMs = Date.parse(remoteUpdatedAt);
  if (!Number.isFinite(expectedMs) || !Number.isFinite(remoteMs)) return false;
  return remoteMs > expectedMs;
}

export function isDriveUnauthorizedError(err: unknown): boolean {
  if (err instanceof DriveApiHttpError && err.status === 401) return true;
  if (err && typeof err === 'object' && Number((err as { status?: number }).status) === 401) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b401\b|unauthorized|invalid credentials/i.test(msg);
}

export interface DriveRetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Wraps Google Drive API fetch calls with retry + jittered exponential backoff
 * for transient HTTP 429, 500, 502, 503, and 504 responses (or transient network errors).
 */
export async function driveFetchWithRetry(
  url: string,
  init: RequestInit = {},
  options: DriveRetryOptions = {},
): Promise<Response> {
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const sleepFn = options.sleepImpl ?? defaultSleep;
  const maxRetries = Math.max(0, Math.min(6, options.maxRetries ?? 3));
  const baseDelayMs = Math.max(1, options.baseDelayMs ?? 350);

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchFn(url, init);
      if (!DRIVE_RETRYABLE_STATUSES.has(res.status) || attempt === maxRetries) {
        return res;
      }
      const retryAfterRaw = res.headers?.get?.('retry-after');
      const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : Number.NaN;
      const jitter = Math.floor(Math.random() * Math.max(10, Math.round(baseDelayMs * 0.4)));
      const backoffMs =
        Number.isFinite(retryAfterSec) && retryAfterSec > 0
          ? Math.min(15000, Math.round(retryAfterSec * 1000))
          : Math.min(15000, baseDelayMs * Math.pow(2, attempt) + jitter);
      await sleepFn(backoffMs);
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * Math.max(10, Math.round(baseDelayMs * 0.4)));
      const backoffMs = Math.min(15000, baseDelayMs * Math.pow(2, attempt) + jitter);
      await sleepFn(backoffMs);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Drive API request failed after retries.');
}

function sanitizeSafeDriveFilename(rawName: string): string | null {
  const base = path.basename(String(rawName || '').trim());
  if (!base || base === '.' || base === '..') return null;
  if (/[\\/\0]/.test(base)) return null;
  const cleaned = base.replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  if (!cleaned || cleaned.startsWith('.')) return null;
  return cleaned.slice(0, 180);
}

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

export async function resolveServiceAccountToken(options?: {
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const creds = loadServiceAccountCredentials();
  if (!creds) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (!options?.forceRefresh && cachedServiceToken && cachedServiceToken.expiresAt > nowSec + 60) {
    return cachedServiceToken.token;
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

  const tokenRes = await driveFetchWithRetry(
    creds.token_uri || GOOGLE_TOKEN_URL,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    },
    { fetchImpl: options?.fetchImpl },
  );
  if (!tokenRes.ok) {
    throw new DriveApiHttpError(
      tokenRes.status,
      `Service account token exchange failed (${tokenRes.status})`,
    );
  }
  const tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenData.access_token) {
    throw new Error('Service account token response missing access_token');
  }
  cachedServiceToken = {
    token: tokenData.access_token,
    expiresAt: nowSec + Number(tokenData.expires_in || 3600),
  };
  return cachedServiceToken.token;
}

/**
 * Resolves a valid Google Drive OAuth access token:
 * 1. Client-side Firebase Google Sign-In Bearer token (preferred in AI Studio / browser sessions)
 * 2. Self-hosted Service Account JWT exchange (for Docker / headless deployments)
 * When `options.skipBearer` is true, bypasses an expired Bearer token and exchanges the host Service Account.
 */
export async function resolveDriveAccessToken(
  authHeader?: string,
  options?: { skipBearer?: boolean; forceRefresh?: boolean; fetchImpl?: typeof fetch },
): Promise<{ token: string; authMode: 'bearer_oauth' | 'service_account' } | null> {
  if (!options?.skipBearer) {
    const bearer = extractBearerToken(authHeader);
    if (bearer) {
      return { token: bearer, authMode: 'bearer_oauth' };
    }
  }

  const saToken = await resolveServiceAccountToken({
    forceRefresh: options?.forceRefresh,
    fetchImpl: options?.fetchImpl,
  });
  if (!saToken) return null;
  return { token: saToken, authMode: 'service_account' };
}

/**
 * Executes a Drive operation with automatic 401 token-expiry fallback to the host Service Account
 * (when configured), preventing long renders from failing at upload time when a browser OAuth token expires.
 */
export async function executeWithDriveTokenFallback<T>(
  primaryToken: string,
  operation: (activeToken: string) => Promise<T>,
  options?: { fetchImpl?: typeof fetch },
): Promise<{ result: T; usedServiceAccountFallback: boolean }> {
  try {
    const result = await operation(primaryToken);
    return { result, usedServiceAccountFallback: false };
  } catch (err) {
    if (isDriveUnauthorizedError(err) && hasServiceAccountConfigured()) {
      const saToken = await resolveServiceAccountToken({
        forceRefresh: true,
        fetchImpl: options?.fetchImpl,
      });
      if (saToken && saToken !== primaryToken) {
        const result = await operation(saToken);
        return { result, usedServiceAccountFallback: true };
      }
    }
    throw err;
  }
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
  retryOptions?: DriveRetryOptions,
): Promise<T> {
  const res = await driveFetchWithRetry(
    url,
    {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.headers || {}),
      },
    },
    retryOptions,
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new DriveApiHttpError(
      res.status,
      `Google Drive API error ${res.status}: ${text.slice(0, 240)}`,
      text,
    );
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
  retryOptions?: DriveRetryOptions,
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
    {},
    retryOptions,
  );
  return data.files?.[0] || null;
}

async function listChildren(
  parentId: string,
  token: string,
  mimeType?: string,
  retryOptions?: DriveRetryOptions,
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
    {},
    retryOptions,
  );
  return data.files || [];
}

async function ensureSubfolder(
  parentId: string,
  name: string,
  token: string,
  retryOptions?: DriveRetryOptions,
): Promise<DriveFileMeta> {
  const existing = await findChildByName(parentId, name, token, DRIVE_FOLDER_MIME, retryOptions);
  if (existing) return existing;

  return driveJsonFetch<DriveFileMeta>(
    `${DRIVE_API_BASE}/files?supportsAllDrives=true`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: DRIVE_FOLDER_MIME,
        parents: [parentId],
      }),
    },
    retryOptions,
  );
}

/**
 * Archive-Never-Delete (`99_Archive/<slug>/<ISO_timestamp>/`):
 * Copies existing Drive files into `99_Archive/` via Drive API `files.copy` before they are overwritten.
 * Best-effort and non-blocking: skips missing files and never aborts a save/upload on archive failure.
 */
export async function archiveDriveFilesBeforeOverwrite(options: {
  rootFolderId: string;
  slug: string;
  parentFolderId: string;
  fileNames: string[];
  token: string;
  timestampIso?: string;
  retryOptions?: DriveRetryOptions;
}): Promise<{ archived: Array<{ name: string; sourceFileId: string; archiveFileId: string }>; archivePath: string | null }> {
  const archived: Array<{ name: string; sourceFileId: string; archiveFileId: string }> = [];
  const safeSlug = sanitizeEpisodeSlug(options.slug);
  const safeTs = (options.timestampIso || new Date().toISOString()).replace(/[:.]/g, '-');

  try {
    const existingTargets: Array<{ name: string; id: string }> = [];
    for (const fileName of options.fileNames) {
      const existing = await findChildByName(
        options.parentFolderId,
        fileName,
        options.token,
        undefined,
        options.retryOptions,
      );
      if (existing && isValidDriveFileId(existing.id)) {
        existingTargets.push({ name: fileName, id: existing.id });
      }
    }
    if (existingTargets.length === 0) {
      return { archived, archivePath: null };
    }

    const archiveRoot = await ensureSubfolder(
      options.rootFolderId,
      '99_Archive',
      options.token,
      options.retryOptions,
    );
    const slugFolder = await ensureSubfolder(
      archiveRoot.id,
      safeSlug,
      options.token,
      options.retryOptions,
    );
    const tsFolder = await ensureSubfolder(
      slugFolder.id,
      safeTs,
      options.token,
      options.retryOptions,
    );

    for (const target of existingTargets) {
      try {
        const copied = await driveJsonFetch<DriveFileMeta>(
          `${DRIVE_API_BASE}/files/${encodeURIComponent(target.id)}/copy?supportsAllDrives=true&fields=id,name`,
          options.token,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: target.name,
              parents: [tsFolder.id],
            }),
          },
          options.retryOptions,
        );
        if (copied?.id) {
          archived.push({
            name: target.name,
            sourceFileId: target.id,
            archiveFileId: copied.id,
          });
        }
      } catch {
        // Best-effort per file: never block primary save/upload
      }
    }

    return {
      archived,
      archivePath: `99_Archive/${safeSlug}/${safeTs}`,
    };
  } catch {
    return { archived, archivePath: null };
  }
}

async function downloadDriveJson<T>(
  fileId: string,
  token: string,
  retryOptions?: DriveRetryOptions,
): Promise<T | null> {
  if (!isValidDriveFileId(fileId)) return null;
  const res = await driveFetchWithRetry(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
    retryOptions,
  );
  if (res.status === 401) {
    throw new DriveApiHttpError(401, 'Google Drive API error 401: Unauthorized');
  }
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
  retryOptions?: DriveRetryOptions;
}): Promise<DriveFileMeta> {
  const mimeType = resolveDriveUploadMime(options.name, options.mimeType);
  const existing = await findChildByName(
    options.parentId,
    options.name,
    options.token,
    undefined,
    options.retryOptions,
  );

  // Use resumable upload for files larger than 4 MB (covers all large MP4s cleanly)
  if (options.data.length > 4 * 1024 * 1024) {
    const initUrl = existing
      ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existing.id)}?uploadType=resumable&supportsAllDrives=true`
      : `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&supportsAllDrives=true`;
    const metaBody = existing
      ? { name: options.name, mimeType }
      : { name: options.name, mimeType, parents: [options.parentId] };

    const initRes = await driveFetchWithRetry(
      initUrl,
      {
        method: existing ? 'PATCH' : 'POST',
        headers: {
          Authorization: `Bearer ${options.token}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(options.data.length),
        },
        body: JSON.stringify(metaBody),
      },
      options.retryOptions,
    );
    if (!initRes.ok) {
      throw new DriveApiHttpError(initRes.status, `Drive resumable init failed (${initRes.status})`);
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
      const putRes = await driveFetchWithRetry(
        uploadUrl,
        {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType,
            'Content-Length': String(chunk.length),
            'Content-Range': `bytes ${offset}-${end - 1}/${options.data.length}`,
          },
          body: new Uint8Array(chunk),
        },
        options.retryOptions,
      );
      if (putRes.status === 308) {
        offset = end;
        continue;
      }
      if (!putRes.ok) {
        const errText = await putRes.text().catch(() => '');
        throw new DriveApiHttpError(
          putRes.status,
          `Drive resumable chunk failed (${putRes.status}): ${errText.slice(0, 200)}`,
          errText,
        );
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

  return driveJsonFetch<DriveFileMeta>(
    url,
    options.token,
    {
      method: existing ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body: new Uint8Array(body),
    },
    options.retryOptions,
  );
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
 * - Enforces optional optimistic concurrency check (`expectedUpdatedAt`) returning HTTP 409 on newer remote writes.
 * - Archives prior `episode.manifest.json` & `storyboard.json` to `99_Archive/<slug>/<ISO_timestamp>/` before overwrite.
 * - Skips re-uploading unchanged sprites/sets whose SHA-256 already matches Drive.
 * - Automatically falls back to host Service Account on 401 token expiry when configured.
 */
export async function saveEpisodeToDrive(
  slugRaw: string,
  project: ChibiProject,
  token: string,
  rootFolderIdOverride?: string | null,
  options?: {
    expectedUpdatedAt?: string | null;
    forceOverwrite?: boolean;
    retryOptions?: DriveRetryOptions;
  },
): Promise<{
  slug: string;
  folderId: string;
  outputFolderId: string;
  manifestFileId: string;
  uploadedFiles: number;
  skippedUnchanged: number;
  archivedFiles?: number;
  manifest: EpisodeManifestV43;
}> {
  const retryOptions = options?.retryOptions;
  const runSave = async (activeToken: string) => {
    const slug = sanitizeEpisodeSlug(slugRaw || project.storyboard.meta.slug || project.name);
    const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdOverride);
    const episodesFolder = await ensureSubfolder(rootFolderId, 'episodes', activeToken, retryOptions);
    const epFolder = await ensureSubfolder(episodesFolder.id, slug, activeToken, retryOptions);
    const [spritesFolder, setsFolder, voFolder, outputFolder] = await Promise.all([
      ensureSubfolder(epFolder.id, 'sprites', activeToken, retryOptions),
      ensureSubfolder(epFolder.id, 'sets', activeToken, retryOptions),
      ensureSubfolder(epFolder.id, 'vo', activeToken, retryOptions),
      ensureSubfolder(epFolder.id, 'output', activeToken, retryOptions),
    ]);

    // Load existing manifest for optimistic concurrency check + SHA-256 diff skipping
    const existingManifestFile = await findChildByName(
      epFolder.id,
      'episode.manifest.json',
      activeToken,
      undefined,
      retryOptions,
    );
    const existingManifest = existingManifestFile
      ? await downloadDriveJson<EpisodeManifestV43>(existingManifestFile.id, activeToken, retryOptions)
      : null;

    if (
      options?.expectedUpdatedAt &&
      !options?.forceOverwrite &&
      existingManifest?.updatedAt &&
      hasNewerRemoteTimestamp(options.expectedUpdatedAt, existingManifest.updatedAt)
    ) {
      throw new DriveConflictError({
        slug,
        expectedUpdatedAt: options.expectedUpdatedAt,
        remoteUpdatedAt: existingManifest.updatedAt,
        remoteUpdatedBy: existingManifest.updatedBy,
      });
    }

    // Archive-Never-Delete: copy prior manifest & storyboard into 99_Archive/<slug>/<ISO_timestamp>/ before overwrite
    const archiveRes = await archiveDriveFilesBeforeOverwrite({
      rootFolderId,
      slug,
      parentFolderId: epFolder.id,
      fileNames: ['episode.manifest.json', 'storyboard.json'],
      token: activeToken,
      retryOptions,
    });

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
            token: activeToken,
            mimeType: decoded.mime,
            retryOptions,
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
            token: activeToken,
            mimeType: decoded.mime,
            retryOptions,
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
          token: activeToken,
          mimeType: decoded.mime,
          retryOptions,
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
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
      }),
      uploadBufferToDrive({
        parentId: epFolder.id,
        name: 'story_bible.json',
        data: Buffer.from(storyBibleJson, 'utf8'),
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
      }),
      uploadBufferToDrive({
        parentId: epFolder.id,
        name: 'storyboard.json',
        data: Buffer.from(storyboardJson, 'utf8'),
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
      }),
      uploadBufferToDrive({
        parentId: epFolder.id,
        name: 'vo_manifest.json',
        data: Buffer.from(voManifestJson, 'utf8'),
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
      }),
      uploadBufferToDrive({
        parentId: epFolder.id,
        name: 'aligned_captions.json',
        data: Buffer.from(alignedCaptionsJson, 'utf8'),
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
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
      archivedFiles: archiveRes.archived.length,
      manifest,
    };
  };

  const { result } = await executeWithDriveTokenFallback(token, runSave, {
    fetchImpl: retryOptions?.fetchImpl,
  });
  return result;
}

/**
 * Pulls a Drive-synced episode (`episodes/<slug>/`) directly onto persistent local disk staging
 * (`episode.manifest.json`, `storyboard.json`, `vo_manifest.json`, `sprites/*`, `sets/*`, `vo/*`)
 * so `headless_runner.py` can render 1080p MP4s with zero inline base64 payloads from the browser.
 */
export async function stageDriveEpisodeToDisk(options: {
  slug: string;
  destDir: string;
  token: string;
  rootFolderId?: string | null;
  onProgress?: (message: string) => void;
  retryOptions?: DriveRetryOptions;
}): Promise<{
  slug: string;
  folderId: string;
  stagedFiles: number;
  spriteCount: number;
  setCount: number;
  voCount: number;
  durationSec: number;
  fps: number;
}> {
  const retryOptions = options.retryOptions;
  const runStage = async (activeToken: string) => {
    const slug = sanitizeEpisodeSlug(options.slug);
    const rootFolderId = resolveEffectiveDriveRootFolderId(options.rootFolderId);
    const episodesFolder = await findChildByName(
      rootFolderId,
      'episodes',
      activeToken,
      DRIVE_FOLDER_MIME,
      retryOptions,
    );
    if (!episodesFolder) {
      throw new Error(`Google Drive 'episodes/' folder was not found under root ${rootFolderId}.`);
    }
    const epFolder = await findChildByName(
      episodesFolder.id,
      slug,
      activeToken,
      DRIVE_FOLDER_MIME,
      retryOptions,
    );
    if (!epFolder) {
      throw new Error(`Episode '${slug}' was not found in Google Drive episodes/.`);
    }

    const baseDest = path.resolve(options.destDir);
    fs.mkdirSync(baseDest, { recursive: true });
    for (const sub of ['sprites', 'sets', 'vo', 'output']) {
      fs.mkdirSync(path.join(baseDest, sub), { recursive: true });
    }

    const writeConfinedFile = (subDir: string | null, rawName: string, buf: Buffer): boolean => {
      const safeName = sanitizeSafeDriveFilename(rawName);
      if (!safeName) return false;
      const targetRoot = subDir ? path.resolve(baseDest, subDir) : baseDest;
      const fullPath = path.resolve(targetRoot, safeName);
      if (!fullPath.startsWith(targetRoot + path.sep)) return false;
      fs.writeFileSync(fullPath, buf);
      return true;
    };

    const [
      manifestFile,
      bibleFile,
      sbFile,
      voManifestFile,
      alignedCapsFile,
      spritesFolder,
      setsFolder,
      voFolder,
    ] = await Promise.all([
      findChildByName(epFolder.id, 'episode.manifest.json', activeToken, undefined, retryOptions),
      findChildByName(epFolder.id, 'story_bible.json', activeToken, undefined, retryOptions),
      findChildByName(epFolder.id, 'storyboard.json', activeToken, undefined, retryOptions),
      findChildByName(epFolder.id, 'vo_manifest.json', activeToken, undefined, retryOptions),
      findChildByName(epFolder.id, 'aligned_captions.json', activeToken, undefined, retryOptions),
      findChildByName(epFolder.id, 'sprites', activeToken, DRIVE_FOLDER_MIME, retryOptions),
      findChildByName(epFolder.id, 'sets', activeToken, DRIVE_FOLDER_MIME, retryOptions),
      findChildByName(epFolder.id, 'vo', activeToken, DRIVE_FOLDER_MIME, retryOptions),
    ]);

    let stagedFiles = 0;
    let durationSec = 60;
    let fps = 30;

    const topJsonFiles: Array<[string, DriveFileMeta | null]> = [
      ['episode.manifest.json', manifestFile],
      ['story_bible.json', bibleFile],
      ['storyboard.json', sbFile],
      ['vo_manifest.json', voManifestFile],
      ['aligned_captions.json', alignedCapsFile],
    ];
    for (const [name, meta] of topJsonFiles) {
      if (!meta) continue;
      const bin = await fetchDriveAssetBinary(meta.id, activeToken, retryOptions);
      if (bin && writeConfinedFile(null, name, bin.buffer)) {
        stagedFiles++;
        if (name === 'storyboard.json') {
          try {
            const parsed = JSON.parse(bin.buffer.toString('utf8')) as {
              meta?: { duration?: number; fps?: number };
            };
            if (Number(parsed?.meta?.duration) > 0) durationSec = Number(parsed.meta!.duration);
            if (Number(parsed?.meta?.fps) > 0) fps = Number(parsed.meta!.fps);
          } catch {
            // keep defaults
          }
        }
      }
    }

    if (!fs.existsSync(path.join(baseDest, 'storyboard.json'))) {
      throw new Error(`Drive episode '${slug}' is missing storyboard.json.`);
    }

    const downloadFolderEntries = async (
      folderMeta: DriveFileMeta | null,
      subDir: 'sprites' | 'sets' | 'vo',
    ): Promise<number> => {
      if (!folderMeta) return 0;
      const children = await listChildren(folderMeta.id, activeToken, undefined, retryOptions);
      let count = 0;
      for (const child of children) {
        if (child.mimeType === DRIVE_FOLDER_MIME) continue;
        const bin = await fetchDriveAssetBinary(child.id, activeToken, retryOptions);
        if (bin && writeConfinedFile(subDir, child.name, bin.buffer)) {
          count++;
          stagedFiles++;
        }
      }
      return count;
    };

    options.onProgress?.(`Downloading sprites, sets, and voiceover from Drive episodes/${slug}/...`);
    const [spriteCount, setCount, voCount] = await Promise.all([
      downloadFolderEntries(spritesFolder, 'sprites'),
      downloadFolderEntries(setsFolder, 'sets'),
      downloadFolderEntries(voFolder, 'vo'),
    ]);

    return {
      slug,
      folderId: epFolder.id,
      stagedFiles,
      spriteCount,
      setCount,
      voCount,
      durationSec,
      fps,
    };
  };

  const { result } = await executeWithDriveTokenFallback(options.token, runStage, {
    fetchImpl: retryOptions?.fetchImpl,
  });
  return result;
}

/**
 * Pulls missing shared studio assets (`.ttf`/`.otf` fonts, SFX, callouts, comic-fx)
 * from Drive `shared_assets/` into local `targetDir` with strict path confinement.
 */
export async function syncSharedAssetsFromDrive(
  rootFolderIdRaw: string | null | undefined,
  targetDir: string,
  token: string,
  options?: { overwrite?: boolean; retryOptions?: DriveRetryOptions },
): Promise<{
  syncedFiles: string[];
  skippedFiles: string[];
  syncedFonts: string[];
  totalScanned: number;
}> {
  const retryOptions = options?.retryOptions;
  const runSync = async (activeToken: string) => {
    const rootFolderId = resolveEffectiveDriveRootFolderId(rootFolderIdRaw);
    const sharedFolder = await findChildByName(
      rootFolderId,
      'shared_assets',
      activeToken,
      DRIVE_FOLDER_MIME,
      retryOptions,
    );
    if (!sharedFolder) {
      return { syncedFiles: [], skippedFiles: [], syncedFonts: [], totalScanned: 0 };
    }

    const baseTarget = path.resolve(targetDir);
    fs.mkdirSync(baseTarget, { recursive: true });

    const syncedFiles: string[] = [];
    const skippedFiles: string[] = [];
    const syncedFonts: string[] = [];
    let totalScanned = 0;

    const walk = async (folderId: string, relPrefix: string, depth: number): Promise<void> => {
      if (depth > 4) return;
      const children = await listChildren(folderId, activeToken, undefined, retryOptions);
      for (const child of children) {
        const safeName = sanitizeSafeDriveFilename(child.name);
        if (!safeName) continue;
        const relPath = relPrefix ? `${relPrefix}/${safeName}` : safeName;
        const resolvedDest = path.resolve(baseTarget, relPath);
        if (!resolvedDest.startsWith(baseTarget + path.sep)) continue;

        if (child.mimeType === DRIVE_FOLDER_MIME) {
          fs.mkdirSync(resolvedDest, { recursive: true });
          await walk(child.id, relPath, depth + 1);
          continue;
        }

        totalScanned++;
        if (!options?.overwrite && fs.existsSync(resolvedDest)) {
          skippedFiles.push(relPath);
          continue;
        }
        const bin = await fetchDriveAssetBinary(child.id, activeToken, retryOptions);
        if (!bin) continue;
        fs.mkdirSync(path.dirname(resolvedDest), { recursive: true });
        fs.writeFileSync(resolvedDest, bin.buffer);
        syncedFiles.push(relPath);
        if (/\.(ttf|otf)$/i.test(safeName)) {
          syncedFonts.push(relPath);
        }
      }
    };

    await walk(sharedFolder.id, '', 0);
    return { syncedFiles, skippedFiles, syncedFonts, totalScanned };
  };

  const { result } = await executeWithDriveTokenFallback(token, runSync, {
    fetchImpl: retryOptions?.fetchImpl,
  });
  return result;
}

/**
 * Uploads all completed render outputs (MP4 master, 9:16 Short, <6.0 MB preview,
 * contact sheet, alpha audit sheet, captions.srt, and RENDER_RECEIPT.json) to
 * `episodes/<slug>/output/` in Google Drive using resumable uploads for >4 MB files.
 * - Archives prior `RENDER_RECEIPT.json` into `99_Archive/<slug>/<ISO_timestamp>/` before overwrite.
 * - Automatically falls back to host Service Account if the client Bearer OAuth token returns 401.
 */
export async function uploadRenderOutputsToDrive(options: {
  slug: string;
  outDir: string;
  token: string;
  receipt?: RenderReceipt;
  rootFolderId?: string | null;
  retryOptions?: DriveRetryOptions;
}): Promise<{
  outputFolderId: string;
  uploadedFiles: Record<string, string>;
  receipt?: RenderReceipt;
  archivedFiles?: number;
  usedServiceAccountFallback?: boolean;
}> {
  const retryOptions = options.retryOptions;
  const runUpload = async (activeToken: string) => {
    const slug = sanitizeEpisodeSlug(options.slug);
    const rootFolderId = resolveEffectiveDriveRootFolderId(options.rootFolderId);
    const episodesFolder = await ensureSubfolder(rootFolderId, 'episodes', activeToken, retryOptions);
    const epFolder = await ensureSubfolder(episodesFolder.id, slug, activeToken, retryOptions);
    const outputFolder = await ensureSubfolder(epFolder.id, 'output', activeToken, retryOptions);

    // Archive-Never-Delete: snapshot existing RENDER_RECEIPT.json into 99_Archive/ before overwrite
    const archiveRes = await archiveDriveFilesBeforeOverwrite({
      rootFolderId,
      slug,
      parentFolderId: outputFolder.id,
      fileNames: ['RENDER_RECEIPT.json'],
      token: activeToken,
      retryOptions,
    });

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
        token: activeToken,
        retryOptions,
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
        token: activeToken,
        mimeType: 'application/json',
        retryOptions,
      });
      uploadedFiles['RENDER_RECEIPT.json'] = receiptMeta.id;
    }

    return {
      outputFolderId: outputFolder.id,
      uploadedFiles,
      receipt: finalReceipt,
      archivedFiles: archiveRes.archived.length,
    };
  };

  const { result, usedServiceAccountFallback } = await executeWithDriveTokenFallback(
    options.token,
    runUpload,
    { fetchImpl: retryOptions?.fetchImpl },
  );
  return { ...result, usedServiceAccountFallback };
}

export async function fetchDriveAssetBinary(
  fileId: string,
  token: string,
  retryOptions?: DriveRetryOptions,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!isValidDriveFileId(fileId)) return null;
  const res = await driveFetchWithRetry(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${token}` } },
    retryOptions,
  );
  if (res.status === 401) {
    throw new DriveApiHttpError(401, 'Google Drive API error 401: Unauthorized');
  }
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const arrayBuf = await res.arrayBuffer();
  return { buffer: Buffer.from(arrayBuf), contentType };
}

/**
 * Extracts a human-readable error message from a failed `headless_runner.py` invocation.
 * `headless_runner.py` emits its structured QA / error JSON receipt to stdout on exit code 1,
 * so inspecting stdout first avoids hiding real QA failure details behind an empty stderr.
 */
export function extractHeadlessFailureMessage(
  stdout: string,
  stderr: string,
  exitCode: number,
): string {
  const trimmedOut = String(stdout || '').trim();
  if (trimmedOut) {
    const startIdx = trimmedOut.indexOf('{');
    const endIdx = trimmedOut.lastIndexOf('}');
    if (startIdx !== -1 && endIdx > startIdx) {
      try {
        const parsed = JSON.parse(trimmedOut.slice(startIdx, endIdx + 1)) as {
          error?: unknown;
          alphaAuditPassed?: unknown;
          missingCaptionWords?: unknown;
          captionOverlaps?: unknown;
          warnings?: unknown;
        };
        const parts: string[] = [];
        if (typeof parsed.error === 'string' && parsed.error.trim()) {
          parts.push(parsed.error.trim());
        }
        if (parsed.alphaAuditPassed === false) {
          parts.push('Sprite alpha transparency QA failed');
        }
        if (typeof parsed.missingCaptionWords === 'number' && parsed.missingCaptionWords > 0) {
          parts.push(`${parsed.missingCaptionWords} caption word(s) missing`);
        }
        if (typeof parsed.captionOverlaps === 'number' && parsed.captionOverlaps > 0) {
          parts.push(`${parsed.captionOverlaps} overlapping caption(s)`);
        }
        if (parts.length === 0 && Array.isArray(parsed.warnings) && parsed.warnings.length > 0) {
          parts.push(String(parsed.warnings[0]));
        }
        if (parts.length > 0) {
          return parts.join('; ').slice(0, 360);
        }
      } catch {
        // Not valid JSON; fall through to stderr/exitCode
      }
    }
  }
  const trimmedErr = String(stderr || '').trim();
  if (trimmedErr) {
    return trimmedErr.slice(-320);
  }
  return `headless_runner.py exited with code ${exitCode}`;
}

