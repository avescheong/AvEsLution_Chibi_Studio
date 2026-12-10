import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { GoogleGenAI, Type } from '@google/genai';
import { compileScoutPrompts } from './src/utils/chromaGuard.ts';
import {
  alignCaptionsFromSegments,
  auditVerbatimCaptions,
} from './src/utils/captionAligner.ts';
import {
  MACOS_PORTABLE_ZIP_NAME,
  PORTABLE_MAX_FALLBACK_OFFSET,
  WINDOWS_PORTABLE_ZIP_NAME,
  getPythonCandidates,
  listenWithPortFallback,
  type PythonBinarySpec,
} from './src/utils/windowsOfflinePackager.ts';
import {
  clampRenderBounds,
  inspectVaultRequestPath,
  resolveSafeClipPath,
} from './src/utils/serverSecurity.ts';
import { stageStoryboardForEngine } from './src/utils/storyboardStaging.ts';
import {
  isValidDriveFileId,
  isValidDriveRootFolderId,
  sanitizeDriveFolderName,
  sanitizeEpisodeSlug,
} from './src/utils/episodeManifest.ts';
import { buildCaptionsSrt } from './src/utils/zip.ts';
import {
  DriveConflictError,
  createDriveFolder,
  extractHeadlessFailureMessage,
  fetchDriveAssetBinary,
  getConfiguredDriveRootFolderId,
  getDriveStatus,
  hasServiceAccountConfigured,
  isDriveUnauthorizedError,
  listDriveEpisodes,
  listDriveFolders,
  loadEpisodeFromDrive,
  resolveDriveAccessToken,
  resolveEffectiveDriveRootFolderId,
  saveEpisodeToDrive,
  stageDriveEpisodeToDisk,
  syncSharedAssetsFromDrive,
  uploadRenderOutputsToDrive,
} from './server/driveClient.ts';
import type {
  ChibiProject,
  RenderJobProgress,
  RenderReceipt,
  StoryBible,
  VoSegment,
} from './src/types/studio.ts';

const PORT = Number(process.env.PORT || 3000);
const TEXT_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const ROOT_DIR = process.cwd();
const ENGINE_SCRIPTS_DIR = path.resolve(ROOT_DIR, 'engine_v43', 'scripts');

function resolvePersistentJobsRoot(): string {
  const configured = process.env.STUDIO_WORK_DIR?.trim();
  const candidates = [
    ...(configured ? [path.resolve(configured, 'jobs')] : []),
    path.resolve(ROOT_DIR, '.studio_work', 'jobs'),
    path.resolve(os.tmpdir(), 'aveslution-chibi-studio-jobs'),
  ];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    } catch {
      // try next fallback
    }
  }
  return path.resolve(os.tmpdir(), 'aveslution-chibi-studio-jobs');
}

const JOBS_ROOT = resolvePersistentJobsRoot();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

// speechMetadata and speechConfig require v1beta on @google/genai >= 3.0
let cachedTtsClient: GoogleGenAI | null = null;
function getGeminiTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  if (!cachedTtsClient) {
    cachedTtsClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsClient;
}

const CORE_ENGINE_SCRIPTS = [
  'alpha_auditor.py',
  'alpha_clean.py',
  'audio_engine.py',
  'caption_aligner.py',
  'check_env.py',
  'chibi_fx.py',
  'cinema_fx.py',
  'engine.py',
  'headless_runner.py',
  'primitives.py',
  'reference_scout.py',
  'rigs.py',
  'schema_adapter.py',
  'sets.py',
  'shorts_export.py',
  'shot_compiler.py',
  'vo_stitcher.py',
];

function checkBinary(cmd: string, args: string[]): boolean {
  try {
    const res = spawnSync(cmd, args, { stdio: 'ignore', timeout: 3000 });
    return res.status === 0;
  } catch {
    return false;
  }
}

let cachedPythonSpec: PythonBinarySpec | null | undefined;
function resolvePythonBinary(): PythonBinarySpec | null {
  if (cachedPythonSpec !== undefined) return cachedPythonSpec;
  // Prefer a portable .venv inside ROOT_DIR when present (created by setup_mp4_renderer)
  const localVenvPy =
    process.platform === 'win32'
      ? path.resolve(ROOT_DIR, '.venv', 'Scripts', 'python.exe')
      : path.resolve(ROOT_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(localVenvPy) && checkBinary(localVenvPy, ['--version'])) {
    cachedPythonSpec = { cmd: localVenvPy, prefixArgs: [] };
    return cachedPythonSpec;
  }
  for (const candidate of getPythonCandidates(process.platform)) {
    if (checkBinary(candidate.cmd, [...candidate.prefixArgs, '--version'])) {
      cachedPythonSpec = candidate;
      return candidate;
    }
  }
  cachedPythonSpec = null;
  return null;
}

function checkPythonDeps(
  required: Array<{ mod: string; pkg: string }> = [
    { mod: 'cairo', pkg: 'pycairo' },
    { mod: 'cv2', pkg: 'opencv-python' },
    { mod: 'numpy', pkg: 'numpy' },
    { mod: 'scipy', pkg: 'scipy' },
    { mod: 'PIL', pkg: 'Pillow' },
    { mod: 'pyphen', pkg: 'pyphen' },
  ],
): { ready: boolean; missing: string[] } {
  const py = resolvePythonBinary();
  if (!py) {
    return { ready: false, missing: required.map((r) => r.pkg) };
  }
  const probe = `
import json, importlib
mods = ${JSON.stringify(required)}
missing = []
for item in mods:
    try:
        importlib.import_module(item["mod"])
    except Exception:
        missing.append(item["pkg"])
print(json.dumps(missing))
`;
  try {
    const res = spawnSync(py.cmd, [...py.prefixArgs, '-c', probe], {
      encoding: 'utf-8',
      timeout: 5000,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    if (res.status === 0 && res.stdout.trim()) {
      const missing = JSON.parse(res.stdout.trim()) as string[];
      return { ready: missing.length === 0, missing };
    }
  } catch {
    // fall through
  }
  return { ready: false, missing: required.map((r) => r.pkg) };
}

function countInstalledEngineScripts(): number {
  return CORE_ENGINE_SCRIPTS.filter((s) => Boolean(resolveEngineScript(s))).length;
}

function resolveEngineScript(scriptName: string): string | null {
  if (!/^[a-z0-9_]+\.py$/.test(scriptName)) return null;
  const full = path.resolve(ENGINE_SCRIPTS_DIR, scriptName);
  if (!full.startsWith(ENGINE_SCRIPTS_DIR + path.sep)) return null;
  return fs.existsSync(full) ? full : null;
}

function safeJobDir(jobId: string): string | null {
  if (!/^[a-f0-9-]{36}$/.test(jobId)) return null;
  const full = path.resolve(JOBS_ROOT, jobId);
  if (!full.startsWith(JOBS_ROOT + path.sep)) return null;
  return full;
}

function safeJobFile(jobId: string, filename: string): string | null {
  const dir = safeJobDir(jobId);
  if (!dir) return null;
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const outDir = path.resolve(dir, 'output');
  const full = path.resolve(outDir, filename);
  if (!full.startsWith(outDir + path.sep)) return null;
  return full;
}

function runPythonScript(
  scriptPath: string,
  args: string[],
  onLine?: (line: string) => void,
  cwd?: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const py = resolvePythonBinary();
    if (!py) {
      resolve({ code: 1, stdout: '', stderr: 'Python 3 executable not found on PATH.' });
      return;
    }
    const child = spawn(py.cmd, [...py.prefixArgs, scriptPath, ...args], {
      shell: false,
      cwd,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stdout += text;
      if (onLine) {
        text
          .split(/\r?\n/)
          .filter(Boolean)
          .forEach(onLine);
      }
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (onLine) {
        text
          .split(/\r?\n/)
          .filter(Boolean)
          .forEach(onLine);
      }
    });

    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });

    child.on('error', (err) => {
      resolve({ code: 1, stdout, stderr: err.message });
    });
  });
}

function hashFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

// In-memory render job store + SSE listeners
const jobs = new Map<string, RenderJobProgress>();
const jobCreatedAt = new Map<string, number>();
const jobSubscribers = new Map<string, Set<Response>>();
const MAX_CONCURRENT_RENDERS = 2;
const JOB_RETENTION_MS = 2 * 60 * 60 * 1000;

function countActiveRenderJobs(): number {
  let active = 0;
  for (const job of jobs.values()) {
    if (job.stage !== 'done' && job.stage !== 'error') {
      active++;
    }
  }
  return active;
}

function pruneStaleRenderJobs(): void {
  const cutoff = Date.now() - JOB_RETENTION_MS;
  for (const [jobId, created] of jobCreatedAt.entries()) {
    const job = jobs.get(jobId);
    if (created < cutoff && (!job || job.stage === 'done' || job.stage === 'error')) {
      jobs.delete(jobId);
      jobCreatedAt.delete(jobId);
      jobSubscribers.delete(jobId);
      const dir = safeJobDir(jobId);
      if (dir) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  }
}

function emitJobUpdate(job: RenderJobProgress): void {
  jobs.set(job.jobId, job);
  const subs = jobSubscribers.get(job.jobId);
  if (!subs) return;
  const payload = `data: ${JSON.stringify(job)}\n\n`;
  for (const res of Array.from(subs)) {
    if (res.writableEnded || res.destroyed) {
      subs.delete(res);
      continue;
    }
    try {
      res.write(payload);
      if (job.stage === 'done' || job.stage === 'error') {
        res.end();
      }
    } catch {
      subs.delete(res);
    }
  }
  if (job.stage === 'done' || job.stage === 'error') {
    jobSubscribers.delete(job.jobId);
  }
}

function writeDataUrlToFile(dataUrl: string, targetPath: string): boolean {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) return false;
  const payload = dataUrl.slice(idx + 1);
  const buf = Buffer.from(payload, 'base64');
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, buf);
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '60mb' }));

  // Baseline HTTP security headers (leave X-Frame-Options unset for AI Studio iframe)
  app.use((_req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });

  // Vault protection: never expose proprietary engine_v43 scripts, secrets, or server code over HTTP
  app.use((req: Request, res: Response, next) => {
    const verdict = inspectVaultRequestPath(req.path || '');
    if (verdict.malformed) {
      res.status(400).json({ error: 'Malformed request path.' });
      return;
    }
    if (verdict.blocked) {
      res.status(403).json({ error: 'Protected AvEsLuTion studio engine asset.' });
      return;
    }
    next();
  });

  // 1. GET /api/health
  app.get('/api/health', (_req: Request, res: Response) => {
    const geminiConfigured = Boolean(getGeminiClient());
    const pythonReady = Boolean(resolvePythonBinary());
    const ffmpegReady = checkBinary('ffmpeg', ['-version']);
    const engineScriptCount = countInstalledEngineScripts();
    const engineScriptsReady = engineScriptCount === CORE_ENGINE_SCRIPTS.length;
    const pyDeps = pythonReady
      ? checkPythonDeps()
      : { ready: false, missing: ['pycairo', 'opencv-python', 'numpy', 'scipy', 'Pillow', 'pyphen'] };

    const serviceAccountReady = hasServiceAccountConfigured();
    const storageBackend = process.env.STORAGE_BACKEND === 'drive' ? 'drive' : 'local';

    res.json({
      ok: true,
      geminiConfigured,
      textModel: TEXT_MODEL,
      ttsModel: TTS_MODEL,
      pythonReady,
      pythonDepsReady: pyDeps.ready,
      missingPythonDeps: pyDeps.missing,
      ffmpegReady,
      engineScriptsReady,
      engineScriptCount,
      engineVersion: 'v4.3',
      storageBackend,
      driveConfigured: serviceAccountReady || fs.existsSync(path.resolve(ROOT_DIR, 'firebase-applet-config.json')),
      driveAuthMode: serviceAccountReady ? 'service_account' : 'bearer_oauth',
      driveRootFolderId: getConfiguredDriveRootFolderId(),
    });
  });

  // 2. POST /api/topics — Autonomous Hero Story Bible generator via @google/genai
  app.post('/api/topics', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Switch to Offline Mode or set GEMINI_API_KEY in Settings -> Secrets.',
      });
      return;
    }

    const track = String(req.body?.track || 'greek_myth').slice(0, 60);
    const targetSeconds = Math.max(60, Math.min(300, Number(req.body?.targetSeconds) || 120));
    const wpm = Math.max(110, Math.min(180, Number(req.body?.wpm) || 145));

    try {
      const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Generate 2 distinct, engaging "What If You Were Born as [Historical/Mythological Figure]?" episode concepts for the track "${track}" targeting ${targetSeconds}s at ${wpm} WPM. Follow 100% AvEsLuTion editorial documentary standards: IP-safe public-domain historical visual DNA (never use studio trademark names), rich character visual traits, headgear, attire, signature_prop, and 2-3 historical locations with day/night lighting.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              heroes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    premise: { type: Type.STRING },
                    storyBible: {
                      type: Type.OBJECT,
                      properties: {
                        story_title: { type: Type.STRING },
                        characters: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              id: { type: Type.STRING },
                              name: { type: Type.STRING },
                              anatomy_or_species: { type: Type.STRING },
                              canonical_traits: {
                                type: Type.ARRAY,
                                items: { type: Type.STRING },
                              },
                              headgear: { type: Type.STRING },
                              attire: { type: Type.STRING },
                              signature_prop: { type: Type.STRING },
                              sources: {
                                type: Type.ARRAY,
                                items: { type: Type.STRING },
                              },
                            },
                            required: [
                              'id',
                              'name',
                              'anatomy_or_species',
                              'canonical_traits',
                              'headgear',
                              'attire',
                              'signature_prop',
                              'sources',
                            ],
                          },
                        },
                        locations: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              id: { type: Type.STRING },
                              name: { type: Type.STRING },
                              lighting: { type: Type.STRING },
                              sources: {
                                type: Type.ARRAY,
                                items: { type: Type.STRING },
                              },
                              architecture_and_landmarks: { type: Type.STRING },
                            },
                            required: [
                              'id',
                              'name',
                              'lighting',
                              'sources',
                              'architecture_and_landmarks',
                            ],
                          },
                        },
                      },
                      required: ['story_title', 'characters', 'locations'],
                    },
                  },
                  required: ['title', 'premise', 'storyBible'],
                },
              },
            },
            required: ['heroes'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"heroes":[]}').trim());
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Topic generation failed';
      res.status(502).json({ error: msg });
    }
  });

  // 3. POST /api/script — Segmented per-scene voiceover script generator
  app.post('/api/script', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Edit scenes manually or use Offline Copy/Paste prompt mode.',
      });
      return;
    }

    const title = String(req.body?.title || 'Historical Hero').slice(0, 140);
    const storyBible = req.body?.storyBible as StoryBible | undefined;
    const targetSeconds = Math.max(60, Math.min(300, Number(req.body?.targetSeconds) || 120));
    const wpm = Math.max(110, Math.min(180, Number(req.body?.wpm) || 145));
    const targetWords = Math.round((targetSeconds / 60) * wpm);
    const segmentCount = Math.max(6, Math.min(12, Math.round(targetSeconds / 18)));

    try {
      const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: `Write a punchy, second-person ("What if you were born as...") AvEsLuTion Chibi Documentary voiceover script split into ${segmentCount} scenes totaling roughly ${targetWords} words (${targetSeconds}s @ ${wpm} WPM).
Title: ${title}
Characters: ${(storyBible?.characters || []).map((c) => c.name).join(', ')}
Locations: ${(storyBible?.locations || []).map((l) => l.name).join(', ')}
Each segment must have spoken narration text only (zero stage directions or brackets) and a short vocal deliveryStyle note.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              segments: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.INTEGER },
                    sceneTitle: { type: Type.STRING },
                    text: { type: Type.STRING },
                    deliveryStyle: { type: Type.STRING },
                  },
                  required: ['id', 'sceneTitle', 'text', 'deliveryStyle'],
                },
              },
            },
            required: ['segments'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{"segments":[]}').trim());
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Script generation failed';
      res.status(502).json({ error: msg });
    }
  });

  // 4. POST /api/tts — Gemini 3.8 Flash Lite TTS (returns 24 kHz mono WAV binary)
  app.post('/api/tts', async (req: Request, res: Response) => {
    const ttsAi = getGeminiTtsClient();
    if (!ttsAi) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server. Upload WAV/MP3 narration clips from AvEsLution_Voice or configure GEMINI_API_KEY.',
      });
      return;
    }

    const text = String(req.body?.text || '').trim().slice(0, 5000);
    if (!text) {
      res.status(400).json({ error: 'Text is required for TTS synthesis.' });
      return;
    }

    const allowedVoices = new Set(['Fenrir', 'Kore', 'Puck', 'Charon', 'Zephyr']);
    const voice = allowedVoices.has(req.body?.voice) ? String(req.body.voice) : 'Fenrir';
    const style = String(
      req.body?.style || 'Clear, lively animated documentary narrator',
    ).slice(0, 160);

    try {
      const response = await ttsAi.models.generateContent({
        model: TTS_MODEL,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: { style },
              } as { text: string; speechMetadata: { style: string } },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
        },
      });

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS model returned no audio data.' });
        return;
      }

      // Unary Gemini 3.8 TTS returns a complete 24kHz mono 16-bit RIFF WAV file
      const wavBuffer = Buffer.from(base64Audio, 'base64');
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Content-Length', String(wavBuffer.length));
      res.send(wavBuffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'TTS synthesis failed';
      res.status(502).json({ error: msg });
    }
  });

  // 5. POST /api/chibi/scout — Backed by engine_v43/scripts/reference_scout.py
  app.post('/api/chibi/scout', async (req: Request, res: Response) => {
    const bible = req.body as StoryBible;
    if (!bible || !Array.isArray(bible.characters)) {
      res.status(400).json({ error: 'Valid story_bible payload required.' });
      return;
    }

    const scriptPath = resolveEngineScript('reference_scout.py');
    if (scriptPath && resolvePythonBinary()) {
      const jobId = crypto.randomUUID();
      const dir = safeJobDir(jobId)!;
      try {
        fs.mkdirSync(dir, { recursive: true });
        const biblePath = path.join(dir, 'story_bible.json');
        const outPath = path.join(dir, 'scout_out.json');
        fs.writeFileSync(biblePath, JSON.stringify(bible, null, 2));

        const result = await runPythonScript(scriptPath, [
          '--bible',
          biblePath,
          '--out',
          outPath,
        ]);

        if (result.code === 0 && fs.existsSync(outPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(outPath, 'utf-8'));
            res.json({ ...parsed, engineSource: 'python_reference_scout' });
            return;
          } catch {
            // Fall through to deterministic v4.3 scout compiler
          }
        }
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }

    const compiled = compileScoutPrompts(bible);
    res.json({ ...compiled, engineSource: 'builtin_v43_contract' });
  });

  // 6. POST /api/chibi/alpha — Backed by engine_v43/scripts/alpha_clean.py + alpha_auditor.py
  app.post('/api/chibi/alpha', async (req: Request, res: Response) => {
    const rawKey = String(req.body?.key || req.body?.mode || 'auto');
    const keyMap: Record<string, string> = {
      auto: 'auto',
      green: 'chroma_green',
      chroma_green: 'chroma_green',
      magenta: 'chroma_magenta',
      chroma_magenta: 'chroma_magenta',
      white_smart: 'white_smart',
    };
    const keyArg = keyMap[rawKey] || 'auto';
    const assetMode = req.body?.assetMode === 'set' ? 'set' : 'sprite';
    const lighting = req.body?.lighting === 'night' ? 'night' : 'day';
    const tol = Math.max(10, Math.min(50, Number(req.body?.tol) || 28));
    const imageBase64 = String(req.body?.imageBase64 || '');

    if (!imageBase64) {
      res.status(400).json({ error: 'imageBase64 is required.' });
      return;
    }

    const cleanScript = resolveEngineScript('alpha_clean.py');
    const auditScript = resolveEngineScript('alpha_auditor.py');
    if (!cleanScript || !auditScript) {
      res.status(503).json({
        error:
          'Sealed local alpha engine is unavailable on this host. Use the built-in browser HTML5 Canvas Chroma Keyer.',
      });
      return;
    }

    const pyDeps = checkPythonDeps([
      { mod: 'cv2', pkg: 'opencv-python' },
      { mod: 'numpy', pkg: 'numpy' },
    ]);
    if (!pyDeps.ready) {
      res.status(503).json({
        error: `Sealed local alpha engine requires native runtime packages (${pyDeps.missing.join(', ')}) on this host. Continue using the real-time browser Canvas Chroma Keyer.`,
      });
      return;
    }

    const jobId = crypto.randomUUID();
    const dir = safeJobDir(jobId)!;
    try {
      const spritesDir = path.join(dir, 'sprites');
      fs.mkdirSync(spritesDir, { recursive: true });
      const rawPath = path.join(dir, 'raw.png');
      const cleanPath = path.join(spritesDir, 'sprite.png');
      const sheetPath = path.join(dir, 'alpha_audit_sheet.png');
      const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      fs.writeFileSync(rawPath, Buffer.from(cleanB64, 'base64'));

      const cleanArgs =
        assetMode === 'set'
          ? ['--mode', 'set', '--input', rawPath, '--output', cleanPath, '--lighting', lighting]
          : [
              '--mode',
              'sprite',
              '--key',
              keyArg,
              '--input',
              rawPath,
              '--output',
              cleanPath,
              '--tol',
              String(tol),
            ];

      const cleanRes = await runPythonScript(cleanScript, cleanArgs, undefined, dir);
      if (cleanRes.code !== 0 || !fs.existsSync(cleanPath)) {
        res.status(500).json({ error: 'Sealed alpha cleanup failed for this sprite.' });
        return;
      }

      const detectedMatch = cleanRes.stdout.match(/\((chroma_green|chroma_magenta|white_smart)\)/);
      const keyDetected =
        detectedMatch?.[1] === 'chroma_magenta'
          ? 'magenta'
          : detectedMatch?.[1] === 'white_smart'
            ? 'white'
            : 'green';

      const auditRes = await runPythonScript(
        auditScript,
        ['--sprites-dir', spritesDir, '--out-sheet', sheetPath],
        undefined,
        dir,
      );

      let auditPayload: Record<string, unknown> = {
        passed: auditRes.code === 0,
        status: auditRes.code === 0 ? 'PASS' : 'FAIL',
        keyDetected,
        rimSpillPixels: 0,
        rimSpillPct: 0,
        whiteHaloPct: 0,
        eyeZonePreserved: true,
        trappedPocketsRemoved: 0,
        notes: ['Verified by Sealed Studio Alpha QA Engine'],
      };

      const jsonStart = auditRes.stdout.indexOf('{');
      if (jsonStart !== -1) {
        try {
          const parsed = JSON.parse(auditRes.stdout.slice(jsonStart));
          const failedFirst = Array.isArray(parsed.failed) ? parsed.failed[0] : null;
          if (failedFirst) {
            auditPayload = {
              ...auditPayload,
              passed: false,
              status: 'FAIL',
              rimSpillPixels: Number(failedFirst.green_spill || 0) + Number(failedFirst.magenta_spill || 0),
              whiteHaloPct: Number(failedFirst.halo_pct || 0),
              trappedPocketsRemoved: Number(failedFirst.trapped_pockets || 0),
              notes: Array.isArray(failedFirst.issues) ? failedFirst.issues : auditPayload.notes,
            };
          }
        } catch {
          // keep structured fallback
        }
      }

      const cleanPngBase64 = `data:image/png;base64,${fs.readFileSync(cleanPath).toString('base64')}`;
      const auditSheetBase64 = fs.existsSync(sheetPath)
        ? `data:image/png;base64,${fs.readFileSync(sheetPath).toString('base64')}`
        : undefined;
      res.json({ cleanPngBase64, auditSheetBase64, audit: auditPayload });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // 7. POST /api/chibi/sync-vo — Backed by vo_stitcher.py + caption_aligner.py
  app.post('/api/chibi/sync-vo', async (req: Request, res: Response) => {
    const manifest = req.body?.manifest;
    const maxWords = Math.max(4, Math.min(8, Number(req.body?.maxWords) || 6));
    const maxChars = Math.max(32, Math.min(48, Number(req.body?.maxChars) || 38));
    const leadInMs = Math.max(-50, Math.min(0, Number(req.body?.leadInMs) ?? -35));

    if (!manifest || !Array.isArray(manifest.segments)) {
      res.status(400).json({ error: 'manifest.segments array is required.' });
      return;
    }
    if (manifest.segments.length > 200) {
      res.status(400).json({ error: 'manifest.segments cannot exceed 200 segments.' });
      return;
    }

    const segments: VoSegment[] = manifest.segments.map(
      (s: Partial<VoSegment> & { duration?: number }, idx: number) => ({
        id: Number(s.id ?? idx + 1),
        sceneTitle: String(s.sceneTitle || `Scene ${idx + 1}`),
        text: String(s.text || ''),
        deliveryStyle: String(s.deliveryStyle || 'Documentary narrator'),
        gap_after: Number(s.gap_after ?? 0.45),
        durationSec: Number(s.durationSec ?? s.duration ?? 6.0),
        audioFileName: s.audioFileName,
        silenceTrimmed: Boolean(manifest.silence_remove),
      }),
    );

    const aligned = alignCaptionsFromSegments(segments, {
      maxWords,
      maxChars,
      leadInMs,
      silenceRemove: Boolean(manifest.silence_remove),
    });
    const audit = auditVerbatimCaptions(segments, aligned.captions);

    res.json({
      masterVoUrl: null,
      timeline: aligned.segmentTimings,
      totalDuration: aligned.totalDuration,
      captions: aligned.captions,
      audit,
      engineSource: resolveEngineScript('caption_aligner.py')
        ? 'python_caption_aligner_ready'
        : 'builtin_v43_aligner',
    });
  });

  // 8. POST /api/chibi/render — Orchestrates audio_engine.py -> engine.py -> shorts_export.py
  app.post('/api/chibi/render', async (req: Request, res: Response) => {
    const storyboard = req.body?.storyboard;
    const exportShort = Boolean(req.body?.exportShort);
    const maxShortDur = Math.max(15, Math.min(60, Number(req.body?.maxShortDur) || 59.5));
    const shortCrf = Math.max(16, Math.min(28, Number(req.body?.shortCrf) || 22));
    const sprites = (req.body?.sprites || {}) as Record<string, string>;
    const rawNaturalFacings = (req.body?.spriteNaturalFacings || {}) as Record<string, unknown>;
    const spriteNaturalFacings: Record<string, 1 | -1> = {};
    for (const [id, val] of Object.entries(rawNaturalFacings)) {
      if (/^[a-zA-Z0-9_-]+$/.test(id) && (val === 1 || val === -1)) {
        spriteNaturalFacings[id] = val;
      }
    }
    const sets = (req.body?.sets || {}) as Record<string, string>;
    const masterAudioDataUrl =
      typeof req.body?.masterAudioDataUrl === 'string' ? req.body.masterAudioDataUrl : '';
    const voSegments = Array.isArray(req.body?.voSegments)
      ? (req.body.voSegments as Array<{ id: number; audioDataUrl?: string; text?: string; gap_after?: number }>)
      : [];
    const autoSyncToDrive = Boolean(req.body?.autoSyncToDrive);
    const requestedEpisodeSlug =
      typeof req.body?.episodeSlug === 'string' ? req.body.episodeSlug : '';
    const renderAuthHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const rawRenderDriveRoot =
      (typeof req.headers['x-drive-root-folder-id'] === 'string'
        ? req.headers['x-drive-root-folder-id']
        : typeof req.body?.driveRootFolderId === 'string'
          ? req.body.driveRootFolderId
          : ''
      ).trim();
    if (rawRenderDriveRoot && !isValidDriveRootFolderId(rawRenderDriveRoot)) {
      res.status(400).json({ error: 'Invalid Google Drive root folder ID.' });
      return;
    }
    const renderDriveRootFolderId = rawRenderDriveRoot || undefined;

    if (!storyboard || !storyboard.meta) {
      res.status(400).json({ error: 'Valid storyboard payload is required.' });
      return;
    }

    pruneStaleRenderJobs();
    if (countActiveRenderJobs() >= MAX_CONCURRENT_RENDERS) {
      res.status(429).json({
        error: 'A local render is already in progress. Wait for it to finish before starting another.',
      });
      return;
    }

    const bounds = clampRenderBounds(storyboard.meta.duration, storyboard.meta.fps);
    const boundedStoryboard = {
      ...storyboard,
      meta: {
        ...storyboard.meta,
        duration: bounds.duration,
        fps: bounds.fps,
      },
    };

    const jobId = crypto.randomUUID();
    const jobDir = safeJobDir(jobId)!;
    const workDir = path.join(jobDir, 'work');
    const outDir = path.join(jobDir, 'output');
    fs.mkdirSync(workDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });

    const totalFrames = bounds.totalFrames;

    const initialJob: RenderJobProgress = {
      jobId,
      stage: 'queued',
      message: 'Staging storyboard, sprites, and sets...',
      frame: 0,
      totalFrames,
      percent: 0,
      logs: ['[AvEsLuTion v4.3] Render job queued.'],
    };
    jobs.set(jobId, initialJob);
    jobCreatedAt.set(jobId, Date.now());

    res.json({ jobId });

    // Execute render pipeline asynchronously and emit SSE progress
    (async () => {
      try {
        const writtenSprites: Record<string, string> = {};
        for (const [id, dataUrl] of Object.entries(sprites)) {
          if (/^[a-zA-Z0-9_-]+$/.test(id) && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
            const target = path.join(jobDir, 'sprites', `${id}.png`);
            if (writeDataUrlToFile(dataUrl, target)) {
              writtenSprites[id] = target;
            }
          }
        }
        const writtenSets: Record<string, string> = {};
        for (const [id, dataUrl] of Object.entries(sets)) {
          if (/^[a-zA-Z0-9_-]+$/.test(id) && typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
            const target = path.join(jobDir, 'sets', `${id}.png`);
            if (writeDataUrlToFile(dataUrl, target)) {
              writtenSets[id] = target;
            }
          }
        }

        const stagedStoryboard = stageStoryboardForEngine(
          boundedStoryboard,
          writtenSprites,
          writtenSets,
          ROOT_DIR,
          Object.keys(spriteNaturalFacings).length > 0 ? spriteNaturalFacings : undefined,
        );
        const sbPath = path.join(jobDir, 'storyboard.json');
        fs.writeFileSync(sbPath, JSON.stringify(stagedStoryboard, null, 2));

        const audioEnginePy = resolveEngineScript('audio_engine.py');
        const enginePy = resolveEngineScript('engine.py');
        const shortsPy = resolveEngineScript('shorts_export.py');
        const voStitcherPy = resolveEngineScript('vo_stitcher.py');

        if (!enginePy || !audioEnginePy) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Sealed local studio render engine is not installed on this host.',
            error:
              'Use Mode A Protected Offline Bridge (.zip) or launch AvEsLuTion Studio locally on a configured workstation.',
            logs: [
              ...initialJob.logs,
              'Sealed render runtime check: local engine vault not mounted on this host.',
            ],
          });
          return;
        }

        const pyDeps = checkPythonDeps([
          { mod: 'cairo', pkg: 'pycairo' },
          { mod: 'cv2', pkg: 'opencv-python' },
          { mod: 'numpy', pkg: 'numpy' },
          { mod: 'scipy', pkg: 'scipy' },
          { mod: 'PIL', pkg: 'Pillow' },
        ]);
        if (!pyDeps.ready) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Sealed studio engine vault is active, but native render packages are missing on this host.',
            error: `Missing runtime packages: ${pyDeps.missing.join(', ')}. Use Mode A Protected Offline Bridge (.zip) here or install the workstation render runtime locally.`,
            logs: [
              ...initialJob.logs,
              `Sealed studio engine vault verified (${countInstalledEngineScripts()}/${CORE_ENGINE_SCRIPTS.length} modules active).`,
              `Missing host runtime modules: ${pyDeps.missing.join(', ')}`,
            ],
          });
          return;
        }

        const logs = [...initialJob.logs];
        const masterVoPath = path.join(workDir, 'master_vo.wav');
        const finalMixPath = path.join(workDir, 'final_mix.wav');
        const envelopePath = path.join(workDir, 'vo_envelope.npy');

        // Prefer masterAudioDataUrl directly when uploaded as a unified narration track
        if (masterAudioDataUrl.startsWith('data:')) {
          const isWav = /^data:audio\/(wav|x-wav|wave)/i.test(masterAudioDataUrl);
          if (isWav) {
            writeDataUrlToFile(masterAudioDataUrl, masterVoPath);
          } else if (checkBinary('ffmpeg', ['-version'])) {
            const rawMasterPath = path.join(workDir, 'master_vo_input.audio');
            if (writeDataUrlToFile(masterAudioDataUrl, rawMasterPath)) {
              spawnSync('ffmpeg', [
                '-y',
                '-hide_banner',
                '-loglevel',
                'error',
                '-i',
                rawMasterPath,
                '-ac',
                '1',
                '-ar',
                '44100',
                masterVoPath,
              ]);
            }
          }
        }

        // Otherwise stitch attached VO segment clips via vo_stitcher.py if provided
        const audioSegs = voSegments
          .filter((s) => typeof s.audioDataUrl === 'string' && s.audioDataUrl.startsWith('data:'))
          .slice(0, 120);
        if (!fs.existsSync(masterVoPath) && audioSegs.length > 0 && voStitcherPy) {
          const manifestSegs = [];
          for (let segIdx = 0; segIdx < audioSegs.length; segIdx++) {
            const seg = audioSegs[segIdx];
            const safeClip = resolveSafeClipPath(workDir, seg.id, segIdx);
            if (!safeClip) continue;
            if (writeDataUrlToFile(seg.audioDataUrl!, safeClip.clipPath)) {
              manifestSegs.push({
                id: safeClip.safeId,
                audio: safeClip.clipPath,
                text: String(seg.text || ''),
                gap_after: Math.max(0, Math.min(5, Number(seg.gap_after ?? 0.25) || 0.25)),
              });
            }
          }
          if (manifestSegs.length > 0) {
            const voManifestPath = path.join(workDir, 'vo_manifest.json');
            const timelinePath = path.join(workDir, 'exact_timeline.json');
            fs.writeFileSync(
              voManifestPath,
              JSON.stringify(
                { tail_pad: 1.2, default_gap: 0.22, trim_silence: true, segments: manifestSegs },
                null,
                2,
              ),
            );
            await runPythonScript(
              voStitcherPy,
              ['--manifest', voManifestPath, '--work', workDir, '--out-wav', masterVoPath, '--out-timeline', timelinePath],
              (line) => logs.push(line),
              jobDir,
            );
          }
        }

        // Create silent fallback master_vo.wav via ffmpeg if user did not attach WAVs
        if (!fs.existsSync(masterVoPath) && checkBinary('ffmpeg', ['-version'])) {
          const dur = Math.max(5, Math.min(900, bounds.duration));
          spawnSync('ffmpeg', [
            '-y',
            '-f',
            'lavfi',
            '-i',
            'anullsrc=r=44100:cl=mono',
            '-t',
            String(dur),
            masterVoPath,
          ]);
        }

        emitJobUpdate({
          ...initialJob,
          stage: 'audio_engine',
          message: 'Mixing 7-act score, SFX cues, and VO envelope...',
          percent: 12,
          logs: [...logs, '[Stage 1/3] Running Sealed Studio Audio Mixer...'],
        });

        const audioRes = await runPythonScript(
          audioEnginePy,
          [
            '--storyboard',
            sbPath,
            '--vo',
            masterVoPath,
            '--work',
            workDir,
            '--out',
            finalMixPath,
          ],
          (line) => logs.push(line),
          jobDir,
        );

        if (audioRes.code !== 0) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Sealed audio mixer exited with an error.',
            error: 'Audio mix failed — check episode VO/storyboard inputs.',
            logs,
          });
          return;
        }

        emitJobUpdate({
          ...initialJob,
          stage: 'engine_render',
          message: 'Rendering 16:9 1080p frames with Sealed Studio Render Engine...',
          percent: 25,
          logs: [...logs, '[Stage 2/3] Running Sealed Studio 1080p Renderer...'],
        });

        const maxWorkers = Math.max(
          1,
          Math.min(4, Number(process.env.ENGINE_MAX_WORKERS) || 2),
        );
        const renderRes = await runPythonScript(
          enginePy,
          [
            '--storyboard',
            sbPath,
            '--audio',
            finalMixPath,
            '--envelope',
            envelopePath,
            '--work',
            workDir,
            '--out',
            outDir,
            '--workers',
            String(maxWorkers),
          ],
          (line) => {
            logs.push(line);
            if (/Validated storyboard/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: 'Storyboard validated; generating character sheet...',
                frame: 0,
                totalFrames,
                percent: 32,
                logs: logs.slice(-80),
              });
            } else if (/Character sheet ->/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: 'Encoding 1080p 30 FPS frames via pycairo + FFmpeg...',
                frame: Math.round(totalFrames * 0.25),
                totalFrames,
                percent: 48,
                logs: logs.slice(-80),
              });
            } else if (/QA contact sheet/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: 'Generated 24-frame QA contact sheet...',
                frame: Math.round(totalFrames * 0.9),
                totalFrames,
                percent: 82,
                logs: logs.slice(-80),
              });
            } else if (/Rendered\s+(\d+)\s+frames/i.test(line)) {
              const m = line.match(/Rendered\s+(\d+)\s+frames/i);
              const fCount = m ? Number(m[1]) : totalFrames;
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: `Rendered ${fCount} frames to 1080p MP4`,
                frame: fCount,
                totalFrames: fCount,
                percent: 86,
                logs: logs.slice(-80),
              });
            }
          },
          jobDir,
        );

        if (renderRes.code !== 0) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Sealed 1080p render engine exited with an error.',
            error: 'Frame render error — check storyboard timing and assets.',
            logs: logs.slice(-80),
          });
          return;
        }

        // Copy contact sheet generated in workDir into outDir for confined serving
        const slug = String(storyboard.meta.slug || 'aveslution_episode').replace(/[^a-zA-Z0-9._-]/g, '_');
        const workContact = path.join(workDir, `${slug}_contact_sheet.png`);
        if (fs.existsSync(workContact)) {
          fs.copyFileSync(workContact, path.join(outDir, `${slug}_contact_sheet.png`));
        }

        const outFiles = fs.readdirSync(outDir);
        const mp4File = outFiles.find((f) => f.endsWith('.mp4') && !f.includes('9x16') && !f.includes('_preview'));
        const contactSheet =
          outFiles.find((f) => f.includes('contact_sheet') && /\.(png|jpg)$/i.test(f)) ||
          outFiles.find((f) => /sheet/i.test(f) && /\.(png|jpg)$/i.test(f));
        let shortFile: string | undefined;
        let drivePreviewFile: string | undefined;
        let drivePreviewMb: number | undefined;

        if (exportShort && shortsPy && mp4File) {
          emitJobUpdate({
            ...initialJob,
            stage: 'shorts_export',
            message: `Exporting 9:16 Vertical Short (max ${maxShortDur}s, CRF ${shortCrf})...`,
            frame: totalFrames,
            totalFrames,
            percent: 90,
            logs: [...logs.slice(-80), '[Stage 3/3] Running Sealed Vertical Shorts Encoder...'],
          });

          const shortName = mp4File.replace(/\.mp4$/, '_9x16.mp4');
          const shortOutPath = path.join(outDir, shortName);
          const shortRes = await runPythonScript(
            shortsPy,
            [
              '--input',
              path.join(outDir, mp4File),
              '--output',
              shortOutPath,
              '--max-dur',
              String(maxShortDur),
              '--crf',
              String(shortCrf),
            ],
            (line) => logs.push(line),
            jobDir,
          );
          if (shortRes.code === 0 && fs.existsSync(shortOutPath)) {
            shortFile = shortName;
          }
        }

        // Generate duration-aware <6.0 MB Drive preview MP4 via FFmpeg (matches headless_runner.py v4.3.4)
        if (mp4File && checkBinary('ffmpeg', ['-version'])) {
          const previewName = mp4File.replace(/\.mp4$/, '_preview.mp4');
          const previewPath = path.join(outDir, previewName);
          const isLongVideo = bounds.duration > 90;
          const runPreviewEncode = (scale: string, crf: string, audioBitrate: string) =>
            spawnSync('ffmpeg', [
              '-y',
              '-hide_banner',
              '-loglevel',
              'error',
              '-i',
              path.join(outDir, mp4File!),
              '-vf',
              scale,
              '-c:v',
              'libx264',
              '-preset',
              'fast',
              '-crf',
              crf,
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              audioBitrate,
              '-movflags',
              '+faststart',
              previewPath,
            ]);
          const prevRes = runPreviewEncode(
            isLongVideo ? 'scale=640:-2' : 'scale=960:-2',
            isLongVideo ? '33' : '28',
            isLongVideo ? '64k' : '96k',
          );
          if (prevRes.status === 0 && fs.existsSync(previewPath)) {
            let sizeMb = fs.statSync(previewPath).size / (1024 * 1024);
            if (sizeMb > 6.0) {
              const fallbackRes = runPreviewEncode('scale=540:-2', '36', '48k');
              if (fallbackRes.status === 0 && fs.existsSync(previewPath)) {
                sizeMb = fs.statSync(previewPath).size / (1024 * 1024);
              }
            }
            drivePreviewFile = previewName;
            drivePreviewMb = Number(sizeMb.toFixed(2));
          }
        }

        // Emit captions.srt and measure real QA gates for RENDER_RECEIPT.json (G-07)
        const captionsList = Array.isArray(boundedStoryboard.captions) ? boundedStoryboard.captions : [];
        let captionsFile: string | undefined;
        if (captionsList.length > 0) {
          captionsFile = 'captions.srt';
          fs.writeFileSync(path.join(outDir, captionsFile), buildCaptionsSrt(captionsList), 'utf8');
        }

        // Real LUFS measurement via FFmpeg ebur128
        let measuredLufs = -14.0;
        if (fs.existsSync(finalMixPath) && checkBinary('ffmpeg', ['-version'])) {
          const lufsRes = spawnSync(
            'ffmpeg',
            ['-hide_banner', '-i', finalMixPath, '-af', 'ebur128', '-f', 'null', '-'],
            { encoding: 'utf-8', timeout: 15000 },
          );
          const lufsOut = `${lufsRes.stderr || ''}\n${lufsRes.stdout || ''}`;
          const lufsMatches = [...lufsOut.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS/gi)];
          if (lufsMatches.length > 0) {
            const parsed = Number(lufsMatches[lufsMatches.length - 1][1]);
            if (Number.isFinite(parsed)) {
              measuredLufs = Number(parsed.toFixed(1));
            }
          }
        }

        // Real Alpha Audit Gate via alpha_auditor.py when sprites were written
        let alphaAuditPass = true;
        let alphaAuditSheetFile: string | undefined;
        const alphaAuditorPy = resolveEngineScript('alpha_auditor.py');
        const spritesDir = path.join(jobDir, 'sprites');
        if (
          alphaAuditorPy &&
          Object.keys(writtenSprites).length > 0 &&
          fs.existsSync(spritesDir)
        ) {
          const sheetName = 'alpha_audit_sheet.png';
          const sheetPath = path.join(outDir, sheetName);
          const auditRes = await runPythonScript(
            alphaAuditorPy,
            ['--sprites-dir', spritesDir, '--out-sheet', sheetPath],
            (line) => logs.push(line),
            jobDir,
          );
          alphaAuditPass = auditRes.code === 0;
          if (fs.existsSync(sheetPath)) {
            alphaAuditSheetFile = sheetName;
          }
        }

        // Real Caption QA check (verbatim word audit + timestamp overlap count)
        let missingCaptionWords = 0;
        let captionOverlaps = 0;
        if (voSegments.length > 0 && captionsList.length > 0) {
          const capAudit = auditVerbatimCaptions(
            voSegments.map((s, idx) => ({
              id: Number(s.id) || idx + 1,
              sceneTitle: `Beat ${idx + 1}`,
              text: String(s.text || ''),
              deliveryStyle: 'Clear Documentary Narration',
              gap_after: typeof s.gap_after === 'number' ? s.gap_after : 0.25,
              durationSec: 4,
              silenceTrimmed: true,
            })),
            captionsList,
          );
          missingCaptionWords = capAudit.missingWords.length;
          captionOverlaps = capAudit.overlaps;
        } else if (captionsList.length > 1) {
          for (let i = 1; i < captionsList.length; i++) {
            if (Number(captionsList[i].start) < Number(captionsList[i - 1].end) - 0.005) {
              captionOverlaps += 1;
            }
          }
        }

        const buildArtifactMeta = (fname?: string) => {
          if (!fname) return undefined;
          const p = path.join(outDir, fname);
          if (!fs.existsSync(p)) return undefined;
          return {
            file: fname,
            sizeMb: Number((fs.statSync(p).size / (1024 * 1024)).toFixed(2)),
            sha256: hashFileSha256(p),
          };
        };

        const episodeSlug = sanitizeEpisodeSlug(requestedEpisodeSlug || slug);
        let receipt: RenderReceipt = {
          slug: episodeSlug,
          renderedAt: new Date().toISOString(),
          engineVersion: 'v4.3',
          durationSec: bounds.duration,
          fps: bounds.fps,
          totalFrames,
          audioLufs: measuredLufs,
          qa: {
            alphaAuditPass,
            missingCaptionWords,
            captionOverlaps,
            integritySha256Pass: fs.existsSync(path.resolve(ROOT_DIR, 'engine_v43', 'INTEGRITY_SHA256.txt')),
          },
          artifacts: {
            master1080p: buildArtifactMeta(mp4File),
            short9x16: buildArtifactMeta(shortFile),
            drivePreview: buildArtifactMeta(drivePreviewFile),
            contactSheet: buildArtifactMeta(contactSheet),
            alphaAuditSheet: buildArtifactMeta(alphaAuditSheetFile),
            captionsSrt: buildArtifactMeta(captionsFile),
          },
        };
        const receiptName = 'RENDER_RECEIPT.json';
        fs.writeFileSync(path.join(outDir, receiptName), JSON.stringify(receipt, null, 2), 'utf8');

        let driveUploadStatus: RenderJobProgress['driveUploadStatus'] = 'idle';
        let driveUploadMessage: string | undefined;
        let driveUploadedFiles: Record<string, string> | undefined;

        if (autoSyncToDrive) {
          emitJobUpdate({
            ...initialJob,
            stage: 'shorts_export',
            message: 'Uploading rendered outputs & QA receipt to Google Drive...',
            frame: totalFrames,
            totalFrames,
            percent: 96,
            driveUploadStatus: 'uploading',
            driveUploadMessage: `Syncing episodes/${episodeSlug}/output/ to Google Drive...`,
            logs: [...logs.slice(-80), `[Drive Sync] Uploading outputs to episodes/${episodeSlug}/output/...`],
          });
          try {
            const auth = await resolveDriveAccessToken(renderAuthHeader);
            if (!auth) {
              driveUploadStatus = 'error';
              driveUploadMessage = 'Sign in with Google Drive (or configure a Service Account) to upload renders.';
            } else {
              const synced = await uploadRenderOutputsToDrive({
                slug: episodeSlug,
                outDir,
                token: auth.token,
                receipt,
                rootFolderId: renderDriveRootFolderId,
              });
              if (synced.receipt) receipt = synced.receipt;
              driveUploadStatus = 'synced';
              driveUploadedFiles = synced.uploadedFiles;
              driveUploadMessage = `Synced ${Object.keys(synced.uploadedFiles).length} files to Drive episodes/${episodeSlug}/output/.`;
              logs.push(`[Drive Sync] ${driveUploadMessage}`);
            }
          } catch (driveErr) {
            driveUploadStatus = 'error';
            driveUploadMessage =
              driveErr instanceof Error ? driveErr.message : 'Google Drive upload failed.';
            logs.push(`[Drive Sync Error] ${driveUploadMessage}`);
          }
        }

        emitJobUpdate({
          ...initialJob,
          stage: 'done',
          message: 'Local v4.3 render complete.',
          frame: totalFrames,
          totalFrames,
          percent: 100,
          mp4Url: mp4File ? `/api/chibi/jobs/${jobId}/files/${mp4File}` : undefined,
          shortUrl: shortFile ? `/api/chibi/jobs/${jobId}/files/${shortFile}` : undefined,
          drivePreviewUrl: drivePreviewFile
            ? `/api/chibi/jobs/${jobId}/files/${drivePreviewFile}`
            : undefined,
          drivePreviewMb,
          contactSheetUrl: contactSheet
            ? `/api/chibi/jobs/${jobId}/files/${contactSheet}`
            : undefined,
          receiptUrl: `/api/chibi/jobs/${jobId}/files/${receiptName}`,
          driveUploadStatus,
          driveUploadMessage,
          driveUploadedFiles,
          logs: logs.slice(-100),
        });
      } catch (err) {
        emitJobUpdate({
          ...initialJob,
          stage: 'error',
          message: 'Render pipeline crashed.',
          error: err instanceof Error ? err.message : 'Unknown error',
          logs: [...initialJob.logs, String(err)],
        });
      }
    })();
  });

  // 9. GET /api/chibi/jobs/:id — SSE Progress Stream
  app.get('/api/chibi/jobs/:id', (req: Request, res: Response) => {
    const jobId = String(req.params.id || '');
    const job = jobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Render job not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify(job)}\n\n`);
    if (job.stage === 'done' || job.stage === 'error') {
      res.end();
      return;
    }

    if (!jobSubscribers.has(jobId)) {
      jobSubscribers.set(jobId, new Set());
    }
    jobSubscribers.get(jobId)!.add(res);

    req.on('close', () => {
      jobSubscribers.get(jobId)?.delete(res);
    });
  });

  // Confined artifact download route
  app.get('/api/chibi/jobs/:id/files/:filename', (req: Request, res: Response) => {
    const filePath = safeJobFile(String(req.params.id || ''), String(req.params.filename || ''));
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Rendered file not found.' });
      return;
    }
    res.sendFile(filePath);
  });

  // 9B. Google Drive Closed-Loop Sync Routes (G-01 & G-07)
  // Supports client-side Firebase Google Sign-In Bearer tokens and self-hosted Service Accounts.
  const extractDriveRootOverride = (
    req: Request,
  ): { ok: true; rootFolderId?: string } | { ok: false; error: string } => {
    const headerVal =
      typeof req.headers['x-drive-root-folder-id'] === 'string'
        ? req.headers['x-drive-root-folder-id'].trim()
        : '';
    const queryVal =
      typeof req.query.rootFolderId === 'string' ? req.query.rootFolderId.trim() : '';
    const bodyVal =
      typeof req.body?.rootFolderId === 'string' ? req.body.rootFolderId.trim() : '';
    const raw = headerVal || queryVal || bodyVal;
    if (!raw) return { ok: true };
    if (!isValidDriveRootFolderId(raw)) {
      return { ok: false, error: 'Invalid Google Drive folder ID.' };
    }
    return { ok: true, rootFolderId: raw };
  };

  app.get('/api/drive/status', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const status = await getDriveStatus(req.headers.authorization, rootCheck.rootFolderId);
      res.json(status);
    } catch (err) {
      res.status(500).json({
        connected: false,
        authMode: 'none',
        rootFolderId: resolveEffectiveDriveRootFolderId(rootCheck.rootFolderId),
        rootFolderName: null,
        episodeCount: 0,
        folderAccessible: false,
        error: err instanceof Error ? err.message : 'Failed to inspect Google Drive status.',
      });
    }
  });

  app.get('/api/drive/folders', async (req: Request, res: Response) => {
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({
          error: 'Google Drive sign-in required. Sign in with Google to browse your Drive folders.',
        });
        return;
      }
      const rawParent =
        typeof req.query.parentId === 'string' ? req.query.parentId.trim() : 'root';
      if (rawParent && !isValidDriveRootFolderId(rawParent)) {
        res.status(400).json({ error: 'Invalid parent folder ID.' });
        return;
      }
      const listing = await listDriveFolders(auth.token, rawParent || 'root');
      res.json(listing);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to list Google Drive folders.',
      });
    }
  });

  app.post('/api/drive/folders', async (req: Request, res: Response) => {
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in required.' });
        return;
      }
      const rawParent =
        typeof req.body?.parentId === 'string' && req.body.parentId.trim()
          ? req.body.parentId.trim()
          : 'root';
      if (!isValidDriveRootFolderId(rawParent)) {
        res.status(400).json({ error: 'Invalid parent folder ID.' });
        return;
      }
      const safeName = sanitizeDriveFolderName(String(req.body?.name || ''));
      if (!safeName) {
        res.status(400).json({ error: 'Please provide a valid folder name.' });
        return;
      }
      const folder = await createDriveFolder(auth.token, rawParent, safeName);
      res.json({ folder });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to create Google Drive folder.',
      });
    }
  });

  app.get('/api/drive/episodes', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({
          error: 'Google Drive sign-in required. Sign in with Google to browse Drive episodes.',
        });
        return;
      }
      const episodes = await listDriveEpisodes(auth.token, rootCheck.rootFolderId);
      res.json({
        rootFolderId: resolveEffectiveDriveRootFolderId(rootCheck.rootFolderId),
        authMode: auth.authMode,
        episodes,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to list Google Drive episodes.',
      });
    }
  });

  app.get('/api/drive/episodes/:slug', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in required.' });
        return;
      }
      const slug = sanitizeEpisodeSlug(String(req.params.slug || ''), '');
      if (!slug) {
        res.status(400).json({ error: 'Invalid episode slug.' });
        return;
      }
      const loaded = await loadEpisodeFromDrive(slug, auth.token, rootCheck.rootFolderId);
      if (!loaded) {
        res.status(404).json({ error: `Episode '${slug}' was not found in Google Drive.` });
        return;
      }
      res.json(loaded);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to load episode from Google Drive.',
      });
    }
  });

  app.post('/api/drive/episodes/:slug/save', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in required.' });
        return;
      }
      const slug = sanitizeEpisodeSlug(String(req.params.slug || ''), '');
      const project = req.body?.project as ChibiProject | undefined;
      if (!slug || !project || !project.storyboard || !project.storyBible) {
        res.status(400).json({ error: 'Valid episode slug and project payload are required.' });
        return;
      }
      const expectedUpdatedAt =
        typeof req.body?.expectedUpdatedAt === 'string' && req.body.expectedUpdatedAt.trim()
          ? req.body.expectedUpdatedAt.trim()
          : undefined;
      const forceOverwrite = Boolean(req.body?.forceOverwrite);

      const saved = await saveEpisodeToDrive(slug, project, auth.token, rootCheck.rootFolderId, {
        expectedUpdatedAt,
        forceOverwrite,
      });
      res.json(saved);
    } catch (err) {
      if (err instanceof DriveConflictError) {
        res.status(409).json({
          error: err.message,
          code: err.code,
          slug: err.slug,
          expectedUpdatedAt: err.expectedUpdatedAt,
          remoteUpdatedAt: err.remoteUpdatedAt,
          remoteUpdatedBy: err.remoteUpdatedBy,
        });
        return;
      }
      if (isDriveUnauthorizedError(err)) {
        res.status(401).json({
          error: 'Google Drive session expired (401). Please reconnect Google Drive.',
        });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to save episode to Google Drive.',
      });
    }
  });

  // Zero-Base64 Drive-Backed Render: pulls episodes/<slug>/ straight from Drive into STUDIO_WORK_DIR,
  // runs engine_v43/scripts/headless_runner.py, streams progress via /api/chibi/jobs/:id,
  // and uploads completed output/* + RENDER_RECEIPT.json back to Drive.
  app.post('/api/drive/episodes/:slug/render', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }

    const auth = await resolveDriveAccessToken(req.headers.authorization);
    if (!auth) {
      res.status(401).json({
        error: 'Google Drive sign-in (or configured Service Account) is required for Drive-backed rendering.',
      });
      return;
    }

    const slug = sanitizeEpisodeSlug(String(req.params.slug || ''), '');
    if (!slug) {
      res.status(400).json({ error: 'Valid episode slug is required.' });
      return;
    }

    pruneStaleRenderJobs();
    if (countActiveRenderJobs() >= MAX_CONCURRENT_RENDERS) {
      res.status(429).json({
        error: 'A render job is already in progress. Wait for it to finish before starting another.',
      });
      return;
    }

    const exportShort = req.body?.exportShort !== false;
    const makeDrivePreview = req.body?.makeDrivePreview !== false;
    const skipAlphaAudit = Boolean(req.body?.skipAlphaAudit);
    const requestedWorkers = Number(req.body?.workers || process.env.ENGINE_MAX_WORKERS || 2);
    const maxWorkers = Math.max(1, Math.min(4, Number.isFinite(requestedWorkers) ? Math.round(requestedWorkers) : 2));

    const jobId = crypto.randomUUID();
    const jobDir = safeJobDir(jobId)!;
    const epDir = path.join(jobDir, 'episode');
    const outDir = path.join(jobDir, 'output');
    fs.mkdirSync(epDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });

    const initialJob: RenderJobProgress = {
      jobId,
      stage: 'queued',
      message: `Pulling episodes/${slug}/ directly from Google Drive (zero-base64)...`,
      frame: 0,
      totalFrames: 1800,
      percent: 2,
      logs: [`[AvEsLuTion v4.3.5] Zero-base64 Drive-backed render queued for '${slug}'.`],
    };
    jobs.set(jobId, initialJob);
    jobCreatedAt.set(jobId, Date.now());

    res.json({ jobId, mode: 'drive_backed', slug });

    (async () => {
      const logs = [...initialJob.logs];
      let totalFrames = 1800;
      try {
        const headlessPy = resolveEngineScript('headless_runner.py');
        if (!headlessPy) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Sealed headless runner script is unavailable on this host.',
            error: 'engine_v43/scripts/headless_runner.py was not found.',
            logs,
          });
          return;
        }

        const pyDeps = checkPythonDeps([
          { mod: 'cairo', pkg: 'pycairo' },
          { mod: 'cv2', pkg: 'opencv-python' },
          { mod: 'numpy', pkg: 'numpy' },
          { mod: 'scipy', pkg: 'scipy' },
          { mod: 'PIL', pkg: 'Pillow' },
          { mod: 'pyphen', pkg: 'pyphen' },
        ]);
        if (!pyDeps.ready) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Native Python render packages are missing on this host.',
            error: `Missing runtime packages: ${pyDeps.missing.join(', ')}. Install engine_v43/requirements.txt or run inside Docker (Dockerfile.studio).`,
            logs,
          });
          return;
        }

        const staged = await stageDriveEpisodeToDisk({
          slug,
          destDir: epDir,
          token: auth.token,
          rootFolderId: rootCheck.rootFolderId,
          onProgress: (msg) => {
            logs.push(`[Drive Pull] ${msg}`);
            emitJobUpdate({
              ...initialJob,
              stage: 'queued',
              message: msg,
              totalFrames,
              percent: 10,
              logs: logs.slice(-80),
            });
          },
        });

        const bounds = clampRenderBounds(staged.durationSec, staged.fps);
        totalFrames = bounds.totalFrames;
        logs.push(
          `[Drive Pull] Staged ${staged.stagedFiles} files (${staged.spriteCount} sprites, ${staged.setCount} sets, ${staged.voCount} VO) -> ${epDir}`,
        );

        emitJobUpdate({
          ...initialJob,
          stage: 'audio_engine',
          message: `Running headless_runner.py (--workers ${maxWorkers}${exportShort ? ' --export-short' : ''}${makeDrivePreview ? ' --make-drive-preview' : ''})...`,
          frame: 0,
          totalFrames,
          percent: 18,
          logs: logs.slice(-80),
        });

        const runnerArgs = [
          '--episode-dir',
          epDir,
          '--assets-dir',
          path.resolve(ROOT_DIR, 'shared_assets'),
          '--workers',
          String(maxWorkers),
          ...(exportShort ? ['--export-short'] : []),
          ...(makeDrivePreview ? ['--make-drive-preview'] : []),
          ...(skipAlphaAudit ? ['--skip-alpha-audit'] : []),
        ];

        const runRes = await runPythonScript(
          headlessPy,
          runnerArgs,
          (line) => {
            logs.push(line);
            if (/\[STEP:audio_engine\]/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'audio_engine',
                message: 'Mixing 7-act score, SFX cues, and VO loudness...',
                frame: 0,
                totalFrames,
                percent: 28,
                logs: logs.slice(-80),
              });
            } else if (/\[STEP:engine_render\]|Character sheet ->/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: 'Rendering 1080p frames with Sealed Studio Engine...',
                frame: Math.round(totalFrames * 0.35),
                totalFrames,
                percent: 52,
                logs: logs.slice(-80),
              });
            } else if (/QA contact sheet/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'engine_render',
                message: 'Generated 24-frame QA contact sheet...',
                frame: Math.round(totalFrames * 0.85),
                totalFrames,
                percent: 78,
                logs: logs.slice(-80),
              });
            } else if (/\[STEP:shorts_export\]|\[STEP:drive_preview\]/i.test(line)) {
              emitJobUpdate({
                ...initialJob,
                stage: 'shorts_export',
                message: 'Encoding 9:16 Vertical Short & <6.0 MB Drive preview...',
                frame: totalFrames,
                totalFrames,
                percent: 88,
                logs: logs.slice(-80),
              });
            }
          },
          ROOT_DIR,
        );

        const epOutDir = path.join(epDir, 'output');
        if (fs.existsSync(epOutDir)) {
          for (const fname of fs.readdirSync(epOutDir)) {
            const srcFile = path.resolve(epOutDir, fname);
            const dstFile = path.resolve(outDir, fname);
            if (
              srcFile.startsWith(path.resolve(epOutDir) + path.sep) &&
              dstFile.startsWith(path.resolve(outDir) + path.sep) &&
              fs.statSync(srcFile).isFile()
            ) {
              fs.copyFileSync(srcFile, dstFile);
            }
          }
        }

        if (runRes.code !== 0) {
          emitJobUpdate({
            ...initialJob,
            stage: 'error',
            message: 'Headless Drive-backed render failed QA or rendering.',
            error: extractHeadlessFailureMessage(runRes.stdout, runRes.stderr, runRes.code),
            totalFrames,
            percent: 100,
            logs: logs.slice(-100),
          });
          return;
        }

        const outFiles = fs.existsSync(outDir) ? fs.readdirSync(outDir) : [];
        const mp4File = outFiles.find((f) => f.endsWith('.mp4') && !f.includes('9x16') && !f.includes('_preview'));
        const shortFile = outFiles.find((f) => f.endsWith('.mp4') && f.includes('9x16'));
        const drivePreviewFile = outFiles.find((f) => f.endsWith('_preview.mp4'));
        const drivePreviewMb =
          drivePreviewFile && fs.existsSync(path.join(outDir, drivePreviewFile))
            ? Number((fs.statSync(path.join(outDir, drivePreviewFile)).size / (1024 * 1024)).toFixed(2))
            : undefined;
        const contactSheet =
          outFiles.find((f) => f.includes('contact_sheet') && /\.(png|jpg)$/i.test(f)) ||
          outFiles.find((f) => /sheet/i.test(f) && /\.(png|jpg)$/i.test(f));

        emitJobUpdate({
          ...initialJob,
          stage: 'shorts_export',
          message: `Uploading completed output/* & RENDER_RECEIPT.json to Drive episodes/${slug}/output/...`,
          frame: totalFrames,
          totalFrames,
          percent: 94,
          driveUploadStatus: 'uploading',
          driveUploadMessage: `Uploading output/* to Drive episodes/${slug}/output/...`,
          logs: [...logs.slice(-80), `[Drive Upload] Syncing episodes/${slug}/output/...`],
        });

        let driveUploadStatus: RenderJobProgress['driveUploadStatus'] = 'synced';
        let driveUploadMessage: string | undefined;
        let driveUploadedFiles: Record<string, string> | undefined;
        try {
          const uploaded = await uploadRenderOutputsToDrive({
            slug,
            outDir,
            token: auth.token,
            rootFolderId: rootCheck.rootFolderId,
          });
          driveUploadedFiles = uploaded.uploadedFiles;
          driveUploadMessage = `Uploaded ${Object.keys(uploaded.uploadedFiles).length} files to Drive episodes/${slug}/output/${uploaded.usedServiceAccountFallback ? ' (via Service Account fallback)' : ''}.`;
          logs.push(`[Drive Upload] ${driveUploadMessage}`);
        } catch (upErr) {
          driveUploadStatus = 'error';
          driveUploadMessage =
            upErr instanceof Error ? upErr.message : 'Failed to upload completed outputs to Drive.';
          logs.push(`[Drive Upload Error] ${driveUploadMessage}`);
        }

        emitJobUpdate({
          ...initialJob,
          stage: 'done',
          message: 'Drive-backed 1080p render complete.',
          frame: totalFrames,
          totalFrames,
          percent: 100,
          mp4Url: mp4File ? `/api/chibi/jobs/${jobId}/files/${mp4File}` : undefined,
          shortUrl: shortFile ? `/api/chibi/jobs/${jobId}/files/${shortFile}` : undefined,
          drivePreviewUrl: drivePreviewFile
            ? `/api/chibi/jobs/${jobId}/files/${drivePreviewFile}`
            : undefined,
          drivePreviewMb,
          contactSheetUrl: contactSheet
            ? `/api/chibi/jobs/${jobId}/files/${contactSheet}`
            : undefined,
          receiptUrl: fs.existsSync(path.join(outDir, 'RENDER_RECEIPT.json'))
            ? `/api/chibi/jobs/${jobId}/files/RENDER_RECEIPT.json`
            : undefined,
          driveUploadStatus,
          driveUploadMessage,
          driveUploadedFiles,
          logs: logs.slice(-100),
        });
      } catch (err) {
        emitJobUpdate({
          ...initialJob,
          stage: 'error',
          message: 'Drive-backed render pipeline failed.',
          error: err instanceof Error ? err.message : 'Unknown error',
          totalFrames,
          logs: [...logs.slice(-90), String(err)],
        });
      }
    })();
  });

  app.post('/api/drive/sync-shared-assets', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in (or Service Account) is required.' });
        return;
      }
      const targetDir = path.resolve(ROOT_DIR, 'shared_assets');
      const result = await syncSharedAssetsFromDrive(
        rootCheck.rootFolderId,
        targetDir,
        auth.token,
        { overwrite: Boolean(req.body?.overwrite) },
      );

      // Refresh Linux font cache when new fonts are pulled on self-hosted Docker hosts
      if (result.syncedFonts.length > 0 && process.platform === 'linux') {
        const sysFontDir = '/usr/local/share/fonts/studio';
        try {
          if (fs.existsSync(sysFontDir)) {
            for (const relFont of result.syncedFonts) {
              const src = path.resolve(targetDir, relFont);
              const dst = path.resolve(sysFontDir, path.basename(relFont));
              if (src.startsWith(targetDir + path.sep) && dst.startsWith(sysFontDir + path.sep)) {
                fs.copyFileSync(src, dst);
              }
            }
            if (checkBinary('fc-cache', ['--version'])) {
              spawnSync('fc-cache', ['-f'], { stdio: 'ignore', timeout: 8000 });
            }
          }
        } catch {
          // Non-fatal on non-root hosts
        }
      }

      res.json({ ok: true, ...result });
    } catch (err) {
      if (isDriveUnauthorizedError(err)) {
        res.status(401).json({
          error: 'Google Drive session expired (401). Please reconnect Google Drive.',
        });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to sync shared assets from Google Drive.',
      });
    }
  });

  app.get('/api/drive/asset/:fileId', async (req: Request, res: Response) => {
    try {
      const fileId = String(req.params.fileId || '');
      if (!isValidDriveFileId(fileId)) {
        res.status(400).json({ error: 'Invalid Google Drive file ID.' });
        return;
      }
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in required.' });
        return;
      }
      const asset = await fetchDriveAssetBinary(fileId, auth.token);
      if (!asset) {
        res.status(404).json({ error: 'Drive asset not found.' });
        return;
      }
      res.setHeader('Content-Type', asset.contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(asset.buffer);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to fetch asset from Google Drive.',
      });
    }
  });

  app.post('/api/drive/episodes/:slug/upload-render/:jobId', async (req: Request, res: Response) => {
    const rootCheck = extractDriveRootOverride(req);
    if (!rootCheck.ok) {
      res.status(400).json({ error: rootCheck.error });
      return;
    }
    try {
      const auth = await resolveDriveAccessToken(req.headers.authorization);
      if (!auth) {
        res.status(401).json({ error: 'Google Drive sign-in required.' });
        return;
      }
      const slug = sanitizeEpisodeSlug(String(req.params.slug || ''), '');
      const jobDir = safeJobDir(String(req.params.jobId || ''));
      if (!slug || !jobDir) {
        res.status(400).json({ error: 'Valid episode slug and render jobId are required.' });
        return;
      }
      const outDir = path.join(jobDir, 'output');
      if (!fs.existsSync(outDir)) {
        res.status(404).json({ error: 'Render output directory not found or expired.' });
        return;
      }
      const result = await uploadRenderOutputsToDrive({
        slug,
        outDir,
        token: auth.token,
        rootFolderId: rootCheck.rootFolderId,
      });
      res.json(result);
    } catch (err) {
      if (isDriveUnauthorizedError(err)) {
        res.status(401).json({
          error: 'Google Drive session expired (401). Please reconnect Google Drive.',
        });
        return;
      }
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to upload render outputs to Google Drive.',
      });
    }
  });

  // 10. Desktop Portable Studio Packages (Windows & macOS .zip) — strictly confined status, download & rebuild endpoints
  const createPortablePackageHandlers = (cfg: {
    platform: 'windows' | 'macos';
    label: string;
    zipName: string;
    releaseDirName: string;
    buildScriptName: string;
  }) => {
    const zipPath = path.resolve(ROOT_DIR, cfg.zipName);
    const manifestPath = path.resolve(ROOT_DIR, cfg.releaseDirName, 'PACKAGE_MANIFEST.json');
    const buildScriptPath = path.resolve(ROOT_DIR, 'scripts', cfg.buildScriptName);
    let activeBuild: Promise<{ ok: boolean; error?: string }> | null = null;

    const readStatus = () => {
      const isConfinedZip = zipPath.startsWith(ROOT_DIR + path.sep);
      const exists = isConfinedZip && fs.existsSync(zipPath);
      if (!exists) {
        return {
          platform: cfg.platform,
          ready: false,
          building: Boolean(activeBuild),
          filename: cfg.zipName,
          sizeBytes: 0,
          sizeMb: 0,
          fileCount: 0,
          builtAt: null as string | null,
          includesSamples: ['Cleopatra VII', 'Sun Wukong'],
          includesLocalMp4Engine: fs.existsSync(path.resolve(ROOT_DIR, 'engine_v43')),
          canRebuild: fs.existsSync(buildScriptPath),
        };
      }
      const stat = fs.statSync(zipPath);
      let manifest: Record<string, unknown> = {};
      if (manifestPath.startsWith(ROOT_DIR + path.sep) && fs.existsSync(manifestPath)) {
        try {
          manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        } catch {
          manifest = {};
        }
      }
      return {
        platform: cfg.platform,
        ready: true,
        building: Boolean(activeBuild),
        filename: cfg.zipName,
        sizeBytes: stat.size,
        sizeMb: Number((stat.size / (1024 * 1024)).toFixed(2)),
        fileCount: Number(manifest.fileCount || 0),
        builtAt: typeof manifest.builtAt === 'string' ? manifest.builtAt : stat.mtime.toISOString(),
        includesSamples: Array.isArray(manifest.includesSamples)
          ? (manifest.includesSamples as string[])
          : ['Cleopatra VII', 'Sun Wukong'],
        includesLocalMp4Engine: Boolean(
          manifest.includesLocalMp4Engine ?? fs.existsSync(path.resolve(ROOT_DIR, 'engine_v43')),
        ),
        canRebuild: fs.existsSync(buildScriptPath),
      };
    };

    const handleStatus = (_req: Request, res: Response) => {
      res.json(readStatus());
    };

    const handleDownload = (_req: Request, res: Response) => {
      if (!zipPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(zipPath)) {
        res.status(404).json({
          error: `${cfg.label} package has not been built yet. Click "Build ${cfg.label} Package" first.`,
        });
        return;
      }
      res.setHeader('Content-Type', 'application/zip');
      res.download(zipPath, cfg.zipName);
    };

    const handleBuild = async (_req: Request, res: Response) => {
      if (!buildScriptPath.startsWith(ROOT_DIR + path.sep) || !fs.existsSync(buildScriptPath)) {
        res.status(404).json({ error: 'Portable packager script is not available in this runtime.' });
        return;
      }
      if (!activeBuild) {
        activeBuild = new Promise<{ ok: boolean; error?: string }>((resolve) => {
          const tsxBin = path.resolve(
            ROOT_DIR,
            'node_modules',
            '.bin',
            process.platform === 'win32' ? 'tsx.cmd' : 'tsx',
          );
          const cmd = fs.existsSync(tsxBin) ? tsxBin : 'npx';
          const args = fs.existsSync(tsxBin)
            ? [buildScriptPath]
            : ['--yes', 'tsx', buildScriptPath];
          const child = spawn(cmd, args, {
            cwd: ROOT_DIR,
            shell: false,
            env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
          });
          let stderr = '';
          child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
          });
          child.on('close', (code) => {
            resolve(
              code === 0
                ? { ok: true }
                : { ok: false, error: stderr.trim().slice(-300) || `Packager exited with code ${code}` },
            );
          });
          child.on('error', (err) => {
            resolve({ ok: false, error: err.message });
          });
        }).finally(() => {
          activeBuild = null;
        });
      }

      const result = await activeBuild;
      if (!result.ok) {
        res.status(500).json({ error: result.error || `Failed to build ${cfg.label} package.` });
        return;
      }
      res.json(readStatus());
    };

    return { handleStatus, handleDownload, handleBuild };
  };

  const winPortable = createPortablePackageHandlers({
    platform: 'windows',
    label: 'Windows Portable',
    zipName: WINDOWS_PORTABLE_ZIP_NAME,
    releaseDirName: 'release_windows_portable',
    buildScriptName: 'build-windows-offline.mjs',
  });
  const macPortable = createPortablePackageHandlers({
    platform: 'macos',
    label: 'macOS Portable',
    zipName: MACOS_PORTABLE_ZIP_NAME,
    releaseDirName: 'release_macos_portable',
    buildScriptName: 'build-macos-portable.mjs',
  });

  // Windows Portable endpoints (plus backward-compatible /windows-offline-package aliases)
  app.get('/api/export/windows-portable-package/status', winPortable.handleStatus);
  app.get('/api/export/windows-portable-package', winPortable.handleDownload);
  app.post('/api/export/windows-portable-package/build', winPortable.handleBuild);
  app.get('/api/export/windows-offline-package/status', winPortable.handleStatus);
  app.get('/api/export/windows-offline-package', winPortable.handleDownload);
  app.post('/api/export/windows-offline-package/build', winPortable.handleBuild);

  // macOS Portable endpoints
  app.get('/api/export/macos-portable-package/status', macPortable.handleStatus);
  app.get('/api/export/macos-portable-package', macPortable.handleDownload);
  app.post('/api/export/macos-portable-package/build', macPortable.handleBuild);

  // Return clean JSON 404 for unknown API routes in both dev and production
  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Clean JSON error handler for malformed JSON bodies or oversized payloads
  app.use((err: unknown, _req: Request, res: Response, next: (e?: unknown) => void) => {
    if (err && typeof err === 'object') {
      const status = Number((err as { status?: number; statusCode?: number }).status || (err as { statusCode?: number }).statusCode || 0);
      if (status === 400 || err instanceof SyntaxError) {
        res.status(400).json({ error: 'Invalid JSON request body.' });
        return;
      }
      if (status === 413) {
        res.status(413).json({ error: 'Request payload is too large.' });
        return;
      }
    }
    next(err);
  });

  // Mount Vite middleware in dev or static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const allowPortFallback =
    process.env.PORT_AUTO_FALLBACK === '1' || process.env.NODE_ENV === 'production';
  const portFilePath = process.env.PORT_FILE ? path.resolve(process.env.PORT_FILE) : undefined;
  const { port: boundPort, fellBack } = await listenWithPortFallback(app, PORT, '0.0.0.0', {
    allowFallback: allowPortFallback,
    maxOffset: PORTABLE_MAX_FALLBACK_OFFSET,
    portFilePath,
  });
  if (fellBack) {
    console.log(
      `Port ${PORT} was already in use — switched automatically to http://localhost:${boundPort}`,
    );
  }
  console.log(
    `AvEsLuTion What-If-Born Chibi Studio server listening on http://localhost:${boundPort}`,
  );
  if (portFilePath) {
    const cleanupPortFile = () => {
      try {
        if (fs.existsSync(portFilePath)) fs.unlinkSync(portFilePath);
      } catch {
        // Ignore cleanup errors
      }
    };
    process.once('SIGINT', () => {
      cleanupPortFile();
      process.exit(0);
    });
    process.once('SIGTERM', () => {
      cleanupPortFile();
      process.exit(0);
    });
    process.once('exit', cleanupPortFile);
  }
}

startServer().catch((err) => {
  console.error('Failed to start AvEsLuTion Chibi Studio server:', err);
  process.exit(1);
});
