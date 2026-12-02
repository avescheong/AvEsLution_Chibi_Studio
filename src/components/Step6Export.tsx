import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  PlayCircle,
  Server,
  XCircle,
} from 'lucide-react';
import type {
  ChibiProject,
  RenderJobProgress,
  ServerHealthStatus,
} from '../types/studio';
import { auditVerbatimCaptions } from '../utils/captionAligner';
import { auditIpSafeCharacters, serializeStoryBibleForEngine } from '../utils/chromaGuard';
import { buildGeminiWebchatPrompt, buildProjectZipBundle } from '../utils/zip';
import { playUiClick } from '../utils/sfx';

interface Step6ExportProps {
  project: ChibiProject;
  onJumpToStep: (step: number) => void;
}

export function Step6Export({ project, onJumpToStep }: Step6ExportProps) {
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);
  const [zipSummary, setZipSummary] = useState<{ fileCount: number; kb: number } | null>(
    null,
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [renderJob, setRenderJob] = useState<RenderJobProgress | null>(null);
  const [isStartingRender, setIsStartingRender] = useState(false);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setHealth(data))
      .catch(() => setHealth(null));
  }, []);

  // Pre-flight Readiness Gates
  const alphaPassedAll = useMemo(() => {
    const vals = Object.values(project.sprites);
    return vals.length > 0 && vals.every((s) => s.audit.passed);
  }, [project.sprites]);

  const captionAudit = useMemo(
    () => auditVerbatimCaptions(project.vo.segments, project.storyboard.captions),
    [project.vo.segments, project.storyboard.captions],
  );

  const ipIssues = useMemo(
    () => auditIpSafeCharacters(project.storyBible.characters),
    [project.storyBible.characters],
  );

  const assetsResolved = useMemo(() => {
    for (const shot of project.storyboard.shots) {
      if (!project.sets[shot.bg]) return false;
      for (const actor of shot.actors) {
        if (!project.sprites[actor.id]) return false;
      }
    }
    return project.storyboard.shots.length > 0;
  }, [project.storyboard.shots, project.sets, project.sprites]);

  const gates = [
    {
      id: 'alpha',
      label: '100% Cast Rim-Calibrated Alpha QA',
      passed: alphaPassedAll,
      detail: `${Object.values(project.sprites).filter((s) => s.audit.passed).length}/${
        Object.values(project.sprites).length
      } sprites PASS`,
      fixStep: 3,
    },
    {
      id: 'captions',
      label: '0-Missing-Words Verbatim Caption Gate',
      passed: captionAudit.passed,
      detail: `${captionAudit.missingWords.length} missing · ${captionAudit.overlaps} overlaps`,
      fixStep: 4,
    },
    {
      id: 'ip',
      label: 'IP-Safe Mythological Prompt Guard',
      passed: ipIssues.length === 0,
      detail:
        ipIssues.length === 0
          ? 'All cast visual DNA neutral & public-domain'
          : `${ipIssues.length} studio-trademarked phrase(s) flagged`,
      fixStep: 2,
    },
    {
      id: 'assets',
      label: 'All Shot Sprites & 16:9 Sets Resolved',
      passed: assetsResolved,
      detail: `${project.storyboard.shots.length} shots verified`,
      fixStep: 5,
    },
  ];

  const handleDownloadZipBundle = () => {
    playUiClick('confirm');
    const bundle = buildProjectZipBundle(project);
    const blob = new Blob([bundle.bytes.buffer as ArrayBuffer], {
      type: 'application/zip',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.storyboard.meta.slug}_bundle.zip`;
    a.click();
    URL.revokeObjectURL(url);
    setZipSummary({
      fileCount: bundle.fileCount,
      kb: Math.max(1, Math.round(bundle.bytes.length / 1024)),
    });
  };

  const handleDownloadSingleJson = (kind: 'story_bible' | 'storyboard') => {
    playUiClick('soft');
    const data =
      kind === 'story_bible'
        ? serializeStoryBibleForEngine(project.storyBible)
        : project.storyboard;
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${kind}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyWebchatPrompt = () => {
    const prompt = buildGeminiWebchatPrompt(project);
    navigator.clipboard?.writeText(prompt).catch(() => {});
    playUiClick('confirm');
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleStartLocalRender = async () => {
    setIsStartingRender(true);
    setRenderJob(null);
    playUiClick('confirm');

    try {
      const spriteMap: Record<string, string> = {};
      for (const [id, sp] of Object.entries(project.sprites)) {
        if (sp.cleanDataUrl || sp.rawDataUrl) {
          spriteMap[id] = sp.cleanDataUrl || sp.rawDataUrl || '';
        }
      }
      const setMap: Record<string, string> = {};
      for (const [id, st] of Object.entries(project.sets)) {
        if (st.dataUrl) setMap[id] = st.dataUrl;
      }

      const res = await fetch('/api/chibi/render', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storyboard: project.storyboard,
          exportShort: project.format.exportShort,
          maxShortDur: project.format.maxShortDur,
          shortCrf: project.format.shortCrf,
          sprites: spriteMap,
          sets: setMap,
          voSegments: project.vo.segments.map((s) => ({
            id: s.id,
            audioDataUrl: s.audioDataUrl,
            text: s.text,
            gap_after: s.gap_after,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.jobId) {
        setRenderJob({
          jobId: 'error',
          stage: 'error',
          message: data.error || 'Could not start local render job.',
          frame: 0,
          totalFrames: 1,
          percent: 0,
          error: data.error,
          logs: [],
        });
        return;
      }

      const es = new EventSource(`/api/chibi/jobs/${data.jobId}`);
      es.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as RenderJobProgress;
          setRenderJob(parsed);
          if (parsed.stage === 'done' || parsed.stage === 'error') {
            es.close();
          }
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        es.close();
      };
    } catch (err) {
      setRenderJob({
        jobId: 'error',
        stage: 'error',
        message: err instanceof Error ? err.message : 'Render request failed.',
        frame: 0,
        totalFrames: 1,
        percent: 0,
        logs: [],
      });
    } finally {
      setIsStartingRender(false);
    }
  };

  return (
    <section aria-labelledby="step6-heading" className="space-y-6">
      <div>
        <h1
          id="step6-heading"
          className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
        >
          6. Pre-Flight QA & Dual Export
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Verify every AvEsLuTion v4.3 quality gate, then export a Zero-Install `.zip` bundle or run a local 1080p + 9:16 render.
        </p>
      </div>

      {/* Pre-flight Readiness Checklist */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
            Pre-Flight Readiness Gates
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {gates.filter((g) => g.passed).length}/{gates.length} Passing
          </span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {gates.map((gate) => (
            <div
              key={gate.id}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                {gate.passed ? (
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {gate.label}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {gate.detail}
                  </div>
                </div>
              </div>

              {!gate.passed && (
                <button
                  type="button"
                  onClick={() => onJumpToStep(gate.fixStep)}
                  className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                >
                  Fix in Step {gate.fixStep}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Dual Export Modes */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Mode A: Zero-Install Gemini Chat .zip Bundle */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <Archive className="w-4 h-4" aria-hidden="true" />
              <span className="text-xs font-semibold">Mode A · Zero-Install Export</span>
            </div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              1-Click Gemini Chat & v4.3 `.zip` Bundle
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Packs <span className="font-mono">story_bible.json</span>,{' '}
              <span className="font-mono">vo_manifest.json</span>,{' '}
              <span className="font-mono">storyboard.json</span>, cleaned RGBA sprites, 16:9 sets, WAVs, and{' '}
              <span className="font-mono">gemini_webchat_prompt.txt</span> cleanly in your browser.
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleDownloadZipBundle}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download Complete v4.3 `.zip` Bundle
            </button>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyWebchatPrompt}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                {copiedPrompt ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {copiedPrompt ? 'Copied Prompt' : 'Copy Run Prompt'}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSingleJson('story_bible')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
                Bible
              </button>
              <button
                type="button"
                onClick={() => handleDownloadSingleJson('storyboard')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
                Storyboard
              </button>
            </div>

            {zipSummary && (
              <p
                data-testid="zip-export-confirmation"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 font-mono tabular-nums"
              >
                Exported {zipSummary.fileCount} files ({zipSummary.kb} KB) into{' '}
                {project.storyboard.meta.slug}_bundle.zip
              </p>
            )}
          </div>
        </div>

        {/* Mode B: 1-Click Local Render via Express SSE */}
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Server className="w-4 h-4" aria-hidden="true" />
              <span className="text-xs font-semibold">Mode B · Local Python v4.3 Runner</span>
            </div>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-50">
              1-Click Local 1080p MP4 + 9:16 Short Render
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Executes <span className="font-mono">audio_engine.py</span> →{' '}
              <span className="font-mono">engine.py</span> →{' '}
              <span className="font-mono">shorts_export.py</span> via Express SSE streaming.
            </p>

            {health && (
              <div className="space-y-1 pt-1">
                <div className="text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  Python: {health.pythonReady ? 'Ready' : 'Missing'} · FFmpeg:{' '}
                  {health.ffmpegReady ? 'Ready' : 'Missing'} · engine_v43:{' '}
                  {health.engineScriptsReady
                    ? `${health.engineScriptCount ?? 14}/14 scripts verified`
                    : `${health.engineScriptCount ?? 0}/14 scripts`}
                </div>
                {health.engineScriptsReady && health.pythonDepsReady === false && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-400">
                    Local render libraries not installed on this host (
                    {(health.missingPythonDeps || []).join(', ')}). Run{' '}
                    <span className="font-mono">
                      pip install pycairo opencv-python numpy scipy pyphen
                    </span>{' '}
                    locally or use Mode A `.zip` export.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <button
              type="button"
              disabled={isStartingRender}
              onClick={handleStartLocalRender}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white disabled:opacity-50 transition-colors cursor-pointer"
            >
              <PlayCircle className="w-4 h-4" aria-hidden="true" />
              {isStartingRender ? 'Starting Local Pipeline...' : 'Run Local v4.3 Render'}
            </button>

            {renderJob && (
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    {renderJob.stage === 'error' ? (
                      <XCircle className="w-3.5 h-3.5 text-red-500" aria-hidden="true" />
                    ) : renderJob.stage === 'done' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                    ) : null}
                    {renderJob.message}
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {renderJob.percent}%
                  </span>
                </div>

                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      renderJob.stage === 'error' ? 'bg-red-500' : 'bg-amber-500'
                    }`}
                    style={{ width: `${renderJob.percent}%` }}
                  />
                </div>

                {renderJob.error && (
                  <p className="text-[11px] text-red-600 dark:text-red-400">
                    {renderJob.error}
                  </p>
                )}

                {(renderJob.mp4Url ||
                  renderJob.shortUrl ||
                  renderJob.drivePreviewUrl ||
                  renderJob.contactSheetUrl) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {renderJob.mp4Url && (
                      <a
                        href={renderJob.mp4Url}
                        download
                        className="px-2.5 py-1 text-xs font-semibold rounded bg-emerald-600 text-white"
                      >
                        Download 16:9 1080p MP4
                      </a>
                    )}
                    {renderJob.shortUrl && (
                      <a
                        href={renderJob.shortUrl}
                        download
                        className="px-2.5 py-1 text-xs font-semibold rounded bg-amber-600 text-white"
                      >
                        Download 9:16 Short
                      </a>
                    )}
                    {renderJob.drivePreviewUrl && (
                      <a
                        href={renderJob.drivePreviewUrl}
                        download
                        className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700"
                      >
                        Drive Preview
                        {renderJob.drivePreviewMb ? ` (${renderJob.drivePreviewMb} MB)` : ''}
                      </a>
                    )}
                    {renderJob.contactSheetUrl && (
                      <a
                        href={renderJob.contactSheetUrl}
                        download
                        className="px-2.5 py-1 text-xs font-medium rounded border border-slate-300 dark:border-slate-700"
                      >
                        24-Frame Contact Sheet
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
