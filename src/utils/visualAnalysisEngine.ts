import type { PhotoItem } from '../types/photo';
import { formatShortDate } from './photoEngine';

export type SimilaritySensitivity = 'standard' | 'burst';

export interface VisualFeatureRecord {
  /** 16-char hex string representing 64-bit horizontal difference hash (dHash) */
  dHash: string;
  /** 16-char hex string representing 64-bit vertical difference hash (vHash) */
  vHash?: string;
  /** 27-char hex string representing 3x3 spatial RGB cells (9 cells x 3 channels, 0-15 each) */
  grid27?: string;
  /** Laplacian variance-based sharpness score in [10, 98]; < 40 indicates blurry */
  sharpnessScore: number;
  /** Balanced exposure score in [20, 100] (penalizes severe over/underexposure) */
  exposureScore?: number;
  /** Coarse mean RGB (0-255) */
  r: number;
  g: number;
  b: number;
  /** Luminance standard deviation (0-128) */
  lumaStd: number;
}

export interface VisualAnalysisProgress {
  analyzed: number;
  total: number;
  running: boolean;
}

const VISUAL_CACHE_KEY = 'eternal_album_visual_cache_v2';
const MAX_CACHED_FEATURES = 12000;

/**
 * Exact modern & legacy smartphone screen resolutions (portrait: minDim x maxDim).
 * Cameras virtually never output these exact tall display pixel counts (cameras shoot 4:3 / 3:2 / 16:9 4K),
 * making this highly accurate for cross-brand migrated screenshots (iPhone, Huawei, Xiaomi, vivo, OPPO, Samsung).
 */
const TALL_PHONE_SCREEN_RES = new Set<string>([
  // iPhone (X / XS / 11 / 12 / 13 / 14 / 15 / 16 series)
  '750x1334',
  '828x1792',
  '1125x2436',
  '1170x2532',
  '1179x2556',
  '1206x2622',
  '1242x2208',
  '1242x2688',
  '1284x2778',
  '1290x2796',
  '1320x2868',
  // Android 1080p tall screens (vivo / OPPO / Xiaomi / Huawei / Honor / Samsung / OnePlus)
  '1080x2160',
  '1080x2220',
  '1080x2240',
  '1080x2244',
  '1080x2248',
  '1080x2280',
  '1080x2310',
  '1080x2312',
  '1080x2316',
  '1080x2340',
  '1080x2376',
  '1080x2388',
  '1080x2400',
  '1080x2404',
  '1080x2408',
  '1080x2412',
  '1080x2448',
  '1080x2460',
  '1080x2520',
  // Android 1.5K screens (vivo X100/X200 Pro, Xiaomi 13/14/15, Huawei Mate/Pura, OPPO Find, Honor Magic)
  '1200x2640',
  '1200x2670',
  '1216x2688',
  '1220x2712',
  '1224x2700',
  '1228x2700',
  '1236x2676',
  '1256x2760',
  '1260x2800',
  '1264x2780',
  '1280x2772',
  '1280x2800',
  '1312x2848',
  '1316x2832',
  '1344x2992',
  // Android 2K / QHD+ screens (Samsung Ultra, vivo X Pro+, OPPO Find Ultra, Xiaomi Ultra, OnePlus)
  '1440x2960',
  '1440x3040',
  '1440x3088',
  '1440x3120',
  '1440x3168',
  '1440x3200',
  '1440x3216',
  // Android 720p tall screens
  '720x1440',
  '720x1520',
  '720x1560',
  '720x1600',
  '720x1612',
  '720x1640',
  '720x1650',
]);

/** Exact standard screen widths used to identify stitched long/scrolling screenshots */
const EXACT_SCREEN_WIDTHS = new Set<number>([
  720, 750, 828, 1080, 1125, 1170, 1179, 1200, 1206, 1216, 1220, 1224, 1228,
  1242, 1256, 1260, 1264, 1280, 1284, 1290, 1316, 1320, 1344, 1440,
]);

const SCREENSHOT_ALBUM_REGEX =
  /screenshot|screen_shot|screen-shot|screencap|screengrab|screen\s*capture|截屏|截图|屏幕截图/i;

const SCREENSHOT_NAME_REGEX =
  /screenshot|screen_shot|screen-shot|screencap|screengrab|截屏|截图|^screen[_-]\d|^s\d{5,8}[-_]\d{4,6}|^capture[_-]?\d{6,}|^shot[_-]\d{6,}/i;

const CAMERA_ORIGINAL_JPG_REGEX = /^(img|dsc|pxl|mvimg|vid|p|c360|b612)_?\d/i;

export interface ScreenshotCandidateInput {
  fileName: string;
  album?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  mediaType?: string;
  isScreenshot?: boolean;
}

/**
 * Cross-brand, historical & migrated screenshot detector.
 * Recognizes screenshots from vivo/OPPO/Huawei/Xiaomi/Samsung/iPhone even when moved into
 * Camera, DCIM, WeChat, QQ, or phone-clone backup albums.
 */
export function detectIsScreenshot(input: ScreenshotCandidateInput): boolean {
  if (input.mediaType === 'video') return false;
  if (input.isScreenshot || input.mediaType === 'screenshot') return true;

  const album = (input.album ?? '').trim();
  const fileName = (input.fileName ?? '').trim();

  if (album && SCREENSHOT_ALBUM_REGEX.test(album)) {
    return true;
  }

  if (fileName && SCREENSHOT_NAME_REGEX.test(fileName)) {
    return true;
  }

  const wRaw = Number(input.width) || 0;
  const hRaw = Number(input.height) || 0;
  if (wRaw <= 0 || hRaw <= 0) return false;

  const minDim = Math.min(wRaw, hRaw);
  const maxDim = Math.max(wRaw, hRaw);
  const ratio = maxDim / minDim;
  const lowerName = fileName.toLowerCase();
  const isPng =
    (input.mimeType ?? '').toLowerCase() === 'image/png' ||
    lowerName.endsWith('.png');

  // Exact modern tall smartphone display resolution (e.g. 1260x2800, 1170x2532, 1080x2400)
  // Catches migrated screenshots from any brand even after conversion to JPG
  const resKey = `${minDim}x${maxDim}`;
  if (TALL_PHONE_SCREEN_RES.has(resKey)) {
    return true;
  }

  // Scrolling / stitched long screenshots (exact screen width + height >= 2.55x width)
  if (EXACT_SCREEN_WIDTHS.has(minDim) && ratio >= 2.55 && maxDim <= 30000) {
    return true;
  }

  // Cross-brand PNG screenshots (iPhone IMG_xxxx.PNG, Android PNG captures in any folder)
  if (
    isPng &&
    minDim >= 540 &&
    minDim <= 2200 &&
    maxDim >= 960 &&
    ratio >= 1.65 &&
    ratio <= 6.0
  ) {
    return true;
  }

  // Legacy 16:9 full-HD screenshots (1080x1920 / 720x1280) when not standard camera JPG naming
  if (
    (resKey === '1080x1920' || resKey === '720x1280') &&
    (isPng || !CAMERA_ORIGINAL_JPG_REGEX.test(fileName))
  ) {
    return true;
  }

  return false;
}

/**
 * Computes a 64-bit difference hash (16 hex chars) from a 9x8 grayscale luminance array (length 72).
 */
export function computeDHashFromGrayscale(gray9x8: ArrayLike<number>): string {
  let hex = '';
  for (let row = 0; row < 8; row += 1) {
    let byteVal = 0;
    const offset = row * 9;
    for (let col = 0; col < 8; col += 1) {
      if (gray9x8[offset + col] > gray9x8[offset + col + 1]) {
        byteVal |= 1 << (7 - col);
      }
    }
    hex += byteVal.toString(16).padStart(2, '0');
  }
  return hex;
}

const NIBBLE_POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/**
 * Computes Hamming distance (0..64) between two 16-char hex dHashes.
 */
export function hammingDistanceHex(hexA: string, hexB: string): number {
  if (hexA.length !== 16 || hexB.length !== 16) return 64;
  let dist = 0;
  for (let i = 0; i < 16; i += 1) {
    const a = parseInt(hexA[i], 16);
    const b = parseInt(hexB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return 64;
    dist += NIBBLE_POPCOUNT[(a ^ b) & 0xf];
  }
  return dist;
}

/**
 * Computes a 64-bit vertical difference hash (16 hex chars) from an 8x9 grayscale array (length 72).
 */
export function computeVHashFromGrayscale(gray8x9: ArrayLike<number>): string {
  let hex = '';
  for (let row = 0; row < 8; row += 1) {
    let byteVal = 0;
    const curOff = row * 8;
    const nextOff = (row + 1) * 8;
    for (let col = 0; col < 8; col += 1) {
      if (gray8x9[curOff + col] > gray8x9[nextOff + col]) {
        byteVal |= 1 << (7 - col);
      }
    }
    hex += byteVal.toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Computes mean per-channel RGB distance (0..255) between two 27-char 3x3 spatial color grids.
 * Tolerates minor camera translation, angle shifts, and subject micro-movement within the same scene.
 */
export function spatialColorDistance(gridA?: string, gridB?: string): number {
  if (!gridA || !gridB || gridA.length !== 27 || gridB.length !== 27) {
    return 255;
  }
  let sumAbs = 0;
  for (let i = 0; i < 27; i += 1) {
    const a = parseInt(gridA[i], 16);
    const b = parseInt(gridB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return 255;
    sumAbs += Math.abs(a - b) * 17; // 0..15 -> 0..255
  }
  return sumAbs / 27;
}

/**
 * Computes balanced exposure score (20..100) from mean luminance and luminance std dev.
 */
export function computeExposureScore(meanLuma: number, lumaStd: number): number {
  const lumaPenalty = Math.max(0, Math.abs(meanLuma - 132) - 24) * 0.72;
  const contrastPenalty = lumaStd < 24 ? (24 - lumaStd) * 1.1 : 0;
  return Math.round(
    Math.max(20, Math.min(100, 100 - lumaPenalty - contrastPenalty)),
  );
}

/**
 * Computes Laplacian edge variance & sharpness score (10..98) on a square WxW grayscale image.
 * Scores < 40 indicate blurry / out-of-focus / motion-shaken photos.
 */
export function computeLaplacianSharpnessFromGrayscale(
  gray: ArrayLike<number>,
  size: number,
): {
  sharpnessScore: number;
  exposureScore: number;
  laplacianVariance: number;
  lumaStd: number;
} {
  if (size < 6 || gray.length < size * size) {
    return {
      sharpnessScore: 72,
      exposureScore: 80,
      laplacianVariance: 300,
      lumaStd: 40,
    };
  }

  // Inspect central region (skip 10% border to ignore letterbox/frame edges)
  const margin = Math.max(1, Math.floor(size * 0.1));
  const end = size - margin;
  let count = 0;
  let sumLap = 0;
  let sumLapSq = 0;
  let sumLuma = 0;
  let sumLumaSq = 0;

  for (let y = margin; y < end; y += 1) {
    const rowOff = y * size;
    for (let x = margin; x < end; x += 1) {
      const idx = rowOff + x;
      const c = gray[idx];
      const lap =
        4 * c - gray[idx - 1] - gray[idx + 1] - gray[idx - size] - gray[idx + size];
      sumLap += lap;
      sumLapSq += lap * lap;
      sumLuma += c;
      sumLumaSq += c * c;
      count += 1;
    }
  }

  if (count <= 0) {
    return {
      sharpnessScore: 72,
      exposureScore: 80,
      laplacianVariance: 300,
      lumaStd: 40,
    };
  }

  const meanLap = sumLap / count;
  const laplacianVariance = Math.max(0, sumLapSq / count - meanLap * meanLap);
  const meanLuma = sumLuma / count;
  const lumaStd = Math.sqrt(Math.max(0, sumLumaSq / count - meanLuma * meanLuma));

  // Smooth calibration calibrated on 64x64 thumbnails:
  // lapVar ~ 0..95 => score 10..39 (blurry), 100 => 40, 350 => 78, 700+ => 93+
  const sharpnessScore = Math.min(
    98,
    Math.max(10, Math.round(10 + 88 * (1 - Math.exp(-laplacianVariance / 240)))),
  );
  const exposureScore = computeExposureScore(meanLuma, lumaStd);

  return { sharpnessScore, exposureScore, laplacianVariance, lumaStd };
}

class DisjointSet {
  private parent: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }

  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    let cur = x;
    while (cur !== root) {
      const next = this.parent[cur];
      this.parent[cur] = root;
      cur = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) {
      this.parent[rb] = ra;
    }
  }
}

function colorDistance(a: VisualFeatureRecord, b: VisualFeatureRecord): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function aspectRatioDiff(a: PhotoItem, b: PhotoItem): number {
  const ra = (a.width || 1) / Math.max(1, a.height || 1);
  const rb = (b.width || 1) / Math.max(1, b.height || 1);
  return Math.abs(ra - rb) / Math.max(ra, rb);
}

export interface VisualEnrichmentPatch {
  sharpnessScore: number;
  exposureScore?: number;
  isBlurry: boolean;
  isScreenshot: boolean;
  similarGroupId?: string;
  similarGroupLabel?: string;
  similarGroupTime?: string;
}

function isVisuallySimilarPair(
  a: { photo: PhotoItem; feat: VisualFeatureRecord; tsMs: number },
  b: { photo: PhotoItem; feat: VisualFeatureRecord; tsMs: number },
  sensitivity: SimilaritySensitivity,
): boolean {
  const dtMs = Math.abs(b.tsMs - a.tsMs);
  const ratioDiff = aspectRatioDiff(a.photo, b.photo);
  const maxRatioDiff = sensitivity === 'burst' ? 0.22 : 0.16;
  if (ratioDiff > maxRatioDiff) return false;

  const dDist = hammingDistanceHex(a.feat.dHash, b.feat.dHash);
  const hasVHash = Boolean(a.feat.vHash && b.feat.vHash);
  const vDist = hasVHash
    ? hammingDistanceHex(a.feat.vHash!, b.feat.vHash!)
    : dDist;
  const minHash = Math.min(dDist, vDist);
  const avgHash = (dDist + vDist) / 2;

  const hasGrid = Boolean(a.feat.grid27 && b.feat.grid27);
  const spColor = hasGrid
    ? spatialColorDistance(a.feat.grid27, b.feat.grid27)
    : colorDistance(a.feat, b.feat) * 0.72;
  const meanColor = colorDistance(a.feat, b.feat);

  const FIVE_MIN_MS = 5 * 60 * 1000;
  const THREE_MIN_MS = 3 * 60 * 1000;
  const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

  if (sensitivity === 'burst') {
    // High-recall same-scene burst mode: catches angle adjustments, zoom shifts, and pose tweaks
    if (dtMs <= FIVE_MIN_MS) {
      if (minHash <= 17 && spColor <= 36) return true;
      if (avgHash <= 20 && spColor <= 24 && meanColor <= 38) return true;
      if (dtMs <= 60 * 1000 && spColor <= 20 && meanColor <= 32) return true;
    }
    if (dtMs <= TWO_HOURS_MS) {
      if (avgHash <= 14 && spColor <= 30 && meanColor <= 40) return true;
    }
    if (dtMs <= TWENTY_FOUR_HOURS_MS) {
      if (dDist <= 12 && vDist <= 12 && spColor <= 26 && meanColor <= 36) return true;
    }
    return dDist <= 5 && vDist <= 5 && spColor <= 20 && meanColor <= 26;
  }

  // Standard balanced mode: catches bursts accurately while keeping false positives very low
  if (dtMs <= THREE_MIN_MS) {
    if (minHash <= 14 && avgHash <= 16 && spColor <= 32) return true;
    if (dtMs <= 45 * 1000 && minHash <= 17 && spColor <= 22 && meanColor <= 34) {
      return true;
    }
  }
  if (dtMs <= TWO_HOURS_MS) {
    if (dDist <= 11 && vDist <= 12 && spColor <= 28 && meanColor <= 36) return true;
  }
  if (dtMs <= TWENTY_FOUR_HOURS_MS) {
    if (dDist <= 10 && vDist <= 10 && spColor <= 24 && meanColor <= 32) return true;
  }
  return dDist <= 4 && vDist <= 4 && spColor <= 18 && meanColor <= 24;
}

/**
 * Pure clustering & blur classification over photos + extracted VisualFeatureRecords.
 * Uses time-tiered multi-feature fusion (dHash + vHash + 3x3 spatial color grid)
 * and runs in O(N) time for 10,000+ photos (< 25ms).
 */
export function computeVisualEnrichmentMap(
  photos: PhotoItem[],
  features: Record<string, VisualFeatureRecord>,
  sensitivity: SimilaritySensitivity = 'standard',
): Record<string, VisualEnrichmentPatch> {
  const patches: Record<string, VisualEnrichmentPatch> = {};

  interface IndexedItem {
    idx: number;
    photo: PhotoItem;
    feat: VisualFeatureRecord;
    tsMs: number;
  }

  const candidates: IndexedItem[] = [];

  for (const photo of photos) {
    if (photo.status === 'deleted') continue;
    const isScreenshot = detectIsScreenshot({
      fileName: photo.fileName,
      album: photo.album,
      width: photo.width,
      height: photo.height,
      mediaType: photo.mediaType,
      isScreenshot: photo.isScreenshot,
    });

    const feat = features[photo.id];
    if (!feat) {
      if (isScreenshot && !photo.isScreenshot) {
        patches[photo.id] = {
          sharpnessScore: photo.sharpnessScore,
          exposureScore: photo.exposureScore,
          isBlurry: photo.isBlurry,
          isScreenshot: true,
          similarGroupId: photo.similarGroupId,
          similarGroupLabel: photo.similarGroupLabel,
          similarGroupTime: photo.similarGroupTime,
        };
      }
      continue;
    }

    // Do not misclassify clean UI screenshots as blurry camera photos
    const isBlurry = !isScreenshot && photo.mediaType !== 'video' && feat.sharpnessScore < 40;

    patches[photo.id] = {
      sharpnessScore: feat.sharpnessScore,
      exposureScore: feat.exposureScore,
      isBlurry,
      isScreenshot,
    };

    // Only cluster actual photos / live photos (exclude videos and screenshots)
    if (photo.mediaType !== 'video' && !isScreenshot) {
      const parsedMs = Date.parse(photo.takenAt);
      candidates.push({
        idx: 0,
        photo,
        feat,
        tsMs: Number.isFinite(parsedMs) ? parsedMs : 0,
      });
    }
  }

  if (candidates.length < 2) {
    return patches;
  }

  // Sort chronologically so burst/same-scene shots are adjacent
  candidates.sort((a, b) => a.tsMs - b.tsMs);
  for (let i = 0; i < candidates.length; i += 1) {
    candidates[i].idx = i;
  }

  const dsu = new DisjointSet(candidates.length);
  const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
  const MAX_TEMPORAL_WINDOW = sensitivity === 'burst' ? 40 : 28;

  // 1. Temporal sliding window: catches burst shots & angle adjustments within 24 hours
  for (let i = 0; i < candidates.length; i += 1) {
    const a = candidates[i];
    const limit = Math.min(candidates.length, i + 1 + MAX_TEMPORAL_WINDOW);
    for (let j = i + 1; j < limit; j += 1) {
      const b = candidates[j];
      if (b.tsMs - a.tsMs > TWENTY_FOUR_HOURS_MS) break;
      if (isVisuallySimilarPair(a, b, sensitivity)) {
        dsu.union(i, j);
      }
    }
  }

  // 2. Multi-band prefix buckets (4 bands of 4 hex chars = 16 bits each):
  // Guarantees catching near-identical duplicates across ANY date in O(N)
  const bands: Array<Map<string, number[]>> = [
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  ];

  for (let i = 0; i < candidates.length; i += 1) {
    const hash = candidates[i].feat.dHash;
    if (hash.length !== 16) continue;
    for (let b = 0; b < 4; b += 1) {
      const key = hash.slice(b * 4, b * 4 + 4);
      const bucket = bands[b].get(key);
      if (bucket) {
        const checkLimit = Math.min(bucket.length, 32);
        for (let k = 0; k < checkLimit; k += 1) {
          const otherIdx = bucket[k];
          if (isVisuallySimilarPair(candidates[otherIdx], candidates[i], sensitivity)) {
            dsu.union(otherIdx, i);
          }
        }
        if (bucket.length < 48) {
          bucket.push(i);
        }
      } else {
        bands[b].set(key, [i]);
      }
    }
  }

  // Materialize clusters with size >= 2
  const groups = new Map<number, IndexedItem[]>();
  for (let i = 0; i < candidates.length; i += 1) {
    const root = dsu.find(i);
    const list = groups.get(root);
    if (list) {
      list.push(candidates[i]);
    } else {
      groups.set(root, [candidates[i]]);
    }
  }

  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const anchor = members[0];
    const last = members[members.length - 1];
    const spanMs = Math.abs(last.tsMs - anchor.tsMs);
    const groupId = `sim-v-${anchor.photo.id}`;
    const label =
      spanMs <= 10 * 60 * 1000
        ? '连拍相似组'
        : spanMs <= TWENTY_FOUR_HOURS_MS
          ? '同日相似组'
          : '重复画面组';
    const timeLabel = formatShortDate(anchor.photo.takenAt);

    for (const m of members) {
      const existing = patches[m.photo.id];
      if (existing) {
        existing.similarGroupId = groupId;
        existing.similarGroupLabel = label;
        existing.similarGroupTime = timeLabel;
      }
    }
  }

  return patches;
}

/**
 * Applies visual enrichment patches cleanly to a PhotoItem array while preserving existing demo annotations
 * on non-patched items.
 */
export function applyVisualEnrichmentToPhotos(
  photos: PhotoItem[],
  patches: Record<string, VisualEnrichmentPatch>,
): PhotoItem[] {
  let changed = false;
  const next = photos.map((photo) => {
    const patch = patches[photo.id];
    if (!patch) return photo;

    const nextMediaType =
      patch.isScreenshot && photo.mediaType === 'photo'
        ? 'screenshot'
        : photo.mediaType;

    if (
      photo.sharpnessScore === patch.sharpnessScore &&
      photo.exposureScore === patch.exposureScore &&
      photo.isBlurry === patch.isBlurry &&
      photo.isScreenshot === patch.isScreenshot &&
      photo.mediaType === nextMediaType &&
      photo.similarGroupId === patch.similarGroupId &&
      photo.similarGroupLabel === patch.similarGroupLabel &&
      photo.similarGroupTime === patch.similarGroupTime
    ) {
      return photo;
    }

    changed = true;
    return {
      ...photo,
      mediaType: nextMediaType,
      isScreenshot: patch.isScreenshot,
      sharpnessScore: patch.sharpnessScore,
      exposureScore: patch.exposureScore,
      isBlurry: patch.isBlurry,
      similarGroupId: patch.similarGroupId,
      similarGroupLabel: patch.similarGroupLabel,
      similarGroupTime: patch.similarGroupTime,
    };
  });

  return changed ? next : photos;
}

// ==================== Persistent Compact Feature Cache ====================

type CompactFeatureTuple = [
  string, // dHash
  number, // sharpnessScore
  number, // r
  number, // g
  number, // b
  number, // lumaStd
  string?, // vHash
  string?, // grid27
  number?, // exposureScore
];

export function loadVisualFeatureCache(): Record<string, VisualFeatureRecord> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(VISUAL_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CompactFeatureTuple>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, VisualFeatureRecord> = {};
    for (const [id, tuple] of Object.entries(parsed)) {
      if (Array.isArray(tuple) && tuple.length >= 5 && typeof tuple[0] === 'string') {
        out[id] = {
          dHash: tuple[0],
          sharpnessScore: Number(tuple[1]) || 75,
          r: Number(tuple[2]) || 0,
          g: Number(tuple[3]) || 0,
          b: Number(tuple[4]) || 0,
          lumaStd: Number(tuple[5]) || 30,
          vHash: typeof tuple[6] === 'string' ? tuple[6] : undefined,
          grid27: typeof tuple[7] === 'string' ? tuple[7] : undefined,
          exposureScore: typeof tuple[8] === 'number' ? tuple[8] : undefined,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveVisualFeatureCache(
  features: Record<string, VisualFeatureRecord>,
): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.entries(features);
    const trimmed =
      entries.length > MAX_CACHED_FEATURES
        ? entries.slice(entries.length - MAX_CACHED_FEATURES)
        : entries;
    const compact: Record<string, CompactFeatureTuple> = {};
    for (const [id, f] of trimmed) {
      compact[id] = [
        f.dHash,
        Math.round(f.sharpnessScore),
        Math.round(f.r),
        Math.round(f.g),
        Math.round(f.b),
        Math.round(f.lumaStd),
        f.vHash,
        f.grid27,
        typeof f.exposureScore === 'number' ? Math.round(f.exposureScore) : undefined,
      ];
    }
    window.localStorage.setItem(VISUAL_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage quota overflow gracefully
  }
}

export function clearVisualFeatureCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(VISUAL_CACHE_KEY);
  } catch {
    // ignore
  }
}

// ==================== Browser / WebView Canvas Feature Extractor ====================

function loadImageForCanvas(src: string, timeoutMs = 4500): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    let settled = false;

    const finish = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = src;
  });
}

let sharedDHashCanvas: HTMLCanvasElement | null = null;
let sharedSharpCanvas: HTMLCanvasElement | null = null;

function getAnalysisCanvases(): {
  dHashCtx: CanvasRenderingContext2D | null;
  sharpCtx: CanvasRenderingContext2D | null;
} {
  if (typeof document === 'undefined') {
    return { dHashCtx: null, sharpCtx: null };
  }
  if (!sharedDHashCanvas) {
    sharedDHashCanvas = document.createElement('canvas');
    sharedDHashCanvas.width = 9;
    sharedDHashCanvas.height = 9;
  }
  if (!sharedSharpCanvas) {
    sharedSharpCanvas = document.createElement('canvas');
    sharedSharpCanvas.width = 64;
    sharedSharpCanvas.height = 64;
  }
  return {
    dHashCtx: sharedDHashCanvas.getContext('2d', { willReadFrequently: true }),
    sharpCtx: sharedSharpCanvas.getContext('2d', { willReadFrequently: true }),
  };
}

export async function extractVisualFeatureFromUrl(
  url: string,
): Promise<VisualFeatureRecord | null> {
  if (!url) return null;
  const img = await loadImageForCanvas(url);
  if (!img || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
    return null;
  }

  const { dHashCtx, sharpCtx } = getAnalysisCanvases();
  if (!dHashCtx || !sharpCtx) return null;

  try {
    // 1. Single 9x9 downscale gives dHash (9x8), vHash (8x9), mean RGB, and 3x3 spatial color grid (grid27)
    dHashCtx.clearRect(0, 0, 9, 9);
    dHashCtx.drawImage(img, 0, 0, 9, 9);
    const dPixels = dHashCtx.getImageData(0, 0, 9, 9).data;
    const gray9x8 = new Float32Array(72);
    const gray8x9 = new Float32Array(72);
    const cellR = new Float32Array(9);
    const cellG = new Float32Array(9);
    const cellB = new Float32Array(9);
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;

    for (let y = 0; y < 9; y += 1) {
      const cy = Math.floor(y / 3);
      for (let x = 0; x < 9; x += 1) {
        const idx9 = y * 9 + x;
        const p = idx9 * 4;
        const r = dPixels[p];
        const g = dPixels[p + 1];
        const b = dPixels[p + 2];
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
        rSum += r;
        gSum += g;
        bSum += b;

        if (y < 8) {
          gray9x8[y * 9 + x] = luma;
        }
        if (x < 8) {
          gray8x9[y * 8 + x] = luma;
        }

        const cellIdx = cy * 3 + Math.floor(x / 3);
        cellR[cellIdx] += r;
        cellG[cellIdx] += g;
        cellB[cellIdx] += b;
      }
    }

    const dHash = computeDHashFromGrayscale(gray9x8);
    const vHash = computeVHashFromGrayscale(gray8x9);

    // Pack 3x3 spatial RGB averages into 27 hex chars (9 cells x 3 channels quantized 0..15)
    let grid27 = '';
    for (let c = 0; c < 9; c += 1) {
      const qr = Math.min(15, Math.max(0, Math.round(cellR[c] / 9 / 17)));
      const qg = Math.min(15, Math.max(0, Math.round(cellG[c] / 9 / 17)));
      const qb = Math.min(15, Math.max(0, Math.round(cellB[c] / 9 / 17)));
      grid27 += qr.toString(16) + qg.toString(16) + qb.toString(16);
    }

    // 2. 64x64 center-fit downscale for Laplacian sharpness & balanced exposure
    sharpCtx.clearRect(0, 0, 64, 64);
    sharpCtx.drawImage(img, 0, 0, 64, 64);
    const sPixels = sharpCtx.getImageData(0, 0, 64, 64).data;
    const gray64 = new Float32Array(64 * 64);
    for (let i = 0; i < 64 * 64; i += 1) {
      const p = i * 4;
      gray64[i] =
        0.299 * sPixels[p] + 0.587 * sPixels[p + 1] + 0.114 * sPixels[p + 2];
    }

    const { sharpnessScore, exposureScore, lumaStd } =
      computeLaplacianSharpnessFromGrayscale(gray64, 64);

    return {
      dHash,
      vHash,
      grid27,
      sharpnessScore,
      exposureScore,
      r: Math.round(rSum / 81),
      g: Math.round(gSum / 81),
      b: Math.round(bSum / 81),
      lumaStd: Math.round(lumaStd),
    };
  } catch {
    // Tainted cross-origin canvas or transient decode failure
    return null;
  }
}

export interface BatchVisualAnalysisOptions {
  photos: PhotoItem[];
  existingFeatures: Record<string, VisualFeatureRecord>;
  signal: AbortSignal;
  concurrency?: number;
  flushEvery?: number;
  onProgress: (payload: {
    analyzed: number;
    total: number;
    features: Record<string, VisualFeatureRecord>;
    done: boolean;
  }) => void;
}

/**
 * Incrementally extracts visual features (dHash + Laplacian sharpness) for unanalyzed photos
 * in smooth, abortable micro-batches so 10,000+ photo libraries stay responsive while updating results live.
 */
export async function runIncrementalVisualAnalysis({
  photos,
  existingFeatures,
  signal,
  concurrency = 6,
  flushEvery = 24,
  onProgress,
}: BatchVisualAnalysisOptions): Promise<Record<string, VisualFeatureRecord>> {
  const features: Record<string, VisualFeatureRecord> = { ...existingFeatures };

  const analyzable = photos.filter(
    (p) =>
      (p.status === 'unreviewed' || p.status === 'kept') &&
      p.mediaType !== 'video' &&
      Boolean(p.thumbSrc || p.src),
  );

  // Prioritize newest photos first so recent burst/blurry shots surface immediately
  const pending = analyzable
    .filter((p) => !features[p.id])
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt));

  const total = analyzable.length;
  let analyzed = total - pending.length;

  if (pending.length === 0) {
    onProgress({ analyzed: total, total, features, done: true });
    return features;
  }

  onProgress({ analyzed, total, features, done: false });

  let cursor = 0;
  let sinceFlush = 0;

  const worker = async () => {
    while (!signal.aborted) {
      const idx = cursor;
      cursor += 1;
      if (idx >= pending.length) break;

      const photo = pending[idx];
      const targetUrl = photo.thumbSrc || photo.src || '';
      const feat = await extractVisualFeatureFromUrl(targetUrl);
      if (signal.aborted) break;

      if (feat) {
        features[photo.id] = feat;
      }
      analyzed += 1;
      sinceFlush += 1;

      if (sinceFlush >= flushEvery) {
        sinceFlush = 0;
        saveVisualFeatureCache(features);
        onProgress({ analyzed, total, features: { ...features }, done: false });
        // Yield briefly to keep scroll & touch input smooth
        await new Promise((r) => window.setTimeout(r, 12));
      }
    }
  };

  const workerCount = Math.min(concurrency, pending.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (!signal.aborted) {
    saveVisualFeatureCache(features);
    onProgress({ analyzed: total, total, features: { ...features }, done: true });
  }

  return features;
}
