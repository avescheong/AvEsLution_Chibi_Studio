/**
 * AvEsLuTion What-If-Born Chibi Studio — Windows Offline Packager
 * Bundles dist/, server.js, runtime node_modules/, engine_v43/ (if present),
 * start_chibi_studio.bat, README_OFFLINE.txt, and a distributable .zip archive.
 * Usage: npm run build:win (or bun run build:win)
 */
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RELEASE_DIR = path.resolve(ROOT, 'release_windows_offline');
const ZIP_PATH = path.resolve(ROOT, 'AvEsLuTion_Chibi_Studio_Windows_Offline.zip');

const rootPkg = JSON.parse(fs.readFileSync(path.resolve(ROOT, 'package.json'), 'utf-8'));
const runtimeDeps = {
  '@google/genai': rootPkg.dependencies?.['@google/genai'] || '^3.6.1',
  dotenv: rootPkg.dependencies?.dotenv || '^17.2.3',
  express: rootPkg.dependencies?.express || '^4.21.2',
};

console.log('[AvEsLuTion] Building production Vite frontend...');
execSync('npm run build', { stdio: 'inherit', cwd: ROOT });

console.log(`[AvEsLuTion] Staging Windows offline bundle at ${RELEASE_DIR}...`);
fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
fs.mkdirSync(RELEASE_DIR, { recursive: true });

console.log('[AvEsLuTion] Bundling Express server.ts -> release_windows_offline/server.js via esbuild...');
execSync(
  'npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=release_windows_offline/server.js',
  { stdio: 'inherit', cwd: ROOT },
);

fs.cpSync(path.resolve(ROOT, 'dist'), path.join(RELEASE_DIR, 'dist'), { recursive: true });
if (fs.existsSync(path.resolve(ROOT, '.env.example'))) {
  fs.copyFileSync(path.resolve(ROOT, '.env.example'), path.join(RELEASE_DIR, '.env.example'));
}

const runtimePkg = {
  name: 'aveslution-chibi-studio-offline',
  private: true,
  version: '4.3.0',
  type: 'module',
  scripts: {
    start: 'node server.js',
  },
  dependencies: runtimeDeps,
};
fs.writeFileSync(
  path.join(RELEASE_DIR, 'package.json'),
  JSON.stringify(runtimePkg, null, 2) + '\n',
  'utf-8',
);

console.log('[AvEsLuTion] Installing flat production node_modules into release_windows_offline/...');
execSync('npm install --omit=dev --no-audit --no-fund', {
  stdio: 'inherit',
  cwd: RELEASE_DIR,
});

const engineDir = path.resolve(ROOT, 'engine_v43');
if (fs.existsSync(engineDir)) {
  console.log('[AvEsLuTion] Copying engine_v43/ Python engine pack...');
  fs.cpSync(engineDir, path.join(RELEASE_DIR, 'engine_v43'), {
    recursive: true,
    filter: (src) => !src.includes('__pycache__') && !src.endsWith('.pyc'),
  });
} else {
  console.log('[AvEsLuTion] Note: engine_v43/ not found yet — copy engine_v43/ into release folder before local rendering.');
}

const batContent = `@echo off
cd /d "%~dp0"
title AvEsLuTion What-If-Born Chibi Studio (v4.3)
set NODE_ENV=production
set PYTHONDONTWRITEBYTECODE=1
echo ==================================================================
echo   AvEsLuTion What-If-Born Chibi Studio - Offline Local Server
echo ==================================================================
where node >nul 2>&1
if errorlevel 1 (
  echo [Error] Node.js v18+ was not found on PATH.
  echo Please install Node.js from https://nodejs.org/ and re-run this script.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing production Node dependencies...
  call npm install --omit=dev
)
python -c "import cairo, cv2, numpy, scipy, pyphen" >nul 2>&1
if errorlevel 1 (
  echo [Notice] Local Python render packages missing. Run once if using local MP4 export:
  echo   pip install pycairo opencv-python numpy scipy pyphen
)
echo Starting Chibi Studio on http://localhost:3000 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start \"\" http://localhost:3000"
node server.js
pause
`;

fs.writeFileSync(path.join(RELEASE_DIR, 'start_chibi_studio.bat'), batContent, 'utf-8');

const readmeContent = `AvEsLuTion What-If-Born Chibi Studio (v4.3) — Windows Offline Package
====================================================================

1. PREREQUISITES
   - Node.js v18 or newer (required to run the local Studio server).
   - Optional (only needed for local v4.3 Python MP4 video rendering in Step 9: Export):
     * Python 3 with packages: pip install pycairo opencv-python numpy scipy pyphen
     * FFmpeg on your system PATH

2. HOW TO RUN OFFLINE
   - Double-click start_chibi_studio.bat
   - Your browser will automatically open http://localhost:3000 once the server starts.
   - All runtime Node dependencies are pre-bundled in node_modules/ — no internet required.

3. GEMINI BRIDGE VS. DIRECT API MODE (OPTIONAL)
   - The Studio works out of the box offline in "Gemini Bridge" mode (toggleable in the top bar).
   - To enable "API" mode, copy .env.example to .env and set GEMINI_API_KEY.
`;

fs.writeFileSync(path.join(RELEASE_DIR, 'README_OFFLINE.txt'), readmeContent, 'utf-8');

console.log(`[AvEsLuTion] Creating archive ${path.basename(ZIP_PATH)}...`);
fs.rmSync(ZIP_PATH, { force: true });
execFileSync(
  'powershell',
  [
    '-NoProfile',
    '-Command',
    `Compress-Archive -Path '${RELEASE_DIR.replace(/'/g, "''")}' -DestinationPath '${ZIP_PATH.replace(/'/g, "''")}' -Force`,
  ],
  { stdio: 'inherit', cwd: ROOT },
);

console.log('[AvEsLuTion] Windows offline bundle ready:');
console.log(`  Folder: ${RELEASE_DIR}`);
console.log(`  Launcher: ${path.join(RELEASE_DIR, 'start_chibi_studio.bat')}`);
console.log(`  Zip: ${ZIP_PATH}`);
