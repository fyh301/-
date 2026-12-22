import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CompressView } from './components/CompressView';
import { MobileBottomBar } from './components/MobileBottomBar';
import { OrganizeHomeView } from './components/OrganizeHomeView';
import { PhotoLightbox } from './components/PhotoLightbox';
import { SettingsView } from './components/SettingsView';
import { SmartCleanView } from './components/SmartCleanView';
import { SwipeDeckView } from './components/SwipeDeckView';
import { TopNav } from './components/TopNav';
import { TrashBinView } from './components/TrashBinView';
import { UpdatePromptModal } from './components/UpdatePromptModal';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  applyNativeWebUpdate,
  downloadAndInstallNativeApk,
  fetchNativeUpdateManifest,
  getNativeDeviceStorageInfo,
  getNativeUpdaterInfo,
  isAndroidNativeRuntime,
  moveNativeMediaToSystemTrash,
  requestAndStreamNativeGallery,
  rollbackNativeWebUpdate,
  type DeviceStorageInfo,
  type UpdateDownloadProgressEvent,
} from './native/androidAlbumBridge';
import {
  EMPTY_NATIVE_OVERLAY,
  extractNativeOverlay,
  mergeStreamingBatch,
  type NativeReviewOverlay,
} from './utils/nativeStateOverlay';
import {
  buildAssetFallbackUrls,
  buildManifestRacePlan,
  evaluateUpdateDecision,
  extractJsDelivrHost,
  extractMirrorPrefix,
  formatUpdateErrorMessage,
  getBundledBuildInfo,
  raceManifestFetch,
  resolveManifestUrl,
  type LocalVersionInfo,
  type UpdateDecision,
} from './utils/updateEngine';
import {
  applyVisualEnrichmentToPhotos,
  clearVisualFeatureCache,
  computeVisualEnrichmentMap,
  loadVisualFeatureCache,
  runIncrementalVisualAnalysis,
  type SimilaritySensitivity,
  type VisualAnalysisProgress,
  type VisualFeatureRecord,
} from './utils/visualAnalysisEngine';
import { SEED_PHOTOS } from './data/seedPhotos';
import type {
  AppPreferences,
  CompressionApplyMode,
  CompressionPreset,
  DeckFilter,
  NavTab,
  OrganizeFilterState,
  OrganizeSubMode,
  PhotoItem,
  PhotoLibraryState,
  SmartCategory,
  SortDirection,
  ThemeMode,
} from './types/photo';
import {
  applyCompressionResults,
  applySwipeDecision,
  batchKeepPhotos,
  batchMoveToTrash,
  computeCleanupStats,
  computeSmartHealthReport,
  computeStorageBreakdown,
  DEFAULT_ORGANIZE_FILTER,
  emptyTrashPermanently,
  filterOrganizePhotos,
  formatBytes,
  getBlurryPhotos,
  getDeckScopeKey,
  getFolderSwipePhotos,
  getLargePhotos,
  getOnThisDayPhotos,
  getScreenshotPhotos,
  getShortClipVideos,
  getTrashedPhotos,
  groupByAlbum,
  groupByYearMonths,
  groupSimilarPhotos,
  movePhotoToAlbum,
  resetAllReviews,
  restoreFromTrash,
  toggleFavoritePhoto,
  undoLastAction,
} from './utils/photoEngine';

const STORAGE_KEY = 'eternal_album_library_v4';
const NATIVE_OVERLAY_KEY = 'eternal_album_native_overlay_v1';
const PREFS_KEY = 'eternal_album_prefs_v2';
const LAST_VIEWED_KEY = 'eternal_album_last_viewed_v1';
const UPDATE_SOURCE_KEY = 'eternal_album_update_source_v1';
const SIMILARITY_SENSITIVITY_KEY = 'eternal_album_similarity_mode_v1';

function loadInitialUpdateSource(): string {
  try {
    const saved = window.localStorage.getItem(UPDATE_SOURCE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore
  }
  return getBundledBuildInfo().updateRepo;
}

function loadInitialSimilaritySensitivity(): SimilaritySensitivity {
  try {
    const saved = window.localStorage.getItem(SIMILARITY_SENSITIVITY_KEY);
    if (saved === 'burst' || saved === 'standard') return saved;
  } catch {
    // ignore
  }
  return 'standard';
}

interface ToastState {
  message: string;
  canUndo?: boolean;
}

const VALID_THEMES: ThemeMode[] = ['white', 'pink', 'light', 'dark'];

const THEME_META_COLOR: Record<ThemeMode, string> = {
  white: '#FFFFFF',
  pink: '#FFEAF2',
  light: '#E7F0FA',
  dark: '#0D1117',
};

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'white',
  defaultCompressionPreset: 'balanced',
  livePhotoAutoplay: 'off',
  organizeStartPosition: 'first_unreviewed',
  gridShowFileSize: 'compress',
  swipeDeleteHaptics: true,
};

function loadLastViewedMap(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(LAST_VIEWED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore
  }
  return {};
}

function loadNativeOverlay(): NativeReviewOverlay {
  try {
    const raw = window.localStorage.getItem(NATIVE_OVERLAY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NativeReviewOverlay>;
      if (parsed && typeof parsed === 'object') {
        return {
          permanentlyFreedBytes: Number(parsed.permanentlyFreedBytes) || 0,
          permanentlyDeletedCount: Number(parsed.permanentlyDeletedCount) || 0,
          totalCompressedSavedBytes: Number(parsed.totalCompressedSavedBytes) || 0,
          compressedItemCount: Number(parsed.compressedItemCount) || 0,
          items:
            parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
        };
      }
    }
  } catch {
    // ignore malformed overlay
  }
  return EMPTY_NATIVE_OVERLAY;
}

function createInitialState(): PhotoLibraryState {
  const nativeAndroid = isAndroidNativeRuntime();
  if (nativeAndroid) {
    // On real Android APK, start with saved counters & empty photo list (streaming scan populates real items in < 100ms)
    const overlay = loadNativeOverlay();
    return {
      photos: [],
      history: [],
      permanentlyFreedBytes: overlay.permanentlyFreedBytes,
      permanentlyDeletedCount: overlay.permanentlyDeletedCount,
      totalCompressedSavedBytes: overlay.totalCompressedSavedBytes,
      compressedItemCount: overlay.compressedItemCount,
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PhotoLibraryState;
      if (parsed && Array.isArray(parsed.photos) && parsed.photos.length > 0) {
        const validPhotos = parsed.photos.filter(
          (p) => !p.isLocalImport && (!p.src || !p.src.startsWith('blob:')),
        );
        if (validPhotos.length > 0) {
          return {
            photos: validPhotos,
            history: Array.isArray(parsed.history) ? parsed.history : [],
            permanentlyFreedBytes: Number(parsed.permanentlyFreedBytes) || 0,
            permanentlyDeletedCount: Number(parsed.permanentlyDeletedCount) || 0,
            totalCompressedSavedBytes:
              Number(parsed.totalCompressedSavedBytes) || 0,
            compressedItemCount: Number(parsed.compressedItemCount) || 0,
          };
        }
      }
    }
  } catch {
    // Fallback below if localStorage is unavailable or malformed
  }
  return resetAllReviews(SEED_PHOTOS);
}

function loadPreferences(): AppPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppPreferences>;
      const theme: ThemeMode = VALID_THEMES.includes(parsed.theme as ThemeMode)
        ? (parsed.theme as ThemeMode)
        : 'white';
      return {
        theme,
        defaultCompressionPreset:
          parsed.defaultCompressionPreset === 'high' ||
          parsed.defaultCompressionPreset === 'low' ||
          parsed.defaultCompressionPreset === 'balanced'
            ? parsed.defaultCompressionPreset
            : 'balanced',
        livePhotoAutoplay:
          parsed.livePhotoAutoplay === 'full' ||
          parsed.livePhotoAutoplay === 'brief' ||
          parsed.livePhotoAutoplay === 'off'
            ? parsed.livePhotoAutoplay
            : 'off',
        organizeStartPosition:
          parsed.organizeStartPosition === 'last_viewed' ||
          parsed.organizeStartPosition === 'first_unreviewed'
            ? parsed.organizeStartPosition
            : 'first_unreviewed',
        gridShowFileSize:
          parsed.gridShowFileSize === 'off' ||
          parsed.gridShowFileSize === 'compress' ||
          parsed.gridShowFileSize === 'all'
            ? parsed.gridShowFileSize
            : 'compress',
        swipeDeleteHaptics:
          typeof parsed.swipeDeleteHaptics === 'boolean'
            ? parsed.swipeDeleteHaptics
            : true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_PREFERENCES;
}

function describeDeckFilter(filter: DeckFilter, photos: PhotoItem[]): string {
  if (filter.mode === 'month' && filter.value) {
    const match = photos.find((p) => p.monthKey === filter.value);
    return match?.monthLabel ?? filter.value;
  }
  if (filter.mode === 'album' && filter.value) {
    return `相簿 · ${filter.value}`;
  }
  if (filter.mode === 'onThisDay') {
    return '那年今日';
  }
  if (filter.mode === 'random') {
    return '随机回顾';
  }
  if (filter.mode === 'favorites') {
    return '已收藏';
  }
  return '快速整理';
}

export default function App() {
  const [library, setLibrary] = useState<PhotoLibraryState>(createInitialState);
  const [preferences, setPreferences] =
    useState<AppPreferences>(loadPreferences);
  const [activeTab, setActiveTab] = useState<NavTab>('organize');
  const [trashOpen, setTrashOpen] = useState(false);

  const [organizeSubMode, setOrganizeSubMode] =
    useState<OrganizeSubMode>('date');
  const [organizeFilter, setOrganizeFilter] = useState<OrganizeFilterState>(
    DEFAULT_ORGANIZE_FILTER,
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [swipeDeckFilter, setSwipeDeckFilter] = useState<DeckFilter | null>(
    null,
  );

  const [smartDetailCategory, setSmartDetailCategory] =
    useState<SmartCategory | null>(null);
  const [similaritySensitivity, setSimilaritySensitivity] =
    useState<SimilaritySensitivity>(loadInitialSimilaritySensitivity);
  const [inspectedContext, setInspectedContext] = useState<{
    photoId: string;
    listIds: string[];
    bestIds?: string[];
  } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isScanningGallery, setIsScanningGallery] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    scannedCount: number;
    totalCount: number;
  } | null>(null);
  const [nativePermissionDenied, setNativePermissionDenied] = useState(false);
  const [customAlbums, setCustomAlbums] = useState<string[]>([]);
  const [lastViewedMap, setLastViewedMap] =
    useState<Record<string, string>>(loadLastViewedMap);
  const [localVersion, setLocalVersion] = useState<LocalVersionInfo>(() => {
    const info = getBundledBuildInfo();
    return {
      versionName: info.versionName,
      webVersion: info.webVersion,
      nativeVersion: info.nativeVersion,
      usingOta: false,
    };
  });
  const [updateSource, setUpdateSource] = useState<string>(loadInitialUpdateSource);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [lastCheckedLabel, setLastCheckedLabel] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<
    Extract<UpdateDecision, { kind: 'ota' | 'apk' }> | null
  >(null);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] =
    useState<UpdateDownloadProgressEvent | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [visualAnalysisProgress, setVisualAnalysisProgress] =
    useState<VisualAnalysisProgress | null>(null);
  const [deviceStorage, setDeviceStorage] = useState<DeviceStorageInfo | null>(null);
  const isOnline = useOnlineStatus();
  const isNativeAndroid = isAndroidNativeRuntime();

  const autoScannedRef = useRef(false);
  const autoCheckedUpdateRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);
  const nativeOverlayRef = useRef<NativeReviewOverlay>(
    isNativeAndroid ? loadNativeOverlay() : EMPTY_NATIVE_OVERLAY,
  );
  const persistTimerRef = useRef<number | null>(null);
  const visualFeaturesRef = useRef<Record<string, VisualFeatureRecord>>(
    isNativeAndroid ? loadVisualFeatureCache() : {},
  );
  const visualAbortRef = useRef<AbortController | null>(null);
  const workingMirrorPrefixRef = useRef<string>('');
  const winningCdnHostRef = useRef<string>('');
  const similaritySensitivityRef = useRef<SimilaritySensitivity>(similaritySensitivity);
  similaritySensitivityRef.current = similaritySensitivity;
  const photosSnapshotRef = useRef<PhotoItem[]>(library.photos);
  photosSnapshotRef.current = library.photos;

  // Persist state: compact overlay on Android APK (supports 10,000+ photos without 5MB quota overflow), full state on Web
  useEffect(() => {
    if (isNativeAndroid) {
      if (persistTimerRef.current) {
        window.clearTimeout(persistTimerRef.current);
      }
      persistTimerRef.current = window.setTimeout(() => {
        try {
          const nextOverlay = extractNativeOverlay(library, nativeOverlayRef.current);
          nativeOverlayRef.current = nextOverlay;
          window.localStorage.setItem(NATIVE_OVERLAY_KEY, JSON.stringify(nextOverlay));
        } catch {
          // Ignore quota errors
        }
      }, 180);
      return () => {
        if (persistTimerRef.current) {
          window.clearTimeout(persistTimerRef.current);
        }
      };
    }

    try {
      const serializable: PhotoLibraryState = {
        ...library,
        photos: library.photos
          .filter((p) => !p.isLocalImport)
          .map((p) => ({
            ...p,
            compressedUrl:
              p.compressedUrl && p.compressedUrl.startsWith('blob:')
                ? undefined
                : p.compressedUrl,
          })),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore quota errors
    }
  }, [isNativeAndroid, library]);

  // Persist preferences and sync theme class + mobile theme-color meta tag
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('theme-white', 'theme-pink', 'theme-light', 'dark');
    if (preferences.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.add(`theme-${preferences.theme}`);
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', THEME_META_COLOR[preferences.theme]);
    }
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(preferences));
    } catch {
      // Ignore quota errors
    }
  }, [preferences]);

  const showToast = useCallback((message: string, canUndo = false) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, canUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const stats = useMemo(() => computeCleanupStats(library), [library]);
  const storageBreakdown = useMemo(
    () =>
      activeTab === 'compress'
        ? computeStorageBreakdown(library.photos, deviceStorage)
        : computeStorageBreakdown([], deviceStorage),
    [activeTab, deviceStorage, library.photos],
  );

  const filteredOrganizeItems = useMemo(
    () => filterOrganizePhotos(library.photos, organizeFilter),
    [library.photos, organizeFilter],
  );
  const filteredReviewedCount = useMemo(
    () => filteredOrganizeItems.filter((p) => p.status === 'kept').length,
    [filteredOrganizeItems],
  );
  const yearMonthGroups = useMemo(
    () => groupByYearMonths(library.photos, organizeFilter, sortDirection),
    [library.photos, organizeFilter, sortDirection],
  );
  const albums = useMemo(
    () => groupByAlbum(library.photos, organizeFilter),
    [library.photos, organizeFilter],
  );
  const onThisDayPhotos = useMemo(
    () => getOnThisDayPhotos(library.photos),
    [library.photos],
  );

  // Derive album list strictly from real scanned device photos + user-created albums (no hardcoded mock names)
  const availableAlbumNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of library.photos) {
      if (p.status === 'deleted' || !p.album) continue;
      counts.set(p.album, (counts.get(p.album) ?? 0) + 1);
    }
    const sortedRealAlbums = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .map(([name]) => name);

    const combined = [...sortedRealAlbums];
    for (const custom of customAlbums) {
      if (!combined.includes(custom)) {
        combined.unshift(custom);
      }
    }
    return combined;
  }, [customAlbums, library.photos]);

  const deckPhotos = useMemo(
    () =>
      swipeDeckFilter
        ? getFolderSwipePhotos(library.photos, swipeDeckFilter)
        : [],
    [library.photos, swipeDeckFilter],
  );
  const deckTitle = useMemo(
    () =>
      swipeDeckFilter ? describeDeckFilter(swipeDeckFilter, library.photos) : '',
    [swipeDeckFilter, library.photos],
  );
  const currentDeckScopeKey = useMemo(
    () => (swipeDeckFilter ? getDeckScopeKey(swipeDeckFilter) : ''),
    [swipeDeckFilter],
  );

  const folderKeptFallback = useMemo(() => {
    if (!swipeDeckFilter) return undefined;
    const base = swipeDeckFilter.organizeFilter
      ? filterOrganizePhotos(library.photos, swipeDeckFilter.organizeFilter)
      : library.photos.filter((p) => p.status === 'kept');
    const keptInScope = base.filter((p) => {
      if (p.status !== 'kept') return false;
      if (swipeDeckFilter.mode === 'month' && swipeDeckFilter.value) {
        return p.monthKey === swipeDeckFilter.value;
      }
      if (swipeDeckFilter.mode === 'album' && swipeDeckFilter.value) {
        return p.album === swipeDeckFilter.value;
      }
      return true;
    });
    return {
      count: keptInScope.length,
      bytes: keptInScope.reduce((sum, p) => sum + p.sizeBytes, 0),
    };
  }, [library.photos, swipeDeckFilter]);

  const nextUnfinishedTarget = useMemo(() => {
    if (!swipeDeckFilter) return null;
    if (swipeDeckFilter.mode === 'month') {
      const flatMonths = yearMonthGroups.flatMap((g) => g.months);
      const currentIdx = flatMonths.findIndex(
        (m) => m.monthKey === swipeDeckFilter.value,
      );
      const after =
        currentIdx >= 0
          ? [
              ...flatMonths.slice(currentIdx + 1),
              ...flatMonths.slice(0, currentIdx),
            ]
          : flatMonths;
      const candidate = after.find(
        (m) => !m.isCompleted && m.monthKey !== swipeDeckFilter.value,
      );
      if (!candidate) return null;
      return {
        label: candidate.monthLabel,
        filter: {
          mode: 'month' as const,
          value: candidate.monthKey,
          organizeFilter,
          includeReviewed: false,
        },
      };
    }
    if (swipeDeckFilter.mode === 'album') {
      const candidate = albums.find(
        (a) => !a.isCompleted && a.album !== swipeDeckFilter.value,
      );
      if (!candidate) return null;
      return {
        label: candidate.album,
        filter: {
          mode: 'album' as const,
          value: candidate.album,
          organizeFilter,
          includeReviewed: false,
        },
      };
    }
    return null;
  }, [albums, organizeFilter, swipeDeckFilter, yearMonthGroups]);

  const similarClusters = useMemo(
    () => (activeTab === 'smart' ? groupSimilarPhotos(library.photos) : []),
    [activeTab, library.photos],
  );
  const shortClipVideos = useMemo(
    () => (activeTab === 'smart' ? getShortClipVideos(library.photos) : []),
    [activeTab, library.photos],
  );
  const smartHealthReport = useMemo(
    () =>
      activeTab === 'smart'
        ? computeSmartHealthReport(library.photos)
        : computeSmartHealthReport([]),
    [activeTab, library.photos],
  );
  const blurryPhotos = useMemo(
    () => (activeTab === 'smart' ? getBlurryPhotos(library.photos) : []),
    [activeTab, library.photos],
  );
  const screenshotPhotos = useMemo(
    () => (activeTab === 'smart' ? getScreenshotPhotos(library.photos) : []),
    [activeTab, library.photos],
  );
  const largePhotos = useMemo(
    () => (activeTab === 'smart' ? getLargePhotos(library.photos) : []),
    [activeTab, library.photos],
  );
  const trashedPhotos = useMemo(
    () => getTrashedPhotos(library.photos),
    [library.photos],
  );

  const photoByIdMap = useMemo(() => {
    const map = new Map<string, PhotoItem>();
    for (const p of library.photos) {
      map.set(p.id, p);
    }
    return map;
  }, [library.photos]);

  const inspectedPhoto = useMemo(
    () =>
      inspectedContext
        ? (photoByIdMap.get(inspectedContext.photoId) ?? null)
        : null,
    [inspectedContext, photoByIdMap],
  );

  const inspectedPhotoList = useMemo(() => {
    if (!inspectedContext || inspectedContext.listIds.length <= 1) {
      return undefined;
    }
    const resolved: PhotoItem[] = [];
    for (const id of inspectedContext.listIds) {
      const item = photoByIdMap.get(id);
      if (item && item.status !== 'deleted') {
        resolved.push(item);
      }
    }
    return resolved.length > 0 ? resolved : undefined;
  }, [inspectedContext, photoByIdMap]);

  const inspectedBestPhotoIds = useMemo(
    () =>
      inspectedContext?.bestIds && inspectedContext.bestIds.length > 0
        ? new Set(inspectedContext.bestIds)
        : undefined,
    [inspectedContext],
  );

  const handleOpenLightbox = useCallback(
    (
      photo: PhotoItem,
      contextPhotos?: PhotoItem[],
      bestPhotoIds?: Set<string>,
    ) => {
      const listIds =
        contextPhotos && contextPhotos.length > 0
          ? contextPhotos.map((p) => p.id)
          : [photo.id];
      setInspectedContext({
        photoId: photo.id,
        listIds: listIds.includes(photo.id) ? listIds : [photo.id, ...listIds],
        bestIds: bestPhotoIds ? Array.from(bestPhotoIds) : undefined,
      });
    },
    [],
  );

  const handleSelectTab = useCallback((tab: NavTab) => {
    setTrashOpen(false);
    setActiveTab(tab);
    if (tab !== 'organize') {
      setSwipeDeckFilter(null);
    }
    if (tab !== 'smart') {
      setSmartDetailCategory(null);
    }
  }, []);

  const handleOpenSwipeDeck = useCallback((filter: DeckFilter) => {
    setTrashOpen(false);
    setActiveTab('organize');
    setSwipeDeckFilter(filter);
  }, []);

  const handleSwipeDecision = useCallback(
    (photoId: string, decision: 'trash' | 'keep' | 'favorite') => {
      setLibrary((prev) => applySwipeDecision(prev, photoId, decision));
      if (decision === 'trash' && !swipeDeckFilter) {
        showToast('已移入待清理回收站', true);
      } else if (decision === 'favorite') {
        showToast('已收藏并保留', true);
      }
    },
    [showToast, swipeDeckFilter],
  );

  const handleMoveToAlbum = useCallback(
    (photoId: string, targetAlbum: string) => {
      const trimmed = targetAlbum.trim();
      if (!trimmed) return;
      setCustomAlbums((prev) =>
        prev.includes(trimmed) ? prev : [trimmed, ...prev],
      );
      setLibrary((prev) => movePhotoToAlbum(prev, photoId, trimmed));
      showToast(`已一键归类到「${trimmed}」`, true);
    },
    [showToast],
  );

  const handleUndo = useCallback(() => {
    setLibrary((prev) => {
      if (prev.history.length === 0) return prev;
      return undoLastAction(prev);
    });
    showToast('已撤销上一步操作', false);
  }, [showToast]);

  const handleBatchTrash = useCallback(
    (photoIds: string[]) => {
      if (photoIds.length === 0) return;
      setLibrary((prev) => batchMoveToTrash(prev, photoIds));
      showToast(`已将 ${photoIds.length} 项移入回收站`, true);
    },
    [showToast],
  );

  const handleBatchKeep = useCallback(
    (photoIds: string[]) => {
      if (photoIds.length === 0) return;
      setLibrary((prev) => batchKeepPhotos(prev, photoIds));
      showToast(`已保留 ${photoIds.length} 项`, true);
    },
    [showToast],
  );

  const handleRestore = useCallback(
    (photoIds: string[]) => {
      if (photoIds.length === 0) return;
      setLibrary((prev) => restoreFromTrash(prev, photoIds));
      showToast(`已还原 ${photoIds.length} 项到相册`, false);
    },
    [showToast],
  );

  const handleEmptyTrash = useCallback(async () => {
    const freed = stats.trashedBytes;
    const count = stats.trashedCount;
    const nativeRes = await moveNativeMediaToSystemTrash(trashedPhotos);
    if (nativeRes.handledNatively && nativeRes.cancelled) {
      showToast('已取消移入系统最近删除', false);
      return;
    }
    setLibrary((prev) => emptyTrashPermanently(prev));
    showToast(
      `已将 ${count} 项（${formatBytes(freed)}）移入系统「最近删除」，保留 30 天`,
      false,
    );
  }, [showToast, stats.trashedBytes, stats.trashedCount, trashedPhotos]);

  const handleApplyCompression = useCallback(
    async (
      results: Array<{
        photoId: string;
        newSizeBytes: number;
        preset: CompressionPreset;
        compressedUrl?: string;
        newWidth?: number;
        newHeight?: number;
      }>,
      mode: CompressionApplyMode,
    ) => {
      if (results.length === 0) return;

      if (mode === 'replace') {
        const targetIds = new Set(results.map((r) => r.photoId));
        const originals = library.photos.filter((p) => targetIds.has(p.id));
        const nativeRes = await moveNativeMediaToSystemTrash(originals);
        if (nativeRes.handledNatively && nativeRes.cancelled) {
          showToast('已取消替换，原文件未移入最近删除', false);
          return;
        }
      }

      setLibrary((prev) => {
        const beforeSaved = prev.totalCompressedSavedBytes;
        const next = applyCompressionResults(prev, results, mode);
        const delta = next.totalCompressedSavedBytes - beforeSaved;
        if (mode === 'replace') {
          showToast(
            `已替换 ${results.length} 项（原文件已移入系统最近删除），节省 ${formatBytes(delta)}`,
            false,
          );
        } else {
          showToast(
            `已保存 ${results.length} 项压缩副本，原文件已保留`,
            false,
          );
        }
        return next;
      });
    },
    [library.photos, showToast],
  );

  const handleScanNativeGallery = useCallback(async () => {
    if (!isAndroidNativeRuntime()) {
      showToast('当前为网页预览模式；安装安卓 APK 后将自动授权并读取本机相册', false);
      return;
    }
    setIsScanningGallery(true);
    setScanProgress({ scannedCount: 0, totalCount: 0 });
    const seenIds = new Set<string>();
    try {
      const result = await requestAndStreamNativeGallery({
        onBatch: (batchItems, progress) => {
          setScanProgress({
            scannedCount: progress.scannedCount,
            totalCount: progress.totalCount,
          });
          if (batchItems.length > 0) {
            for (const item of batchItems) {
              seenIds.add(item.id);
            }
            setLibrary((prev) => ({
              ...prev,
              photos: mergeStreamingBatch(
                prev.photos,
                batchItems,
                nativeOverlayRef.current,
              ),
            }));
          }
        },
      });
      if (!result.granted) {
        setNativePermissionDenied(true);
        showToast('需要相册权限才能读取本机照片，请允许授权后重试', false);
        return;
      }
      setNativePermissionDenied(false);
      if (result.cancelled) {
        return;
      }
      if (result.scannedCount === 0) {
        showToast('未在系统相册中扫描到照片或视频', false);
        return;
      }
      // Remove items that no longer exist on the phone after a full scan finishes
      if (seenIds.size > 0) {
        setLibrary((prev) => {
          const pruned = prev.photos.filter((p) => seenIds.has(p.id));
          if (pruned.length === prev.photos.length) return prev;
          return { ...prev, photos: pruned };
        });
      }
      showToast(`已扫描完成，共 ${result.scannedCount.toLocaleString('zh-CN')} 项媒体`, false);
    } finally {
      setIsScanningGallery(false);
      setScanProgress(null);
    }
  }, [showToast]);

  // Automatically request gallery permission and scan real device media on Android APK startup
  useEffect(() => {
    if (!isNativeAndroid || autoScannedRef.current) return;
    autoScannedRef.current = true;
    void handleScanNativeGallery();
  }, [handleScanNativeGallery, isNativeAndroid]);

  const startVisualAnalysis = useCallback(
    async (forceReset: boolean) => {
      const currentPhotos = photosSnapshotRef.current;
      if (currentPhotos.length === 0) return;

      if (visualAbortRef.current) {
        visualAbortRef.current.abort();
      }
      const controller = new AbortController();
      visualAbortRef.current = controller;

      if (forceReset) {
        clearVisualFeatureCache();
        visualFeaturesRef.current = {};
      }

      const applyFeatures = (features: Record<string, VisualFeatureRecord>) => {
        setLibrary((prev) => {
          const patches = computeVisualEnrichmentMap(
            prev.photos,
            features,
            similaritySensitivityRef.current,
          );
          const enriched = applyVisualEnrichmentToPhotos(prev.photos, patches);
          if (enriched === prev.photos) return prev;
          return { ...prev, photos: enriched };
        });
      };

      // Immediately apply any cached visual features + cross-brand screenshot detection
      if (Object.keys(visualFeaturesRef.current).length > 0 || isNativeAndroid) {
        applyFeatures(visualFeaturesRef.current);
      }

      setVisualAnalysisProgress({
        analyzed: Object.keys(visualFeaturesRef.current).length,
        total: currentPhotos.filter(
          (p) =>
            (p.status === 'unreviewed' || p.status === 'kept') &&
            p.mediaType !== 'video',
        ).length,
        running: true,
      });

      try {
        const finalFeatures = await runIncrementalVisualAnalysis({
          photos: currentPhotos,
          existingFeatures: visualFeaturesRef.current,
          signal: controller.signal,
          concurrency: isNativeAndroid ? 6 : 4,
          flushEvery: isNativeAndroid ? 24 : 12,
          onProgress: ({ analyzed, total, features, done }) => {
            if (controller.signal.aborted) return;
            visualFeaturesRef.current = features;
            setVisualAnalysisProgress({ analyzed, total, running: !done });
            applyFeatures(features);
          },
        });
        if (!controller.signal.aborted) {
          visualFeaturesRef.current = finalFeatures;
          setVisualAnalysisProgress((prev) =>
            prev ? { ...prev, running: false } : null,
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setVisualAnalysisProgress((prev) =>
            prev ? { ...prev, running: false } : null,
          );
        }
      }
    },
    [isNativeAndroid],
  );

  const handleChangeSimilaritySensitivity = useCallback(
    (nextMode: SimilaritySensitivity) => {
      if (nextMode === similaritySensitivityRef.current) return;
      similaritySensitivityRef.current = nextMode;
      setSimilaritySensitivity(nextMode);
      try {
        window.localStorage.setItem(SIMILARITY_SENSITIVITY_KEY, nextMode);
      } catch {
        // ignore storage errors
      }
      if (Object.keys(visualFeaturesRef.current).length > 0) {
        setLibrary((prev) => {
          const patches = computeVisualEnrichmentMap(
            prev.photos,
            visualFeaturesRef.current,
            nextMode,
          );
          const enriched = applyVisualEnrichmentToPhotos(prev.photos, patches);
          if (enriched === prev.photos) return prev;
          return { ...prev, photos: enriched };
        });
      }
      showToast(
        nextMode === 'burst'
          ? '已切换为「连拍增强」模式，已即时重新分组'
          : '已切换为「标准」识别模式，已即时重新分组',
        false,
      );
    },
    [showToast],
  );

  // Read real Android internal storage capacity & available space (e.g. 1 TB devices)
  useEffect(() => {
    if (!isNativeAndroid) return;
    let cancelled = false;
    void getNativeDeviceStorageInfo().then((info) => {
      if (!cancelled && info) {
        setDeviceStorage(info);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeTab,
    isNativeAndroid,
    library.compressedItemCount,
    library.permanentlyDeletedCount,
  ]);

  // Run real visual similarity & blur analysis automatically when entering 智能清理 on Android APK
  useEffect(() => {
    if (activeTab !== 'smart') {
      if (visualAbortRef.current) {
        visualAbortRef.current.abort();
        visualAbortRef.current = null;
        setVisualAnalysisProgress((prev) =>
          prev ? { ...prev, running: false } : null,
        );
      }
      return;
    }
    if (!isNativeAndroid || isScanningGallery) return;
    void startVisualAnalysis(false);
    return () => {
      if (visualAbortRef.current) {
        visualAbortRef.current.abort();
        visualAbortRef.current = null;
      }
    };
  }, [activeTab, isNativeAndroid, isScanningGallery, startVisualAnalysis]);

  // Sync native updater version status (nativeVersion + active OTA webVersion) on Android startup
  useEffect(() => {
    if (!isNativeAndroid) return;
    let cancelled = false;
    void getNativeUpdaterInfo().then((nativeInfo) => {
      if (cancelled || !nativeInfo) return;
      setLocalVersion((prev) => {
        const effectiveWeb = Math.max(prev.webVersion, nativeInfo.activeOtaWebVersion || 0);
        const effectiveNative = nativeInfo.nativeVersion || prev.nativeVersion;
        return {
          versionName: nativeInfo.usingOta
            ? `1.${effectiveNative}.${effectiveWeb}`
            : prev.versionName,
          webVersion: effectiveWeb,
          nativeVersion: effectiveNative,
          usingOta: Boolean(nativeInfo.usingOta),
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [isNativeAndroid]);

  const handleUpdateSourceChange = useCallback(
    (nextSource: string) => {
      const cleaned = nextSource.trim();
      setUpdateSource(cleaned);
      try {
        if (cleaned) {
          window.localStorage.setItem(UPDATE_SOURCE_KEY, cleaned);
        } else {
          window.localStorage.removeItem(UPDATE_SOURCE_KEY);
        }
      } catch {
        // ignore storage errors
      }
      showToast(cleaned ? '已更新在线更新源地址' : '已恢复默认更新源', false);
    },
    [showToast],
  );

  const handleCheckForUpdates = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      const racePlan = buildManifestRacePlan(updateSource);
      if (racePlan.primary.length === 0 && racePlan.fallback.length === 0) {
        if (!silent) {
          showToast('请先点击右上角「更新源」填入 GitHub 仓库（如 owner/repo）', false);
        }
        return;
      }

      setIsCheckingUpdate(true);
      setUpdateError(null);
      try {
        const { manifest, url: winningUrl } = await raceManifestFetch(
          racePlan,
          fetchNativeUpdateManifest,
        );
        const cdnHost = extractJsDelivrHost(winningUrl);
        if (cdnHost) {
          winningCdnHostRef.current = cdnHost;
        }
        workingMirrorPrefixRef.current = extractMirrorPrefix(winningUrl);

        const now = new Date();
        const hh = String(now.getHours()).padStart(2, '0');
        const mm = String(now.getMinutes()).padStart(2, '0');
        setLastCheckedLabel(`${hh}:${mm}`);

        const decision = evaluateUpdateDecision(localVersion, manifest);
        if (decision.kind === 'up_to_date') {
          if (!silent) {
            showToast(`当前已是最新版本 v${localVersion.versionName}`, false);
          }
          return;
        }
        setPendingUpdate(decision);
      } catch (err) {
        if (!silent) {
          showToast(formatUpdateErrorMessage(err), false);
        }
      } finally {
        setIsCheckingUpdate(false);
      }
    },
    [localVersion, showToast, updateSource],
  );

  // Silent startup update check on Android APK (3s after launch, once per session)
  useEffect(() => {
    if (!isNativeAndroid || autoCheckedUpdateRef.current) return;
    if (!resolveManifestUrl(updateSource)) return;
    autoCheckedUpdateRef.current = true;
    const timer = window.setTimeout(() => {
      void handleCheckForUpdates({ silent: true });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [handleCheckForUpdates, isNativeAndroid, updateSource]);

  const handleApplyPendingUpdate = useCallback(async () => {
    if (!pendingUpdate || isApplyingUpdate) return;
    if (!isNativeAndroid) {
      showToast(
        `已在 GitHub Release 检测到 v${pendingUpdate.manifest.versionName}，安装安卓 APK 后可一键自动更新`,
        false,
      );
      setPendingUpdate(null);
      return;
    }

    setIsApplyingUpdate(true);
    setUpdateError(null);
    setUpdateProgress({
      kind: pendingUpdate.kind,
      percent: 0,
      downloadedBytes: 0,
      totalBytes: pendingUpdate.sizeBytes,
    });

    try {
      if (pendingUpdate.kind === 'ota') {
        const bundleUrls = buildAssetFallbackUrls(
          pendingUpdate.manifest.webBundleUrl,
          winningCdnHostRef.current,
          workingMirrorPrefixRef.current,
        );
        let applied = false;
        let lastErr: unknown = null;
        for (const candidateUrl of bundleUrls) {
          try {
            await applyNativeWebUpdate(
              candidateUrl,
              pendingUpdate.manifest.webVersion,
              (evt) => setUpdateProgress(evt),
            );
            const cdnHost = extractJsDelivrHost(candidateUrl);
            if (cdnHost) {
              winningCdnHostRef.current = cdnHost;
            }
            workingMirrorPrefixRef.current = extractMirrorPrefix(candidateUrl);
            applied = true;
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!applied) {
          throw lastErr ?? new Error('OTA 下载失败');
        }
        setLocalVersion((prev) => ({
          ...prev,
          versionName: pendingUpdate.manifest.versionName,
          webVersion: pendingUpdate.manifest.webVersion,
          usingOta: true,
        }));
        setPendingUpdate(null);
        showToast(`已在线更新至 v${pendingUpdate.manifest.versionName}`, false);
      } else {
        const apkUrls = buildAssetFallbackUrls(
          pendingUpdate.manifest.apkUrl,
          winningCdnHostRef.current,
          workingMirrorPrefixRef.current,
        );
        let res: { started: boolean; needsInstallPermission?: boolean } | null = null;
        let lastErr: unknown = null;
        for (const candidateUrl of apkUrls) {
          try {
            res = await downloadAndInstallNativeApk(candidateUrl, (evt) =>
              setUpdateProgress(evt),
            );
            const cdnHost = extractJsDelivrHost(candidateUrl);
            if (cdnHost) {
              winningCdnHostRef.current = cdnHost;
            }
            workingMirrorPrefixRef.current = extractMirrorPrefix(candidateUrl);
            break;
          } catch (err) {
            lastErr = err;
          }
        }
        if (!res) {
          throw lastErr ?? new Error('APK 下载失败');
        }
        if (res.needsInstallPermission) {
          setUpdateError('请在弹出的系统设置中允许「永恒相册」安装应用，然后再次点击覆盖安装');
        } else if (res.started) {
          setPendingUpdate(null);
          showToast('已拉起系统安装器，请确认覆盖安装新版', false);
        }
      }
    } catch (err) {
      setUpdateError(formatUpdateErrorMessage(err));
    } finally {
      setIsApplyingUpdate(false);
    }
  }, [isApplyingUpdate, isNativeAndroid, pendingUpdate, showToast]);

  const handleRollbackOta = useCallback(async () => {
    if (!isNativeAndroid) return;
    try {
      await rollbackNativeWebUpdate();
      setLocalVersion((prev) => {
        const bundled = getBundledBuildInfo();
        return {
          ...prev,
          versionName: bundled.versionName,
          webVersion: bundled.webVersion,
          usingOta: false,
        };
      });
      showToast('已回退至安装包内置稳定版本', false);
    } catch {
      showToast('回退失败，请重启应用后重试', false);
    }
  }, [isNativeAndroid, showToast]);

  const handleToggleFavorite = useCallback((photoId: string) => {
    setLibrary((prev) => toggleFavoritePhoto(prev, photoId));
  }, []);

  const handleChangeTheme = useCallback((theme: ThemeMode) => {
    setPreferences((prev) => ({ ...prev, theme }));
  }, []);

  const handleChangeDefaultPreset = useCallback((preset: CompressionPreset) => {
    setPreferences((prev) => ({ ...prev, defaultCompressionPreset: preset }));
  }, []);

  const handleUpdatePreferences = useCallback((patch: Partial<AppPreferences>) => {
    setPreferences((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRecordLastViewed = useCallback((scopeKey: string, photoId: string) => {
    if (!scopeKey || !photoId) return;
    setLastViewedMap((prev) => {
      if (prev[scopeKey] === photoId) return prev;
      const next = { ...prev, [scopeKey]: photoId };
      try {
        window.localStorage.setItem(LAST_VIEWED_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, []);

  const handleResetDemo = useCallback(() => {
    setLibrary(resetAllReviews(SEED_PHOTOS));
    setLastViewedMap({});
    try {
      window.localStorage.removeItem(LAST_VIEWED_KEY);
    } catch {
      // ignore
    }
    setSwipeDeckFilter(null);
    setTrashOpen(false);
    setActiveTab('organize');
    showToast('已恢复初始样例相册', false);
  }, [showToast]);

  const isImmersiveSubView = Boolean(
    swipeDeckFilter || trashOpen || (activeTab === 'smart' && smartDetailCategory),
  );

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip">
      <TopNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        isNativeAndroid={isNativeAndroid}
        isScanning={isScanningGallery}
        onRescanGallery={() => {
          void handleScanNativeGallery();
        }}
        hideOnMobile={isImmersiveSubView}
      />

      <main className="flex-1 min-w-0">
        {isScanningGallery && (
          <div className="max-w-7xl mx-auto px-4 md:px-8 pt-3">
            <div
              data-testid="streaming-scan-banner"
              className="frost-card rounded-2xl px-4 py-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-[#1677FF]">
                <span>
                  {scanProgress && scanProgress.totalCount > 0
                    ? `正在极速扫描本机相册：已识别 ${scanProgress.scannedCount.toLocaleString('zh-CN')} / ${scanProgress.totalCount.toLocaleString('zh-CN')} 项`
                    : '正在极速读取本机相册列表…'}
                </span>
                {scanProgress && scanProgress.totalCount > 0 && (
                  <span className="font-mono-num text-xs shrink-0">
                    {Math.min(
                      100,
                      Math.round(
                        (scanProgress.scannedCount / scanProgress.totalCount) * 100,
                      ),
                    )}
                    %
                  </span>
                )}
              </div>
              {scanProgress && scanProgress.totalCount > 0 && (
                <div className="h-1.5 w-full rounded-full bg-[#DCE9F8] dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[#1677FF] transition-all duration-150"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (scanProgress.scannedCount / scanProgress.totalCount) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {isNativeAndroid && nativePermissionDenied && !isScanningGallery && (
          <div className="max-w-7xl mx-auto px-4 md:px-8 pt-3">
            <div className="frost-card rounded-2xl px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#101828] dark:text-white">
                  需要开启相册权限
                </p>
                <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
                  授权后即可自动读取本机照片、视频与相簿，无需手动导入
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void handleScanNativeGallery();
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#1677FF] theme-primary-btn text-white text-xs font-semibold shrink-0"
              >
                立即授权
              </button>
            </div>
          </div>
        )}

        {trashOpen ? (
          <TrashBinView
            trashedPhotos={trashedPhotos}
            stats={stats}
            isNativeAndroid={isNativeAndroid}
            onBack={() => setTrashOpen(false)}
            onRestore={handleRestore}
            onEmptyTrash={handleEmptyTrash}
            onInspect={(photo) => handleOpenLightbox(photo, trashedPhotos)}
            onResetDemo={handleResetDemo}
          />
        ) : activeTab === 'organize' ? (
          swipeDeckFilter ? (
            <SwipeDeckView
              deckPhotos={deckPhotos}
              filter={swipeDeckFilter}
              filterTitle={deckTitle}
              stats={stats}
              preferences={preferences}
              savedPhotoId={lastViewedMap[currentDeckScopeKey]}
              onRecordLastViewed={handleRecordLastViewed}
              canUndo={library.history.length > 0}
              availableAlbums={availableAlbumNames}
              folderKeptFallback={folderKeptFallback}
              nextTarget={nextUnfinishedTarget}
              onContinueNext={handleOpenSwipeDeck}
              onBackToHome={() => setSwipeDeckFilter(null)}
              onDecision={handleSwipeDecision}
              onToggleFavorite={handleToggleFavorite}
              onBatchKeep={handleBatchKeep}
              onBatchTrash={handleBatchTrash}
              onMoveToAlbum={handleMoveToAlbum}
              onUndo={handleUndo}
              onInspect={(photo) => handleOpenLightbox(photo)}
              onGoToTrash={() => setTrashOpen(true)}
            />
          ) : (
            <OrganizeHomeView
              subMode={organizeSubMode}
              organizeFilter={organizeFilter}
              sortDirection={sortDirection}
              yearMonthGroups={yearMonthGroups}
              albums={albums}
              onThisDayPhotos={onThisDayPhotos}
              filteredTotalCount={filteredOrganizeItems.length}
              filteredReviewedCount={filteredReviewedCount}
              stats={stats}
              onChangeSubMode={setOrganizeSubMode}
              onChangeOrganizeFilter={setOrganizeFilter}
              onToggleSortDirection={() =>
                setSortDirection((d) => (d === 'desc' ? 'asc' : 'desc'))
              }
              onOpenSwipeDeck={handleOpenSwipeDeck}
              onOpenTrash={() => setTrashOpen(true)}
            />
          )
        ) : activeTab === 'smart' ? (
          <SmartCleanView
            detailCategory={smartDetailCategory}
            onOpenCategory={setSmartDetailCategory}
            onBackToHub={() => setSmartDetailCategory(null)}
            healthReport={smartHealthReport}
            similarClusters={similarClusters}
            shortClipVideos={shortClipVideos}
            blurryPhotos={blurryPhotos}
            screenshotPhotos={screenshotPhotos}
            largePhotos={largePhotos}
            showGridFileSize={preferences.gridShowFileSize === 'all'}
            similaritySensitivity={similaritySensitivity}
            onChangeSimilaritySensitivity={handleChangeSimilaritySensitivity}
            visualAnalysisProgress={visualAnalysisProgress}
            onReanalyze={() => {
              void startVisualAnalysis(true);
            }}
            onBatchTrash={handleBatchTrash}
            onInspect={handleOpenLightbox}
          />
        ) : activeTab === 'compress' ? (
          <CompressView
            photos={library.photos}
            storageBreakdown={storageBreakdown}
            stats={stats}
            defaultPreset={preferences.defaultCompressionPreset}
            showGridFileSize={preferences.gridShowFileSize !== 'off'}
            onSetDefaultPreset={handleChangeDefaultPreset}
            onApplyCompression={(results, mode) => {
              void handleApplyCompression(results, mode);
            }}
            onToggleFavorite={handleToggleFavorite}
            onBatchTrash={handleBatchTrash}
            onOpenTrash={() => setTrashOpen(true)}
          />
        ) : (
          <SettingsView
            preferences={preferences}
            stats={stats}
            isNativeAndroid={isNativeAndroid}
            localVersion={localVersion}
            updateSource={updateSource}
            isCheckingUpdate={isCheckingUpdate}
            lastCheckedLabel={lastCheckedLabel}
            onChangeTheme={handleChangeTheme}
            onChangeDefaultPreset={handleChangeDefaultPreset}
            onUpdatePreferences={handleUpdatePreferences}
            onUpdateSourceChange={handleUpdateSourceChange}
            onCheckUpdates={() => {
              void handleCheckForUpdates({ silent: false });
            }}
            onRollbackOta={() => {
              void handleRollbackOta();
            }}
            onScanNativeGallery={() => {
              void handleScanNativeGallery();
            }}
            onOpenTrash={() => setTrashOpen(true)}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>

      {!isImmersiveSubView && (
        <MobileBottomBar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
        />
      )}

      <PhotoLightbox
        photo={inspectedPhoto}
        photos={inspectedPhotoList}
        bestPhotoIds={inspectedBestPhotoIds}
        swipeDeleteHaptics={preferences.swipeDeleteHaptics}
        onSelectPhoto={(photoId) =>
          setInspectedContext((prev) =>
            prev ? { ...prev, photoId } : { photoId, listIds: [photoId] },
          )
        }
        onClose={() => setInspectedContext(null)}
        onTrash={(photoId) => handleSwipeDecision(photoId, 'trash')}
        onRestore={(photoId) => handleRestore([photoId])}
        onToggleFavorite={handleToggleFavorite}
      />

      {pendingUpdate && (
        <UpdatePromptModal
          decision={pendingUpdate}
          isNativeAndroid={isNativeAndroid}
          isApplying={isApplyingUpdate}
          progress={updateProgress}
          errorMessage={updateError}
          onApply={() => {
            void handleApplyPendingUpdate();
          }}
          onClose={() => {
            setPendingUpdate(null);
            setUpdateError(null);
            setUpdateProgress(null);
          }}
        />
      )}

      {/* Offline Notice */}
      {!isOnline && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 left-4 z-50 px-3.5 py-2 rounded-full bg-[#B45309] text-white text-xs font-semibold shadow-lg"
        >
          离线模式 · 正在使用本地缓存
        </div>
      )}

      {/* Action Toast with Quick Undo */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-2xl bg-[#101828]/95 dark:bg-[#F0F6FC]/95 text-white dark:text-[#0D1117] text-xs md:text-sm font-medium shadow-xl flex items-center justify-center gap-3 whitespace-normal break-words text-center backdrop-blur-md ${
            isImmersiveSubView ? 'top-16' : 'bottom-20 md:bottom-6'
          }`}
        >
          <span className="leading-snug">{toast.message}</span>
          {toast.canUndo && library.history.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="text-[#7CC4FF] dark:text-[#1677FF] hover:underline font-semibold shrink-0"
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  );
}
