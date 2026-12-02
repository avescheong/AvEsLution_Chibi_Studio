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
import { buildZipArchive, crc32 } from './zip';
import { HERCULES_STORY_BIBLE, HERCULES_VO_SEGMENTS } from '../data/sampleProjects';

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
