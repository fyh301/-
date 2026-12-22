import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  FolderPlus,
  Heart,
  Info,
  LayoutGrid,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { triggerLightBubbleHaptic } from '../native/androidAlbumBridge';
import type {
  AppPreferences,
  CleanupStats,
  DeckFilter,
  PhotoItem,
} from '../types/photo';
import {
  formatBytes,
  formatDuration,
  getDeckScopeKey,
  resolveDeckStartIndex,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface SwipeDeckViewProps {
  deckPhotos: PhotoItem[];
  filter: DeckFilter;
  filterTitle: string;
  stats: CleanupStats;
  preferences: AppPreferences;
  savedPhotoId?: string;
  onRecordLastViewed: (scopeKey: string, photoId: string) => void;
  canUndo: boolean;
  availableAlbums: string[];
  folderKeptFallback?: { count: number; bytes: number };
  nextTarget?: { label: string; filter: DeckFilter } | null;
  onContinueNext?: (filter: DeckFilter) => void;
  onBackToHome: () => void;
  onDecision: (photoId: string, decision: 'trash' | 'keep' | 'favorite') => void;
  onToggleFavorite: (photoId: string) => void;
  onBatchKeep: (photoIds: string[]) => void;
  onBatchTrash: (photoIds: string[]) => void;
  onMoveToAlbum: (photoId: string, album: string) => void;
  onUndo: () => void;
  onInspect: (photo: PhotoItem) => void;
  onGoToTrash: () => void;
}

// Snappy one-thumb swipe thresholds
const SWIPE_UP_THRESHOLD = -46;
const SWIPE_DOWN_THRESHOLD = 48;
const SWIPE_LEFT_THRESHOLD = -46;
const SWIPE_RIGHT_THRESHOLD = 46;
const TAP_MAX_DISTANCE = 10;

function formatFullDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}年${m}月${day}日 ${hh}:${mm}`;
}

function isAnimatedGif(photo: PhotoItem): boolean {
  const name = (photo.fileName || '').toLowerCase();
  const src = (photo.src || '').toLowerCase();
  return name.endsWith('.gif') || src.endsWith('.gif');
}

export function SwipeDeckView({
  deckPhotos,
  filter,
  filterTitle,
  stats,
  preferences,
  savedPhotoId,
  onRecordLastViewed,
  canUndo,
  availableAlbums,
  folderKeptFallback,
  nextTarget,
  onContinueNext,
  onBackToHome,
  onDecision,
  onToggleFavorite,
  onBatchKeep,
  onBatchTrash,
  onMoveToAlbum,
  onUndo,
  onInspect,
  onGoToTrash,
}: SwipeDeckViewProps) {
  const scopeKey = useMemo(() => getDeckScopeKey(filter), [filter]);
  const [activeIndex, setActiveIndex] = useState(() =>
    resolveDeckStartIndex(deckPhotos, preferences.organizeStartPosition, savedPhotoId),
  );
  const [showComplete, setShowComplete] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [visibleGridCount, setVisibleGridCount] = useState(120);
  const [gridSortAsc, setGridSortAsc] = useState(false);
  const [gridSelectMode, setGridSelectMode] = useState(false);
  const [gridSelectedIds, setGridSelectedIds] = useState<Set<string>>(new Set());
  const gridSentinelRef = useRef<HTMLDivElement | null>(null);

  // Only vertical upward drag drives animation (left/right/down have no fly-out or overlay animations)
  const [upDragY, setUpDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDeletingAnim, setIsDeletingAnim] = useState(false);

  // Video playback state (defaults to auto-playing muted when swiping to any video)
  const [videoPlaying, setVideoPlaying] = useState(true);
  const [videoMuted, setVideoMuted] = useState(true);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [chromeHidden, setChromeHidden] = useState(false);
  const [addingAlbum, setAddingAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState('');
  const [livePreviewActive, setLivePreviewActive] = useState(false);
  const [sessionStats, setSessionStats] = useState({
    keptCount: 0,
    keptBytes: 0,
    trashedCount: 0,
    trashedBytes: 0,
  });

  const pointerStartRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const filmstripRef = useRef<HTMLDivElement | null>(null);

  const orderedPhotos = useMemo(
    () => (gridSortAsc ? [...deckPhotos].reverse() : deckPhotos),
    [deckPhotos, gridSortAsc],
  );

  const safeIndex =
    orderedPhotos.length === 0
      ? 0
      : Math.min(activeIndex, orderedPhotos.length - 1);
  const currentPhoto = orderedPhotos[safeIndex] ?? null;
  const nextPhoto = orderedPhotos[safeIndex + 1] ?? null;

  // Reset position cleanly whenever switching to a different folder/filter
  useEffect(() => {
    const startIdx = resolveDeckStartIndex(
      deckPhotos,
      preferences.organizeStartPosition,
      savedPhotoId,
    );
    setActiveIndex(startIdx);
    setShowComplete(deckPhotos.length === 0);
    setShowGrid(false);
    setVisibleGridCount(120);
    setGridSortAsc(false);
    setGridSelectMode(false);
    setGridSelectedIds(new Set());
    setUpDragY(0);
    setIsDeletingAnim(false);
    setChromeHidden(false);
    setAddingAlbum(false);
    setNewAlbumName('');
    setSessionStats({
      keptCount: 0,
      keptBytes: 0,
      trashedCount: 0,
      trashedBytes: 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopeKey, filter.organizeFilter]);

  // Persist last viewed photo ID for "整理起始位置 = 上次浏览位置"
  useEffect(() => {
    if (currentPhoto && !showComplete) {
      onRecordLastViewed(scopeKey, currentPhoto.id);
    }
  }, [currentPhoto, onRecordLastViewed, scopeKey, showComplete]);

  // Auto-play videos muted immediately when swiping onto a video card
  useEffect(() => {
    if (!currentPhoto || currentPhoto.mediaType !== 'video') {
      setVideoPlaying(false);
      return;
    }
    setVideoPlaying(true);
    const el = videoRef.current;
    if (el) {
      el.muted = videoMuted;
      el.currentTime = 0;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Fallback silently if autoplay is blocked
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPhoto?.id, currentPhoto?.mediaType]);

  // Sync mute toggle to live <video>
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = videoMuted;
    }
  }, [videoMuted]);

  // Auto-center active thumbnail inside filmstrip
  useEffect(() => {
    const container = filmstripRef.current;
    if (!container) return;
    const activeThumb = container.querySelector<HTMLElement>('[aria-current="true"]');
    if (activeThumb) {
      activeThumb.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [safeIndex, showGrid]);

  // Live photo autoplay preference behavior ("off" | "full" | "brief")
  useEffect(() => {
    if (!currentPhoto || currentPhoto.mediaType !== 'live') {
      setLivePreviewActive(false);
      return;
    }
    if (preferences.livePhotoAutoplay === 'off') {
      setLivePreviewActive(false);
      return;
    }
    setLivePreviewActive(true);
    if (preferences.livePhotoAutoplay === 'brief') {
      const timer = window.setTimeout(() => setLivePreviewActive(false), 1600);
      return () => window.clearTimeout(timer);
    }
  }, [currentPhoto?.id, currentPhoto?.mediaType, preferences.livePhotoAutoplay]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    };
  }, []);

  // Reset visible grid chunk to cover current photo whenever grid opens
  useEffect(() => {
    if (!showGrid) return;
    setVisibleGridCount((prev) => Math.max(prev, Math.min(orderedPhotos.length, Math.max(120, safeIndex + 60))));
  }, [showGrid, orderedPhotos.length, safeIndex]);

  // Progressive infinite loading in 3-column grid so folders with 2,000+ photos render instantaneously
  useEffect(() => {
    if (!showGrid || visibleGridCount >= orderedPhotos.length) return;
    const sentinel = gridSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleGridCount((prev) => Math.min(orderedPhotos.length, prev + 120));
        }
      },
      { rootMargin: '320px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [showGrid, visibleGridCount, orderedPhotos.length]);

  const toggleVideoPlayback = () => {
    const el = videoRef.current;
    if (el) {
      if (el.paused) {
        void el.play().catch(() => {});
        setVideoPlaying(true);
      } else {
        el.pause();
        setVideoPlaying(false);
      }
    } else {
      setVideoPlaying((prev) => !prev);
    }
  };

  const advanceOrFinish = (currentIdx: number) => {
    if (currentIdx + 1 < orderedPhotos.length) {
      setActiveIndex(currentIdx + 1);
    } else {
      setShowComplete(true);
    }
  };

  // Left swipe / Keep: instant clean switch, NO fly-out or rotation animation
  const triggerKeepAndNext = () => {
    if (!currentPhoto || isDeletingAnim) return;
    const decidedPhoto = currentPhoto;
    const idxSnapshot = safeIndex;
    setUpDragY(0);
    if (decidedPhoto.status !== 'kept') {
      onDecision(decidedPhoto.id, 'keep');
      setSessionStats((prev) => ({
        ...prev,
        keptCount: prev.keptCount + 1,
        keptBytes: prev.keptBytes + decidedPhoto.sizeBytes,
      }));
    }
    advanceOrFinish(idxSnapshot);
  };

  // Up swipe / Delete: keep ONLY the crisp upward exit animation + ultra-light bubble haptic
  const triggerTrashAndNext = () => {
    if (!currentPhoto || isDeletingAnim) return;
    const decidedPhoto = currentPhoto;
    const idxSnapshot = safeIndex;
    if (preferences.swipeDeleteHaptics) {
      triggerLightBubbleHaptic();
    }
    setIsDeletingAnim(true);
    exitTimerRef.current = window.setTimeout(() => {
      if (decidedPhoto.status !== 'trashed') {
        onDecision(decidedPhoto.id, 'trash');
        setSessionStats((prev) => ({
          ...prev,
          trashedCount: prev.trashedCount + 1,
          trashedBytes: prev.trashedBytes + decidedPhoto.sizeBytes,
        }));
      }
      setUpDragY(0);
      setIsDeletingAnim(false);
      advanceOrFinish(idxSnapshot);
    }, 160);
  };

  // Right swipe / Previous: instant clean switch, NO fly-out or rotation animation
  const triggerGoPrevious = () => {
    if (isDeletingAnim || safeIndex <= 0) {
      setUpDragY(0);
      return;
    }
    setUpDragY(0);
    setActiveIndex((idx) => Math.max(0, idx - 1));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }

      if (showGrid) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setShowGrid(false);
          setGridSelectMode(false);
          setGridSelectedIds(new Set());
        }
        return;
      }

      if (showComplete) {
        if (e.key === 'Escape') {
          e.preventDefault();
          onBackToHome();
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'Backspace') {
        e.preventDefault();
        triggerTrashAndNext();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        triggerKeepAndNext();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        triggerGoPrevious();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setShowGrid(true);
      } else if (e.key.toLowerCase() === 'z' && canUndo) {
        e.preventDefault();
        onUndo();
      } else if (e.key === 'Escape') {
        if (chromeHidden) {
          setChromeHidden(false);
        } else {
          onBackToHome();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDeletingAnim || !currentPhoto) return;
    if ((e.target as HTMLElement).closest('button, input, a')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !pointerStartRef.current) return;
    const rawDx = e.clientX - pointerStartRef.current.x;
    const rawDy = e.clientY - pointerStartRef.current.y;
    // Only follow upward vertical drag (for delete animation); keep left/right/down completely still & clean
    if (rawDy < 0 && Math.abs(rawDy) > Math.abs(rawDx) * 0.85) {
      setUpDragY(rawDy);
    } else if (upDragY !== 0) {
      setUpDragY(0);
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !pointerStartRef.current) return;
    if (e.currentTarget.hasPointerCapture(pointerStartRef.current.id)) {
      e.currentTarget.releasePointerCapture(pointerStartRef.current.id);
    }
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    setIsDragging(false);
    pointerStartRef.current = null;

    // Single tap toggles immersive chrome visibility
    if (Math.hypot(dx, dy) < TAP_MAX_DISTANCE) {
      setUpDragY(0);
      setChromeHidden((prev) => !prev);
      return;
    }

    // 1. Up swipe -> Delete (upward fly-out animation + bubble haptic)
    if (dy <= SWIPE_UP_THRESHOLD && Math.abs(dy) > Math.abs(dx) * 0.78) {
      triggerTrashAndNext();
      return;
    }

    // 2. Down swipe -> Open full folder photo grid immediately
    if (dy >= SWIPE_DOWN_THRESHOLD && dy > Math.abs(dx) * 0.82) {
      setUpDragY(0);
      setShowGrid(true);
      return;
    }

    // 3. Left swipe -> Keep + Next photo immediately (no animation)
    if (dx <= SWIPE_LEFT_THRESHOLD && Math.abs(dx) >= Math.abs(dy) * 0.75) {
      triggerKeepAndNext();
      return;
    }

    // 4. Right swipe -> Return to Previous photo immediately (no animation)
    if (dx >= SWIPE_RIGHT_THRESHOLD && Math.abs(dx) >= Math.abs(dy) * 0.75) {
      triggerGoPrevious();
      return;
    }

    setUpDragY(0);
  };

  const cardTransform = useMemo(() => {
    if (isDeletingAnim) return 'translate3d(0px, -420px, 0) scale(0.92)';
    if (upDragY < 0) return `translate3d(0px, ${upDragY}px, 0)`;
    return 'translate3d(0px, 0px, 0)';
  }, [isDeletingAnim, upDragY]);

  const handleSubmitNewAlbum = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newAlbumName.trim();
    if (!trimmed || !currentPhoto) return;
    onMoveToAlbum(currentPhoto.id, trimmed);
    setNewAlbumName('');
    setAddingAlbum(false);
  };

  const totalFolderBytes = useMemo(
    () => orderedPhotos.reduce((sum, p) => sum + p.sizeBytes, 0),
    [orderedPhotos],
  );

  const toggleGridSelect = (photoId: string) => {
    setGridSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
  };

  // ==================== FULL FOLDER 3-COLUMN GRID (Pull-Down Overlay) ====================
  if (showGrid) {
    const selectedList = Array.from(gridSelectedIds);
    const allGridSelected =
      orderedPhotos.length > 0 && selectedList.length === orderedPhotos.length;

    return (
      <div
        data-testid="swipe-folder-grid"
        className="min-h-[100dvh] flex flex-col max-w-4xl mx-auto pt-safe pb-24"
      >
        {/* Top Floating Bar */}
        <div className="sticky top-0 z-30 px-3 md:px-6 pt-3 pb-3 flex items-center justify-between gap-2 backdrop-blur-md bg-[var(--bg-canvas)]/80">
          <button
            type="button"
            data-testid="grid-back-to-swipe-btn"
            onClick={() => {
              setShowGrid(false);
              setGridSelectMode(false);
              setGridSelectedIds(new Set());
            }}
            aria-label="返回滑动整理"
            className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white shadow-xs shrink-0"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="text-center min-w-0 flex-1 px-1">
            <h1 className="text-base md:text-lg font-bold text-[#101828] dark:text-white leading-tight truncate">
              {filterTitle}
            </h1>
            <p className="text-xs font-mono-num text-[#667085] dark:text-[#9AA6B2] mt-0.5">
              {orderedPhotos.length} 个 · {formatBytes(totalFolderBytes)}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="grid-sort-btn"
              onClick={() => setGridSortAsc((v) => !v)}
              aria-label={gridSortAsc ? '切换为时间倒序' : '切换为时间正序'}
              className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white shadow-xs"
            >
              <ArrowUpDown className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onGoToTrash}
              aria-label={`打开回收站，当前 ${stats.trashedCount} 项`}
              className="frost-card min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white shadow-xs"
            >
              <Trash2
                className={`w-4 h-4 ${
                  stats.trashedCount > 0 ? 'text-[#E53945]' : 'text-[#526071] dark:text-[#9AA6B2]'
                }`}
                aria-hidden="true"
              />
              <span className="font-mono-num">{stats.trashedCount}</span>
            </button>
          </div>
        </div>

        {/* 3-Column Square Photo Grid (progressively chunked for 2,000+ item folders) */}
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-1 px-1 md:px-6 flex-1 content-start">
          {orderedPhotos.slice(0, visibleGridCount).map((item, idx) => {
            const isKept = item.status === 'kept';
            const isTrashed = item.status === 'trashed';
            const isSelected = gridSelectedIds.has(item.id);
            const isCurrent = idx === safeIndex && !showComplete;
            const showSizeBadge = preferences.gridShowFileSize === 'all';

            return (
              <button
                key={item.id}
                type="button"
                data-testid={`folder-grid-item-${item.id}`}
                data-status={item.status}
                onClick={() => {
                  if (gridSelectMode) {
                    toggleGridSelect(item.id);
                  } else {
                    setActiveIndex(idx);
                    setShowComplete(false);
                    setShowGrid(false);
                  }
                }}
                aria-label={`${item.title}，${
                  isKept ? '已保留' : isTrashed ? '已删除' : '未整理'
                }`}
                className={`relative aspect-square rounded-[8px] overflow-hidden bg-[#E2E8F0] dark:bg-[#1C232D] text-left focus-visible:outline-2 focus-visible:outline-[#1677FF] ${
                  isSelected
                    ? 'ring-2 ring-[#1677FF]'
                    : isCurrent
                      ? 'ring-2 ring-[#1677FF]/60'
                      : ''
                }`}
              >
                <PhotoMedia photo={item} thumbnail />

                {/* Kept green bottom gradient glow */}
                {isKept && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[44%] bg-gradient-to-t from-[#22C55E]/85 via-[#22C55E]/30 to-transparent pointer-events-none"
                  />
                )}

                {/* Trashed white translucent mask */}
                {isTrashed && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-white/58 dark:bg-white/48 pointer-events-none"
                  />
                )}

                {/* Video top-left icon + top-right duration */}
                {item.mediaType === 'video' && (
                  <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between text-white text-[11px] font-mono-num font-semibold drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] pointer-events-none">
                    <Video className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{formatDuration(item.durationSec)}</span>
                  </div>
                )}

                {/* Optional file size badge when gridShowFileSize === 'all' */}
                {showSizeBadge && (
                  <span
                    data-testid={`grid-filesize-${item.id}`}
                    className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/55 text-white text-[10px] font-mono-num font-semibold pointer-events-none"
                  >
                    {formatBytes(item.sizeBytes)}
                  </span>
                )}

                {/* Batch selection circle */}
                {gridSelectMode && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-[#1677FF] border-white text-white shadow-sm'
                        : 'bg-black/25 border-white/90 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {visibleGridCount < orderedPhotos.length && (
          <div
            ref={gridSentinelRef}
            className="px-4 py-5 flex justify-center"
          >
            <button
              type="button"
              onClick={() =>
                setVisibleGridCount((prev) => Math.min(orderedPhotos.length, prev + 120))
              }
              className="frost-card px-5 py-2 rounded-full text-xs font-semibold text-[#526071] dark:text-[#9AA6B2]"
            >
              继续加载（已显示 {visibleGridCount} / {orderedPhotos.length}）
            </button>
          </div>
        )}

        {/* Bottom Floating "选择" / Batch Actions Pill */}
        <div className="fixed bottom-4 left-3 right-3 z-30 pb-safe flex justify-center pointer-events-none">
          {!gridSelectMode ? (
            <button
              type="button"
              data-testid="grid-select-mode-btn"
              onClick={() => {
                setGridSelectMode(true);
                setGridSelectedIds(new Set());
              }}
              className="pointer-events-auto frost-card min-h-[48px] px-10 rounded-full text-sm font-bold text-[#101828] dark:text-white shadow-[0_10px_30px_rgba(16,24,40,0.16)] active:scale-95 transition-all"
            >
              选择
            </button>
          ) : (
            <div className="pointer-events-auto max-w-md w-full flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  if (allGridSelected) {
                    setGridSelectedIds(new Set());
                  } else {
                    setGridSelectedIds(new Set(orderedPhotos.map((p) => p.id)));
                  }
                }}
                className="frost-card min-h-[44px] px-3.5 rounded-full text-xs font-semibold text-[#101828] dark:text-white shadow-md shrink-0"
              >
                {allGridSelected ? '取消全选' : '全选'}
              </button>

              <div className="frost-card min-h-[44px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold text-[#101828] dark:text-white shadow-md">
                <span className="font-mono-num">已选 {selectedList.length} 项</span>
                <button
                  type="button"
                  onClick={() => {
                    setGridSelectMode(false);
                    setGridSelectedIds(new Set());
                  }}
                  aria-label="退出选择模式"
                  className="w-5 h-5 rounded-full hover:bg-black/10 dark:hover:bg-white/15 inline-flex items-center justify-center"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={selectedList.length === 0}
                  onClick={() => {
                    onBatchKeep(selectedList);
                    setGridSelectedIds(new Set());
                    setGridSelectMode(false);
                  }}
                  aria-label="保留已选照片"
                  className="w-11 h-11 rounded-full bg-[#22C55E] disabled:opacity-40 text-white shadow-md inline-flex items-center justify-center active:scale-95 transition-all"
                >
                  <Check className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={selectedList.length === 0}
                  onClick={() => {
                    if (preferences.swipeDeleteHaptics) {
                      triggerLightBubbleHaptic();
                    }
                    onBatchTrash(selectedList);
                    setGridSelectedIds(new Set());
                    setGridSelectMode(false);
                  }}
                  aria-label="删除已选照片"
                  className="w-11 h-11 rounded-full bg-[#E53945] disabled:opacity-40 text-white shadow-md inline-flex items-center justify-center active:scale-95 transition-all"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== ORGANIZE COMPLETE SUMMARY SCREEN ====================
  if (!currentPhoto || showComplete) {
    const keptInScope = orderedPhotos.filter((p) => p.status === 'kept');
    const keptCountDisplay =
      sessionStats.keptCount > 0
        ? sessionStats.keptCount
        : keptInScope.length > 0
          ? keptInScope.length
          : folderKeptFallback?.count ?? 0;
    const keptBytesDisplay =
      sessionStats.keptCount > 0
        ? sessionStats.keptBytes
        : keptInScope.length > 0
          ? keptInScope.reduce((sum, p) => sum + p.sizeBytes, 0)
          : folderKeptFallback?.bytes ?? 0;

    return (
      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-3 md:pt-6 pb-8 pt-safe">
        <div className="flex items-center justify-between gap-3 mb-4">
          <button
            type="button"
            onClick={onBackToHome}
            aria-label="返回整理"
            className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white hover:border-[#1677FF]/50 transition-all"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <p className="text-sm md:text-base font-bold text-[#101828] dark:text-white truncate">
            {filterTitle}
          </p>

          <button
            type="button"
            onClick={onGoToTrash}
            aria-label={`打开回收站，当前 ${stats.trashedCount} 项`}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white hover:border-[#E53945]/50 transition-all shrink-0"
          >
            <Trash2
              className={`w-4 h-4 ${
                stats.trashedCount > 0 ? 'text-[#E53945]' : 'text-[#526071] dark:text-[#9AA6B2]'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono-num">{stats.trashedCount}</span>
          </button>
        </div>

        <section
          data-testid="organize-complete-screen"
          aria-label="整理完成"
          className="max-w-md mx-auto min-h-[72vh] py-6 md:py-10 flex flex-col items-center justify-between gap-8"
        >
          <div className="w-full flex flex-col items-center gap-6 my-auto">
            <div className="w-28 h-28 rounded-full bg-gradient-to-br from-[#2ED573] via-[#26C6DA] to-[#1FA2FF] flex items-center justify-center shadow-lg">
              <Check className="w-13 h-13 text-white" strokeWidth={2.4} aria-hidden="true" />
            </div>

            <div className="text-center space-y-1">
              <h1 className="text-3xl font-bold tracking-tight text-[#101828] dark:text-white">
                整理完成
              </h1>
              <p className="text-xs text-[#667085] dark:text-[#9AA6B2]">
                {filterTitle}
              </p>
            </div>

            <div className="w-full frost-card rounded-[28px] p-7 text-center space-y-2.5 shadow-sm">
              <div className="w-10 h-10 rounded-full bg-[#DCFCE7] dark:bg-[#16A34A]/20 text-[#22C55E] flex items-center justify-center mx-auto">
                <Check className="w-5 h-5" strokeWidth={2.8} aria-hidden="true" />
              </div>
              <p
                data-testid="complete-kept-count"
                className="text-sm text-[#667085] dark:text-[#9AA6B2]"
              >
                已保留{' '}
                <span className="font-mono-num font-semibold">{keptCountDisplay}</span>
              </p>
              <p
                data-testid="complete-kept-bytes"
                className="text-3xl font-bold font-mono-num text-[#101828] dark:text-white"
              >
                {formatBytes(keptBytesDisplay)}
              </p>

              {sessionStats.trashedCount > 0 && (
                <div className="pt-2 mt-2 border-t border-[#E6ECF2] dark:border-white/10 flex items-center justify-center gap-2 text-xs text-[#667085] dark:text-[#9AA6B2]">
                  <span>
                    本次移入回收站 {sessionStats.trashedCount} 项（
                    {formatBytes(sessionStats.trashedBytes)}）
                  </span>
                  <button
                    type="button"
                    onClick={onGoToTrash}
                    className="text-[#E53945] font-semibold hover:underline"
                  >
                    去清理
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="w-full space-y-2.5">
            {orderedPhotos.length > 0 && (
              <button
                type="button"
                onClick={() => setShowGrid(true)}
                className="w-full min-h-[48px] px-6 py-3 rounded-full border border-[#DCE6F2] dark:border-white/15 text-[#344054] dark:text-[#E2E8F0] text-sm font-semibold transition-all active:scale-[0.98]"
              >
                查看本组全部照片 ({orderedPhotos.length})
              </button>
            )}

            {nextTarget && onContinueNext ? (
              <button
                type="button"
                data-testid="continue-next-month-btn"
                onClick={() => onContinueNext(nextTarget.filter)}
                className="w-full min-h-[54px] px-6 py-3.5 rounded-full frost-card hover:border-[#1677FF]/50 text-[#101828] dark:text-white text-base font-bold shadow-md transition-all active:scale-[0.98]"
              >
                继续整理 {nextTarget.label}
              </button>
            ) : (
              <button
                type="button"
                onClick={onBackToHome}
                className="w-full min-h-[54px] px-6 py-3.5 rounded-full frost-card hover:border-[#1677FF]/50 text-[#101828] dark:text-white text-base font-bold shadow-md transition-all active:scale-[0.98]"
              >
                返回整理首页
              </button>
            )}
          </div>
        </section>
      </div>
    );
  }

  // ==================== MAIN SWIPE DECK STAGE ====================
  const isCurrentKept = currentPhoto.status === 'kept';
  const isCurrentTrashed = currentPhoto.status === 'trashed';
  const isCurrentVideo = currentPhoto.mediaType === 'video';
  const isCurrentGif = isAnimatedGif(currentPhoto);

  return (
    <div className="relative min-h-[100dvh] md:min-h-[calc(100vh-64px)] flex flex-col justify-between max-w-6xl mx-auto px-3 md:px-8 pt-safe pb-safe select-none overflow-x-hidden">
      {/* Top Floating Chrome Bar — hides smoothly on single tap */}
      <div
        data-testid="swipe-top-chrome"
        aria-hidden={chromeHidden}
        className={`relative z-20 flex flex-col gap-1.5 pt-3 pb-1 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 -translate-y-3 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToHome}
            aria-label="返回整理"
            className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white hover:border-[#1677FF]/50 transition-all shrink-0"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <div className="frost-card min-h-[40px] px-4 py-1.5 rounded-full inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold text-[#101828] dark:text-white min-w-0 max-w-[68%]">
            <span className="truncate font-mono-num">
              {formatFullDateTime(currentPhoto.takenAt)}
            </span>
            <span className="text-[#98A2B3]" aria-hidden="true">·</span>
            <span className="font-mono-num shrink-0 text-[#475467] dark:text-[#D0D7DE]">
              {formatBytes(currentPhoto.sizeBytes)}
            </span>
          </div>

          <button
            type="button"
            onClick={onGoToTrash}
            aria-label={`打开回收站，当前 ${stats.trashedCount} 项`}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white hover:border-[#E53945]/50 transition-all shrink-0"
          >
            <Trash2
              className={`w-4 h-4 ${
                stats.trashedCount > 0 ? 'text-[#E53945]' : 'text-[#526071] dark:text-[#9AA6B2]'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono-num">{stats.trashedCount}</span>
          </button>
        </div>

        {/* Status Pill (已保留 green / 已删除 red) */}
        <div className="h-7 flex items-center justify-center">
          {isCurrentKept && (
            <span
              data-testid="swipe-status-pill"
              className="px-3.5 py-1 rounded-full bg-[#22C55E] text-white text-xs font-bold shadow-sm tracking-wide"
            >
              已保留
            </span>
          )}
          {isCurrentTrashed && (
            <span
              data-testid="swipe-status-pill"
              className="px-3.5 py-1 rounded-full bg-[#EF4444] text-white text-xs font-bold shadow-sm tracking-wide"
            >
              已删除
            </span>
          )}
        </div>
      </div>

      {/* Main Media Stage */}
      <div className="flex-1 flex items-center justify-center py-1 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8 lg:items-center">
        <div className="w-full max-w-[460px] mx-auto flex items-center justify-center">
          <div
            className={`relative w-full touch-none transition-all duration-200 ${
              chromeHidden
                ? 'h-[78dvh] md:h-[76vh]'
                : 'h-[52dvh] min-h-[300px] max-h-[500px]'
            }`}
          >
            {/* Under-card preview shown ONLY while dragging up / deleting */}
            {nextPhoto && (upDragY < -8 || isDeletingAnim) && (
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-[20px] overflow-hidden bg-transparent pointer-events-none"
              >
                <PhotoMedia
                  photo={nextPhoto}
                  className="w-full h-full object-contain rounded-[20px]"
                  darkSurface
                />
              </div>
            )}

            <div
              data-testid="active-photo-card"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              style={{
                transform: cardTransform,
                opacity: isDeletingAnim ? 0 : 1,
                transition:
                  isDragging || (!isDeletingAnim && upDragY === 0)
                    ? 'none'
                    : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1), opacity 150ms ease-out',
              }}
              className="absolute inset-0 rounded-[20px] overflow-hidden cursor-grab active:cursor-grabbing flex items-center justify-center bg-transparent"
            >
              {/* Video Auto-Play (muted loop) or Photo / Animated GIF */}
              {isCurrentVideo && currentPhoto.videoUrl ? (
                <video
                  ref={videoRef}
                  key={currentPhoto.id}
                  data-testid="swipe-video-player"
                  src={currentPhoto.videoUrl}
                  poster={currentPhoto.thumbSrc || currentPhoto.src}
                  autoPlay
                  loop
                  muted={videoMuted}
                  playsInline
                  className="w-full h-full object-contain rounded-[20px]"
                />
              ) : (
                <div
                  className={`w-full h-full transition-transform duration-1000 ease-in-out ${
                    livePreviewActive ? 'scale-[1.06]' : 'scale-100'
                  }`}
                >
                  <PhotoMedia
                    photo={currentPhoto}
                    className="w-full h-full object-contain rounded-[20px]"
                    priority
                    darkSurface
                  />
                </div>
              )}

              {/* Subtle white veil when reviewing a trashed item */}
              {isCurrentTrashed && !isDeletingAnim && (
                <div
                  aria-hidden="true"
                  className="absolute inset-0 rounded-[20px] bg-white/15 pointer-events-none"
                />
              )}

              {/* Animated GIF indicator */}
              {isCurrentGif && !chromeHidden && (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xs text-white text-[11px] font-semibold pointer-events-none">
                  GIF · 自动播放
                </span>
              )}

              {/* Live Photo Indicator */}
              {currentPhoto.mediaType === 'live' && !chromeHidden && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLivePreviewActive((v) => !v);
                  }}
                  className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xs text-white text-[11px] font-semibold inline-flex items-center gap-1.5"
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      livePreviewActive ? 'bg-[#FACC15] animate-pulse' : 'bg-white/80'
                    }`}
                  />
                  <span>{livePreviewActive ? '实况播放中' : '实况'}</span>
                </button>
              )}

              {/* Video Controls matching Reference Video (Bottom-Left Play/Pause + Bottom-Right Mute/Unmute) */}
              {isCurrentVideo && !chromeHidden && (
                <>
                  <button
                    type="button"
                    data-testid="swipe-video-play-toggle"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleVideoPlayback();
                    }}
                    aria-label={videoPlaying ? '暂停视频' : '播放视频'}
                    className="absolute bottom-3 left-3 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs text-white flex items-center justify-center transition-colors"
                  >
                    {videoPlaying ? (
                      <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="swipe-video-mute-toggle"
                    onClick={(e) => {
                      e.stopPropagation();
                      setVideoMuted((m) => !m);
                    }}
                    aria-label={videoMuted ? '取消静音' : '静音'}
                    className="absolute bottom-3 right-3 w-9 h-9 rounded-full bg-black/45 hover:bg-black/65 backdrop-blur-xs text-white flex items-center justify-center transition-colors"
                  >
                    {videoMuted ? (
                      <VolumeX className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Side Inspector (hidden in immersive mode) */}
        <aside
          aria-label="当前照片详情与快捷提示"
          className={`hidden lg:block space-y-4 transition-opacity duration-200 ${
            chromeHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          <div className="frost-card rounded-[24px] p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#101828] dark:text-white">
              媒体信息
            </h2>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">文件名</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num truncate max-w-[180px]">
                  {currentPhoto.fileName}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">体积与分辨率</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                  {formatBytes(currentPhoto.sizeBytes)} · {currentPhoto.width}×{currentPhoto.height}
                </dd>
              </div>
              {isCurrentVideo && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">视频参数</dt>
                  <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                    {formatDuration(currentPhoto.durationSec)} · {currentPhoto.fps ?? 30} fps
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">相簿</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] truncate max-w-[180px]">
                  {currentPhoto.album}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">当前状态</dt>
                <dd
                  className={`font-semibold ${
                    isCurrentKept
                      ? 'text-[#16A34A]'
                      : isCurrentTrashed
                        ? 'text-[#E53945]'
                        : 'text-[#526071] dark:text-[#9AA6B2]'
                  }`}
                >
                  {isCurrentKept ? '已保留' : isCurrentTrashed ? '已删除' : '未整理'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="frost-card rounded-[24px] p-5 space-y-2 text-xs text-[#526071] dark:text-[#9AA6B2]">
            <h2 className="text-sm font-bold text-[#101828] dark:text-white">
              原版滑动手势
            </h2>
            <p>左滑 / ←：保留并切下一张</p>
            <p>右滑 / →：返回上一张回看</p>
            <p>上滑 / ↑：删除（移入回收站）</p>
            <p>下滑 / ↓：展开全部图片网格</p>
            <p>轻点画面：隐藏 / 显示菜单</p>
          </div>
        </aside>
      </div>

      {/* Bottom Controls Dock */}
      <div
        data-testid="swipe-bottom-chrome"
        aria-hidden={chromeHidden}
        className={`relative z-20 max-w-[460px] w-full mx-auto pb-3 pt-1 space-y-2.5 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 translate-y-4 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        {/* Row 1: Floating Action Pill Bar */}
        <div className="frost-card rounded-full px-2 py-1.5 flex items-center justify-between gap-1 shadow-sm">
          <button
            type="button"
            data-testid="swipe-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="撤销上一步"
            className="w-11 h-11 rounded-full bg-black/[0.04] dark:bg-white/10 disabled:opacity-35 text-[#344054] dark:text-[#E2E8F0] flex items-center justify-center transition-all active:scale-95"
          >
            <RotateCcw className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onInspect(currentPhoto)}
            aria-label={`查看 ${currentPhoto.title} 详情`}
            className="w-11 h-11 rounded-full bg-black/[0.04] dark:bg-white/10 text-[#344054] dark:text-[#E2E8F0] flex items-center justify-center transition-all active:scale-95"
          >
            <Info className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="swipe-favorite-btn"
            onClick={() => onToggleFavorite(currentPhoto.id)}
            aria-label={currentPhoto.favorite ? '取消收藏' : '加入收藏'}
            aria-pressed={currentPhoto.favorite}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              currentPhoto.favorite
                ? 'bg-[#FFE4EA] dark:bg-[#E53945]/25 text-[#E53945]'
                : 'bg-black/[0.04] dark:bg-white/10 text-[#344054] dark:text-[#E2E8F0]'
            }`}
          >
            <Heart
              className="w-[18px] h-[18px]"
              fill={currentPhoto.favorite ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            data-testid="swipe-trash-btn"
            onClick={triggerTrashAndNext}
            aria-label="移入回收站"
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              isCurrentTrashed
                ? 'bg-[#EF4444] text-white shadow-sm'
                : 'bg-black/[0.04] dark:bg-white/10 text-[#344054] dark:text-[#E2E8F0] hover:bg-[#FFE8EA] hover:text-[#E53945]'
            }`}
          >
            <Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="swipe-keep-btn"
            onClick={triggerKeepAndNext}
            aria-label="保留并下一张"
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 ${
              isCurrentKept
                ? 'bg-[#22C55E] text-white shadow-sm'
                : 'bg-black/[0.04] dark:bg-white/10 text-[#344054] dark:text-[#E2E8F0] hover:bg-[#DCFCE7] hover:text-[#16A34A]'
            }`}
          >
            <Check className="w-[19px] h-[19px]" strokeWidth={2.4} aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="swipe-open-grid-btn"
            onClick={() => setShowGrid(true)}
            aria-label="展开全部图片网格"
            className="w-11 h-11 rounded-full bg-black/[0.04] dark:bg-white/10 text-[#344054] dark:text-[#E2E8F0] flex items-center justify-center transition-all active:scale-95"
          >
            <LayoutGrid className="w-[17px] h-[17px]" aria-hidden="true" />
          </button>
        </div>

        {/* Row 2: Real Device Album Categorize Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {addingAlbum ? (
            <form
              onSubmit={handleSubmitNewAlbum}
              className="inline-flex items-center gap-1.5 frost-card rounded-full pl-3 pr-1.5 py-1 shrink-0"
            >
              <input
                type="text"
                value={newAlbumName}
                onChange={(e) => setNewAlbumName(e.target.value)}
                placeholder="输入新相簿名"
                autoFocus
                className="w-28 bg-transparent text-xs text-[#101828] dark:text-white placeholder:text-[#98A2B3] focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded-full bg-[#1677FF] theme-primary-btn text-white text-[11px] font-semibold"
              >
                确定
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingAlbum(false);
                  setNewAlbumName('');
                }}
                aria-label="取消新建相簿"
                className="w-6 h-6 rounded-full flex items-center justify-center text-[#667085]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAddingAlbum(true)}
              aria-label="新建相簿并归类"
              className="frost-card w-8 h-8 rounded-full inline-flex items-center justify-center text-[#344054] dark:text-[#E2E8F0] hover:border-[#1677FF] shrink-0"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {availableAlbums.length === 0 ? (
            <span className="inline-flex items-center gap-1 text-xs text-[#667085] dark:text-[#9AA6B2] px-2">
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              点击左侧 + 新建相簿归类
            </span>
          ) : (
            availableAlbums.map((albumName) => (
              <button
                key={albumName}
                type="button"
                onClick={() => onMoveToAlbum(currentPhoto.id, albumName)}
                className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  currentPhoto.album === albumName
                    ? 'bg-[#1677FF] theme-primary-btn text-white font-semibold'
                    : 'frost-card text-[#344054] dark:text-[#C9D1D9] hover:border-[#1677FF]'
                }`}
              >
                {albumName}
              </button>
            ))
          )}
        </div>

        {/* Row 3: Filmstrip Thumbnail Scrubber (Green kept badge + White trashed mask) */}
        <div className="space-y-1.5">
          <div
            ref={filmstripRef}
            data-testid="swipe-filmstrip"
            aria-label="照片胶片预览条"
            className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5 px-1"
          >
            {(() => {
              const halfWindow = 60;
              const startIdx =
                orderedPhotos.length > halfWindow * 2 + 20
                  ? Math.max(0, safeIndex - halfWindow)
                  : 0;
              const endIdx =
                orderedPhotos.length > halfWindow * 2 + 20
                  ? Math.min(orderedPhotos.length, safeIndex + halfWindow + 1)
                  : orderedPhotos.length;
              return orderedPhotos.slice(startIdx, endIdx).map((item, offset) => {
                const idx = startIdx + offset;
                const isCurrent = idx === safeIndex;
                const isKept = item.status === 'kept';
                const isTrashed = item.status === 'trashed';
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`filmstrip-thumb-${item.id}`}
                    data-status={item.status}
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`跳转到第 ${idx + 1} 项：${item.title}`}
                    aria-current={isCurrent ? 'true' : undefined}
                  className={`relative shrink-0 w-10 h-12 rounded-[8px] overflow-hidden transition-all ${
                    isCurrent
                      ? 'ring-2 ring-[#1677FF] ring-offset-1 dark:ring-offset-[#0D1117] scale-105 opacity-100'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  <PhotoMedia photo={item} thumbnail />

                  {/* Green bottom indicator for kept items */}
                  {isKept && (
                    <span
                      aria-hidden="true"
                      data-testid={`filmstrip-kept-mark-${item.id}`}
                      className="absolute inset-x-0 bottom-0 h-[46%] bg-gradient-to-t from-[#22C55E] via-[#22C55E]/40 to-transparent pointer-events-none"
                    />
                  )}

                  {/* White translucent mask for trashed/deleted items */}
                  {isTrashed && (
                    <span
                      aria-hidden="true"
                      data-testid={`filmstrip-trashed-mask-${item.id}`}
                      className="absolute inset-0 bg-white/62 dark:bg-white/52 pointer-events-none"
                    />
                  )}
                </button>
                );
              });
            })()}
          </div>

          <div className="flex justify-center">
            <span
              data-testid="swipe-counter-pill"
              className="px-3 py-0.5 rounded-full frost-card text-[11px] font-mono-num font-semibold text-[#526071] dark:text-[#9AA6B2]"
            >
              {safeIndex + 1}/{orderedPhotos.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
