/**
 * Official Node.js Runtime Bundler for Portable Editions (--bundle-node)
 *
 * Downloads the official Node.js binary from https://nodejs.org/dist/<version>/,
 * verifies its SHA-256 digest against SHASUMS256.txt, caches the archive under
 * `.cache/node-runtime/`, and extracts ONLY the standalone `node` binary into:
 *   - Windows: <releaseDir>/runtime/node/node.exe
 *   - macOS:   <releaseDir>/runtime/node/bin/node (mode 0755)
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getOfficialNodeDownloadSpec } from '../src/utils/windowsOfflinePackager.ts';
import { parseZipEntries } from '../src/utils/zip.ts';

async function downloadToBuffer(url) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} downloading ${url}`);
  }
  const ab = await res.arrayBuffer();
  return Buffer.from(ab);
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function extractExpectedSha256(shasumsText, archiveName) {
  for (const line of shasumsText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (match && match[2].trim() === archiveName) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

export async function bundleOfficialNodeRuntime({
  rootDir,
  releaseDir,
  platform,
  nodeVersion,
  arch,
}) {
  const spec = getOfficialNodeDownloadSpec(platform, { nodeVersion, arch });
  const cacheDir = path.resolve(rootDir, '.cache', 'node-runtime', spec.version);
  fs.mkdirSync(cacheDir, { recursive: true });

  const cachedArchivePath = path.join(cacheDir, spec.archiveName);
  const cachedShasumsPath = path.join(cacheDir, 'SHASUMS256.txt');

  let shasumsText = '';
  if (fs.existsSync(cachedShasumsPath)) {
    shasumsText = fs.readFileSync(cachedShasumsPath, 'utf-8');
  } else {
    console.log(`[AvEsLuTion] Fetching Node.js checksums: ${spec.shasumsUrl}`);
    const shaBuf = await downloadToBuffer(spec.shasumsUrl);
    shasumsText = shaBuf.toString('utf-8');
    fs.writeFileSync(cachedShasumsPath, shasumsText, 'utf-8');
  }

  const expectedHash = extractExpectedSha256(shasumsText, spec.archiveName);
  if (!expectedHash) {
    throw new Error(`Could not find SHA-256 entry for ${spec.archiveName} in SHASUMS256.txt`);
  }

  let archiveBuf;
  if (fs.existsSync(cachedArchivePath)) {
    const existing = fs.readFileSync(cachedArchivePath);
    if (sha256Hex(existing) === expectedHash) {
      console.log(`[AvEsLuTion] Reusing verified cached Node.js archive: ${spec.archiveName}`);
      archiveBuf = existing;
    }
  }

  if (!archiveBuf) {
    console.log(`[AvEsLuTion] Downloading official Node.js ${spec.version} (${spec.platform}/${spec.arch})...`);
    archiveBuf = await downloadToBuffer(spec.url);
    const actualHash = sha256Hex(archiveBuf);
    if (actualHash !== expectedHash) {
      throw new Error(
        `SHA-256 mismatch for ${spec.archiveName}: expected ${expectedHash}, got ${actualHash}`,
      );
    }
    fs.writeFileSync(cachedArchivePath, archiveBuf);
    console.log(`[AvEsLuTion] Verified SHA-256 for ${spec.archiveName}.`);
  }

  const targetFullPath = path.resolve(releaseDir, spec.targetBinaryRelPath);
  fs.mkdirSync(path.dirname(targetFullPath), { recursive: true });

  if (spec.archiveType === 'zip') {
    const entries = await parseZipEntries(new Uint8Array(archiveBuf));
    const nodeBytes =
      entries.get('node.exe') ||
      entries.get(spec.extractedBinaryRelPath) ||
      Array.from(entries.entries()).find(([k]) => k.toLowerCase().endsWith('/node.exe'))?.[1];
    if (!nodeBytes) {
      throw new Error(`node.exe not found inside ${spec.archiveName}`);
    }
    fs.writeFileSync(targetFullPath, nodeBytes);
  } else {
    // Extract only the single `bin/node` executable from the official macOS .tar.gz
    const extractTmp = path.join(cacheDir, `_extract_${spec.arch}`);
    fs.rmSync(extractTmp, { recursive: true, force: true });
    fs.mkdirSync(extractTmp, { recursive: true });
    try {
      execFileSync('tar', ['-xzf', cachedArchivePath, '-C', extractTmp, spec.extractedBinaryRelPath], {
        stdio: 'pipe',
      });
      const extractedBin = path.join(extractTmp, spec.extractedBinaryRelPath);
      if (!fs.existsSync(extractedBin)) {
        throw new Error(`Extracted Node binary missing at ${spec.extractedBinaryRelPath}`);
      }
      fs.copyFileSync(extractedBin, targetFullPath);
      try {
        fs.chmodSync(targetFullPath, 0o755);
      } catch {
        // chmod is a no-op on Windows hosts; ZIP unixMode still preserves 0o100755
      }
    } finally {
      fs.rmSync(extractTmp, { recursive: true, force: true });
    }
  }

  const sizeMb = Number((fs.statSync(targetFullPath).size / (1024 * 1024)).toFixed(2));
  console.log(
    `[AvEsLuTion] Bundled Node.js ${spec.version} (${spec.arch}) -> ${spec.targetBinaryRelPath} (${sizeMb} MB)`,
  );

  return {
    version: spec.version,
    arch: spec.arch,
    binaryPath: spec.targetBinaryRelPath,
    sizeMb,
  };
}
