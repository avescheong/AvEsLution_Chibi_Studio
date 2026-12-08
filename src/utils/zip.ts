import type {
  AspectRatioMode,
  ChibiProject,
  EpisodeManifestV43,
  FormatSettings,
  NarratorVoice,
  RuntimePreset,
  SetAsset,
  SpriteAsset,
  StoryBible,
  StoryboardV43,
  VoSegment,
} from '../types/studio';
import { DEFAULT_ALPHA_CONFIG } from './alphaProcessor';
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

const MAX_IMPORT_ZIP_ENTRIES = 512;
const MAX_IMPORT_ZIP_TOTAL_BYTES = 180 * 1024 * 1024; // 180 MB unpacked safety cap

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  if (typeof Buffer !== 'undefined' && typeof window === 'undefined') {
    return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DEFLATE decompression is not supported in this browser.');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const safeCopy = new Uint8Array(compressed.byteLength);
  safeCopy.set(compressed);
  await writer.write(safeCopy);
  await writer.close();
  const chunks: Uint8Array[] = [];
  const reader = ds.readable.getReader();
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_IMPORT_ZIP_TOTAL_BYTES) {
        throw new Error('ZIP entry exceeds maximum allowed uncompressed size.');
      }
      chunks.push(value);
    }
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function guessMimeFromExt(filePath: string): string {
  const ext = (filePath.split('.').pop() || '').toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'm4a':
      return 'audio/mp4';
    case 'ogg':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    default:
      return 'application/octet-stream';
  }
}

function snapToRuntimePreset(sec: number): RuntimePreset {
  const presets: RuntimePreset[] = [60, 90, 120, 180, 300];
  if (!Number.isFinite(sec) || sec <= 0) return 180;
  let best: RuntimePreset = 180;
  let bestDiff = Infinity;
  for (const p of presets) {
    const diff = Math.abs(p - sec);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = p;
    }
  }
  return best;
}

/**
 * Pure cross-platform PKZIP reader (supports STORE method 0 and DEFLATE method 8).
 * Enforces path-traversal hygiene, entry/size caps, and CRC32 integrity verification.
 */
export async function parseZipEntries(zipBytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  if (zipBytes.byteLength < 22) {
    throw new Error('File is too small to be a valid .zip archive.');
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Scan backwards for End of Central Directory (PK\x05\x06)
  const minOffset = Math.max(0, zipBytes.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = zipBytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Could not find ZIP directory header. Make sure the file is a valid .zip archive.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralSize = view.getUint32(eocdOffset + 12, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries > MAX_IMPORT_ZIP_ENTRIES) {
    throw new Error(`ZIP archive has too many files (${totalEntries}; max ${MAX_IMPORT_ZIP_ENTRIES}).`);
  }
  if (centralOffset + centralSize > zipBytes.byteLength) {
    throw new Error('ZIP central directory is truncated or corrupted.');
  }

  const decoder = new TextDecoder('utf-8');
  const rawEntries = new Map<string, Uint8Array>();
  let cursor = centralOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > zipBytes.byteLength || view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Corrupted ZIP central directory entry.');
    }
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const rawName = decoder.decode(zipBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || normalized.endsWith('/')) continue;
    if (
      normalized.includes('\0') ||
      normalized.split('/').some((seg) => seg === '..') ||
      normalized.startsWith('__MACOSX/')
    ) {
      continue;
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_IMPORT_ZIP_TOTAL_BYTES) {
      throw new Error('ZIP archive exceeds the 180 MB unpacked safety limit.');
    }

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(`Invalid local file header for "${normalized}".`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBytes.byteLength) {
      throw new Error(`Truncated ZIP payload for "${normalized}".`);
    }

    const slice = zipBytes.subarray(dataStart, dataEnd);
    let data: Uint8Array;
    if (method === 0) {
      data = slice.slice();
    } else if (method === 8) {
      data = await inflateRawBytes(slice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) for "${normalized}".`);
    }

    if (crc32(data) !== expectedCrc) {
      throw new Error(`ZIP integrity check (CRC32) failed for "${normalized}".`);
    }
    rawEntries.set(normalized, data);
  }

  // If user re-zipped an extracted folder (e.g. `my_episode/storyboard.json`), unwrap the single root prefix
  const keys = Array.from(rawEntries.keys());
  if (keys.length > 0 && !rawEntries.has('storyboard.json') && !rawEntries.has('episode.manifest.json')) {
    const firstSlash = keys[0].indexOf('/');
    if (firstSlash > 0) {
      const commonPrefix = keys[0].slice(0, firstSlash + 1);
      if (keys.every((k) => k.startsWith(commonPrefix))) {
        const unwrapped = new Map<string, Uint8Array>();
        for (const [k, v] of rawEntries.entries()) {
          unwrapped.set(k.slice(commonPrefix.length), v);
        }
        return unwrapped;
      }
    }
  }

  return rawEntries;
}

/**
 * Reconstructs a full ChibiProject from an exported AvEsLuTion Episode Package (.zip).
 * Supports both v4.3.1+ manifests (`episode.manifest.json`) and legacy `story_bible.json` bundles.
 */
export async function importEpisodeZipBytes(
  zipBytes: Uint8Array,
  fallbackFormat: FormatSettings = {
    engine: 'chibi_v43_rgba',
    aspectRatio: 'dual',
    runtimeSec: 180,
    wpm: 145,
    fps: 30,
    exportShort: true,
    maxShortDur: 59,
    shortCrf: 22,
  },
): Promise<ChibiProject> {
  const entries = await parseZipEntries(zipBytes);
  const decoder = new TextDecoder('utf-8');

  const readJson = <T,>(name: string): T | null => {
    const bytes = entries.get(name);
    if (!bytes) return null;
    try {
      return JSON.parse(decoder.decode(bytes)) as T;
    } catch {
      return null;
    }
  };

  const manifest = readJson<EpisodeManifestV43>('episode.manifest.json');
  const storyboard = readJson<StoryboardV43>('storyboard.json');
  const rawBible = readJson<StoryBible>('story_bible.json');
  const rawVo = readJson<{
    voice?: string;
    voice_name?: string;
    silence_remove?: boolean;
    lead_in_ms?: number;
    max_words?: number;
    max_chars?: number;
    master_duration_sec?: number;
    segments?: Array<{
      id?: number;
      file?: string;
      audio_file?: string;
      text?: string;
      gap_after?: number;
      duration?: number;
      duration_sec?: number;
    }>;
  }>('vo_manifest.json');

  if (!storyboard || !storyboard.meta || !Array.isArray(storyboard.shots)) {
    throw new Error('ZIP does not contain a valid AvEsLuTion Episode Package (missing storyboard.json).');
  }

  const storyBible: StoryBible = rawBible || {
    story_title: manifest?.title || storyboard.meta.title || 'Imported Episode',
    characters: Object.entries(manifest?.sprites || {}).map(([id, sp]) => ({
      id,
      name: id.replace(/_/g, ' '),
      anatomy_or_species: 'chibi',
      canonical_traits: [],
      headgear: '',
      attire: '',
      signature_prop: '',
      sources: [],
      chroma_override: sp.chroma === '#FF00FF' ? 'magenta' : 'green',
    })),
    locations: Object.entries(manifest?.sets || {}).map(([id]) => ({
      id,
      name: id.replace(/_/g, ' '),
      lighting: 'day',
      sources: [],
      architecture_and_landmarks: '',
    })),
  };

  // Rehydrate sets/*
  const sets: Record<string, SetAsset> = {};
  for (const [entryPath, data] of entries.entries()) {
    if (!entryPath.startsWith('sets/')) continue;
    const base = entryPath.slice('sets/'.length);
    if (!base || base.includes('/')) continue;
    const id = base.replace(/\.[^.]+$/, '');
    const bibleLoc = storyBible.locations.find((l) => l.id === id);
    sets[id] = {
      id,
      name: bibleLoc?.name || id,
      lighting: bibleLoc?.lighting === 'night' ? 'night' : 'day',
      source: 'uploaded',
      dataUrl: bytesToDataUrl(data, guessMimeFromExt(entryPath)),
    };
  }

  // Rehydrate sprites/* (preserving naturalFacing from episode.manifest.json)
  const sprites: Record<string, SpriteAsset> = {};
  for (const [entryPath, data] of entries.entries()) {
    if (!entryPath.startsWith('sprites/')) continue;
    const base = entryPath.slice('sprites/'.length);
    if (!base || base.includes('/')) continue;
    const id = base.replace(/\.[^.]+$/, '');
    const manifestMeta = manifest?.sprites?.[id];
    const bibleChar = storyBible.characters.find((c) => c.id === id);
    const dataUrl = bytesToDataUrl(data, guessMimeFromExt(entryPath));
    const keyDetected: 'green' | 'magenta' =
      manifestMeta?.chroma === '#FF00FF' ? 'magenta' : 'green';
    sprites[id] = {
      id,
      label: bibleChar?.name?.toUpperCase() || id.toUpperCase(),
      source: 'uploaded',
      rawDataUrl: dataUrl,
      cleanDataUrl: dataUrl,
      naturalFacing: manifestMeta?.naturalFacing === -1 ? -1 : 1,
      config: { ...DEFAULT_ALPHA_CONFIG },
      audit: {
        passed: manifestMeta?.alphaAuditPassed ?? true,
        status: manifestMeta?.alphaAuditPassed === false ? 'FAIL' : 'PASS',
        keyDetected,
        rimSpillPixels: 0,
        rimSpillPct: 0,
        whiteHaloPct: 0,
        eyeZonePreserved: true,
        trappedPocketsRemoved: 0,
        notes: ['Imported from Episode Package (.zip).'],
      },
    };
  }

  // Rehydrate vo/*
  let masterAudioDataUrl: string | undefined;
  let masterAudioFileName: string | undefined;
  const clipAudioByName = new Map<string, { fileName: string; dataUrl: string }>();

  for (const [entryPath, data] of entries.entries()) {
    if (!entryPath.startsWith('vo/')) continue;
    const fileName = entryPath.slice('vo/'.length);
    if (!fileName || fileName.includes('/')) continue;
    const dataUrl = bytesToDataUrl(data, guessMimeFromExt(entryPath));
    clipAudioByName.set(fileName, { fileName, dataUrl });
    if (/^master_voiceover\./i.test(fileName)) {
      masterAudioDataUrl = dataUrl;
      masterAudioFileName = fileName;
    }
  }

  if (!masterAudioDataUrl && manifest?.files?.masterVo) {
    const manifestVoName = manifest.files.masterVo.replace(/^vo\//, '');
    const found = clipAudioByName.get(manifestVoName);
    if (found) {
      masterAudioDataUrl = found.dataUrl;
      masterAudioFileName = found.fileName;
    }
  }

  const segments: VoSegment[] = (rawVo?.segments || []).map((seg, idx) => {
    const segId = Number(seg.id || idx + 1);
    const rawFile = seg.file || seg.audio_file;
    const explicitFile = typeof rawFile === 'string' ? rawFile.replace(/^vo\//, '') : undefined;
    const matchedClip = explicitFile ? clipAudioByName.get(explicitFile) : undefined;
    return {
      id: segId,
      sceneTitle: `Segment ${segId}`,
      text: String(seg.text || ''),
      deliveryStyle: 'documentary_narrator',
      gap_after: Number(seg.gap_after ?? 0.2),
      durationSec: Number(seg.duration ?? seg.duration_sec ?? 4),
      audioDataUrl: matchedClip?.dataUrl,
      audioFileName: matchedClip?.fileName,
      silenceTrimmed: Boolean(rawVo?.silence_remove ?? true),
    };
  });

  const durationSec = Number(
    rawVo?.master_duration_sec ||
      manifest?.format?.targetDurationSec ||
      storyboard.meta.duration ||
      fallbackFormat.runtimeSec,
  );

  const rawAspect = manifest?.format?.aspectRatio;
  const aspectRatio: AspectRatioMode =
    rawAspect === '16:9' || rawAspect === '9:16' || rawAspect === 'dual'
      ? rawAspect
      : fallbackFormat.aspectRatio;

  const rawVoice = rawVo?.voice || rawVo?.voice_name;
  const voice: NarratorVoice =
    rawVoice === 'Fenrir' || rawVoice === 'Kore' || rawVoice === 'Puck' || rawVoice === 'Charon'
      ? rawVoice
      : 'Charon';

  const safeStoryboard: StoryboardV43 = {
    ...storyboard,
    captions: Array.isArray(storyboard.captions) ? storyboard.captions : [],
    audio_acts: Array.isArray(storyboard.audio_acts) ? storyboard.audio_acts : [],
    sfx: Array.isArray(storyboard.sfx) ? storyboard.sfx : [],
    impacts: Array.isArray(storyboard.impacts) ? storyboard.impacts : [],
    shakes: Array.isArray(storyboard.shakes) ? storyboard.shakes : [],
    corkboard_notes: storyboard.corkboard_notes || {},
  };

  return {
    id: `zip-${Date.now()}`,
    name: manifest?.title || storyBible.story_title || storyboard.meta.title || 'Imported Episode',
    track: 'greek_myth',
    updatedAt: new Date().toISOString(),
    format: {
      ...fallbackFormat,
      aspectRatio,
      runtimeSec: snapToRuntimePreset(manifest?.format?.targetDurationSec || durationSec),
      fps: Number(manifest?.format?.fps || fallbackFormat.fps),
      exportShort: manifest?.format?.exportShort ?? fallbackFormat.exportShort,
      maxShortDur: Number(manifest?.format?.maxShortDur || fallbackFormat.maxShortDur),
      shortCrf: Number(manifest?.format?.shortCrf || fallbackFormat.shortCrf),
    },
    storyBible,
    vo: {
      voice,
      silenceRemove: Boolean(rawVo?.silence_remove ?? true),
      leadInMs: Number(rawVo?.lead_in_ms ?? -35),
      maxWords: Number(rawVo?.max_words ?? 6),
      maxChars: Number(rawVo?.max_chars ?? 42),
      masterAudioDataUrl,
      masterAudioFileName,
      masterDurationSec: Number.isFinite(durationSec) && durationSec > 0 ? durationSec : undefined,
      segments,
    },
    sprites,
    sets,
    storyboard: safeStoryboard,
  };
}

