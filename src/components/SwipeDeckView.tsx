import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Check,
  Expand,
  FolderPlus,
  Heart,
  Play,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { CleanupStats, DeckFilter, PhotoItem } from '../types/photo';
import { formatBytes, formatDuration, formatShortDate } from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface SwipeDeckViewProps {
  deckPhotos: PhotoItem[];
  filter: DeckFilter;
  filterTitle: string;
  stats: CleanupStats;
  canUndo: boolean;
  availableAlbums: string[];
  folderKeptFallback?: { count: number; bytes: number };
  nextTarget?: { label: string; filter: DeckFilter } | null;
  onContinueNext?: (filter: DeckFilter) => void;
  onBackToHome: () => void;
  onDecision: (photoId: string, decision: 'trash' | 'keep' | 'favorite') => void;
  onMoveToAlbum: (photoId: string, album: string) => void;
  onUndo: () => void;
  onInspect: (photo: PhotoItem) => void;
  onGoToTrash: () => void;
}

const SWIPE_UP_THRESHOLD = -85;
const SWIPE_HORIZONTAL_THRESHOLD = 90;
const SWIPE_DOWN_THRESHOLD = 95;

export function SwipeDeckView({
  deckPhotos,
  filter,
  filterTitle,
  stats,
  canUndo,
  availableAlbums,
  folderKeptFallback,
  nextTarget,
  onContinueNext,
  onBackToHome,
  onDecision,
  onMoveToAlbum,
  onUndo,
  onInspect,
  onGoToTrash,
}: SwipeDeckViewProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [exitAnim, setExitAnim] = useState<'trash' | 'keep' | 'favorite' | null>(
    null,
  );
  const [sessionStats, setSessionStats] = useState({
    keptCount: 0,
    keptBytes: 0,
    trashedCount: 0,
    trashedBytes: 0,
  });
  const pointerStartRef = useRef<{ x: number; y: number; id: number } | null>(
    null,
  );
  const exitTimerRef = useRef<number | null>(null);

  const safeIndex =
    deckPhotos.length === 0 ? 0 : Math.min(activeIndex, deckPhotos.length - 1);
  const currentPhoto = deckPhotos[safeIndex] ?? null;
  const nextPhoto = deckPhotos[safeIndex + 1] ?? null;

  useEffect(() => {
    setActiveIndex(0);
    setDragOffset({ x: 0, y: 0 });
    setExitAnim(null);
    setSessionStats({
      keptCount: 0,
      keptBytes: 0,
      trashedCount: 0,
      trashedBytes: 0,
    });
  }, [filter.mode, filter.value, filter.organizeFilter]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) window.clearTimeout(exitTimerRef.current);
    };
  }, []);

  const triggerDecision = (decision: 'trash' | 'keep' | 'favorite') => {
    if (!currentPhoto || exitAnim) return;
    const decidedPhoto = currentPhoto;
    setExitAnim(decision);
    exitTimerRef.current = window.setTimeout(() => {
      setSessionStats((prev) =>
        decision === 'trash'
          ? {
              ...prev,
              trashedCount: prev.trashedCount + 1,
              trashedBytes: prev.trashedBytes + decidedPhoto.sizeBytes,
            }
          : {
              ...prev,
              keptCount: prev.keptCount + 1,
              keptBytes: prev.keptBytes + decidedPhoto.sizeBytes,
            },
      );
      onDecision(decidedPhoto.id, decision);
      setDragOffset({ x: 0, y: 0 });
      setExitAnim(null);
      if (filter.includeReviewed || filter.mode === 'favorites' || filter.mode === 'onThisDay') {
        setActiveIndex((prev) =>
          prev + 1 < deckPhotos.length ? prev + 1 : 0,
        );
      }
    }, 170);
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

      if (e.key === 'ArrowUp' || e.key === 'Backspace') {
        e.preventDefault();
        triggerDecision('trash');
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        triggerDecision('keep');
      } else if (e.key === 'ArrowDown' || e.key.toLowerCase() === 's') {
        e.preventDefault();
        triggerDecision('favorite');
      } else if (e.key.toLowerCase() === 'z' && canUndo) {
        e.preventDefault();
        onUndo();
      } else if (e.key === 'ArrowLeft' && safeIndex > 0) {
        e.preventDefault();
        setActiveIndex((idx) => Math.max(0, idx - 1));
      } else if (e.key === 'Escape') {
        onBackToHome();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (exitAnim || !currentPhoto) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !pointerStartRef.current) return;
    setDragOffset({
      x: e.clientX - pointerStartRef.current.x,
      y: e.clientY - pointerStartRef.current.y,
    });
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !pointerStartRef.current) return;
    if (e.currentTarget.hasPointerCapture(pointerStartRef.current.id)) {
      e.currentTarget.releasePointerCapture(pointerStartRef.current.id);
    }
    const dx = dragOffset.x;
    const dy = dragOffset.y;
    setIsDragging(false);
    pointerStartRef.current = null;

    if (dy <= SWIPE_UP_THRESHOLD && Math.abs(dy) > Math.abs(dx) * 0.8) {
      triggerDecision('trash');
      return;
    }
    if (dy >= SWIPE_DOWN_THRESHOLD && dy > Math.abs(dx) * 0.9) {
      triggerDecision('favorite');
      return;
    }
    if (Math.abs(dx) >= SWIPE_HORIZONTAL_THRESHOLD) {
      triggerDecision('keep');
      return;
    }

    setDragOffset({ x: 0, y: 0 });
  };

  const swipeIntent = useMemo<'trash' | 'keep' | 'favorite' | null>(() => {
    if (exitAnim) return exitAnim;
    if (!isDragging) return null;
    if (dragOffset.y < -36 && Math.abs(dragOffset.y) > Math.abs(dragOffset.x)) {
      return 'trash';
    }
    if (dragOffset.y > 42 && dragOffset.y > Math.abs(dragOffset.x)) {
      return 'favorite';
    }
    if (Math.abs(dragOffset.x) > 40) {
      return 'keep';
    }
    return null;
  }, [dragOffset.x, dragOffset.y, exitAnim, isDragging]);

  const cardTransform = useMemo(() => {
    if (exitAnim === 'trash') return 'translate3d(0px, -420px, 0) scale(0.92)';
    if (exitAnim === 'keep') return 'translate3d(420px, -12px, 0) rotate(12deg)';
    if (exitAnim === 'favorite') return 'translate3d(0px, 320px, 0) scale(0.94)';
    const rotateDeg = Math.max(-14, Math.min(14, dragOffset.x * 0.045));
    return `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${rotateDeg}deg)`;
  }, [dragOffset.x, dragOffset.y, exitAnim]);

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 pt-3 md:pt-6 pb-24 md:pb-10">
      {/* Sub-Header: Back to Organize Home + Scope Title + Trash Pill */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <button
          type="button"
          onClick={onBackToHome}
          className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white hover:border-[#1677FF]/50 transition-all"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>返回整理</span>
        </button>

        <div className="text-center min-w-0">
          <p className="text-sm md:text-base font-bold text-[#101828] dark:text-white truncate">
            {filterTitle}
          </p>
          {currentPhoto && (
            <p className="text-xs font-mono-num text-[#526071] dark:text-[#9AA6B2]">
              {safeIndex + 1} / {deckPhotos.length}
            </p>
          )}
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

      {/* Main workspace (or centered Organize Complete screen when deck is finished) */}
      {!currentPhoto ? (
        <section
          data-testid="organize-complete-screen"
          aria-label="整理完成"
          className="max-w-md mx-auto min-h-[68vh] py-6 md:py-10 flex flex-col items-center justify-between gap-8"
        >
          <div className="w-full flex flex-col items-center gap-6 my-auto">
            {/* Teal-Green Gradient Circle Checkmark */}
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

            {/* Floating White Summary Card */}
            <div className="w-full frost-card rounded-[28px] p-7 text-center space-y-2.5 shadow-sm">
              <div className="w-10 h-10 rounded-full bg-[#DCFCE7] dark:bg-[#16A34A]/20 text-[#22C55E] flex items-center justify-center mx-auto">
                <Check className="w-5 h-5" strokeWidth={2.8} aria-hidden="true" />
              </div>
              <p
                data-testid="complete-kept-count"
                className="text-sm text-[#667085] dark:text-[#9AA6B2]"
              >
                已保留{' '}
                <span className="font-mono-num font-semibold">
                  {sessionStats.keptCount > 0
                    ? sessionStats.keptCount
                    : folderKeptFallback?.count ?? 0}
                </span>
              </p>
              <p
                data-testid="complete-kept-bytes"
                className="text-3xl font-bold font-mono-num text-[#101828] dark:text-white"
              >
                {formatBytes(
                  sessionStats.keptCount > 0
                    ? sessionStats.keptBytes
                    : folderKeptFallback?.bytes ?? 0,
                )}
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

          {/* Bottom Full-Width Floating Pill CTA (Matches Screenshot 2) */}
          <div className="w-full space-y-2.5">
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
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px] gap-6 lg:gap-8 items-start">
        <section aria-label="照片滑卡整理区" className="flex flex-col items-center">
            <div className="w-full max-w-[440px] lg:max-w-[465px] mx-auto flex flex-col gap-3">
              {/* Quiet metadata line */}
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <h1 className="text-base font-bold text-[#101828] dark:text-white truncate">
                    {currentPhoto.title}
                  </h1>
                  <p className="text-xs text-[#526071] dark:text-[#9AA6B2] flex items-center gap-1.5 mt-0.5 truncate">
                    <span className="font-mono-num">
                      {formatShortDate(currentPhoto.takenAt)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num font-semibold text-[#101828] dark:text-[#E2E8F0]">
                      {formatBytes(currentPhoto.sizeBytes)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{currentPhoto.album}</span>
                  </p>
                </div>

                {currentPhoto.mediaType === 'video' && (
                  <span className="text-xs font-mono-num font-semibold text-[#1677FF] shrink-0">
                    视频 {formatDuration(currentPhoto.durationSec)}
                  </span>
                )}
              </div>

              {/* Card Stack */}
              <div className="relative w-full aspect-[3/4] max-h-[415px] sm:max-h-[455px] lg:max-h-[465px] select-none touch-none">
                {nextPhoto && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 rounded-[28px] overflow-hidden bg-[#DCE6F2] dark:bg-[#1C232D] scale-[0.95] translate-y-3 opacity-75 pointer-events-none"
                  >
                    <PhotoMedia photo={nextPhoto} />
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
                    opacity: exitAnim ? 0 : 1,
                    transition: isDragging
                      ? 'none'
                      : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1), opacity 170ms ease-out',
                  }}
                  className="absolute inset-0 rounded-[28px] overflow-hidden bg-[#101828] shadow-[0_16px_38px_rgba(16,24,40,0.16)] border border-white/60 dark:border-white/10 cursor-grab active:cursor-grabbing"
                >
                  <PhotoMedia photo={currentPhoto} priority />

                  {currentPhoto.mediaType === 'video' && (
                    <div
                      aria-hidden="true"
                      className="absolute top-3.5 left-3.5 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-xs text-white text-xs font-mono-num inline-flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{formatDuration(currentPhoto.durationSec)}</span>
                    </div>
                  )}

                  <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

                  <div className="absolute inset-x-4 bottom-3.5 flex items-end justify-between gap-3">
                    <div className="text-white/95 text-xs space-y-0.5 pointer-events-none">
                      <p className="font-medium">上滑移入回收站 · 左右滑动保留</p>
                      <p className="text-white/75 font-mono-num">
                        {currentPhoto.width} × {currentPhoto.height} · 清晰度{' '}
                        {currentPhoto.sharpnessScore}
                        {currentPhoto.isBlurry ? '（偏模糊）' : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onInspect(currentPhoto)}
                      aria-label={`放大查看 ${currentPhoto.title}`}
                      className="min-w-[44px] min-h-[44px] rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-xs text-white flex items-center justify-center transition-colors shrink-0"
                    >
                      <Expand className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  {swipeIntent && (
                    <div
                      className={`absolute inset-0 flex items-center justify-center pointer-events-none ${
                        swipeIntent === 'trash'
                          ? 'bg-[#E53945]/35'
                          : swipeIntent === 'favorite'
                            ? 'bg-[#1677FF]/30'
                            : 'bg-[#16A34A]/30'
                      }`}
                    >
                      <div
                        className={`px-5 py-3 rounded-2xl shadow-lg flex items-center gap-2 text-white font-semibold text-base ${
                          swipeIntent === 'trash'
                            ? 'bg-[#E53945]'
                            : swipeIntent === 'favorite'
                              ? 'bg-[#1677FF]'
                              : 'bg-[#16A34A]'
                        }`}
                      >
                        {swipeIntent === 'trash' && (
                          <>
                            <ArrowUp className="w-5 h-5" aria-hidden="true" />
                            <span>移入回收站 · 省 {formatBytes(currentPhoto.sizeBytes)}</span>
                          </>
                        )}
                        {swipeIntent === 'keep' && (
                          <>
                            <Check className="w-5 h-5" aria-hidden="true" />
                            <span>保留并下一张</span>
                          </>
                        )}
                        {swipeIntent === 'favorite' && (
                          <>
                            <Heart className="w-5 h-5" fill="currentColor" aria-hidden="true" />
                            <span>加入收藏</span>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Quick One-Tap Album Categorize Strip */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                <span className="inline-flex items-center gap-1 text-[11px] text-[#526071] dark:text-[#9AA6B2] shrink-0 mr-1">
                  <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  归类：
                </span>
                {availableAlbums.map((albumName) => (
                  <button
                    key={albumName}
                    type="button"
                    onClick={() => onMoveToAlbum(currentPhoto.id, albumName)}
                    className={`min-h-[32px] px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      currentPhoto.album === albumName
                        ? 'bg-[#1677FF]/15 text-[#1677FF] font-semibold'
                        : 'bg-white/80 dark:bg-white/8 text-[#344054] dark:text-[#C9D1D9] border border-[#DCE6F2] dark:border-white/10 hover:border-[#1677FF]'
                    }`}
                  >
                    {albumName}
                  </button>
                ))}
              </div>

              {/* Thumb-Zone 4 Action Buttons */}
              <div className="grid grid-cols-4 gap-2.5">
                <button
                  type="button"
                  data-testid="swipe-undo-btn"
                  disabled={!canUndo}
                  onClick={onUndo}
                  aria-label="撤销上一步"
                  className="frost-card min-h-[54px] rounded-2xl disabled:opacity-40 disabled:cursor-not-allowed text-[#344054] dark:text-[#E2E8F0] flex flex-col items-center justify-center gap-0.5 transition-all active:scale-[0.97]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span className="text-xs font-medium whitespace-nowrap">撤销</span>
                </button>

                <button
                  type="button"
                  data-testid="swipe-trash-btn"
                  onClick={() => triggerDecision('trash')}
                  aria-label="移入回收站"
                  className="min-h-[54px] rounded-2xl bg-[#E53945] hover:bg-[#CC2B36] text-white flex flex-col items-center justify-center gap-0.5 shadow-sm transition-all active:scale-[0.97]"
                >
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  <span className="text-xs font-semibold whitespace-nowrap">移入回收站</span>
                </button>

                <button
                  type="button"
                  data-testid="swipe-favorite-btn"
                  onClick={() => triggerDecision('favorite')}
                  aria-label="收藏并保留"
                  className="frost-card min-h-[54px] rounded-2xl text-[#1677FF] flex flex-col items-center justify-center gap-0.5 transition-all active:scale-[0.97]"
                >
                  <Heart
                    className="w-4 h-4"
                    fill={currentPhoto.favorite ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium whitespace-nowrap">收藏</span>
                </button>

                <button
                  type="button"
                  data-testid="swipe-keep-btn"
                  onClick={() => triggerDecision('keep')}
                  aria-label="保留照片"
                  className="min-h-[54px] rounded-2xl bg-[#16A34A] hover:bg-[#128A3E] text-white flex flex-col items-center justify-center gap-0.5 shadow-sm transition-all active:scale-[0.97]"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span className="text-xs font-semibold whitespace-nowrap">保留</span>
                </button>
              </div>

              {/* Filmstrip Scrubber */}
              <div
                aria-label="照片胶片预览条"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 px-0.5"
              >
                {deckPhotos.map((item, idx) => {
                  const isCurrent = idx === safeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      aria-label={`跳转到第 ${idx + 1} 项：${item.title}`}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={`relative shrink-0 w-11 h-14 rounded-lg overflow-hidden transition-all ${
                        isCurrent
                          ? 'ring-2 ring-[#1677FF] ring-offset-2 dark:ring-offset-[#0D1117] scale-105'
                          : 'opacity-65 hover:opacity-100'
                      }`}
                    >
                      <PhotoMedia photo={item} thumbnail />
                    </button>
                  );
                })}
              </div>
            </div>
        </section>

        {/* Right Desktop Inspector */}
        <aside
          aria-label="当前照片详情与快捷提示"
          className="hidden lg:block space-y-4 sticky top-24"
        >
          {currentPhoto && (
            <div className="frost-card rounded-[24px] p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#101828] dark:text-white">
                媒体信息
              </h2>
              <dl className="space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">文件名</dt>
                  <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num truncate max-w-[190px]">
                    {currentPhoto.fileName}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">体积与分辨率</dt>
                  <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                    {formatBytes(currentPhoto.sizeBytes)} · {currentPhoto.width}×{currentPhoto.height}
                  </dd>
                </div>
                {currentPhoto.mediaType === 'video' && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#667085] dark:text-[#9AA6B2]">视频参数</dt>
                    <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                      {formatDuration(currentPhoto.durationSec)} · {currentPhoto.fps ?? 30} fps
                    </dd>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">拍摄地点</dt>
                  <dd className="text-[#101828] dark:text-[#F0F6FC] truncate max-w-[190px]">
                    {currentPhoto.location}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">清晰度评分</dt>
                  <dd
                    className={`font-mono-num font-semibold ${
                      currentPhoto.isBlurry ? 'text-[#E53945]' : 'text-[#16A34A]'
                    }`}
                  >
                    {currentPhoto.sharpnessScore} / 100
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <div className="frost-card rounded-[24px] p-5 space-y-2.5 text-xs text-[#526071] dark:text-[#9AA6B2]">
            <h2 className="text-sm font-bold text-[#101828] dark:text-white">
              键盘手势快捷操作
            </h2>
            <div className="flex justify-between">
              <span>移入回收站</span>
              <span className="font-mono-num text-[#101828] dark:text-white">↑ / Backspace</span>
            </div>
            <div className="flex justify-between">
              <span>保留并下一张</span>
              <span className="font-mono-num text-[#101828] dark:text-white">→</span>
            </div>
            <div className="flex justify-between">
              <span>收藏当前项</span>
              <span className="font-mono-num text-[#101828] dark:text-white">↓ / S</span>
            </div>
            <div className="flex justify-between">
              <span>撤销上一步</span>
              <span className="font-mono-num text-[#101828] dark:text-white">Z</span>
            </div>
          </div>
        </aside>
      </div>
      )}
    </div>
  );
}
