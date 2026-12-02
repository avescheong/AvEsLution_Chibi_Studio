import type { ChibiProject } from '../types/studio';
import { serializeVoManifestForEngine } from './captionAligner';
import { compileScoutPrompts, serializeStoryBibleForEngine } from './chromaGuard';

export interface ZipFileEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure zero-dependency PKZIP archive generator (STORE method, UTF-8 filenames).
 * Produces a standard .zip binary readable by macOS/Windows/Linux/Python zipfile.
 */
export function buildZipArchive(entries: ZipFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanName);
    const data = entry.data;
    const checksum = crc32(data);

    // Local file header (30 bytes + name)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // compression: STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    // Central directory header (46 bytes + name)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const meta = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (meta.includes(';base64')) {
    const binary =
      typeof atob === 'function'
        ? atob(payload)
        : Buffer.from(payload, 'base64').toString('binary');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(payload));
}

export function buildGeminiWebchatPrompt(project: ChibiProject): string {
  const scout = compileScoutPrompts(project.storyBible);
  const lines: string[] = [
    `AvEsLuTion What-If-Born Chibi Studio v4.3 — Zero-Install Render Bundle`,
    `=======================================================================`,
    `Title: ${project.storyboard.meta.title}`,
    `Slug: ${project.storyboard.meta.slug}`,
    `Format: ${project.format.aspectRatio} | Engine: ${project.format.engine} | Target: ${project.format.runtimeSec}s @ ${project.format.fps}fps`,
    ``,
    `1. UPLOAD THIS ZIP TO YOUR PYTHON RUNTIME WITH engine_v43/scripts/:`,
    `   - story_bible.json`,
    `   - vo_manifest.json`,
    `   - storyboard.json`,
    `   - sprites/*.png (cleaned RGBA sprites)`,
    `   - sets/*.png (16:9 documentary sets)`,
    `   - vo/*.wav (segmented narration clips)`,
    ``,
    `2. RUN THE v4.3 RENDER COMMANDS:`,
    `   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/vo_stitcher.py --manifest vo_manifest.json --out work/master_vo.wav`,
    `   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/audio_engine.py --storyboard storyboard.json --vo work/master_vo.wav --work work --out work/final_mix.wav`,
    `   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/engine.py --storyboard storyboard.json --audio work/final_mix.wav --envelope work/vo_envelope.npy --work work --out output`,
  ];

  if (project.format.aspectRatio === '9:16' || project.format.aspectRatio === 'dual') {
    lines.push(
      `   PYTHONDONTWRITEBYTECODE=1 python3 engine_v43/scripts/shorts_export.py --input output/${project.storyboard.meta.slug}.mp4 --output output/${project.storyboard.meta.slug}_9x16.mp4 --max-dur ${project.format.maxShortDur} --crf ${project.format.shortCrf}`,
    );
  }

  lines.push(
    ``,
    `3. SMART CHROMA SCOUT PROMPTS (IP-SAFE, 100% AvEsLuTion):`,
    ...Object.entries(scout.character_prompts).map(
      ([id, prompt]) =>
        `   [${id}] (${scout.character_chroma[id].effective.toUpperCase()} ${scout.character_chroma[id].hex}): ${prompt}`,
    ),
    ``,
    `4. SET PROMPTS (16:9):`,
    ...Object.entries(scout.set_prompts).map(([id, prompt]) => `   [${id}]: ${prompt}`),
    ``,
    `Branding & QA Rules: 100% AvEsLuTion branding, 0 missing caption words, 3px outer-rim alpha QA verified, Drive preview <= 6.4 MB faststart.`,
  );

  return lines.join('\n');
}

export function buildProjectZipBundle(project: ChibiProject): {
  bytes: Uint8Array;
  fileCount: number;
  fileNames: string[];
} {
  const encoder = new TextEncoder();
  const entries: ZipFileEntry[] = [];

  const storyBibleJson = JSON.stringify(
    serializeStoryBibleForEngine(project.storyBible),
    null,
    2,
  );
  const voManifestJson = JSON.stringify(
    serializeVoManifestForEngine(project.vo),
    null,
    2,
  );
  const storyboardJson = JSON.stringify(project.storyboard, null, 2);
  const webchatPrompt = buildGeminiWebchatPrompt(project);

  entries.push({ name: 'story_bible.json', data: encoder.encode(storyBibleJson) });
  entries.push({ name: 'vo_manifest.json', data: encoder.encode(voManifestJson) });
  entries.push({ name: 'storyboard.json', data: encoder.encode(storyboardJson) });
  entries.push({ name: 'gemini_webchat_prompt.txt', data: encoder.encode(webchatPrompt) });

  for (const [id, sprite] of Object.entries(project.sprites)) {
    const src = sprite.cleanDataUrl || sprite.rawDataUrl;
    if (src) {
      const bin = dataUrlToBytes(src);
      if (bin) {
        entries.push({ name: `sprites/${id}.png`, data: bin });
      }
    }
  }

  for (const [id, setAsset] of Object.entries(project.sets)) {
    if (setAsset.dataUrl) {
      const bin = dataUrlToBytes(setAsset.dataUrl);
      if (bin) {
        entries.push({ name: `sets/${id}.png`, data: bin });
      }
    }
  }

  for (const seg of project.vo.segments) {
    if (seg.audioDataUrl) {
      const bin = dataUrlToBytes(seg.audioDataUrl);
      if (bin) {
        const fname = seg.audioFileName || `seg_${String(seg.id).padStart(2, '0')}.wav`;
        const normalized = fname.startsWith('vo/') ? fname : `vo/${fname}`;
        entries.push({ name: normalized, data: bin });
      }
    }
  }

  const bytes = buildZipArchive(entries);
  return {
    bytes,
    fileCount: entries.length,
    fileNames: entries.map((e) => e.name),
  };
}
