/**
 * AvEsLuTion What-If-Born Chibi Studio — Windows Portable Edition Packager
 *
 * Builds a completely self-contained Windows Portable bundle requiring zero `npm install`
 * and zero internet connection (auto-detects local `runtime\node\node.exe` or system Node.js 18+):
 *   - release_windows_portable/
 *   - AvEsLuTion_Chibi_Studio_Windows_Portable.zip
 *
 * Usage: npm run build:win  (or: npx tsx scripts/build-windows-offline.mjs)
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  WINDOWS_PORTABLE_ROOT_FOLDER,
  WINDOWS_PORTABLE_ZIP_NAME,
  buildDeflateZip,
  buildSetupMp4RendererBat,
  buildStartStudioBat,
  buildWindowsReadmeTxt,
  parsePortableCliArgs,
  shouldIncludeInWindowsOfflinePackage,
} from '../src/utils/windowsOfflinePackager.ts';
import { bundleOfficialNodeRuntime } from './bundle-node-runtime.mjs';

const ROOT = process.cwd();
const RELEASE_DIR = path.resolve(ROOT, 'release_windows_portable');
const ZIP_PATH = path.resolve(ROOT, WINDOWS_PORTABLE_ZIP_NAME);
const cli = parsePortableCliArgs(process.argv.slice(2));
const skipVite = cli.skipVite;

function runTool(cmd, args, cwd) {
  execFileSync(cmd, args, {
    stdio: 'inherit',
    cwd,
    env: { ...process.env, NODE_ENV: 'production', PYTHONDONTWRITEBYTECODE: '1' },
  });
}

function resolveBin(name) {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const localBin = path.resolve(ROOT, 'node_modules', '.bin', `${name}${ext}`);
  return fs.existsSync(localBin) ? localBin : name;
}

function copyFilteredDir(srcRoot, dstRoot, relPrefix = '') {
  const items = fs.readdirSync(srcRoot, { withFileTypes: true });
  for (const item of items) {
    const relPosix = relPrefix ? `${relPrefix}/${item.name}` : item.name;
    if (!shouldIncludeInWindowsOfflinePackage(relPosix)) continue;
    const srcPath = path.join(srcRoot, item.name);
    const dstPath = path.join(dstRoot, item.name);
    if (item.isDirectory()) {
      fs.mkdirSync(dstPath, { recursive: true });
      copyFilteredDir(srcPath, dstPath, relPosix);
    } else if (item.isFile()) {
      fs.mkdirSync(path.dirname(dstPath), { recursive: true });
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function collectFilesForZip(dirPath, zipPrefix, out) {
  const items = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const item of items) {
    const fullPath = path.join(dirPath, item.name);
    const entryName = `${zipPrefix}/${item.name}`;
    if (item.isDirectory()) {
      collectFilesForZip(fullPath, entryName, out);
    } else if (item.isFile()) {
      const stat = fs.statSync(fullPath);
      out.push({
        name: entryName,
        data: fs.readFileSync(fullPath),
        mtime: stat.mtime,
      });
    }
  }
}

// 1. Build production Vite frontend (unless --skip-vite & dist/ already exists)
const distDir = path.resolve(ROOT, 'dist');
if (!skipVite || !fs.existsSync(path.join(distDir, 'index.html'))) {
  console.log('[AvEsLuTion] Building production Vite frontend (dist/)...');
  runTool(resolveBin('vite'), ['build'], ROOT);
} else {
  console.log('[AvEsLuTion] Reusing existing production dist/ build.');
}

// 2. Stage clean release directory
console.log(`[AvEsLuTion] Staging Windows Portable bundle at ${RELEASE_DIR}...`);
fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
fs.mkdirSync(RELEASE_DIR, { recursive: true });

// 3. Bundle Express server.ts + all runtime JS dependencies into a SINGLE self-contained server.cjs
console.log('[AvEsLuTion] Bundling standalone offline server -> release_windows_portable/server.cjs...');
runTool(
  resolveBin('esbuild'),
  [
    'server.ts',
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--target=node18',
    '--external:vite',
    '--outfile=release_windows_portable/server.cjs',
  ],
  ROOT,
);

// 4. Copy filtered dist/ (excludes scratch assets/aistudio/ and any secret files)
console.log('[AvEsLuTion] Copying offline frontend, audio SFX, comic FX, and working samples...');
const stagedDist = path.join(RELEASE_DIR, 'dist');
fs.mkdirSync(stagedDist, { recursive: true });
copyFilteredDir(distDir, stagedDist);

// 5. Copy .env.example ONLY (never .env or any live credentials)
const envExample = path.resolve(ROOT, '.env.example');
if (fs.existsSync(envExample)) {
  fs.copyFileSync(envExample, path.join(RELEASE_DIR, '.env.example'));
}

// 6. Write minimal package.json (for convenience if a user runs `npm start`)
const rootPkg = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'package.json'), 'utf-8'));
const studioVersion = String(rootPkg.version || '4.3.4');
const runtimePkg = {
  name: 'aveslution-chibi-studio-windows-portable',
  private: true,
  version: studioVersion,
  scripts: {
    start: 'node server.cjs',
  },
};
fs.writeFileSync(
  path.join(RELEASE_DIR, 'package.json'),
  JSON.stringify(runtimePkg, null, 2) + '\n',
  'utf-8',
);

// 7. Copy local Python v4.3 rendering engine & offline fonts if present (excluding __pycache__ / *.pyc)
const engineDir = path.resolve(ROOT, 'engine_v43');
let includesLocalMp4Engine = false;
if (fs.existsSync(engineDir)) {
  console.log('[AvEsLuTion] Bundling local Python v4.3 renderer (engine_v43/)...');
  const stagedEngine = path.join(RELEASE_DIR, 'engine_v43');
  fs.mkdirSync(stagedEngine, { recursive: true });
  copyFilteredDir(engineDir, stagedEngine, 'engine_v43');
  includesLocalMp4Engine = true;
}

const fontsDir = path.resolve(ROOT, 'shared_assets', 'fonts');
if (fs.existsSync(fontsDir)) {
  const stagedFonts = path.join(RELEASE_DIR, 'shared_assets', 'fonts');
  fs.mkdirSync(stagedFonts, { recursive: true });
  copyFilteredDir(fontsDir, stagedFonts, 'shared_assets/fonts');
}

// 7b. Optional Zero-Prerequisite Node.js Runtime Bundler (--bundle-node)
let bundledNode = null;
if (cli.bundleNode) {
  bundledNode = await bundleOfficialNodeRuntime({
    rootDir: ROOT,
    releaseDir: RELEASE_DIR,
    platform: 'windows',
    nodeVersion: cli.nodeVersion,
    arch: 'x64',
  });
}

// 8. Write Windows CRLF launchers & README
const builtAtIso = new Date().toISOString();
fs.writeFileSync(path.join(RELEASE_DIR, 'start_chibi_studio.bat'), buildStartStudioBat(), 'utf-8');
fs.writeFileSync(
  path.join(RELEASE_DIR, 'setup_mp4_renderer.bat'),
  buildSetupMp4RendererBat(),
  'utf-8',
);
fs.writeFileSync(
  path.join(RELEASE_DIR, 'README_WINDOWS_PORTABLE.txt'),
  buildWindowsReadmeTxt({
    builtAtIso,
    version: studioVersion,
    bundledNodeVersion: bundledNode?.version || null,
  }),
  'utf-8',
);

// 9. Package everything into a single DEFLATE .zip archive with a clean top-level folder
console.log(`[AvEsLuTion] Packing ${WINDOWS_PORTABLE_ZIP_NAME} (DEFLATE)...`);
const zipEntries = [];
collectFilesForZip(RELEASE_DIR, WINDOWS_PORTABLE_ROOT_FOLDER, zipEntries);

const zipBuffer = buildDeflateZip(zipEntries);
const tmpZipPath = `${ZIP_PATH}.tmp`;
fs.writeFileSync(tmpZipPath, zipBuffer);
fs.renameSync(tmpZipPath, ZIP_PATH);

const manifest = {
  platform: 'windows',
  filename: WINDOWS_PORTABLE_ZIP_NAME,
  rootFolder: WINDOWS_PORTABLE_ROOT_FOLDER,
  version: studioVersion,
  builtAt: builtAtIso,
  fileCount: zipEntries.length,
  sizeBytes: zipBuffer.length,
  sizeMb: Number((zipBuffer.length / (1024 * 1024)).toFixed(2)),
  requiresNodeInstallOnly: !bundledNode,
  requiresNpmInstall: false,
  supportsPortableNodeDir: 'runtime/node/node.exe',
  autoPortFallbackRange: '3000-3010',
  bundledNode,
  includesSamples: ['Cleopatra VII', 'Sun Wukong'],
  includesLocalMp4Engine,
};
fs.writeFileSync(
  path.join(RELEASE_DIR, 'PACKAGE_MANIFEST.json'),
  JSON.stringify(manifest, null, 2) + '\n',
  'utf-8',
);

console.log('[AvEsLuTion] Windows Portable package ready:');
console.log(`  Folder:   ${RELEASE_DIR}`);
console.log(`  Launcher: ${path.join(RELEASE_DIR, 'start_chibi_studio.bat')}`);
if (bundledNode) {
  console.log(`  Node.js:  Bundled ${bundledNode.version} (${bundledNode.arch}) -> ${bundledNode.binaryPath}`);
}
console.log(`  Archive:  ${ZIP_PATH} (${manifest.sizeMb} MB, ${manifest.fileCount} files)`);
