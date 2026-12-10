import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  FileJson,
  FileText,
  Film,
  Laptop,
  Monitor,
  PlayCircle,
  RefreshCw,
  Smartphone,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import type {
  ChibiProject,
  RenderJobProgress,
  ServerHealthStatus,
} from '../types/studio';
import { auditVerbatimCaptions } from '../utils/captionAligner';
import { serializeStoryBibleForEngine } from '../utils/chromaGuard';
import {
  buildCaptionsSrt,
  buildGeminiWebchatPrompt,
  buildProjectZipBundle,
} from '../utils/zip';
import {
  renderEpisodeInBrowser,
  type BrowserRenderProgress,
  type BrowserRenderResult,
} from '../utils/browserVideoExporter';
import { playUiClick } from '../utils/sfx';
import {
  getDriveAccessToken,
  getSelectedDriveRootFolder,
  startDriveBackedRenderClient,
  uploadRenderJobToDrive,
} from '../utils/driveStorage';
import { sanitizeEpisodeSlug } from '../utils/episodeManifest';
import {
  findPreFlightFixTarget,
  isDriveAuthExpiredError,
  type PreFlightDeepLink,
} from '../utils/editorSpeedups';
import type { DriveConfirmPayload } from './DriveConfirmModal';

interface Step6ExportProps {
  project: ChibiProject;
  onJumpToStep: (step: number) => void;
  onFixPreFlight?: (target: PreFlightDeepLink) => void;
  driveConnected?: boolean;
  driveRootFolderName?: string | null;
  onOpenDriveConnect?: () => void;
  onDriveAuthExpired?: () => void;
  onRequestDriveConfirm?: (payload: DriveConfirmPayload) => void;
  onBusyChange?: (busy: boolean) => void;
}

const LOCAL_SETUP_CMD = 'pip install -r engine_v43/requirements.txt';

export function Step6Export({
  project,
  onJumpToStep,
  onFixPreFlight,
  driveConnected = false,
  driveRootFolderName = null,
  onOpenDriveConnect,
  onDriveAuthExpired,
  onRequestDriveConfirm,
  onBusyChange,
}: Step6ExportProps) {
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);
  const [zipSummary, setZipSummary] = useState<{ fileCount: number; kb: number } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Instant Browser Video Render State (Free & Open — works anywhere!)
  const [exportAspect, setExportAspect] = useState<'16:9' | '9:16'>('16:9');
  const [renderClipMode, setRenderClipMode] = useState<'full' | 'test15'>('full');
  const [browserProgress, setBrowserProgress] = useState<BrowserRenderProgress | null>(null);
  const [browserResult, setBrowserResult] = useState<BrowserRenderResult | null>(null);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);

  // Local 1080p MP4 Render State (Open Local Engine)
  const [renderJob, setRenderJob] = useState<RenderJobProgress | null>(null);
  const [isStartingRender, setIsStartingRender] = useState(false);
  const [showLocalGuide, setShowLocalGuide] = useState(false);
  const [autoSyncRenderToDrive, setAutoSyncRenderToDrive] = useState(false);
  const [isUploadingToDrive, setIsUploadingToDrive] = useState(false);

  type PortablePackageStatus = {
    ready: boolean;
    building: boolean;
    filename: string;
    sizeMb: number;
    fileCount: number;
    builtAt: string | null;
    includesSamples: string[];
    includesLocalMp4Engine: boolean;
    canRebuild: boolean;
  };

  // Windows & macOS Portable Studio Packages (.zip) State
  const [winPkgStatus, setWinPkgStatus] = useState<PortablePackageStatus | null>(null);
  const [isBuildingWinPkg, setIsBuildingWinPkg] = useState(false);
  const [winPkgError, setWinPkgError] = useState<string | null>(null);

  const [macPkgStatus, setMacPkgStatus] = useState<PortablePackageStatus | null>(null);
  const [isBuildingMacPkg, setIsBuildingMacPkg] = useState(false);
  const [macPkgError, setMacPkgError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setHealth(data))
      .catch(() => setHealth(null));
    fetch('/api/export/windows-portable-package/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setWinPkgStatus(data);
      })
      .catch(() => setWinPkgStatus(null));
    fetch('/api/export/macos-portable-package/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setMacPkgStatus(data);
      })
      .catch(() => setMacPkgStatus(null));
  }, []);

  // Abort any in-flight browser render or SSE listener ONLY on component unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      eventSourceRef.current?.close();
      eventSourceRef.current = null;
    };
  }, []);

  // Revoke previous rendered video blob URL when replaced or unmounted (without aborting a new render)
  useEffect(() => {
    const urlToRevoke = browserResult?.url;
    return () => {
      if (urlToRevoke) URL.revokeObjectURL(urlToRevoke);
    };
  }, [browserResult?.url]);

  // Plain-English Pre-Flight Checks
  const spriteList = Object.values(project.sprites);
  const spritesReadyCount = spriteList.filter((s) => s.audit.passed).length;
  const alphaPassedAll = spriteList.length > 0 && spritesReadyCount === spriteList.length;

  const captionAudit = useMemo(
    () => auditVerbatimCaptions(project.vo.segments, project.storyboard.captions),
    [project.vo.segments, project.storyboard.captions],
  );

  const hasVoiceoverAudio = Boolean(
    project.vo.masterAudioDataUrl || project.vo.segments.some((s) => Boolean(s.audioDataUrl)),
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

  const gates: Array<{
    id: 'vo' | 'captions' | 'assets' | 'alpha';
    label: string;
    passed: boolean;
    detail: string;
    fixTarget: PreFlightDeepLink;
  }> = [
    {
      id: 'vo',
      label: 'Voiceover Audio',
      passed: hasVoiceoverAudio,
      detail: hasVoiceoverAudio
        ? `${project.vo.masterAudioFileName || 'Master VO'} · ${(project.vo.masterDurationSec || project.storyboard.meta.duration).toFixed(1)}s`
        : 'Optional — upload narration in Step 3 for audio',
      fixTarget: findPreFlightFixTarget(project, 'vo'),
    },
    {
      id: 'captions',
      label: 'Synced Captions',
      passed: captionAudit.passed,
      detail: `${project.storyboard.captions.length} chunks · ${captionAudit.missingWords.length} missing · ${captionAudit.overlaps} overlaps`,
      fixTarget: findPreFlightFixTarget(project, 'captions'),
    },
    {
      id: 'assets',
      label: 'Shots & Background Scenes',
      passed: assetsResolved,
      detail: `${project.storyboard.shots.length} shots · ${Object.keys(project.sets).length} scenes verified`,
      fixTarget: findPreFlightFixTarget(project, 'assets'),
    },
    {
      id: 'alpha',
      label: 'Transparent Cast Sprites',
      passed: alphaPassedAll,
      detail: `${spritesReadyCount}/${spriteList.length} clean PNG sprites ready`,
      fixTarget: findPreFlightFixTarget(project, 'alpha'),
    },
  ];

  const passingCount = gates.filter((g) => g.passed).length;
  const durationSec = project.vo.masterDurationSec || project.storyboard.meta.duration || 0;
  const isBrowserRendering =
    browserProgress?.stage === 'preparing' ||
    browserProgress?.stage === 'rendering' ||
    browserProgress?.stage === 'encoding';

  const isExportWorkActive =
    isBrowserRendering ||
    isStartingRender ||
    isUploadingToDrive ||
    renderJob?.stage === 'queued' ||
    renderJob?.stage === 'audio_engine' ||
    renderJob?.stage === 'engine_render' ||
    renderJob?.stage === 'shorts_export' ||
    renderJob?.driveUploadStatus === 'uploading';

  useEffect(() => {
    onBusyChange?.(Boolean(isExportWorkActive));
    return () => {
      onBusyChange?.(false);
    };
  }, [isExportWorkActive, onBusyChange]);

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  const handleDownloadZipBundle = () => {
    playUiClick('confirm');
    const bundle = buildProjectZipBundle(project);
    const blob = new Blob([bundle.bytes.buffer as ArrayBuffer], {
      type: 'application/zip',
    });
    const url = URL.createObjectURL(blob);
    const safeSlug = (project.storyboard.meta.slug || 'episode').replace(/[^a-zA-Z0-9_-]/g, '_');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeSlug}_episode_package.zip`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setZipSummary({
      fileCount: bundle.fileCount,
      kb: Math.max(1, Math.round(bundle.bytes.length / 1024)),
    });
  };

  const handleDownloadSingleFile = (kind: 'srt' | 'story_bible' | 'storyboard') => {
    playUiClick('soft');
    const safeSlug = (project.storyboard.meta.slug || 'episode').replace(/[^a-zA-Z0-9_-]/g, '_');
    let content = '';
    let mime = 'application/json';
    let filename = `${kind}.json`;
    if (kind === 'srt') {
      content = buildCaptionsSrt(project.storyboard.captions || []);
      mime = 'text/plain;charset=utf-8';
      filename = `${safeSlug}_captions.srt`;
    } else if (kind === 'story_bible') {
      content = JSON.stringify(serializeStoryBibleForEngine(project.storyBible), null, 2);
    } else {
      content = JSON.stringify(project.storyboard, null, 2);
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleStartBrowserRender = async () => {
    if (isBrowserRendering) return;
    playUiClick('confirm');
    setBrowserError(null);
    setBrowserResult(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await renderEpisodeInBrowser(project, {
        aspect: exportAspect,
        maxDurationSec: renderClipMode === 'test15' ? 15 : undefined,
        signal: controller.signal,
        onProgress: (p) => setBrowserProgress(p),
      });
      setBrowserResult(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Browser video export failed.';
      if (msg !== 'Render cancelled.') {
        setBrowserError(msg);
      }
    } finally {
      abortRef.current = null;
    }
  };

  const handleCancelBrowserRender = () => {
    playUiClick('soft');
    abortRef.current?.abort();
  };

  const executeLocalRender = async (syncToDrive: boolean) => {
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
      const spriteNaturalFacings: Record<string, 1 | -1> = {};
      for (const [id, sp] of Object.entries(project.sprites)) {
        if (sp.naturalFacing === -1 || sp.naturalFacing === 1) {
          spriteNaturalFacings[id] = sp.naturalFacing;
        }
      }
      const setMap: Record<string, string> = {};
      for (const [id, st] of Object.entries(project.sets)) {
        if (st.dataUrl) setMap[id] = st.dataUrl;
      }

      const token = getDriveAccessToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (syncToDrive && token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const selectedDriveFolder = getSelectedDriveRootFolder();
      if (syncToDrive && selectedDriveFolder?.id) {
        headers['X-Drive-Root-Folder-Id'] = selectedDriveFolder.id;
      }
      const episodeSlug = sanitizeEpisodeSlug(
        project.driveSync?.slug || project.storyboard.meta.slug || project.name,
      );

      const res = await fetch('/api/chibi/render', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          storyboard: project.storyboard,
          exportShort: project.format.exportShort,
          maxShortDur: project.format.maxShortDur,
          shortCrf: project.format.shortCrf,
          autoSyncToDrive: syncToDrive,
          episodeSlug,
          sprites: spriteMap,
          spriteNaturalFacings,
          sets: setMap,
          masterAudioDataUrl: project.vo.masterAudioDataUrl,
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
        if (res.status === 401 && syncToDrive) {
          onDriveAuthExpired?.();
        }
        setShowLocalGuide(true);
        setRenderJob({
          jobId: 'error',
          stage: 'error',
          message:
            typeof data?.error === 'string' && data.error.trim()
              ? data.error
              : 'Local Python MP4 renderer needs one-time setup below — or click "Render Video Now" above to render free in your browser right away.',
          frame: 0,
          totalFrames: 1,
          percent: 0,
          logs: [],
        });
        return;
      }

      subscribeToRenderJobSse(String(data.jobId));
    } catch (err) {
      setRenderJob({
        jobId: 'error',
        stage: 'error',
        message: err instanceof Error ? err.message : 'Local render request failed.',
        frame: 0,
        totalFrames: 1,
        percent: 0,
        logs: [],
      });
    } finally {
      setIsStartingRender(false);
    }
  };

  function subscribeToRenderJobSse(jobId: string) {
    eventSourceRef.current?.close();
    const es = new EventSource(`/api/chibi/jobs/${encodeURIComponent(String(jobId))}`);
    eventSourceRef.current = es;
    es.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data) as RenderJobProgress;
        setRenderJob(parsed);
        if (parsed.stage === 'done' || parsed.stage === 'error') {
          es.close();
          if (eventSourceRef.current === es) eventSourceRef.current = null;
        }
      } catch {
        // ignore malformed SSE chunk
      }
    };
    es.onerror = () => {
      es.close();
      if (eventSourceRef.current === es) eventSourceRef.current = null;
    };
  }

  const executeDriveBackedRender = async () => {
    const episodeSlug = sanitizeEpisodeSlug(
      project.driveSync?.slug || project.storyboard.meta.slug || project.name,
    );
    setIsStartingRender(true);
    setRenderJob(null);
    playUiClick('confirm');
    try {
      const started = await startDriveBackedRenderClient(episodeSlug, {
        exportShort: project.format.exportShort,
        maxShortDur: project.format.maxShortDur,
        shortCrf: project.format.shortCrf,
        workers: 2,
        makeDrivePreview: true,
      });
      subscribeToRenderJobSse(started.jobId);
    } catch (err) {
      if (isDriveAuthExpiredError(err)) {
        onDriveAuthExpired?.();
      }
      setRenderJob({
        jobId: 'error',
        stage: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Drive-backed 1080p MP4 render could not start. Sync the episode to Drive first.',
        frame: 0,
        totalFrames: 1,
        percent: 0,
        logs: [],
      });
    } finally {
      setIsStartingRender(false);
    }
  };

  const handleStartDriveBackedRender = () => {
    if (!driveConnected) {
      onOpenDriveConnect?.();
      return;
    }
    const episodeSlug = sanitizeEpisodeSlug(
      project.driveSync?.slug || project.storyboard.meta.slug || project.name,
    );
    if (onRequestDriveConfirm) {
      onRequestDriveConfirm({
        title: 'Run Zero-Base64 Drive-Backed 1080p Render?',
        description:
          'The server will pull sprites, sets, and voiceover directly from Google Drive (zero browser upload overhead), render 1080p MP4 + 9:16 Short + <6.0 MB Drive preview, and upload outputs back to Drive.',
        targetPath: `${driveRootFolderName || 'AvEsLuTion_Chibi_Studio'}/episodes/${episodeSlug}/output/`,
        affectedItems: [
          'Pulls sprites/*, sets/*, vo/*, and storyboard.json directly from Drive',
          'Renders 16:9 1080p MP4, 9:16 Short, <6.0 MB Drive preview & 24-frame QA sheet',
          'Archives prior RENDER_RECEIPT.json into 99_Archive/ before uploading new outputs',
        ],
        confirmLabel: 'Render from Drive',
        onConfirm: () => {
          void executeDriveBackedRender();
        },
      });
      return;
    }
    void executeDriveBackedRender();
  };

  const handleStartLocalRender = () => {
    const episodeSlug = sanitizeEpisodeSlug(
      project.driveSync?.slug || project.storyboard.meta.slug || project.name,
    );
    if (autoSyncRenderToDrive && onRequestDriveConfirm) {
      onRequestDriveConfirm({
        title: 'Render & Save Outputs to Google Drive?',
        description:
          'When this local 1080p MP4 render finishes, the Studio will upload or update the rendered videos, subtitles, contact sheet, and QA receipt in your Google Drive studio folder.',
        targetPath: `${driveRootFolderName || 'AvEsLuTion_Chibi_Studio'}/episodes/${episodeSlug}/output/`,
        affectedItems: [
          '16:9 1080p MP4 master & 9:16 Short (resumable upload)',
          '<6.0 MB Drive preview MP4 & 24-frame contact sheet',
          'captions.srt & RENDER_RECEIPT.json',
        ],
        confirmLabel: 'Confirm & Render',
        onConfirm: () => {
          void executeLocalRender(true);
        },
      });
      return;
    }
    void executeLocalRender(false);
  };

  const handleUploadCompletedRenderToDrive = () => {
    if (!renderJob || renderJob.stage !== 'done' || !renderJob.jobId || isUploadingToDrive) return;
    if (!driveConnected) {
      onOpenDriveConnect?.();
      return;
    }
    const episodeSlug = sanitizeEpisodeSlug(
      project.driveSync?.slug || project.storyboard.meta.slug || project.name,
    );
    const runUpload = async () => {
      setIsUploadingToDrive(true);
      try {
        const synced = await uploadRenderJobToDrive(episodeSlug, renderJob.jobId);
        setRenderJob((prev) =>
          prev
            ? {
                ...prev,
                driveUploadStatus: 'synced',
                driveUploadedFiles: synced.uploadedFiles,
                driveUploadMessage: `Uploaded ${Object.keys(synced.uploadedFiles).length} files to Drive episodes/${episodeSlug}/output/.`,
              }
            : prev,
        );
      } catch (err) {
        if (isDriveAuthExpiredError(err)) {
          onDriveAuthExpired?.();
        }
        setRenderJob((prev) =>
          prev
            ? {
                ...prev,
                driveUploadStatus: 'error',
                driveUploadMessage:
                  err instanceof Error ? err.message : 'Google Drive upload failed.',
              }
            : prev,
        );
      } finally {
        setIsUploadingToDrive(false);
      }
    };

    if (onRequestDriveConfirm) {
      onRequestDriveConfirm({
        title: 'Upload Finished Render to Google Drive?',
        description:
          'This will upload or overwrite the rendered video files and QA receipt in your Google Drive episode output folder.',
        targetPath: `${driveRootFolderName || 'AvEsLuTion_Chibi_Studio'}/episodes/${episodeSlug}/output/`,
        affectedItems: [
          'Rendered MP4 video(s) & Drive preview',
          '24-frame QA contact sheet & captions.srt',
          'RENDER_RECEIPT.json with SHA-256 checksums',
        ],
        confirmLabel: 'Upload to Drive',
        onConfirm: () => {
          void runUpload();
        },
      });
    } else {
      void runUpload();
    }
  };

  const localMp4Ready = Boolean(
    health?.pythonReady && health?.ffmpegReady && health?.pythonDepsReady && health?.engineScriptsReady,
  );

  const handleBuildWindowsPortablePackage = async () => {
    if (isBuildingWinPkg) return;
    playUiClick('confirm');
    setIsBuildingWinPkg(true);
    setWinPkgError(null);
    try {
      const res = await fetch('/api/export/windows-portable-package/build', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setWinPkgError(data?.error || 'Could not build Windows Portable package.');
      } else {
        setWinPkgStatus(data);
      }
    } catch (err) {
      setWinPkgError(err instanceof Error ? err.message : 'Network error building Windows package.');
    } finally {
      setIsBuildingWinPkg(false);
    }
  };

  const handleBuildMacPortablePackage = async () => {
    if (isBuildingMacPkg) return;
    playUiClick('confirm');
    setIsBuildingMacPkg(true);
    setMacPkgError(null);
    try {
      const res = await fetch('/api/export/macos-portable-package/build', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setMacPkgError(data?.error || 'Could not build macOS Portable package.');
      } else {
        setMacPkgStatus(data);
      }
    } catch (err) {
      setMacPkgError(err instanceof Error ? err.message : 'Network error building macOS package.');
    } finally {
      setIsBuildingMacPkg(false);
    }
  };

  return (
    <section aria-labelledby="step6-heading" className="space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
          Step 9 of 9 · Final Delivery
        </div>
        <h1
          id="step6-heading"
          className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50"
        >
          Export &amp; Render Video
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
          Preview your finished episode on the right, then render a playable video right away or download the complete asset package for CapCut, Premiere, or DaVinci.
        </p>
      </div>

      {/* Compact Pre-Flight Readiness Summary */}
      <div className="studio-card rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-bold text-slate-950 dark:text-slate-50">
            Episode Readiness
          </h2>
          <span className="font-mono text-xs tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
            {passingCount}/{gates.length} Ready · {durationSec.toFixed(1)}s
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-200/75 dark:bg-slate-800/75">
          {gates.map((gate) => (
            <div
              key={gate.id}
              className="px-4 py-3 bg-white dark:bg-[#0F172A] flex items-center justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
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
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {gate.label}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                    {gate.detail}
                  </div>
                </div>
              </div>

              {!gate.passed && (
                <button
                  type="button"
                  data-testid={`preflight-fix-${gate.id}`}
                  title={`Jump directly to ${gate.fixTarget.summary || `Step ${gate.fixTarget.step}`}`}
                  onClick={() => {
                    playUiClick('soft');
                    if (onFixPreFlight) {
                      onFixPreFlight(gate.fixTarget);
                    } else {
                      onJumpToStep(gate.fixTarget.step);
                    }
                  }}
                  className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Fix{gate.fixTarget.summary ? ` · ${gate.fixTarget.summary}` : ''}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Primary Option 1: Open & Free Video Render */}
      <div className="studio-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
              <Film className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold">Option 1 · Free Direct Video Render</span>
            </div>
            <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
              Render Playable Video (16:9 or 9:16)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Render your scenes, animated chibi characters, callouts, karaoke captions, and synced voiceover straight into a downloadable video file — completely open and free to use.
            </p>
          </div>

          {/* Aspect Ratio + Duration Controls */}
          <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0">
            <div
              role="group"
              aria-label="Video render aspect ratio"
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5"
            >
              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  setExportAspect('16:9');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                  exportAspect === '16:9'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                16:9 YouTube
              </button>
              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  setExportAspect('9:16');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                  exportAspect === '9:16'
                    ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                9:16 Short
              </button>
            </div>

            {durationSec > 20 && (
              <div
                role="group"
                aria-label="Render length"
                className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setRenderClipMode('full');
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                    renderClipMode === 'full'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Full ({Math.round(exportAspect === '9:16' ? Math.min(durationSec, project.format.maxShortDur || 59.5) : durationSec)}s)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiClick('soft');
                    setRenderClipMode('test15');
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-[6px] transition-all whitespace-nowrap cursor-pointer ${
                    renderClipMode === 'test15'
                      ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  15s Test
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons Row */}
        <div className="space-y-2">
          <div className="flex flex-col sm:flex-row gap-3">
            {!isBrowserRendering ? (
              <button
                type="button"
                onClick={handleStartBrowserRender}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 shadow-sm shadow-amber-600/20 active:scale-[0.99] transition-all whitespace-nowrap cursor-pointer"
              >
                <PlayCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Render {exportAspect} {renderClipMode === 'test15' ? '15s Test Video' : 'Video Now'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCancelBrowserRender}
                className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-xl bg-rose-600 text-white hover:bg-rose-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                <span>Cancel Video Render</span>
              </button>
            )}

            {driveConnected && project.driveSync?.slug && (
              <button
                type="button"
                data-testid="drive-backed-render-btn"
                disabled={isStartingRender}
                onClick={handleStartDriveBackedRender}
                title="Pull sprites, sets, and voiceover straight from Google Drive on the server (zero base64 payload limit) and upload finished MP4 outputs back to Drive."
                className="sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Cloud className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{isStartingRender ? 'Starting…' : 'Drive 1080p MP4'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={isStartingRender}
              onClick={handleStartLocalRender}
              className="sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-400 dark:hover:border-slate-500 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Terminal className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{isStartingRender ? 'Starting MP4 Render…' : 'Local 1080p MP4'}</span>
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Browser render creates a playable <span className="font-mono">.webm</span> video in real time with zero setup
              {durationSec > 20 ? (
                <> (try <strong>15s Test</strong> for a fast preview)</>
              ) : null}
              . Local 1080p MP4 uses Python + FFmpeg on your machine.
            </p>
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoSyncRenderToDrive}
                onChange={(e) => {
                  const next = e.target.checked;
                  if (next && !driveConnected) {
                    onOpenDriveConnect?.();
                    return;
                  }
                  setAutoSyncRenderToDrive(next);
                }}
                className="rounded border-slate-300 dark:border-slate-700 accent-amber-600 cursor-pointer"
              />
              <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Save Local MP4 to Google Drive</span>
            </label>
          </div>
        </div>

        {/* Live Browser Render Progress / Completed Download */}
        {browserProgress && browserProgress.stage !== 'cancelled' && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/85 dark:bg-slate-950/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                {browserProgress.stage === 'done' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                )}
                {browserProgress.message}
              </span>
              <span className="font-mono tabular-nums font-semibold text-slate-600 dark:text-slate-300">
                {browserProgress.percent}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  browserProgress.stage === 'done' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${browserProgress.percent}%` }}
              />
            </div>

            {browserResult && (
              <div className="pt-1 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {browserResult.filename} · {browserResult.sizeMb} MB · {browserResult.durationSec.toFixed(1)}s
                </span>
                <a
                  href={browserResult.url}
                  download={browserResult.filename}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Download Video
                </a>
              </div>
            )}
          </div>
        )}

        {browserError && (
          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{browserError}</span>
          </div>
        )}

        {/* Local MP4 Render Progress / Outputs */}
        {renderJob && (
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/85 dark:bg-slate-950/70 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                {renderJob.stage === 'error' ? (
                  <XCircle className="w-4 h-4 text-rose-500 shrink-0" aria-hidden="true" />
                ) : renderJob.stage === 'done' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" aria-hidden="true" />
                ) : null}
                {renderJob.message}
              </span>
              <span className="font-mono tabular-nums text-slate-500">{renderJob.percent}%</span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full transition-all ${
                  renderJob.stage === 'error' ? 'bg-rose-500' : 'bg-amber-500'
                }`}
                style={{ width: `${renderJob.percent}%` }}
              />
            </div>

            {renderJob.error && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{renderJob.error}</p>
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download 16:9 1080p MP4
                  </a>
                )}
                {renderJob.shortUrl && (
                  <a
                    href={renderJob.shortUrl}
                    download
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-lg bg-amber-600 text-white hover:bg-amber-700"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download 9:16 Short
                  </a>
                )}
                {renderJob.drivePreviewUrl && (
                  <a
                    href={renderJob.drivePreviewUrl}
                    download
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    Preview ({renderJob.drivePreviewMb ? `${renderJob.drivePreviewMb} MB` : 'MP4'})
                  </a>
                )}
                {renderJob.contactSheetUrl && (
                  <a
                    href={renderJob.contactSheetUrl}
                    download
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    24-Frame Contact Sheet
                  </a>
                )}
                {renderJob.receiptUrl && (
                  <a
                    href={renderJob.receiptUrl}
                    download="RENDER_RECEIPT.json"
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                  >
                    RENDER_RECEIPT.json
                  </a>
                )}
                {renderJob.stage === 'done' && renderJob.driveUploadStatus !== 'synced' && (
                  <button
                    type="button"
                    disabled={isUploadingToDrive}
                    onClick={handleUploadCompletedRenderToDrive}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 cursor-pointer disabled:opacity-60"
                  >
                    <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isUploadingToDrive ? 'Uploading to Drive…' : 'Save Render to Google Drive'}</span>
                  </button>
                )}
              </div>
            )}

            {renderJob.driveUploadMessage && (
              <p
                className={`text-xs ${
                  renderJob.driveUploadStatus === 'error'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {renderJob.driveUploadMessage}
              </p>
            )}
          </div>
        )}

        {/* Quiet Optional Local MP4 Setup Drawer (never a scary warning banner) */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => setShowLocalGuide((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <span>
              {localMp4Ready
                ? 'Local 1080p MP4 engine is ready on this machine (Python + FFmpeg detected)'
                : 'Optional: How to enable full 1080p MP4 + 9:16 Short rendering on your own computer'}
            </span>
            {showLocalGuide ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showLocalGuide && (
            <div className="mt-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
              <p className="leading-relaxed">
                <strong>Render Video Now</strong> above works free right in your browser with zero install. If you want hardware-accelerated 1080p H.264 MP4 + 9:16 Short rendering locally on Windows/macOS, install the free Python libraries once:
              </p>
              <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                <code className="truncate text-slate-800 dark:text-slate-200">{LOCAL_SETUP_CMD}</code>
                <button
                  type="button"
                  onClick={() => copyText('pip-cmd', LOCAL_SETUP_CMD)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 font-sans text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  {copiedKey === 'pip-cmd' ? (
                    <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3 h-3" aria-hidden="true" />
                  )}
                  {copiedKey === 'pip-cmd' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Option 2: Download Complete Episode Package + Step-by-Step Usage Guide */}
      <div className="studio-card rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
            <Archive className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold">Option 2 · Complete Episode Asset Package</span>
          </div>
          <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
            Download Episode Package (.zip)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Downloads every asset you created in one clean folder — ready for CapCut, Premiere Pro, DaVinci Resolve, or YouTube subtitles.
          </p>
        </div>

        {/* Crystal-Clear 3-Step Usage Guide */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="p-3.5 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-900/40 space-y-1">
            <div className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
              01 · Unzip Folder
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Get <span className="font-mono text-slate-800 dark:text-slate-200">sets/</span> (16:9 scenes),{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">sprites/</span> (transparent PNGs),{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">vo/</span> audio, and{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">captions.srt</span>.
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-900/40 space-y-1">
            <div className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
              02 · Drop Into Any Editor
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Import the voiceover + <span className="font-mono text-slate-800 dark:text-slate-200">captions.srt</span> into CapCut, Premiere, or DaVinci for instant synced subtitles.
            </p>
          </div>
          <div className="p-3.5 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-900/40 space-y-1">
            <div className="font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
              03 · Archive or Share
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Includes <span className="font-mono text-slate-800 dark:text-slate-200">episode.manifest.json</span>,{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">storyboard.json</span>, and{' '}
              <span className="font-mono text-slate-800 dark:text-slate-200">README_HOW_TO_USE.txt</span> for closed-loop Drive &amp; headless reuse.
            </p>
          </div>
        </div>

        {/* Download Primary + Individual File Actions */}
        <div className="space-y-3">
          <button
            type="button"
            onClick={handleDownloadZipBundle}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white active:scale-[0.99] transition-all cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Download Episode Package (.zip)</span>
          </button>

          {zipSummary && (
            <div
              data-testid="zip-export-confirmation"
              className="p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 font-mono tabular-nums"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Episode Package ready · downloaded {zipSummary.fileCount} files ({zipSummary.kb} KB)
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadSingleFile('srt')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Captions (.srt)
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSingleFile('story_bible')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              Story Bible
            </button>
            <button
              type="button"
              onClick={() => handleDownloadSingleFile('storyboard')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              Storyboard JSON
            </button>
            <button
              type="button"
              onClick={() => copyText('handoff', buildGeminiWebchatPrompt(project))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 transition-colors cursor-pointer"
            >
              {copiedKey === 'handoff' ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {copiedKey === 'handoff' ? 'Copied Notes' : 'Copy Production Notes'}
            </button>
          </div>
        </div>
      </div>

      {/* Option 3: Standalone Desktop Portable Studio Packages (Windows & macOS .zip) */}
      <div
        data-testid="desktop-portable-packages-card"
        className="studio-card rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-indigo-700 dark:text-indigo-400">
            <Laptop className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold">Option 3 · Run Studio Offline (Windows &amp; macOS)</span>
          </div>
          <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50">
            Desktop Portable Editions (.zip)
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Take the complete Studio anywhere on your PC, Mac, or USB drive — includes standalone <span className="font-mono">server.cjs</span>, pre-built offline UI, both working samples (Cleopatra VII &amp; Sun Wukong), SFX &amp; Comic FX assets, local Python v4.3 engine, and 1-click launchers with zero <span className="font-mono">npm install</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Windows 10/11 Portable Card */}
          <div
            data-testid="windows-offline-package-card"
            className="p-4 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-slate-50">
                    Windows Portable (Win 10/11)
                  </h3>
                </div>
                {winPkgStatus?.ready && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 font-mono text-[10.5px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    {winPkgStatus.sizeMb} MB · {winPkgStatus.fileCount} files
                  </span>
                )}
              </div>

              <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1 leading-relaxed">
                <li>
                  1. Extract <span className="font-mono text-slate-800 dark:text-slate-200">.zip</span> to any folder or USB drive.
                </li>
                <li>
                  2. Double-click <span className="font-mono text-slate-800 dark:text-slate-200">start_chibi_studio.bat</span> (auto-detects local <span className="font-mono">runtime\node\</span> or Node 18+).
                </li>
                <li>
                  3. Optional <span className="font-mono text-slate-800 dark:text-slate-200">setup_mp4_renderer.bat</span> creates a portable <span className="font-mono">.venv</span> for 1080p MP4s.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {winPkgStatus?.ready ? (
                  <a
                    href="/api/export/windows-portable-package"
                    download={winPkgStatus.filename}
                    data-testid="download-windows-offline-btn"
                    onClick={() => playUiClick('confirm')}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-500 dark:text-slate-950 dark:hover:bg-indigo-400 shadow-sm shadow-indigo-600/20 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Download Windows Portable (.zip)</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isBuildingWinPkg || winPkgStatus?.canRebuild === false}
                    data-testid="build-windows-offline-btn"
                    onClick={handleBuildWindowsPortablePackage}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBuildingWinPkg ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isBuildingWinPkg ? 'Building Windows…' : 'Build Windows Portable'}</span>
                  </button>
                )}

                {winPkgStatus?.ready && winPkgStatus.canRebuild && (
                  <button
                    type="button"
                    disabled={isBuildingWinPkg}
                    onClick={handleBuildWindowsPortablePackage}
                    aria-label="Rebuild Windows Portable Package"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBuildingWinPkg ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isBuildingWinPkg ? 'Rebuilding…' : 'Rebuild'}</span>
                  </button>
                )}
              </div>

              {winPkgError && (
                <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{winPkgError}</span>
                </div>
              )}
            </div>
          </div>

          {/* macOS Portable Card (Apple Silicon & Intel) */}
          <div
            data-testid="macos-portable-package-card"
            className="p-4 rounded-xl border border-slate-200/85 dark:border-slate-800/85 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-slate-800 dark:text-slate-200 shrink-0" aria-hidden="true" />
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-slate-50">
                    macOS Portable (Apple Silicon &amp; Intel)
                  </h3>
                </div>
                {macPkgStatus?.ready && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 font-mono text-[10.5px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    {macPkgStatus.sizeMb} MB · {macPkgStatus.fileCount} files
                  </span>
                )}
              </div>

              <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1 leading-relaxed">
                <li>
                  1. Unzip in Finder anywhere on your Mac or USB drive (preserves <span className="font-mono">0755</span> permissions).
                </li>
                <li>
                  2. Double-click <span className="font-mono text-slate-800 dark:text-slate-200">Start_Chibi_Studio.command</span> (auto-detects local <span className="font-mono">runtime/node/</span>, Homebrew, or nvm).
                </li>
                <li>
                  3. Optional <span className="font-mono text-slate-800 dark:text-slate-200">Setup_MP4_Renderer.command</span> sets up Homebrew Cairo/FFmpeg + portable <span className="font-mono">.venv</span>.
                </li>
              </ul>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {macPkgStatus?.ready ? (
                  <a
                    href="/api/export/macos-portable-package"
                    download={macPkgStatus.filename}
                    data-testid="download-macos-portable-btn"
                    onClick={() => playUiClick('confirm')}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white shadow-sm transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Download macOS Portable (.zip)</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={isBuildingMacPkg || macPkgStatus?.canRebuild === false}
                    data-testid="build-macos-portable-btn"
                    onClick={handleBuildMacPortablePackage}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-950 disabled:opacity-50 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBuildingMacPkg ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isBuildingMacPkg ? 'Building macOS…' : 'Build macOS Portable'}</span>
                  </button>
                )}

                {macPkgStatus?.ready && macPkgStatus.canRebuild && (
                  <button
                    type="button"
                    disabled={isBuildingMacPkg}
                    onClick={handleBuildMacPortablePackage}
                    aria-label="Rebuild macOS Portable Package"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-slate-400 dark:hover:border-slate-500 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isBuildingMacPkg ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{isBuildingMacPkg ? 'Rebuilding…' : 'Rebuild'}</span>
                  </button>
                )}
              </div>

              {macPkgError && (
                <div className="p-2.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 text-[11px] text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{macPkgError}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Zero API keys or personal secrets are ever bundled — both portable archives include <span className="font-mono">.env.example</span> only, standalone <span className="font-mono">server.cjs</span>, pre-built offline UI, and OS-specific README guides.
        </p>
      </div>
    </section>
  );
}
