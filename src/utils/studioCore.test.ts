import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSmartChroma,
  auditIpSafeCharacters,
  cloneCharacterExpression,
  compileScoutPrompts,
} from './chromaGuard';
import {
  BULK_ALPHA_PRESETS,
  DEFAULT_ALPHA_CONFIG,
  mergeAlphaCleanConfig,
  processChromaAndAudit,
} from './alphaProcessor';
import { alignCaptionsFromSegments, auditVerbatimCaptions } from './captionAligner';
import {
  alignCaptionsToMasterAudio,
  analyzeAudioEnvelope,
  parseSrtOrVttCaptions,
} from './audioSync';
import { computeActorTransitionState } from './actorTransitions';
import {
  SPEECH_BUBBLE_PALETTES,
  computeOverlayResizePatch,
  computeSpeakerBubblePlacement,
  extractShotDialogueSuggestions,
  filterComicProps,
  getBubblePalette,
} from './stageOverlays';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  computeActorMotionState,
  computeImpactFlash,
  computeOverlayTimingState,
  computeShakeOffset,
  computeShotCameraTransform,
  normalizePropStickerBadge,
  resolveStageActorsWithMutualFacing,
  resolveVectorPropMeta,
  wrapTextToLines,
} from './stageFrameMath';
import {
  DriveConflictError,
  archiveDriveFilesBeforeOverwrite,
  driveFetchWithRetry,
  hasNewerRemoteTimestamp,
  saveEpisodeToDrive,
} from '../../server/driveClient';
import {
  ACTIVE_PORT_FILENAME,
  DEFAULT_BUNDLED_NODE_VERSION,
  MACOS_PORTABLE_ZIP_NAME,
  WINDOWS_PORTABLE_ZIP_NAME,
  buildDeflateZip,
  buildMacReadmeTxt,
  buildPortCandidateList,
  buildSetupMp4RendererBat,
  buildSetupMp4RendererMacCommand,
  buildStartStudioBat,
  buildStartStudioMacCommand,
  buildWindowsReadmeTxt,
  getOfficialNodeDownloadSpec,
  getPythonCandidates,
  listenWithPortFallback,
  parsePortableCliArgs,
  shouldIncludeInWindowsOfflinePackage,
} from './windowsOfflinePackager';
import {
  buildCaptionsSrt,
  buildProjectZipBundle,
  buildZipArchive,
  crc32,
  dataUrlToBytes,
  importEpisodeZipBytes,
  parseZipEntries,
} from './zip';
import {
  createHistoryStack,
  recordHistorySnapshot,
  stepRedo,
  stepUndo,
} from './historyStack';
import {
  applyShotStyleToAll,
  duplicateShotInline,
  editCaptionChunkText,
  extractShotStyle,
  filterAndSortDriveEpisodes,
  filterAndSortLocalProjects,
  findPreFlightFixTarget,
  hasUnsyncedDriveChanges,
  isDriveAuthExpiredError,
  nudgeCanvasCoords,
  pasteShotStyleToIndex,
  reorderShots,
} from './editorSpeedups';
import {
  clampRenderBounds,
  inspectVaultRequestPath,
  resolveConfinedAssetPath,
  resolveSafeClipPath,
} from './serverSecurity';
import { stageStoryboardForEngine } from './storyboardStaging';
import {
  STUDIO_VERSION,
  buildEpisodeManifest,
  isValidDriveFileId,
  isValidDriveRootFolderId,
  parseDriveFolderId,
  resolveDriveUploadMime,
  sanitizeDriveFolderName,
  sanitizeEpisodeSlug,
} from './episodeManifest';
import {
  auditBridgeExportSafety,
  buildBatchArtPrompts,
  buildBulkBackgroundSceneBatchPrompt,
  buildBulkBackgroundScenesPrompt,
  buildBulkCastArtPrompt,
  buildBulkCastBatchPrompt,
  buildCleanVoiceoverText,
  buildDetailedScenePlanPrompt,
  buildGeminiLaunchUrl,
  buildHeroBridgePrompt,
  buildMusicBridgePrompt,
  buildOnePromptHeroScout,
  buildProtectedBridgeDirective,
  buildScriptBridgePrompt,
  buildSmartAutoStagePlan,
  buildSpriteArtBridgePrompt,
  buildStagePlacementPlanPrompt,
  buildStarterStoryBibleFromIdea,
  buildStoryboardBridgePrompt,
  buildVoiceoverGenerationPrompt,
  computeBulkGridSpec,
  computeRecommendedScenePlanTargets,
  extractHeroDisplayName,
  getSpokenTextForWindow,
  parseDetailedScenePlanResponse,
  parseEpisodePackResponse,
  parseHeroBridgeResponse,
  parseHeroIdeaSuggestions,
  parseScriptBridgeResponse,
  parseStagePlacementPlanResponse,
  parseStoryboardBridgeResponse,
} from './geminiBridge';
import { buildManualGridCells, detectContactSheetGrid } from './gridSlicer';
import {
  createBlankProjectFromPreset,
  createHerculesSampleProject,
  HERCULES_STORY_BIBLE,
  HERCULES_VO_SEGMENTS,
} from '../data/sampleProjects';

test('Smart Chroma switches to Magenta (#FF00FF) when signature_prop or attire has green keywords', () => {
  const babyHercules = HERCULES_STORY_BIBLE.characters.find((c) => c.id === 'baby_hercules')!;
  const babyReport = analyzeSmartChroma(babyHercules);
  assert.equal(babyReport.recommended, 'magenta');
  assert.equal(babyReport.hex, '#FF00FF');
  assert.ok(babyReport.matchedFields.includes('signature_prop'));

  const hercules = HERCULES_STORY_BIBLE.characters.find((c) => c.id === 'hercules')!;
  const herculesReport = analyzeSmartChroma(hercules);
  // Hercules has "olive-wood club" in signature_prop -> also switches to Magenta!
  assert.equal(herculesReport.recommended, 'magenta');

  const hera = HERCULES_STORY_BIBLE.characters.find((c) => c.id === 'hera')!;
  const heraReport = analyzeSmartChroma(hera);
  assert.equal(heraReport.recommended, 'green');
  assert.equal(heraReport.hex, '#00FF00');
});

test('Smart Chroma supports manual override while preserving recommended diagnosis', () => {
  const hera = { ...HERCULES_STORY_BIBLE.characters.find((c) => c.id === 'hera')!, chroma_override: 'magenta' as const };
  const report = analyzeSmartChroma(hera);
  assert.equal(report.recommended, 'green');
  assert.equal(report.effective, 'magenta');
  assert.equal(report.isOverridden, true);
});

test('IP-Safe Prompt Guard flags "Baby Hercules" and suggests neutral Classical Greek rewrite', () => {
  const issues = auditIpSafeCharacters(HERCULES_STORY_BIBLE.characters);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].characterId, 'baby_hercules');
  assert.equal(issues[0].matchedTerm, 'Baby Hercules');
  assert.ok(!/baby hercules/i.test(issues[0].suggestedRewrite.name));

  // Rewriting clears the IP guard warning
  const fixedChars = HERCULES_STORY_BIBLE.characters.map((c) =>
    c.id === 'baby_hercules' ? { ...c, ...issues[0].suggestedRewrite } : c,
  );
  assert.equal(auditIpSafeCharacters(fixedChars).length, 0);
});

test('Zero-Drift Expression Cloner preserves attire & headgear while updating expression traits', () => {
  const hercules = HERCULES_STORY_BIBLE.characters.find((c) => c.id === 'hercules')!;
  const sage = cloneCharacterExpression(hercules, 'sage');
  assert.equal(sage.id, 'hercules_sage');
  assert.equal(sage.attire, hercules.attire);
  assert.equal(sage.headgear, hercules.headgear);
  assert.ok(sage.canonical_traits.some((t) => /calm|serene/i.test(t)));

  const scout = compileScoutPrompts(HERCULES_STORY_BIBLE);
  assert.ok(scout.character_prompts.hera.includes('AvEsLuTion'));
  assert.ok(scout.character_prompts.hera.includes('#00FF00'));
  assert.ok(scout.character_prompts.hydra.includes('#FF00FF'));
});

test('Alpha Processor keys Chroma Green background cleanly and passes 3px outer-rim QA', () => {
  const w = 40;
  const h = 40;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inSubject = x >= 10 && x <= 30 && y >= 8 && y <= 32;
      if (inSubject) {
        // Warm terracotta subject with dark outline
        buf[idx] = 180;
        buf[idx + 1] = 83;
        buf[idx + 2] = 9;
        buf[idx + 3] = 255;
      } else {
        // Pure Chroma Green #00FF00 background
        buf[idx] = 0;
        buf[idx + 1] = 255;
        buf[idx + 2] = 0;
        buf[idx + 3] = 255;
      }
    }
  }

  const { cleaned, audit } = processChromaAndAudit(buf, w, h, DEFAULT_ALPHA_CONFIG);
  assert.equal(audit.keyDetected, 'green');
  assert.equal(audit.passed, true);
  assert.equal(audit.status, 'PASS');
  // Corner must be transparent
  assert.equal(cleaned[3], 0);
  // Center subject must remain opaque
  assert.equal(cleaned[(20 * w + 20) * 4 + 3], 255);
});

test('Alpha Processor preserves white anime shocked eyes inside Eye-Zone Safe Box', () => {
  const w = 60;
  const h = 60;
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const inBody = x >= 10 && x <= 50 && y >= 10 && y <= 50;
      const inEye = x >= 22 && x <= 28 && y >= 20 && y <= 26;
      if (!inBody || inEye) {
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        buf[idx] = 40;
        buf[idx + 1] = 40;
        buf[idx + 2] = 55;
        buf[idx + 3] = 255;
      }
    }
  }

  const { cleaned, audit } = processChromaAndAudit(buf, w, h, {
    ...DEFAULT_ALPHA_CONFIG,
    mode: 'white_smart',
    erosion: 0,
    feather: 0,
  });

  // Exterior white removed
  assert.equal(cleaned[3], 0);
  // Eye-zone white pocket (< 3800 px) preserved!
  const eyeCenterAlpha = cleaned[(23 * w + 25) * 4 + 3];
  assert.equal(eyeCenterAlpha, 255);
  assert.equal(audit.eyeZonePreserved, true);
});

test('Caption Aligner enforces 0 missing words, 0 overlaps, and respects chunk constraints', () => {
  const aligned = alignCaptionsFromSegments(HERCULES_VO_SEGMENTS, {
    wpm: 145,
    maxWords: 6,
    maxChars: 38,
    leadInMs: -35,
    silenceRemove: true,
  });

  const audit = auditVerbatimCaptions(HERCULES_VO_SEGMENTS, aligned.captions);
  assert.equal(audit.passed, true);
  assert.equal(audit.missingWords.length, 0);
  assert.equal(audit.extraWords.length, 0);
  assert.equal(audit.overlaps, 0);
  assert.ok(audit.totalScriptWords > 150);

  // Removing a caption chunk must trigger the hard Verbatim Diff Gate
  const brokenAudit = auditVerbatimCaptions(HERCULES_VO_SEGMENTS, aligned.captions.slice(1));
  assert.equal(brokenAudit.passed, false);
  assert.ok(brokenAudit.missingWords.length > 0);
});

test('Pure ZIP builder creates a valid PKZIP archive with correct CRC32 and EOCD signature', () => {
  const payload = new TextEncoder().encode('{"ok":true}');
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const zip = buildZipArchive([
    { name: 'story_bible.json', data: payload },
    { name: 'storyboard.json', data: payload },
  ]);

  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // Local file header signature PK\x03\x04
  assert.equal(view.getUint32(0, true), 0x04034b50);
  // End of Central Directory signature PK\x05\x06 at tail - 22
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 12, true), 2);
});

test('Offline Gemini Bridge parses markdown-fenced Hero Story Bible replies cleanly', () => {
  const prompt = buildHeroBridgePrompt('Samurai & Japan', 120, 145, 'Miyamoto Musashi');
  assert.ok(prompt.includes('Miyamoto Musashi'));
  assert.equal(auditBridgeExportSafety([], prompt).sealed, true);

  const geminiReply = [
    'Sure! Here is your researched Story Bible JSON for AvEsLuTion Studio:',
    '```json',
    JSON.stringify({
      story_title: 'What If You Were Born as Miyamoto Musashi?',
      characters: [
        {
          id: 'musashi',
          name: 'Miyamoto Musashi',
          anatomy_or_species: 'young Edo-period wandering swordsman, 2D editorial chibi',
          canonical_traits: ['tied dark topknot', 'sharp determined eyes', 'travel-worn sandals'],
          headgear: 'cloth hachimaki headband',
          attire: 'indigo-slate kimono with hemp hakama',
          signature_prop: 'carved wooden oar bokken',
          sources: ['https://en.wikipedia.org/wiki/Miyamoto_Musashi'],
        },
      ],
      locations: [
        {
          id: 'ganryu_beach',
          name: 'Ganryu Island Shore',
          lighting: 'day',
          sources: [],
          architecture_and_landmarks: 'Mist-kissed rocky beach with wooden rowboat and distant pines',
        },
      ],
    }),
    '```',
    'Let me know if you want art prompts next!',
  ].join('\n');

  const parsed = parseHeroBridgeResponse(geminiReply);
  assert.equal(parsed.story_title, 'What If You Were Born as Miyamoto Musashi?');
  assert.equal(parsed.characters.length, 1);
  assert.equal(parsed.characters[0].id, 'musashi');
  assert.equal(parsed.locations[0].id, 'ganryu_beach');

  const spritePrompt = buildSpriteArtBridgePrompt(parsed.characters[0]);
  assert.ok(spritePrompt.includes('#00FF00'));
  assert.equal(auditBridgeExportSafety([], spritePrompt).sealed, true);
});

test('Offline Gemini Bridge parses markdown-fenced VO Script replies into timed segments', () => {
  const project = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  const prompt = buildScriptBridgePrompt(project);
  assert.equal(auditBridgeExportSafety([], prompt).sealed, true);

  const geminiScriptReply = `Here are your narration beats:\n\`\`\`json\n${JSON.stringify({
    segments: [
      {
        id: 1,
        sceneTitle: 'Cradle Clash',
        text: 'What if you were born so strong that even snakes became your morning toys?',
        deliveryStyle: 'playful documentary hook',
      },
      {
        id: 2,
        sceneTitle: 'Twelve Trials',
        text: 'Twelve impossible labors stood between you and legend, yet you never blinked once.',
        deliveryStyle: 'heroic crescendo',
      },
    ],
  })}\n\`\`\``;

  const segments = parseScriptBridgeResponse(geminiScriptReply, 145, true);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].sceneTitle, 'Cradle Clash');
  assert.ok(segments[0].durationSec > 2);
  assert.equal(segments[1].audioFileName, 'vo/seg_02.wav');
});

test('Protected Export Vault seals .zip bundles with zero skill-pack or .py exposure', () => {
  const project = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });

  const directive = buildProtectedBridgeDirective(project);
  const bundle = buildProjectZipBundle(project);

  assert.equal(bundle.sealed, true);
  assert.ok(bundle.fileNames.includes('bridge_handoff.txt'));
  assert.ok(!bundle.fileNames.some((n) => /\.py$|skill\.md|engine_v43/i.test(n)));

  const cleanAudit = auditBridgeExportSafety(bundle.fileNames, directive);
  assert.equal(cleanAudit.sealed, true);
  assert.equal(cleanAudit.leakedFiles.length, 0);
  assert.equal(cleanAudit.leakedPatterns.length, 0);

  // Guard must reject any accidental proprietary engine exposure
  const leakyAudit = auditBridgeExportSafety(
    [...bundle.fileNames, 'engine_v43/SKILL.md', 'scripts/engine.py'],
    `${directive}\npython3 engine_v43/scripts/engine.py`,
  );
  assert.equal(leakyAudit.sealed, false);
  assert.equal(leakyAudit.leakedFiles.length, 2);
  assert.ok(leakyAudit.leakedPatterns.length >= 2);
});

test('1-Prompt Hero Scout and Batch Art Pack stay sealed and parse Gemini numbered hero lists cleanly', () => {
  const onePrompt = buildOnePromptHeroScout();
  assert.ok(onePrompt.includes('20 numbered'));
  assert.equal(auditBridgeExportSafety([], onePrompt).sealed, true);

  const geminiNumberedList = [
    '### Three Kingdoms',
    '1. **What If You Were Born as Guan Yu?** — Swear the Peach Garden oath, cleave through five passes, and ride Red Hare, only to be undone by pride.',
    '2. **What If You Were Born as Zhuge Liang?** — Borrow 100,000 arrows in thick fog and outwit empires with a feather fan, yet never unite the realm.',
    '### Samurai & Japan',
    '3. What If You Were Born as Miyamoto Musashi? - Win 61 duels including one with a carved wooden oar, then retire to a cave to write.',
  ].join('\n');

  const ideas = parseHeroIdeaSuggestions(geminiNumberedList);
  assert.equal(ideas.length, 3);
  assert.equal(ideas[0].title, 'What If You Were Born as Guan Yu?');
  assert.equal(ideas[0].genre, 'Three Kingdoms');
  assert.ok(ideas[0].hook?.includes('Peach Garden'));
  assert.equal(ideas[2].genre, 'Samurai & Japan');

  assert.equal(extractHeroDisplayName('What If You Were Born as Cleopatra?'), 'Cleopatra');
  const starterBible = buildStarterStoryBibleFromIdea({
    index: 10,
    title: 'What If You Were Born as Cleopatra?',
    genre: 'Ancient Empires',
    hook: 'Speak nine languages, outmaneuver Rome, and defend Alexandria.',
  });
  assert.equal(starterBible.story_title, 'What If You Were Born as Cleopatra?');
  assert.equal(starterBible.characters.length, 4);
  assert.equal(starterBible.characters[0].name, 'Cleopatra');
  assert.equal(starterBible.locations.length, 4);

  const batchArt = buildBatchArtPrompts(HERCULES_STORY_BIBLE);
  assert.ok(batchArt.includes('#FF00FF'));
  assert.ok(batchArt.includes('#FFFFFF'));
  assert.equal(auditBridgeExportSafety([], batchArt).sealed, true);
});

test('Bulk Cast Art, Bulk 16:9 Scenes, and Voiceover Script prompts produce exact grid contact sheets and stay sealed', () => {
  assert.deepEqual(computeBulkGridSpec(4), { cols: 2, rows: 2, capacity: 4, label: '2×2' });
  assert.deepEqual(computeBulkGridSpec(5), { cols: 3, rows: 2, capacity: 6, label: '3×2' });
  assert.deepEqual(computeBulkGridSpec(9), { cols: 3, rows: 3, capacity: 9, label: '3×3' });

  const bulkCast = buildBulkCastArtPrompt(HERCULES_STORY_BIBLE);
  for (const character of HERCULES_STORY_BIBLE.characters) {
    assert.ok(bulkCast.includes(character.name), `Missing character ${character.name}`);
  }
  // Hercules cast includes green serpents / olive-wood club -> uniform sheet Magenta (#FF00FF)
  assert.ok(bulkCast.includes('#FF00FF'));
  assert.ok(bulkCast.includes('#FFFFFF'));
  assert.ok(bulkCast.includes('Row 1, Col 1'));
  assert.equal(auditBridgeExportSafety([], bulkCast).sealed, true);

  const bulkScenes = buildBulkBackgroundScenesPrompt(HERCULES_STORY_BIBLE);
  for (const loc of HERCULES_STORY_BIBLE.locations) {
    assert.ok(bulkScenes.includes(loc.name), `Missing location ${loc.name}`);
  }
  assert.ok(bulkScenes.includes('3 columns × 2 rows'));
  assert.ok(bulkScenes.includes('Row 2, Col 3'));
  assert.ok(bulkScenes.includes('EMPTY SOLID PURE WHITE'));
  assert.ok(bulkScenes.includes('16:9'));
  assert.equal(auditBridgeExportSafety([], bulkScenes).sealed, true);

  const baseProject = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  const project = {
    ...baseProject,
    vo: { ...baseProject.vo, segments: HERCULES_VO_SEGMENTS },
  };
  const cleanVoText = buildCleanVoiceoverText(project);
  assert.ok(cleanVoText.includes(HERCULES_VO_SEGMENTS[0].text));
  assert.ok(cleanVoText.includes(HERCULES_VO_SEGMENTS[HERCULES_VO_SEGMENTS.length - 1].text));
  assert.ok(!cleanVoText.includes('[Scene'));
  assert.ok(!cleanVoText.includes('AvEsLuTion'));

  const voPrompt = buildVoiceoverGenerationPrompt(project);
  assert.ok(/generate.+voiceover audio/i.test(voPrompt));
  assert.ok(/download link/i.test(voPrompt));
  assert.ok(voPrompt.includes('--- SPOKEN SCRIPT START ---'));
  assert.ok(voPrompt.includes(HERCULES_VO_SEGMENTS[0].text));
  assert.ok(!voPrompt.includes('[Scene'));
  assert.ok(!voPrompt.includes('"segments":'));
  assert.equal(auditBridgeExportSafety([], voPrompt).sealed, true);

  const launchUrl = buildGeminiLaunchUrl('Hello Gemini');
  assert.equal(launchUrl, 'https://gemini.google.com/app?prompt=Hello%20Gemini');
  assert.equal(buildGeminiLaunchUrl('x'.repeat(8000)), 'https://gemini.google.com/app');

  // Test All-in-One Episode Pack (Cast + Scenes + VO Script + Storyboard + Music) from Step 1
  const heroPrompt = buildHeroBridgePrompt('Three Kingdoms', 180, 145, 'Zhuge Liang');
  assert.ok(heroPrompt.includes('"segments"'));
  assert.ok(heroPrompt.includes('"shots"'));
  assert.ok(heroPrompt.includes('"music_acts"'));
  assert.equal(auditBridgeExportSafety([], heroPrompt).sealed, true);

  const zhugePackReply = JSON.stringify({
    story_title: 'What If You Were Born as Zhuge Liang?',
    premise: 'Outwit an entire empire with a feather fan and straw boats in dense river fog.',
    music_mood: 'suspense_dark',
    characters: [
      {
        id: 'zhuge_liang',
        name: 'Zhuge Liang',
        anatomy_or_species: 'Three Kingdoms strategist, 2D chibi',
        canonical_traits: ['calm smiling eyes', 'white feather fan'],
        headgear: 'tall Daoist silk guan cap',
        attire: 'flowing ivory and slate-blue scholar robe',
        signature_prop: 'white crane-feather fan',
        sources: [],
      },
    ],
    locations: [
      {
        id: 'yangtze_fog',
        name: 'Foggy Yangtze River',
        lighting: 'night',
        sources: [],
        architecture_and_landmarks: 'Misty river at dawn with silhouetted wooden straw-lined war barges.',
      },
    ],
    segments: [
      {
        id: 1,
        sceneTitle: 'Foggy Arrow Heist',
        text: 'What if you were born so clever that you stole one hundred thousand enemy arrows without firing a single shot?',
      },
      {
        id: 2,
        sceneTitle: 'Empty Fort Bluff',
        text: 'When an army of one hundred fifty thousand marches to your gate, you open the doors and calmly play the zither.',
      },
    ],
    music_acts: [{ start: 0, end: 40, mood: 'suspense_dark' }],
    shots: [
      { bg: 'yangtze_fog', actors: ['zhuge_liang'], location_tag: 'YANGTZE RIVER', callout: '100,000 ARROWS', motion: 'float' },
    ],
  });

  const parsedPack = parseEpisodePackResponse(zhugePackReply, 145, true);
  assert.equal(parsedPack.storyBible.story_title, 'What If You Were Born as Zhuge Liang?');
  assert.equal(parsedPack.segments?.length, 2);
  assert.equal(parsedPack.musicMood, 'suspense_dark');
  assert.equal(parsedPack.audioActs?.length, 1);
  assert.equal(parsedPack.shots?.length, 1);
  assert.equal(parsedPack.shots?.[0].bg, 'yangtze_fog');

  const sbPrompt = buildStoryboardBridgePrompt(project);
  assert.ok(sbPrompt.includes('"shots"'));
  assert.equal(auditBridgeExportSafety([], sbPrompt).sealed, true);
  const parsedSb = parseStoryboardBridgeResponse(
    JSON.stringify({ shots: [{ bg: 'thebes_nursery', actors: ['hercules'], motion: 'bounce' }] }),
    project,
  );
  assert.equal(parsedSb.shots.length, 1);

  const musicPrompt = buildMusicBridgePrompt(project);
  assert.ok(musicPrompt.includes('NO vocals'));
  assert.equal(auditBridgeExportSafety([], musicPrompt).sealed, true);
});

test('Contact-sheet grid detector accurately slices 3x2 white-gutter Gemini sheets and skips blank cells', () => {
  const w = 320;
  const h = 216;
  const buf = new Uint8ClampedArray(w * h * 4);

  // Fill entire canvas with solid white (#FFFFFF) gutters + outer margin
  for (let i = 0; i < buf.length; i += 4) {
    buf[i] = 255;
    buf[i + 1] = 255;
    buf[i + 2] = 255;
    buf[i + 3] = 255;
  }

  // Paint 5 rich storybook panels inside a 3x2 grid (leave Row 2, Col 3 blank white!)
  const colRanges = [
    [6, 102],
    [112, 208],
    [218, 314],
  ];
  const rowRanges = [
    [6, 102],
    [112, 208],
  ];
  const colors = [
    [35, 65, 130],
    [120, 170, 90],
    [190, 135, 60],
    [60, 45, 95],
    [160, 80, 50],
  ];

  let panelIdx = 0;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      if (panelIdx >= 5) continue; // Leave 6th cell blank white!
      const [cr, cg, cb] = colors[panelIdx++];
      for (let y = rowRanges[r][0]; y < rowRanges[r][1]; y++) {
        for (let x = colRanges[c][0]; x < colRanges[c][1]; x++) {
          const idx = (y * w + x) * 4;
          buf[idx] = cr;
          buf[idx + 1] = cg;
          buf[idx + 2] = cb;
          buf[idx + 3] = 255;
        }
      }
    }
  }

  const detected = detectContactSheetGrid(buf, w, h);
  assert.equal(detected.isGrid, true);
  assert.equal(detected.cols, 3);
  assert.equal(detected.rows, 2);
  assert.equal(detected.gutterColor, 'white');
  assert.equal(detected.cells.length, 6);
  assert.equal(detected.cells.filter((c) => !c.isBlankPlaceholder).length, 5);
  assert.equal(detected.cells[5].isBlankPlaceholder, true);

  const manualCells = buildManualGridCells(1920, 1080, 2, 2);
  assert.equal(manualCells.length, 4);
  assert.ok(manualCells[0].width > 900 && manualCells[0].height > 500);
});

test('Scene prompts enforce equal-row crosshairs, 2x2 batching works, and grid slicer handles uneven rows & 3+2 collages', () => {
  const fullScenePrompt = buildBulkBackgroundScenesPrompt(HERCULES_STORY_BIBLE);
  assert.ok(fullScenePrompt.includes('UNBROKEN EDGE-TO-EDGE CROSSHAIR DIVIDERS'));
  assert.ok(fullScenePrompt.includes('Row 1 height MUST strictly equal Row 2 height'));
  assert.equal(auditBridgeExportSafety([], fullScenePrompt).sealed, true);

  const batch2x2Prompt = buildBulkBackgroundSceneBatchPrompt(HERCULES_STORY_BIBLE, 0, 4);
  assert.ok(batch2x2Prompt.includes('2 columns × 2 rows'));
  assert.ok(!batch2x2Prompt.includes('EMPTY SOLID PURE WHITE'));
  assert.equal(auditBridgeExportSafety([], batch2x2Prompt).sealed, true);

  // 1) Uneven row heights in a 3x2 sheet (Row 1: 80px tall vs Row 2: 120px tall, blank 6th cell)
  const uw = 320;
  const uh = 224;
  const unevenBuf = new Uint8ClampedArray(uw * uh * 4).fill(255);
  const paintRect = (
    buf: Uint8ClampedArray,
    tw: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    rgb: [number, number, number],
  ) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const idx = (y * tw + x) * 4;
        buf[idx] = rgb[0];
        buf[idx + 1] = rgb[1];
        buf[idx + 2] = rgb[2];
        buf[idx + 3] = 255;
      }
    }
  };

  paintRect(unevenBuf, uw, 6, 6, 102, 86, [30, 80, 140]);
  paintRect(unevenBuf, uw, 112, 6, 208, 86, [50, 140, 90]);
  paintRect(unevenBuf, uw, 218, 6, 314, 86, [180, 120, 50]);
  paintRect(unevenBuf, uw, 6, 96, 102, 216, [90, 50, 120]);
  paintRect(unevenBuf, uw, 112, 96, 208, 216, [150, 60, 60]);

  const unevenDetected = detectContactSheetGrid(unevenBuf, uw, uh);
  assert.equal(unevenDetected.isGrid, true);
  assert.equal(unevenDetected.cols, 3);
  assert.equal(unevenDetected.rows, 2);
  assert.equal(unevenDetected.cells.filter((c) => !c.isBlankPlaceholder).length, 5);

  // 2) Asymmetrical 3-top + 2-bottom collage sheet (no continuous vertical gutter across rows)
  const cw = 320;
  const ch = 216;
  const collageBuf = new Uint8ClampedArray(cw * ch * 4).fill(255);
  // Row 1: 3 panels
  paintRect(collageBuf, cw, 6, 6, 102, 102, [40, 90, 160]);
  paintRect(collageBuf, cw, 112, 6, 208, 102, [60, 150, 80]);
  paintRect(collageBuf, cw, 218, 6, 314, 102, [190, 140, 60]);
  // Row 2: 2 wider panels separated cleanly in the middle
  paintRect(collageBuf, cw, 6, 112, 154, 208, [70, 55, 135]);
  paintRect(collageBuf, cw, 166, 112, 314, 208, [170, 75, 55]);

  const collageDetected = detectContactSheetGrid(collageBuf, cw, ch);
  assert.equal(collageDetected.isGrid, true);
  assert.equal(collageDetected.rows, 2);
  assert.equal(collageDetected.cells.filter((c) => !c.isBlankPlaceholder).length, 5);
});

test('AI Stage Placement Planner prompt & parser resolve locked scenes, cast, Studio FX, bubbles, props, and SFX while staying sealed', () => {
  const baseProject = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  const project = {
    ...baseProject,
    vo: { ...baseProject.vo, segments: HERCULES_VO_SEGMENTS },
  };

  const stagePrompt = buildStagePlacementPlanPrompt(project);
  assert.equal(auditBridgeExportSafety([], stagePrompt).sealed, true);
  assert.ok(stagePrompt.includes('thebes_nursery'));
  assert.ok(stagePrompt.includes('hercules'));
  assert.ok(stagePrompt.includes('callout_plot_twist'));
  assert.ok(stagePrompt.includes('callout_boom'));
  assert.ok(stagePrompt.includes('fx_anime_sweat'));
  assert.ok(stagePrompt.includes('fx_anime_anger'));
  assert.ok(stagePrompt.includes('speech_bubble'));
  assert.ok(stagePrompt.includes('vine_boom'));

  const mockReply = JSON.stringify({
    director_notes: 'Open tight on Baby Hercules before scaling to dual-hero action.',
    music_mood: 'epic_battle',
    music_acts: [
      { start: 0, end: 20, mood: 'playful_origin' },
      { start: 20, end: 60, mood: 'epic_battle' },
    ],
    shots: [
      {
        start: 0,
        end: 7.5,
        bg: 'thebes_nursery',
        location_tag: 'THEBES PALACE',
        transition: 'cut',
        fg_parallax: 'sparkles',
        camera: { preset: 'dramatic_push' },
        actors: [
          {
            id: 'baby_hercules',
            x: 680,
            y: 940,
            height: 990, // Should clamp to 800
            flip_x: false,
            motion: 'hop',
            emote: 'sparkle',
            glow: 0.7,
            lipsync: true,
          },
          {
            id: 'unknown_ghost_id', // Should fallback to first valid cast ID
            x: 1320,
            y: 940,
            height: 480,
            flip_x: true,
            motion: 'shiver',
            emote: 'sweat',
          },
        ],
        overlays: [
          {
            type: 'speech_bubble',
            text: 'OOOH, SHINY TOYS!',
            x: 920,
            y: 310,
            style: 'shout',
            tail: 'bottom-left',
            color: 'gold',
            scale: 1.1,
          },
          {
            type: 'graphic_asset',
            assetId: 'callout_boom',
            x: 1340,
            y: 260,
            size: 420,
          },
          {
            type: 'graphic_asset',
            assetId: 'fx_anime_sweat',
            x: 1410,
            y: 420,
            size: 120,
          },
          {
            type: 'prop_sticker',
            icon: '⚡',
            x: 420,
            y: 460,
            size: 130,
            rotation: -12,
            animation: 'float',
          },
        ],
      },
    ],
    sfx: [
      { t: 1.5, type: 'vine_boom', gain: 0.85 },
      { t: 999, type: 'nonexistent_sfx', gain: 0.5 },
    ],
    impacts: [{ t: 1.5, style: 'flash' }],
    shakes: [{ t: 1.5, frames: 8, amp: 16 }],
  });

  const parsed = parseStagePlacementPlanResponse(mockReply, project);
  assert.equal(parsed.summary.shotCount, 1);
  assert.equal(parsed.summary.actorPlacements, 2);
  assert.equal(parsed.summary.speechBubbles, 1);
  assert.equal(parsed.summary.graphicAssets, 2);
  assert.equal(parsed.summary.propStickers, 1);
  assert.equal(parsed.shots[0].actors[0].height, 800);
  assert.equal(parsed.shots[0].actors[1].id, HERCULES_STORY_BIBLE.characters[0].id);
  assert.equal(parsed.shots[0].actors[1].flip_x, true);
  assert.equal(parsed.shots[0].camera.preset, 'dramatic_push');

  const boomGraphic = parsed.shots[0].overlays?.find(
    (o) => o.type === 'graphic_asset' && o.assetId === 'callout_boom',
  );
  assert.ok(boomGraphic && boomGraphic.type === 'graphic_asset');
  assert.equal(boomGraphic.src, '/assets/callouts/boom.png');

  const sweatGraphic = parsed.shots[0].overlays?.find(
    (o) => o.type === 'graphic_asset' && o.assetId === 'fx_anime_sweat',
  );
  assert.ok(sweatGraphic && sweatGraphic.type === 'graphic_asset');
  assert.equal(sweatGraphic.src, '/assets/comic-fx/anime_sweat.svg');

  assert.equal(parsed.sfx.length, 1);
  assert.equal(parsed.sfx[0].type, 'vine_boom');
  assert.equal(parsed.impacts.length, 1);
  assert.equal(parsed.shakes.length, 1);
});

test('Audio envelope VAD and master-audio caption sync eliminate drift and parse .SRT subtitles', () => {
  // Synthesize 8.0s audio @ 8000 Hz:
  // 0.0-0.5s silence, 0.5-3.8s speech1, 3.8-4.3s pause valley (~4.05s), 4.3-7.5s speech2, 7.5-8.0s silence
  const rate = 8000;
  const totalSec = 8.0;
  const samples = new Float32Array(rate * totalSec);
  const fillTone = (startS: number, endS: number, amp = 0.45) => {
    const s0 = Math.floor(startS * rate);
    const s1 = Math.min(samples.length, Math.floor(endS * rate));
    for (let i = s0; i < s1; i++) {
      samples[i] = Math.sin((i / rate) * Math.PI * 2 * 220) * amp;
    }
  };
  fillTone(0.5, 3.8);
  fillTone(4.3, 7.5);

  const env = analyzeAudioEnvelope(samples, rate);
  assert.equal(env.durationSec, 8.0);
  assert.ok(env.speechStartSec >= 0.4 && env.speechStartSec <= 0.55);
  assert.ok(env.speechEndSec >= 7.45 && env.speechEndSec <= 7.65);
  assert.ok(env.pauseCenters.some((p) => p >= 3.85 && p <= 4.25));
  assert.equal(env.peaks120.length, 120);

  const segments = HERCULES_VO_SEGMENTS.slice(0, 2);
  const masterAligned = alignCaptionsToMasterAudio(segments, {
    totalDurationSec: env.durationSec,
    speechStartSec: env.speechStartSec,
    speechEndSec: env.speechEndSec,
    pauseCenters: env.pauseCenters,
    maxWords: 6,
    maxChars: 42,
    leadInMs: -35,
    offsetSec: 0,
    stretch: 1,
  });

  // Must start near actual speech onset (~0.45s), not 0.0s, and preserve 100% verbatim words
  assert.ok(masterAligned.captions[0].start >= 0.35);
  assert.ok(masterAligned.captions[masterAligned.captions.length - 1].end <= 7.65);
  const masterAudit = auditVerbatimCaptions(segments, masterAligned.captions);
  assert.equal(masterAudit.passed, true);
  assert.equal(masterAudit.overlaps, 0);

  // Offset nudge shifts captions cleanly forward
  const shifted = alignCaptionsToMasterAudio(segments, {
    totalDurationSec: env.durationSec,
    speechStartSec: env.speechStartSec,
    speechEndSec: env.speechEndSec,
    pauseCenters: env.pauseCenters,
    maxWords: 6,
    maxChars: 42,
    leadInMs: -35,
    offsetSec: 0.25,
    stretch: 1,
  });
  assert.ok(shifted.captions[0].start > masterAligned.captions[0].start + 0.15);

  // .SRT parser check
  const srt = [
    '1',
    '00:00:01,200 --> 00:00:03,400',
    'You were born strong.',
    '',
    '2',
    '00:00:03,800 --> 00:00:06,000',
    'Two serpents came at dawn.',
  ].join('\n');
  const parsedSrt = parseSrtOrVttCaptions(srt);
  assert.equal(parsedSrt.length, 2);
  assert.equal(parsedSrt[0].start, 1.2);
  assert.equal(parsedSrt[1].end, 6.0);
  assert.equal(parsedSrt[0].words.length, 4);
});

test('3s Scene Planner prompt & parser, multi-batch 3x3 prompts, and 6x6 sheet slicer work seamlessly', () => {
  assert.deepEqual(computeBulkGridSpec(36), { cols: 6, rows: 6, capacity: 36, label: '6×6' });
  const targets = computeRecommendedScenePlanTargets(81, 3);
  assert.equal(targets.batchCount, 3);
  assert.equal(targets.targetSceneCount, 27);

  const baseProject = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  const project = {
    ...baseProject,
    vo: { ...baseProject.vo, segments: HERCULES_VO_SEGMENTS },
  };

  const scenePrompt = buildDetailedScenePlanPrompt(project, 3, 2);
  assert.equal(auditBridgeExportSafety([], scenePrompt).sealed, true);
  assert.ok(scenePrompt.includes('EXACTLY 18'));
  assert.ok(scenePrompt.includes('~3s') || scenePrompt.includes('~3-Second'));

  // Mock 18 planned scenes + 12 cast sprites
  const fakeLocations = Array.from({ length: 18 }, (_, i) => ({
    id: `scene_${i + 1}`,
    name: `Scene ${i + 1}`,
    lighting: i % 3 === 0 ? 'night' : 'day',
    architecture_and_landmarks: `Angle ${i + 1} storybook hall.`,
  }));
  const fakeCharacters = Array.from({ length: 12 }, (_, i) => ({
    id: `hero_pose_${i + 1}`,
    name: `Hero Pose ${i + 1}`,
    base_character: 'Hercules',
    expression: `expr_${i + 1}`,
    emotion: 'heroic',
    action_pose: `pose_${i + 1}`,
    anatomy_or_species: 'Greek hero chibi',
    canonical_traits: ['curly brown hair'],
    headgear: 'none',
    attire: 'orange tunic',
    signature_prop: 'olive-wood club',
  }));
  const parsedPlan = parseDetailedScenePlanResponse(
    JSON.stringify({
      scene_pacing_sec: 3,
      locations: fakeLocations,
      characters: fakeCharacters,
    }),
    project,
    3,
  );
  assert.equal(parsedPlan.locations.length, 18);
  assert.equal(parsedPlan.batchCount, 2);
  assert.equal(parsedPlan.shots.length, 18);
  assert.equal(parsedPlan.shots[0].actors[0].enter_transition, 'fade');
  assert.equal(parsedPlan.shots[0].actors[0].fade_in, 0.35);

  const b2ScenePrompt = buildBulkBackgroundSceneBatchPrompt(
    { ...HERCULES_STORY_BIBLE, locations: parsedPlan.locations },
    9,
    9,
    2,
    2,
  );
  assert.ok(b2ScenePrompt.includes('SCENE BATCH 2 OF 2'));
  assert.ok(b2ScenePrompt.includes('3 columns × 3 rows'));
  assert.equal(auditBridgeExportSafety([], b2ScenePrompt).sealed, true);

  const b1CastPrompt = buildBulkCastBatchPrompt(
    { ...HERCULES_STORY_BIBLE, characters: parsedPlan.characters },
    0,
    9,
    1,
    2,
  );
  assert.ok(b1CastPrompt.includes('CAST CONTINUITY LOCK — BATCH 1 OF 2'));
  assert.ok(b1CastPrompt.includes('#FF00FF')); // global magenta lock preserved from olive-wood club
  assert.equal(auditBridgeExportSafety([], b1CastPrompt).sealed, true);

  // Test 6x6 (36-panel) white-gutter contact sheet auto-slicing!
  const side = 420;
  const buf6 = new Uint8ClampedArray(side * side * 4).fill(255);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      const x0 = 6 + c * 69;
      const y0 = 6 + r * 69;
      for (let y = y0; y < y0 + 62; y++) {
        for (let x = x0; x < x0 + 62; x++) {
          const idx = (y * side + x) * 4;
          buf6[idx] = 40 + c * 30;
          buf6[idx + 1] = 180;
          buf6[idx + 2] = 60 + r * 25;
          buf6[idx + 3] = 255;
        }
      }
    }
  }
  const detected6 = detectContactSheetGrid(buf6, side, side);
  assert.equal(detected6.isGrid, true);
  assert.equal(detected6.cols, 6);
  assert.equal(detected6.rows, 6);
  assert.equal(detected6.cells.length, 36);
});

test('Character fade-in and fade-out transitions compute eased opacity and motion cleanly', () => {
  const actor = {
    enter_transition: 'fade_pop' as const,
    exit_transition: 'slide_right' as const,
    fade_in: 0.4,
    fade_out: 0.4,
  };

  // Start of shot -> transparent & slightly popped down/scaled
  const startState = computeActorTransitionState(actor, 0.0, 3.0);
  assert.equal(startState.opacity, 0);
  assert.ok(startState.scale < 1);

  // Mid-shot -> 100% opaque, zero slide offset
  const midState = computeActorTransitionState(actor, 1.5, 3.0);
  assert.equal(midState.opacity, 1);
  assert.equal(midState.translateX, 0);
  assert.equal(midState.scale, 1);

  // Exiting shot -> fading out + sliding right
  const exitState = computeActorTransitionState(actor, 2.85, 3.0);
  assert.ok(exitState.opacity > 0 && exitState.opacity < 0.9);
  assert.ok(exitState.translateX > 0);

  // Instant mode ('none') -> full opacity even at t = 0
  const instantState = computeActorTransitionState(
    { enter_transition: 'none', exit_transition: 'none', fade_in: 0.4, fade_out: 0.4 },
    0.0,
    3.0,
  );
  assert.equal(instantState.opacity, 1);
});

test('Step 3 Master VO -> Step 4 Scene Plan -> Step 7 AI Stage Plan align 1-to-1 and support 9-shot batch merge', () => {
  const baseProject = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });

  const segments = HERCULES_VO_SEGMENTS.slice(0, 6);
  const masterAligned = alignCaptionsToMasterAudio(segments, {
    totalDurationSec: 54.0,
    speechStartSec: 0.4,
    speechEndSec: 53.6,
    maxWords: 6,
    maxChars: 38,
    leadInMs: -35,
    offsetSec: 0,
    stretch: 1,
  });

  let project = {
    ...baseProject,
    vo: {
      ...baseProject.vo,
      segments: masterAligned.updatedSegments,
      masterAudioFileName: 'hercules_vo.mp3',
      masterDurationSec: 54.0,
      speechStartSec: 0.4,
      speechEndSec: 53.6,
    },
    storyboard: {
      ...baseProject.storyboard,
      meta: { ...baseProject.storyboard.meta, duration: 54.0 },
      captions: masterAligned.captions,
    },
  };

  // Step 3 Music brief uses locked masterDurationSec
  const musicPrompt = buildMusicBridgePrompt(project);
  assert.ok(musicPrompt.includes('~54 seconds'));

  // Step 4 Scene Plan locks to 54.0s (2 batches = 18 scenes & 18 shots)
  const scenePrompt = buildDetailedScenePlanPrompt(project, 3);
  assert.ok(scenePrompt.includes('Step 4'));
  assert.ok(scenePrompt.includes('hercules_vo.mp3'));
  assert.ok(scenePrompt.includes('54.0s exact duration'));
  assert.ok(scenePrompt.includes('EXACTLY 18'));
  assert.ok(scenePrompt.includes('EXACTLY 18 contiguous'));
  assert.equal(auditBridgeExportSafety([], scenePrompt).sealed, true);

  const fakeLocations = Array.from({ length: 18 }, (_, i) => ({
    id: `scene_${String(i + 1).padStart(2, '0')}`,
    name: `Stage Scene ${i + 1}`,
    lighting: i % 3 === 0 ? 'night' : 'day',
    architecture_and_landmarks: `Angle ${i + 1} Ancient Greek stage.`,
  }));
  const fakeCharacters = Array.from({ length: 12 }, (_, i) => ({
    id: `hercules_pose_${i + 1}`,
    name: `Hercules Pose ${i + 1}`,
    base_character: 'Hercules',
    expression: `expr_${i + 1}`,
    emotion: 'heroic',
    action_pose: `pose_${i + 1}`,
    anatomy_or_species: 'Greek demigod chibi',
    canonical_traits: ['curly brown hair'],
    headgear: 'lion hood',
    attire: 'terracotta tunic',
    signature_prop: 'olive-wood club',
  }));
  // Deliberately give unscaled 2.5s shots (45s total) -> parser rescales cleanly to 54.0s
  const fakeShots = fakeLocations.map((loc, i) => ({
    shot_number: i + 1,
    start: i * 2.5,
    end: (i + 1) * 2.5,
    bg: loc.id,
    actors: [fakeCharacters[i % fakeCharacters.length].id],
    location_tag: `BEAT ${i + 1}`,
    scene_note: `Stage beat ${i + 1} visual intent`,
  }));

  const parsedScenePlan = parseDetailedScenePlanResponse(
    JSON.stringify({
      scene_pacing_sec: 3,
      locations: fakeLocations,
      characters: fakeCharacters,
      shots: fakeShots,
    }),
    project,
    3,
  );
  assert.equal(parsedScenePlan.shots.length, 18);
  assert.equal(parsedScenePlan.shots[0].start, 0);
  assert.equal(parsedScenePlan.shots[17].end, 54);
  assert.equal(parsedScenePlan.shots[0].notes, 'Stage beat 1 visual intent');

  // Apply Scene Plan onto project
  project = {
    ...project,
    storyBible: {
      ...project.storyBible,
      scene_pacing_sec: parsedScenePlan.scenePacingSec,
      locations: parsedScenePlan.locations,
      characters: parsedScenePlan.characters,
    },
    storyboard: {
      ...project.storyboard,
      shots: parsedScenePlan.shots,
    },
  };

  // Verify spoken window extraction matches locked captions
  const shot1Spoken = getSpokenTextForWindow(project, 0, 3);
  assert.ok(shot1Spoken.length > 0);
  assert.ok(shot1Spoken.toLowerCase().includes('hercules'));

  // Step 7 Stage Plan prompt in Full Mode locks 1-to-1 to all 18 Step 4 shots
  const stagePrompt = buildStagePlacementPlanPrompt(project, { lockScenePlanLayout: true });
  assert.ok(stagePrompt.includes('Step 7'));
  assert.ok(stagePrompt.includes('EXACTLY 18 shot(s)'));
  assert.ok(stagePrompt.includes('Shot 1 [0.00s–3.00s] | LOCKED bg: "scene_01"'));
  assert.ok(stagePrompt.includes('Shot 18 [51.00s–54.00s] | LOCKED bg: "scene_18"'));
  assert.ok(stagePrompt.includes('Stage beat 1 visual intent'));
  assert.ok(stagePrompt.includes('VO spoken:'));
  assert.ok(!stagePrompt.includes('Produce 6 to'));
  assert.equal(auditBridgeExportSafety([], stagePrompt).sealed, true);

  // Even if Gemini typos a bg or omits Shot 18, lockScenePlanLayout keeps all 18 planned timings & scenes intact
  const partialStageReply = JSON.stringify({
    director_notes: 'Aligned to all 18 Scene Plan beats.',
    shots: Array.from({ length: 17 }, (_, i) => ({
      shot_number: i + 1,
      start: 99, // should be overridden by locked Scene Plan start
      end: 105, // should be overridden by locked Scene Plan end
      bg: i === 0 ? 'wrong_hallucinated_bg' : fakeLocations[i].id,
      actors: [{ id: fakeCharacters[i % fakeCharacters.length].id, x: 640, y: 935, height: 620 }],
      overlays:
        i === 0
          ? [{ type: 'speech_bubble', text: 'BORN STRONG!', x: 960, y: 310, style: 'shout', tail: 'bottom-left', color: 'gold' }]
          : [],
    })),
    sfx: [{ t: 1.5, type: 'pop', gain: 0.7 }],
  });

  const parsedLockedStage = parseStagePlacementPlanResponse(partialStageReply, project, {
    lockScenePlanLayout: true,
  });
  assert.equal(parsedLockedStage.shots.length, 18);
  assert.equal(parsedLockedStage.shots[0].bg, 'scene_01');
  assert.equal(parsedLockedStage.shots[0].start, 0);
  assert.equal(parsedLockedStage.shots[0].end, 3);
  assert.equal(parsedLockedStage.shots[17].bg, 'scene_18');
  assert.equal(parsedLockedStage.shots[17].start, 51);
  assert.equal(parsedLockedStage.shots[17].end, 54);
  assert.equal(parsedLockedStage.alignment?.plannedShotCount, 18);
  assert.equal(parsedLockedStage.alignment?.matchedBgCount, 17);
  assert.equal(parsedLockedStage.alignment?.timingAligned, true);

  // Apply Stage Plan & verify Batch 2 (Shots 10..18) merges without disturbing Shots 1..9 or early SFX
  project = {
    ...project,
    storyboard: {
      ...project.storyboard,
      shots: parsedLockedStage.shots,
      sfx: parsedLockedStage.sfx,
    },
  };

  const batch2Prompt = buildStagePlacementPlanPrompt(project, {
    startShotIndex: 9,
    shotCount: 9,
    batchNumber: 2,
    totalBatches: 2,
    lockScenePlanLayout: true,
  });
  assert.ok(batch2Prompt.includes('Batch 2 of 2 (Shots 10–18 of 18)'));
  assert.ok(batch2Prompt.includes('EXACTLY 9 shot(s) matching Shots 10–18'));
  assert.ok(batch2Prompt.includes('Shot 10 [27.00s–30.00s] | LOCKED bg: "scene_10"'));
  assert.ok(!batch2Prompt.includes('Shot 1 [0.00s–3.00s]'));
  assert.equal(auditBridgeExportSafety([], batch2Prompt).sealed, true);

  const batch2Reply = JSON.stringify({
    shots: Array.from({ length: 9 }, (_, i) => ({
      shot_number: 10 + i,
      bg: fakeLocations[9 + i].id,
      actors: [{ id: fakeCharacters[(9 + i) % fakeCharacters.length].id, x: 1200, y: 935, height: 610 }],
      overlays:
        i === 0
          ? [{ type: 'graphic_asset', assetId: 'callout_plot_twist', x: 960, y: 260, size: 360 }]
          : [],
    })),
    sfx: [{ t: 28.5, type: 'vine_boom', gain: 0.8 }],
  });

  const mergedBatch2 = parseStagePlacementPlanResponse(batch2Reply, project, {
    startShotIndex: 9,
    shotCount: 9,
    batchNumber: 2,
    totalBatches: 2,
    lockScenePlanLayout: true,
  });
  assert.equal(mergedBatch2.shots.length, 18);
  // Shot 1 from Batch 1 untouched
  assert.equal(mergedBatch2.shots[0].overlays?.[0]?.type, 'speech_bubble');
  // Shot 10 updated by Batch 2
  assert.equal(mergedBatch2.shots[9].bg, 'scene_10');
  assert.equal(mergedBatch2.shots[9].actors[0].x, 1200);
  assert.equal(mergedBatch2.shots[9].overlays?.[0]?.type, 'graphic_asset');
  // Early SFX (1.5s) preserved + Batch 2 SFX (28.5s) added
  assert.equal(mergedBatch2.sfx.length, 2);
  assert.equal(mergedBatch2.sfx[0].t, 1.5);
  assert.equal(mergedBatch2.sfx[1].t, 28.5);
  assert.deepEqual(mergedBatch2.alignment?.batchRange, [10, 18]);
});

test('Acoustic DP sentence-to-pause caption aligner locks sentences strictly to speech windows without pause bleed or drift', () => {
  // Simulate 3-sentence voiceover across 2 segments with explicit 0.75s-0.85s acoustic silence valleys:
  // S1: 0.00 -> 3.00s (pause 3.00..3.85s)
  // S2: 3.85 -> 5.30s (pause 5.30..6.05s)
  // S3: 6.05 -> 12.00s (comma pause 8.50..8.85s)
  const sr = 8000;
  const totalSec = 12.2;
  const samples = new Float32Array(Math.round(sr * totalSec));
  const fillSpeech = (t0: number, t1: number) => {
    const i0 = Math.floor(t0 * sr);
    const i1 = Math.min(samples.length, Math.floor(t1 * sr));
    for (let i = i0; i < i1; i++) {
      samples[i] = Math.sin((2 * Math.PI * 260 * i) / sr) * 0.45;
    }
  };
  fillSpeech(0.0, 3.0);
  fillSpeech(3.85, 5.3);
  fillSpeech(6.05, 8.5);
  fillSpeech(8.85, 12.0);

  const env = analyzeAudioEnvelope(samples, sr);
  assert.ok(env.pauses.length >= 3, `expected >= 3 pauses, got ${env.pauses.length}`);

  const segs = [
    {
      id: 1,
      sceneTitle: 'Hook',
      text: 'What if you were born as Cleopatra the Seventh? Forget the Hollywood myths.',
      deliveryStyle: 'Heroic',
      gap_after: 0.4,
      durationSec: 6.0,
      silenceTrimmed: true,
    },
    {
      id: 2,
      sceneTitle: 'Rise',
      text: 'You speak nine ancient languages, and rule the richest empire on the Mediterranean.',
      deliveryStyle: 'Heroic',
      gap_after: 0.4,
      durationSec: 6.0,
      silenceTrimmed: true,
    },
  ];

  const aligned = alignCaptionsToMasterAudio(segs, {
    totalDurationSec: env.durationSec,
    speechStartSec: env.speechStartSec,
    speechEndSec: env.speechEndSec,
    pauses: env.pauses,
    maxWords: 6,
    maxChars: 38,
    leadInMs: -35,
  });

  const audit = auditVerbatimCaptions(segs, aligned.captions);
  assert.equal(audit.passed, true);
  assert.equal(audit.missingWords.length, 0);
  assert.equal(audit.overlaps, 0);

  // Sentence 2 ("Forget the Hollywood myths.") must start right when speech resumes (~3.85s), NOT during the 3.00-3.85s silence!
  const s2Chunk = aligned.captions.find((c) => c.text.includes('Forget'));
  assert.ok(s2Chunk, 'expected Sentence 2 caption chunk');
  assert.ok(
    s2Chunk.start >= 3.7 && s2Chunk.start <= 4.0,
    `Sentence 2 should start near 3.85s, got ${s2Chunk.start}s`,
  );
  assert.ok(
    s2Chunk.end >= 5.15 && s2Chunk.end <= 5.45,
    `Sentence 2 should end near 5.30s, got ${s2Chunk.end}s`,
  );

  // Segment 2 ("You speak nine...") must start right at 6.05s, NOT bleed into 5.30-6.05s silence!
  const seg2First = aligned.captions.find((c) => c.seg_id === 2);
  assert.ok(seg2First, 'expected Segment 2 caption chunk');
  assert.ok(
    seg2First.start >= 5.9 && seg2First.start <= 6.2,
    `Segment 2 should start near 6.05s, got ${seg2First.start}s`,
  );
});

test('Episode Package ZIP includes captions.srt, README_HOW_TO_USE.txt, and master voiceover while staying sealed', () => {
  const baseProject = createBlankProjectFromPreset('greek_myth', {
    title: HERCULES_STORY_BIBLE.story_title,
    premise: 'Born with impossible strength.',
    storyBible: HERCULES_STORY_BIBLE,
  });

  const captions = [
    {
      seg_id: 1,
      start: 0.25,
      end: 2.5,
      text: 'You are born in Thebes.',
      words: [
        { w: 'You', start: 0.25, end: 0.7 },
        { w: 'are', start: 0.7, end: 1.1 },
        { w: 'born', start: 1.1, end: 1.6 },
        { w: 'in', start: 1.6, end: 1.9 },
        { w: 'Thebes.', start: 1.9, end: 2.5 },
      ],
    },
    {
      seg_id: 2,
      start: 62.125,
      end: 65.0,
      text: '',
      words: [
        { w: 'Twelve', start: 62.125, end: 63.5 },
        { w: 'labors.', start: 63.5, end: 65.0 },
      ],
    },
  ];

  const srt = buildCaptionsSrt(captions);
  assert.ok(srt.includes('00:00:00,250 --> 00:00:02,500'));
  assert.ok(srt.includes('You are born in Thebes.'));
  assert.ok(srt.includes('00:01:02,125 --> 00:01:05,000'));
  assert.ok(srt.includes('Twelve labors.'));

  const projectWithMasterVo = {
    ...baseProject,
    vo: {
      ...baseProject.vo,
      masterAudioDataUrl: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEA',
      masterAudioFileName: 'hercules_master.wav',
    },
    storyboard: {
      ...baseProject.storyboard,
      captions,
    },
  };

  const bundle = buildProjectZipBundle(projectWithMasterVo);
  assert.equal(bundle.sealed, true);
  assert.ok(bundle.fileNames.includes('README_HOW_TO_USE.txt'));
  assert.ok(bundle.fileNames.includes('captions.srt'));
  assert.ok(bundle.fileNames.includes('vo/master_voiceover.wav'));
  assert.ok(!bundle.fileNames.some((n) => /\.py$|skill\.md|engine_v43/i.test(n)));
});

test('Bulk sprite alpha presets and mergeAlphaCleanConfig clamp parameters safely without mutating base config', () => {
  assert.equal(BULK_ALPHA_PRESETS.length, 4);
  for (const preset of BULK_ALPHA_PRESETS) {
    const merged = mergeAlphaCleanConfig(DEFAULT_ALPHA_CONFIG, preset.patch);
    assert.ok(merged.tolerance >= 10 && merged.tolerance <= 50, `Invalid tolerance in ${preset.id}`);
    assert.ok(merged.erosion >= 0 && merged.erosion <= 3, `Invalid erosion in ${preset.id}`);
    assert.ok(merged.feather >= 0 && merged.feather <= 3, `Invalid feather in ${preset.id}`);
    assert.ok(merged.despill >= 0 && merged.despill <= 1, `Invalid despill in ${preset.id}`);
  }

  const clampedHigh = mergeAlphaCleanConfig(DEFAULT_ALPHA_CONFIG, {
    mode: 'green',
    tolerance: 99,
    erosion: 9,
    feather: 8,
    despill: 2.5,
  });
  assert.equal(clampedHigh.mode, 'green');
  assert.equal(clampedHigh.tolerance, 50);
  assert.equal(clampedHigh.erosion, 3);
  assert.equal(clampedHigh.feather, 3);
  assert.equal(clampedHigh.despill, 1);
  assert.equal(clampedHigh.pocketThreshold, DEFAULT_ALPHA_CONFIG.pocketThreshold);

  const clampedLow = mergeAlphaCleanConfig(DEFAULT_ALPHA_CONFIG, {
    tolerance: -5,
    erosion: -2,
    feather: -1,
    despill: -0.4,
  });
  assert.equal(clampedLow.tolerance, 10);
  assert.equal(clampedLow.erosion, 0);
  assert.equal(clampedLow.feather, 0);
  assert.equal(clampedLow.despill, 0);
  assert.equal(DEFAULT_ALPHA_CONFIG.tolerance, 28);
});

test('Speech Bubble Studio speaker placement, VO dialogue extractor, overlay resize math, and comic prop filtering work accurately', () => {
  const leftActor = { id: 'cleopatra', x: 460, y: 940, height: 580 };
  const pLeft = computeSpeakerBubblePlacement(leftActor, 0);
  assert.ok(pLeft.x > leftActor.x && pLeft.x <= 1660);
  assert.ok(pLeft.y >= 130 && pLeft.y < leftActor.y - leftActor.height);
  assert.equal(pLeft.tail, 'bottom-left');

  const rightActor = { id: 'caesar', x: 1480, y: 940, height: 580 };
  const pRight = computeSpeakerBubblePlacement(rightActor, 0);
  assert.ok(pRight.x < rightActor.x && pRight.x >= 260);
  assert.equal(pRight.tail, 'bottom-right');

  const pFree = computeSpeakerBubblePlacement(undefined, 2);
  assert.ok(pFree.x >= 260 && pFree.x <= 1660);
  assert.ok(pFree.y >= 150 && pFree.y <= 720);

  const sampleCaptions = [
    { start: 0.0, end: 1.5, text: 'Welcome to Alexandria!', words: [], seg_id: 1 },
    { start: 1.5, end: 3.1, text: 'Wait until you see the golden throne room in ancient Egypt.', words: [], seg_id: 1 },
    { start: 5.0, end: 7.0, text: 'Outside this shot window', words: [], seg_id: 2 },
  ];
  const suggestions = extractShotDialogueSuggestions(sampleCaptions, 0, 3.2, 4);
  assert.equal(suggestions.length, 2);
  assert.equal(suggestions[0], 'Welcome to Alexandria!');
  assert.ok(suggestions[1].endsWith('…'));

  const bubbleResized = computeOverlayResizePatch(
    { type: 'speech_bubble', text: 'Hi', x: 960, y: 260, style: 'speech', tail: 'bottom-left', color: 'white', scale: 1 },
    1,
    130,
    130,
  );
  assert.deepEqual(bubbleResized, { scale: 1.5 });

  const stickerClamped = computeOverlayResizePatch(
    { type: 'prop_sticker', icon: '👑', x: 960, y: 300, size: 120 },
    120,
    500,
    500,
  );
  assert.deepEqual(stickerClamped, { size: 280 });

  const catalog = [
    { id: 'imperial_crown', label: 'Imperial Crown', category: 'royalty', tags: ['queen', 'gold'] },
    { id: 'gladius_sword', label: 'Hero Blade', category: 'action', tags: ['sword', 'battle'] },
    { id: 'comic_alert', label: 'Shock Alert!', category: 'reactions', tags: ['gasp', 'surprise'] },
  ];
  assert.equal(filterComicProps(catalog, 'royalty', '').length, 1);
  assert.equal(filterComicProps(catalog, 'all', 'battle')[0].id, 'gladius_sword');
  assert.equal(filterComicProps(catalog, 'reactions', 'crown').length, 0);
  assert.equal(SPEECH_BUBBLE_PALETTES.length, 6);
  assert.equal(getBubblePalette('crimson').id, 'crimson');
});

test('Parsers accept Gemini alias keys (script_beats, cast_sprites, overlay kind/bubbleStyle/propId) and punctuate starter hero titles', () => {
  const episodeJson = JSON.stringify({
    story_title: 'What If You Were Born as Sun Wukong',
    characters: [{ id: 'wukong', name: 'Sun Wukong', attire: 'golden armor' }],
    locations: [{ id: 'mtn', name: 'Flower-Fruit Mountain', lighting: 'day' }],
    script_beats: [
      { id: 1, title: 'Birth', spoken_vo: 'You hatch from a glowing stone boulder atop the peak.' },
      { id: 2, title: 'Staff', spoken_vo: 'You lift the ten-thousand-pound golden pillar.' },
    ],
  });
  const pack = parseEpisodePackResponse(episodeJson);
  assert.equal(pack.segments?.length, 2);
  assert.ok(pack.segments?.[0].text.includes('glowing stone boulder'));

  const baseProject = createBlankProjectFromPreset('three_kingdoms', {
    title: 'What If You Were Born as Sun Wukong',
    premise: 'Step into the sandals of Sun Wukong.',
    storyBible: pack.storyBible,
  });
  assert.ok(baseProject.vo.segments[0].text.startsWith('What If You Were Born as Sun Wukong? Step into'));

  const scenePlanJson = JSON.stringify({
    scenes: [
      { id: 's1', name: 'Peak', description: 'Misty peak' },
      { id: 's2', name: 'Palace', description: 'Undersea palace' },
    ],
    cast_sprites: [
      { id: 'wukong_grin', character_id: 'wukong', label: 'Sun Wukong Grin', pose: 'confident' },
    ],
  });
  const planned = parseDetailedScenePlanResponse(scenePlanJson, baseProject);
  assert.equal(planned.locations.length, 2);
  assert.equal(planned.characters.length, 1);
  assert.equal(planned.characters[0].name, 'Sun Wukong Grin');
  assert.equal(planned.characters[0].action_pose, 'confident');

  const stageJson = JSON.stringify({
    shots: [
      {
        bg: 's1',
        actors: [{ id: 'wukong_grin', x: 960, y: 740 }],
        overlays: [
          { kind: 'speech_bubble', text: 'I AM THE MONKEY KING!', bubbleStyle: 'burst', bubblePalette: 'paper', x: 960, y: 240 },
          { kind: 'prop_sticker', propId: 'imperial_crown', badge: 'glow', x: 960, y: 180 },
          { kind: 'callout', text: 'FLOWER-FRUIT MOUNTAIN', x: 420, y: 180 },
        ],
      },
    ],
  });
  const staged = parseStagePlacementPlanResponse(stageJson, baseProject);
  assert.equal(staged.shots[0].overlays?.length, 3);
  const bubble = staged.shots[0].overlays?.[0];
  assert.equal(bubble?.type, 'speech_bubble');
  if (bubble?.type === 'speech_bubble') {
    assert.equal(bubble.style, 'shout');
    assert.equal(bubble.color, 'cream');
  }
  const sticker = staged.shots[0].overlays?.[1];
  assert.equal(sticker?.type, 'prop_sticker');
  if (sticker?.type === 'prop_sticker') {
    assert.equal(sticker.propId, 'imperial_crown');
    assert.equal(sticker.badge, 'glow');
  }
});

test('Stage Planning parser resolves vector prop aliases, preserves diecut/comic badges, bubble animation/speakerId, and string camera presets', () => {
  const base = createBlankProjectFromPreset('greek_myth', {
    title: 'Hercules Stage Test',
    premise: 'Twelve labors in chibi cinema.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  base.vo.segments = HERCULES_VO_SEGMENTS;
  const stageJson = JSON.stringify({
    shots: [
      {
        shot_number: 1,
        bg: base.storyboard.shots[0].bg,
        camera: 'dramatic_push',
        transition: 'zoom_punch',
        fg_parallax: 'speedlines',
        actors: [
          { id: base.storyboard.shots[0].actors[0].id, x: 620, y: 938, height: 620, motion: 'leap', emote: 'sparkle' },
        ],
        overlays: [
          {
            type: 'speech_bubble',
            text: 'WATCH THIS!',
            x: 1120,
            y: 300,
            style: 'shout',
            color: 'crimson',
            rotation: -6,
            animation: 'shake',
            speakerId: base.storyboard.shots[0].actors[0].id,
            at: 0.4,
          },
          {
            type: 'prop_sticker',
            propId: 'star_sparkle',
            badge: 'diecut',
            x: 420,
            y: 410,
            size: 120,
          },
          {
            type: 'prop_sticker',
            icon: '👑',
            badge: 'sticker',
            x: 1500,
            y: 420,
          },
        ],
      },
    ],
  });

  const parsed = parseStagePlacementPlanResponse(stageJson, base, { lockScenePlanLayout: true });
  const shot0 = parsed.shots[0];
  assert.equal(shot0.camera.preset, 'dramatic_push');
  assert.deepEqual(shot0.camera.zoom, [1.0, 1.24]);
  assert.equal(shot0.transition, 'zoom_punch');
  assert.equal(shot0.fg_parallax, 'speedlines');

  const bubble = shot0.overlays?.find((o) => o.type === 'speech_bubble');
  assert.ok(bubble && bubble.type === 'speech_bubble');
  assert.equal(bubble.animation, 'shake');
  assert.equal(bubble.rotation, -6);
  assert.equal(bubble.speakerId, base.storyboard.shots[0].actors[0].id);
  assert.equal(bubble.at, 0.4);

  const stickers = (shot0.overlays || []).filter((o) => o.type === 'prop_sticker');
  assert.equal(stickers.length, 2);
  if (stickers[0].type === 'prop_sticker' && stickers[1].type === 'prop_sticker') {
    assert.equal(stickers[0].propId, 'sparkle_star');
    assert.equal(stickers[0].badge, 'diecut');
    assert.equal(stickers[1].propId, 'imperial_crown');
    assert.equal(stickers[1].badge, 'diecut');
  }
});

test('buildSmartAutoStagePlan produces 1-to-1 Scene Plan aligned choreography with grounded actors, bubbles, stickers, and SFX', () => {
  const base = createBlankProjectFromPreset('greek_myth', {
    title: 'Hercules Auto Stage Test',
    premise: 'Twelve labors in chibi cinema.',
    storyBible: HERCULES_STORY_BIBLE,
  });
  base.vo.segments = HERCULES_VO_SEGMENTS;
  const plan = buildSmartAutoStagePlan(base);
  assert.equal(plan.shots.length, base.storyboard.shots.length);
  assert.equal(plan.alignment?.timingAligned, true);
  assert.equal(plan.alignment?.matchedBgCount, base.storyboard.shots.length);
  assert.ok(plan.summary.speechBubbles >= 1);
  assert.ok(plan.summary.propStickers >= base.storyboard.shots.length);
  assert.ok(plan.summary.sfxCount >= base.storyboard.shots.length);
  for (const shot of plan.shots) {
    assert.ok(shot.actors.every((a) => a.y >= 780 && a.y <= 960));
    if (shot.actors.length >= 2) {
      assert.equal(shot.actors[1].flip_x, true);
    }
  }
});

test('stageFrameMath computes exact camera pans/transitions, all actor motions without bounce hijack, overlay timing, shakes, impacts, and duplicate-word wrapping', () => {
  const camStart = computeShotCameraTransform(
    {
      camera: { zoom: [1.0, 1.15], pan_x: [-40, 40], pan_y: [10, -10], ease: 'ease_out' },
      transition: 'whip_right',
    },
    0.04,
    4.0,
  );
  assert.ok(camStart.panX < -80, 'whip_right should apply horizontal entry impulse');
  assert.ok(camStart.entryBlurPx > 1, 'whip_right should apply entry motion blur');

  const camEnd = computeShotCameraTransform(
    {
      camera: { zoom: [1.0, 1.15], pan_x: [-40, 40], pan_y: [10, -10], ease: 'ease_out' },
      transition: 'whip_right',
    },
    4.0,
    4.0,
  );
  assert.equal(Number(camEnd.zoom.toFixed(2)), 1.15);
  assert.equal(Number(camEnd.panX.toFixed(1)), 40);
  assert.equal(Number(camEnd.panY.toFixed(1)), -10);
  assert.equal(camEnd.entryBlurPx, 0);

  // Explicit motion="breathe" with legacy bounce=true must NOT hijack into violent hopping
  const breatheMotion = computeActorMotionState({ motion: 'breathe', bounce: true, flip_x: false }, 0.45, 0.5, false);
  assert.equal(breatheMotion.translateY, 0);
  assert.notEqual(breatheMotion.scaleY, 1);

  const leapMid = computeActorMotionState({ motion: 'leap', flip_x: false }, 1.0, 0.5, false);
  assert.ok(leapMid.translateY <= -50);
  assert.ok(leapMid.rotateDeg > 5);

  const walkStart = computeActorMotionState({ motion: 'walk_in_left', flip_x: false }, 0.1, 0.0, false);
  assert.equal(walkStart.translateX, -140);

  const delayedHidden = computeOverlayTimingState(
    { type: 'speech_bubble', text: 'BOOM', x: 960, y: 300, style: 'shout', tail: 'none', color: 'gold', at: 0.5 },
    0.2,
  );
  assert.equal(delayedHidden.visible, false);
  const delayedPop = computeOverlayTimingState(
    { type: 'speech_bubble', text: 'BOOM', x: 960, y: 300, style: 'shout', tail: 'none', color: 'gold', at: 0.5 },
    0.68,
  );
  assert.equal(delayedPop.visible, true);
  assert.ok(delayedPop.popScale > 1.0);

  const shake = computeShakeOffset([{ t: 2.0, frames: 10, amp: 18 }], 2.05);
  assert.equal(shake.active, true);
  const impact = computeImpactFlash([{ t: 2.0, style: 'flash' }], 2.04);
  assert.ok(impact && impact.style === 'flash' && impact.intensity > 0.7);

  // Duplicate-word wrapping must preserve remaining words accurately
  const wrapped = wrapTextToLines(
    'the king met the king of the sky',
    110,
    (s) => s.length * 10,
    3,
  );
  assert.equal(wrapped.join(' '), 'the king met the king of the sky');
  assert.equal(resolveVectorPropMeta('star_sparkle')?.id, 'sparkle_star');
  assert.equal(normalizePropStickerBadge('sticker', true), 'diecut');
});

test('Rebuilt Sun Wukong working sample has real narrated VO, 9 grounded Stage Planned shots, facing flips, vector props, SFX, and synced captions', () => {
  const samplePath = path.resolve(process.cwd(), 'public/samples/sun_wukong_working_sample.json');
  const sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));

  assert.ok(sample.vo.masterAudioDataUrl.startsWith('data:audio/wav;base64,'));
  assert.ok(sample.vo.masterDurationSec >= 35, `Expected full narrated VO >= 35s, got ${sample.vo.masterDurationSec}`);
  assert.equal(sample.storyboard.shots.length, 9);
  assert.equal(Object.keys(sample.sets).length, 9);
  assert.equal(Object.keys(sample.sprites).length, 9);
  assert.ok(sample.storyboard.sfx.length >= 12);
  assert.ok(sample.storyboard.impacts.length >= 4);
  assert.ok(sample.storyboard.shakes.length >= 3);
  assert.ok(sample.storyboard.captions.length >= 18);

  const presets = new Set<string>();
  const parallaxes = new Set<string>();
  for (const shot of sample.storyboard.shots) {
    assert.ok(shot.end - shot.start >= 3.0, `Shot ${shot.bg} should be >= 3s`);
    presets.add(shot.camera.preset || '');
    parallaxes.add(shot.fg_parallax || '');
    for (const actor of shot.actors) {
      assert.ok(actor.y >= 780 && actor.y <= 960, `Actor ${actor.id} y=${actor.y} must be grounded or elevated cleanly`);
    }
    if (shot.actors.length >= 2) {
      assert.equal(shot.actors[1].flip_x, true, `2nd actor in ${shot.bg} should face left toward hero`);
    }
    for (const ov of shot.overlays || []) {
      if (ov.type === 'prop_sticker') {
        assert.ok(ov.propId && resolveVectorPropMeta(ov.propId), `Valid propId required on ${shot.bg}`);
        assert.ok(['diecut', 'comic', 'glow', 'clean'].includes(ov.badge || ''), `Valid badge required on ${shot.bg}`);
      }
    }
  }
  assert.ok(presets.size >= 5, 'Expected rich camera preset variety across shots');
  assert.ok(parallaxes.size >= 5, 'Expected rich parallax atmosphere variety across shots');
});

test('Windows offline packager resolves win32/posix Python, blocks secrets/scratch assets, emits CRLF .bat launchers, and creates valid DEFLATE PKZIP', () => {
  const winPy = getPythonCandidates('win32');
  assert.equal(winPy[0].cmd, 'python');
  assert.equal(winPy[1].cmd, 'py');
  assert.deepEqual(winPy[1].prefixArgs, ['-3']);
  const linuxPy = getPythonCandidates('linux');
  assert.equal(linuxPy[0].cmd, 'python3');

  // Strict security & cleanliness filters
  assert.equal(shouldIncludeInWindowsOfflinePackage('.env'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('.env.local'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('.env.example'), true);
  assert.equal(shouldIncludeInWindowsOfflinePackage('.git/config'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('node_modules/express/index.js'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('engine_v43/scripts/__pycache__/engine.cpython-311.pyc'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('assets/aistudio/image_123.png'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('assets/sfx/boom.wav'), true);
  assert.equal(shouldIncludeInWindowsOfflinePackage('samples/sun_wukong_working_sample.json'), true);

  // CRLF Windows launcher checks (zero npm install, runs server.cjs)
  const startBat = buildStartStudioBat();
  assert.ok(startBat.includes('\r\n'), 'start_chibi_studio.bat must use Windows CRLF line endings');
  assert.ok(!/[^\r]\n/.test(startBat), 'start_chibi_studio.bat must not contain bare LF newlines');
  assert.ok(startBat.includes('server.cjs'));
  assert.ok(startBat.includes('NODE_ENV=production'));
  assert.ok(!startBat.includes('npm install'));

  const setupBat = buildSetupMp4RendererBat();
  assert.ok(setupBat.includes('\r\n') && !/[^\r]\n/.test(setupBat));
  assert.ok(setupBat.includes('pycairo'));

  const readme = buildWindowsReadmeTxt({ builtAtIso: '2026-12-05T00:00:00.000Z' });
  assert.ok(readme.includes('\r\n') && !/[^\r]\n/.test(readme));
  assert.ok(readme.includes('start_chibi_studio.bat'));

  // Pure cross-platform DEFLATE PKZIP builder verification
  const textPayload = Buffer.from('AvEsLuTion Offline Studio '.repeat(40), 'utf8');
  const zipBuf = buildDeflateZip([
    { name: 'AvEsLuTion_Chibi_Studio_Windows/README.txt', data: textPayload },
    { name: 'AvEsLuTion_Chibi_Studio_Windows/tiny.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
  ]);
  // Local header signature PK\x03\x04 and EOCD signature PK\x05\x06
  assert.equal(zipBuf.readUInt32LE(0), 0x04034b50);
  assert.equal(zipBuf.readUInt32LE(zipBuf.length - 22), 0x06054b50);
  assert.equal(zipBuf.readUInt16LE(zipBuf.length - 12), 2);
  // Text file should have been compressed with DEFLATE (method 8)
  assert.equal(zipBuf.readUInt16LE(8), 8);
  assert.ok(zipBuf.length < textPayload.length, 'DEFLATE should compress repetitive text payload');
});

test('serverSecurity: vault path inspection blocks traversal, dotfiles, double-encoding, and malformed URLs', () => {
  // Normal routes pass
  assert.deepEqual(inspectVaultRequestPath('/'), { malformed: false, blocked: false, normalizedPath: '/' });
  assert.deepEqual(inspectVaultRequestPath('/api/health'), {
    malformed: false,
    blocked: false,
    normalizedPath: '/api/health',
  });
  assert.equal(inspectVaultRequestPath('/.env.example').blocked, false);

  // Malformed percent-encoding returns malformed: true (400 instead of 500 crash)
  const badPct = inspectVaultRequestPath('/%E0%A4%A');
  assert.equal(badPct.malformed, true);
  assert.equal(badPct.blocked, true);

  // Proprietary engine, nested encoding, backslashes, secrets, server code, and offline releases are blocked
  for (const blockedPath of [
    '/engine_v43/scripts/engine.py',
    '/%2565ngine_v43/scripts/engine.py',
    '/\\engine_v43\\SKILL.md',
    '/INTEGRITY_SHA256',
    '/.env',
    '/.env.local',
    '/.git/config',
    '/server.ts',
    '/server.cjs',
    '/package.json',
    '/release_windows_offline/AvEsLuTion_Chibi_Studio_Windows_Offline.zip',
    '/anything/script.py',
  ]) {
    const res = inspectVaultRequestPath(blockedPath);
    assert.equal(res.blocked, true, `Expected ${blockedPath} to be blocked`);
  }
});

test('serverSecurity: resolveConfinedAssetPath confines /assets/ lookups and blocks traversal', () => {
  const rootDir = '/workspace/app';
  const existing = new Set([
    path.resolve(rootDir, 'public', 'assets', 'fx', 'pow.png'),
    path.resolve(rootDir, 'dist', 'assets', 'fx', 'boom.png'),
    path.resolve(rootDir, '.env'),
  ]);
  const existsFn = (p: string) => existing.has(p);

  assert.equal(
    resolveConfinedAssetPath(rootDir, '/assets/fx/pow.png', existsFn),
    path.resolve(rootDir, 'public', 'assets', 'fx', 'pow.png'),
  );
  assert.equal(
    resolveConfinedAssetPath(rootDir, '/assets/fx/boom.png', existsFn),
    path.resolve(rootDir, 'dist', 'assets', 'fx', 'boom.png'),
  );

  // Path traversal attempts must return null even if target exists
  assert.equal(resolveConfinedAssetPath(rootDir, '/assets/../../.env', existsFn), null);
  assert.equal(resolveConfinedAssetPath(rootDir, '/assets/..\\..\\.env', existsFn), null);
  assert.equal(resolveConfinedAssetPath(rootDir, '/assets/fx/pow.png\0.txt', existsFn), null);
  assert.equal(resolveConfinedAssetPath(rootDir, '/etc/passwd', existsFn), null);
});

test('serverSecurity: clampRenderBounds and resolveSafeClipPath enforce safe upper bounds and workDir confinement', () => {
  const clamped = clampRenderBounds(9999999, 500);
  assert.equal(clamped.duration, 900);
  assert.equal(clamped.fps, 60);
  assert.equal(clamped.totalFrames, 54000);

  const fallback = clampRenderBounds('not-a-number', undefined);
  assert.equal(fallback.duration, 60);
  assert.equal(fallback.fps, 30);

  const workDir = '/tmp/aveslution-job/work';
  const safe = resolveSafeClipPath(workDir, '../../evil', 2);
  assert.ok(safe);
  assert.equal(safe.safeId, 3);
  assert.equal(safe.clipPath, path.resolve(workDir, 'clip_03.wav'));
  assert.ok(safe.clipPath.startsWith(path.resolve(workDir) + path.sep));
});

test('zip export: handles malformed data URLs safely, preserves true image extensions, sanitizes names, and deduplicates master VO', () => {
  assert.equal(dataUrlToBytes('data:text/plain,%E0%A4%A'), null);
  assert.equal(dataUrlToBytes('not-a-data-url'), null);

  const proj = createHerculesSampleProject();
  const fakeJpg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64')}`;
  const fakePng = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64')}`;
  const fakeMp3 = `data:audio/mpeg;base64,${Buffer.from('ID3fakevo').toString('base64')}`;

  proj.sets = {
    '../evil_scene': {
      id: '../evil_scene',
      name: 'Evil Scene',
      lighting: 'day',
      source: 'uploaded',
      dataUrl: fakeJpg,
    },
  };
  proj.sprites = {
    hero_idle: {
      id: 'hero_idle',
      label: 'Hero',
      source: 'uploaded',
      cleanDataUrl: fakePng,
      config: DEFAULT_ALPHA_CONFIG,
      audit: {
        passed: true,
        status: 'PASS',
        keyDetected: 'green',
        rimSpillPixels: 0,
        rimSpillPct: 0,
        whiteHaloPct: 0,
        eyeZonePreserved: true,
        trappedPocketsRemoved: 0,
        notes: [],
      },
    },
  };
  proj.vo.masterAudioDataUrl = fakeMp3;
  proj.vo.masterAudioFileName = 'master.mp3';
  // Mirror masterAudioDataUrl onto segment 0 (matching App.tsx upload behavior)
  proj.vo.segments[0].audioDataUrl = fakeMp3;
  proj.vo.segments[0].audioFileName = '../../dup.mp3';

  const bundle = buildProjectZipBundle(proj);
  assert.equal(bundle.sealed, true);
  assert.ok(bundle.fileNames.includes('sets/evil_scene.jpg'), 'JPEG set should keep .jpg extension and sanitized name');
  assert.ok(bundle.fileNames.includes('sprites/hero_idle.png'), 'PNG sprite should keep .png extension');
  assert.ok(bundle.fileNames.includes('vo/master_voiceover.mp3'), 'Master VO should be included once');
  const voFiles = bundle.fileNames.filter((n) => n.startsWith('vo/'));
  assert.equal(voFiles.length, 1, 'Mirrored master VO on segment 0 must not be duplicated in ZIP');
  assert.ok(
    bundle.fileNames.includes('episode.manifest.json'),
    'Episode ZIP bundle must emit lightweight episode.manifest.json',
  );
});

test('G-02 parity: TypeScript stageStoryboardForEngine matches Python schema_adapter.py 1-to-1', () => {
  const rootDir = process.cwd();
  const sampleFixture = {
    meta: {
      title: 'Parity Smoke Test',
      slug: 'parity_smoke',
      duration: 12,
      fps: 30,
      music_mood: 'playful_origin',
      captions_mode: 'karaoke',
      vignette: 0.25,
    },
    audio_acts: [
      { start: 0, end: 6, mood: 'suspense_dark' },
      { start: 6, end: 12, mood: 'triumphant_finale' },
    ],
    sfx: [
      { t: 1.0, type: 'vine_boom', gain: 0.9 },
      { t: 3.5, type: 'sword_slash', gain: 0.8 },
      { t: 6.0, type: 'sparkle_ting', gain: 0.7 },
      { t: 9.0, type: 'sad_trombone', gain: 0.7 },
    ],
    impacts: [
      { t: 1.0, style: 'flash' },
      { t: 4.0, style: 'none' },
    ],
    captions: [{ start: 0.2, end: 2.0, text: 'Hello world', words: [], seg_id: 1 }],
    shots: [
      {
        start: 0,
        end: 6,
        bg: 'palace_day',
        transition: 'whip_pan',
        fg_parallax: 'sparkles',
        camera: { zoom: [1.0, 1.06] },
        actors: [
          { id: 'hero_idle', x: 640, y: 780, height: 420, flip_x: true, motion: 'shiver', emote: 'none' },
          { id: 'rival_mad', x: 1280, y: 780, height: 420, motion: 'bounce', emote: 'anger' },
        ],
        overlays: [
          { type: 'corkboard_pin', note: 'dropped for engine' },
          { type: 'sfx_burst', text: 'BOOM!', x: 960, y: 300, color: 'red' },
          { type: 'sfx_burst', text: 'POW!', x: 500, y: 300, color: 'gold' },
          {
            type: 'graphic_asset',
            assetId: 'boom',
            src: '/assets/callouts/../../etc/passwd',
            label: 'Blocked',
            category: 'callout',
            x: 200,
            y: 200,
            size: 160,
          },
        ],
      },
      {
        start: 6,
        end: 12,
        bg: 'missing_bg',
        transition: 'cut',
        fg_parallax: 'none',
        camera: { zoom: [1.0, 1.0] },
        actors: [{ id: 'hero_idle', x: 960, y: 780, height: 440, motion: 'breathe', emote: 'sparkle' }],
        overlays: [],
      },
    ],
  };

  const writtenSprites = { hero_idle: '/tmp/hero_idle.png', rival_mad: '/tmp/rival_mad.png' };
  const writtenSets = { palace_day: '/tmp/palace_day.jpg' };
  const tsStaged = stageStoryboardForEngine(sampleFixture, writtenSprites, writtenSets, rootDir);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-parity-'));
  try {
    const inPath = path.join(tmpDir, 'in.json');
    const outPath = path.join(tmpDir, 'out.json');
    fs.writeFileSync(inPath, JSON.stringify(sampleFixture, null, 2));

    const res = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/schema_adapter.py'),
        '--in',
        inPath,
        '--out',
        outPath,
        '--sprites-json',
        JSON.stringify(writtenSprites),
        '--sets-json',
        JSON.stringify(writtenSets),
        '--root-dir',
        rootDir,
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(res.status, 0, `schema_adapter.py failed: ${res.stderr}`);
    assert.match(res.stderr, /\[PROVENANCE\] script=.*sha256=[a-f0-9]{64}/);
    assert.match(res.stderr, /\[CARDINALITY:schema_adapter\] Total 2 = Matched 1 \+ Unmatched 1/);

    const pyStaged = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.deepEqual(pyStaged, tsStaged);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('G-02 & G-06 headless: check_env.py and headless_runner.py --validate-only pass cleanly', () => {
  const rootDir = process.cwd();
  const envRes = spawnSync(
    'python3',
    [path.resolve(rootDir, 'engine_v43/scripts/check_env.py'), '--json'],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
  );
  assert.equal(envRes.status, 0, `check_env.py failed: ${envRes.stderr}`);
  const envReport = JSON.parse(envRes.stdout);
  assert.equal(envReport.ok, true);
  assert.equal(envReport.integrity.ok, true);

  const tmpEp = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-ep-smoke-'));
  try {
    const proj = createHerculesSampleProject();
    const manifest = buildEpisodeManifest(proj, { updatedBy: 'gemini-agent' });
    fs.writeFileSync(path.join(tmpEp, 'episode.manifest.json'), JSON.stringify(manifest, null, 2));
    fs.writeFileSync(path.join(tmpEp, 'storyboard.json'), JSON.stringify(proj.storyboard, null, 2));

    const runRes = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/headless_runner.py'),
        '--episode-dir',
        tmpEp,
        '--assets-dir',
        path.resolve(rootDir, 'shared_assets'),
        '--validate-only',
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(runRes.status, 0, `headless_runner.py failed: ${runRes.stderr}`);
    assert.match(runRes.stderr, /\[PROVENANCE\]/);
    assert.match(runRes.stderr, /\[CARDINALITY:headless_runner\]/);

    const receipt = JSON.parse(runRes.stdout);
    assert.equal(receipt.qa.missingCaptionWords, 0);
    assert.equal(receipt.qa.captionOverlaps, 0);
    assert.equal(receipt.qa.integritySha256Pass, true);
    assert.ok(fs.existsSync(path.join(tmpEp, 'work/staged_storyboard.json')));
  } finally {
    fs.rmSync(tmpEp, { recursive: true, force: true });
  }
});

test('G-03 & G-01 helpers: episode manifest, Drive MIME hygiene, slug/fileId guards, and Python zipfile.testzip()', () => {
  assert.equal(sanitizeEpisodeSlug('What If Cleopatra VII?!'), 'what_if_cleopatra_vii');
  assert.equal(sanitizeEpisodeSlug('../evil/path'), 'evil_path');
  assert.equal(isValidDriveFileId('1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS'), true);
  assert.equal(isValidDriveFileId('../etc/passwd'), false);
  assert.equal(isValidDriveRootFolderId('root'), true);
  assert.equal(isValidDriveRootFolderId('1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS'), true);
  assert.equal(isValidDriveRootFolderId('../root'), false);
  assert.equal(parseDriveFolderId('root'), 'root');
  assert.equal(
    parseDriveFolderId('https://drive.google.com/drive/folders/1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS?usp=sharing'),
    '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS',
  );
  assert.equal(
    parseDriveFolderId('https://drive.google.com/drive/u/0/folders/1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS'),
    '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS',
  );
  assert.equal(
    parseDriveFolderId('https://drive.google.com/open?id=1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS'),
    '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS',
  );
  assert.equal(parseDriveFolderId('https://evil.example.com/drive/folders/1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS'), null);
  assert.equal(sanitizeDriveFolderName('My Chibi Studio / 2026: Episodes'), 'My Chibi Studio 2026 Episodes');
  assert.equal(sanitizeDriveFolderName('..'), '');
  assert.equal(resolveDriveUploadMime('agent.md'), 'application/x-markdown');
  assert.equal(resolveDriveUploadMime('index.html'), 'application/octet-stream');
  assert.equal(resolveDriveUploadMime('config.toml'), 'application/toml');
  assert.equal(inspectVaultRequestPath('/server/driveClient.ts').blocked, true);

  const proj = createHerculesSampleProject();
  const manifest = buildEpisodeManifest(proj);
  assert.equal(manifest.schemaVersion, '4.3.1');
  assert.ok(JSON.stringify(manifest).length < 50_000, 'Manifest must stay lightweight (<50 KB)');
  assert.equal(JSON.stringify(manifest).includes('data:image'), false);

  const bundle = buildProjectZipBundle(proj);
  const tmpZip = path.join(os.tmpdir(), `chibi-zip-test-${Date.now()}.zip`);
  try {
    fs.writeFileSync(tmpZip, bundle.bytes);
    const pyCheck = spawnSync(
      'python3',
      [
        '-c',
        `import zipfile, json
with zipfile.ZipFile(${JSON.stringify(tmpZip)}, 'r') as zf:
    assert zf.testzip() is None
    m = json.loads(zf.read('episode.manifest.json'))
    assert m['schemaVersion'] == '4.3.1'
    for info in zf.infolist():
        assert info.external_attr == 0x20, f"bad attr {info.external_attr}"
print("OK")`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(pyCheck.status, 0, `Python zipfile check failed: ${pyCheck.stderr}`);
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('v4.3.3 closed-loop patch: Dockerfile, STUDIO_MANIFEST driveFolderIds, real caption/SRT gates, and real ffmpeg LUFS measurement', () => {
  const rootDir = process.cwd();

  // 1) Root Dockerfile contract
  const dockerfile = fs.readFileSync(path.resolve(rootDir, 'Dockerfile'), 'utf8');
  for (const token of [
    'node:20-slim',
    'python3',
    'python3-pip',
    'ffmpeg',
    'libcairo2-dev',
    'pkg-config',
    'fontconfig',
    'fonts-liberation',
    'fonts-noto-cjk',
    'engine_v43/requirements.txt',
    '/usr/local/share/fonts/studio',
    'fc-cache -f',
    'npm ci',
    'npm run build',
    'PYTHONDONTWRITEBYTECODE=1',
    'start:prod',
  ]) {
    assert.ok(dockerfile.includes(token), `Dockerfile missing required token: ${token}`);
  }

  // 2) STUDIO_MANIFEST.json permanent driveRootFolderId + folders name map (no stale hardcoded subfolder IDs)
  const studioManifest = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'STUDIO_MANIFEST.json'), 'utf8'),
  );
  assert.equal(studioManifest.studioVersion, '4.3.5');
  assert.equal(studioManifest.driveRootFolderId, '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS');
  assert.equal(studioManifest.dockerfile, 'Dockerfile.studio');
  assert.deepEqual(studioManifest.folders, {
    engine: 'engine_v43',
    sharedAssets: 'shared_assets',
    fonts: 'shared_assets/fonts',
    episodes: 'episodes',
    archive: '99_Archive',
  });
  assert.equal(
    'driveFolderIds' in studioManifest,
    false,
    'STUDIO_MANIFEST.json must not retain stale hardcoded subfolder IDs in driveFolderIds',
  );

  // 3) Real headless_runner.py SRT output + real missing-word & overlap gates
  const tmpEp = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-v433-gates-'));
  try {
    const proj = createHerculesSampleProject();
    const manifest = buildEpisodeManifest(proj, { updatedBy: 'gemini-agent' });
    fs.writeFileSync(path.join(tmpEp, 'episode.manifest.json'), JSON.stringify(manifest, null, 2));
    fs.writeFileSync(path.join(tmpEp, 'storyboard.json'), JSON.stringify(proj.storyboard, null, 2));

    // Passing case -> writes output/captions.srt and populates artifacts.captionsSrt
    const okRes = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/headless_runner.py'),
        '--episode-dir',
        tmpEp,
        '--assets-dir',
        path.resolve(rootDir, 'shared_assets'),
        '--validate-only',
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(okRes.status, 0, `expected validate-only pass: ${okRes.stderr}`);
    const okReceipt = JSON.parse(okRes.stdout);
    assert.ok(okReceipt.artifacts.captionsSrt, 'RENDER_RECEIPT.json must include artifacts.captionsSrt');
    const srtText = fs.readFileSync(path.join(tmpEp, 'output/captions.srt'), 'utf8');
    assert.match(srtText, /00:00:\d\d,\d\d\d --> 00:00:\d\d,\d\d\d/);

    // Missing caption words gate -> MUST fail with non-zero missingCaptionWords
    fs.writeFileSync(
      path.join(tmpEp, 'vo_manifest.json'),
      JSON.stringify({
        segments: [
          {
            id: 1,
            text: 'Unrepresented phantom narration words missing from captions completely',
          },
        ],
      }),
    );
    const missingRes = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/headless_runner.py'),
        '--episode-dir',
        tmpEp,
        '--assets-dir',
        path.resolve(rootDir, 'shared_assets'),
        '--validate-only',
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(missingRes.status, 1, 'expected missing caption words to fail gate');
    const missingReceipt = JSON.parse(missingRes.stdout);
    assert.ok(missingReceipt.qa.missingCaptionWords > 0);
    assert.equal(missingReceipt.status, 'failed');

    // Overlapping captions gate -> MUST fail with captionOverlaps > 0
    fs.rmSync(path.join(tmpEp, 'vo_manifest.json'), { force: true });
    const badSb = structuredClone(proj.storyboard);
    badSb.captions = [
      { seg_id: 1, start: 0.0, end: 3.0, text: 'First overlapping caption', words: [] },
      { seg_id: 1, start: 2.0, end: 4.0, text: 'Second overlapping caption', words: [] },
    ];
    fs.writeFileSync(path.join(tmpEp, 'storyboard.json'), JSON.stringify(badSb, null, 2));
    const overlapRes = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/headless_runner.py'),
        '--episode-dir',
        tmpEp,
        '--assets-dir',
        path.resolve(rootDir, 'shared_assets'),
        '--validate-only',
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(overlapRes.status, 1, 'expected overlapping captions to fail gate');
    const overlapReceipt = JSON.parse(overlapRes.stdout);
    assert.ok(overlapReceipt.qa.captionOverlaps > 0);
    assert.equal(overlapReceipt.status, 'failed');

    // 4) Real LUFS measurement via ffmpeg -af ebur128 (never hardcoded -14.0)
    const testWav = path.join(tmpEp, 'tone.wav');
    const wavRes = spawnSync(
      'ffmpeg',
      ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1:sample_rate=44100', '-af', 'volume=0.1', testWav],
      { encoding: 'utf8' },
    );
    assert.equal(wavRes.status, 0, `ffmpeg tone gen failed: ${wavRes.stderr}`);
    const lufsRes = spawnSync(
      'python3',
      [
        '-c',
        `import sys, pathlib
sys.path.insert(0, ${JSON.stringify(path.resolve(rootDir, 'engine_v43/scripts'))})
import headless_runner
val = headless_runner.measure_audio_lufs(pathlib.Path(${JSON.stringify(testWav)}))
assert isinstance(val, float), f"expected float, got {val!r}"
assert val != -14.0 and -48.0 < val < -35.0, f"unexpected LUFS {val}"
print(val)`,
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(lufsRes.status, 0, `measure_audio_lufs failed: ${lufsRes.stderr}`);
  } finally {
    fs.rmSync(tmpEp, { recursive: true, force: true });
  }
});

test('v4.3.4 closed-loop patch: 2-actor mutual eye-line parity (nat 1 & -1), _norm_coord/scale/speech parity, alpha hair zone, and <6 MB preview cap', () => {
  const rootDir = process.cwd();

  // 1) TS <-> Python 1-to-1 parity for 2-character mutual eye-line, _norm_coord, scale->height, and speech->speech_bubble
  const spriteFacings: Record<string, 1 | -1> = {
    hero_right: 1,
    rival_right: 1,
    elder_left: -1,
    guard_left: -1,
  };
  const fixture = {
    meta: { title: 'v4.3.4 Parity', slug: 'v434_parity', duration: 180, fps: 30, music_mood: 'epic_battle' },
    audio_acts: [],
    sfx: [],
    impacts: [],
    captions: [],
    shots: [
      // Shot 1: Both naturalFacing = 1, deliberately backwards in input -> must face each other
      {
        start: 0,
        end: 4,
        bg: 'hall',
        actors: [
          { id: 'hero_right', x: 0.25, y: 0.85, scale: 0.6, flip_x: true, motion: 'breathe', emote: 'none' },
          { id: 'rival_right', x: 0.75, y: 0.85, scale: 0.5, flip_x: false, motion: 'hop', emote: 'anger' },
        ],
        overlays: [
          { type: 'speech', text: 'Face me!', x: 0.5, y: 0.25, style: 'shout', tail: 'bottom-left', color: 'gold' },
          { type: 'sfx_burst', text: 'WHOOSH!', x: [0.2, 0.8], y: [0.3, 0.4], color: 'red' },
        ],
      },
      // Shot 2: Both naturalFacing = -1 (artwork faces LEFT by default) -> left must flip_x=true (facing=-1), right flip_x=false (facing=1)
      {
        start: 4,
        end: 8,
        bg: 'hall',
        actors: [
          // Listed right-first in array to verify sorting by x (1320 > 520)
          { id: 'guard_left', x: 1320, y: 920, scale: 1.5, flip_x: true, motion: 'breathe', emote: 'none' },
          { id: 'elder_left', x: [0.2, 0.3], y: 920, scale: 0.2, flip_x: false, motion: 'breathe', emote: 'none' },
        ],
        overlays: [
          { type: 'speech_bubble', text: 'Pixel stays pixel', x: 960, y: 260, style: 'speech', tail: 'none', color: 'white' },
        ],
      },
      // Shot 3: lockFacing: true preserves intentional back-turned drama on left actor while right actor still faces left
      {
        start: 8,
        end: 12,
        bg: 'hall',
        actors: [
          { id: 'hero_right', x: 500, y: 920, height: 540, flip_x: true, lockFacing: true, motion: 'breathe', emote: 'none' },
          { id: 'rival_right', x: 1400, y: 920, height: 540, flip_x: false, motion: 'breathe', emote: 'none' },
        ],
        overlays: [],
      },
    ],
  };

  const writtenSprites = {
    hero_right: '/tmp/hero_right.png',
    rival_right: '/tmp/rival_right.png',
    elder_left: '/tmp/elder_left.png',
    guard_left: '/tmp/guard_left.png',
  };
  const writtenSets = { hall: '/tmp/hall.jpg' };

  const tsStaged = stageStoryboardForEngine(fixture, writtenSprites, writtenSets, rootDir, spriteFacings);

  // Verify Shot 1 (naturalFacing: 1, normalized coords, scale->height, speech->speech_bubble)
  assert.equal(tsStaged.shots[0].actors[0].x, 480);
  assert.equal(tsStaged.shots[0].actors[0].y, 918);
  assert.equal(tsStaged.shots[0].actors[0].height, 576); // round(0.6 * 960)
  assert.equal(tsStaged.shots[0].actors[0].flip_x, false);
  assert.equal(tsStaged.shots[0].actors[0].facing, 1);

  assert.equal(tsStaged.shots[0].actors[1].x, 1440);
  assert.equal(tsStaged.shots[0].actors[1].height, 480); // round(0.5 * 960)
  assert.equal(tsStaged.shots[0].actors[1].flip_x, true);
  assert.equal(tsStaged.shots[0].actors[1].facing, -1);

  assert.equal(tsStaged.shots[0].overlays[0].type, 'speech_bubble');
  assert.equal(tsStaged.shots[0].overlays[0].x, 960);
  assert.equal(tsStaged.shots[0].overlays[0].y, 270);
  assert.equal(tsStaged.shots[0].overlays[1].type, 'comic_sfx');
  assert.deepEqual(tsStaged.shots[0].overlays[1].x, [384, 1536]);
  assert.deepEqual(tsStaged.shots[0].overlays[1].y, [324, 432]);

  // Verify Shot 2 (naturalFacing: -1, clamped scale->height, keyframe x, pixel preservation)
  assert.equal(tsStaged.shots[1].actors[0].id, 'guard_left');
  assert.equal(tsStaged.shots[1].actors[0].x, 1320); // > 1.0 pixel preserved
  assert.equal(tsStaged.shots[1].actors[0].height, 780); // clamped max from 1.5 * 960
  assert.equal(tsStaged.shots[1].actors[0].flip_x, false); // right actor w/ nat -1 already faces left
  assert.equal(tsStaged.shots[1].actors[0].facing, 1);

  assert.equal(tsStaged.shots[1].actors[1].id, 'elder_left');
  assert.deepEqual(tsStaged.shots[1].actors[1].x, [384, 576]);
  assert.equal(tsStaged.shots[1].actors[1].height, 320); // clamped min from 0.2 * 960
  assert.equal(tsStaged.shots[1].actors[1].flip_x, true); // left actor w/ nat -1 must flip to face right
  assert.equal(tsStaged.shots[1].actors[1].facing, -1);
  assert.equal(tsStaged.shots[1].overlays[0].x, 960);
  assert.equal(tsStaged.shots[1].overlays[0].y, 260);

  // Verify Shot 3 (lockFacing: true respected)
  assert.equal(tsStaged.shots[2].actors[0].flip_x, true);
  assert.equal(tsStaged.shots[2].actors[0].facing, -1);
  assert.equal(tsStaged.shots[2].actors[1].flip_x, true);
  assert.equal(tsStaged.shots[2].actors[1].facing, -1);

  // Run Python schema_adapter.py and assert 100% deep equality with TS!
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chibi-v434-parity-'));
  try {
    const inPath = path.join(tmpDir, 'in.json');
    const outPath = path.join(tmpDir, 'out.json');
    fs.writeFileSync(inPath, JSON.stringify(fixture, null, 2));
    const pyRes = spawnSync(
      'python3',
      [
        path.resolve(rootDir, 'engine_v43/scripts/schema_adapter.py'),
        '--in',
        inPath,
        '--out',
        outPath,
        '--sprites-json',
        JSON.stringify(writtenSprites),
        '--sets-json',
        JSON.stringify(writtenSets),
        '--sprite-facings-json',
        JSON.stringify(spriteFacings),
        '--root-dir',
        rootDir,
      ],
      { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
    );
    assert.equal(pyRes.status, 0, `schema_adapter.py failed: ${pyRes.stderr}`);
    const pyStaged = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    assert.deepEqual(pyStaged, tsStaged);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2) Stage Planning prompt & parser enforce 2-character mutual eye-line
  const sampleProj = createHerculesSampleProject();
  const charIds = Object.keys(sampleProj.sprites);
  if (charIds.length >= 2) {
    sampleProj.sprites[charIds[0]] = { ...sampleProj.sprites[charIds[0]], naturalFacing: -1 };
    sampleProj.sprites[charIds[1]] = { ...sampleProj.sprites[charIds[1]], naturalFacing: 1 };
    const stagePrompt = buildStagePlacementPlanPrompt(sampleProj);
    assert.ok(stagePrompt.includes('2-CHARACTER MUTUAL EYE-LINE RULE'));
    const parsedStage = parseStagePlacementPlanResponse(
      JSON.stringify({
        shots: [
          {
            shot_number: 1,
            bg: sampleProj.storyboard.shots[0].bg,
            actors: [
              { id: charIds[0], x: 520, y: 920, height: 560, flip_x: false },
              { id: charIds[1], x: 1380, y: 920, height: 560, flip_x: false },
            ],
          },
        ],
      }),
      sampleProj,
      { lockScenePlanLayout: false },
    );
    assert.equal(parsedStage.shots[0].actors[0].flip_x, true, 'Left actor with naturalFacing=-1 must flip_x=true');
    assert.equal(parsedStage.shots[0].actors[1].flip_x, true, 'Right actor with naturalFacing=1 must flip_x=true');
  }

  // 3) alpha_auditor.py expanded white/silver hair highlight zone (cy = 0.04..0.56)
  const auditorSrc = fs.readFileSync(path.resolve(rootDir, 'engine_v43/scripts/alpha_auditor.py'), 'utf8');
  assert.ok(
    auditorSrc.includes('in_eye_zone = (0.18 <= cx <= 0.82) and (0.04 <= cy <= 0.56)'),
    'alpha_auditor.py must expand protected head/eye/hair highlight zone to cy=0.04..0.56',
  );

  // 4) headless_runner.py duration-aware Drive preview cap (<6.0 MB for >90s videos)
  const previewCheck = spawnSync(
    'python3',
    [
      '-c',
      `import sys, pathlib
sys.path.insert(0, ${JSON.stringify(path.resolve(rootDir, 'engine_v43/scripts'))})
import headless_runner
short_cmd = headless_runner.build_drive_preview_ffmpeg_cmd(pathlib.Path('in.mp4'), pathlib.Path('out.mp4'), 60.0)
long_cmd = headless_runner.build_drive_preview_ffmpeg_cmd(pathlib.Path('in.mp4'), pathlib.Path('out.mp4'), 180.0)
assert 'scale=960:-2' in short_cmd and '28' in short_cmd and '96k' in short_cmd
assert 'scale=640:-2' in long_cmd and '33' in long_cmd and '64k' in long_cmd and '+faststart' in long_cmd
print('OK')`,
    ],
    { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } },
  );
  assert.equal(previewCheck.status, 0, `Drive preview command check failed: ${previewCheck.stderr}`);

  // 5) STUDIO_MANIFEST.json + agent.md subfolder fallback documentation & root Dockerfile presence
  const manifestJson = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'STUDIO_MANIFEST.json'), 'utf8'));
  assert.ok(
    typeof manifestJson.driveFolderResolutionNote === 'string' &&
      manifestJson.driveFolderResolutionNote.includes('parentId = root'),
  );
  const agentMd = fs.readFileSync(path.resolve(rootDir, 'agent.md'), 'utf8');
  assert.ok(agentMd.includes('parentId = root'));
  assert.ok(fs.existsSync(path.resolve(rootDir, 'Dockerfile')));
});

test('Audit regression: ZIP README uses live STUDIO_VERSION and server.ts tracks all 17 engine scripts & real QA gates', () => {
  const rootDir = path.resolve(process.cwd());

  // 1) ZIP README_HOW_TO_USE.txt must use live STUDIO_VERSION (not hardcoded v4.3.1)
  const sample = createHerculesSampleProject();
  const bundle = buildProjectZipBundle(sample);
  const zipText = new TextDecoder().decode(bundle.bytes);
  assert.ok(
    zipText.includes(`Episode Package Guide (v${STUDIO_VERSION})`),
    `ZIP README must include live version v${STUDIO_VERSION}`,
  );

  // 2) server.ts must verify all 17 scripts in engine_v43/scripts/, Pillow dep, duration-aware preview, and real QA gates
  const serverSrc = fs.readFileSync(path.resolve(rootDir, 'server.ts'), 'utf8');
  const scriptFiles = fs
    .readdirSync(path.resolve(rootDir, 'engine_v43/scripts'))
    .filter((f) => f.endsWith('.py'))
    .sort();
  assert.equal(scriptFiles.length, 17);
  for (const scriptName of scriptFiles) {
    assert.ok(
      serverSrc.includes(`'${scriptName}'`),
      `server.ts CORE_ENGINE_SCRIPTS must include ${scriptName}`,
    );
  }
  assert.ok(serverSrc.includes("{ mod: 'PIL', pkg: 'Pillow' }"), 'server.ts must check Pillow dep');
  assert.ok(serverSrc.includes("scale=640:-2"), 'server.ts Drive preview must be duration-aware');
  assert.ok(serverSrc.includes("ebur128"), 'server.ts must measure real LUFS via ffmpeg ebur128');
  assert.ok(serverSrc.includes("alpha_auditor.py"), 'server.ts must run real alpha_auditor.py gate');
});

test('Windows & macOS Portable editions: launchers, USB runtime/node detection, .venv isolation, POSIX 0755 ZIP mode, and vault security', () => {
  assert.equal(WINDOWS_PORTABLE_ZIP_NAME, 'AvEsLuTion_Chibi_Studio_Windows_Portable.zip');
  assert.equal(MACOS_PORTABLE_ZIP_NAME, 'AvEsLuTion_Chibi_Studio_macOS_Portable.zip');

  // Windows Portable launcher checks
  const winStart = buildStartStudioBat();
  assert.ok(winStart.includes('runtime\\node\\node.exe'), 'Windows launcher must detect portable runtime\\node\\node.exe');
  assert.ok(winStart.includes('PYTHONDONTWRITEBYTECODE=1'));
  const winSetup = buildSetupMp4RendererBat();
  assert.ok(winSetup.includes('.venv\\Scripts\\python.exe'), 'Windows setup must create portable .venv');
  assert.ok(winSetup.includes('engine_v43\\requirements.txt'));

  // macOS Portable launcher & README checks (strictly LF, no CRLF)
  const macStart = buildStartStudioMacCommand();
  assert.ok(macStart.startsWith('#!/usr/bin/env bash\n'));
  assert.ok(!macStart.includes('\r'), 'macOS .command launcher must use LF-only line endings');
  assert.ok(macStart.includes('runtime/node/bin/node'), 'macOS launcher must detect portable runtime/node/bin/node');
  assert.ok(macStart.includes('/opt/homebrew/bin') && macStart.includes('/usr/local/bin'));
  assert.ok(macStart.includes('server.cjs') && !macStart.includes('npm install'));

  const macSetup = buildSetupMp4RendererMacCommand();
  assert.ok(macSetup.startsWith('#!/usr/bin/env bash\n'));
  assert.ok(!macSetup.includes('\r'), 'macOS MP4 setup script must use LF-only line endings');
  assert.ok(macSetup.includes('.venv/bin/python') && macSetup.includes('cairo') && macSetup.includes('ffmpeg'));

  const macReadme = buildMacReadmeTxt({ builtAtIso: '2026-12-08T00:00:00.000Z', version: STUDIO_VERSION });
  assert.ok(!macReadme.includes('\r'));
  assert.ok(macReadme.includes(`v${STUDIO_VERSION}`));
  assert.ok(macReadme.includes('Start_Chibi_Studio.command'));
  assert.ok(macReadme.includes('xattr -dr com.apple.quarantine'));
  assert.ok(macReadme.includes('runtime/node/bin/node'));

  // Filter excludes .venv & OS junk
  assert.equal(shouldIncludeInWindowsOfflinePackage('.venv/bin/python'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('foo/.DS_Store'), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('Thumbs.db'), false);

  // Vault security blocks portable release staging dirs and .venv
  assert.equal(inspectVaultRequestPath('/release_windows_portable/server.cjs').blocked, true);
  assert.equal(inspectVaultRequestPath('/release_macos_portable/Start_Chibi_Studio.command').blocked, true);
  assert.equal(inspectVaultRequestPath('/.venv/bin/python').blocked, true);

  // POSIX 0755 executable permissions inside buildDeflateZip verified with Python zipfile
  const zipBuf = buildDeflateZip([
    {
      name: 'AvEsLuTion_Chibi_Studio_macOS_Portable/Start_Chibi_Studio.command',
      data: Buffer.from(macStart, 'utf8'),
      unixMode: 0o100755,
    },
    {
      name: 'AvEsLuTion_Chibi_Studio_macOS_Portable/README_MACOS_PORTABLE.txt',
      data: Buffer.from(macReadme, 'utf8'),
      unixMode: 0o100644,
    },
    {
      name: 'AvEsLuTion_Chibi_Studio_Windows_Portable/start_chibi_studio.bat',
      data: Buffer.from(winStart, 'utf8'),
    },
  ]);

  const tmpZip = path.join(os.tmpdir(), `chibi-portable-zip-test-${Date.now()}.zip`);
  try {
    fs.writeFileSync(tmpZip, zipBuf);
    const pyCheck = spawnSync(
      'python3',
      [
        '-c',
        `import zipfile
with zipfile.ZipFile(${JSON.stringify(tmpZip)}, 'r') as zf:
    assert zf.testzip() is None
    cmd = zf.getinfo('AvEsLuTion_Chibi_Studio_macOS_Portable/Start_Chibi_Studio.command')
    readme = zf.getinfo('AvEsLuTion_Chibi_Studio_macOS_Portable/README_MACOS_PORTABLE.txt')
    bat = zf.getinfo('AvEsLuTion_Chibi_Studio_Windows_Portable/start_chibi_studio.bat')
    assert cmd.create_system == 3, f"expected UNIX system 3, got {cmd.create_system}"
    assert ((cmd.external_attr >> 16) & 0o777) == 0o755, f"expected 0755, got {oct((cmd.external_attr >> 16) & 0o777)}"
    assert ((readme.external_attr >> 16) & 0o777) == 0o644
    assert bat.external_attr == 0x20
print("OK")`,
      ],
      { encoding: 'utf8' },
    );
    assert.equal(pyCheck.status, 0, `Python portable zipfile permission check failed: ${pyCheck.stderr}`);
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('historyStack: bounded undo/redo, 450ms rapid-edit coalescing, and redo branch clearing', () => {
  let stack = createHistoryStack<string>();
  assert.equal(stepUndo(stack, 'v0'), null);
  assert.equal(stepRedo(stack, 'v0'), null);

  // First edit at t=1000 pushes base snapshot 'v0'
  stack = recordHistorySnapshot(stack, 'v0', { nowMs: 1000, maxDepth: 3, coalesceWindowMs: 450 });
  assert.deepEqual(stack.past, ['v0']);

  // Rapid drag tick 120ms later coalesces into the same undo step (keeps 'v0' as base)
  stack = recordHistorySnapshot(stack, 'v1', { nowMs: 1120, maxDepth: 3, coalesceWindowMs: 450 });
  assert.deepEqual(stack.past, ['v0']);

  // Edit after >450ms creates a separate undo step
  stack = recordHistorySnapshot(stack, 'v2', { nowMs: 2000, maxDepth: 3, coalesceWindowMs: 450 });
  stack = recordHistorySnapshot(stack, 'v3', { nowMs: 3000, maxDepth: 3, coalesceWindowMs: 450 });
  stack = recordHistorySnapshot(stack, 'v4', { nowMs: 4000, maxDepth: 3, coalesceWindowMs: 450 });
  // Bounded to maxDepth=3 -> oldest ('v0') evicted
  assert.deepEqual(stack.past, ['v2', 'v3', 'v4']);

  // Undo returns 'v4' and stores current 'v5' in future
  const undo1 = stepUndo(stack, 'v5', 3);
  assert.ok(undo1);
  assert.equal(undo1.value, 'v4');
  assert.deepEqual(undo1.stack.past, ['v2', 'v3']);
  assert.deepEqual(undo1.stack.future, ['v5']);

  // Redo returns 'v5'
  const redo1 = stepRedo(undo1.stack, undo1.value, 3);
  assert.ok(redo1);
  assert.equal(redo1.value, 'v5');
  assert.deepEqual(redo1.stack.past, ['v2', 'v3', 'v4']);
  assert.deepEqual(redo1.stack.future, []);

  // Making a new edit after an undo clears the redo branch
  const undo2 = stepUndo(redo1.stack, 'v5', 3)!;
  const branched = recordHistorySnapshot(undo2.stack, undo2.value, { nowMs: 9000, maxDepth: 3 });
  assert.deepEqual(branched.future, []);
  assert.equal(branched.past[branched.past.length - 1], 'v4');
});

test('zip.ts: Episode Package (.zip) round-trip import supports STORE, DEFLATE, wrapper folders, naturalFacing, and traversal safety', async () => {
  const tinyPngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';
  const tinyWavDataUrl = `data:audio/wav;base64,${Buffer.from('RIFF....WAVEfmt ', 'utf8').toString('base64')}`;

  const sample = createHerculesSampleProject();
  sample.name = 'Hercules ZIP Roundtrip';
  sample.storyBible.story_title = 'Hercules ZIP Roundtrip';
  sample.storyboard.meta.title = 'Hercules ZIP Roundtrip';
  sample.sets = {
    s01_palace: {
      id: 's01_palace',
      name: 'Alexandria Palace',
      lighting: 'day',
      source: 'uploaded',
      dataUrl: tinyPngDataUrl,
    },
  };
  sample.sprites = {
    cleopatra_neutral: {
      id: 'cleopatra_neutral',
      label: 'CLEOPATRA',
      source: 'uploaded',
      rawDataUrl: tinyPngDataUrl,
      cleanDataUrl: tinyPngDataUrl,
      naturalFacing: -1,
      config: { ...DEFAULT_ALPHA_CONFIG },
      audit: {
        passed: true,
        status: 'PASS',
        keyDetected: 'green',
        rimSpillPixels: 0,
        rimSpillPct: 0,
        whiteHaloPct: 0,
        eyeZonePreserved: true,
        trappedPocketsRemoved: 0,
        notes: [],
      },
    },
  };
  sample.vo = {
    ...sample.vo,
    masterAudioDataUrl: tinyWavDataUrl,
    masterAudioFileName: 'master_voiceover.wav',
    masterDurationSec: 90,
  };

  // 1) Round-trip STORE ZIP created by buildProjectZipBundle
  const bundle = buildProjectZipBundle(sample);
  const imported = await importEpisodeZipBytes(bundle.bytes);
  assert.equal(imported.name, 'Hercules ZIP Roundtrip');
  assert.equal(imported.sprites.cleopatra_neutral?.naturalFacing, -1);
  assert.ok(imported.sprites.cleopatra_neutral?.cleanDataUrl?.startsWith('data:image/png;base64,'));
  assert.ok(imported.sets.s01_palace?.dataUrl?.startsWith('data:image/png;base64,'));
  assert.equal(imported.vo.masterAudioFileName, 'master_voiceover.wav');
  assert.ok(imported.vo.masterAudioDataUrl?.startsWith('data:audio/wav;base64,'));
  assert.equal(imported.storyboard.shots.length, sample.storyboard.shots.length);

  // 2) DEFLATE-compressed ZIP wrapped inside a single top-level folder + malicious traversal entry
  const encoder = new TextEncoder();
  const deflateZip = buildDeflateZip([
    {
      name: 'my_rezipped_episode/storyboard.json',
      data: Buffer.from(JSON.stringify(sample.storyboard)),
    },
    {
      name: 'my_rezipped_episode/episode.manifest.json',
      data: Buffer.from(JSON.stringify(buildEpisodeManifest(sample, { updatedBy: 'studio-ui' }))),
    },
    {
      name: 'my_rezipped_episode/sprites/cleopatra_neutral.png',
      data: Buffer.from(dataUrlToBytes(tinyPngDataUrl)!),
    },
    {
      name: '../escape_attempt.txt',
      data: Buffer.from(encoder.encode('should-be-ignored')),
    },
  ]);

  const parsedEntries = await parseZipEntries(new Uint8Array(deflateZip));
  assert.equal(parsedEntries.has('../escape_attempt.txt'), false, 'path traversal entries must be rejected');
  assert.equal(parsedEntries.has('escape_attempt.txt'), false);
  assert.equal(parsedEntries.has('storyboard.json'), true, 'single top-level folder should be unwrapped');

  const importedDeflate = await importEpisodeZipBytes(new Uint8Array(deflateZip));
  assert.equal(importedDeflate.name, 'Hercules ZIP Roundtrip');
  assert.equal(importedDeflate.sprites.cleopatra_neutral?.naturalFacing, -1);
});

test('Step 8 editor speedups: reorder, inline duplicate, batch shot styles, inline caption edit & coordinate nudge', () => {
  const sample = createHerculesSampleProject();
  const origShots = sample.storyboard.shots;
  assert.ok(origShots.length >= 3);

  // 1) Reorder shot 0 -> 1 preserves durations and keeps timings contiguous
  const dur0 = Number((origShots[0].end - origShots[0].start).toFixed(2));
  const dur1 = Number((origShots[1].end - origShots[1].start).toFixed(2));
  const reordered = reorderShots(origShots, 0, 1);
  assert.equal(reordered[0].bg, origShots[1].bg);
  assert.equal(reordered[1].bg, origShots[0].bg);
  assert.equal(reordered[0].start, Number(origShots[0].start.toFixed(2)));
  assert.equal(reordered[0].end, Number((reordered[0].start + dur1).toFixed(2)));
  assert.equal(reordered[1].start, reordered[0].end);
  assert.equal(reordered[1].end, Number((reordered[1].start + dur0).toFixed(2)));

  // 2) Inline duplicate inserts right after sourceIndex and reflows contiguous end
  const dup = duplicateShotInline(origShots, 0);
  assert.equal(dup.shots.length, origShots.length + 1);
  assert.equal(dup.insertedIndex, 1);
  assert.equal(dup.shots[1].bg, origShots[0].bg);
  assert.equal(dup.shots[1].start, dup.shots[0].end);
  assert.ok(dup.totalDuration > origShots[origShots.length - 1].end);

  // 3) Copy Style -> Paste Next Shot & Apply Style to All Shots
  const styledShots = origShots.map((s, idx) =>
    idx === 0
      ? {
          ...s,
          camera: { zoom: [1.0, 1.18] as [number, number], pan_x: [0, -30] as [number, number], pan_y: [0, 0] as [number, number], ease: 'ease_in_out' as const, preset: 'dramatic_push' as const },
          fg_parallax: 'embers' as const,
          transition: 'whip_pan' as const,
        }
      : s,
  );
  const copied = extractShotStyle(styledShots[0]);
  const pasted = pasteShotStyleToIndex(styledShots, 1, copied);
  assert.equal(pasted[1].fg_parallax, 'embers');
  assert.equal(pasted[1].transition, 'whip_pan');
  assert.deepEqual(pasted[1].camera.zoom, [1.0, 1.18]);
  assert.notEqual(pasted[2].fg_parallax, 'embers');

  const appliedAll = applyShotStyleToAll(styledShots, 0);
  assert.ok(appliedAll.every((s) => s.fg_parallax === 'embers' && s.transition === 'whip_pan'));

  // 4) Inline caption text edit redistributes per-word karaoke timestamps inside [start, end]
  const captions = sample.storyboard.captions;
  assert.ok(captions.length > 0);
  const editedCaps = editCaptionChunkText(captions, 0, 'HERCULES SMASHES THE HYDRA!');
  assert.equal(editedCaps[0].text, 'HERCULES SMASHES THE HYDRA!');
  assert.equal(editedCaps[0].words.length, 4);
  assert.equal(editedCaps[0].words[0].start, Number(captions[0].start.toFixed(3)));
  assert.equal(editedCaps[0].words[3].end, Number(captions[0].end.toFixed(3)));
  assert.ok(editedCaps[0].words.every((w, i, arr) => i === 0 || w.start >= arr[i - 1].end - 0.001));

  // 5) Coordinate nudging clamps cleanly within stage bounds
  assert.deepEqual(nudgeCanvasCoords(960, 880, 20, -20), { x: 980, y: 860 });
  assert.deepEqual(nudgeCanvasCoords(1835, 1055, 50, 50), { x: 1840, y: 1060 });
  assert.deepEqual(nudgeCanvasCoords(85, 85, -50, -50), { x: 80, y: 80 });
});

test('Drive unsynced indicator, 401 session expiry detection, library search/sort & Step 9 Pre-Flight deep-linking', () => {
  const base = createHerculesSampleProject();

  // 1) Unsynced Drive changes indicator
  assert.equal(hasUnsyncedDriveChanges(base, false), false);
  assert.equal(hasUnsyncedDriveChanges(base, true), true, 'connected with no lastSyncedAt is unsynced');
  const syncedProj = {
    ...base,
    updatedAt: '2026-12-01T10:00:00.000Z',
    driveSync: {
      slug: 'hercules',
      folderId: 'f1',
      lastSyncedAt: '2026-12-01T10:00:00.500Z',
      storageMode: 'drive' as const,
    },
  };
  assert.equal(hasUnsyncedDriveChanges(syncedProj, true), false);
  assert.equal(
    hasUnsyncedDriveChanges({ ...syncedProj, updatedAt: '2026-12-01T10:00:10.000Z' }, true),
    true,
  );

  // 2) 401 / auth expiry detection
  assert.equal(isDriveAuthExpiredError(new Error('Google Drive session expired (401). Please reconnect Google Drive.')), true);
  assert.equal(isDriveAuthExpiredError('Request failed with status 401 Invalid Credentials'), true);
  assert.equal(isDriveAuthExpiredError('Network timeout while uploading'), false);

  // 3) Projects Drawer search & sort (Local + Drive)
  const pOld = { ...base, id: 'p-1', name: 'Zeus Lightning', updatedAt: '2026-01-01T00:00:00.000Z' };
  const pNew = { ...base, id: 'p-2', name: 'Apollo Dawn', updatedAt: '2026-12-01T00:00:00.000Z' };
  const pMid = { ...base, id: 'p-3', name: 'Medusa Gaze', updatedAt: '2026-06-01T00:00:00.000Z' };
  assert.deepEqual(
    filterAndSortLocalProjects([pOld, pNew, pMid], '', 'recent').map((p) => p.id),
    ['p-2', 'p-3', 'p-1'],
  );
  assert.deepEqual(
    filterAndSortLocalProjects([pOld, pNew, pMid], '', 'az').map((p) => p.id),
    ['p-2', 'p-3', 'p-1'],
  );
  assert.deepEqual(
    filterAndSortLocalProjects([pOld, pNew, pMid], 'medusa', 'recent').map((p) => p.id),
    ['p-3'],
  );

  const driveEps = [
    { slug: 'zeus_ep', title: 'Zeus Episode', folderId: '1', updatedAt: '2026-01-02T00:00:00.000Z', schemaVersion: '4.3.1', hasOutputs: false, spriteCount: 1, setCount: 1 },
    { slug: 'athena_ep', title: 'Athena Rise', folderId: '2', updatedAt: '2026-11-02T00:00:00.000Z', schemaVersion: '4.3.1', hasOutputs: true, spriteCount: 2, setCount: 2 },
  ];
  assert.deepEqual(
    filterAndSortDriveEpisodes(driveEps, '', 'az').map((e) => e.slug),
    ['athena_ep', 'zeus_ep'],
  );
  assert.deepEqual(
    filterAndSortDriveEpisodes(driveEps, 'zeus', 'recent').map((e) => e.slug),
    ['zeus_ep'],
  );

  // 4) Step 9 Pre-Flight Deep-Link target resolution
  const voTarget = findPreFlightFixTarget(base, 'vo');
  assert.equal(voTarget.step, 3);
  assert.equal(voTarget.section, 'vo_upload');

  const failingAlphaProj = structuredClone(base);
  const firstSpriteKey = Object.keys(failingAlphaProj.sprites)[0];
  failingAlphaProj.sprites[firstSpriteKey].audit.passed = false;
  const alphaTarget = findPreFlightFixTarget(failingAlphaProj, 'alpha');
  assert.equal(alphaTarget.step, 6);
  assert.equal(alphaTarget.spriteId, firstSpriteKey);

  const missingSetProj = structuredClone(base);
  const missingBg = missingSetProj.storyboard.shots[0].bg;
  delete missingSetProj.sets[missingBg];
  const assetTarget = findPreFlightFixTarget(missingSetProj, 'assets');
  assert.equal(assetTarget.step, 5);
  assert.equal(assetTarget.setId, missingBg);
  assert.equal(assetTarget.shotIndex, 0);

  const overlapCapProj = structuredClone(base);
  overlapCapProj.storyboard.captions = [
    { seg_id: 1, start: 0, end: 3.0, text: 'First chunk', words: [{ w: 'First', start: 0, end: 1.5 }, { w: 'chunk', start: 1.5, end: 3.0 }] },
    { seg_id: 2, start: 2.2, end: 4.5, text: 'Overlapping chunk', words: [{ w: 'Overlapping', start: 2.2, end: 3.3 }, { w: 'chunk', start: 3.3, end: 4.5 }] },
  ];
  const capTarget = findPreFlightFixTarget(overlapCapProj, 'captions');
  assert.equal(capTarget.step, 3);
  assert.equal(capTarget.section, 'captions');
  assert.equal(capTarget.captionIndex, 1);
});

test('Portable first-run polish: auto-fallback port selection (3000–3010), --bundle-node spec & 7 legacy components removed', async () => {
  // 1) Candidate port list covers 3000..3010 inclusive
  const candidates = buildPortCandidateList(3000, 10);
  assert.equal(candidates.length, 11);
  assert.equal(candidates[0], 3000);
  assert.equal(candidates[10], 3010);

  // 2) Live TCP auto-fallback when preferred port is already occupied + PORT_FILE write
  const httpMod = await import('node:http');
  const blocker = httpMod.createServer((_req, res) => res.end('busy'));
  await new Promise<void>((resolve) => blocker.listen(0, '127.0.0.1', () => resolve()));
  const blockerAddr = blocker.address();
  assert.ok(blockerAddr && typeof blockerAddr === 'object');
  const busyPort = blockerAddr.port;

  const tmpPortFile = path.join(os.tmpdir(), `studio-port-test-${Date.now()}.txt`);
  try {
    const { server, port, fellBack } = await listenWithPortFallback(
      (_req, res) => res.end('ok'),
      busyPort,
      '127.0.0.1',
      { allowFallback: true, maxOffset: 10, portFilePath: tmpPortFile },
    );
    try {
      assert.equal(fellBack, true);
      assert.ok(port > busyPort && port <= busyPort + 10);
      assert.equal(fs.readFileSync(tmpPortFile, 'utf-8').trim(), String(port));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await new Promise<void>((resolve) => blocker.close(() => resolve()));
    if (fs.existsSync(tmpPortFile)) fs.unlinkSync(tmpPortFile);
  }

  // 3) Launchers enable PORT_AUTO_FALLBACK=1 & read .studio_active_port
  const winBat = buildStartStudioBat();
  assert.ok(winBat.includes('PORT_AUTO_FALLBACK=1'));
  assert.ok(winBat.includes(ACTIVE_PORT_FILENAME));
  const macCmd = buildStartStudioMacCommand();
  assert.ok(macCmd.includes('PORT_AUTO_FALLBACK="1"'));
  assert.ok(macCmd.includes(ACTIVE_PORT_FILENAME));
  assert.equal(shouldIncludeInWindowsOfflinePackage(ACTIVE_PORT_FILENAME), false);
  assert.equal(shouldIncludeInWindowsOfflinePackage('.cache/node-runtime/node.zip'), false);

  // 4) Optional --bundle-node CLI parser & official nodejs.org download specs
  const cli = parsePortableCliArgs(['--bundle-node', '--node-version=20.18.3', '--mac-arch=x64', '--skip-vite']);
  assert.equal(cli.bundleNode, true);
  assert.equal(cli.skipVite, true);
  assert.equal(cli.nodeVersion, 'v20.18.3');
  assert.equal(cli.macArch, 'x64');

  const winSpec = getOfficialNodeDownloadSpec('windows');
  assert.equal(winSpec.version, DEFAULT_BUNDLED_NODE_VERSION);
  assert.equal(winSpec.arch, 'x64');
  assert.equal(winSpec.targetBinaryRelPath, 'runtime/node/node.exe');
  assert.ok(winSpec.url.startsWith('https://nodejs.org/dist/v'));
  assert.ok(winSpec.shasumsUrl.endsWith('/SHASUMS256.txt'));

  const macSpec = getOfficialNodeDownloadSpec('macos', { nodeVersion: '20.18.3', arch: 'arm64' });
  assert.equal(macSpec.arch, 'arm64');
  assert.equal(macSpec.targetBinaryRelPath, 'runtime/node/bin/node');
  assert.equal(macSpec.archiveType, 'tar.gz');

  assert.throws(() => getOfficialNodeDownloadSpec('windows', { nodeVersion: 'not-a-semver' }));

  // 5) Bundled README text mentions bundled Node when provided
  assert.ok(
    buildWindowsReadmeTxt({ builtAtIso: '2026-12-09T00:00:00Z', bundledNodeVersion: 'v20.18.3' }).includes('Bundled portable Node.js v20.18.3'),
  );
  assert.ok(
    buildMacReadmeTxt({ builtAtIso: '2026-12-09T00:00:00Z', bundledNodeVersion: 'v20.18.3', bundledNodeArch: 'arm64' }).includes('Bundled portable Node.js v20.18.3'),
  );

  // 6) Verify all 7 legacy unmounted components have been removed from src/components/
  const removedLegacy = [
    'Step1Format.tsx',
    'Step2HeroScout.tsx',
    'Step3CastQA.tsx',
    'Step4MusicSfxStudio.tsx',
    'Step4VoiceSync.tsx',
    'Step5StageMix.tsx',
    'UtilityBar.tsx',
  ];
  for (const filename of removedLegacy) {
    assert.equal(
      fs.existsSync(path.resolve(process.cwd(), 'src', 'components', filename)),
      false,
      `Legacy component src/components/${filename} should be removed`,
    );
  }
});

test('v4.3.5 Drive hardening: stageFrameMath facing parity, driveClient retry/archive/409, Dockerfile.studio & sync-code-to-drive', async () => {
  const rootDir = process.cwd();

  // 1) stageFrameMath.ts 2-actor mutual eye-line parity with storyboardStaging.ts
  const sprites = {
    hero_right: { naturalFacing: 1 as const },
    rival_right: { naturalFacing: 1 as const },
    elder_left: { naturalFacing: -1 as const },
  };
  const actorsBeforeDrag = [
    { id: 'hero_right', x: 520, y: 920, height: 560, flip_x: true, motion: 'breathe' as const, emote: 'none' as const },
    { id: 'rival_right', x: 1380, y: 920, height: 560, flip_x: false, motion: 'breathe' as const, emote: 'none' as const },
  ];
  const liveOriented = resolveStageActorsWithMutualFacing(actorsBeforeDrag, sprites);
  const staged = stageStoryboardForEngine(
    {
      meta: { title: 'Live Parity', slug: 'live_parity', duration: 6, fps: 30 },
      shots: [{ start: 0, end: 6, bg: 'hall', actors: actorsBeforeDrag, overlays: [] }],
      captions: [],
      audio_acts: [],
      sfx: [],
      impacts: [],
    },
    { hero_right: '/tmp/hero.png', rival_right: '/tmp/rival.png' },
    { hall: '/tmp/hall.jpg' },
    rootDir,
    { hero_right: 1, rival_right: 1 },
  );
  assert.equal(liveOriented[0].flip_x, staged.shots[0].actors[0].flip_x);
  assert.equal(liveOriented[1].flip_x, staged.shots[0].actors[1].flip_x);
  assert.equal(liveOriented[0].flip_x, false, 'Left natural-right actor faces right');
  assert.equal(liveOriented[1].flip_x, true, 'Right natural-right actor faces left');

  // Drag hero past rival -> mutual eye-line automatically swaps!
  const actorsAfterDragPast = [
    { ...actorsBeforeDrag[0], x: 1450 },
    { ...actorsBeforeDrag[1], x: 480 },
  ];
  const swappedLive = resolveStageActorsWithMutualFacing(actorsAfterDragPast, sprites);
  assert.equal(swappedLive[0].flip_x, true, 'Dragged-to-right hero must now face left');
  assert.equal(swappedLive[1].flip_x, false, 'Now-left rival must face right');

  // naturalFacing: -1 + lockFacing: true respected
  const mixedLocked = resolveStageActorsWithMutualFacing(
    [
      { id: 'elder_left', x: 500, y: 920, height: 560, flip_x: false, motion: 'breathe', emote: 'none' },
      { id: 'rival_right', x: 1400, y: 920, height: 560, flip_x: false, lockFacing: true, motion: 'breathe', emote: 'none' },
    ],
    sprites,
  );
  assert.equal(mixedLocked[0].flip_x, true, 'Left natural-left sprite flips to face right');
  assert.equal(mixedLocked[1].flip_x, false, 'lockFacing: true preserves explicit right actor flip_x');

  // 2) driveClient.ts retry + jittered exponential backoff for HTTP 429 and 503
  let retryAttempt = 0;
  const sleptMs: number[] = [];
  const retryRes = await driveFetchWithRetry(
    'https://www.googleapis.com/drive/v3/files/mock-id',
    { method: 'GET' },
    {
      maxRetries: 3,
      baseDelayMs: 5,
      sleepImpl: async (ms) => {
        sleptMs.push(ms);
      },
      fetchImpl: async () => {
        retryAttempt += 1;
        if (retryAttempt === 1) return new Response('rate limited', { status: 429 });
        if (retryAttempt === 2) return new Response('service unavailable', { status: 503 });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    },
  );
  assert.equal(retryRes.status, 200);
  assert.equal(retryAttempt, 3);
  assert.equal(sleptMs.length, 2);

  // 3) driveClient.ts 99_Archive/ copy-before-overwrite hook + 409 optimistic concurrency conflict
  assert.equal(hasNewerRemoteTimestamp('2026-12-09T10:00:00.000Z', '2026-12-09T10:05:00.000Z'), true);
  assert.equal(hasNewerRemoteTimestamp('2026-12-09T10:05:00.000Z', '2026-12-09T10:05:00.000Z'), false);

  const originalFetch = globalThis.fetch;
  const copyCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
  try {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const parsedUrl = new URL(url);
      const method = (init?.method || 'GET').toUpperCase();
      const q = parsedUrl.searchParams.get('q') || '';

      // List queries for folders or files
      if (method === 'GET' && parsedUrl.pathname.endsWith('/drive/v3/files') && q) {
        if (q.includes("name = '99_Archive'")) {
          return new Response(JSON.stringify({ files: [{ id: 'archive_root_id_1234', name: '99_Archive' }] }), { status: 200 });
        }
        if (q.includes("name = 'hercules_conflict'")) {
          return new Response(JSON.stringify({ files: [{ id: 'ep_folder_id_1234', name: 'hercules_conflict' }] }), { status: 200 });
        }
        if (q.includes("name = 'episodes'")) {
          return new Response(JSON.stringify({ files: [{ id: 'episodes_root_1234', name: 'episodes' }] }), { status: 200 });
        }
        if (q.includes("name = 'episode.manifest.json'")) {
          return new Response(JSON.stringify({ files: [{ id: 'manifest_file_1234', name: 'episode.manifest.json' }] }), { status: 200 });
        }
        if (q.includes("name = 'storyboard.json'")) {
          return new Response(JSON.stringify({ files: [{ id: 'storyboard_file_1234', name: 'storyboard.json' }] }), { status: 200 });
        }
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }

      // Create subfolder inside 99_Archive/<slug>/<ts>
      if (method === 'POST' && parsedUrl.pathname.endsWith('/drive/v3/files')) {
        return new Response(JSON.stringify({ id: 'archive_ts_folder_1234', name: '2026-12-09T10-00-00Z' }), { status: 200 });
      }

      // Archive copy call
      if (method === 'POST' && parsedUrl.pathname.endsWith('/copy')) {
        const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        copyCalls.push({ url, body: parsedBody });
        return new Response(JSON.stringify({ id: `copied_file_1234_${copyCalls.length}`, name: parsedBody.name }), { status: 200 });
      }

      // Existing remote manifest with newer updatedAt for 409 check
      if (method === 'GET' && parsedUrl.pathname.endsWith('/drive/v3/files/manifest_file_1234') && parsedUrl.searchParams.get('alt') === 'media') {
        return new Response(
          JSON.stringify({
            schemaVersion: '4.3.1',
            slug: 'hercules_conflict',
            updatedAt: '2026-12-09T12:00:00.000Z',
            updatedBy: 'gemini-agent',
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ id: 'generic_id_1234', files: [] }), { status: 200 });
    }) as typeof fetch;

    const archiveResult = await archiveDriveFilesBeforeOverwrite({
      rootFolderId: '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS',
      slug: 'hercules_conflict',
      parentFolderId: 'ep_folder_id_1234',
      fileNames: ['episode.manifest.json', 'storyboard.json'],
      token: 'mock-oauth-token',
      timestampIso: '2026-12-09T10:00:00.000Z',
    });
    assert.deepEqual(
      archiveResult.archived.map((item) => item.name),
      ['episode.manifest.json', 'storyboard.json'],
    );
    assert.equal(archiveResult.archivePath, '99_Archive/hercules_conflict/2026-12-09T10-00-00-000Z');
    assert.equal(copyCalls.length, 2);
    assert.ok(copyCalls[0].url.includes('/files/manifest_file_1234/copy'));
    assert.ok(copyCalls[1].url.includes('/files/storyboard_file_1234/copy'));

    const sampleProj = createHerculesSampleProject();
    await assert.rejects(
      () =>
        saveEpisodeToDrive(
          'hercules_conflict',
          sampleProj,
          'mock-oauth-token',
          '1V-GJPa_ENpllRNCNBShwg9IdJFJqy6hS',
          { expectedUpdatedAt: '2026-12-09T11:00:00.000Z', forceOverwrite: false },
        ),
      (err: unknown) => {
        assert.ok(err instanceof DriveConflictError);
        assert.equal(err.statusCode, 409);
        assert.equal(err.slug, 'hercules_conflict');
        assert.equal(err.expectedUpdatedAt, '2026-12-09T11:00:00.000Z');
        assert.equal(err.remoteUpdatedAt, '2026-12-09T12:00:00.000Z');
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 4) Export-safe Dockerfile.studio + docker-compose.yml reference & healthcheck + server routes
  const dockerfileStudioPath = path.resolve(rootDir, 'Dockerfile.studio');
  assert.ok(fs.existsSync(dockerfileStudioPath), 'Dockerfile.studio must exist at project root');
  const dockerfileStudio = fs.readFileSync(dockerfileStudioPath, 'utf8');
  for (const token of [
    'node:20-slim',
    'python3',
    'ffmpeg',
    'libcairo2-dev',
    'fontconfig',
    'fonts-liberation',
    'fonts-noto-cjk',
    'engine_v43/requirements.txt',
    '/usr/local/share/fonts/studio/',
    'fc-cache -f',
    'npm run build',
    'PYTHONDONTWRITEBYTECODE=1',
    'start:prod',
  ]) {
    assert.ok(dockerfileStudio.includes(token), `Dockerfile.studio missing required token: ${token}`);
  }

  const composeText = fs.readFileSync(path.resolve(rootDir, 'docker-compose.yml'), 'utf8');
  assert.ok(composeText.includes('dockerfile: Dockerfile.studio'), 'docker-compose.yml must reference Dockerfile.studio');
  assert.ok(composeText.includes('http://localhost:3000/api/health'), 'docker-compose.yml must healthcheck /api/health');

  const serverSrc = fs.readFileSync(path.resolve(rootDir, 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes("limit: '60mb'"), 'server.ts must raise express.json limit to 60mb');
  assert.ok(serverSrc.includes("'/api/drive/episodes/:slug/render'"), 'server.ts must expose zero-base64 Drive render route');
  assert.ok(serverSrc.includes("'/api/drive/sync-shared-assets'"), 'server.ts must expose shared-assets sync route');

  // 5) Non-destructive code-only Drive sync script exclusions & dry-run
  const syncCheck = spawnSync(
    'node',
    [
      '--input-type=module',
      '-e',
      `import { shouldSyncRelativePath, isProtectedSharedFontPath } from './scripts/sync-code-to-drive.mjs';
if (shouldSyncRelativePath('episodes/cleopatra/episode.manifest.json')) process.exit(11);
if (shouldSyncRelativePath('99_Archive/old/manifest.json')) process.exit(12);
if (shouldSyncRelativePath('engine_v43/scripts/__pycache__/engine.cpython-312.pyc')) process.exit(13);
if (shouldSyncRelativePath('.env')) process.exit(14);
if (!shouldSyncRelativePath('server.ts')) process.exit(15);
if (!shouldSyncRelativePath('Dockerfile.studio')) process.exit(16);
if (!shouldSyncRelativePath('engine_v43/scripts/headless_runner.py')) process.exit(17);
if (!isProtectedSharedFontPath('shared_assets/fonts/Bangers-Regular.ttf')) process.exit(18);
if (!isProtectedSharedFontPath('shared_assets/fonts/Custom.otf')) process.exit(19);
if (isProtectedSharedFontPath('shared_assets/fonts/README.md')) process.exit(20);
console.log('SYNC_OK');`,
    ],
    { cwd: rootDir, encoding: 'utf8' },
  );
  assert.equal(syncCheck.status, 0, `sync-code-to-drive.mjs contract check failed: ${syncCheck.stderr}`);
  assert.ok(syncCheck.stdout.includes('SYNC_OK'));
});

test('Audit regressions: headless QA stdout parser, Drive render contract, modal hotkey guard, deep-link timer isolation, and 2-actor Flip L/R parity', async () => {
  const { extractHeadlessFailureMessage } = await import('../../server/driveClient');
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

  // 1) extractHeadlessFailureMessage surfaces structured JSON QA gate failures emitted on stdout
  const qaMsg = extractHeadlessFailureMessage(
    'Some log line\n{"ok": false, "alphaAuditPassed": false, "missingCaptionWords": 3, "captionOverlaps": 1}\n',
    '',
    1,
  );
  assert.ok(qaMsg.includes('alpha transparency QA failed'), `Expected alpha audit reason, got: ${qaMsg}`);
  assert.ok(qaMsg.includes('3 caption word(s) missing'), `Expected missing words reason, got: ${qaMsg}`);
  assert.ok(qaMsg.includes('1 overlapping caption(s)'), `Expected overlap reason, got: ${qaMsg}`);

  const errFieldMsg = extractHeadlessFailureMessage(
    '{"ok": false, "error": "Voiceover file missing from episode/vo/"}',
    '',
    1,
  );
  assert.equal(errFieldMsg, 'Voiceover file missing from episode/vo/');

  const stderrFallback = extractHeadlessFailureMessage('not json', 'ffmpeg failed with SIGKILL', 137);
  assert.equal(stderrFallback, 'ffmpeg failed with SIGKILL');

  const codeFallback = extractHeadlessFailureMessage('', '', 2);
  assert.equal(codeFallback, 'headless_runner.py exited with code 2');

  // 2) Drive-backed render client/server contract alignment & makeDrivePreview honoring
  const driveStorageSrc = fs.readFileSync(path.resolve(rootDir, 'src/utils/driveStorage.ts'), 'utf8');
  assert.ok(
    driveStorageSrc.includes("mode: 'drive_backed'"),
    'startDriveBackedRenderClient must match server.ts mode: drive_backed',
  );
  const serverSrc = fs.readFileSync(path.resolve(rootDir, 'server.ts'), 'utf8');
  assert.ok(
    serverSrc.includes('const makeDrivePreview = req.body?.makeDrivePreview !== false;'),
    'server.ts must respect req.body.makeDrivePreview',
  );
  assert.ok(
    serverSrc.includes('extractHeadlessFailureMessage(runRes.stdout, runRes.stderr, runRes.code)'),
    'server.ts must parse headless_runner.py stdout QA JSON on failure',
  );

  // 3) ProjectsDrawer cancels inline rename & folderPicker on Escape before closing drawer
  const drawerSrc = fs.readFileSync(path.resolve(rootDir, 'src/components/ProjectsDrawer.tsx'), 'utf8');
  assert.ok(
    drawerSrc.includes('if (renamingId !== null)') && drawerSrc.includes('if (folderPickerOpen)'),
    'ProjectsDrawer Escape handler must cancel rename / close folderPicker before closing drawer',
  );

  // 4) Step 8 Stage Editor blocks hotkeys behind foreign modals & flips using effectiveFlipX
  const editorSrc = fs.readFileSync(path.resolve(rootDir, 'src/components/Step6StageEditor.tsx'), 'utf8');
  assert.ok(
    editorSrc.includes("hasOpenForeignModal('step8-shortcuts-modal')") &&
      editorSrc.includes('step8-shortcuts-modal'),
    'Step6StageEditor must ignore global shortcuts when another modal dialog is open',
  );
  assert.ok(
    editorSrc.includes('resolveStageActorsWithMutualFacing') && editorSrc.includes('flip_x: !effectiveFlipX'),
    'Step6StageEditor Flip L/R and F hotkey must invert mutual-facing effectiveFlipX on first click',
  );

  // 5) Step 2 Art Studio & Step 3 Voice decouple highlight clear timer from onClearFocus
  const step2ArtSrc = fs.readFileSync(path.resolve(rootDir, 'src/components/Step2ArtStudio.tsx'), 'utf8');
  const step3Src = fs.readFileSync(path.resolve(rootDir, 'src/components/Step3ProductionHub.tsx'), 'utf8');
  assert.ok(
    step2ArtSrc.includes('deepLinkScrollTimerRef') && step2ArtSrc.includes('[highlightedItemId]'),
    'Step2ArtStudio must not cancel deep-link scroll/highlight timers when onClearFocus runs',
  );
  assert.ok(
    step3Src.includes('deepLinkScrollTimerRef') && step3Src.includes('[highlightedSection]'),
    'Step3ProductionHub must not cancel deep-link scroll/highlight timers when onClearFocus runs',
  );
});

test('Chrome Modern Web Guidance compliance: IME safety, View Transitions, scheduler.yield, native <dialog>, color-scheme, typography & scrollbars', async () => {
  const {
    isImeComposingEvent,
    runWithViewTransition,
    yieldToMainThread,
  } = await import('./modernWeb');
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

  // 1) IME-safe Enter detection
  assert.equal(isImeComposingEvent({ isComposing: true }), true);
  assert.equal(isImeComposingEvent({ nativeEvent: { isComposing: true } }), true);
  assert.equal(isImeComposingEvent({ keyCode: 229 }), true);
  assert.equal(isImeComposingEvent({ isComposing: false, keyCode: 13 }), false);

  // 2) View Transitions API wrapper respects prefers-reduced-motion and falls back cleanly
  let called = 0;
  let vtInvoked = 0;
  const usedVt = runWithViewTransition(
    () => {
      called += 1;
    },
    {
      startViewTransition: (cb) => {
        vtInvoked += 1;
        cb();
        return {};
      },
    },
    { matchMedia: () => ({ matches: false }) },
  );
  assert.equal(usedVt, true);
  assert.equal(called, 1);
  assert.equal(vtInvoked, 1);

  const skippedOnReduced = runWithViewTransition(
    () => {
      called += 1;
    },
    {
      startViewTransition: (cb) => {
        vtInvoked += 1;
        cb();
        return {};
      },
    },
    { matchMedia: () => ({ matches: true }) },
  );
  assert.equal(skippedOnReduced, false);
  assert.equal(called, 2);
  assert.equal(vtInvoked, 1);

  // 3) scheduler.yield() with setTimeout fallback
  let yieldCount = 0;
  const usedYield = await yieldToMainThread({
    scheduler: {
      yield: async () => {
        yieldCount += 1;
      },
    },
  });
  assert.equal(usedYield, 'scheduler.yield');
  assert.equal(yieldCount, 1);
  const usedFallback = await yieldToMainThread({});
  assert.equal(usedFallback, 'timeout');

  // 4) HTML, CSS, native <dialog>, accessibility skip link, and security headers compliance
  const indexHtml = fs.readFileSync(path.resolve(rootDir, 'index.html'), 'utf8');
  assert.ok(
    indexHtml.includes('<meta name="color-scheme" content="light dark"'),
    'index.html must declare light dark color-scheme meta to prevent FOUC',
  );

  const indexCss = fs.readFileSync(path.resolve(rootDir, 'src/index.css'), 'utf8');
  for (const token of [
    'color-scheme: light;',
    'color-scheme: dark;',
    'accent-color:',
    'text-wrap: balance;',
    'text-wrap: pretty;',
    'content-visibility: auto;',
    'overscroll-behavior: contain;',
    '@starting-style',
    'allow-discrete',
    'prefers-contrast: more',
  ]) {
    assert.ok(indexCss.includes(token), `src/index.css missing Modern Web Guidance token: ${token}`);
  }

  for (const modalFile of [
    'src/components/DriveConfirmModal.tsx',
    'src/components/ProjectsDrawer.tsx',
    'src/components/Step6StageEditor.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(rootDir, modalFile), 'utf8');
    assert.ok(src.includes('<dialog'), `${modalFile} must use native <dialog> element`);
    assert.ok(src.includes('showModal()'), `${modalFile} must open modal via showModal()`);
    assert.ok(src.includes("closedby: 'any'"), `${modalFile} must declare closedby="any" light-dismiss`);
  }

  const appSrc = fs.readFileSync(path.resolve(rootDir, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('Skip to main content') && appSrc.includes('id="main-content"'));
  assert.ok(appSrc.includes('syncDocumentColorScheme') && appSrc.includes('runWithViewTransition'));

  const serverSrc = fs.readFileSync(path.resolve(rootDir, 'server.ts'), 'utf8');
  assert.ok(serverSrc.includes("'strict-origin-when-cross-origin'"));
  assert.ok(serverSrc.includes('payment=()'));
});





