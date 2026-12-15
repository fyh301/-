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
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  isAndroidNativeRuntime,
  moveNativeMediaToSystemTrash,
  requestAndScanNativeGallery,
} from './native/androidAlbumBridge';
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
import { analyzeLocalFiles } from './utils/localImport';
import {
  applyCompressionResults,
  applySwipeDecision,
  batchMoveToTrash,
  computeCleanupStats,
  computeSmartHealthReport,
  computeStorageBreakdown,
  DEFAULT_ORGANIZE_FILTER,
  emptyTrashPermanently,
  filterOrganizePhotos,
  formatBytes,
  getBlurryPhotos,
  getDeckPhotos,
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
const PREFS_KEY = 'eternal_album_prefs_v2';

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
};

function createInitialState(): PhotoLibraryState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PhotoLibraryState;
      if (parsed && Array.isArray(parsed.photos) && parsed.photos.length > 0) {
        // Filter out stale blob URLs from previous browser sessions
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
    // Fallback to clean seed state if localStorage is unavailable or malformed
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

  const [smartCategory, setSmartCategory] = useState<SmartCategory>('similar');
  const [inspectedPhotoId, setInspectedPhotoId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const isOnline = useOnlineStatus();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Persist library state (excluding ephemeral blob URLs)
  useEffect(() => {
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
  }, [library]);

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
    () => computeStorageBreakdown(library.photos),
    [library.photos],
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

  const availableAlbumNames = useMemo(() => {
    const base = new Set<string>(['雪山旅行', '日常美食', '猫咪日记', '城市街拍', '家庭影集']);
    for (const p of library.photos) {
      if (p.album) base.add(p.album);
    }
    return Array.from(base);
  }, [library.photos]);

  const deckPhotos = useMemo(
    () =>
      swipeDeckFilter ? getDeckPhotos(library.photos, swipeDeckFilter) : [],
    [library.photos, swipeDeckFilter],
  );
  const deckTitle = useMemo(
    () =>
      swipeDeckFilter ? describeDeckFilter(swipeDeckFilter, library.photos) : '',
    [swipeDeckFilter, library.photos],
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
    () => groupSimilarPhotos(library.photos),
    [library.photos],
  );
  const shortClipVideos = useMemo(
    () => getShortClipVideos(library.photos),
    [library.photos],
  );
  const smartHealthReport = useMemo(
    () => computeSmartHealthReport(library.photos),
    [library.photos],
  );
  const blurryPhotos = useMemo(
    () => getBlurryPhotos(library.photos),
    [library.photos],
  );
  const screenshotPhotos = useMemo(
    () => getScreenshotPhotos(library.photos),
    [library.photos],
  );
  const largePhotos = useMemo(
    () => getLargePhotos(library.photos),
    [library.photos],
  );
  const trashedPhotos = useMemo(
    () => getTrashedPhotos(library.photos),
    [library.photos],
  );

  const inspectedPhoto = useMemo(
    () => library.photos.find((p) => p.id === inspectedPhotoId) ?? null,
    [library.photos, inspectedPhotoId],
  );

  const handleSelectTab = useCallback((tab: NavTab) => {
    setTrashOpen(false);
    setActiveTab(tab);
    if (tab !== 'organize') {
      setSwipeDeckFilter(null);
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
      if (decision === 'trash') {
        showToast('已移入待清理回收站', true);
      } else if (decision === 'favorite') {
        showToast('已收藏并保留', true);
      }
    },
    [showToast],
  );

  const handleMoveToAlbum = useCallback(
    (photoId: string, targetAlbum: string) => {
      setLibrary((prev) => movePhotoToAlbum(prev, photoId, targetAlbum));
      showToast(`已一键归类到「${targetAlbum}」`, true);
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
      fileInputRef.current?.click();
      return;
    }
    setIsImporting(true);
    try {
      const result = await requestAndScanNativeGallery();
      if (!result.granted) {
        showToast('未获得系统相册权限，请在系统设置中允许永恒相册访问照片与视频', false);
        return;
      }
      if (result.items.length === 0) {
        showToast('未在系统相册中扫描到照片或视频', false);
        return;
      }
      setLibrary((prev) => ({
        ...prev,
        photos: result.items,
      }));
      showToast(`已自动扫描手机相册，共加载 ${result.items.length} 项媒体`, false);
      setActiveTab('organize');
      setSwipeDeckFilter(null);
    } finally {
      setIsImporting(false);
    }
  }, [showToast]);

  const handleToggleFavorite = useCallback((photoId: string) => {
    setLibrary((prev) => toggleFavoritePhoto(prev, photoId));
  }, []);

  const handleChangeTheme = useCallback((theme: ThemeMode) => {
    setPreferences((prev) => ({ ...prev, theme }));
  }, []);

  const handleChangeDefaultPreset = useCallback((preset: CompressionPreset) => {
    setPreferences((prev) => ({ ...prev, defaultCompressionPreset: preset }));
  }, []);

  const handleResetDemo = useCallback(() => {
    setLibrary(resetAllReviews(SEED_PHOTOS));
    setSwipeDeckFilter(null);
    setTrashOpen(false);
    setActiveTab('organize');
    showToast('已恢复初始样例相册', false);
  }, [showToast]);

  const handleTriggerImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;

      setIsImporting(true);
      try {
        const imported = await analyzeLocalFiles(files);
        if (imported.length === 0) {
          showToast('未检测到可用的本地照片或视频文件', false);
          return;
        }
        setLibrary((prev) => ({
          ...prev,
          photos: [...imported, ...prev.photos],
        }));
        const videoCount = imported.filter((i) => i.mediaType === 'video').length;
        const imageCount = imported.length - videoCount;
        const labelParts: string[] = [];
        if (imageCount > 0) labelParts.push(`${imageCount} 张照片`);
        if (videoCount > 0) labelParts.push(`${videoCount} 个视频`);
        showToast(`已导入 ${labelParts.join('与')}，可立即整理或批量压缩`, false);
        setTrashOpen(false);
        setActiveTab('organize');
        setSwipeDeckFilter(null);
      } finally {
        setIsImporting(false);
        e.target.value = '';
      }
    },
    [showToast],
  );

  return (
    <div className="min-h-screen flex flex-col">
      <TopNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onTriggerImport={handleTriggerImport}
      />

      {/* Hidden local photo & video importer */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        onChange={handleFileChange}
        className="sr-only"
        aria-label="选择本地照片或视频文件"
      />

      <main className="flex-1">
        {isImporting && (
          <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4">
            <div className="frost-card rounded-2xl px-4 py-3 text-sm font-medium text-[#1677FF]">
              正在本地解析导入的照片与视频分辨率、清晰度及体积…
            </div>
          </div>
        )}

        {trashOpen ? (
          <TrashBinView
            trashedPhotos={trashedPhotos}
            stats={stats}
            onBack={() => setTrashOpen(false)}
            onRestore={handleRestore}
            onEmptyTrash={handleEmptyTrash}
            onInspect={(photo) => setInspectedPhotoId(photo.id)}
            onResetDemo={handleResetDemo}
          />
        ) : activeTab === 'organize' ? (
          swipeDeckFilter ? (
            <SwipeDeckView
              deckPhotos={deckPhotos}
              filter={swipeDeckFilter}
              filterTitle={deckTitle}
              stats={stats}
              canUndo={library.history.length > 0}
              availableAlbums={availableAlbumNames}
              folderKeptFallback={folderKeptFallback}
              nextTarget={nextUnfinishedTarget}
              onContinueNext={handleOpenSwipeDeck}
              onBackToHome={() => setSwipeDeckFilter(null)}
              onDecision={handleSwipeDecision}
              onMoveToAlbum={handleMoveToAlbum}
              onUndo={handleUndo}
              onInspect={(photo) => setInspectedPhotoId(photo.id)}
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
              onGoToCompress={() => handleSelectTab('compress')}
            />
          )
        ) : activeTab === 'smart' ? (
          <SmartCleanView
            category={smartCategory}
            onSelectCategory={setSmartCategory}
            healthReport={smartHealthReport}
            similarClusters={similarClusters}
            shortClipVideos={shortClipVideos}
            blurryPhotos={blurryPhotos}
            screenshotPhotos={screenshotPhotos}
            largePhotos={largePhotos}
            trashedCount={stats.trashedCount}
            onBatchTrash={handleBatchTrash}
            onInspect={(photo) => setInspectedPhotoId(photo.id)}
            onOpenTrash={() => setTrashOpen(true)}
          />
        ) : activeTab === 'compress' ? (
          <CompressView
            photos={library.photos}
            storageBreakdown={storageBreakdown}
            stats={stats}
            defaultPreset={preferences.defaultCompressionPreset}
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
            isNativeAndroid={isAndroidNativeRuntime()}
            onChangeTheme={handleChangeTheme}
            onChangeDefaultPreset={handleChangeDefaultPreset}
            onScanNativeGallery={() => {
              void handleScanNativeGallery();
            }}
            onTriggerImport={handleTriggerImport}
            onOpenTrash={() => setTrashOpen(true)}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>

      <MobileBottomBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
      />

      <PhotoLightbox
        photo={inspectedPhoto}
        onClose={() => setInspectedPhotoId(null)}
        onTrash={(photoId) => handleSwipeDecision(photoId, 'trash')}
        onToggleFavorite={handleToggleFavorite}
      />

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
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-full bg-[#101828]/95 dark:bg-[#F0F6FC]/95 text-white dark:text-[#0D1117] text-xs md:text-sm font-medium shadow-xl flex items-center gap-3 whitespace-nowrap backdrop-blur-md"
        >
          <span>{toast.message}</span>
          {toast.canUndo && library.history.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              className="text-[#7CC4FF] dark:text-[#1677FF] hover:underline font-semibold"
            >
              撤销
            </button>
          )}
        </div>
      )}
    </div>
  );
}
