import type { ChibiProject } from '../types/studio';
import { serializeVoManifestForEngine } from './captionAligner';
import { serializeStoryBibleForEngine } from './chromaGuard';
import { auditBridgeExportSafety, buildProtectedBridgeDirective } from './geminiBridge';
import { buildEpisodeManifest, STUDIO_VERSION } from './episodeManifest';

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
    cv.setUint32(38, 0x20, true); // Windows FILE_ATTRIBUTE_ARCHIVE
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
  try {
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
  } catch {
    return null;
  }
}

export function buildGeminiWebchatPrompt(project: ChibiProject): string {
  return buildProtectedBridgeDirective(project);
}

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, n)).padStart(3, '0');
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

export function buildCaptionsSrt(captions: ChibiProject['storyboard']['captions']): string {
  return captions
    .map((cap, idx) => {
      const text = cap.text || cap.words.map((item) => item.w).join(' ');
      return `${idx + 1}\n${formatSrtTimestamp(cap.start)} --> ${formatSrtTimestamp(cap.end)}\n${text}\n`;
    })
    .join('\n');
}

function guessAudioExt(fileName?: string, dataUrl?: string): string {
  const fromName = (fileName || '').match(/\.(mp3|wav|m4a|ogg|webm)$/i)?.[1]?.toLowerCase();
  if (fromName) return fromName;
  const fromMime = (dataUrl || '').match(/^data:audio\/([a-z0-9]+)/i)?.[1]?.toLowerCase();
  if (fromMime === 'mpeg') return 'mp3';
  if (fromMime === 'x-wav' || fromMime === 'wave') return 'wav';
  return fromMime || 'wav';
}

function guessImageExt(dataUrl: string): string {
  const fromMime = dataUrl.match(/^data:image\/([a-z0-9+.-]+)/i)?.[1]?.toLowerCase();
  if (fromMime === 'jpeg' || fromMime === 'jpg') return 'jpg';
  if (fromMime === 'webp') return 'webp';
  if (fromMime === 'svg+xml') return 'svg';
  return 'png';
}

function sanitizeZipFileSegment(name: string, fallback: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() || '';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned || fallback;
}

export function buildProjectZipBundle(project: ChibiProject): {
  bytes: Uint8Array;
  fileCount: number;
  fileNames: string[];
  sealed: boolean;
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
  const episodeManifestJson = JSON.stringify(
    buildEpisodeManifest(project, { updatedBy: 'studio-ui' }),
    null,
    2,
  );
  const bridgeHandoff = buildProtectedBridgeDirective(project);
  const captionsSrt = buildCaptionsSrt(project.storyboard.captions || []);
  const howToGuide = [
    `AvEsLuTion Chibi Studio — Episode Package Guide (v${STUDIO_VERSION})`,
    `Episode: ${project.storyboard.meta.title || project.name}`,
    `========================================================`,
    ``,
    `WHAT IS INSIDE THIS ZIP:`,
    `- episode.manifest.json Lightweight v4.3.1 closed-loop episode manifest (Drive & headless compatible)`,
    `- sets/                 16:9 painted background scenes`,
    `- sprites/              Transparent PNG chibi characters (chroma-keyed)`,
    `- vo/                   Master voiceover audio (and any per-scene clips)`,
    `- captions.srt          Time-synced subtitles ready for CapCut, Premiere, DaVinci, or YouTube`,
    `- storyboard.json       Complete timed shot list, actor positions, camera moves & overlays`,
    `- story_bible.json      Character visual DNA & location descriptions`,
    `- vo_manifest.json      Voiceover script segments & durations`,
    ``,
    `HOW TO USE THIS PACKAGE:`,
    `1. Edit in CapCut / Premiere Pro / DaVinci Resolve:`,
    `   - Unzip this folder.`,
    `   - Import vo/master_voiceover.* onto your audio track.`,
    `   - Import captions.srt for instant time-synced captions.`,
    `   - Drop sets/ on your background track and sprites/ on top (already transparent PNGs).`,
    ``,
    `2. Or render headlessly / in AvEsLuTion Studio:`,
    `   - Copy this unzipped folder into episodes/<slug>/ and run headless_runner.py,`,
    `     or re-open AvEsLuTion Chibi Studio and click "Local 1080p MP4" on Step 9 Export.`,
  ].join('\n');

  entries.push({ name: 'README_HOW_TO_USE.txt', data: encoder.encode(howToGuide) });
  entries.push({ name: 'episode.manifest.json', data: encoder.encode(episodeManifestJson) });
  entries.push({ name: 'story_bible.json', data: encoder.encode(storyBibleJson) });
  entries.push({ name: 'vo_manifest.json', data: encoder.encode(voManifestJson) });
  entries.push({ name: 'storyboard.json', data: encoder.encode(storyboardJson) });
  entries.push({ name: 'captions.srt', data: encoder.encode(captionsSrt) });
  entries.push({ name: 'bridge_handoff.txt', data: encoder.encode(bridgeHandoff) });

  for (const [id, sprite] of Object.entries(project.sprites)) {
    const src = sprite.cleanDataUrl || sprite.rawDataUrl;
    if (src) {
      const bin = dataUrlToBytes(src);
      if (bin) {
        const safeId = sanitizeZipFileSegment(id, 'sprite');
        const ext = guessImageExt(src);
        entries.push({ name: `sprites/${safeId}.${ext}`, data: bin });
      }
    }
  }

  for (const [id, setAsset] of Object.entries(project.sets)) {
    if (setAsset.dataUrl) {
      const bin = dataUrlToBytes(setAsset.dataUrl);
      if (bin) {
        const safeId = sanitizeZipFileSegment(id, 'scene');
        const ext = guessImageExt(setAsset.dataUrl);
        entries.push({ name: `sets/${safeId}.${ext}`, data: bin });
      }
    }
  }

  const masterVoDataUrl = project.vo.masterAudioDataUrl;
  if (masterVoDataUrl) {
    const bin = dataUrlToBytes(masterVoDataUrl);
    if (bin) {
      const ext = guessAudioExt(project.vo.masterAudioFileName, masterVoDataUrl);
      entries.push({ name: `vo/master_voiceover.${ext}`, data: bin });
    }
  }

  const usedVoNames = new Set(entries.map((e) => e.name));
  for (const seg of project.vo.segments) {
    // Skip segments that simply mirror the unified masterAudioDataUrl to avoid doubling ZIP size
    if (seg.audioDataUrl && seg.audioDataUrl !== masterVoDataUrl) {
      const bin = dataUrlToBytes(seg.audioDataUrl);
      if (bin) {
        const fallbackName = `seg_${String(seg.id).padStart(2, '0')}.${guessAudioExt(seg.audioFileName, seg.audioDataUrl)}`;
        const safeName = sanitizeZipFileSegment(seg.audioFileName || fallbackName, fallbackName);
        const normalized = `vo/${safeName}`;
        if (!usedVoNames.has(normalized)) {
          usedVoNames.add(normalized);
          entries.push({ name: normalized, data: bin });
        }
      }
    }
  }

  const fileNames = entries.map((e) => e.name);
  const safety = auditBridgeExportSafety(fileNames, bridgeHandoff);
  const bytes = buildZipArchive(entries);
  return {
    bytes,
    fileCount: entries.length,
    fileNames,
    sealed: safety.sealed,
  };
}
