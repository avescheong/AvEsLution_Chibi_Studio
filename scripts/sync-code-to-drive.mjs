#!/usr/bin/env node
/**
 * AvEsLuTion Chibi Studio v4.3.5 — Non-Destructive Code-Only Google Drive Sync
 *
 * Updates app code and `engine_v43/` in-place inside `GOOGLE_DRIVE_ROOT_FOLDER_ID`
 * by resolving subfolders via `parentId = root` name lookup and PATCHing existing files.
 *
 * Safety invariants:
 * - Strictly excludes `episodes/` and `99_Archive/` (never touches user episodes or archives).
 * - Preserves existing `.ttf`/`.otf` files inside `shared_assets/fonts/` on Drive.
 * - Excludes secrets (`.env`), build artifacts (`node_modules/`, `dist/`, `*.zip`), and `__pycache__/`.
 * - Supports `--dry-run` to preview every file operation without modifying Google Drive.
 */

import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

const ROOT_DIR = process.cwd();

export const EXCLUDED_TOP_LEVEL_DIRS = new Set([
  'episodes',
  '99_Archive',
  'node_modules',
  'dist',
  '.git',
  '.venv',
  '.cache',
  '.studio_work',
  '.playwright-cli',
  '.aistudio',
  'release_windows_portable',
  'release_macos_portable',
]);

export const EXCLUDED_ANYWHERE_DIRS = new Set(['__pycache__', 'node_modules', '.git']);

const EXCLUDED_EXACT_FILES = new Set([
  '.env',
  '.env.local',
  '.studio_active_port',
  '.DS_Store',
  'Thumbs.db',
]);

export function shouldSyncRelativePath(relPosixPath) {
  const normalized = String(relPosixPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  if (!normalized) return false;

  const segments = normalized.split('/');
  if (EXCLUDED_TOP_LEVEL_DIRS.has(segments[0])) return false;
  if (segments.some((seg) => EXCLUDED_ANYWHERE_DIRS.has(seg))) return false;

  const base = segments[segments.length - 1];
  if (EXCLUDED_EXACT_FILES.has(base)) return false;
  if (/^\.env\..+$/i.test(base) && base !== '.env.example') return false;
  if (/\.(zip|pyc|pyo|log)$/i.test(base)) return false;
  return true;
}

export function isProtectedSharedFontPath(relPosixPath) {
  const normalized = String(relPosixPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return normalized.startsWith('shared_assets/fonts/') && /\.(ttf|otf)$/i.test(normalized);
}

export function resolveSyncMimeType(fileName) {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.md')) return 'application/x-markdown';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'application/octet-stream';
  if (lower.endsWith('.toml')) return 'application/toml';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return 'text/plain';
  }
  if (lower.endsWith('.py') || lower.endsWith('.txt') || lower.endsWith('.yml') || lower.endsWith('.yaml')) {
    return 'text/plain';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.ttf')) return 'font/ttf';
  if (lower.endsWith('.otf')) return 'font/otf';
  return 'application/octet-stream';
}

export function collectSyncFiles(rootDir = ROOT_DIR) {
  const files = [];
  const walk = (absDir, relPrefix) => {
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
      const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!shouldSyncRelativePath(`${rel}/placeholder`)) continue;
        walk(path.join(absDir, entry.name), rel);
      } else if (entry.isFile()) {
        if (shouldSyncRelativePath(rel)) {
          files.push(rel);
        }
      }
    }
  };
  walk(rootDir, '');
  return files.sort();
}

function base64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function escapeDriveQuery(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function fetchWithRetry(url, init = {}, maxRetries = 3) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, init);
      if (!RETRYABLE_STATUSES.has(res.status) || attempt === maxRetries) return res;
      const delay = Math.min(10000, 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150));
      await new Promise((r) => setTimeout(r, delay));
    } catch (err) {
      lastErr = err;
      if (attempt === maxRetries) throw err;
      const delay = Math.min(10000, 350 * Math.pow(2, attempt) + Math.floor(Math.random() * 150));
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

async function resolveAccessToken() {
  const directToken = process.env.GOOGLE_DRIVE_ACCESS_TOKEN?.trim();
  if (directToken) return directToken;

  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  let creds = null;
  if (rawJson) {
    creds = rawJson.startsWith('{') ? JSON.parse(rawJson) : JSON.parse(fs.readFileSync(rawJson, 'utf8'));
  } else if (keyPath && fs.existsSync(keyPath)) {
    creds = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
  }
  if (!creds?.client_email || !creds?.private_key) {
    throw new Error(
      'Missing Drive credentials. Set GOOGLE_SERVICE_ACCOUNT_JSON, GOOGLE_APPLICATION_CREDENTIALS, or GOOGLE_DRIVE_ACCESS_TOKEN.',
    );
  }

  const nowSec = Math.floor(Date.now() / 1000);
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
  const unsigned = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const assertion = `${unsigned}.${base64Url(signer.sign(creds.private_key))}`;

  const tokenRes = await fetchWithRetry(creds.token_uri || GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Service account token exchange failed (${tokenRes.status}).`);
  }
  const data = await tokenRes.json();
  if (!data.access_token) throw new Error('Token response missing access_token.');
  return data.access_token;
}

async function driveJson(url, token, init = {}) {
  const res = await fetchWithRetry(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Drive API error ${res.status}: ${text.slice(0, 220)}`);
  }
  return res.json();
}

async function findChildByName(parentId, name, token, mimeType) {
  const clauses = [
    `'${escapeDriveQuery(parentId)}' in parents`,
    `name = '${escapeDriveQuery(name)}'`,
    'trashed = false',
  ];
  if (mimeType) clauses.push(`mimeType = '${escapeDriveQuery(mimeType)}'`);
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id,name,mimeType,md5Checksum)',
    pageSize: '1',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
  });
  const data = await driveJson(`${DRIVE_API_BASE}/files?${params.toString()}`, token);
  return data.files?.[0] || null;
}

async function ensureFolderPath(rootId, relDirPath, token, cache) {
  if (!relDirPath || relDirPath === '.') return rootId;
  if (cache.has(relDirPath)) return cache.get(relDirPath);

  const parts = relDirPath.split('/').filter(Boolean);
  let parentId = rootId;
  let currentPath = '';
  for (const part of parts) {
    currentPath = currentPath ? `${currentPath}/${part}` : part;
    if (cache.has(currentPath)) {
      parentId = cache.get(currentPath);
      continue;
    }
    let child = await findChildByName(parentId, part, token, DRIVE_FOLDER_MIME);
    if (!child) {
      child = await driveJson(`${DRIVE_API_BASE}/files?supportsAllDrives=true&fields=id,name`, token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: part, mimeType: DRIVE_FOLDER_MIME, parents: [parentId] }),
      });
    }
    parentId = child.id;
    cache.set(currentPath, parentId);
  }
  return parentId;
}

async function upsertFileMultipart({ parentId, existingId, name, data, mimeType, token }) {
  const boundary = `aveslution_sync_${crypto.randomBytes(10).toString('hex')}`;
  const metadata = existingId
    ? { name, mimeType }
    : { name, mimeType, parents: [parentId] };
  const head = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([head, data, tail]);
  const url = existingId
    ? `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(existingId)}?uploadType=multipart&supportsAllDrives=true&fields=id,name`
    : `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name`;
  return driveJson(url, token, {
    method: existingId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: new Uint8Array(body),
  });
}

function getDefaultRootFolderId() {
  const envId = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID?.trim();
  if (envId) return envId;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'STUDIO_MANIFEST.json'), 'utf8'));
    if (manifest?.driveRootFolderId) return manifest.driveRootFolderId;
  } catch {
    // ignore
  }
  return '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS';
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const rootFolderId = getDefaultRootFolderId();
  const relFiles = collectSyncFiles(ROOT_DIR);

  console.log(
    `[AvEsLuTion sync:drive] Root=${rootFolderId} | Files=${relFiles.length} | Mode=${dryRun ? 'DRY-RUN' : 'LIVE-PATCH'}`,
  );
  console.log('[AvEsLuTion sync:drive] Protected exclusions: episodes/, 99_Archive/, existing shared_assets/fonts/*.{ttf,otf}');

  if (dryRun) {
    for (const rel of relFiles) {
      const note = isProtectedSharedFontPath(rel) ? ' (create-only if missing on Drive)' : '';
      console.log(`  [DRY-RUN] ${rel}${note}`);
    }
    return;
  }

  const token = await resolveAccessToken();
  const folderCache = new Map();
  let created = 0;
  let patched = 0;
  let skippedUnchanged = 0;
  let preservedFonts = 0;

  for (const rel of relFiles) {
    const dirName = path.posix.dirname(rel);
    const fileName = path.posix.basename(rel);
    const parentId = await ensureFolderPath(
      rootFolderId,
      dirName === '.' ? '' : dirName,
      token,
      folderCache,
    );
    const existing = await findChildByName(parentId, fileName, token);

    if (existing && isProtectedSharedFontPath(rel)) {
      preservedFonts++;
      continue;
    }

    const absPath = path.resolve(ROOT_DIR, rel);
    const data = fs.readFileSync(absPath);
    const localMd5 = crypto.createHash('md5').update(data).digest('hex');

    if (existing && existing.md5Checksum && existing.md5Checksum === localMd5) {
      skippedUnchanged++;
      continue;
    }

    const mimeType = resolveSyncMimeType(fileName);
    await upsertFileMultipart({
      parentId,
      existingId: existing?.id || null,
      name: fileName,
      data,
      mimeType,
      token,
    });
    if (existing) {
      patched++;
    } else {
      created++;
    }
  }

  console.log(
    `[AvEsLuTion sync:drive] Complete: ${patched} patched in-place, ${created} created, ${skippedUnchanged} unchanged, ${preservedFonts} existing Drive font(s) preserved.`,
  );
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('[AvEsLuTion sync:drive] Error:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
