import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Download,
  ExternalLink,
  Image as ImageIcon,
  RotateCcw,
  Sliders,
  Sparkles,
  Upload,
  Users,
  Wand2,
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
import {
  BULK_ALPHA_PRESETS,
  DEFAULT_ALPHA_CONFIG,
  mergeAlphaCleanConfig,
  processChromaAndAudit,
} from '../utils/alphaProcessor';
import { analyzeSmartChroma, type ExpressionVariant } from '../utils/chromaGuard';
import {
  buildBulkBackgroundSceneBatchPrompt,
  buildBulkBackgroundScenesPrompt,
  buildBulkCastArtPrompt,
  buildBulkCastBatchPrompt,
  buildGeminiLaunchUrl,
  buildSetArtBridgePrompt,
  buildSpriteArtBridgePrompt,
  computeBulkGridSpec,
} from '../utils/geminiBridge';
import { sliceImageDataUrlWithGrid } from '../utils/gridSlicer';
import { yieldToMainThread } from '../utils/modernWeb';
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
  focusSpriteId?: string | null;
  focusSetId?: string | null;
  onClearFocus?: () => void;
  onUpdateSprite: (id: string, patch: Partial<SpriteAsset>) => void;
  onBatchUpdateSprites?: (patches: Record<string, Partial<SpriteAsset>>) => void;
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
  focusSpriteId = null,
  focusSetId = null,
  onClearFocus,
  onUpdateSprite,
  onBatchUpdateSprites,
  onCloneExpression,
  onUploadSetImage,
  onNextStep,
}: Step2ArtStudioProps) {
  const spriteList = useMemo(() => Object.values(project.sprites), [project.sprites]);
  const setList = useMemo(() => Object.values(project.sets), [project.sets]);

  // Dedicated page mode: 'scenes' (Step 5) or 'cast' (Step 6)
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
  const [uploadedReady, setUploadedReady] = useState(false);
  const [showEyeZone, setShowEyeZone] = useState(true);
  const [castGroupFilter, setCastGroupFilter] = useState<string>('all');
  const [sceneBatchMode, setSceneBatchMode] = useState<'batch3x3' | 'batch2x2' | 'all'>('batch3x3');
  const [activeSceneBatch, setActiveSceneBatch] = useState<number>(0);
  const [showAllSceneBatchesInGallery, setShowAllSceneBatchesInGallery] = useState<boolean>(false);
  const [castBatchMode, setCastBatchMode] = useState<'single6x6' | 'batch3x3'>('single6x6');
  const [activeCastBatch, setActiveCastBatch] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<string | null>(null);
  const [bulkConfig, setBulkConfig] = useState<AlphaCleanConfig>(() => ({
    ...DEFAULT_ALPHA_CONFIG,
  }));
  const [bulkScope, setBulkScope] = useState<'all' | 'filtered'>('all');
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);
  const [lastSheet, setLastSheet] = useState<{
    targetType: 'cast' | 'scenes';
    dataUrl: string;
    activeSplit: string;
    panelCount: number;
    startSlotIndex?: number;
  } | null>(null);

  const singleFileInputRef = useRef<HTMLInputElement | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadTargetRef = useRef<{ type: 'cast' | 'scenes'; id: string } | null>(null);
  const bulkStartSlotRef = useRef<number>(0);

  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);
  const deepLinkScrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (deepLinkScrollTimerRef.current !== null) {
        window.clearTimeout(deepLinkScrollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!highlightedItemId) return undefined;
    const clearTimer = window.setTimeout(() => setHighlightedItemId(null), 3200);
    return () => window.clearTimeout(clearTimer);
  }, [highlightedItemId]);

  useEffect(() => {
    if (activeTab === 'cast') {
      if (!project.sprites[selectedId] && spriteList[0]) {
        setSelectedId(spriteList[0].id);
      }
    } else if (!project.sets[selectedId] && setList[0]) {
      setSelectedId(setList[0].id);
    }
  }, [activeTab, selectedId, project.sprites, project.sets, spriteList, setList]);

  // Deep-link from Step 9 Pre-Flight directly to a failing sprite or missing scene
  useEffect(() => {
    if (activeTab === 'cast' && focusSpriteId) {
      setCastGroupFilter('all');
      if (project.sprites[focusSpriteId]) {
        setSelectedId(focusSpriteId);
        setFineTuneId(focusSpriteId);
      }
      setHighlightedItemId(focusSpriteId);
      if (deepLinkScrollTimerRef.current !== null) {
        window.clearTimeout(deepLinkScrollTimerRef.current);
      }
      deepLinkScrollTimerRef.current = window.setTimeout(() => {
        const el = document.querySelector(`[data-sprite-id="${CSS.escape(focusSpriteId)}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        deepLinkScrollTimerRef.current = null;
      }, 100);
      onClearFocus?.();
      return undefined;
    }
    if (activeTab === 'scenes' && focusSetId) {
      setShowAllSceneBatchesInGallery(true);
      if (project.sets[focusSetId]) {
        setSelectedId(focusSetId);
      }
      setHighlightedItemId(focusSetId);
      if (deepLinkScrollTimerRef.current !== null) {
        window.clearTimeout(deepLinkScrollTimerRef.current);
      }
      deepLinkScrollTimerRef.current = window.setTimeout(() => {
        const el = document.querySelector(`[data-set-id="${CSS.escape(focusSetId)}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        deepLinkScrollTimerRef.current = null;
      }, 100);
      onClearFocus?.();
      return undefined;
    }
    return undefined;
  }, [activeTab, focusSpriteId, focusSetId, project.sprites, project.sets, onClearFocus]);

  const activeFineTuneSprite: SpriteAsset | undefined = fineTuneId
    ? project.sprites[fineTuneId]
    : undefined;

  const sceneBatchCount = Math.max(1, Math.ceil(setList.length / 9));
  const safeSceneBatch = Math.min(activeSceneBatch, sceneBatchCount - 1);
  const castBatchCount = Math.max(1, Math.ceil(spriteList.length / 9));
  const safeCastBatch = Math.min(activeCastBatch, castBatchCount - 1);

  const bulkScenesPrompt = useMemo(
    () => buildBulkBackgroundScenesPrompt(project.storyBible),
    [project.storyBible],
  );
  const bulkScenesBatch1Prompt = useMemo(
    () => buildBulkBackgroundSceneBatchPrompt(project.storyBible, 0, 4),
    [project.storyBible],
  );
  const bulkScenesBatch2Prompt = useMemo(
    () => buildBulkBackgroundSceneBatchPrompt(project.storyBible, 4, 4),
    [project.storyBible],
  );
  const bulkScenes3x3Prompt = useMemo(
    () =>
      buildBulkBackgroundSceneBatchPrompt(
        project.storyBible,
        safeSceneBatch * 9,
        9,
        safeSceneBatch + 1,
        sceneBatchCount,
      ),
    [project.storyBible, safeSceneBatch, sceneBatchCount],
  );
  const bulkCastPrompt = useMemo(
    () => buildBulkCastArtPrompt(project.storyBible),
    [project.storyBible],
  );
  const bulkCastBatchPrompt = useMemo(
    () =>
      buildBulkCastBatchPrompt(
        project.storyBible,
        safeCastBatch * 9,
        9,
        safeCastBatch + 1,
        castBatchCount,
      ),
    [project.storyBible, safeCastBatch, castBatchCount],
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
      startSlotIndex = 0,
    ) => {
      setIsProcessing('bulk-sheet');
      try {
        const outputMime = targetType === 'cast' ? 'image/png' : 'image/jpeg';
        const { detected, panels } = await sliceImageDataUrlWithGrid(
          sheetDataUrl,
          splitMode,
          outputMime,
        );

        const allSlots =
          targetType === 'scenes'
            ? setList.map((s) => ({ id: s.id, name: s.name }))
            : spriteList.map((s) => ({ id: s.id, name: s.label }));
        const slots = startSlotIndex > 0 ? allSlots.slice(startSlotIndex) : allSlots;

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
            startSlotIndex,
          });
          setStatusMsg(
            `Loaded 1 ${targetType === 'scenes' ? 'scene' : 'character'} image. If Gemini generated a borderless grid, click 2×2, 3×2, or 3×3 below to auto-split it.`,
          );
          setUploadedReady(true);
          playUiClick('confirm');
          return;
        }

        const countToApply = Math.min(panels.length, slots.length);
        for (let i = 0; i < countToApply; i++) {
          await applyDataUrlToSlot(targetType, slots[i].id, panels[i].dataUrl);
        }

        const rowCounts: number[] = [];
        for (let r = 0; r < detected.rows; r++) {
          rowCounts.push(detected.cells.filter((c) => c.row === r).length);
        }
        const isVariableCollage = new Set(rowCounts).size > 1;
        const splitLabel = isVariableCollage
          ? `${rowCounts.join('+')} Collage`
          : `${detected.cols}×${detected.rows}`;
        setLastSheet({
          targetType,
          dataUrl: sheetDataUrl,
          activeSplit: splitMode === 'auto' ? `Auto (${splitLabel})` : splitLabel,
          panelCount: countToApply,
          startSlotIndex,
        });
        setStatusMsg(
          targetType === 'scenes'
            ? `Auto-sliced ${splitLabel} Gemini contact sheet into ${countToApply} borderless 16:9 background scenes!`
            : `Auto-sliced ${splitLabel} Gemini contact sheet & chroma-cleaned ${countToApply} chibi characters!`,
        );
        setUploadedReady(true);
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
        setUploadedReady(true);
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
        setUploadedReady(true);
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
    async (targetType: 'cast' | 'scenes', files: FileList | File[], startSlotIndex = 0) => {
      const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length === 0) return;

      // Single uploaded image in Bulk Upload -> run automatic Contact-Sheet Grid Detector & Slicer!
      if (imageFiles.length === 1) {
        const sheetDataUrl = await readFileAsDataUrl(imageFiles[0]);
        if (sheetDataUrl) {
          await applyContactSheet(
            targetType,
            sheetDataUrl,
            'auto',
            setList[startSlotIndex]?.id || selectedId,
            startSlotIndex,
          );
        }
        return;
      }

      setLastSheet(null);
      const allSlots =
        targetType === 'scenes'
          ? setList.map((s) => ({ id: s.id, name: s.name }))
          : spriteList.map((s) => ({ id: s.id, name: s.label }));
      const slots = startSlotIndex > 0 ? allSlots.slice(startSlotIndex) : allSlots;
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
        await yieldToMainThread();
      }

      if (loadedCount > 0) {
        setStatusMsg(
          targetType === 'scenes'
            ? `Bulk loaded ${loadedCount} background scene${loadedCount > 1 ? 's' : ''} into your 16:9 stages!`
            : `Bulk loaded & auto-keyed ${loadedCount} character sprite${loadedCount > 1 ? 's' : ''}!`,
        );
        setUploadedReady(true);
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
    const nextConfig = mergeAlphaCleanConfig(sprite.config, patch);
    onUpdateSprite(sprite.id, { config: nextConfig });
    const sourceUrl = sprite.rawDataUrl || sprite.cleanDataUrl;
    if (!sourceUrl) return;
    setIsProcessing(sprite.id);
    try {
      const { cleanDataUrl, audit } = await keyImageDataUrlInBrowser(sourceUrl, nextConfig);
      onUpdateSprite(sprite.id, { config: nextConfig, cleanDataUrl, audit });
    } finally {
      setIsProcessing(null);
    }
  };

  const castGroupsAndFiltered = useMemo(() => {
    const groupMap = new Map<string, number>();
    for (const sp of spriteList) {
      const ch = project.storyBible.characters.find((c) => c.id === sp.id);
      const group =
        ch?.base_character || (ch?.name || sp.label).replace(/\s*\([^)]*\)\s*$/, '').trim();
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
    return { groups, filteredSprites };
  }, [castGroupFilter, project.storyBible.characters, spriteList]);

  const bulkTargetSprites = useMemo(() => {
    if (bulkScope === 'filtered' && castGroupFilter !== 'all') {
      return castGroupsAndFiltered.filteredSprites;
    }
    return spriteList;
  }, [bulkScope, castGroupFilter, castGroupsAndFiltered.filteredSprites, spriteList]);

  const handleApplyBulkFineTune = useCallback(
    async (configOverride?: AlphaCleanConfig) => {
      const targets = bulkTargetSprites;
      if (targets.length === 0 || bulkProgress) return;
      const cfg = configOverride ? mergeAlphaCleanConfig(DEFAULT_ALPHA_CONFIG, configOverride) : bulkConfig;
      setBulkSummary(null);
      setBulkProgress({ done: 0, total: targets.length });

      const patches: Record<string, Partial<SpriteAsset>> = {};
      let passedCount = 0;
      let processedCount = 0;

      try {
        for (let i = 0; i < targets.length; i++) {
          const sp = targets[i];
          const nextConfig = mergeAlphaCleanConfig(sp.config, {
            mode: cfg.mode,
            tolerance: cfg.tolerance,
            erosion: cfg.erosion,
            feather: cfg.feather,
            despill: cfg.despill,
          });
          const sourceUrl = sp.rawDataUrl || sp.cleanDataUrl;
          if (sourceUrl) {
            try {
              const { cleanDataUrl, audit } = await keyImageDataUrlInBrowser(sourceUrl, nextConfig);
              patches[sp.id] = { config: nextConfig, cleanDataUrl, audit };
              if (audit.passed) passedCount++;
              processedCount++;
            } catch {
              patches[sp.id] = { config: nextConfig };
            }
          } else {
            patches[sp.id] = { config: nextConfig };
          }
          setBulkProgress({ done: i + 1, total: targets.length });
          if ((i + 1) % 2 === 0) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        if (onBatchUpdateSprites) {
          onBatchUpdateSprites(patches);
        } else {
          for (const [id, patch] of Object.entries(patches)) {
            onUpdateSprite(id, patch);
          }
        }

        const scopeLabel =
          bulkScope === 'filtered' && castGroupFilter !== 'all'
            ? `${castGroupFilter} sprites`
            : 'cast sprites';
        setBulkSummary(
          `Updated ${processedCount}/${targets.length} ${scopeLabel} · ${passedCount}/${processedCount || targets.length} passed QA (Tol ${cfg.tolerance} · Despill ${Math.round(cfg.despill * 100)}% · Erode ${cfg.erosion}px · Feather ${cfg.feather}px)`,
        );
        playUiClick('confirm');
      } finally {
        setBulkProgress(null);
      }
    },
    [
      bulkConfig,
      bulkProgress,
      bulkScope,
      bulkTargetSprites,
      castGroupFilter,
      onBatchUpdateSprites,
      onUpdateSprite,
    ],
  );

  const copyPrompt = (key: string, prompt: string, msg: string) => {
    navigator.clipboard?.writeText(prompt).catch(() => {});
    playUiClick('confirm');
    setCopiedKey(key);
    setUploadedReady(false);
    setStatusMsg(msg);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2400);
  };

  const hasMulti3x3SceneBatches = activeTab === 'scenes' && setList.length > 9;
  const canUse2x2SceneBatch = activeTab === 'scenes' && setList.length > 4 && setList.length <= 8;
  const is2x2BatchActive = canUse2x2SceneBatch && sceneBatchMode === 'batch2x2';
  const is3x3BatchActive = activeTab === 'scenes' && (hasMulti3x3SceneBatches || (setList.length === 9 && sceneBatchMode !== 'all'));
  const isCastBatchActive = activeTab === 'cast' && spriteList.length > 9 && castBatchMode === 'batch3x3';

  const currentBulkStartIndex = is3x3BatchActive
    ? safeSceneBatch * 9
    : isCastBatchActive
      ? safeCastBatch * 9
      : 0;

  const activeBulkPrompt =
    activeTab === 'scenes'
      ? is3x3BatchActive
        ? bulkScenes3x3Prompt
        : is2x2BatchActive
          ? bulkScenesBatch1Prompt
          : bulkScenesPrompt
      : isCastBatchActive
        ? bulkCastBatchPrompt
        : bulkCastPrompt;

  const activeCount = activeTab === 'scenes' ? setList.length : spriteList.length;
  const activeGridSpec = computeBulkGridSpec(
    isCastBatchActive ? Math.min(9, spriteList.length - safeCastBatch * 9) : activeCount,
  );
  const customSceneCount = setList.filter((s) => s.source === 'uploaded').length;
  const customSpriteCount = spriteList.filter((s) => s.source === 'uploaded').length;

  const visibleScenes = useMemo(() => {
    if (!is3x3BatchActive || showAllSceneBatchesInGallery) {
      return setList.map((setAsset, idx) => ({ setAsset, idx }));
    }
    const start = safeSceneBatch * 9;
    return setList.slice(start, start + 9).map((setAsset, localIdx) => ({
      setAsset,
      idx: start + localIdx,
    }));
  }, [is3x3BatchActive, safeSceneBatch, setList, showAllSceneBatchesInGallery]);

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
          const startIdx = bulkStartSlotRef.current;
          bulkStartSlotRef.current = 0;
          if (e.target.files && e.target.files.length > 0) {
            ingestBulkFiles(activeTab, e.target.files, startIdx);
          }
          e.target.value = '';
        }}
      />

      {/* Editorial Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.08em] text-amber-700 dark:text-amber-400">
            {activeTab === 'scenes'
              ? 'Step 5 of 9 · Background Art'
              : 'Step 6 of 9 · Character Sprites'}
          </div>
          <h1
            id="step2-heading"
            className="font-display text-2xl sm:text-[30px] font-bold tracking-[-0.025em] leading-tight text-slate-950 dark:text-slate-50 text-balance"
          >
            {activeTab === 'scenes' ? 'Background Scenes' : 'Cast Characters'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            {activeTab === 'scenes' ? (
              <>
                Render all 16:9 background scenes in bulk with Gemini—then bulk upload or press{' '}
                <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-200/75 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300/60 dark:border-slate-700">
                  Ctrl+V
                </kbd>{' '}
                on any card.
              </>
            ) : (
              <>
                Render all chibi characters on a uniform chroma sheet in Gemini—then bulk upload to
                auto-slice and remove backgrounds, or press{' '}
                <kbd className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-slate-200/75 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-300/60 dark:border-slate-700">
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
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-end cursor-pointer"
        >
          <span>{activeTab === 'scenes' ? 'Next: Cast Characters' : 'Next: Stage Planning'}</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* 50/50 SPLIT WORKSPACE: Left Controls (+ Bulk Fine-Tune on Cast) · Right Asset Gallery */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT HALF (50%): Bulk Gemini Bridge Dock + Quick Controls */}
        <div className="space-y-5 min-w-0">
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
                ingestBulkFiles(activeTab, e.dataTransfer.files, currentBulkStartIndex);
              }
            }}
            className={`studio-card p-5 sm:p-6 rounded-2xl transition-all space-y-4 ${
              dragOverId === 'bulk-zone'
                ? 'ring-2 ring-amber-500 bg-amber-50/40 dark:bg-amber-500/10'
                : ''
            }`}
          >
            {/* Dedicated Section Counter Header */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-50">
                {activeTab === 'scenes' ? (
                  <>
                    <ImageIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>16:9 Background Sheets ({setList.length})</span>
                  </>
                ) : (
                  <>
                    <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    <span>Chibi Cast Sheets ({spriteList.length})</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canUse2x2SceneBatch && (
                  <div
                    role="group"
                    aria-label="Scene sheet layout mode"
                    className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setSceneBatchMode('all');
                      }}
                      className={`px-2.5 py-1 rounded-[6px] font-semibold transition-all cursor-pointer ${
                        !is2x2BatchActive
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      All ({activeGridSpec.label})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setSceneBatchMode('batch2x2');
                      }}
                      className={`px-2.5 py-1 rounded-[6px] font-semibold transition-all cursor-pointer ${
                        is2x2BatchActive
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      2×2 Batch
                    </button>
                  </div>
                )}

                {activeTab === 'cast' && spriteList.length > 9 && (
                  <div
                    role="group"
                    aria-label="Cast sheet grid mode"
                    className="inline-flex items-center rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setCastBatchMode('single6x6');
                      }}
                      className={`px-2.5 py-1 rounded-[6px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        !isCastBatchActive
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      1 Sheet ({computeBulkGridSpec(spriteList.length).label})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setCastBatchMode('batch3x3');
                      }}
                      className={`px-2.5 py-1 rounded-[6px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        isCastBatchActive
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs ring-1 ring-slate-900/5 dark:ring-white/10'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      3×3 Batches
                    </button>
                  </div>
                )}

                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {activeTab === 'scenes'
                    ? `${customSceneCount}/${setList.length} uploaded`
                    : `${customSpriteCount}/${spriteList.length} uploaded`}
                </span>
              </div>
            </div>

            {/* Multi-Batch Selector Strip for 3×3 Scene Batches */}
            {is3x3BatchActive && sceneBatchCount > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {Array.from({ length: sceneBatchCount }).map((_, bIdx) => {
                    const start = bIdx * 9;
                    const slice = setList.slice(start, start + 9);
                    const doneCount = slice.filter((s) => s.source === 'uploaded').length;
                    const isCurr = bIdx === safeSceneBatch;
                    return (
                      <button
                        key={bIdx}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          setActiveSceneBatch(bIdx);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          isCurr
                            ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                            : doneCount === slice.length && slice.length > 0
                              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                        }`}
                      >
                        <span>Batch {bIdx + 1}</span>
                        <span className="font-mono text-[10px] opacity-85">
                          ({start + 1}–{start + slice.length} · {doneCount}/{slice.length})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Crisp 3×3 Cast Batch Strip */}
            {isCastBatchActive && castBatchCount > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {Array.from({ length: castBatchCount }).map((_, bIdx) => {
                  const start = bIdx * 9;
                  const slice = spriteList.slice(start, start + 9);
                  const doneCount = slice.filter((s) => s.source === 'uploaded').length;
                  const isCurr = bIdx === safeCastBatch;
                  return (
                    <button
                      key={bIdx}
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setActiveCastBatch(bIdx);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        isCurr
                          ? 'border-amber-500 bg-amber-500 text-slate-950 shadow-xs'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:border-amber-500'
                      }`}
                    >
                      <span>Batch {bIdx + 1}</span>
                      <span className="font-mono text-[10px] opacity-85">
                        ({start + 1}–{start + slice.length} · {doneCount}/{slice.length})
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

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
                      ? is3x3BatchActive
                        ? `Copied Scene Batch ${safeSceneBatch + 1}/${sceneBatchCount} (3×3 · Scenes ${safeSceneBatch * 9 + 1}–${Math.min(setList.length, (safeSceneBatch + 1) * 9)}) & opened Gemini!`
                        : is2x2BatchActive
                          ? `Copied Exact 2×2 Scenes 1–4 prompt & opened Gemini! Zero empty cells — upload with Button 2 to fill Scenes 1–4.`
                          : `Copied ${activeGridSpec.label} Background Scenes Sheet prompt (${setList.length} scenes) & opened Gemini! Upload Gemini's single sheet image with Button 2 to auto-slice.`
                      : isCastBatchActive
                        ? `Copied Cast Batch ${safeCastBatch + 1}/${castBatchCount} (3×3) & opened Gemini! Upload with Button 2 to auto-slice & key.`
                        : `Copied ${activeGridSpec.label} Uniform-Chroma Cast Sheet prompt (${spriteList.length} characters) & opened Gemini! Upload Gemini's single sheet image with Button 2 to auto-slice & clean.`,
                  )
                }
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 transition-colors text-center whitespace-nowrap cursor-pointer"
              >
                {copiedKey === `bulk-${activeTab}` ? (
                  <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
                <span className="truncate">
                  {copiedKey === `bulk-${activeTab}`
                    ? 'Prompt Copied'
                    : activeTab === 'scenes'
                      ? is3x3BatchActive
                        ? `1. Copy Batch ${safeSceneBatch + 1} Prompt`
                        : is2x2BatchActive
                          ? '1. Copy 2×2 Scenes Prompt'
                          : `1. Copy ${activeGridSpec.label} Scenes Prompt`
                      : isCastBatchActive
                        ? `1. Copy Cast Batch ${safeCastBatch + 1}`
                        : `1. Copy ${activeGridSpec.label} Cast Prompt`}
                </span>
                <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={() => {
                  playUiClick('soft');
                  bulkStartSlotRef.current = currentBulkStartIndex;
                  bulkFileInputRef.current?.click();
                }}
                className="inline-flex items-center justify-center gap-2 px-4 py-3 text-xs sm:text-[13px] font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 hover:border-amber-500 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {isProcessing === 'bulk-sheet'
                    ? 'Auto-Slicing Sheet…'
                    : activeTab === 'scenes'
                      ? is3x3BatchActive
                        ? `2. Upload Batch ${safeSceneBatch + 1} Sheet`
                        : is2x2BatchActive
                          ? '2. Upload 2×2 Sheet'
                          : '2. Upload Scenes Sheet'
                      : isCastBatchActive
                        ? `2. Upload Cast Batch ${safeCastBatch + 1}`
                        : '2. Upload Cast Sheet'}
                </span>
              </button>
            </div>

            {/* Extra Scenes Bar when Exact 2×2 Batch Mode is active for 5–8 scenes */}
            {is2x2BatchActive && setList.length > 4 && (
              <div className="px-3.5 py-2.5 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 dark:text-slate-300">
                  Remaining scene{setList.length - 4 === 1 ? '' : 's'} ({setList.slice(4).map((s) => s.name).join(', ')}):
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={buildGeminiLaunchUrl(bulkScenesBatch2Prompt)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      copyPrompt(
                        'bulk-scenes-b2',
                        bulkScenesBatch2Prompt,
                        `Copied prompt for Scene${setList.length - 4 === 1 ? ` "${setList[4]?.name}"` : `s 5–${setList.length}`} & opened Gemini!`,
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-500 dark:text-slate-950 font-semibold cursor-pointer"
                  >
                    {copiedKey === 'bulk-scenes-b2' ? <Check className="w-3 h-3" /> : <Sparkles className="w-3 h-3" />}
                    Copy {setList.length === 5 ? `Scene 5` : `Scenes 5–${setList.length}`} Prompt
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      playUiClick('soft');
                      bulkStartSlotRef.current = 4;
                      bulkFileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 font-semibold cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Upload Scene{setList.length > 5 ? `s 5–${setList.length}` : ' 5'}
                  </button>
                </div>
              </div>
            )}

            {/* Compact Re-Split Adjuster Strip */}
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
                      { label: '4×4', mode: { cols: 4, rows: 4 } },
                      { label: '5×5', mode: { cols: 5, rows: 5 } },
                      { label: '6×6', mode: { cols: 6, rows: 6 } },
                      { label: '1×1', mode: { cols: 1, rows: 1 } },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        applyContactSheet(
                          lastSheet.targetType,
                          lastSheet.dataUrl,
                          opt.mode,
                          undefined,
                          lastSheet.startSlotIndex || 0,
                        )
                      }
                      className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500 font-mono text-[11px] cursor-pointer"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {statusMsg && (
              <div className="p-3.5 rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/85 dark:bg-emerald-950/35 text-xs text-emerald-800 dark:text-emerald-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="font-medium">{statusMsg}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {uploadedReady && (
                    <button
                      type="button"
                      onClick={() => {
                        playUiClick('step');
                        onNextStep();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400 shadow-xs whitespace-nowrap transition-colors cursor-pointer"
                    >
                      <span>{activeTab === 'scenes' ? 'Next: Cast Characters' : 'Next: Stage Planning'}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setStatusMsg(null);
                      setUploadedReady(false);
                    }}
                    aria-label="Dismiss notice"
                    className="p-1 text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* STEP 5 (SCENES) LEFT INSPECTOR: Selected Scene Preview & Single Replace */}
          {activeTab === 'scenes' && (() => {
            const selectedSet = project.sets[selectedId] || setList[0];
            if (!selectedSet) return null;
            const selectedIdx = Math.max(0, setList.findIndex((s) => s.id === selectedSet.id));
            const loc = project.storyBible.locations.find((l) => l.id === selectedSet.id);
            const singlePrompt = loc
              ? buildSetArtBridgePrompt(loc)
              : `Generate a wide 16:9 animated storybook background scene of ${selectedSet.name} with zero characters.`;

            return (
              <div className="studio-card p-5 rounded-2xl space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Selected Scene #{selectedIdx + 1} · {selectedSet.lighting === 'night' ? 'Twilight' : 'Daylight'}
                    </div>
                    <h2 className="font-display text-sm font-bold text-slate-950 dark:text-slate-50 truncate mt-0.5">
                      {selectedSet.name}
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono text-amber-700 dark:text-amber-400 inline-flex items-center gap-1 shrink-0">
                    <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                    Ctrl+V Ready
                  </span>
                </div>

                <div className="aspect-video rounded-xl overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <img
                    src={selectedSet.dataUrl}
                    alt={selectedSet.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>

                {loc?.architecture_and_landmarks && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed line-clamp-3">
                    {loc.architecture_and_landmarks}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <a
                    href={buildGeminiLaunchUrl(singlePrompt)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      copyPrompt(
                        selectedSet.id,
                        singlePrompt,
                        `Copied single scene "${selectedSet.name}" prompt & opened Gemini!`,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:border-amber-500 transition-colors cursor-pointer"
                  >
                    {copiedKey === selectedSet.id ? 'Copied Single Prompt' : 'Copy Single Scene Prompt'}
                    <ExternalLink className="w-3 h-3 opacity-70" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      uploadTargetRef.current = { type: 'scenes', id: selectedSet.id };
                      singleFileInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:border-amber-500 transition-colors cursor-pointer"
                  >
                    <Upload className="w-3 h-3" aria-hidden="true" />
                    Replace This Scene
                  </button>
                </div>
              </div>
            );
          })()}

          {/* STEP 6 (CAST) LEFT QUICK CONTROL: FINE-TUNE ALL CAST SPRITES AT ONCE */}
          {activeTab === 'cast' && (
            <div
              data-testid="bulk-sprite-finetune"
              className="studio-card p-5 sm:p-6 rounded-2xl space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50 inline-flex items-center gap-2">
                    <Wand2 className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                    Quick Fine-Tune All Sprites
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Dial in chroma tolerance, rim despill, and edge cleanup once and apply across your cast.
                  </p>
                </div>

                {castGroupFilter !== 'all' && (
                  <div
                    role="group"
                    aria-label="Bulk fine-tune target scope"
                    className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/90 dark:bg-slate-900/90 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      onClick={() => setBulkScope('all')}
                      className={`px-2 py-1 rounded-[6px] font-semibold cursor-pointer ${
                        bulkScope === 'all'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      All ({spriteList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkScope('filtered')}
                      className={`px-2 py-1 rounded-[6px] font-semibold cursor-pointer ${
                        bulkScope === 'filtered'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {castGroupFilter} ({castGroupsAndFiltered.filteredSprites.length})
                    </button>
                  </div>
                )}
              </div>

              {/* 1-Click Bulk Presets */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Quick Edge Presets
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {BULK_ALPHA_PRESETS.map((preset) => {
                    const isActive =
                      bulkConfig.tolerance === preset.patch.tolerance &&
                      bulkConfig.erosion === preset.patch.erosion &&
                      bulkConfig.feather === preset.patch.feather &&
                      Math.round(bulkConfig.despill * 100) === Math.round((preset.patch.despill ?? 0) * 100);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          playUiClick('soft');
                          setBulkConfig((prev) => mergeAlphaCleanConfig(prev, preset.patch));
                        }}
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all cursor-pointer ${
                          isActive
                            ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-500/15 text-slate-950 dark:text-slate-50'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300 hover:border-amber-400'
                        }`}
                      >
                        <div className="text-xs font-bold leading-tight">{preset.label}</div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5 truncate" title={preset.summary}>
                          {preset.summary}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Key Mode Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  Key Screen Mode
                </span>
                <div
                  role="group"
                  aria-label="Bulk chroma key mode"
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800"
                >
                  {(['auto', 'green', 'magenta', 'white_smart'] as AlphaKeyMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        playUiClick('soft');
                        setBulkConfig((prev) => mergeAlphaCleanConfig(prev, { mode }));
                      }}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors cursor-pointer ${
                        bulkConfig.mode === mode
                          ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-50 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4 Shared Fine-Tune Sliders */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="bulk-tolerance" className="text-slate-600 dark:text-slate-300">
                      Chroma Tolerance
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {bulkConfig.tolerance}
                    </span>
                  </div>
                  <input
                    id="bulk-tolerance"
                    type="range"
                    min={10}
                    max={50}
                    value={bulkConfig.tolerance}
                    onChange={(e) =>
                      setBulkConfig((prev) =>
                        mergeAlphaCleanConfig(prev, { tolerance: Number(e.target.value) }),
                      )
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="bulk-despill" className="text-slate-600 dark:text-slate-300">
                      Rim Despill
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {Math.round(bulkConfig.despill * 100)}%
                    </span>
                  </div>
                  <input
                    id="bulk-despill"
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(bulkConfig.despill * 100)}
                    onChange={(e) =>
                      setBulkConfig((prev) =>
                        mergeAlphaCleanConfig(prev, { despill: Number(e.target.value) / 100 }),
                      )
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="bulk-erosion" className="text-slate-600 dark:text-slate-300">
                      Edge Erosion
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {bulkConfig.erosion} px
                    </span>
                  </div>
                  <input
                    id="bulk-erosion"
                    type="range"
                    min={0}
                    max={3}
                    value={bulkConfig.erosion}
                    onChange={(e) =>
                      setBulkConfig((prev) =>
                        mergeAlphaCleanConfig(prev, { erosion: Number(e.target.value) }),
                      )
                    }
                    className="w-full"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <label htmlFor="bulk-feather" className="text-slate-600 dark:text-slate-300">
                      Edge Feather
                    </label>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {bulkConfig.feather} px
                    </span>
                  </div>
                  <input
                    id="bulk-feather"
                    type="range"
                    min={0}
                    max={3}
                    value={bulkConfig.feather}
                    onChange={(e) =>
                      setBulkConfig((prev) =>
                        mergeAlphaCleanConfig(prev, { feather: Number(e.target.value) }),
                      )
                    }
                    className="w-full"
                  />
                </div>
              </div>

              {/* Live Batch Progress Bar */}
              {bulkProgress && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    <span>Re-keying cast sprites…</span>
                    <span>
                      {bulkProgress.done}/{bulkProgress.total}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{
                        width: `${Math.round((bulkProgress.done / Math.max(1, bulkProgress.total)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Apply All + Reset Defaults */}
              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="bulk-apply-sprites-btn"
                  disabled={Boolean(bulkProgress) || bulkTargetSprites.length === 0}
                  onClick={() => handleApplyBulkFineTune()}
                  className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {bulkProgress
                      ? `Cleaning ${bulkProgress.done}/${bulkProgress.total}…`
                      : bulkScope === 'filtered' && castGroupFilter !== 'all'
                        ? `Apply to ${bulkTargetSprites.length} ${castGroupFilter} Sprites`
                        : `Apply to All ${bulkTargetSprites.length} Sprites`}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="bulk-reset-sprites-btn"
                  disabled={Boolean(bulkProgress) || bulkTargetSprites.length === 0}
                  onClick={() => {
                    const resetCfg = { ...DEFAULT_ALPHA_CONFIG };
                    setBulkConfig(resetCfg);
                    handleApplyBulkFineTune(resetCfg);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Reset Defaults
                </button>
              </div>

              {bulkSummary && (
                <div
                  data-testid="bulk-finetune-summary"
                  className="p-3 rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/85 dark:bg-emerald-950/35 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span className="font-medium">{bulkSummary}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBulkSummary(null)}
                    aria-label="Dismiss bulk fine-tune summary"
                    className="p-1 text-emerald-600 dark:text-emerald-400 hover:opacity-75 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* PROGRESSIVE DISCLOSURE: Single-Sprite Fine-Tune Panel (when toggled on any card) */}
          {activeTab === 'cast' && activeFineTuneSprite && (
            <div className="studio-card p-5 sm:p-6 rounded-2xl space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-50 truncate">
                    Single-Sprite Fine-Tune — {activeFineTuneSprite.label}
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
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-4">
                <div className="space-y-2">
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

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 w-fit">
                    {(['auto', 'green', 'magenta', 'white_smart'] as AlphaKeyMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleUpdateKeyerConfig(activeFineTuneSprite, { mode })}
                        className={`px-2 py-1 text-[11px] font-mono rounded-md cursor-pointer ${
                          activeFineTuneSprite.config.mode === mode
                            ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-sm'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-600 dark:text-slate-300">Tolerance</span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {activeFineTuneSprite.config.tolerance}
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label="Single sprite chroma tolerance"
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
                        aria-label="Single sprite rim despill"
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
                        aria-label="Single sprite edge erosion"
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
                        aria-label="Single sprite edge feather"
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
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT HALF (50%): 16:9 BACKGROUND SCENES GALLERY */}
        {activeTab === 'scenes' && (
          <div
            data-testid="scenes-gallery-right-panel"
            className="studio-card rounded-2xl overflow-hidden flex flex-col min-w-0 lg:sticky lg:top-[116px]"
          >
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
                  16:9 Background Scenes Gallery ({customSceneCount}/{setList.length} uploaded)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Click any scene card to inspect on the left or press Ctrl+V to paste directly.
                </p>
              </div>
              {is3x3BatchActive && sceneBatchCount > 1 && (
                <button
                  type="button"
                  onClick={() => setShowAllSceneBatchesInGallery((v) => !v)}
                  className="text-xs font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap cursor-pointer"
                >
                  {showAllSceneBatchesInGallery
                    ? `Batch ${safeSceneBatch + 1} only`
                    : `Show all ${setList.length}`}
                </button>
              )}
            </div>

            <div className="p-4 sm:p-5 flex-1 lg:max-h-[calc(100vh-245px)] overflow-y-auto studio-scroll">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {visibleScenes.map(({ setAsset, idx }) => {
                  const loc = project.storyBible.locations.find((l) => l.id === setAsset.id);
                  const isSelected = selectedId === setAsset.id;
                  const isDrag = dragOverId === setAsset.id;
                  const singlePrompt = loc
                    ? buildSetArtBridgePrompt(loc)
                    : `Generate a wide 16:9 animated storybook background scene of ${setAsset.name} with zero characters.`;

                  const isHighlighted = highlightedItemId === setAsset.id;

                  return (
                    <div
                      key={setAsset.id}
                      data-set-id={setAsset.id}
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
                      className={`cv-auto p-3 rounded-xl border transition-all space-y-2.5 cursor-pointer ${
                        isHighlighted
                          ? 'border-amber-500 ring-2 ring-amber-500/60 bg-amber-50/70 dark:bg-amber-500/15'
                          : isDrag
                            ? 'border-amber-500 ring-2 ring-amber-500/40 bg-amber-50/50 dark:bg-amber-500/10'
                            : isSelected
                              ? 'border-amber-500/90 bg-amber-50/40 dark:bg-amber-500/10'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-200 dark:border-slate-800">
                        <img
                          src={setAsset.dataUrl}
                          alt={setAsset.name}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                            <span className="font-mono text-[11px] text-slate-400 mr-1">#{idx + 1}</span>
                            {setAsset.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1 truncate">
                            <span className="shrink-0">
                              {setAsset.lighting === 'night' ? 'Twilight' : 'Daylight'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`truncate ${
                                setAsset.source === 'uploaded'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : isSelected
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : ''
                              }`}
                            >
                              {isSelected
                                ? setAsset.source === 'uploaded'
                                  ? 'Uploaded · Ctrl+V ready'
                                  : 'Placeholder · Ctrl+V ready'
                                : setAsset.source === 'uploaded'
                                  ? 'Uploaded'
                                  : 'Placeholder'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={buildGeminiLaunchUrl(singlePrompt)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Copy prompt for this single scene & open Gemini"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(setAsset.id);
                              copyPrompt(
                                setAsset.id,
                                singlePrompt,
                                `Copied single scene "${setAsset.name}" prompt & opened Gemini!`,
                              );
                            }}
                            className="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 whitespace-nowrap transition-colors cursor-pointer"
                          >
                            {copiedKey === setAsset.id ? 'Copied' : 'Prompt'}
                          </a>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              uploadTargetRef.current = { type: 'scenes', id: setAsset.id };
                              setSelectedId(setAsset.id);
                              singleFileInputRef.current?.click();
                            }}
                            className="px-2 py-1 text-[11px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-400 whitespace-nowrap transition-colors cursor-pointer"
                          >
                            Replace
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* RIGHT HALF (50%): CHIBI CAST CHARACTERS GALLERY */}
        {activeTab === 'cast' && (() => {
          const { groups, filteredSprites } = castGroupsAndFiltered;
          const selectedSprite = project.sprites[selectedId] || spriteList[0];

          return (
            <div
              data-testid="cast-gallery-right-panel"
              className="studio-card rounded-2xl overflow-hidden flex flex-col min-w-0 lg:sticky lg:top-[116px]"
            >
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-50/75 dark:bg-slate-900/45 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-[15px] font-bold text-slate-950 dark:text-slate-50">
                      Transparent Cast Sprites ({customSpriteCount}/{spriteList.length} uploaded)
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Click any sprite to select for Ctrl+V paste or open its single-sprite keyer.
                    </p>
                  </div>
                </div>

                {spriteList.length > 4 && groups.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setCastGroupFilter('all')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        castGroupFilter === 'all'
                          ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      All Cast ({spriteList.length})
                    </button>
                    {groups.map(([gName, count]) => (
                      <button
                        key={gName}
                        type="button"
                        onClick={() => setCastGroupFilter(gName)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                          castGroupFilter === gName
                            ? 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950'
                            : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {gName} ({count})
                      </button>
                    ))}
                  </div>
                )}

                {selectedSprite && (
                  <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-200/70 dark:border-slate-800/70">
                    <span
                      className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 mr-1 max-w-[165px] truncate"
                      title={`Add pose/emotion for ${selectedSprite.label}`}
                    >
                      + Pose ({selectedSprite.label}):
                    </span>
                    {EXPRESSION_PRESETS.slice(0, 5).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          playUiClick('confirm');
                          onCloneExpression(selectedSprite.id, preset.id);
                        }}
                        className="px-2 py-0.5 text-[10.5px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 whitespace-nowrap cursor-pointer"
                      >
                        + {preset.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 sm:p-5 flex-1 lg:max-h-[calc(100vh-310px)] overflow-y-auto studio-scroll">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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

                    const isHighlighted = highlightedItemId === sprite.id;

                    return (
                      <div
                        key={sprite.id}
                        data-sprite-id={sprite.id}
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
                        className={`cv-auto p-3 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                          isHighlighted
                            ? 'border-amber-500 ring-2 ring-amber-500/60 bg-amber-50/70 dark:bg-amber-500/15'
                            : isDrag
                              ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-500/10'
                              : isSelected
                                ? 'border-amber-500/90 bg-amber-50/35 dark:bg-amber-500/10'
                                : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="relative w-16 h-16 rounded-lg overflow-hidden checkerboard-dark border border-slate-200 dark:border-slate-800 shrink-0">
                          <img
                            src={sprite.cleanDataUrl || sprite.rawDataUrl}
                            alt={sprite.label}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain p-1"
                          />
                          {busy && (
                            <div className="absolute inset-0 bg-slate-950/70 text-[10px] font-semibold text-amber-300 flex items-center justify-center">
                              Keying…
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-50 truncate">
                              {sprite.label}
                            </h3>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                playUiClick('soft');
                                setFineTuneId(fineTuneId === sprite.id ? null : sprite.id);
                                setSelectedId(sprite.id);
                              }}
                              className={`inline-flex items-center gap-1 text-[10.5px] font-semibold shrink-0 whitespace-nowrap cursor-pointer ${
                                fineTuneId === sprite.id
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-500 hover:text-amber-600 dark:hover:text-amber-400'
                              }`}
                            >
                              <Sliders className="w-3 h-3" aria-hidden="true" />
                              Tune
                            </button>
                          </div>

                          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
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
                            <span>T{sprite.config.tolerance}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`inline-flex items-center gap-0.5 font-sans ${
                                sprite.source === 'uploaded'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : 'text-slate-400 dark:text-slate-500'
                              }`}
                            >
                              {sprite.source === 'uploaded' && (
                                <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                              )}
                              {sprite.source === 'uploaded' ? 'Uploaded' : 'Placeholder'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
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
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-amber-500 whitespace-nowrap cursor-pointer"
                            >
                              {copiedKey === sprite.id ? 'Copied' : 'Prompt'}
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
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500 whitespace-nowrap cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              data-testid={`sprite-facing-toggle-${sprite.id}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                playUiClick('soft');
                                const nextFacing: 1 | -1 = sprite.naturalFacing === -1 ? 1 : -1;
                                onUpdateSprite(sprite.id, { naturalFacing: nextFacing });
                              }}
                              title="Artwork default eye-line direction (used by 2-character Face Each Other auto-facing)"
                              aria-label={`Set ${sprite.label} default artwork facing (currently facing ${sprite.naturalFacing === -1 ? 'left' : 'right'})`}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                                sprite.naturalFacing === -1
                                  ? 'border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-amber-500'
                              }`}
                            >
                              {sprite.naturalFacing === -1 ? 'Faces ←' : 'Faces →'}
                            </button>
                            {isSelected && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 inline-flex items-center gap-0.5 ml-auto shrink-0">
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
            </div>
          );
        })()}
      </div>
    </section>
  );
}
