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
import { auditBridgeExportSafety, buildProtectedBridgeDirective } from '../utils/geminiBridge';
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

  const vaultAudit = useMemo(() => {
    const directive = buildProtectedBridgeDirective(project);
    const exportFiles = [
      'story_bible.json',
      'vo_manifest.json',
      'storyboard.json',
      'bridge_handoff.txt',
      ...Object.keys(project.sprites).map((id) => `sprites/${id}.png`),
      ...Object.keys(project.sets).map((id) => `sets/${id}.png`),
    ];
    return auditBridgeExportSafety(exportFiles, directive);
  }, [project]);

  const gates = [
    {
      id: 'vault',
      label: 'Sealed Skill Pack Vault (Zero Proprietary Exposure)',
      passed: vaultAudit.sealed,
      detail: vaultAudit.sealed
        ? '0 raw engine scripts · 0 skill files exported · Episode payload only'
        : `Blocked leaks: ${[...vaultAudit.leakedFiles, ...vaultAudit.leakedPatterns].join(', ')}`,
      fixStep: 9,
    },
    {
      id: 'alpha',
      label: '100% Cast Rim-Calibrated Alpha QA',
      passed: alphaPassedAll,
      detail: `${Object.values(project.sprites).filter((s) => s.audit.passed).length}/${
        Object.values(project.sprites).length
      } sprites PASS`,
      fixStep: 6,
    },
    {
      id: 'captions',
      label: '0-Missing-Words Verbatim Caption Gate',
      passed: captionAudit.passed,
      detail: `${captionAudit.missingWords.length} missing · ${captionAudit.overlaps} overlaps`,
      fixStep: 3,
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
      fixStep: 8,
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
      <div className="space-y-1.5">
        <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
          Step 9 of 9 · Quality Gates &amp; Delivery
        </div>
        <h1
          id="step6-heading"
          className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50"
        >
          Pre-Flight QA &amp; Export
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
          Verify every quality gate, then export your sealed episode bundle or render locally.
        </p>
      </div>

      {/* Pre-flight Readiness Checklist */}
      <div className="studio-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex items-center justify-between">
          <h2 className="font-display text-sm font-bold text-slate-950 dark:text-slate-50">
            Pre-Flight Readiness Gates
          </h2>
          <span className="font-mono text-xs tabular-nums font-semibold text-slate-500 dark:text-slate-400">
            {gates.filter((g) => g.passed).length}/{gates.length} Passing
          </span>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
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
        {/* Mode A: Protected Offline Bridge Episode Bundle */}
        <div className="studio-card p-5 sm:p-6 rounded-2xl flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <Archive className="w-4 h-4" aria-hidden="true" />
              <span className="text-xs font-semibold">Mode A · Protected Offline Bridge</span>
            </div>
            <h3 className="font-display text-[17px] font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
              1-Click Episode Handoff ZIP (Skill Pack Sealed)
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Packs ONLY episode data (<span className="font-mono">story_bible.json</span>,{' '}
              <span className="font-mono">vo_manifest.json</span>,{' '}
              <span className="font-mono">storyboard.json</span>, RGBA sprites, sets, WAVs, and sanitized{' '}
              <span className="font-mono">bridge_handoff.txt</span>). Zero proprietary engine or skill files are ever exposed.
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleDownloadZipBundle}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-sm shadow-amber-600/20 active:scale-[0.99] transition-all cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download Protected Episode (.zip)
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
                {copiedPrompt ? 'Copied Handoff Brief' : 'Copy Bridge Handoff'}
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
                Exported {zipSummary.fileCount} episode files ({zipSummary.kb} KB · 0 engine files) into{' '}
                {project.storyboard.meta.slug}_bundle.zip
              </p>
            )}
          </div>
        </div>

        {/* Mode B: Sealed Local Studio Engine Runner */}
        <div className="studio-card p-5 sm:p-6 rounded-2xl flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Server className="w-4 h-4" aria-hidden="true" />
              <span className="text-xs font-semibold">Mode B · Sealed Local Studio Engine</span>
            </div>
            <h3 className="font-display text-[17px] font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
              1-Click Local 1080p MP4 + 9:16 Short Render
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Executes your sealed AvEsLuTion v4.3 rendering pipeline strictly server-side with live SSE progress — end users operate the GUI without ever accessing raw engine or skill files.
            </p>

            {health && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  Python: {health.pythonReady ? 'Ready' : 'Missing'} · FFmpeg:{' '}
                  {health.ffmpegReady ? 'Ready' : 'Missing'} · Sealed Vault:{' '}
                  {health.engineScriptsReady
                    ? `${health.engineScriptCount ?? 14}/14 modules locked`
                    : `${health.engineScriptCount ?? 0}/14 modules`}
                </div>
                {health.engineScriptsReady && health.pythonDepsReady === false && (
                  <div className="p-3 rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                    Local render libraries not installed on this host (
                    {(health.missingPythonDeps || []).join(', ')}). Run{' '}
                    <code className="font-mono font-semibold">
                      pip install pycairo opencv-python numpy scipy pyphen
                    </code>{' '}
                    locally or use Mode A Protected ZIP export.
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
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white disabled:opacity-50 active:scale-[0.99] transition-all cursor-pointer"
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
