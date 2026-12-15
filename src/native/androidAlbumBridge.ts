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
  title: string;
  fileName: string;
  mediaType: MediaType;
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

interface EternalAlbumNativePlugin {
  checkPermissions(): Promise<{ granted: boolean }>;
  requestPermissions(): Promise<{ granted: boolean }>;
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

function toWebViewPreviewUrl(rawUri: string): string {
  if (typeof window === 'undefined' || !rawUri) return rawUri;
  const cap = (window as CapacitorWindow).Capacitor;
  if (cap?.convertFileSrc && (rawUri.startsWith('content://') || rawUri.startsWith('file://'))) {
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
  const resolvedPreviewUrl = toWebViewPreviewUrl(record.previewUrl);

  return {
    id: `native-${record.id}`,
    title: record.title || record.fileName,
    fileName: record.fileName,
    mediaType,
    src: resolvedPreviewUrl,
    videoUrl: mediaType === 'video' ? resolvedPreviewUrl : undefined,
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

export async function requestAndScanNativeGallery(): Promise<{
  mode: 'native' | 'web';
  granted: boolean;
  items: PhotoItem[];
}> {
  const plugin = getNativePlugin();
  if (!plugin) {
    return { mode: 'web', granted: false, items: [] };
  }

  const perm = await plugin.requestPermissions();
  if (!perm.granted) {
    return { mode: 'native', granted: false, items: [] };
  }

  const scanned = await plugin.scanDeviceMedia({ limit: 500 });
  return {
    mode: 'native',
    granted: true,
    items: (scanned.items || []).map(mapNativeRecordToPhotoItem),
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
