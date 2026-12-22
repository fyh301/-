export type PhotoStatus = 'unreviewed' | 'kept' | 'trashed' | 'deleted';

export type NavTab = 'organize' | 'smart' | 'compress' | 'settings';

export type OrganizeSubMode = 'date' | 'album' | 'random';

export type MediaType = 'photo' | 'live' | 'video' | 'screenshot';

export interface OrganizeFilterState {
  mediaTypes: MediaType[]; // empty = 全部照片; non-empty = selected 1..4 types
  excludeInAlbum: boolean; // 不在相簿中
  excludeFavorite: boolean; // 不在个人收藏中
}

export type SortDirection = 'desc' | 'asc';

export type SmartCategory =
  | 'similar'
  | 'shortClip'
  | 'blurry'
  | 'screenshot'
  | 'large';

export interface SmartHealthReport {
  analyzedCount: number;
  pendingCount: number;
  reclaimableBytes: number;
  libraryRatioPercent: number;
  libraryRatioLabel: string;
  healthScore: number;
  healthGrade: '极佳' | '良好' | '待优化';
  healthSummary: string;
}

export type CompressionPreset = 'high' | 'balanced' | 'low';

export type CompressionApplyMode = 'replace' | 'save_copy';

export type ThemeMode = 'white' | 'pink' | 'light' | 'dark';

export type ScreenshotKind = 'delivery' | 'chat' | 'boarding';

export interface PhotoVisualTreatment {
  scale?: number;
  objectPosition?: string;
  blurPx?: number;
  brightness?: number;
  saturate?: number;
}

export interface PhotoItem {
  id: string;
  title: string;
  fileName: string;
  mediaType: MediaType;
  src?: string;
  thumbSrc?: string;
  videoUrl?: string;
  screenshotKind?: ScreenshotKind;
  visual?: PhotoVisualTreatment;
  takenAt: string; // ISO date string
  yearKey: string; // '2026'
  monthKey: string; // '2026-12'
  monthNumberLabel: string; // '12月'
  monthLabel: string; // '2026年12月'
  album: string;
  inUserAlbum?: boolean;
  sizeBytes: number;
  originalSizeBytes: number;
  width: number;
  height: number;
  durationSec?: number; // for videos
  fps?: number; // for videos
  location: string;
  device: string;
  sharpnessScore: number; // 0 - 100
  exposureScore?: number; // 0 - 100 balanced exposure score (higher = well-exposed, not clipped/too dark)
  isScreenshot: boolean;
  isBlurry: boolean;
  isOnThisDay?: boolean;
  similarGroupId?: string;
  similarGroupLabel?: string;
  similarGroupTime?: string;
  status: PhotoStatus;
  favorite: boolean;
  compressedPreset?: CompressionPreset;
  compressionCount?: number;
  compressedUrl?: string;
  nativeUri?: string;
  isLocalImport?: boolean;
}

export interface HistoryEntry {
  id: string;
  type: 'single' | 'batch';
  actionLabel: string;
  previousSnapshots: Array<{
    photoId: string;
    status: PhotoStatus;
    favorite: boolean;
    album: string;
  }>;
}

export type LivePhotoAutoplayMode = 'off' | 'full' | 'brief';

export type OrganizeStartPosition = 'first_unreviewed' | 'last_viewed';

export type GridFileSizeMode = 'off' | 'compress' | 'all';

export interface AppPreferences {
  theme: ThemeMode;
  defaultCompressionPreset: CompressionPreset;
  livePhotoAutoplay: LivePhotoAutoplayMode;
  organizeStartPosition: OrganizeStartPosition;
  gridShowFileSize: GridFileSizeMode;
  swipeDeleteHaptics: boolean;
}

export interface PhotoLibraryState {
  photos: PhotoItem[];
  history: HistoryEntry[];
  permanentlyFreedBytes: number;
  permanentlyDeletedCount: number;
  totalCompressedSavedBytes: number;
  compressedItemCount: number;
}

export interface DeckFilter {
  mode: 'all' | 'month' | 'album' | 'favorites' | 'onThisDay' | 'random';
  value?: string;
  organizeFilter?: OrganizeFilterState;
  includeReviewed?: boolean;
}

export interface SimilarCluster {
  groupId: string;
  label: string;
  timestampLabel: string;
  monthLabel: string;
  photos: PhotoItem[];
  bestPhotoId: string;
  reclaimableBytes: number;
}

export interface MonthSummary {
  yearKey: string;
  monthKey: string;
  monthNumberLabel: string;
  monthLabel: string;
  totalCount: number;
  reviewedCount: number;
  unreviewedCount: number;
  isCompleted: boolean;
  totalBytes: number;
  coverPhoto: PhotoItem;
  coverPhotos: PhotoItem[];
}

export interface YearMonthGroup {
  yearKey: string;
  yearLabel: string;
  months: MonthSummary[];
}

export interface AlbumSummary {
  album: string;
  totalCount: number;
  reviewedCount: number;
  unreviewedCount: number;
  isCompleted: boolean;
  totalBytes: number;
  coverPhoto: PhotoItem;
}

export interface StorageCategoryMetrics {
  mediaType: MediaType;
  label: string;
  count: number;
  totalBytes: number;
  maxItemBytes: number;
  coverPhoto: PhotoItem | null;
  percentOfLibrary: number;
}

export interface StorageBreakdown {
  deviceCapacityBytes: number;
  availableBytes: number;
  totalMediaBytes: number;
  categories: Record<MediaType, StorageCategoryMetrics>;
}

export interface SizeTierGroup {
  tierKey: string;
  label: string;
  items: PhotoItem[];
}

export interface CompressionEstimate {
  preset: CompressionPreset;
  originalBytes: number;
  targetBytes: number;
  savedBytes: number;
  savedPercent: number;
  targetWidth: number;
  targetHeight: number;
  targetFps?: number;
}

export interface CleanupStats {
  activeCount: number;
  unreviewedCount: number;
  keptCount: number;
  reviewedPercent: number;
  favoriteCount: number;
  trashedCount: number;
  activeBytes: number;
  trashedBytes: number;
  permanentlyFreedBytes: number;
  permanentlyDeletedCount: number;
  totalCompressedSavedBytes: number;
  compressedItemCount: number;
  similarExtraCount: number;
  shortClipCount: number;
  blurryCount: number;
  screenshotCount: number;
  largeCount: number;
  uncompressedCount: number;
}
