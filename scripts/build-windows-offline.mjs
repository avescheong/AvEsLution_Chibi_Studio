/**
 * AvEsLuTion What-If-Born Chibi Studio — Windows Offline Packager
 * Bundles dist/, server.js, engine_v43/ (if present), and a 1-click start_chibi_studio.bat
 * Usage: npm run build:win
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RELEASE_DIR = path.resolve(ROOT, 'release_windows_offline');

console.log('[AvEsLuTion] Building production Vite frontend...');
execSync('npm run build', { stdio: 'inherit', cwd: ROOT });

console.log('[AvEsLuTion] Bundling Express server.ts -> server.js via esbuild...');
execSync(
  'npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js',
  { stdio: 'inherit', cwd: ROOT },
);

console.log(`[AvEsLuTion] Staging Windows offline bundle at ${RELEASE_DIR}...`);
fs.rmSync(RELEASE_DIR, { recursive: true, force: true });
fs.mkdirSync(RELEASE_DIR, { recursive: true });

fs.cpSync(path.resolve(ROOT, 'dist'), path.join(RELEASE_DIR, 'dist'), { recursive: true });
fs.copyFileSync(path.resolve(ROOT, 'server.js'), path.join(RELEASE_DIR, 'server.js'));
fs.copyFileSync(path.resolve(ROOT, 'package.json'), path.join(RELEASE_DIR, 'package.json'));
if (fs.existsSync(path.resolve(ROOT, '.env.example'))) {
  fs.copyFileSync(path.resolve(ROOT, '.env.example'), path.join(RELEASE_DIR, '.env.example'));
}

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
title AvEsLuTion What-If-Born Chibi Studio (v4.3)
set NODE_ENV=production
set PYTHONDONTWRITEBYTECODE=1
echo ==================================================================
echo   AvEsLuTion What-If-Born Chibi Studio — Offline Local Server
echo ==================================================================
if not exist node_modules (
  echo Installing production Node dependencies...
  call npm install --omit=dev
)
python -c "import cairo, cv2, numpy, scipy, pyphen" >nul 2>&1
if errorlevel 1 (
  echo [Notice] Local Python render packages missing. Run once:
  echo   pip install pycairo opencv-python numpy scipy pyphen
)
echo Starting Chibi Studio on http://localhost:3000 ...
start "" http://localhost:3000
node server.js
pause
`;

fs.writeFileSync(path.join(RELEASE_DIR, 'start_chibi_studio.bat'), batContent, 'utf-8');
console.log('[AvEsLuTion] Windows offline bundle ready: release_windows_offline/start_chibi_studio.bat');
