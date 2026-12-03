import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CopyPlus,
  Download,
  Eye,
  ImagePlus,
  Server,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  AlphaCleanConfig,
  AlphaKeyMode,
  ChibiProject,
  SpriteAsset,
  StudioMode,
} from '../types/studio';
import {
  DEFAULT_ALPHA_CONFIG,
  EYE_SAFE_BOX,
  processChromaAndAudit,
} from '../utils/alphaProcessor';
import type { ExpressionVariant } from '../utils/chromaGuard';
import {
  buildSetArtBridgePrompt,
  buildSpriteArtBridgePrompt,
} from '../utils/geminiBridge';
import { playUiClick } from '../utils/sfx';

interface Step3CastQAProps {
  project: ChibiProject;
  studioMode: StudioMode;
  onUpdateSprite: (id: string, patch: Partial<SpriteAsset>) => void;
  onCloneExpression: (baseId: string, variant: ExpressionVariant) => void;
  onUploadSetImage: (setId: string, dataUrl: string) => void;
  onNextStep: () => void;
}

export function Step3CastQA({
  project,
  studioMode,
  onUpdateSprite,
  onCloneExpression,
  onUploadSetImage,
  onNextStep,
}: Step3CastQAProps) {
  const spriteIds = Object.keys(project.sprites);
  const [selectedId, setSelectedId] = useState<string>(spriteIds[0] || 'hercules');
  const [serverStatus, setServerStatus] = useState<string | null>(null);
  const [copiedPromptId, setCopiedPromptId] = useState<string | null>(null);
  const [processingMs, setProcessingMs] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spriteFileRef = useRef<HTMLInputElement | null>(null);

  const activeSprite = project.sprites[selectedId] || project.sprites[spriteIds[0]];
  const activeCharacter = project.storyBible.characters.find(
    (c) => c.id === activeSprite?.id,
  );

  const copyBridgeArtPrompt = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    playUiClick('confirm');
    setCopiedPromptId(id);
    setTimeout(() => setCopiedPromptId((curr) => (curr === id ? null : curr)), 1600);
  };

  useEffect(() => {
    if (!project.sprites[selectedId] && spriteIds.length > 0) {
      setSelectedId(spriteIds[0]);
    }
  }, [project.sprites, selectedId, spriteIds]);

  const runLiveCanvasKeyer = useCallback(
    (sprite: SpriteAsset, nextConfig: AlphaCleanConfig, commitToProject: boolean) => {
      const rawUrl = sprite.rawDataUrl || sprite.cleanDataUrl;
      const canvas = canvasRef.current;
      if (!rawUrl || !canvas) return;

      const img = new Image();
      img.onload = () => {
        const t0 = performance.now();
        const maxDim = 320;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(16, Math.round(img.width * scale));
        const h = Math.max(16, Math.round(img.height * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);

        const { cleaned, audit } = processChromaAndAudit(
          imgData.data,
          w,
          h,
          nextConfig,
        );
        const outImg = new ImageData(new Uint8ClampedArray(cleaned), w, h);
        ctx.putImageData(outImg, 0, 0);

        const cleanDataUrl = canvas.toDataURL('image/png');
        setProcessingMs(Math.max(1, Math.round(performance.now() - t0)));

        if (commitToProject) {
          onUpdateSprite(sprite.id, {
            config: nextConfig,
            cleanDataUrl,
            audit,
          });
        }
      };
      img.src = rawUrl;
    },
    [onUpdateSprite],
  );

  // Render active sprite on canvas whenever selected sprite or rawDataUrl changes
  useEffect(() => {
    if (!activeSprite) return;
    runLiveCanvasKeyer(activeSprite, activeSprite.config || DEFAULT_ALPHA_CONFIG, false);
  }, [activeSprite?.id, activeSprite?.rawDataUrl, runLiveCanvasKeyer]);

  const updateConfig = (patch: Partial<AlphaCleanConfig>) => {
    if (!activeSprite) return;
    const nextConfig: AlphaCleanConfig = {
      ...(activeSprite.config || DEFAULT_ALPHA_CONFIG),
      ...patch,
    };
    onUpdateSprite(activeSprite.id, { config: nextConfig });
    runLiveCanvasKeyer(activeSprite, nextConfig, true);
  };

  const handleSpriteFileDrop = (file: File) => {
    if (!activeSprite) return;
    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (!rawDataUrl) return;
      playUiClick('confirm');
      const updated: SpriteAsset = {
        ...activeSprite,
        rawDataUrl,
        source: 'uploaded',
      };
      onUpdateSprite(activeSprite.id, { rawDataUrl, source: 'uploaded' });
      runLiveCanvasKeyer(updated, updated.config || DEFAULT_ALPHA_CONFIG, true);
    };
    reader.readAsDataURL(file);
  };

  const handleDownloadCleanPng = () => {
    if (!activeSprite?.cleanDataUrl) return;
    playUiClick('confirm');
    const a = document.createElement('a');
    a.href = activeSprite.cleanDataUrl;
    a.download = `${activeSprite.id}_clean_rgba.png`;
    a.click();
  };

  const handleServerAlphaClean = async () => {
    if (!activeSprite?.rawDataUrl) return;
    setServerStatus('Sending sprite to POST /api/chibi/alpha...');
    playUiClick('soft');
    try {
      const res = await fetch('/api/chibi/alpha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: activeSprite.config.mode,
          key: activeSprite.config.mode,
          tol: activeSprite.config.tolerance,
          imageBase64: activeSprite.rawDataUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setServerStatus(data.error || 'Sealed server QA unavailable; browser keyer active.');
      } else {
        onUpdateSprite(activeSprite.id, {
          cleanDataUrl: data.cleanPngBase64,
          audit: data.audit,
        });
        setServerStatus('Cleaned & audited via Sealed Studio Alpha QA Engine.');
        playUiClick('confirm');
      }
    } catch (err) {
      setServerStatus(err instanceof Error ? err.message : 'Request failed.');
    }
  };

  const passCount = Object.values(project.sprites).filter((s) => s.audit.passed).length;
  const totalCount = Object.values(project.sprites).length;

  return (
    <section aria-labelledby="step3-heading" className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step3-heading"
            className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50"
          >
            3. Cast Chroma Keyer & Alpha QA
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Key Chroma Green/Magenta sprites over a dark checkerboard, inspect 3px rim spill, and clone zero-drift expressions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Continue to Voice Sync
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Cast Roster Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            Cast Sprites ({passCount}/{totalCount} Rim-Calibrated PASS)
          </span>
          <span className="font-mono tabular-nums">Keyer latency: {processingMs} ms</span>
        </div>

        <div className="flex flex-wrap gap-2">
          {spriteIds.map((id) => {
            const sp = project.sprites[id];
            const isSel = id === activeSprite?.id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  setSelectedId(id);
                }}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isSel
                    ? 'border-amber-600 dark:border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-semibold'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span>{sp.id}</span>
                <span
                  className={`font-mono text-[10px] font-bold ${
                    sp.audit.passed
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {sp.audit.status}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Dark Checkerboard Canvas + Per-Sprite Sliders */}
      {activeSprite && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
          {/* Left: Dark Checkerboard QA Canvas + Dropzone */}
          <div className="xl:col-span-6 space-y-3">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file) handleSpriteFileDrop(file);
              }}
              className="relative aspect-square w-full max-w-[340px] mx-auto rounded-xl overflow-hidden border border-slate-700 alpha-checkerboard flex items-center justify-center"
            >
              <canvas
                ref={canvasRef}
                data-testid="alpha-qa-canvas"
                className="w-full h-full object-contain"
              />

              {/* Toggleable Eye-Zone Safe Box Overlay (0.18–0.82 X, 0.20–0.56 Y) */}
              {activeSprite.config.showEyeSafeBox && (
                <div
                  aria-label="Eye-Zone Safe Box overlay"
                  className="absolute pointer-events-none border-2 border-dashed border-cyan-300/90 bg-cyan-400/10"
                  style={{
                    left: `${EYE_SAFE_BOX.xMin * 100}%`,
                    width: `${(EYE_SAFE_BOX.xMax - EYE_SAFE_BOX.xMin) * 100}%`,
                    top: `${EYE_SAFE_BOX.yMin * 100}%`,
                    height: `${(EYE_SAFE_BOX.yMax - EYE_SAFE_BOX.yMin) * 100}%`,
                  }}
                >
                  <span className="absolute -top-4 left-0 text-[10px] font-mono font-semibold text-cyan-200 bg-slate-950/80 px-1 rounded-xs whitespace-nowrap">
                    Eye-Zone Safe (0.18–0.82 X · 0.20–0.56 Y)
                  </span>
                </div>
              )}

              {/* Live Rim QA Status Stamp */}
              <div
                data-testid="alpha-qa-status"
                className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-mono font-bold shadow ${
                  activeSprite.audit.passed
                    ? 'bg-emerald-600 text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {activeSprite.audit.passed ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {activeSprite.audit.status}
              </div>
            </div>

            {/* Live Rim Spill & Halo Metrics */}
            <div className="grid grid-cols-3 gap-2 text-center p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">3px Rim Spill</div>
                <div className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeSprite.audit.rimSpillPixels} px ({activeSprite.audit.rimSpillPct}%)
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">White Halo</div>
                <div className="font-mono text-xs font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeSprite.audit.whiteHaloPct}%
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Key Detected</div>
                <div className="font-mono text-xs font-bold uppercase text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeSprite.audit.keyDetected}
                </div>
              </div>
            </div>

            {/* Upload / Gemini Art Prompt / Download / Server Alpha Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {activeCharacter && (
                <button
                  type="button"
                  onClick={() =>
                    copyBridgeArtPrompt(
                      `sprite-${activeCharacter.id}`,
                      buildSpriteArtBridgePrompt(activeCharacter),
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 cursor-pointer"
                >
                  {copiedPromptId === `sprite-${activeCharacter.id}` ? (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {copiedPromptId === `sprite-${activeCharacter.id}`
                    ? 'Copied Art Prompt'
                    : 'Copy Gemini Art Prompt'}
                </button>
              )}

              <button
                type="button"
                onClick={() => spriteFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Drop / Replace Sprite
              </button>
              <input
                ref={spriteFileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleSpriteFileDrop(file);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={handleDownloadCleanPng}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                RGBA PNG
              </button>

              {studioMode === 'advanced' && (
                <button
                  type="button"
                  onClick={handleServerAlphaClean}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" aria-hidden="true" />
                  Run Sealed QA
                </button>
              )}
            </div>

            {serverStatus && (
              <p className="text-[11px] text-slate-600 dark:text-slate-400">{serverStatus}</p>
            )}
          </div>

          {/* Right: Per-Sprite Engineering Controls & Zero-Drift Expression Cloner */}
          <div className="xl:col-span-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                {activeSprite.label} Controls
              </h2>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeSprite.config.showEyeSafeBox}
                  onChange={(e) => updateConfig({ showEyeSafeBox: e.target.checked })}
                  className="rounded accent-amber-600"
                />
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                Eye-Zone Safe Box
              </label>
            </div>

            {/* Key Mode Segmented Selector */}
            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Key Mode
              </span>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {(['auto', 'green', 'magenta', 'white_smart'] as AlphaKeyMode[]).map(
                  (mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        updateConfig({ mode });
                      }}
                      className={`py-1.5 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                        activeSprite.config.mode === mode
                          ? 'bg-white dark:bg-slate-800 text-amber-700 dark:text-amber-400 font-semibold shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {mode}
                    </button>
                  ),
                )}
              </div>
            </div>

            {/* Chroma Sliders */}
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="alpha-tol" className="text-slate-700 dark:text-slate-300">
                    Chroma Tolerance
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {activeSprite.config.tolerance}
                  </span>
                </div>
                <input
                  id="alpha-tol"
                  type="range"
                  min={10}
                  max={50}
                  step={1}
                  value={activeSprite.config.tolerance}
                  onChange={(e) => updateConfig({ tolerance: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="alpha-erosion" className="text-slate-700 dark:text-slate-300">
                      Edge Erosion
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeSprite.config.erosion} px
                    </span>
                  </div>
                  <input
                    id="alpha-erosion"
                    type="range"
                    min={0}
                    max={3}
                    step={1}
                    value={activeSprite.config.erosion}
                    onChange={(e) => updateConfig({ erosion: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="alpha-feather" className="text-slate-700 dark:text-slate-300">
                      Edge Feather
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeSprite.config.feather} px
                    </span>
                  </div>
                  <input
                    id="alpha-feather"
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={activeSprite.config.feather}
                    onChange={(e) => updateConfig({ feather: Number(e.target.value) })}
                    className="w-full"
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <label htmlFor="alpha-despill" className="text-slate-700 dark:text-slate-300">
                    Rim Despill Strength
                  </label>
                  <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {Math.round(activeSprite.config.despill * 100)}%
                  </span>
                </div>
                <input
                  id="alpha-despill"
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={activeSprite.config.despill}
                  onChange={(e) => updateConfig({ despill: Number(e.target.value) })}
                  className="w-full"
                />
              </div>

              {studioMode === 'advanced' && (
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="alpha-pocket" className="text-slate-700 dark:text-slate-300">
                      Trapped-Pocket Threshold (protects Eye-Zone below)
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeSprite.config.pocketThreshold} px
                    </span>
                  </div>
                  <input
                    id="alpha-pocket"
                    type="range"
                    min={1200}
                    max={6000}
                    step={100}
                    value={activeSprite.config.pocketThreshold}
                    onChange={(e) =>
                      updateConfig({ pocketThreshold: Number(e.target.value) })
                    }
                    className="w-full"
                  />
                </div>
              )}
            </div>

            {/* 1-Click Zero-Drift Expression Cloner */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <CopyPlus className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Zero-Drift Expression Cloner
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Clones <span className="font-mono">{activeSprite.id}</span> attire & headgear while generating locked expression variants.
              </p>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'rage', label: 'Clone _rage (Fury)' },
                    { id: 'shocked', label: 'Clone _shocked (Wide Eyes)' },
                    { id: 'sage', label: 'Clone _sage (Wisdom)' },
                  ] as Array<{ id: ExpressionVariant; label: string }>
                ).map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onCloneExpression(activeSprite.id, variant.id);
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:border-amber-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {variant.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 16:9 Sets Gallery & Uploader */}
      <div className="space-y-2.5">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          16:9 Documentary Sets ({Object.keys(project.sets).length} sets)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {Object.values(project.sets).map((setItem) => (
            <div
              key={setItem.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 overflow-hidden"
            >
              <div className="aspect-video bg-slate-900 relative overflow-hidden">
                {setItem.dataUrl ? (
                  <img
                    src={setItem.dataUrl}
                    alt={setItem.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                    No backdrop
                  </div>
                )}
              </div>
              <div className="p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {setItem.name}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {setItem.id} · {setItem.lighting}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {project.storyBible.locations.find((l) => l.id === setItem.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        const loc = project.storyBible.locations.find(
                          (l) => l.id === setItem.id,
                        );
                        if (loc) {
                          copyBridgeArtPrompt(`set-${loc.id}`, buildSetArtBridgePrompt(loc));
                        }
                      }}
                      title="Copy Gemini App 16:9 Art Prompt"
                      aria-label={`Copy Gemini Art Prompt for ${setItem.name}`}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      {copiedPromptId === `set-${setItem.id}` ? (
                        <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                      Prompt
                    </button>
                  )}
                  <label className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                    <ImagePlus className="w-3 h-3" aria-hidden="true" />
                    Replace
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (reader.result) {
                            playUiClick('confirm');
                            onUploadSetImage(setItem.id, String(reader.result));
                          }
                        };
                        reader.readAsDataURL(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
