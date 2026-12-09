/**
 * AvEsLuTion What-If-Born Chibi Studio — Combined Portable Release Orchestrator
 *
 * Builds both Windows Portable (.zip) and macOS Portable (.zip) in one pass,
 * forwarding all optional CLI flags (e.g., `--bundle-node`, `--node-version=v20.18.3`,
 * `--mac-arch=arm64|x64`, `--skip-vite`) to both packagers cleanly.
 *
 * Usage:
 *   npm run build:portable
 *   npm run build:portable -- --bundle-node
 *   npm run build:portable -- --bundle-node --node-version=v20.18.3 --mac-arch=x64
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const forwardedArgs = process.argv.slice(2);

function resolveTsxBin() {
  const ext = process.platform === 'win32' ? '.cmd' : '';
  const localBin = path.resolve(ROOT, 'node_modules', '.bin', `tsx${ext}`);
  return fs.existsSync(localBin) ? localBin : 'tsx';
}

function runPackager(scriptRelPath, extraArgs) {
  execFileSync(resolveTsxBin(), [scriptRelPath, ...extraArgs], {
    stdio: 'inherit',
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: 'production', PYTHONDONTWRITEBYTECODE: '1' },
  });
}

runPackager('scripts/build-windows-offline.mjs', forwardedArgs);

const macArgs = forwardedArgs.includes('--skip-vite')
  ? forwardedArgs
  : ['--skip-vite', ...forwardedArgs];
runPackager('scripts/build-macos-portable.mjs', macArgs);
