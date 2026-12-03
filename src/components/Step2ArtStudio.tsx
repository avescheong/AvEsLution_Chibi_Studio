import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Sliders,
  Sparkles,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AlphaAuditResult,
  AlphaCleanConfig,
  AlphaKeyMode,
  ChibiProject,
  SpriteAsset,
  StudioMode,
} from '../types/studio';
import { processChromaAndAudit } from '../utils/alphaProcessor';
import { analyzeSmartChroma, type ExpressionVariant } from '../utils/chromaGuard';
import {
  buildBulkBackgroundScenesPrompt,
  buildBulkCastArtPrompt,
  buildGeminiLaunchUrl,
  buildSetArtBridgePrompt,
  buildSpriteArtBridgePrompt,
  computeBulkGridSpec,
} from '../utils/geminiBridge';
import { sliceImageDataUrlWithGrid } from '../utils/gridSlicer';
import { playUiClick } from '../utils/sfx';

async function keyImageDataUrlInBrowser(
  rawDataUrl: string,
  config: AlphaCleanConfig,
): Promise<{ cleanDataUrl: string; audit: AlphaAuditResult }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(16, Math.round((img.width || 256) * scale));
      const h = Math.max(16, Math.round((img.height || 256) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const { cleaned, audit } = processChromaAndAudit(imageData.data, w, h, config);
      const outData = new ImageData(new Uint8ClampedArray(cleaned), w, h);
      ctx.putImageData(outData, 0, 0);
      resolve({ cleanDataUrl: canvas.toDataURL('image/png'), audit });
    };
    img.onerror = () => reject(new Error('Could not decode image.'));
    img.src = rawDataUrl;
  });
}

function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

interface Step2ArtStudioProps {
  section?: 'scenes' | 'cast';
  project: ChibiProject;
  studioMode: StudioMode;
  onUpdateSprite: (id: string, patch: Partial<SpriteAsset>) => void;
  onCloneExpression: (baseId: string, variant: ExpressionVariant) => void;
  onUploadSetImage: (setId: string, dataUrl: string) => void;
  onNextStep: () => void;
}

const EXPRESSION_PRESETS: Array<{ id: ExpressionVariant; label: string }> = [
  { id: 'rage', label: 'Battle Fury' },
  { id: 'shocked', label: 'Shocked' },
  { id: 'sage', label: 'Sage' },
  { id: 'heroic', label: 'Heroic' },
  { id: 'laughing', label: 'Laughing' },
  { id: 'sad', label: 'Defeated' },
  { id: 'sneaky', label: 'Sneaky' },
  { id: 'pointing', label: 'Pointing' },
];

export function Step2ArtStudio({
  section = 'scenes',
  project,
  studioMode,
  onUpdateSprite,
  onCloneExpression,
  onUploadSetImage,
  onNextStep,
}: Step2ArtStudioProps) {
  const spriteList = useMemo(() => Object.values(project.sprites), [project.sprites]);
  const setList = useMemo(() => Object.values(project.sets), [project.sets]);

  // Dedicated page mode: 'scenes' (Step 2) or 'cast' (Step 3)
  const activeTab = section;
  const [selectedId, setSelectedId] = useState<string>(
    section === 'cast' ? spriteList[0]?.id || '' : setList[0]?.id || '',
  );
  const [fineTuneId, setFineTuneId] = useState<string | null>(
    studioMode === 'advanced' && section === 'cast' ? spriteList[0]?.id || null : null,
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showEyeZone, setShowEyeZone] = useState(true);
  const [castGroupFilter, setCastGroupFilter] = useState<string>('all');
  const [isProcessing, setIsProcessing] = useState<string | null>(null);
  const [lastSheet, setLastSheet] = useState<{
    targetType: 'cast' | 'scenes';
    dataUrl: string;
    activeSplit: string;
    panelCount: number;
  } | null>(null);

  const singleFileInputRef = useRef<HTMLInputElement | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<{ type: 'cast' | 'scenes'; id: string } | null>(null);

  useEffect(() => {
    if (activeTab === 'cast') {
      if (!project.sprites[selectedId] && spriteList[0]) {
        setSelectedId(spriteList[0].id);
      }
    } else if (!project.sets[selectedId] && setList[0]) {
      setSelectedId(setList[0].id);
    }
  }, [activeTab, selectedId, project.sprites, project.sets, spriteList, setList]);

  const activeFineTuneSprite: SpriteAsset | undefined = fineTuneId
    ? project.sprites[fineTuneId]
    : undefined;

  const bulkScenesPrompt = useMemo(
    () => buildBulkBackgroundScenesPrompt(project.storyBible),
    [project.storyBible],
  );
  const bulkCastPrompt = useMemo(
    () => buildBulkCastArtPrompt(project.storyBible),
    [project.storyBible],
  );

  const applyDataUrlToSlot = useCallback(
    async (targetType: 'cast' | 'scenes', targetId: string, rawDataUrl: string) => {
      if (!rawDataUrl) return;
      if (targetType === 'scenes') {
        onUploadSetImage(targetId, rawDataUrl);
        return;
      }

      const sprite = project.sprites[targetId];
      if (!sprite) return;
      setIsProcessing(targetId);
      try {
        const { cleanDataUrl, audit } = await keyImageDataUrlInBrowser(rawDataUrl, sprite.config);
        onUpdateSprite(targetId, {
          rawDataUrl,
          cleanDataUrl,
          audit,
          source: 'uploaded',
        });
      } finally {
        setIsProcessing(null);
      }
    },
    [onUpdateSprite, onUploadSetImage, project.sprites],
  );

  // Slices a single Gemini contact-sheet image (auto-detecting white/black gutters or applying manual cols×rows)
  const applyContactSheet = useCallback(
    async (
      targetType: 'cast' | 'scenes',
      sheetDataUrl: string,
      splitMode: 'auto' | { cols: number; rows: number } = 'auto',
      fallbackSlotId?: string,
    ) => {
      setIsProcessing('bulk-sheet');
      try {
        const outputMime = targetType === 'cast' ? 'image/png' : 'image/jpeg';
        const { detected, panels } = await sliceImageDataUrlWithGrid(
          sheetDataUrl,
          splitMode,
          outputMime,
        );

        const slots =
          targetType === 'scenes'
            ? setList.map((s) => ({ id: s.id, name: s.name }))
            : spriteList.map((s) => ({ id: s.id, name: s.label }));

        if (panels.length <= 1) {
          const singleSlotId = fallbackSlotId || slots[0]?.id;
          if (singleSlotId && panels[0]) {
            await applyDataUrlToSlot(targetType, singleSlotId, panels[0].dataUrl);
          }
          setLastSheet({
            targetType,
            dataUrl: sheetDataUrl,
            activeSplit: '1×1',
            panelCount: 1,
          });
          setStatusMsg(
            `Loaded 1 ${targetType === 'scenes' ? 'scene' : 'character'} image. If Gemini generated a borderless grid, click 2×2, 3×2, or 3×3 below to auto-split it.`,
          );
          playUiClick('confirm');
          return;
        }

        const countToApply = Math.min(panels.length, slots.length);
        for (let i = 0; i < countToApply; i++) {
          await applyDataUrlToSlot(targetType, slots[i].id, panels[i].dataUrl);
        }

        const splitLabel = `${detected.cols}×${detected.rows}`;
        setLastSheet({
          targetType,
          dataUrl: sheetDataUrl,
          activeSplit: splitMode === 'auto' ? `Auto (${splitLabel})` : splitLabel,
          panelCount: countToApply,
        });
        setStatusMsg(
          targetType === 'scenes'
            ? `Auto-sliced ${splitLabel} Gemini contact sheet into ${countToApply} borderless 16:9 background scenes!`
            : `Auto-sliced ${splitLabel} Gemini contact sheet & chroma-cleaned ${countToApply} chibi characters!`,
        );
        playUiClick('confirm');
      } catch {
        setStatusMsg('Could not decode or slice that image.');
      } finally {
        setIsProcessing(null);
      }
    },
    [applyDataUrlToSlot, setList, spriteList],
  );

  const ingestSingleImage = useCallback(
    async (
      targetType: 'cast' | 'scenes',
      targetId: string,
      file: File | Blob,
      allowAutoSheet = false,
    ) => {
      const rawDataUrl = await readFileAsDataUrl(file);
      if (!rawDataUrl) return;

      // If pasted via Ctrl+V, automatically detect multi-panel Gemini sheets!
      if (allowAutoSheet) {
        try {
          const previewSlice = await sliceImageDataUrlWithGrid(
            rawDataUrl,
            'auto',
            targetType === 'cast' ? 'image/png' : 'image/jpeg',
          );
          if (previewSlice.detected.isGrid && previewSlice.panels.length >= 2) {
            await applyContactSheet(targetType, rawDataUrl, 'auto', targetId);
            return;
          }
        } catch {
          // Fall back to single slot load
        }
      }

      if (targetType === 'scenes') {
        onUploadSetImage(targetId, rawDataUrl);
        setStatusMsg(`Loaded 16:9 scene "${project.sets[targetId]?.name || targetId}".`);
        playUiClick('confirm');
        return;
      }

      const sprite = project.sprites[targetId];
      if (!sprite) return;
      setIsProcessing(targetId);
      try {
        const { cleanDataUrl, audit } = await keyImageDataUrlInBrowser(rawDataUrl, sprite.config);
        onUpdateSprite(targetId, {
          rawDataUrl,
          cleanDataUrl,
          audit,
          source: 'uploaded',
        });
        setStatusMsg(
          `Auto-cleaned "${sprite.label}" (${audit.keyDetected.toUpperCase()} screen removed).`,
        );
        playUiClick('confirm');
      } catch {
        setStatusMsg(`Could not decode image for ${sprite.label}.`);
      } finally {
        setIsProcessing(null);
      }
    },
    [applyContactSheet, onUpdateSprite, onUploadSetImage, project.sets, project.sprites],
  );

  // Bulk Upload Handler: auto-slices a single Gemini contact sheet OR loads multiple individual files!
  const ingestBulkFiles = useCallback(
    async (targetType: 'cast' | 'scenes', files: FileList | File[]) => {
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      // Single uploaded image in Bulk Upload -> run automatic Contact-Sheet Grid Detector & Slicer!
      if (imageFiles.length === 1) {
        const sheetDataUrl = await readFileAsDataUrl(imageFiles[0]);
        if (sheetDataUrl) {
          await applyContactSheet(targetType, sheetDataUrl, 'auto', selectedId);
        }
        return;
      }

      setLastSheet(null);
      const slots =
        targetType === 'scenes'
          ? setList.map((s) => ({ id: s.id, name: s.name }))
          : spriteList.map((s) => ({ id: s.id, name: s.label }));
      const usedSlotIds = new Set<string>();
      let loadedCount = 0;

      for (const file of imageFiles) {
        const cleanFileName = file.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        let match = slots.find(
          (slot) =>
            !usedSlotIds.has(slot.id) &&
            (cleanFileName.includes(slot.id.toLowerCase()) ||
              cleanFileName.includes(slot.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'))),
        );
        if (!match) {
          match = slots.find((slot) => !usedSlotIds.has(slot.id));
        }
        if (!match) break;

        usedSlotIds.add(match.id);
        await ingestSingleImage(targetType, match.id, file);
        loadedCount++;
      }

      if (loadedCount > 0) {
        setStatusMsg(
          targetType === 'scenes'
            ? `Bulk loaded ${loadedCount} background scene${loadedCount > 1 ? 's' : ''} into your 16:9 stages!`
            : `Bulk loaded & auto-keyed ${loadedCount} character sprite${loadedCount > 1 ? 's' : ''}!`,
        );
        playUiClick('confirm');
      }
    },
    [applyContactSheet, ingestSingleImage, selectedId, setList, spriteList],
  );

  // Global Ctrl+V / Cmd+V instant image paste (auto-slices Gemini sheets too!)
  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items || !selectedId) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            ingestSingleImage(activeTab, selectedId, blob, true);
          }
          break;
        }
      }
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [activeTab, selectedId, ingestSingleImage]);

  const handleUpdateKeyerConfig = async (
    sprite: SpriteAsset,
    patch: Partial<SpriteAsset['config']>,
  ) => {
    const nextConfig = { ...sprite.config, ...patch };
    onUpdateSprite(sprite.id, { config: nextConfig });
    if (!sprite.rawDataUrl) return;
    setIsProcessing(sprite.id);
    try {
      const { cleanDataUrl, audit } = await keyImageDataUrlInBrowser(
        sprite.rawDataUrl,
        nextConfig,
      );
      onUpdateSprite(sprite.id, { config: nextConfig, cleanDataUrl, audit });
    } finally {
      setIsProcessing(null);
    }
  };

  const copyPrompt = (key: string, prompt: string, msg: string) => {
    navigator.clipboard?.writeText(prompt).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setStatusMsg(msg);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2400);
  };

  const activeBulkPrompt = activeTab === 'scenes' ? bulkScenesPrompt : bulkCastPrompt;
  const activeCount = activeTab === 'scenes' ? setList.length : spriteList.length;
  const activeGridSpec = computeBulkGridSpec(activeCount);
  const customSceneCount = setList.filter((s) => s.source === 'uploaded').length;
  const customSpriteCount = spriteList.filter((s) => s.source === 'uploaded').length;

  return (
    <section aria-labelledby="step2-heading" className="space-y-6">
      {/* Hidden Single & Bulk File Inputs */}
      <input
        ref={singleFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const target = uploadTargetRef.current;
          if (file && target) ingestSingleImage(target.type, target.id, file);
          e.target.value = '';
        }}
      />
      <input
        ref={bulkFileInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            ingestBulkFiles(activeTab, e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Calm Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1
            id="step2-heading"
            className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance"
          >
            {activeTab === 'scenes' ? '3. Background Scenes' : '4. Cast Characters'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {activeTab === 'scenes' ? (
              <>
                Render all 16:9 background scenes in bulk with Gemini—then bulk upload or press{' '}
                <kbd className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                  Ctrl+V
                </kbd>{' '}
                on any card.
              </>
            ) : (
              <>
                Render all chibi characters on a uniform chroma sheet in Gemini—then bulk upload to
                auto-slice and remove backgrounds, or press{' '}
                <kbd className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                  Ctrl+V
                </kbd>{' '}
                on any card.
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            playUiClick('step');
            onNextStep();
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {activeTab === 'scenes' ? 'Next: Cast Characters' : 'Next: Voice & Story'}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* CLEAN 2-BUTTON BULK GEMINI BRIDGE DOCK */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverId('bulk-zone');
        }}
        onDragLeave={() => setDragOverId(null)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOverId(null);
          if (e.dataTransfer.files?.length) {
            ingestBulkFiles(activeTab, e.dataTransfer.files);
          }
        }}
        className={`p-5 sm:p-6 rounded-xl border transition-colors bg-white dark:bg-slate-900/70 space-y-4 ${
          dragOverId === 'bulk-zone'
            ? 'border-amber-500 bg-amber-50/40 dark:bg-amber-500/10'
            : 'border-slate-200 dark:border-slate-800'
        }`}
      >
        {/* Dedicated Section Counter Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-50">
            {activeTab === 'scenes' ? (
              <>
                <ImageIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  16:9 Background Scenes ({setList.length})
                </span>
              </>
            ) : (
              <>
                <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  Chibi Cast Characters ({spriteList.length})
                </span>
              </>
            )}
          </div>

          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {activeTab === 'scenes'
              ? `${customSceneCount}/${setList.length} scenes uploaded`
              : `${customSpriteCount}/${spriteList.length} characters uploaded`}
          </span>
        </div>

        {/* THE 2 MAIN BULK BUTTONS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={buildGeminiLaunchUrl(activeBulkPrompt)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              copyPrompt(
                `bulk-${activeTab}`,
                activeBulkPrompt,
                activeTab === 'scenes'
                  ? `Copied ${activeGridSpec.label} Background Scenes Sheet prompt (${setList.length} scenes) & opened Gemini! Upload Gemini's single sheet image with Button 2 to auto-slice.`
                  : `Copied ${activeGridSpec.label} Uniform-Chroma Cast Sheet prompt (${spriteList.length} characters) & opened Gemini! Upload Gemini's single sheet image with Button 2 to auto-slice & clean.`,
              )
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center cursor-pointer"
          >
            {copiedKey === `bulk-${activeTab}` ? (
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              {copiedKey === `bulk-${activeTab}`
                ? 'Grid Sheet Prompt Copied · Opening Gemini'
                : activeTab === 'scenes'
                  ? `1. Copy ${activeGridSpec.label} Scenes Sheet & Open Gemini`
                  : `1. Copy ${activeGridSpec.label} Cast Sheet & Open Gemini`}
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
          </a>

          <button
            type="button"
            onClick={() => {
              playUiClick('soft');
              bulkFileInputRef.current?.click();
            }}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="truncate">
              {isProcessing === 'bulk-sheet'
                ? 'Auto-Slicing Gemini Sheet…'
                : activeTab === 'scenes'
                  ? '2. Upload Gemini Sheet (Auto-Splits)'
                  : '2. Upload Gemini Sheet (Auto-Splits & Keys)'}
            </span>
          </button>
        </div>

        {/* Compact Re-Split Adjuster Strip (only appears after uploading a single Gemini sheet) */}
        {lastSheet && lastSheet.targetType === activeTab && (
          <div
            data-testid="sheet-split-bar"
            className="px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="text-slate-600 dark:text-slate-300">
              Sheet split:{' '}
              <strong className="text-slate-900 dark:text-slate-100">
                {lastSheet.activeSplit}
              </strong>{' '}
              ({lastSheet.panelCount} panel{lastSheet.panelCount === 1 ? '' : 's'})
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { label: 'Auto', mode: 'auto' as const },
                  { label: '2×2', mode: { cols: 2, rows: 2 } },
                  { label: '3×2', mode: { cols: 3, rows: 2 } },
                  { label: '3×3', mode: { cols: 3, rows: 3 } },
                  { label: '1×1', mode: { cols: 1, rows: 1 } },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => applyContactSheet(lastSheet.targetType, lastSheet.dataUrl, opt.mode)}
                  className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 font-mono text-[11px] cursor-pointer"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {statusMsg && (
          <div className="px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>{statusMsg}</span>
            <button
              type="button"
              onClick={() => setStatusMsg(null)}
              aria-label="Dismiss notice"
              className="text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 16:9 BACKGROUND SCENES GALLERY */}
      {activeTab === 'scenes' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {setList.map((setAsset, idx) => {
            const loc = project.storyBible.locations.find((l) => l.id === setAsset.id);
            const isSelected = selectedId === setAsset.id;
            const isDrag = dragOverId === setAsset.id;
            const singlePrompt = loc
              ? buildSetArtBridgePrompt(loc)
              : `Generate a wide 16:9 animated storybook background scene of ${setAsset.name} with zero characters.`;

            return (
              <div
                key={setAsset.id}
                onClick={() => setSelectedId(setAsset.id)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverId(setAsset.id);
                }}
                onDragLeave={() => setDragOverId(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverId(null);
                  setSelectedId(setAsset.id);
                  const file = e.dataTransfer.files?.[0];
                  if (file) ingestSingleImage('scenes', setAsset.id, file);
                }}
                className={`p-3.5 rounded-xl border transition-colors bg-white dark:bg-slate-900/60 space-y-2.5 ${
                  isDrag
                    ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
                    : isSelected
                      ? 'border-amber-500/80 dark:border-amber-400/70'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <img
                    src={setAsset.dataUrl}
                    alt={setAsset.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                      <span className="font-mono text-xs text-slate-400 mr-1.5">#{idx + 1}</span>
                      {setAsset.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
                      <span>{setAsset.lighting === 'night' ? 'Twilight' : 'Daylight'}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isSelected ? 'Press Ctrl+V or drop image' : 'Click to paste (Ctrl+V)'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={buildGeminiLaunchUrl(singlePrompt)}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Copy single scene prompt & open Gemini"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(setAsset.id);
                        copyPrompt(
                          setAsset.id,
                          singlePrompt,
                          `Copied single scene "${setAsset.name}" prompt & opened Gemini!`,
                        );
                      }}
                      className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                    >
                      {copiedKey === setAsset.id ? 'Copied' : '1-Scene'}
                    </a>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        uploadTargetRef.current = { type: 'scenes', id: setAsset.id };
                        setSelectedId(setAsset.id);
                        singleFileInputRef.current?.click();
                      }}
                      className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                    >
                      Replace
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CAST CHARACTERS GALLERY */}
      {activeTab === 'cast' && (() => {
        const groupMap = new Map<string, number>();
        for (const sp of spriteList) {
          const ch = project.storyBible.characters.find((c) => c.id === sp.id);
          const group =
            ch?.base_character ||
            (ch?.name || sp.label).replace(/\s*\([^)]*\)\s*$/, '').trim();
          groupMap.set(group, (groupMap.get(group) || 0) + 1);
        }
        const groups = Array.from(groupMap.entries());
        const filteredSprites =
          castGroupFilter === 'all'
            ? spriteList
            : spriteList.filter((sp) => {
                const ch = project.storyBible.characters.find((c) => c.id === sp.id);
                const group =
                  ch?.base_character ||
                  (ch?.name || sp.label).replace(/\s*\([^)]*\)\s*$/, '').trim();
                return group === castGroupFilter;
              });
        const selectedSprite = project.sprites[selectedId] || spriteList[0];

        return (
          <div className="space-y-4">
            {/* Base Character Filter Strip + Quick Expression Cloner */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 space-y-3">
              {spriteList.length > 4 && groups.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCastGroupFilter('all')}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                      castGroupFilter === 'all'
                        ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All Cast ({spriteList.length})
                  </button>
                  {groups.map(([gName, count]) => (
                    <button
                      key={gName}
                      type="button"
                      onClick={() => setCastGroupFilter(gName)}
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                        castGroupFilter === gName
                          ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {gName} ({count})
                    </button>
                  ))}
                </div>
              )}

              {selectedSprite && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mr-1">
                    Add Pose/Emotion for {selectedSprite.label}:
                  </span>
                  {EXPRESSION_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        playUiClick('confirm');
                        onCloneExpression(selectedSprite.id, preset.id);
                      }}
                      className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                    >
                      + {preset.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredSprites.map((sprite) => {
                const bibleChar =
                  project.storyBible.characters.find((c) => c.id === sprite.id) ||
                  project.storyBible.characters[0];
                const chroma = bibleChar ? analyzeSmartChroma(bibleChar) : null;
                const isSelected = selectedId === sprite.id;
                const isDrag = dragOverId === sprite.id;
                const busy = isProcessing === sprite.id;
                const singlePrompt = bibleChar
                  ? buildSpriteArtBridgePrompt({ ...bibleChar, name: sprite.label })
                  : `Generate a 1:1 2D cute chibi character of ${sprite.label} on #00FF00 green backdrop.`;

                return (
                  <div
                    key={sprite.id}
                    onClick={() => setSelectedId(sprite.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverId(sprite.id);
                    }}
                    onDragLeave={() => setDragOverId(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOverId(null);
                      setSelectedId(sprite.id);
                      const file = e.dataTransfer.files?.[0];
                      if (file) ingestSingleImage('cast', sprite.id, file);
                    }}
                    className={`p-3.5 rounded-xl border transition-colors bg-white dark:bg-slate-900/60 flex items-center gap-3.5 ${
                      isDrag
                        ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
                        : isSelected
                          ? 'border-amber-500/80 dark:border-amber-400/70'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="relative w-20 h-20 rounded-lg overflow-hidden checkerboard-dark border border-slate-200 dark:border-slate-800 shrink-0">
                      <img
                        src={sprite.cleanDataUrl || sprite.rawDataUrl}
                        alt={sprite.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain p-1"
                      />
                      {busy && (
                        <div className="absolute inset-0 bg-slate-950/70 text-[10px] font-semibold text-amber-300 flex items-center justify-center">
                          Cleaning…
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                          {sprite.label}
                        </h2>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            playUiClick('soft');
                            setFineTuneId(fineTuneId === sprite.id ? null : sprite.id);
                            setSelectedId(sprite.id);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 shrink-0 cursor-pointer"
                        >
                          <Sliders className="w-3 h-3" aria-hidden="true" />
                          Fine-Tune
                        </button>
                      </div>

                      <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <span
                          className={
                            chroma?.effective === 'magenta'
                              ? 'text-fuchsia-600 dark:text-fuchsia-400 font-medium'
                              : 'text-emerald-600 dark:text-emerald-400 font-medium'
                          }
                        >
                          {chroma?.effective === 'magenta' ? 'Magenta' : 'Green'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          {sprite.source === 'uploaded' ? 'Custom' : 'Ready'}
                        </span>
                      </div>

                      {(bibleChar?.emotion || bibleChar?.expression || bibleChar?.action_pose) && (
                        <div className="flex flex-wrap gap-1 text-[10px]">
                          {(bibleChar.emotion || bibleChar.expression) && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 truncate max-w-[160px]">
                              {bibleChar.emotion || bibleChar.expression}
                            </span>
                          )}
                          {bibleChar.action_pose && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 truncate max-w-[160px]">
                              {bibleChar.action_pose}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex items-center gap-1.5 pt-0.5">
                        <a
                          href={buildGeminiLaunchUrl(singlePrompt)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedId(sprite.id);
                            copyPrompt(
                              sprite.id,
                              singlePrompt,
                              `Copied "${sprite.label}" prompt & opened Gemini! Press Ctrl+V here after generating.`,
                            );
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                        >
                          {copiedKey === sprite.id ? 'Copied' : '1-Sprite Prompt'}
                          <ExternalLink className="w-2.5 h-2.5 opacity-70" aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            uploadTargetRef.current = { type: 'cast', id: sprite.id };
                            setSelectedId(sprite.id);
                            singleFileInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
                        >
                          Replace
                        </button>
                        {isSelected && (
                          <span className="text-[10px] text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5 ml-auto">
                            <ClipboardPaste className="w-3 h-3" aria-hidden="true" />
                            Ctrl+V
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* PROGRESSIVE DISCLOSURE: Fine-Tune Chroma Keyer & Expression Cloner */}
      {activeTab === 'cast' && activeFineTuneSprite && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50">
                Fine-Tune Alpha Keyer & Expressions — {activeFineTuneSprite.label}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                Rim spill: {activeFineTuneSprite.audit.rimSpillPixels}px · Halo:{' '}
                {activeFineTuneSprite.audit.whiteHaloPct}% · Key:{' '}
                {activeFineTuneSprite.audit.keyDetected.toUpperCase()}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFineTuneId(null)}
              aria-label="Close fine-tune panel"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[200px_1fr] gap-5">
            <div className="space-y-2.5">
              <div className="relative aspect-square rounded-lg overflow-hidden checkerboard-dark border border-slate-200 dark:border-slate-800">
                <img
                  src={activeFineTuneSprite.cleanDataUrl || activeFineTuneSprite.rawDataUrl}
                  alt={activeFineTuneSprite.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain p-2"
                />
                {showEyeZone && (
                  <div
                    className="pointer-events-none absolute border border-dashed border-sky-400/90 bg-sky-400/10"
                    style={{ left: '18%', top: '20%', width: '64%', height: '36%' }}
                  />
                )}
              </div>
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showEyeZone}
                    onChange={(e) => setShowEyeZone(e.target.checked)}
                  />
                  Eye-Zone
                </label>
                <a
                  href={activeFineTuneSprite.cleanDataUrl || activeFineTuneSprite.rawDataUrl}
                  download={`${activeFineTuneSprite.id}.png`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  PNG
                </a>
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 w-fit">
                {(['auto', 'green', 'magenta', 'white_smart'] as AlphaKeyMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleUpdateKeyerConfig(activeFineTuneSprite, { mode })}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md cursor-pointer ${
                      activeFineTuneSprite.config.mode === mode
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-300">Chroma Tolerance</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeFineTuneSprite.config.tolerance}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={50}
                    value={activeFineTuneSprite.config.tolerance}
                    onChange={(e) =>
                      handleUpdateKeyerConfig(activeFineTuneSprite, {
                        tolerance: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-300">Rim Despill</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {Math.round(activeFineTuneSprite.config.despill * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(activeFineTuneSprite.config.despill * 100)}
                    onChange={(e) =>
                      handleUpdateKeyerConfig(activeFineTuneSprite, {
                        despill: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-300">Edge Erosion</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeFineTuneSprite.config.erosion} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    value={activeFineTuneSprite.config.erosion}
                    onChange={(e) =>
                      handleUpdateKeyerConfig(activeFineTuneSprite, {
                        erosion: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-600 dark:text-slate-300">Edge Feather</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {activeFineTuneSprite.config.feather} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={3}
                    value={activeFineTuneSprite.config.feather}
                    onChange={(e) =>
                      handleUpdateKeyerConfig(activeFineTuneSprite, {
                        feather: Number(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mr-1">
                  Clone Expression:
                </span>
                {EXPRESSION_PRESETS.map((variant) => (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => {
                      playUiClick('confirm');
                      onCloneExpression(activeFineTuneSprite.id, variant.id);
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 cursor-pointer"
                  >
                    + {variant.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
