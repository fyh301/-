import type {
  CompressionPreset,
  PhotoItem,
  PhotoLibraryState,
} from '../types/photo';

export interface CompactReviewEntry {
  /** 'k' = kept, 't' = trashed, 'd' = deleted */
  s?: 'k' | 't' | 'd';
  /** 1 when favorite */
  f?: 1;
  /** custom user-assigned album name */
  a?: string;
  /** applied compression preset */
  cp?: CompressionPreset;
  /** compression count */
  cc?: number;
}

export interface NativeReviewOverlay {
  permanentlyFreedBytes: number;
  permanentlyDeletedCount: number;
  totalCompressedSavedBytes: number;
  compressedItemCount: number;
  items: Record<string, CompactReviewEntry>;
}

export const EMPTY_NATIVE_OVERLAY: NativeReviewOverlay = {
  permanentlyFreedBytes: 0,
  permanentlyDeletedCount: 0,
  totalCompressedSavedBytes: 0,
  compressedItemCount: 0,
  items: {},
};

function encodeStatus(status: PhotoItem['status']): 'k' | 't' | 'd' | undefined {
  if (status === 'kept') return 'k';
  if (status === 'trashed') return 't';
  if (status === 'deleted') return 'd';
  return undefined;
}

function decodeStatus(code?: 'k' | 't' | 'd'): PhotoItem['status'] {
  if (code === 'k') return 'kept';
  if (code === 't') return 'trashed';
  if (code === 'd') return 'deleted';
  return 'unreviewed';
}

/**
 * Extracts a compact review-state overlay containing ONLY items the user interacted with,
 * keeping localStorage size tiny (< 250KB even for 10,000+ reviewed photos) and avoiding 5MB quota overflows.
 */
export function extractNativeOverlay(
  state: PhotoLibraryState,
  previousOverlay: NativeReviewOverlay = EMPTY_NATIVE_OVERLAY,
): NativeReviewOverlay {
  const nextItems: Record<string, CompactReviewEntry> = { ...previousOverlay.items };

  for (const photo of state.photos) {
    const encodedStatus = encodeStatus(photo.status);
    const hasCustomAlbum = Boolean(photo.inUserAlbum && photo.album);
    const hasCompression = Boolean(photo.compressedPreset || (photo.compressionCount ?? 0) > 0);

    if (encodedStatus || photo.favorite || hasCustomAlbum || hasCompression) {
      const entry: CompactReviewEntry = {};
      if (encodedStatus) entry.s = encodedStatus;
      if (photo.favorite) entry.f = 1;
      if (hasCustomAlbum) entry.a = photo.album;
      if (photo.compressedPreset) entry.cp = photo.compressedPreset;
      if (photo.compressionCount && photo.compressionCount > 0) {
        entry.cc = photo.compressionCount;
      }
      nextItems[photo.id] = entry;
    } else if (nextItems[photo.id]) {
      delete nextItems[photo.id];
    }
  }

  return {
    permanentlyFreedBytes: state.permanentlyFreedBytes,
    permanentlyDeletedCount: state.permanentlyDeletedCount,
    totalCompressedSavedBytes: state.totalCompressedSavedBytes,
    compressedItemCount: state.compressedItemCount,
    items: nextItems,
  };
}

export function applyOverlayToPhoto(
  item: PhotoItem,
  overlay: NativeReviewOverlay,
): PhotoItem {
  const entry = overlay.items[item.id];
  if (!entry) return item;
  return {
    ...item,
    status: decodeStatus(entry.s),
    favorite: entry.f === 1,
    album: entry.a ? entry.a : item.album,
    inUserAlbum: entry.a ? true : item.inUserAlbum,
    compressedPreset: entry.cp ?? item.compressedPreset,
    compressionCount: entry.cc ?? item.compressionCount,
  };
}

/**
 * Merges a newly streamed batch of native photos into the current library in O(existing + batch)
 * without duplicating IDs and while preserving any live decisions made during an in-flight scan.
 */
export function mergeStreamingBatch(
  existingPhotos: PhotoItem[],
  incomingBatch: PhotoItem[],
  overlay: NativeReviewOverlay,
): PhotoItem[] {
  if (incomingBatch.length === 0) return existingPhotos;

  const existingIndexById = new Map<string, number>();
  for (let i = 0; i < existingPhotos.length; i++) {
    existingIndexById.set(existingPhotos[i].id, i);
  }

  const next = existingPhotos.slice();
  for (const rawItem of incomingBatch) {
    const existingIdx = existingIndexById.get(rawItem.id);
    if (existingIdx !== undefined) {
      const existing = next[existingIdx];
      next[existingIdx] = {
        ...rawItem,
        status: existing.status,
        favorite: existing.favorite,
        album: existing.inUserAlbum ? existing.album : rawItem.album,
        inUserAlbum: existing.inUserAlbum,
        compressedPreset: existing.compressedPreset ?? rawItem.compressedPreset,
        compressionCount: existing.compressionCount ?? rawItem.compressionCount,
      };
    } else {
      existingIndexById.set(rawItem.id, next.length);
      next.push(applyOverlayToPhoto(rawItem, overlay));
    }
  }

  return next;
}
