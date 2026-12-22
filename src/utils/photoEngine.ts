import type {
  AlbumSummary,
  CleanupStats,
  CompressionApplyMode,
  CompressionEstimate,
  CompressionPreset,
  DeckFilter,
  HistoryEntry,
  MediaType,
  MonthSummary,
  OrganizeFilterState,
  OrganizeStartPosition,
  PhotoItem,
  PhotoLibraryState,
  PhotoStatus,
  SimilarCluster,
  SizeTierGroup,
  SmartHealthReport,
  SortDirection,
  StorageBreakdown,
  StorageCategoryMetrics,
  YearMonthGroup,
} from '../types/photo';

export const LARGE_PHOTO_THRESHOLD_BYTES = 10_000_000; // 10 MB
export const SHORT_CLIP_MAX_SECONDS = 2; // 2秒以内极短片段
export const DEVICE_CAPACITY_BYTES = 128 * 1024 * 1024 * 1024; // 128 GB demo capacity baseline

export const COMPRESSION_PRESET_META: Record<
  CompressionPreset,
  {
    label: string;
    levelTag: string;
    shortDesc: string;
    colorHex: string;
    colorLabel: string;
    imageRatio: number;
    videoRatio: number;
    jpegQuality: number;
    maxImageEdge: number;
  }
> = {
  high: {
    label: '高质量',
    levelTag: '低压缩',
    shortDesc: '低压缩 · 约省 70% 体积 · 不降低分辨率',
    colorHex: '#FACC15',
    colorLabel: '黄色',
    imageRatio: 0.32,
    videoRatio: 0.3,
    jpegQuality: 0.82,
    maxImageEdge: 99999,
  },
  balanced: {
    label: '均衡',
    levelTag: '中压缩',
    shortDesc: '中压缩 · 约省 80% 体积 · 不降低分辨率',
    colorHex: '#FB923C',
    colorLabel: '橙色',
    imageRatio: 0.21,
    videoRatio: 0.2,
    jpegQuality: 0.68,
    maxImageEdge: 99999,
  },
  low: {
    label: '低质量（体积优先）',
    levelTag: '高压缩',
    shortDesc: '高压缩 · 约省 90% 体积 · 降低分辨率极致瘦身',
    colorHex: '#F87171',
    colorLabel: '红色',
    imageRatio: 0.11,
    videoRatio: 0.1,
    jpegQuality: 0.48,
    maxImageEdge: 1280,
  },
};

export function getCompressionSizeColorClass(
  preset?: CompressionPreset,
): string {
  switch (preset) {
    case 'low':
      return 'text-[#F87171]'; // 红色：高压缩 (-90%)
    case 'balanced':
      return 'text-[#FB923C]'; // 橙色：中压缩 (-80%)
    case 'high':
      return 'text-[#FACC15]'; // 黄色：低压缩 (-70%)
    default:
      return 'text-white'; // 白色：原视频/原图
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  const decimals = idx === 0 ? 0 : idx === 1 ? 0 : idx === 2 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[idx]}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0:00';
  if (seconds < 10 && !Number.isInteger(seconds)) {
    return `0:0${Math.max(1, Math.round(seconds))}`;
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatClipDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '0秒';
  if (seconds < 10) {
    return `${Number(seconds.toFixed(1))}秒`;
  }
  return formatDuration(seconds);
}

export function formatShortDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${m}月${d}日 ${hh}:${mm}`;
}

export function getActivePhotos(photos: PhotoItem[]): PhotoItem[] {
  return photos.filter((p) => p.status === 'unreviewed' || p.status === 'kept');
}

export function getTrashedPhotos(photos: PhotoItem[]): PhotoItem[] {
  return photos.filter((p) => p.status === 'trashed');
}

export const DEFAULT_ORGANIZE_FILTER: OrganizeFilterState = {
  mediaTypes: [],
  excludeInAlbum: false,
  excludeFavorite: false,
};

const MEDIA_TYPE_ORDER: MediaType[] = ['photo', 'live', 'video', 'screenshot'];

const MEDIA_TYPE_FILTER_LABELS: Record<MediaType, string> = {
  photo: '照片',
  live: '实况照片',
  video: '视频',
  screenshot: '截屏',
};

const SYSTEM_DEFAULT_ALBUMS = new Set([
  '',
  '相机胶卷',
  '屏幕截图',
  '日常随拍',
  '本地导入',
  '未归类',
  'Camera',
  'Screenshots',
  'DCIM',
]);

export function isPhotoInUserAlbum(photo: PhotoItem): boolean {
  if (typeof photo.inUserAlbum === 'boolean') return photo.inUserAlbum;
  return !SYSTEM_DEFAULT_ALBUMS.has((photo.album ?? '').trim());
}

export function isPureAllFilter(filter: OrganizeFilterState): boolean {
  return (
    filter.mediaTypes.length === 0 &&
    !filter.excludeInAlbum &&
    !filter.excludeFavorite
  );
}

export function toggleOrganizeMediaType(
  filter: OrganizeFilterState,
  type: MediaType,
): OrganizeFilterState {
  const exists = filter.mediaTypes.includes(type);
  const nextSet = new Set(filter.mediaTypes);
  if (exists) {
    nextSet.delete(type);
  } else {
    nextSet.add(type);
  }
  const ordered = MEDIA_TYPE_ORDER.filter((t) => nextSet.has(t));
  return {
    ...filter,
    mediaTypes: ordered,
  };
}

export function describeOrganizeFilter(filter: OrganizeFilterState): {
  text: string;
  isFiltered: boolean;
} {
  const orderedTypes = MEDIA_TYPE_ORDER.filter((t) =>
    filter.mediaTypes.includes(t),
  );
  const mediaPart =
    orderedTypes.length === 0
      ? '全部照片'
      : orderedTypes.map((t) => MEDIA_TYPE_FILTER_LABELS[t]).join('、');

  const exclusions: string[] = [];
  if (filter.excludeInAlbum) exclusions.push('不在相簿中');
  if (filter.excludeFavorite) exclusions.push('不在个人收藏中');

  const text =
    exclusions.length > 0
      ? `${mediaPart} (${exclusions.join('、')})`
      : mediaPart;

  return {
    text,
    isFiltered: !isPureAllFilter(filter),
  };
}

export function formatProgressPercent(reviewed: number, total: number): string {
  if (total <= 0) return '0';
  if (reviewed <= 0) return '0';
  if (reviewed >= total) return '100';
  const pct = Math.round((reviewed / total) * 1000) / 10;
  if (pct <= 0) return '0';
  if (pct >= 100) return '100';
  return pct.toFixed(1);
}

export function filterOrganizePhotos(
  photos: PhotoItem[],
  filter: OrganizeFilterState = DEFAULT_ORGANIZE_FILTER,
): PhotoItem[] {
  const active = getActivePhotos(photos);
  const typeSet =
    filter.mediaTypes.length > 0 ? new Set(filter.mediaTypes) : null;

  return active.filter((p) => {
    if (typeSet && !typeSet.has(p.mediaType)) {
      return false;
    }
    if (filter.excludeInAlbum && isPhotoInUserAlbum(p)) {
      return false;
    }
    if (filter.excludeFavorite && p.favorite) {
      return false;
    }
    return true;
  });
}

export function getOnThisDayPhotos(photos: PhotoItem[]): PhotoItem[] {
  return getActivePhotos(photos).filter((p) => p.isOnThisDay);
}

export function getDeckPhotos(photos: PhotoItem[], filter: DeckFilter): PhotoItem[] {
  const base = filter.organizeFilter
    ? filterOrganizePhotos(photos, filter.organizeFilter)
    : getActivePhotos(photos);

  const filtered = base.filter((p) => {
    if (
      !filter.includeReviewed &&
      filter.mode !== 'favorites' &&
      filter.mode !== 'onThisDay' &&
      filter.mode !== 'random' &&
      p.status === 'kept'
    ) {
      return false;
    }
    if (filter.mode === 'month' && filter.value) {
      return p.monthKey === filter.value;
    }
    if (filter.mode === 'album' && filter.value) {
      return p.album === filter.value;
    }
    if (filter.mode === 'favorites') {
      return p.favorite;
    }
    if (filter.mode === 'onThisDay') {
      return Boolean(p.isOnThisDay);
    }
    if (filter.mode === 'random') {
      return filter.includeReviewed ? true : p.status === 'unreviewed';
    }
    return true;
  });

  if (filter.mode === 'random') {
    // Deterministic pseudo-shuffle based on id hash so render is stable
    return [...filtered].sort((a, b) => {
      const ha = a.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
      const hb = b.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
      return (ha % 97) - (hb % 97);
    });
  }

  return filtered;
}

export function getDeckScopeKey(filter: DeckFilter): string {
  const valuePart = filter.value ? `:${filter.value}` : '';
  return `${filter.mode}${valuePart}`;
}

/**
 * Returns the full browsable sequence for SwipeDeckView & pull-down full grid:
 * keeps unreviewed, kept, AND trashed photos in sequence (only excludes permanently deleted),
 * so users can swipe left to keep, swipe up to trash, swipe right to go back, and inspect all statuses.
 */
export function getFolderSwipePhotos(
  photos: PhotoItem[],
  filter: DeckFilter,
): PhotoItem[] {
  const nonDeleted = photos.filter((p) => p.status !== 'deleted');
  const org = filter.organizeFilter;
  const typeSet = org && org.mediaTypes.length > 0 ? new Set(org.mediaTypes) : null;

  const base = org
    ? nonDeleted.filter((p) => {
        if (typeSet && !typeSet.has(p.mediaType)) return false;
        if (org.excludeInAlbum && isPhotoInUserAlbum(p)) return false;
        if (org.excludeFavorite && p.favorite) return false;
        return true;
      })
    : nonDeleted;

  const scoped = base.filter((p) => {
    if (filter.mode === 'month' && filter.value) {
      return p.monthKey === filter.value;
    }
    if (filter.mode === 'album' && filter.value) {
      return p.album === filter.value;
    }
    if (filter.mode === 'favorites') {
      return p.favorite;
    }
    if (filter.mode === 'onThisDay') {
      return Boolean(p.isOnThisDay);
    }
    return true;
  });

  if (filter.mode === 'random') {
    return [...scoped].sort((a, b) => {
      const ha = a.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
      const hb = b.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7);
      return (ha % 97) - (hb % 97);
    });
  }

  return scoped;
}

/**
 * Resolves the initial photo index when entering a folder according to the user's
 * "整理起始位置" preference ("first_unreviewed" vs "last_viewed").
 */
export function resolveDeckStartIndex(
  items: PhotoItem[],
  startPosition: OrganizeStartPosition,
  savedPhotoId?: string,
): number {
  if (items.length === 0) return 0;
  if (startPosition === 'last_viewed' && savedPhotoId) {
    const savedIdx = items.findIndex((p) => p.id === savedPhotoId);
    if (savedIdx >= 0) return savedIdx;
  }
  const firstUnreviewed = items.findIndex((p) => p.status === 'unreviewed');
  return firstUnreviewed >= 0 ? firstUnreviewed : 0;
}

export function groupSimilarPhotos(photos: PhotoItem[]): SimilarCluster[] {
  const active = getActivePhotos(photos);
  const byGroup = new Map<string, PhotoItem[]>();

  for (const photo of active) {
    if (!photo.similarGroupId) continue;
    const list = byGroup.get(photo.similarGroupId) ?? [];
    list.push(photo);
    byGroup.set(photo.similarGroupId, list);
  }

  const clusters: SimilarCluster[] = [];
  for (const [groupId, items] of byGroup.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort(
      (a, b) => scorePhotoForBestSelection(b) - scorePhotoForBestSelection(a),
    );
    const best = sorted[0];
    const reclaimableBytes = sorted
      .slice(1)
      .reduce((sum, item) => sum + item.sizeBytes, 0);

    clusters.push({
      groupId,
      label: best.similarGroupLabel ?? '相似连拍组',
      timestampLabel: best.similarGroupTime ?? best.monthLabel,
      monthLabel: best.monthLabel,
      photos: sorted,
      bestPhotoId: best.id,
      reclaimableBytes,
    });
  }

  return clusters.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);
}

export function getBlurryPhotos(photos: PhotoItem[]): PhotoItem[] {
  return getActivePhotos(photos)
    .filter((p) => p.isBlurry || p.sharpnessScore < 40)
    .sort((a, b) => a.sharpnessScore - b.sharpnessScore);
}

export function getScreenshotPhotos(photos: PhotoItem[]): PhotoItem[] {
  return getActivePhotos(photos)
    .filter((p) => p.isScreenshot || p.mediaType === 'screenshot')
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt));
}

export function getShortClipVideos(
  photos: PhotoItem[],
  maxSeconds: number = SHORT_CLIP_MAX_SECONDS,
): PhotoItem[] {
  return getActivePhotos(photos)
    .filter(
      (p) =>
        p.mediaType === 'video' &&
        typeof p.durationSec === 'number' &&
        p.durationSec > 0 &&
        p.durationSec <= maxSeconds,
    )
    .sort((a, b) => (a.durationSec ?? 0) - (b.durationSec ?? 0));
}

export function scorePhotoForBestSelection(photo: PhotoItem): number {
  const resolutionBonus = photo.width * photo.height >= 12_000_000 ? 4 : 0;
  const favoriteBonus = photo.favorite ? 12 : 0;
  const blurPenalty = photo.isBlurry ? -30 : 0;
  const exposureBonus =
    typeof photo.exposureScore === 'number'
      ? (photo.exposureScore - 70) * 0.25
      : 0;
  const pixels = Math.max(1, photo.width * photo.height);
  const detailBonus =
    photo.sizeBytes > 0 ? Math.min(3.5, (photo.sizeBytes / pixels) * 3.5) : 0;
  return (
    photo.sharpnessScore +
    exposureBonus +
    detailBonus +
    resolutionBonus +
    favoriteBonus +
    blurPenalty
  );
}

export function pickSmartBestPhotoIds(clusters: SimilarCluster[]): {
  bestByGroup: Record<string, string>;
  bestIds: Set<string>;
  discardIds: Set<string>;
} {
  const bestByGroup: Record<string, string> = {};
  const bestIds = new Set<string>();
  const discardIds = new Set<string>();

  for (const cluster of clusters) {
    if (cluster.photos.length === 0) continue;
    const ranked = [...cluster.photos].sort(
      (a, b) => scorePhotoForBestSelection(b) - scorePhotoForBestSelection(a),
    );
    const best = ranked[0];
    bestByGroup[cluster.groupId] = best.id;
    bestIds.add(best.id);
    for (let i = 1; i < ranked.length; i += 1) {
      discardIds.add(ranked[i].id);
    }
  }

  return { bestByGroup, bestIds, discardIds };
}

export function computeSmartHealthReport(
  photos: PhotoItem[],
): SmartHealthReport {
  const active = getActivePhotos(photos);
  const analyzedCount = active.length;
  const totalActiveBytes = active.reduce((sum, p) => sum + p.sizeBytes, 0);

  const pendingMap = new Map<string, PhotoItem>();

  for (const cluster of groupSimilarPhotos(photos)) {
    for (const p of cluster.photos) {
      if (p.id !== cluster.bestPhotoId) {
        pendingMap.set(p.id, p);
      }
    }
  }
  for (const p of getShortClipVideos(photos)) {
    pendingMap.set(p.id, p);
  }
  for (const p of getBlurryPhotos(photos)) {
    pendingMap.set(p.id, p);
  }
  for (const p of getScreenshotPhotos(photos)) {
    pendingMap.set(p.id, p);
  }

  const pendingCount = pendingMap.size;
  const reclaimableBytes = Array.from(pendingMap.values()).reduce(
    (sum, p) => sum + p.sizeBytes,
    0,
  );

  const ratioCount = analyzedCount > 0 ? pendingCount / analyzedCount : 0;
  const libraryRatioPercent =
    totalActiveBytes > 0
      ? Math.round((reclaimableBytes / totalActiveBytes) * 1000) / 10
      : 0;

  let libraryRatioLabel = '0%';
  if (reclaimableBytes > 0 && libraryRatioPercent < 1) {
    libraryRatioLabel = '<1%';
  } else if (libraryRatioPercent >= 1) {
    libraryRatioLabel = `${Math.round(libraryRatioPercent)}%`;
  }

  const healthScore =
    pendingCount === 0
      ? 100
      : Math.max(
          48,
          Math.min(
            99,
            Math.round(100 - ratioCount * 42 - (libraryRatioPercent / 100) * 18),
          ),
        );

  let healthGrade: SmartHealthReport['healthGrade'] = '待优化';
  let healthSummary = '发现较多可清理冗余项，建议立即一键清理';
  if (healthScore >= 90) {
    healthGrade = '极佳';
    healthSummary =
      pendingCount === 0
        ? '图库非常干净，暂无冗余文件需要清理'
        : '状态极佳，仅有极少量可清理项';
  } else if (healthScore >= 75) {
    healthGrade = '良好';
    healthSummary = '状态良好，清理相似照与极短片段可进一步释放空间';
  }

  return {
    analyzedCount,
    pendingCount,
    reclaimableBytes,
    libraryRatioPercent,
    libraryRatioLabel,
    healthScore,
    healthGrade,
    healthSummary,
  };
}

export function getLargePhotos(
  photos: PhotoItem[],
  thresholdBytes: number = LARGE_PHOTO_THRESHOLD_BYTES,
): PhotoItem[] {
  return getActivePhotos(photos)
    .filter((p) => p.sizeBytes >= thresholdBytes)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);
}

export function groupByMonth(
  photos: PhotoItem[],
  organizeFilter: OrganizeFilterState = DEFAULT_ORGANIZE_FILTER,
  sortDir: SortDirection = 'desc',
): MonthSummary[] {
  const scoped = filterOrganizePhotos(photos, organizeFilter);
  const map = new Map<string, PhotoItem[]>();

  for (const photo of scoped) {
    const list = map.get(photo.monthKey) ?? [];
    list.push(photo);
    map.set(photo.monthKey, list);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) =>
      sortDir === 'asc' ? a.localeCompare(b) : b.localeCompare(a),
    )
    .map(([monthKey, items]) => {
      const reviewedCount = items.filter((p) => p.status === 'kept').length;
      const unreviewedCount = items.length - reviewedCount;
      return {
        yearKey: items[0]?.yearKey ?? monthKey.slice(0, 4),
        monthKey,
        monthNumberLabel: items[0]?.monthNumberLabel ?? `${Number(monthKey.slice(5))}月`,
        monthLabel: items[0]?.monthLabel ?? monthKey,
        totalCount: items.length,
        reviewedCount,
        unreviewedCount,
        isCompleted: items.length > 0 && unreviewedCount === 0,
        totalBytes: items.reduce((sum, p) => sum + p.sizeBytes, 0),
        coverPhoto: items[0],
        coverPhotos: items.slice(0, 4),
      };
    });
}

export function groupByYearMonths(
  photos: PhotoItem[],
  organizeFilter: OrganizeFilterState = DEFAULT_ORGANIZE_FILTER,
  sortDir: SortDirection = 'desc',
): YearMonthGroup[] {
  const months = groupByMonth(photos, organizeFilter, sortDir);
  const byYear = new Map<string, MonthSummary[]>();

  for (const m of months) {
    const list = byYear.get(m.yearKey) ?? [];
    list.push(m);
    byYear.set(m.yearKey, list);
  }

  return Array.from(byYear.entries())
    .sort(([a], [b]) =>
      sortDir === 'asc' ? a.localeCompare(b) : b.localeCompare(a),
    )
    .map(([yearKey, yearMonths]) => ({
      yearKey,
      yearLabel: `${yearKey}年`,
      months: yearMonths,
    }));
}

export function groupByAlbum(
  photos: PhotoItem[],
  organizeFilter: OrganizeFilterState = DEFAULT_ORGANIZE_FILTER,
): AlbumSummary[] {
  const scoped = filterOrganizePhotos(photos, organizeFilter);
  const map = new Map<string, PhotoItem[]>();

  for (const photo of scoped) {
    const list = map.get(photo.album) ?? [];
    list.push(photo);
    map.set(photo.album, list);
  }

  return Array.from(map.entries())
    .map(([album, items]) => {
      const reviewedCount = items.filter((p) => p.status === 'kept').length;
      const unreviewedCount = items.length - reviewedCount;
      return {
        album,
        totalCount: items.length,
        reviewedCount,
        unreviewedCount,
        isCompleted: items.length > 0 && unreviewedCount === 0,
        totalBytes: items.reduce((sum, p) => sum + p.sizeBytes, 0),
        coverPhoto: items[0],
      };
    })
    .sort((a, b) => b.totalCount - a.totalCount);
}

export interface DeviceStorageOverride {
  totalBytes: number;
  availableBytes: number;
}

export function computeStorageBreakdown(
  photos: PhotoItem[],
  deviceStorage?: DeviceStorageOverride | null,
): StorageBreakdown {
  const active = getActivePhotos(photos);
  const totalMediaBytes = active.reduce((sum, p) => sum + p.sizeBytes, 0);

  const labels: Record<MediaType, string> = {
    video: '视频',
    photo: '静态照片',
    live: '实况照片',
    screenshot: '截屏',
  };

  const types: MediaType[] = ['video', 'photo', 'live', 'screenshot'];
  const categories = {} as Record<MediaType, StorageCategoryMetrics>;

  for (const type of types) {
    const items = active
      .filter((p) => p.mediaType === type)
      .sort((a, b) => b.sizeBytes - a.sizeBytes);
    const totalBytes = items.reduce((sum, p) => sum + p.sizeBytes, 0);
    categories[type] = {
      mediaType: type,
      label: labels[type],
      count: items.length,
      totalBytes,
      maxItemBytes: items[0]?.sizeBytes ?? 0,
      coverPhoto: items[0] ?? null,
      percentOfLibrary:
        totalMediaBytes > 0 ? Math.round((totalBytes / totalMediaBytes) * 1000) / 10 : 0,
    };
  }

  const hasRealDeviceStorage =
    Boolean(deviceStorage) &&
    Number.isFinite(deviceStorage!.totalBytes) &&
    deviceStorage!.totalBytes > 0;

  if (hasRealDeviceStorage) {
    const deviceCapacityBytes = deviceStorage!.totalBytes;
    const availableBytes = Math.max(
      0,
      Math.min(deviceCapacityBytes, Number(deviceStorage!.availableBytes) || 0),
    );
    return {
      deviceCapacityBytes,
      availableBytes,
      totalMediaBytes,
      categories,
    };
  }

  // Web preview fallback when real native disk metrics are unavailable
  const usedDisplayBytes = Math.min(
    DEVICE_CAPACITY_BYTES * 0.85,
    totalMediaBytes + 42 * 1024 * 1024 * 1024,
  );
  const availableBytes = Math.max(0, DEVICE_CAPACITY_BYTES - usedDisplayBytes);

  return {
    deviceCapacityBytes: DEVICE_CAPACITY_BYTES,
    availableBytes,
    totalMediaBytes,
    categories,
  };
}

export function groupBySizeTier(
  photos: PhotoItem[],
  mediaType: MediaType,
): SizeTierGroup[] {
  const items = getActivePhotos(photos)
    .filter((p) => p.mediaType === mediaType)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  if (mediaType === 'video') {
    const over100 = items.filter((p) => p.sizeBytes >= 100 * 1024 * 1024);
    const mid = items.filter(
      (p) => p.sizeBytes >= 10 * 1024 * 1024 && p.sizeBytes < 100 * 1024 * 1024,
    );
    const small = items.filter((p) => p.sizeBytes < 10 * 1024 * 1024);

    return [
      { tierKey: 'over-100m', label: '大于 100MB', items: over100 },
      { tierKey: '10m-100m', label: '10MB - 100MB', items: mid },
      { tierKey: 'under-10m', label: '10MB 以下', items: small },
    ].filter((g) => g.items.length > 0);
  }

  const over10 = items.filter((p) => p.sizeBytes >= 10 * 1024 * 1024);
  const mid = items.filter(
    (p) => p.sizeBytes >= 4 * 1024 * 1024 && p.sizeBytes < 10 * 1024 * 1024,
  );
  const small = items.filter((p) => p.sizeBytes < 4 * 1024 * 1024);

  return [
    { tierKey: 'over-10m', label: '大于 10MB', items: over10 },
    { tierKey: '4m-10m', label: '4MB - 10MB', items: mid },
    { tierKey: 'under-4m', label: '4MB 以下', items: small },
  ].filter((g) => g.items.length > 0);
}

export function estimateCompression(
  item: PhotoItem,
  preset: CompressionPreset,
): CompressionEstimate {
  const meta = COMPRESSION_PRESET_META[preset];
  const isVideo = item.mediaType === 'video';
  const ratio = isVideo ? meta.videoRatio : meta.imageRatio;

  const targetBytes = Math.max(24_000, Math.round(item.sizeBytes * ratio));
  const savedBytes = Math.max(0, item.sizeBytes - targetBytes);
  const savedPercent =
    item.sizeBytes > 0 ? Math.round((savedBytes / item.sizeBytes) * 100) : 0;

  let targetWidth = item.width;
  let targetHeight = item.height;

  // Low compression (high quality) and medium compression (balanced) NEVER reduce resolution.
  // Only high compression (low quality / size priority) reduces resolution.
  if (preset === 'low') {
    const longest = Math.max(item.width, item.height);
    if (longest > 1920) {
      const scale = 1920 / longest;
      targetWidth = Math.max(360, Math.round((item.width * scale) / 2) * 2);
      targetHeight = Math.max(360, Math.round((item.height * scale) / 2) * 2);
    } else if (longest > 1280) {
      const scale = 1280 / longest;
      targetWidth = Math.max(360, Math.round((item.width * scale) / 2) * 2);
      targetHeight = Math.max(360, Math.round((item.height * scale) / 2) * 2);
    } else {
      targetWidth = Math.max(360, Math.round((item.width * 0.75) / 2) * 2);
      targetHeight = Math.max(360, Math.round((item.height * 0.75) / 2) * 2);
    }
  }

  const targetFps = isVideo
    ? preset === 'low' && (item.fps ?? 30) > 30
      ? 30
      : item.fps ?? 30
    : undefined;

  return {
    preset,
    originalBytes: item.sizeBytes,
    targetBytes,
    savedBytes,
    savedPercent,
    targetWidth,
    targetHeight,
    targetFps,
  };
}

export function applyCompressionResults(
  state: PhotoLibraryState,
  results: Array<{
    photoId: string;
    newSizeBytes: number;
    preset: CompressionPreset;
    compressedUrl?: string;
    newWidth?: number;
    newHeight?: number;
  }>,
  mode: CompressionApplyMode = 'replace',
): PhotoLibraryState {
  if (results.length === 0) return state;
  const resultMap = new Map(results.map((r) => [r.photoId, r]));
  let totalSaved = 0;
  let newlyCompressed = 0;

  if (mode === 'save_copy') {
    // 全部保存：保留原文件不删除，同时新增压缩后的彩色体积文件条目
    const nextPhotos: PhotoItem[] = [];
    const stamp = Date.now();
    let idx = 0;

    for (const photo of state.photos) {
      nextPhotos.push(photo);
      const res = resultMap.get(photo.id);
      if (res) {
        idx += 1;
        newlyCompressed += 1;
        const copyId = `${photo.id}-cmp-${stamp}-${idx}`;
        const extMatch = photo.fileName.match(/(\.[^.]+)$/);
        const ext = extMatch ? extMatch[1] : photo.mediaType === 'video' ? '.mp4' : '.jpg';
        const baseName = photo.fileName.replace(/\.[^.]+$/, '');

        nextPhotos.push({
          ...photo,
          id: copyId,
          title: photo.title.includes('（压缩版）')
            ? photo.title
            : `${photo.title}（压缩版）`,
          fileName: `${baseName}_cmp${idx}${ext}`,
          sizeBytes: Math.min(photo.sizeBytes, res.newSizeBytes),
          originalSizeBytes: photo.originalSizeBytes,
          width: res.newWidth ?? photo.width,
          height: res.newHeight ?? photo.height,
          compressedPreset: res.preset,
          compressionCount: (photo.compressionCount ?? 0) + 1,
          compressedUrl: res.compressedUrl ?? photo.compressedUrl,
          status: 'kept',
          similarGroupId: undefined,
        });
      }
    }

    return {
      ...state,
      photos: nextPhotos,
      compressedItemCount: state.compressedItemCount + newlyCompressed,
    };
  }

  // 全部替换：保存压缩新文件并将原文件移入系统最近删除，列表更新为压缩后体积与颜色（支持反复多次压缩）
  const nextPhotos = state.photos.map((photo) => {
    const res = resultMap.get(photo.id);
    if (!res) return photo;
    const saved = Math.max(0, photo.sizeBytes - res.newSizeBytes);
    totalSaved += saved;
    newlyCompressed += 1;
    return {
      ...photo,
      sizeBytes: Math.min(photo.sizeBytes, res.newSizeBytes),
      width: res.newWidth ?? photo.width,
      height: res.newHeight ?? photo.height,
      compressedPreset: res.preset,
      compressionCount: (photo.compressionCount ?? 0) + 1,
      compressedUrl: res.compressedUrl ?? photo.compressedUrl,
    };
  });

  return {
    ...state,
    photos: nextPhotos,
    totalCompressedSavedBytes: state.totalCompressedSavedBytes + totalSaved,
    compressedItemCount: state.compressedItemCount + newlyCompressed,
  };
}

export function computeCleanupStats(state: PhotoLibraryState): CleanupStats {
  const active = getActivePhotos(state.photos);
  const trashed = getTrashedPhotos(state.photos);
  const similarClusters = groupSimilarPhotos(state.photos);
  const similarExtraCount = similarClusters.reduce(
    (sum, cluster) => sum + (cluster.photos.length - 1),
    0,
  );
  const keptCount = active.filter((p) => p.status === 'kept').length;
  const reviewedNumerator =
    keptCount + trashed.length + state.permanentlyDeletedCount;
  const totalDenominator =
    active.length + trashed.length + state.permanentlyDeletedCount;
  const reviewedPercent =
    totalDenominator > 0
      ? Math.round((reviewedNumerator / totalDenominator) * 1000) / 10
      : 0;

  return {
    activeCount: active.length,
    unreviewedCount: active.filter((p) => p.status === 'unreviewed').length,
    keptCount,
    reviewedPercent,
    favoriteCount: active.filter((p) => p.favorite).length,
    trashedCount: trashed.length,
    activeBytes: active.reduce((sum, p) => sum + p.sizeBytes, 0),
    trashedBytes: trashed.reduce((sum, p) => sum + p.sizeBytes, 0),
    permanentlyFreedBytes: state.permanentlyFreedBytes,
    permanentlyDeletedCount: state.permanentlyDeletedCount,
    totalCompressedSavedBytes: state.totalCompressedSavedBytes,
    compressedItemCount: state.compressedItemCount,
    similarExtraCount,
    shortClipCount: getShortClipVideos(state.photos).length,
    blurryCount: getBlurryPhotos(state.photos).length,
    screenshotCount: getScreenshotPhotos(state.photos).length,
    largeCount: getLargePhotos(state.photos).length,
    uncompressedCount: active.filter((p) => !p.compressedPreset && p.sizeBytes >= 5_000_000).length,
  };
}

export function applySwipeDecision(
  state: PhotoLibraryState,
  photoId: string,
  decision: 'trash' | 'keep' | 'favorite',
): PhotoLibraryState {
  const target = state.photos.find((p) => p.id === photoId);
  if (!target || target.status === 'deleted') return state;

  const nextStatus: PhotoStatus = decision === 'trash' ? 'trashed' : 'kept';
  const nextFavorite = decision === 'favorite' ? true : target.favorite;

  const historyEntry: HistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'single',
    actionLabel:
      decision === 'trash'
        ? `已移入回收站：${target.title}`
        : decision === 'favorite'
          ? `已收藏并保留：${target.title}`
          : `已保留：${target.title}`,
    previousSnapshots: [
      {
        photoId: target.id,
        status: target.status,
        favorite: target.favorite,
        album: target.album,
      },
    ],
  };

  return {
    ...state,
    photos: state.photos.map((p) =>
      p.id === photoId
        ? { ...p, status: nextStatus, favorite: nextFavorite }
        : p,
    ),
    history: [...state.history.slice(-29), historyEntry],
  };
}

export function movePhotoToAlbum(
  state: PhotoLibraryState,
  photoId: string,
  targetAlbum: string,
): PhotoLibraryState {
  const target = state.photos.find((p) => p.id === photoId);
  if (!target || target.status === 'deleted') return state;

  const historyEntry: HistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'single',
    actionLabel: `已归类到「${targetAlbum}」`,
    previousSnapshots: [
      {
        photoId: target.id,
        status: target.status,
        favorite: target.favorite,
        album: target.album,
      },
    ],
  };

  return {
    ...state,
    photos: state.photos.map((p) =>
      p.id === photoId
        ? { ...p, album: targetAlbum, inUserAlbum: true, status: 'kept' }
        : p,
    ),
    history: [...state.history.slice(-29), historyEntry],
  };
}

export function toggleFavoritePhoto(
  state: PhotoLibraryState,
  photoId: string,
): PhotoLibraryState {
  const target = state.photos.find((p) => p.id === photoId);
  if (!target || target.status === 'deleted') return state;

  return {
    ...state,
    photos: state.photos.map((p) =>
      p.id === photoId ? { ...p, favorite: !p.favorite } : p,
    ),
  };
}

export function batchMoveToTrash(
  state: PhotoLibraryState,
  photoIds: string[],
): PhotoLibraryState {
  const idSet = new Set(photoIds);
  const targets = state.photos.filter(
    (p) => idSet.has(p.id) && (p.status === 'unreviewed' || p.status === 'kept'),
  );
  if (targets.length === 0) return state;

  const historyEntry: HistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'batch',
    actionLabel: `已批量移入回收站（${targets.length} 项）`,
    previousSnapshots: targets.map((p) => ({
      photoId: p.id,
      status: p.status,
      favorite: p.favorite,
      album: p.album,
    })),
  };

  return {
    ...state,
    photos: state.photos.map((p) =>
      idSet.has(p.id) && (p.status === 'unreviewed' || p.status === 'kept')
        ? { ...p, status: 'trashed' }
        : p,
    ),
    history: [...state.history.slice(-29), historyEntry],
  };
}

export function batchKeepPhotos(
  state: PhotoLibraryState,
  photoIds: string[],
): PhotoLibraryState {
  const idSet = new Set(photoIds);
  const targets = state.photos.filter(
    (p) => idSet.has(p.id) && p.status !== 'deleted' && p.status !== 'kept',
  );
  if (targets.length === 0) return state;

  const historyEntry: HistoryEntry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type: 'batch',
    actionLabel: `已批量保留（${targets.length} 项）`,
    previousSnapshots: targets.map((p) => ({
      photoId: p.id,
      status: p.status,
      favorite: p.favorite,
      album: p.album,
    })),
  };

  return {
    ...state,
    photos: state.photos.map((p) =>
      idSet.has(p.id) && p.status !== 'deleted' ? { ...p, status: 'kept' } : p,
    ),
    history: [...state.history.slice(-29), historyEntry],
  };
}

export function undoLastAction(state: PhotoLibraryState): PhotoLibraryState {
  if (state.history.length === 0) return state;
  const lastEntry = state.history[state.history.length - 1];
  const snapshotMap = new Map(
    lastEntry.previousSnapshots.map((s) => [s.photoId, s]),
  );

  return {
    ...state,
    photos: state.photos.map((p) => {
      const prev = snapshotMap.get(p.id);
      if (!prev) return p;
      return {
        ...p,
        status: prev.status,
        favorite: prev.favorite,
        album: prev.album,
      };
    }),
    history: state.history.slice(0, -1),
  };
}

export function restoreFromTrash(
  state: PhotoLibraryState,
  photoIds: string[],
): PhotoLibraryState {
  const idSet = new Set(photoIds);
  const targets = state.photos.filter(
    (p) => idSet.has(p.id) && p.status === 'trashed',
  );
  if (targets.length === 0) return state;

  return {
    ...state,
    photos: state.photos.map((p) =>
      idSet.has(p.id) && p.status === 'trashed'
        ? { ...p, status: 'unreviewed' }
        : p,
    ),
  };
}

export function emptyTrashPermanently(
  state: PhotoLibraryState,
): PhotoLibraryState {
  const trashed = getTrashedPhotos(state.photos);
  if (trashed.length === 0) return state;

  const freedBytes = trashed.reduce((sum, p) => sum + p.sizeBytes, 0);

  return {
    ...state,
    photos: state.photos.map((p) =>
      p.status === 'trashed' ? { ...p, status: 'deleted' } : p,
    ),
    history: [],
    permanentlyFreedBytes: state.permanentlyFreedBytes + freedBytes,
    permanentlyDeletedCount: state.permanentlyDeletedCount + trashed.length,
  };
}

export function resetAllReviews(seedPhotos: PhotoItem[]): PhotoLibraryState {
  return {
    photos: seedPhotos.map((p) => ({ ...p })),
    history: [],
    permanentlyFreedBytes: 0,
    permanentlyDeletedCount: 0,
    totalCompressedSavedBytes: 0,
    compressedItemCount: 0,
  };
}
