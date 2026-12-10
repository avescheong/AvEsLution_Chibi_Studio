import fs from 'node:fs';
import http from 'node:http';
import zlib from 'node:zlib';

export const WINDOWS_PORTABLE_ZIP_NAME = 'AvEsLuTion_Chibi_Studio_Windows_Portable.zip';
export const WINDOWS_PORTABLE_ROOT_FOLDER = 'AvEsLuTion_Chibi_Studio_Windows_Portable';
export const MACOS_PORTABLE_ZIP_NAME = 'AvEsLuTion_Chibi_Studio_macOS_Portable.zip';
export const MACOS_PORTABLE_ROOT_FOLDER = 'AvEsLuTion_Chibi_Studio_macOS_Portable';
export const PORTABLE_DEFAULT_PORT = 3000;
export const PORTABLE_MAX_FALLBACK_OFFSET = 10;
export const ACTIVE_PORT_FILENAME = '.studio_active_port';
export const DEFAULT_BUNDLED_NODE_VERSION = 'v20.18.3';

// Backward-compatible aliases kept for existing callers and tests
export const WINDOWS_OFFLINE_ZIP_NAME = WINDOWS_PORTABLE_ZIP_NAME;
export const WINDOWS_OFFLINE_ROOT_FOLDER = WINDOWS_PORTABLE_ROOT_FOLDER;

export interface PortableCliOptions {
  skipVite: boolean;
  bundleNode: boolean;
  nodeVersion: string;
  macArch: 'arm64' | 'x64';
}

export interface OfficialNodeDownloadSpec {
  version: string;
  platform: 'windows' | 'macos';
  arch: 'x64' | 'arm64';
  archiveName: string;
  url: string;
  shasumsUrl: string;
  archiveType: 'zip' | 'tar.gz';
  extractedBinaryRelPath: string;
  targetBinaryRelPath: string;
}

/**
 * Returns the ordered candidate ports starting at `preferredPort` up through
 * `preferredPort + maxOffset` (default 3000..3010), clamped to valid TCP ports.
 */
export function buildPortCandidateList(
  preferredPort: number = PORTABLE_DEFAULT_PORT,
  maxOffset: number = PORTABLE_MAX_FALLBACK_OFFSET,
): number[] {
  const base =
    Number.isInteger(preferredPort) && preferredPort >= 1024 && preferredPort <= 65535
      ? preferredPort
      : PORTABLE_DEFAULT_PORT;
  const span = Math.max(0, Math.min(50, Math.floor(maxOffset)));
  const ports: number[] = [];
  for (let offset = 0; offset <= span; offset++) {
    const port = base + offset;
    if (port <= 65535) ports.push(port);
  }
  return ports;
}

/**
 * Starts an HTTP/Express listener on `preferredPort`. When `allowFallback` is enabled
 * and a port fails with `EADDRINUSE`, automatically tries subsequent ports up to
 * `preferredPort + maxOffset` (3000–3010 by default) and optionally writes the bound
 * port to `portFilePath` so desktop launchers open the exact active URL.
 */
export async function listenWithPortFallback(
  requestListener: http.RequestListener,
  preferredPort: number,
  host: string = '0.0.0.0',
  options?: {
    allowFallback?: boolean;
    maxOffset?: number;
    portFilePath?: string;
  },
): Promise<{ server: http.Server; port: number; fellBack: boolean }> {
  const allowFallback = Boolean(options?.allowFallback);
  const candidates = allowFallback
    ? buildPortCandidateList(preferredPort, options?.maxOffset ?? PORTABLE_MAX_FALLBACK_OFFSET)
    : [preferredPort];

  let lastErr: Error | null = null;
  for (let idx = 0; idx < candidates.length; idx++) {
    const port = candidates[idx];
    const server = http.createServer(requestListener);
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (err: NodeJS.ErrnoException) => {
          server.off('listening', onListening);
          reject(err);
        };
        const onListening = () => {
          server.off('error', onError);
          resolve();
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });

      if (options?.portFilePath) {
        try {
          fs.writeFileSync(options.portFilePath, `${port}\n`, 'utf-8');
        } catch {
          // Non-fatal if read-only media
        }
      }
      return { server, port, fellBack: idx > 0 };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      try {
        server.close();
      } catch {
        // Ignore close errors on failed bind
      }
      if (code === 'EADDRINUSE' && idx < candidates.length - 1) {
        lastErr = err as Error;
        continue;
      }
      throw err;
    }
  }

  throw lastErr || new Error(`No available ports found in range ${candidates[0]}–${candidates[candidates.length - 1]}.`);
}

/**
 * Parses CLI flags shared across `build-portable.mjs`, `build-windows-offline.mjs`,
 * and `build-macos-portable.mjs`.
 */
export function parsePortableCliArgs(argv: string[]): PortableCliOptions {
  const skipVite = argv.includes('--skip-vite');
  const bundleNode = argv.includes('--bundle-node');

  let nodeVersion = DEFAULT_BUNDLED_NODE_VERSION;
  let macArch: 'arm64' | 'x64' = 'arm64';

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--node-version=')) {
      const raw = arg.slice('--node-version='.length).trim();
      if (raw) nodeVersion = raw.startsWith('v') ? raw : `v${raw}`;
    } else if (arg === '--node-version' && argv[i + 1]) {
      const raw = argv[i + 1].trim();
      if (raw) nodeVersion = raw.startsWith('v') ? raw : `v${raw}`;
    } else if (arg.startsWith('--mac-arch=')) {
      const raw = arg.slice('--mac-arch='.length).trim().toLowerCase();
      if (raw === 'x64' || raw === 'arm64') macArch = raw;
    } else if (arg === '--mac-arch' && argv[i + 1]) {
      const raw = argv[i + 1].trim().toLowerCase();
      if (raw === 'x64' || raw === 'arm64') macArch = raw;
    }
  }

  return { skipVite, bundleNode, nodeVersion, macArch };
}

/**
 * Builds the official nodejs.org binary download specification & target portable runtime path.
 */
export function getOfficialNodeDownloadSpec(
  platform: 'windows' | 'macos',
  options?: { nodeVersion?: string; arch?: 'x64' | 'arm64' },
): OfficialNodeDownloadSpec {
  const rawVer = (options?.nodeVersion || DEFAULT_BUNDLED_NODE_VERSION).trim();
  const version = rawVer.startsWith('v') ? rawVer : `v${rawVer}`;
  if (!/^v\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Invalid Node.js version "${rawVer}". Expected format like v20.18.3.`);
  }

  if (platform === 'windows') {
    const arch: 'x64' | 'arm64' = options?.arch === 'arm64' ? 'arm64' : 'x64';
    const baseName = `node-${version}-win-${arch}`;
    const archiveName = `${baseName}.zip`;
    return {
      version,
      platform,
      arch,
      archiveName,
      url: `https://nodejs.org/dist/${version}/${archiveName}`,
      shasumsUrl: `https://nodejs.org/dist/${version}/SHASUMS256.txt`,
      archiveType: 'zip',
      extractedBinaryRelPath: `${baseName}/node.exe`,
      targetBinaryRelPath: 'runtime/node/node.exe',
    };
  }

  const arch: 'x64' | 'arm64' = options?.arch === 'x64' ? 'x64' : 'arm64';
  const baseName = `node-${version}-darwin-${arch}`;
  const archiveName = `${baseName}.tar.gz`;
  return {
    version,
    platform,
    arch,
    archiveName,
    url: `https://nodejs.org/dist/${version}/${archiveName}`,
    shasumsUrl: `https://nodejs.org/dist/${version}/SHASUMS256.txt`,
    archiveType: 'tar.gz',
    extractedBinaryRelPath: `${baseName}/bin/node`,
    targetBinaryRelPath: 'runtime/node/bin/node',
  };
}

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  mtime?: Date;
  /** Optional POSIX file mode (e.g. 0o100755 for executable macOS .command scripts). */
  unixMode?: number;
}

export interface PythonBinarySpec {
  cmd: string;
  prefixArgs: string[];
}

/**
 * Returns candidate Python commands ordered appropriately for Windows vs POSIX.
 * Windows typically installs `python` or the `py -3` launcher (not `python3`).
 */
export function getPythonCandidates(platform: NodeJS.Platform = process.platform): PythonBinarySpec[] {
  if (platform === 'win32') {
    return [
      { cmd: 'python', prefixArgs: [] },
      { cmd: 'py', prefixArgs: ['-3'] },
      { cmd: 'python3', prefixArgs: [] },
    ];
  }
  return [
    { cmd: 'python3', prefixArgs: [] },
    { cmd: 'python', prefixArgs: [] },
  ];
}

/**
 * Strict allow/block filter for staging files into portable offline packages.
 * Never allows local secrets (.env, .env.local), git metadata, node_modules,
 * Python caches, or unused AI Studio chat upload attachments.
 */
export function shouldIncludeInWindowsOfflinePackage(relativePosixPath: string): boolean {
  const normalized = relativePosixPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  if (!normalized) return false;

  const segments = normalized.split('/');
  const baseName = segments[segments.length - 1];

  if (
    segments.some(
      (s) =>
        s === '.git' ||
        s === 'node_modules' ||
        s === '__pycache__' ||
        s === '.playwright-cli' ||
        s === '.venv' ||
        s === '.cache',
    )
  ) {
    return false;
  }

  // Exclude chat attachment scratch images inside public/dist assets/aistudio
  if (normalized.startsWith('assets/aistudio/') || normalized === 'assets/aistudio') {
    return false;
  }

  // Strictly block any .env secret file except .env.example
  if (baseName.startsWith('.env') && baseName !== '.env.example') {
    return false;
  }

  // Block compiled python caches, transient runtime port markers & OS junk files
  if (
    baseName.endsWith('.pyc') ||
    baseName.endsWith('.pyo') ||
    baseName === ACTIVE_PORT_FILENAME ||
    baseName === '.DS_Store' ||
    baseName === 'Thumbs.db'
  ) {
    return false;
  }

  return true;
}

function toCrlf(text: string): string {
  return text.replace(/\r?\n/g, '\r\n');
}

function toLf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

/**
 * Generates the Windows 10/11 1-click portable launcher (.bat with CRLF line endings).
 * Checks for a local portable Node.js binary in `runtime\node\node.exe` or `node\node.exe`
 * first (for true zero-install USB portability), then falls back to system Node.js 18+.
 */
export function buildStartStudioBat(): string {
  return toCrlf(`@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title AvEsLuTion What-If-Born Chibi Studio (Windows Portable Edition)

set "NODE_ENV=production"
set "PYTHONDONTWRITEBYTECODE=1"
set "PORT_AUTO_FALLBACK=1"
if "%PORT%"=="" set "PORT=3000"
set "PORT_FILE=%~dp0${ACTIVE_PORT_FILENAME}"
if exist "%PORT_FILE%" del /f /q "%PORT_FILE%" >nul 2>&1

echo ====================================================================
echo   AvEsLuTion What-If-Born Chibi Studio - Windows Portable Edition
echo ====================================================================
echo.

set "NODE_BIN="
if exist "%~dp0runtime\\node\\node.exe" set "NODE_BIN=%~dp0runtime\\node\\node.exe"
if "%NODE_BIN%"=="" if exist "%~dp0node\\node.exe" set "NODE_BIN=%~dp0node\\node.exe"
if "%NODE_BIN%"=="" (
  where node >nul 2>&1
  if not errorlevel 1 set "NODE_BIN=node"
)

if "%NODE_BIN%"=="" (
  echo [Action Required] Node.js 18 or newer was not found.
  echo.
  echo   Option A - System Install:
  echo     Download the free LTS installer from: https://nodejs.org/
  echo.
  echo   Option B - 100%% Portable USB Drive ^(zero install^):
  echo     Download the Windows .zip binary from https://nodejs.org/dist/latest-v20.x/
  echo     and extract node.exe into: %~dp0runtime\\node\\node.exe
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('"%NODE_BIN%" -v') do set "NODE_VER=%%v"
echo [OK] Node.js detected: !NODE_VER! ^(%NODE_BIN%^)
echo [OK] Starting portable Studio server ^(preferred port %PORT%, auto-fallback 3000-3010^)...
echo [Tip] Keep this window open while creating videos. Close it to stop the Studio.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$pf = $env:PORT_FILE; $base = [int]$env:PORT; for ($i = 0; $i -lt 40; $i++) { $targetPort = $null; if ($pf -and (Test-Path $pf)) { $raw = (Get-Content -Raw $pf).Trim(); if ($raw -match '^[0-9]+$') { $targetPort = [int]$raw } }; if ($targetPort) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri ('http://localhost:' + $targetPort + '/api/health') -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process ('http://localhost:' + $targetPort); break } } catch {} }; Start-Sleep -Milliseconds 350 }"

"%NODE_BIN%" "%~dp0server.cjs"
set "EXIT_CODE=%ERRORLEVEL%"
if exist "%PORT_FILE%" del /f /q "%PORT_FILE%" >nul 2>&1

echo.
if not "%EXIT_CODE%"=="0" (
  echo [Notice] Studio server stopped with code %EXIT_CODE%.
  echo If ports 3000-3010 are all busy, run: set PORT=3100 ^&^& start_chibi_studio.bat
)
pause
`);
}

/**
 * Generates an optional 1-click Windows helper script to create a local `.venv`
 * inside the portable folder and install Python libraries for 1080p MP4 rendering.
 */
export function buildSetupMp4RendererBat(): string {
  return toCrlf(`@echo off
setlocal
cd /d "%~dp0"
title AvEsLuTion Studio - Optional Local 1080p MP4 Renderer Setup (Windows)

echo ====================================================================
echo   Optional Setup: Local 1080p H.264 MP4 + 9:16 Short Renderer
echo ====================================================================
echo.
echo Note: Built-in browser video export (.webm) already works with ZERO setup!
echo Only run this script if you also want local Python 1080p MP4 rendering.
echo.

set "PY_CMD="
where py >nul 2>&1 && set "PY_CMD=py -3"
if "%PY_CMD%"=="" (
  where python >nul 2>&1 && set "PY_CMD=python"
)

if "%PY_CMD%"=="" (
  echo [Missing] Python 3.10+ was not found on PATH.
  echo Install Python 3.10+ from https://www.python.org/downloads/
  echo Make sure to check "Add Python to PATH" during installation.
  echo.
  pause
  exit /b 1
)

echo [1/3] Creating portable Python environment (.venv)...
if not exist "%~dp0.venv\\Scripts\\python.exe" (
  %PY_CMD% -m venv "%~dp0.venv"
)
set "VENV_PY=%~dp0.venv\\Scripts\\python.exe"
if not exist "%VENV_PY%" set "VENV_PY=%PY_CMD%"

echo [2/3] Installing pinned Python rendering packages from engine_v43\\requirements.txt...
"%VENV_PY%" -m pip install --upgrade pip
if exist "%~dp0engine_v43\\requirements.txt" (
  "%VENV_PY%" -m pip install -r "%~dp0engine_v43\\requirements.txt"
) else (
  "%VENV_PY%" -m pip install pycairo opencv-python-headless numpy scipy Pillow pyphen
)
if errorlevel 1 (
  echo.
  echo [Warning] Some Python packages could not be installed automatically.
  echo Try installing Visual C++ Build Tools or running this script as Administrator.
)

echo.
echo [3/3] Checking FFmpeg availability...
where ffmpeg >nul 2>&1
if errorlevel 1 (
  echo [Missing] FFmpeg was not found on PATH.
  echo Install FFmpeg on Windows easily via PowerShell:
  echo   winget install Gyan.FFmpeg
  echo Then restart your terminal and launch start_chibi_studio.bat.
) else (
  echo [OK] FFmpeg is installed and ready!
)

echo.
echo Setup check complete. Double-click start_chibi_studio.bat to launch the Studio.
pause
`);
}

/**
 * Generates the Windows Portable plain-language README (CRLF line endings).
 */
export function buildWindowsReadmeTxt(meta: {
  builtAtIso: string;
  version?: string;
  bundledNodeVersion?: string | null;
}): string {
  const version = meta.version || '4.3.5';
  const nodeLine = meta.bundledNodeVersion
    ? `- Bundled portable Node.js ${meta.bundledNodeVersion} included at runtime\\node\\node.exe (100% zero installs!)`
    : `- Requires Node.js v18 or newer (free from https://nodejs.org/), OR drop node.exe into runtime\\node\\node.exe for zero-install USB use.`;
  return toCrlf(`AvEsLuTion What-If-Born Chibi Studio (v${version}) - Windows Portable Edition
========================================================================
Built: ${meta.builtAtIso}

WHAT IS INCLUDED IN THIS PORTABLE PACKAGE
-----------------------------------------
- Self-contained local Studio server (server.cjs - zero npm install required!)
- Complete pre-built Studio web interface (dist/)
- Both working sample episodes ready to open offline:
    * Cleopatra VII (36 scenes, 30 sprites, 139.4s narration)
    * Sun Wukong    (9 scenes, 9 sprites, 42.3s narration)
- Built-in SFX library, hand-inked comic FX, callouts, and vector stickers
- Local v4.3 Python 1080p MP4 render engine (engine_v43/) including:
    * schema_adapter.py (1-to-1 UI storyboard parity)
    * headless_runner.py (CLI closed-loop renderer + RENDER_RECEIPT.json)
    * check_env.py & requirements.txt (runtime + SHA-256 vault verifier)
- 1-click Windows launchers (start_chibi_studio.bat & setup_mp4_renderer.bat)
${meta.bundledNodeVersion ? `- Zero-prerequisite bundled Node.js ${meta.bundledNodeVersion} (runtime\\node\\node.exe)\n` : ''}
HOW TO RUN ON WINDOWS (2 STEPS)
-------------------------------
1. Unzip this entire folder anywhere on your PC or USB drive
   (for example: C:\\AvEsLuTion_Studio\\ or D:\\AvEsLuTion_Studio\\).
   (Important: Do NOT run the .bat file from inside the zipped preview window - extract first!)

2. Double-click: start_chibi_studio.bat
   ${nodeLine}
   - No internet connection and no "npm install" are required.
   - Your browser will automatically open http://localhost:3000 (or automatically fall back
     to the next free port between 3001 and 3010 if port 3000 is already busy).

WORKS 100% OFFLINE
------------------
- Open the Cleopatra VII or Sun Wukong sample, or create your own episode from scratch.
- Choreograph scenes in Step 7 (Stage Planning), fine-tune in Step 8 (Editor), and
  render playable 16:9 or 9:16 videos directly in Step 9 (Export) with zero extra setup.
- Downloaded Episode Package (.zip) bundles include a lightweight v4.3.1
  episode.manifest.json compatible with Google Drive sync and headless_runner.py.
- All your saved projects stay privately on your own PC in browser storage,
  and you can back them up anytime using "Save Work" in the top bar.

OPTIONAL FEATURES
-----------------
A) Local 1080p H.264 MP4 + 9:16 Short Rendering (Python + FFmpeg)
   - Double-click setup_mp4_renderer.bat once (creates a portable .venv inside this folder
     and installs engine_v43\\requirements.txt without modifying global Python packages).
   - Verify your setup anytime with: .venv\\Scripts\\python.exe engine_v43\\scripts\\check_env.py
   - Once installed, "Local 1080p MP4" in Step 9 becomes active automatically and emits
     RENDER_RECEIPT.json with SHA-256 checksums for every rendered output.

B) Closed-Loop Google Drive Sync (When Online)
   - Click "Drive" in the top bar (or open Projects -> Google Drive) to sign in with Google,
     pick or create any starting folder in your Drive via "Change Folder", browse episodes/,
     sync lightweight manifests, and upload rendered MP4s & receipts.
   - For headless self-hosted servers, uncomment GOOGLE_SERVICE_ACCOUNT_JSON in .env.

C) Optional Direct Gemini API Mode
   - By default, the Studio runs in Gemini Bridge mode (copy/paste prompts, no API key).
   - To enable direct in-app Gemini script/voiceover API calls when online:
     1. Copy .env.example to .env in this folder
     2. Add your key: GEMINI_API_KEY=your_key_here
     3. Restart start_chibi_studio.bat

TROUBLESHOOTING
---------------
- Port 3000 already in use? The launcher automatically picks the next free port (3001-3010)
  and opens it in your browser. To specify a custom starting port:
    set PORT=3100 && start_chibi_studio.bat
- Windows SmartScreen prompt? Right-click the .zip -> Properties -> Unblock before unzipping.
`);
}

/**
 * Generates the macOS 1-click portable launcher (`Start_Chibi_Studio.command`, LF endings).
 * Supports Apple Silicon (M1/M2/M3/M4) and Intel Macs, detects local portable Node.js
 * (`runtime/node/bin/node` or `node/bin/node`) first, augments Homebrew/nvm PATHs,
 * and opens http://localhost:3000 automatically when the server is ready.
 */
export function buildStartStudioMacCommand(): string {
  return toLf(`#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

export NODE_ENV="production"
export PYTHONDONTWRITEBYTECODE="1"
export PORT_AUTO_FALLBACK="1"
export PORT="\${PORT:-3000}"
export PORT_FILE="$SCRIPT_DIR/${ACTIVE_PORT_FILENAME}"
rm -f "$PORT_FILE"

# Ensure Homebrew (Apple Silicon & Intel) and common Node managers are on PATH when launched from Finder
export PATH="$SCRIPT_DIR/runtime/node/bin:$SCRIPT_DIR/node/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.nvm/current/bin:$HOME/.volta/bin:$HOME/.asdf/shims:$PATH"

echo "===================================================================="
echo "  AvEsLuTion What-If-Born Chibi Studio - macOS Portable Edition"
echo "===================================================================="
echo ""

NODE_BIN=""
if [ -x "$SCRIPT_DIR/runtime/node/bin/node" ]; then
  NODE_BIN="$SCRIPT_DIR/runtime/node/bin/node"
elif [ -x "$SCRIPT_DIR/node/bin/node" ]; then
  NODE_BIN="$SCRIPT_DIR/node/bin/node"
elif command -v node >/dev/null 2>&1; then
  NODE_BIN="$(command -v node)"
fi

if [ -z "$NODE_BIN" ]; then
  echo "[Action Required] Node.js 18 or newer was not found on your Mac."
  echo ""
  echo "  Option A - Quick Install (Homebrew):"
  echo "    brew install node"
  echo ""
  echo "  Option B - Official Installer:"
  echo "    Download Node.js LTS from https://nodejs.org/"
  echo ""
  echo "  Option C - 100% Portable USB Drive (zero install):"
  echo "    Download the macOS tar.gz binary from https://nodejs.org/dist/latest-v20.x/"
  echo "    and place it at: $SCRIPT_DIR/runtime/node/bin/node"
  echo ""
  read -r -p "Press Enter to close..."
  exit 1
fi

NODE_VER="$("$NODE_BIN" -v)"
echo "[OK] Node.js detected: $NODE_VER ($NODE_BIN)"
echo "[OK] Starting portable Studio server (preferred port $PORT, auto-fallback 3000-3010)..."
echo "[Tip] Keep this Terminal window open while creating videos. Press Ctrl+C to stop."
echo ""

# Open default macOS browser automatically once server writes active port & /api/health responds
(
  for _ in $(seq 1 40); do
    ACTIVE_PORT=""
    if [ -f "$PORT_FILE" ]; then
      ACTIVE_PORT="$(tr -dc '0-9' < "$PORT_FILE" 2>/dev/null || true)"
    fi
    if [ -n "$ACTIVE_PORT" ] && curl -fsS --max-time 1 "http://localhost:$ACTIVE_PORT/api/health" >/dev/null 2>&1; then
      open "http://localhost:$ACTIVE_PORT" >/dev/null 2>&1 || true
      break
    fi
    sleep 0.35
  done
) &

set +e
"$NODE_BIN" "$SCRIPT_DIR/server.cjs"
EXIT_CODE=$?
set -e
rm -f "$PORT_FILE"

echo ""
if [ "$EXIT_CODE" -ne 0 ]; then
  echo "[Notice] Studio server stopped with exit code $EXIT_CODE."
  echo "If ports 3000-3010 are all busy, run: PORT=3100 ./Start_Chibi_Studio.command"
  read -r -p "Press Enter to close..."
fi
`);
}

/**
 * Generates an optional 1-click macOS helper script (`Setup_MP4_Renderer.command`, LF endings)
 * to create a portable `.venv` inside the folder and install Python + FFmpeg for 1080p MP4 renders.
 */
export function buildSetupMp4RendererMacCommand(): string {
  return toLf(`#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

export PYTHONDONTWRITEBYTECODE="1"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "===================================================================="
echo "  Optional Setup: Local 1080p H.264 MP4 + 9:16 Short Renderer (Mac)"
echo "===================================================================="
echo ""
echo "Note: Built-in browser video export (.webm) already works with ZERO setup!"
echo "Only run this script if you also want local Python 1080p MP4 rendering."
echo ""

if ! command -v python3 >/dev/null 2>&1; then
  echo "[Missing] Python 3.10+ was not found."
  echo "Install via Homebrew: brew install python cairo pkg-config ffmpeg"
  echo "Or download from: https://www.python.org/downloads/macos/"
  read -r -p "Press Enter to close..."
  exit 1
fi

echo "[1/3] Checking system Cairo & FFmpeg libraries..."
if command -v brew >/dev/null 2>&1; then
  MISSING_BREW=()
  command -v ffmpeg >/dev/null 2>&1 || MISSING_BREW+=(ffmpeg)
  command -v pkg-config >/dev/null 2>&1 || MISSING_BREW+=(pkg-config)
  brew list cairo >/dev/null 2>&1 || MISSING_BREW+=(cairo)
  if [ "\${#MISSING_BREW[@]}" -gt 0 ]; then
    echo "Installing Homebrew dependencies: \${MISSING_BREW[*]} ..."
    brew install "\${MISSING_BREW[@]}" || true
  else
    echo "[OK] Homebrew cairo, pkg-config, and ffmpeg are installed."
  fi
else
  echo "[Info] Homebrew not detected. Make sure ffmpeg and cairo are installed if pycairo build needs them."
fi

echo ""
echo "[2/3] Creating portable Python virtual environment (.venv)..."
if [ ! -x "$SCRIPT_DIR/.venv/bin/python" ]; then
  python3 -m venv "$SCRIPT_DIR/.venv"
fi

echo "[3/3] Installing pinned Python packages into .venv..."
"$SCRIPT_DIR/.venv/bin/python" -m pip install --upgrade pip
if [ -f "$SCRIPT_DIR/engine_v43/requirements.txt" ]; then
  "$SCRIPT_DIR/.venv/bin/python" -m pip install -r "$SCRIPT_DIR/engine_v43/requirements.txt"
else
  "$SCRIPT_DIR/.venv/bin/python" -m pip install pycairo opencv-python-headless numpy scipy Pillow pyphen
fi

echo ""
echo "Verifying engine environment..."
"$SCRIPT_DIR/.venv/bin/python" "$SCRIPT_DIR/engine_v43/scripts/check_env.py" || true

echo ""
echo "Setup complete! Double-click Start_Chibi_Studio.command to launch the Studio."
read -r -p "Press Enter to close..."
`);
}

/**
 * Generates the macOS Portable plain-language README (LF line endings).
 */
export function buildMacReadmeTxt(meta: {
  builtAtIso: string;
  version?: string;
  bundledNodeVersion?: string | null;
  bundledNodeArch?: 'arm64' | 'x64' | null;
}): string {
  const version = meta.version || '4.3.5';
  const nodeLine = meta.bundledNodeVersion
    ? `- Bundled portable Node.js ${meta.bundledNodeVersion} (${meta.bundledNodeArch || 'arm64'}) included at runtime/node/bin/node (100% zero installs!)`
    : `- Requires Node.js v18 or newer (install via "brew install node" or https://nodejs.org/), OR place the macOS Node binary at runtime/node/bin/node for zero-install USB use.`;
  return toLf(`AvEsLuTion What-If-Born Chibi Studio (v${version}) - macOS Portable Edition
========================================================================
Built: ${meta.builtAtIso}

WHAT IS INCLUDED IN THIS PORTABLE PACKAGE
-----------------------------------------
- Self-contained local Studio server (server.cjs - zero npm install required!)
- Complete pre-built Studio web interface (dist/)
- Both working sample episodes ready to open offline:
    * Cleopatra VII (36 scenes, 30 sprites, 139.4s narration)
    * Sun Wukong    (9 scenes, 9 sprites, 42.3s narration)
- Built-in SFX library, hand-inked comic FX, callouts, and vector stickers
- Local v4.3 Python 1080p MP4 render engine (engine_v43/) including:
    * schema_adapter.py (1-to-1 UI storyboard parity)
    * headless_runner.py (CLI closed-loop renderer + RENDER_RECEIPT.json)
    * check_env.py & requirements.txt (runtime + SHA-256 vault verifier)
- 1-click macOS launchers (Start_Chibi_Studio.command & Setup_MP4_Renderer.command)
- Works on both Apple Silicon (M1/M2/M3/M4) and Intel Macs
${meta.bundledNodeVersion ? `- Zero-prerequisite bundled Node.js ${meta.bundledNodeVersion} (${meta.bundledNodeArch || 'arm64'}) at runtime/node/bin/node\n` : ''}
HOW TO RUN ON MACOS (2 STEPS)
-----------------------------
1. Double-click the downloaded .zip file in Finder to extract the folder
   anywhere on your Mac or external/USB drive (e.g. ~/Applications/AvEsLuTion_Studio/).

2. Double-click: Start_Chibi_Studio.command
   - First-time macOS Gatekeeper tip: if macOS warns about an unidentified developer,
     Control-click (right-click) Start_Chibi_Studio.command -> Open -> Open,
     or run in Terminal: xattr -dr com.apple.quarantine .
   ${nodeLine}
   - No internet connection and no "npm install" are required.
   - Your default browser will automatically open http://localhost:3000 (or automatically
     fall back to the next free port between 3001 and 3010 if port 3000 is already busy).

WORKS 100% OFFLINE
------------------
- Open the Cleopatra VII or Sun Wukong sample, or create your own episode from scratch.
- Choreograph scenes in Step 7 (Stage Planning), fine-tune in Step 8 (Editor), and
  render playable 16:9 or 9:16 videos directly in Step 9 (Export) with zero extra setup.
- Downloaded Episode Package (.zip) bundles include a lightweight v4.3.1
  episode.manifest.json compatible with Google Drive sync and headless_runner.py.
- All saved projects stay privately on your Mac in browser storage, and you can
  back them up anytime using "Save Work" in the top bar.

OPTIONAL FEATURES
-----------------
A) Local 1080p H.264 MP4 + 9:16 Short Rendering (Python + FFmpeg)
   - Double-click Setup_MP4_Renderer.command once. It checks Homebrew cairo/ffmpeg,
     creates a portable .venv inside this folder (PEP 668 safe on modern macOS),
     and installs engine_v43/requirements.txt automatically.
   - Verify anytime with: ./.venv/bin/python engine_v43/scripts/check_env.py
   - Once installed, "Local 1080p MP4" in Step 9 becomes active automatically and emits
     RENDER_RECEIPT.json with SHA-256 checksums for every rendered output.

B) Closed-Loop Google Drive Sync (When Online)
   - Click "Drive" in the top bar (or open Projects -> Google Drive) to sign in with Google,
     pick or create any starting folder in your Drive via "Change Folder", browse episodes/,
     sync lightweight manifests, and upload rendered MP4s & receipts.

C) Optional Direct Gemini API Mode
   - By default, the Studio runs in Gemini Bridge mode (copy/paste prompts, no API key).
   - To enable direct in-app Gemini script/voiceover API calls when online:
     1. Copy .env.example to .env in this folder
     2. Add your key: GEMINI_API_KEY=your_key_here
     3. Restart Start_Chibi_Studio.command

TROUBLESHOOTING
---------------
- Port 3000 already in use? The launcher automatically picks the next free port (3001-3010)
  and opens it in your browser. To specify a custom starting port:
    PORT=3100 ./Start_Chibi_Studio.command
- Permission denied on .command file? Run once in Terminal:
    chmod +x Start_Chibi_Studio.command Setup_MP4_Renderer.command
`);
}

// Precomputed CRC32 table for pure cross-platform PKZIP generation
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Pure cross-platform PKZIP builder with DEFLATE compression (method 8)
 * and UTF-8 filenames (bit 11). Supports optional POSIX `unixMode` attributes
 * (e.g. `0o100755`) so macOS Finder and `unzip` preserve executable `.command` scripts.
 */
export function buildDeflateZip(entries: ZipEntryInput[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const crc = crc32Bytes(rawBuf);

    // Compress with DEFLATE unless already compressed (e.g. PNG/JPG/ZIP) or tiny
    const alreadyCompressed = /\.(png|jpg|jpeg|webp|zip|mp4|webm|gz)$/i.test(cleanName);
    let method = 0;
    let payload: Buffer = rawBuf;
    if (!alreadyCompressed && rawBuf.length > 64) {
      const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
      if (deflated.length < rawBuf.length) {
        method = 8;
        payload = deflated;
      }
    }

    const { dosTime, dosDate } = toDosTimeDate(entry.mtime || new Date());
    const hasUnixMode = typeof entry.unixMode === 'number' && entry.unixMode > 0;
    const versionMadeBy = hasUnixMode ? (3 << 8) | 20 : 20; // 3 = UNIX, 0 = MS-DOS/Windows
    const externalAttrs = hasUnixMode ? ((entry.unixMode! & 0xffff) << 16) >>> 0 : 0x20;

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localChunks.push(localHeader, nameBuf, payload);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(versionMadeBy, 4);
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(externalAttrs, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);

  // End of Central Directory Record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}
