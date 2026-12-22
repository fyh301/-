import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Info,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { triggerLightBubbleHaptic } from '../native/androidAlbumBridge';
import type { PhotoItem } from '../types/photo';
import {
  COMPRESSION_PRESET_META,
  formatBytes,
  formatDuration,
  formatShortDate,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface PhotoLightboxProps {
  photo: PhotoItem | null;
  photos?: PhotoItem[];
  bestPhotoIds?: Set<string>;
  swipeDeleteHaptics?: boolean;
  onSelectPhoto?: (photoId: string) => void;
  onClose: () => void;
  onTrash: (photoId: string) => void;
  onRestore?: (photoId: string) => void;
  onToggleFavorite: (photoId: string) => void;
}

const SWIPE_HORIZONTAL_THRESHOLD = 42;
const SWIPE_UP_THRESHOLD = -46;
const TAP_MAX_DISTANCE = 10;
const FILMSTRIP_HALF_WINDOW = 22;

export function PhotoLightbox({
  photo,
  photos,
  bestPhotoIds,
  swipeDeleteHaptics = true,
  onSelectPhoto,
  onClose,
  onTrash,
  onRestore,
  onToggleFavorite,
}: PhotoLightboxProps) {
  const [chromeHidden, setChromeHidden] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isFlyingOutUp, setIsFlyingOutUp] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);
  const [videoPaused, setVideoPaused] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const flyTimerRef = useRef<number | null>(null);
  const filmstripRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    startTime: number;
    axis: 'h' | 'v' | null;
    moved: boolean;
  } | null>(null);

  const list = useMemo(() => {
    if (photos && photos.length > 0) return photos;
    return photo ? [photo] : [];
  }, [photos, photo]);

  const currentIndex = useMemo(() => {
    if (!photo) return -1;
    const idx = list.findIndex((p) => p.id === photo.id);
    return idx >= 0 ? idx : 0;
  }, [list, photo]);

  const hasList = list.length > 1;
  const hasPrev = hasList && currentIndex > 0;
  const hasNext = hasList && currentIndex < list.length - 1;
  const isBest = Boolean(photo && bestPhotoIds?.has(photo.id));
  const isTrashed = photo?.status === 'trashed';

  useEffect(() => {
    setInfoOpen(false);
    setDragY(0);
    setIsFlyingOutUp(false);
    setVideoPaused(false);
  }, [photo?.id]);

  useEffect(() => {
    return () => {
      if (flyTimerRef.current) {
        window.clearTimeout(flyTimerRef.current);
      }
    };
  }, []);

  // Auto-play video when viewing a video item in lightbox
  useEffect(() => {
    const el = videoRef.current;
    if (!el || photo?.mediaType !== 'video') return;
    el.muted = videoMuted;
    el.currentTime = 0;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setVideoPaused(true);
      });
    }
  }, [photo?.id, photo?.mediaType, videoMuted]);

  // Keep active thumbnail centered in filmstrip
  useEffect(() => {
    if (!hasList || !photo || !filmstripRef.current) return;
    const activeThumb = filmstripRef.current.querySelector<HTMLElement>(
      `[data-thumb-id="${CSS.escape(photo.id)}"]`,
    );
    if (activeThumb) {
      activeThumb.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [hasList, photo]);

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (!onSelectPhoto || nextIdx < 0 || nextIdx >= list.length) return;
      const target = list[nextIdx];
      if (target) {
        onSelectPhoto(target.id);
      }
    },
    [list, onSelectPhoto],
  );

  const goPrev = useCallback(() => {
    if (hasPrev) goToIndex(currentIndex - 1);
  }, [currentIndex, goToIndex, hasPrev]);

  const goNext = useCallback(() => {
    if (hasNext) goToIndex(currentIndex + 1);
  }, [currentIndex, goToIndex, hasNext]);

  const executeTrashWithAdvance = useCallback(() => {
    if (!photo || photo.status === 'trashed' || isFlyingOutUp) return;
    if (swipeDeleteHaptics) {
      triggerLightBubbleHaptic();
    }
    setIsFlyingOutUp(true);
    setDragY(-340);

    if (flyTimerRef.current) {
      window.clearTimeout(flyTimerRef.current);
    }
    const targetPhotoId = photo.id;
    flyTimerRef.current = window.setTimeout(() => {
      onTrash(targetPhotoId);
      setIsFlyingOutUp(false);
      setDragY(0);

      if (!hasList || !onSelectPhoto) {
        onClose();
        return;
      }

      // Advance to the next non-trashed item after currentIndex, or previous non-trashed, or next slot
      let nextIdx = -1;
      for (let i = currentIndex + 1; i < list.length; i += 1) {
        if (list[i].status !== 'trashed') {
          nextIdx = i;
          break;
        }
      }
      if (nextIdx === -1) {
        for (let i = currentIndex - 1; i >= 0; i -= 1) {
          if (list[i].status !== 'trashed') {
            nextIdx = i;
            break;
          }
        }
      }
      if (nextIdx === -1 && currentIndex + 1 < list.length) {
        nextIdx = currentIndex + 1;
      }

      if (nextIdx >= 0 && list[nextIdx] && list[nextIdx].id !== targetPhotoId) {
        onSelectPhoto(list[nextIdx].id);
      }
    }, 165);
  }, [
    currentIndex,
    hasList,
    isFlyingOutUp,
    list,
    onClose,
    onSelectPhoto,
    onTrash,
    photo,
    swipeDeleteHaptics,
  ]);

  useEffect(() => {
    if (!photo) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if ((e.key === 'ArrowUp' || e.key === 'Delete') && photo.status !== 'trashed') {
        e.preventDefault();
        executeTrashWithAdvance();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [executeTrashWithAdvance, goNext, goPrev, onClose, photo]);

  const filmstripSlice = useMemo(() => {
    if (!hasList) return [];
    const start = Math.max(0, currentIndex - FILMSTRIP_HALF_WINDOW);
    const end = Math.min(list.length, currentIndex + FILMSTRIP_HALF_WINDOW + 1);
    return list.slice(start, end);
  }, [currentIndex, hasList, list]);

  if (!photo) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFlyingOutUp) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    pointerRef.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      axis: null,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const ptr = pointerRef.current;
    if (!ptr || ptr.id !== e.pointerId || isFlyingOutUp) return;

    const dx = e.clientX - ptr.startX;
    const dy = e.clientY - ptr.startY;
    if (Math.hypot(dx, dy) > TAP_MAX_DISTANCE) {
      ptr.moved = true;
    }

    if (!ptr.axis && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
      ptr.axis = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    }

    if (ptr.axis === 'v') {
      if (dy < 0 && !isTrashed) {
        setDragY(dy);
      } else {
        setDragY(Math.min(28, dy * 0.18));
      }
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const ptr = pointerRef.current;
    if (!ptr || ptr.id !== e.pointerId) return;
    pointerRef.current = null;

    const dx = e.clientX - ptr.startX;
    const dy = e.clientY - ptr.startY;
    const dt = Math.max(16, performance.now() - ptr.startTime);
    const vx = dx / dt;
    const vy = dy / dt;

    if (!ptr.moved) {
      setDragY(0);
      if (infoOpen) {
        setInfoOpen(false);
      } else {
        setChromeHidden((v) => !v);
      }
      return;
    }

    if (ptr.axis === 'h' && hasList) {
      setDragY(0);
      if (dx <= -SWIPE_HORIZONTAL_THRESHOLD || (dx < -20 && vx < -0.35)) {
        goNext();
      } else if (dx >= SWIPE_HORIZONTAL_THRESHOLD || (dx > 20 && vx > 0.35)) {
        goPrev();
      }
      return;
    }

    if (ptr.axis === 'v') {
      if (!isTrashed && (dy <= SWIPE_UP_THRESHOLD || (dy < -24 && vy < -0.45))) {
        executeTrashWithAdvance();
        return;
      }
      setDragY(0);
      return;
    }

    setDragY(0);
  };

  const togglePlayPause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => undefined);
      setVideoPaused(false);
    } else {
      el.pause();
      setVideoPaused(true);
    }
  };

  const toggleMute = () => {
    const nextMuted = !videoMuted;
    setVideoMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
  };

  const upDragProgress = Math.min(1, Math.max(0, -dragY / 110));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`预览项目：${photo.title}`}
      data-testid="photo-lightbox"
      className="fixed inset-0 z-50 bg-[#0B111A] flex flex-col justify-between select-none overflow-hidden"
    >
      {/* Top Overlay Bar (hides cleanly when user taps image) */}
      <div
        className={`absolute top-0 inset-x-0 z-20 pt-safe px-3.5 pt-3 pb-4 bg-gradient-to-b from-black/75 via-black/40 to-transparent flex items-center justify-between gap-2 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 -translate-y-2 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <button
          type="button"
          data-testid="lightbox-close-btn"
          onClick={onClose}
          aria-label="关闭预览"
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center transition-colors shrink-0"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="min-w-0 flex flex-col items-center gap-1">
          <div className="flex items-center gap-1.5 flex-wrap justify-center">
            {hasList && (
              <span
                data-testid="lightbox-counter"
                className="px-2.5 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-white text-xs font-bold font-mono-num"
              >
                {currentIndex + 1} / {list.length}
              </span>
            )}
            {isBest && (
              <span
                data-testid="lightbox-best-badge"
                className="px-2 py-0.5 rounded-full bg-[#1677FF]/90 text-white text-[11px] font-bold inline-flex items-center gap-0.5 shadow-xs"
              >
                <Sparkles className="w-3 h-3 text-[#FDE047]" aria-hidden="true" />
                <span>最佳</span>
              </span>
            )}
            {photo.mediaType !== 'video' && (
              <span className="px-2 py-0.5 rounded-full bg-white/15 backdrop-blur-md text-white/95 text-[11px] font-mono-num">
                清晰 {photo.sharpnessScore}
              </span>
            )}
            {isTrashed && (
              <span
                data-testid="lightbox-trashed-badge"
                className="px-2 py-0.5 rounded-full bg-[#D93848]/90 text-white text-[11px] font-bold"
              >
                待清理
              </span>
            )}
          </div>
          <div className="px-2.5 py-0.5 rounded-full bg-black/40 backdrop-blur-md text-white/90 text-[11px] font-mono-num truncate max-w-[250px]">
            {formatShortDate(photo.takenAt)} · {formatBytes(photo.sizeBytes)}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setInfoOpen((v) => !v)}
          aria-label="查看媒体详情"
          aria-pressed={infoOpen}
          className={`w-10 h-10 rounded-full backdrop-blur-md flex items-center justify-center transition-colors shrink-0 ${
            infoOpen
              ? 'bg-[#1677FF] text-white'
              : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
        >
          <Info className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Swipe-Up Trash Visual Indicator */}
      {upDragProgress > 0.15 && !isTrashed && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-[#D93848] text-white text-xs font-bold shadow-lg flex items-center gap-1.5 transition-opacity"
          style={{ opacity: Math.min(1, upDragProgress * 1.4) }}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>松手移入回收站</span>
        </div>
      )}

      {/* Full-Screen Media Canvas (Left/Right = Next/Prev, Up = Mark Trash, Tap = Toggle HUD) */}
      <div
        data-testid="lightbox-media-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        className="flex-1 w-full h-full flex items-center justify-center cursor-pointer overflow-hidden touch-none relative"
      >
        {/* Desktop / Quick Prev & Next Arrow Buttons */}
        {hasPrev && !chromeHidden && (
          <button
            type="button"
            data-testid="lightbox-prev-btn"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            aria-label="上一张"
            className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white items-center justify-center transition-colors"
          >
            <ChevronLeft className="w-6 h-6" aria-hidden="true" />
          </button>
        )}
        {hasNext && !chromeHidden && (
          <button
            type="button"
            data-testid="lightbox-next-btn"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            aria-label="下一张"
            className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white items-center justify-center transition-colors"
          >
            <ChevronRight className="w-6 h-6" aria-hidden="true" />
          </button>
        )}

        <div
          className={`w-full h-full flex items-center justify-center relative ${
            isFlyingOutUp
              ? 'transition-all duration-150 ease-out opacity-0'
              : dragY === 0
                ? 'transition-transform duration-150 ease-out'
                : ''
          }`}
          style={{
            transform: `translate3d(0, ${dragY}px, 0) scale(${1 - upDragProgress * 0.08})`,
          }}
        >
          {photo.mediaType === 'video' && photo.videoUrl ? (
            <div className="relative w-full h-full flex items-center justify-center">
              <video
                ref={videoRef}
                key={photo.id}
                src={photo.videoUrl}
                poster={photo.thumbSrc || photo.src}
                autoPlay
                loop
                muted={videoMuted}
                playsInline
                className="w-full h-full max-h-screen object-contain"
              />
              {!chromeHidden && (
                <div className="absolute right-4 bottom-40 z-20 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePlayPause();
                    }}
                    aria-label={videoPaused ? '播放视频' : '暂停视频'}
                    className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white flex items-center justify-center border border-white/15"
                  >
                    {videoPaused ? (
                      <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                    ) : (
                      <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleMute();
                    }}
                    aria-label={videoMuted ? '取消静音' : '静音播放'}
                    className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-md text-white flex items-center justify-center border border-white/15"
                  >
                    {videoMuted ? (
                      <VolumeX className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <PhotoMedia
              photo={photo}
              className="w-full h-full max-h-screen object-contain pointer-events-none"
              priority
              darkSurface
            />
          )}

          {/* Soft Indicator Overlay if user swiped back to a photo already marked trashed */}
          {isTrashed && (
            <div className="pointer-events-none absolute inset-0 bg-white/12 flex items-center justify-center">
              <span className="px-4 py-1.5 rounded-full bg-black/70 text-white text-xs font-semibold backdrop-blur-md border border-white/15">
                已标记待删除 · 可点击下方还原
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Optional Slide-Up Metadata Sheet */}
      {infoOpen && !chromeHidden && (
        <div
          className="absolute bottom-36 left-4 right-4 max-w-md mx-auto z-30 rounded-3xl bg-[#161B22]/95 border border-white/15 backdrop-blur-xl p-5 text-white shadow-2xl space-y-3"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">{photo.title}</h3>
              <p className="text-[11px] text-[#9AA6B2] font-mono-num truncate mt-0.5">
                {photo.fileName}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              aria-label="收起详情"
              className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center text-white/80 hover:text-white shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <dl className="space-y-1.5 text-xs border-t border-white/10 pt-3">
            <div className="flex justify-between gap-2">
              <dt className="text-[#9AA6B2]">文件大小</dt>
              <dd className="font-mono-num font-semibold">
                {formatBytes(photo.sizeBytes)}
                {photo.compressedPreset && photo.originalSizeBytes > photo.sizeBytes && (
                  <span className="ml-1.5 text-[#34D399] font-normal">
                    (原 {formatBytes(photo.originalSizeBytes)})
                  </span>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9AA6B2]">分辨率</dt>
              <dd className="font-mono-num">
                {photo.width} × {photo.height}
              </dd>
            </div>
            {photo.mediaType === 'video' && (
              <div className="flex justify-between gap-2">
                <dt className="text-[#9AA6B2]">视频参数</dt>
                <dd className="font-mono-num">
                  {formatDuration(photo.durationSec)} · {photo.fps ?? 30} fps
                </dd>
              </div>
            )}
            {photo.compressedPreset && (
              <div className="flex justify-between gap-2">
                <dt className="text-[#9AA6B2]">压缩状态</dt>
                <dd className="text-[#34D399]">
                  {COMPRESSION_PRESET_META[photo.compressedPreset].label}
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <dt className="text-[#9AA6B2]">所属相簿</dt>
              <dd>{photo.album}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9AA6B2]">清晰度 / 曝光</dt>
              <dd className="font-mono-num">
                {photo.sharpnessScore} / 100
                {typeof photo.exposureScore === 'number'
                  ? ` · 曝光 ${photo.exposureScore}`
                  : ''}
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Bottom Floating Action Bar + Filmstrip Comparison Strip */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 px-3 pb-4 pb-safe pt-8 bg-gradient-to-t from-black/85 via-black/50 to-transparent flex flex-col items-center gap-2.5 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 translate-y-4 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        {hasList && (
          <p className="text-[11px] text-white/65 tracking-wide">
            左右滑切换对比 · 上滑标记删除
          </p>
        )}

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/15 backdrop-blur-xl border border-white/15">
          {photo.compressedUrl && (
            <a
              href={photo.compressedUrl}
              download={`compressed-${photo.fileName.replace(/\.[^.]+$/, '')}.jpg`}
              aria-label="下载压缩后文件"
              className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-[#34D399] flex items-center justify-center transition-colors"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(photo.id)}
            aria-label={photo.favorite ? '取消收藏' : '加入收藏'}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              photo.favorite
                ? 'bg-[#D93848]/30 text-[#FF6B81]'
                : 'bg-white/15 hover:bg-white/25 text-white'
            }`}
          >
            <Heart
              className="w-5 h-5"
              fill={photo.favorite ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>

          {isTrashed ? (
            onRestore && (
              <button
                type="button"
                data-testid="lightbox-restore-btn"
                onClick={() => onRestore(photo.id)}
                aria-label="还原照片"
                className="h-10 px-3.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>还原</span>
              </button>
            )
          ) : (
            <button
              type="button"
              data-testid="lightbox-trash-btn"
              onClick={executeTrashWithAdvance}
              aria-label="移入回收站"
              className="w-10 h-10 rounded-full bg-[#D93848]/90 hover:bg-[#D93848] text-white flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Comparison Filmstrip (shown when inspecting a list or similar cluster) */}
        {hasList && (
          <div
            ref={filmstripRef}
            data-testid="lightbox-filmstrip"
            className="w-full max-w-xl overflow-x-auto no-scrollbar px-2 py-1"
          >
            <div className="w-max mx-auto flex items-center gap-1.5">
              {filmstripSlice.map((item) => {
                const active = item.id === photo.id;
                const itemBest = Boolean(bestPhotoIds?.has(item.id));
                const itemTrashed = item.status === 'trashed';
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-thumb-id={item.id}
                    onClick={() => onSelectPhoto?.(item.id)}
                    aria-label={`切换到 ${item.title}`}
                    aria-current={active ? 'true' : undefined}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 transition-all ${
                      active
                        ? 'ring-2 ring-[#1677FF] scale-105 z-10'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <PhotoMedia photo={item} thumbnail />
                    {itemTrashed && (
                      <span className="absolute inset-0 bg-white/55 flex items-center justify-center">
                        <Trash2 className="w-4 h-4 text-[#D93848]" aria-hidden="true" />
                      </span>
                    )}
                    {itemBest && !itemTrashed && (
                      <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/75 flex items-center justify-center">
                        <Sparkles className="w-2.5 h-2.5 text-[#FDE047]" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
