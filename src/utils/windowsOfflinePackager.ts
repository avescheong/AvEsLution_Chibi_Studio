import zlib from 'node:zlib';

export const WINDOWS_OFFLINE_ZIP_NAME = 'AvEsLuTion_Chibi_Studio_Windows_Offline.zip';
export const WINDOWS_OFFLINE_ROOT_FOLDER = 'AvEsLuTion_Chibi_Studio_Windows';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  mtime?: Date;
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
 * Strict allow/block filter for staging files into the Windows offline package.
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

  if (segments.some((s) => s === '.git' || s === 'node_modules' || s === '__pycache__' || s === '.playwright-cli')) {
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

  // Block compiled python caches & OS junk files
  if (
    baseName.endsWith('.pyc') ||
    baseName.endsWith('.pyo') ||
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

/**
 * Generates the Windows 10/11 1-click launcher (.bat with CRLF line endings).
 * Runs the self-contained server.cjs directly with zero `npm install` needed.
 */
export function buildStartStudioBat(): string {
  return toCrlf(`@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title AvEsLuTion What-If-Born Chibi Studio (Offline Windows Edition)

set "NODE_ENV=production"
set "PYTHONDONTWRITEBYTECODE=1"
if "%PORT%"=="" set "PORT=3000"

echo ====================================================================
echo   AvEsLuTion What-If-Born Chibi Studio - Windows Offline Edition
echo ====================================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [Action Required] Node.js 18 or newer was not found on your PC.
  echo.
  echo   1. Download the free LTS installer from: https://nodejs.org/
  echo   2. Install Node.js with default options, then double-click this file again.
  echo.
  pause
  exit /b 1
)

for /f "tokens=*" %%v in ('node -v') do set "NODE_VER=%%v"
echo [OK] Node.js detected: !NODE_VER!
echo [OK] Starting local Studio server on http://localhost:%PORT% ...
echo [Tip] Keep this window open while creating videos. Close it to stop the Studio.
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i = 0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:%PORT%/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://localhost:%PORT%'; break } } catch { Start-Sleep -Milliseconds 400 } }"

node "%~dp0server.cjs"
set "EXIT_CODE=%ERRORLEVEL%"

echo.
if not "%EXIT_CODE%"=="0" (
  echo [Notice] Studio server stopped with code %EXIT_CODE%.
  echo If port %PORT% is already in use, run: set PORT=3001 ^&^& start_chibi_studio.bat
)
pause
`);
}

/**
 * Generates an optional 1-click Windows helper script to install local Python
 * libraries for hardware-accelerated 1080p MP4 + 9:16 Short rendering.
 */
export function buildSetupMp4RendererBat(): string {
  return toCrlf(`@echo off
setlocal
cd /d "%~dp0"
title AvEsLuTion Studio - Optional Local 1080p MP4 Renderer Setup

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
  echo [Missing] Python 3 was not found on PATH.
  echo Install Python 3.10+ from https://www.python.org/downloads/
  echo Make sure to check "Add Python to PATH" during installation.
  echo.
  pause
  exit /b 1
)

echo [1/2] Installing Python rendering packages (pycairo, opencv-python, numpy, scipy, pyphen)...
%PY_CMD% -m pip install --upgrade pip
%PY_CMD% -m pip install pycairo opencv-python numpy scipy pyphen
if errorlevel 1 (
  echo.
  echo [Warning] Some Python packages could not be installed automatically.
  echo Try installing Visual C++ Build Tools or running this script as Administrator.
)

echo.
echo [2/2] Checking FFmpeg availability...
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
 * Generates the Windows plain-language README (CRLF line endings).
 */
export function buildWindowsReadmeTxt(meta: { builtAtIso: string; version?: string }): string {
  const version = meta.version || '4.3.4';
  return toCrlf(`AvEsLuTion What-If-Born Chibi Studio (v${version}) - Windows Offline Package
========================================================================
Built: ${meta.builtAtIso}

WHAT IS INCLUDED IN THIS PACKAGE
--------------------------------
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

HOW TO RUN OFFLINE ON WINDOWS (2 STEPS)
---------------------------------------
1. Unzip this entire folder anywhere on your PC (for example: C:\\AvEsLuTion_Studio\\).
   (Important: Do NOT run the .bat file from inside the zipped preview window - extract first!)

2. Double-click: start_chibi_studio.bat
   - Requires Node.js v18 or newer (free from https://nodejs.org/).
   - No internet connection and no "npm install" are required.
   - Your browser will automatically open http://localhost:3000.

WORKS 100% OFFLINE
------------------
- Open the Cleopatra VII or Sun Wukong sample, or create your own episode from scratch.
- Choreograph scenes in Step 7 (Stage Planning), fine-tune in Step 8 (Editor), and
  render playable 16:9 or 9:16 videos directly in Step 9 (Export) with zero extra setup.
- Downloaded Episode Package (.zip) bundles now include a lightweight v4.3.1
  episode.manifest.json compatible with Google Drive sync and headless_runner.py.
- All your saved projects stay privately on your own Windows PC in your browser storage,
  and you can back them up anytime using "Save Work" in the top bar.

OPTIONAL FEATURES
-----------------
A) Local 1080p H.264 MP4 + 9:16 Short Rendering (Python + FFmpeg)
   - Double-click setup_mp4_renderer.bat once (or run: pip install -r engine_v43\\requirements.txt).
   - Verify your setup anytime with: python engine_v43\\scripts\\check_env.py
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
- Port 3000 already in use? Open Command Prompt in this folder and run:
    set PORT=3001 && start_chibi_studio.bat
- Windows SmartScreen prompt? Right-click the .zip -> Properties -> Unblock before unzipping.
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
 * and UTF-8 filenames (bit 11). Works identically on Linux, macOS, and Windows
 * and extracts cleanly with Windows Explorer's native "Extract All...".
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
    centralHeader.writeUInt16LE(20, 4); // version made by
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
    centralHeader.writeUInt32LE(0, 38);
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
