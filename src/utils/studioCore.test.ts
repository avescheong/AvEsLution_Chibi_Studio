import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeSmartChroma,
  auditIpSafeCharacters,
  cloneCharacterExpression,
  compileScoutPrompts,
} from './chromaGuard';
import { DEFAULT_ALPHA_CONFIG, processChromaAndAudit } from './alphaProcessor';
import { alignCaptionsFromSegments, auditVerbatimCaptions } from './captionAligner';
import { buildProjectZipBundle, buildZipArchive, crc32 } from './zip';
import {
  auditBridgeExportSafety,
  buildBatchArtPrompts,
  buildBulkBackgroundScenesPrompt,
  buildBulkCastArtPrompt,
  buildCleanVoiceoverText,
  buildGeminiLaunchUrl,
  buildHeroBridgePrompt,
  buildMusicBridgePrompt,
  buildOnePromptHeroScout,
  buildProtectedBridgeDirective,
  buildScriptBridgePrompt,
  buildSpriteArtBridgePrompt,
  buildStarterStoryBibleFromIdea,
  buildStoryboardBridgePrompt,
  buildVoiceoverGenerationPrompt,
  computeBulkGridSpec,
  extractHeroDisplayName,
  parseEpisodePackResponse,
  parseHeroBridgeResponse,
  parseHeroIdeaSuggestions,
  parseScriptBridgeResponse,
  parseStoryboardBridgeResponse,
} from './geminiBridge';
import { buildManualGridCells, detectContactSheetGrid } from './gridSlicer';
import {
  createBlankProjectFromPreset,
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




