import type {
  CompressionApplyMode,
  CompressionPreset,
  MediaType,
  PhotoItem,
} from '../types/photo';

export interface NativeMediaRecord {
  id: string;
  uri: string;
  previewUrl: string;
  thumbUrl?: string;
  title: string;
  fileName: string;
  mediaType: MediaType;
  isGif?: boolean;
  takenAtMs: number;
  album: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSec?: number;
  fps?: number;
  compressedPreset?: CompressionPreset;
  compressionCount?: number;
}

export interface NativeScanBatchEvent {
  scanId: number;
  items: NativeMediaRecord[];
  scannedCount: number;
  totalCount: number;
  done: boolean;
}

interface PluginListenerHandle {
  remove(): Promise<void> | void;
}

interface EternalAlbumNativePlugin {
  checkPermissions(): Promise<{ granted: boolean }>;
  requestPermissions(): Promise<{ granted: boolean }>;
  startStreamingScan?(options?: {
    limit?: number;
    firstBatchSize?: number;
    batchSize?: number;
  }): Promise<{
    scanId: number;
    scannedCount: number;
    totalCount: number;
    cancelled?: boolean;
  }>;
  addListener?(
    eventName: 'mediaScanBatch',
    listenerFunc: (event: NativeScanBatchEvent) => void,
  ): Promise<PluginListenerHandle> | PluginListenerHandle;
  scanDeviceMedia(options?: {
    limit?: number;
  }): Promise<{ items: NativeMediaRecord[] }>;
  trashMediaItems(options: {
    uris: string[];
  }): Promise<{ trashedCount: number; cancelled?: boolean }>;
  compressMediaBatch(options: {
    items: Array<{ uri: string; mediaType: MediaType }>;
    preset: CompressionPreset;
    mode: CompressionApplyMode;
  }): Promise<{
    results: Array<{
      originalUri: string;
      newUri: string;
      newSizeBytes: number;
      newWidth: number;
      newHeight: number;
      preset: CompressionPreset;
    }>;
  }>;
  triggerLightHaptic?(): Promise<void>;
}

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    convertFileSrc?: (filePath: string) => string;
    Plugins?: {
      EternalAlbum?: EternalAlbumNativePlugin;
    };
  };
}

function getNativePlugin(): EternalAlbumNativePlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as CapacitorWindow).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.EternalAlbum ?? null;
}

function toWebViewPreviewUrl(rawUri?: string): string {
  if (typeof window === 'undefined' || !rawUri) return rawUri || '';
  if (rawUri.startsWith('https://') || rawUri.startsWith('http://')) {
    return rawUri;
  }
  const cap = (window as CapacitorWindow).Capacitor;
  if (
    cap?.convertFileSrc &&
    (rawUri.startsWith('content://') || rawUri.startsWith('file://'))
  ) {
    return cap.convertFileSrc(rawUri);
  }
  return rawUri;
}

export function isAndroidNativeRuntime(): boolean {
  return getNativePlugin() !== null;
}

export function mapNativeRecordToPhotoItem(record: NativeMediaRecord): PhotoItem {
  const date = new Date(record.takenAtMs || Date.now());
  const year = String(date.getFullYear());
  const monthNum = date.getMonth() + 1;
  const monthKey = `${year}-${String(monthNum).padStart(2, '0')}`;
  const isScreenshot =
    record.mediaType === 'screenshot' ||
    record.album.toLowerCase().includes('screenshot') ||
    record.album.includes('截屏') ||
    record.album.includes('截图');

  const mediaType: MediaType = isScreenshot ? 'screenshot' : record.mediaType;
  const resolvedThumbUrl = record.thumbUrl
    ? toWebViewPreviewUrl(record.thumbUrl)
    : undefined;
  const resolvedPreviewUrl = toWebViewPreviewUrl(record.previewUrl);
  const resolvedVideoUrl =
    mediaType === 'video' ? toWebViewPreviewUrl(record.uri) : undefined;

  return {
    id: `native-${record.id}`,
    title: record.title || record.fileName,
    fileName: record.fileName,
    mediaType,
    // Videos use on-demand JPEG thumbnail for <img> cards while videoUrl streams the actual video
    src:
      mediaType === 'video'
        ? resolvedThumbUrl || undefined
        : resolvedPreviewUrl || resolvedThumbUrl,
    thumbSrc: resolvedThumbUrl,
    videoUrl: resolvedVideoUrl,
    takenAt: date.toISOString(),
    yearKey: year,
    monthKey,
    monthNumberLabel: `${monthNum}月`,
    monthLabel: `${year}年${monthNum}月`,
    album: record.album || '手机相册',
    sizeBytes: record.sizeBytes,
    originalSizeBytes: record.sizeBytes,
    width: record.width || 1080,
    height: record.height || 1920,
    durationSec: record.durationSec,
    fps: record.fps ?? (mediaType === 'video' ? 30 : undefined),
    location: '本机系统相册',
    device: 'Android MediaStore',
    sharpnessScore: 86,
    isScreenshot,
    isBlurry: false,
    status: 'unreviewed',
    favorite: false,
    compressedPreset: record.compressedPreset,
    compressionCount: record.compressionCount,
    nativeUri: record.uri,
  };
}

export interface StreamingScanCallbacks {
  onBatch: (
    items: PhotoItem[],
    progress: { scannedCount: number; totalCount: number; done: boolean },
  ) => void;
}

/**
 * Streams ALL device photos & videos incrementally in batches (zero 500-item limit, zero upfront thumbnail blocking).
 * Falls back gracefully to scanDeviceMedia({ limit: 0 }) if streaming listener API is unavailable.
 */
export async function requestAndStreamNativeGallery(
  callbacks: StreamingScanCallbacks,
): Promise<{
  mode: 'native' | 'web';
  granted: boolean;
  scannedCount: number;
  totalCount: number;
  cancelled?: boolean;
}> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return { mode: 'web', granted: false, scannedCount: 0, totalCount: 0 };
  }

  const perm = await plugin.requestPermissions();
  if (!perm.granted) {
    return { mode: 'native', granted: false, scannedCount: 0, totalCount: 0 };
  }

  if (
    typeof plugin.startStreamingScan === 'function' &&
    typeof plugin.addListener === 'function'
  ) {
    let activeScanId: number | null = null;
    let lastScanned = 0;
    let lastTotal = 0;
    let sawFinalBatch = false;

    const listenerHandle = await plugin.addListener('mediaScanBatch', (event) => {
      if (activeScanId !== null && event.scanId !== activeScanId) {
        return;
      }
      if (activeScanId === null && typeof event.scanId === 'number') {
        activeScanId = event.scanId;
      }
      const mapped = (event.items || []).map(mapNativeRecordToPhotoItem);
      lastScanned = event.scannedCount ?? lastScanned + mapped.length;
      lastTotal = Math.max(event.totalCount ?? lastTotal, lastScanned);
      if (event.done) {
        sawFinalBatch = true;
      }
      callbacks.onBatch(mapped, {
        scannedCount: lastScanned,
        totalCount: lastTotal,
        done: Boolean(event.done),
      });
    });

    try {
      const summary = await plugin.startStreamingScan({
        limit: 0,
        firstBatchSize: 120,
        batchSize: 500,
      });
      if (!sawFinalBatch && !summary.cancelled) {
        callbacks.onBatch([], {
          scannedCount: summary.scannedCount ?? lastScanned,
          totalCount: summary.totalCount ?? lastTotal,
          done: true,
        });
      }
      return {
        mode: 'native',
        granted: true,
        scannedCount: summary.scannedCount ?? lastScanned,
        totalCount: summary.totalCount ?? lastTotal,
        cancelled: summary.cancelled,
      };
    } finally {
      try {
        await listenerHandle?.remove();
      } catch {
        // ignore listener cleanup errors
      }
    }
  }

  // Fallback for legacy mocks/runtimes without startStreamingScan
  const scanned = await plugin.scanDeviceMedia({ limit: 0 });
  const mapped = (scanned.items || []).map(mapNativeRecordToPhotoItem);
  callbacks.onBatch(mapped, {
    scannedCount: mapped.length,
    totalCount: mapped.length,
    done: true,
  });
  return {
    mode: 'native',
    granted: true,
    scannedCount: mapped.length,
    totalCount: mapped.length,
  };
}

export async function requestAndScanNativeGallery(): Promise<{
  mode: 'native' | 'web';
  granted: boolean;
  items: PhotoItem[];
}> {
  const collected: PhotoItem[] = [];
  const res = await requestAndStreamNativeGallery({
    onBatch: (batch) => {
      collected.push(...batch);
    },
  });
  return {
    mode: res.mode,
    granted: res.granted,
    items: collected,
  };
}

export async function moveNativeMediaToSystemTrash(
  photos: PhotoItem[],
): Promise<{ handledNatively: boolean; cancelled?: boolean }> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return { handledNatively: false };
  }

  const uris = photos
    .map((p) => p.nativeUri)
    .filter((u): u is string => Boolean(u));

  if (uris.length === 0) {
    return { handledNatively: false };
  }

  const res = await plugin.trashMediaItems({ uris });
  return { handledNatively: true, cancelled: res.cancelled };
}

/**
 * Ultra-light bubble-like haptic tick when swiping up to delete.
 * Uses Android PRIMITIVE_LOW_TICK / EFFECT_TICK natively and a crisp 6ms pulse fallback on mobile web.
 */
export function triggerLightBubbleHaptic(): void {
  const plugin = getNativePlugin();
  if (plugin?.triggerLightHaptic) {
    void plugin.triggerLightHaptic().catch(() => {
      // ignore if native haptic is unavailable
    });
    return;
  }
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.vibrate === 'function'
  ) {
    try {
      navigator.vibrate(6);
    } catch {
      // ignore browsers that disallow vibration
    }
  }
}
