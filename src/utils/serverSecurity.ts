import fs from 'node:fs';
import path from 'node:path';

export interface VaultCheckResult {
  malformed: boolean;
  blocked: boolean;
  normalizedPath: string;
}

/**
 * Safely decodes (up to 3 nested percent-encoding layers), normalizes separators,
 * and checks whether an incoming HTTP path attempts to read sealed engine files,
 * environment secrets, source server code, or offline release archives.
 */
export function inspectVaultRequestPath(rawPath: string): VaultCheckResult {
  let decoded = String(rawPath || '');
  for (let i = 0; i < 3; i++) {
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return { malformed: true, blocked: true, normalizedPath: decoded };
    }
  }

  const normalized = decoded.replace(/\\/g, '/').replace(/\/+/g, '/');

  // Block proprietary engine vault, skill packs, python scripts, dotfiles (.env, .git),
  // server entrypoints, and standalone release directories over HTTP.
  const isEnvExample = /(^|\/)\.env\.example$/i.test(normalized);
  const blocked =
    /(^|\/)(engine_v43|INTEGRITY_SHA256|SKILL\.md|release_windows_offline|release_windows_portable|release_macos_portable|\.venv|\.git|server)(\/|$)/i.test(
      normalized,
    ) ||
    (!isEnvExample && /(^|\/)\.env(\.[^/]*)?$/i.test(normalized)) ||
    /(^|\/)(server\.(ts|cjs|mjs|js)|package\.json|package-lock\.json|bun\.lockb?)$/i.test(
      normalized,
    ) ||
    /\.py$/i.test(normalized);

  return { malformed: false, blocked, normalizedPath: normalized };
}

/**
 * Resolves a public `/assets/...` overlay path strictly inside `public/assets` or
 * `dist/assets`, rejecting directory traversal (`..`) and out-of-root paths.
 */
export function resolveConfinedAssetPath(
  rootDir: string,
  assetUrlPath: string,
  existsFn: (p: string) => boolean = fs.existsSync,
): string | null {
  if (typeof assetUrlPath !== 'string' || !assetUrlPath.startsWith('/assets/')) {
    return null;
  }
  const normalizedUrl = assetUrlPath.replace(/\\/g, '/');
  if (normalizedUrl.includes('\0') || normalizedUrl.includes('..')) {
    return null;
  }

  const rel = normalizedUrl.replace(/^\/+/, '');
  const relAfterAssets = normalizedUrl.slice('/assets/'.length).replace(/^\/+/, '');
  const allowedRoots: Array<{ root: string; candidateRel: string }> = [
    { root: path.resolve(rootDir, 'shared_assets'), candidateRel: relAfterAssets },
    { root: path.resolve(rootDir, 'public', 'assets'), candidateRel: relAfterAssets },
    { root: path.resolve(rootDir, 'dist', 'assets'), candidateRel: relAfterAssets },
  ];

  for (const { root: allowedRoot, candidateRel } of allowedRoots) {
    if (!candidateRel) continue;
    const candidate = path.resolve(allowedRoot, candidateRel);
    const prefix = allowedRoot.endsWith(path.sep) ? allowedRoot : `${allowedRoot}${path.sep}`;
    if (candidate.startsWith(prefix) && existsFn(candidate)) {
      return candidate;
    }
  }
  void rel;

  return null;
}

/**
 * Clamps render storyboard timing parameters to safe bounded limits so a single
 * malformed request cannot exhaust CPU or disk space.
 */
export function clampRenderBounds(durationRaw: unknown, fpsRaw: unknown): {
  duration: number;
  fps: number;
  totalFrames: number;
} {
  const durationNum = Number(durationRaw);
  const fpsNum = Number(fpsRaw);
  const duration = Number.isFinite(durationNum)
    ? Math.max(1, Math.min(900, durationNum))
    : 60;
  const fps = Number.isFinite(fpsNum) ? Math.max(1, Math.min(60, Math.round(fpsNum))) : 30;
  const totalFrames = Math.max(1, Math.round(duration * fps));
  return { duration, fps, totalFrames };
}

/**
 * Sanitizes a voiceover segment ID into a bounded positive integer and resolves
 * its WAV filename strictly inside `workDir`.
 */
export function resolveSafeClipPath(
  workDir: string,
  rawId: unknown,
  fallbackIndex: number,
): { safeId: number; clipPath: string } | null {
  const parsed = Math.floor(Number(rawId));
  const safeId =
    Number.isFinite(parsed) && parsed >= 1 && parsed <= 999
      ? parsed
      : Math.max(1, Math.min(999, fallbackIndex + 1));
  const resolvedWork = path.resolve(workDir);
  const candidate = path.resolve(resolvedWork, `clip_${String(safeId).padStart(2, '0')}.wav`);
  const prefix = resolvedWork.endsWith(path.sep) ? resolvedWork : `${resolvedWork}${path.sep}`;
  if (!candidate.startsWith(prefix)) return null;
  return { safeId, clipPath: candidate };
}
