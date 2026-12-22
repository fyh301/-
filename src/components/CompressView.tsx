import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  HardDrive,
  Heart,
  Pause,
  Play,
  SlidersHorizontal,
  Trash2,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  CleanupStats,
  CompressionApplyMode,
  CompressionPreset,
  MediaType,
  PhotoItem,
  StorageBreakdown,
} from '../types/photo';
import { compressImageOnCanvas } from '../utils/localImport';
import {
  COMPRESSION_PRESET_META,
  estimateCompression,
  formatBytes,
  formatDuration,
  formatShortDate,
  getCompressionSizeColorClass,
  groupBySizeTier,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

export interface CompressionResultEntry {
  photoId: string;
  newSizeBytes: number;
  preset: CompressionPreset;
  compressedUrl?: string;
  newWidth?: number;
  newHeight?: number;
}

interface CompressViewProps {
  photos: PhotoItem[];
  storageBreakdown: StorageBreakdown;
  stats: CleanupStats;
  defaultPreset: CompressionPreset;
  showGridFileSize?: boolean;
  onSetDefaultPreset: (preset: CompressionPreset) => void;
  onApplyCompression: (
    results: CompressionResultEntry[],
    mode: CompressionApplyMode,
  ) => void;
  onToggleFavorite: (photoId: string) => void;
  onBatchTrash: (photoIds: string[]) => void;
  onOpenTrash: () => void;
}

type CompressStage = 'hub' | 'list' | 'studio';

const CATEGORY_ORDER: MediaType[] = ['video', 'photo', 'live', 'screenshot'];
const PRESET_LIST: CompressionPreset[] = ['high', 'balanced', 'low'];

export function CompressView({
  photos,
  storageBreakdown,
  stats,
  defaultPreset,
  showGridFileSize = true,
  onSetDefaultPreset,
  onApplyCompression,
  onToggleFavorite,
  onBatchTrash,
  onOpenTrash,
}: CompressViewProps) {
  const [stage, setStage] = useState<CompressStage>('hub');
  const [activeType, setActiveType] = useState<MediaType>('video');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Full-screen single preview inside list stage (Matches User Screenshot 2)
  const [listPreviewId, setListPreviewId] = useState<string | null>(null);
  const [listPreviewPlaying, setListPreviewPlaying] = useState(true);
  const [listPreviewMuted, setListPreviewMuted] = useState(true);
  const [listPreviewProgress, setListPreviewProgress] = useState(28);

  // Studio state (Matches User Screenshots 3 & 4)
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [preset, setPreset] = useState<CompressionPreset>(defaultPreset);
  const [showCompressedPreview, setShowCompressedPreview] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const [playProgress, setPlayProgress] = useState(34);

  // Batch compression execution state
  const [isCompressing, setIsCompressing] = useState(false);
  const [completedMap, setCompletedMap] = useState<
    Record<string, CompressionResultEntry>
  >({});
  const [currentJobIndex, setCurrentJobIndex] = useState(0);
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);
  const cancelRef = useRef(false);

  useEffect(() => {
    setPreset(defaultPreset);
  }, [defaultPreset]);

  useEffect(() => {
    if (!isPlaying) return;
    const timer = window.setInterval(() => {
      setPlayProgress((prev) => (prev >= 100 ? 0 : prev + 2));
    }, 250);
    return () => window.clearInterval(timer);
  }, [isPlaying]);

  useEffect(() => {
    if (!listPreviewId || !listPreviewPlaying) return;
    const timer = window.setInterval(() => {
      setListPreviewProgress((prev) => (prev >= 100 ? 0 : prev + 2.5));
    }, 260);
    return () => window.clearInterval(timer);
  }, [listPreviewId, listPreviewPlaying]);

  const sizeTiers = useMemo(
    () => groupBySizeTier(photos, activeType),
    [activeType, photos],
  );

  const listItems = useMemo(
    () => sizeTiers.flatMap((tier) => tier.items),
    [sizeTiers],
  );

  const photoMap = useMemo(
    () => new Map(photos.map((p) => [p.id, p])),
    [photos],
  );

  const listPreviewItem = useMemo(
    () => (listPreviewId ? photoMap.get(listPreviewId) ?? null : null),
    [listPreviewId, photoMap],
  );

  const queueItems = useMemo(
    () =>
      queueIds
        .map((id) => photoMap.get(id))
        .filter((item): item is PhotoItem => Boolean(item)),
    [photoMap, queueIds],
  );

  const activeStudioItem =
    queueItems[Math.min(previewIdx, Math.max(0, queueItems.length - 1))] ??
    null;

  const isVideoChannel = activeType === 'video';

  // Compute current size -> target size for this compression pass (supports multi-pass recompression)
  const queueSummary = useMemo(() => {
    let totalCurrent = 0;
    let totalTarget = 0;
    for (const item of queueItems) {
      const done = completedMap[item.id];
      const est = estimateCompression(item, preset);
      totalCurrent += item.sizeBytes;
      totalTarget += done ? done.newSizeBytes : est.targetBytes;
    }
    const saved = Math.max(0, totalCurrent - totalTarget);
    const percent =
      totalCurrent > 0 ? Math.round((saved / totalCurrent) * 100) : 0;
    return { totalCurrent, totalTarget, saved, percent };
  }, [completedMap, preset, queueItems]);

  const activeItemEstimate = useMemo(() => {
    if (!activeStudioItem) return null;
    return estimateCompression(activeStudioItem, preset);
  }, [activeStudioItem, preset]);

  const openCategoryList = (type: MediaType) => {
    setActiveType(type);
    setSelectedIds(new Set());
    setListPreviewId(null);
    setStage('list');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllToggle = () => {
    if (selectedIds.size === listItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(listItems.map((i) => i.id)));
    }
  };

  const enterStudio = (ids: string[]) => {
    if (ids.length === 0) return;
    setListPreviewId(null);
    setQueueIds(ids);
    setPreviewIdx(0);
    setCompletedMap({});
    setCurrentJobIndex(0);
    setIsCompressing(false);
    setReplaceConfirmOpen(false);
    setShowCompressedPreview(true);
    setStage('studio');
  };

  const handleStartBatchCompress = async () => {
    if (isCompressing || queueItems.length === 0) return;
    cancelRef.current = false;
    setIsCompressing(true);
    setCompletedMap({});
    setCurrentJobIndex(0);
    setReplaceConfirmOpen(false);

    for (let i = 0; i < queueItems.length; i += 1) {
      if (cancelRef.current) break;
      const item = queueItems[i];
      setCurrentJobIndex(i + 1);
      setPreviewIdx(i);

      const est = estimateCompression(item, preset);
      let newSizeBytes = est.targetBytes;
      let compressedUrl: string | undefined;
      let newWidth = est.targetWidth;
      let newHeight = est.targetHeight;

      if (item.mediaType !== 'video' && item.src) {
        const real = await compressImageOnCanvas(item, preset);
        if (real) {
          newSizeBytes = real.newSizeBytes;
          compressedUrl = real.compressedUrl;
          newWidth = real.newWidth;
          newHeight = real.newHeight;
        }
      }

      await new Promise((r) => window.setTimeout(r, 240));
      if (cancelRef.current) break;

      const entry: CompressionResultEntry = {
        photoId: item.id,
        newSizeBytes,
        preset,
        compressedUrl,
        newWidth,
        newHeight,
      };
      setCompletedMap((prev) => ({ ...prev, [item.id]: entry }));
    }

    setIsCompressing(false);
  };

  const handleCancelBatch = () => {
    cancelRef.current = true;
    setIsCompressing(false);
  };

  const pendingResults = useMemo(
    () =>
      queueItems
        .map((item) => completedMap[item.id])
        .filter((r): r is CompressionResultEntry => Boolean(r)),
    [completedMap, queueItems],
  );

  const handleFinalizeCompression = (mode: CompressionApplyMode) => {
    if (pendingResults.length === 0) return;
    onApplyCompression(pendingResults, mode);
    setReplaceConfirmOpen(false);
    setCompletedMap({});
    setSelectedIds(new Set());
    setStage('list');
  };

  const completedCount = Object.keys(completedMap).length;
  const allDone =
    queueItems.length > 0 &&
    completedCount === queueItems.length &&
    !isCompressing;

  // ==================== STAGE 1: COMPRESS HUB ====================
  if (stage === 'hub') {
    const barColors: Record<MediaType, string> = {
      video: 'bg-[#EF4444]',
      photo: 'bg-[#2563EB]',
      live: 'bg-[#14B8A6]',
      screenshot: 'bg-[#F59E0B]',
    };

    const totalForBar = Math.max(1, storageBreakdown.totalMediaBytes);

    return (
      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-24 md:pb-12 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-[#101828] dark:text-white tracking-tight">
              压缩
            </h1>
            <p className="text-xs md:text-sm text-[#526071] dark:text-[#9AA6B2] mt-1">
              视频与图片分通道批量压缩，支持三档调节（-70% / -80% / -90%）及反复多次压缩。
            </p>
          </div>
          {stats.totalCompressedSavedBytes > 0 && (
            <div className="text-right shrink-0">
              <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
                压缩累计已省
              </p>
              <p
                data-testid="compress-saved-total"
                className="text-base md:text-lg font-bold font-mono-num text-[#16A34A]"
              >
                {formatBytes(stats.totalCompressedSavedBytes)}
              </p>
            </div>
          )}
        </div>

        {/* Storage Space Segmented Bar Card */}
        <section
          aria-label="储存空间分布"
          className="frost-card rounded-[28px] p-5 md:p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl md:text-2xl font-bold text-[#101828] dark:text-white whitespace-nowrap">
                储存空间
              </h2>
              <p
                data-testid="compress-total-capacity"
                className="text-xs text-[#667085] dark:text-[#9AA6B2] font-mono-num mt-0.5 whitespace-nowrap"
              >
                总容量 {formatBytes(storageBreakdown.deviceCapacityBytes)}
              </p>
            </div>
            <div className="text-right text-xs md:text-sm space-y-0.5 text-[#526071] dark:text-[#9AA6B2] shrink-0">
              <p className="whitespace-nowrap">
                可用容量{' '}
                <strong
                  data-testid="compress-available-bytes"
                  className="font-mono-num text-[#101828] dark:text-white"
                >
                  {formatBytes(storageBreakdown.availableBytes)}
                </strong>
              </p>
              <p className="whitespace-nowrap">
                相册占用{' '}
                <strong className="font-mono-num text-[#101828] dark:text-white">
                  {formatBytes(storageBreakdown.totalMediaBytes)}
                </strong>
              </p>
            </div>
          </div>

          {/* 4-color segmented bar */}
          <div className="h-5 rounded-xl bg-[#E4ECF5] dark:bg-white/10 overflow-hidden flex gap-0.5 p-0.5">
            {CATEGORY_ORDER.map((type) => {
              const cat = storageBreakdown.categories[type];
              if (cat.totalBytes <= 0) return null;
              const widthPct = Math.max(3, (cat.totalBytes / totalForBar) * 100);
              return (
                <div
                  key={type}
                  style={{ width: `${widthPct}%` }}
                  title={`${cat.label}: ${formatBytes(cat.totalBytes)}`}
                  className={`h-full first:rounded-l-lg last:rounded-r-lg transition-all duration-300 ${barColors[type]}`}
                />
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#526071] dark:text-[#9AA6B2]">
            {CATEGORY_ORDER.map((type) => {
              const cat = storageBreakdown.categories[type];
              return (
                <span key={type} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className={`w-2.5 h-2.5 rounded-full ${barColors[type]}`}
                  />
                  <span>{cat.label}</span>
                  <span className="font-mono-num text-[#101828] dark:text-[#E2E8F0]">
                    {formatBytes(cat.totalBytes)}
                  </span>
                </span>
              );
            })}
          </div>
        </section>

        {/* 2x2 (4-col desktop) Category Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 md:gap-5">
          {CATEGORY_ORDER.map((type) => {
            const cat = storageBreakdown.categories[type];
            const unit = type === 'video' ? '个' : '张';
            return (
              <button
                key={type}
                type="button"
                onClick={() => openCategoryList(type)}
                className="frost-card rounded-[24px] p-3 md:p-4 text-left flex flex-col justify-between gap-2.5 md:gap-3 group hover:border-[#1677FF]/50 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] min-w-0"
              >
                <div className="flex items-center justify-between gap-1.5 px-0.5 min-w-0">
                  <h2 className="text-[15px] sm:text-base md:text-lg font-bold text-[#101828] dark:text-white whitespace-nowrap truncate">
                    {cat.label}
                  </h2>
                  <span className="text-[10px] sm:text-[11px] font-medium text-[#526071] dark:text-[#9AA6B2] whitespace-nowrap shrink-0">
                    {type === 'video' ? '视频压缩' : '图片压缩'}
                  </span>
                </div>

                <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#DCE6F2] dark:bg-[#1C232D] border border-[#DCE6F2] dark:border-white/10">
                  {cat.coverPhoto ? (
                    <PhotoMedia
                      photo={cat.coverPhoto}
                      thumbnail={type === 'screenshot'}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-[#667085]">
                      暂无文件
                    </div>
                  )}

                  {cat.maxItemBytes > 0 && (
                    <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-xs text-white text-[11px] font-mono-num font-semibold whitespace-nowrap">
                      {formatBytes(cat.maxItemBytes)}
                    </span>
                  )}
                </div>

                <div className="rounded-2xl bg-white/90 dark:bg-white/6 border border-[#E6EEF6] dark:border-white/10 px-2.5 sm:px-3.5 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 min-w-0">
                  <div className="min-w-0">
                    <p className="text-[15px] sm:text-base md:text-lg font-bold font-mono-num text-[#16A34A] leading-tight whitespace-nowrap">
                      {formatBytes(cat.totalBytes)}
                    </p>
                    <p className="text-xs text-[#526071] dark:text-[#9AA6B2] font-mono-num mt-0.5 whitespace-nowrap">
                      {cat.count} {unit}
                    </p>
                  </div>
                  <ChevronRight
                    className="w-4 h-4 text-[#667085] dark:text-[#9AA6B2] group-hover:translate-x-0.5 transition-transform shrink-0"
                    aria-hidden="true"
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // ==================== STAGE 2: SIZE-TIER LIST WITH 4-COLOR CODING (Matches Screenshot 1 & 2) ====================
  if (stage === 'list') {
    const categoryMeta = storageBreakdown.categories[activeType];
    const selectedList = Array.from(selectedIds).filter((id) =>
      listItems.some((item) => item.id === id),
    );
    const selectedBytes = selectedList.reduce(
      (sum, id) => sum + (photoMap.get(id)?.sizeBytes ?? 0),
      0,
    );

    return (
      <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-36 md:pb-24 space-y-5">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setStage('hub')}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white hover:border-[#1677FF]/50 transition-all"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>返回</span>
          </button>

          <div className="text-center">
            <h1 className="text-base md:text-lg font-bold text-[#101828] dark:text-white">
              {categoryMeta.label}批量压缩
            </h1>
            <p className="text-xs font-mono-num text-[#526071] dark:text-[#9AA6B2]">
              共 {listItems.length} {isVideoChannel ? '个视频' : '张图片'} ·{' '}
              {formatBytes(categoryMeta.totalBytes)}
            </p>
          </div>

          <button
            type="button"
            onClick={selectAllToggle}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold text-[#1677FF] whitespace-nowrap"
          >
            {selectedList.length === listItems.length && listItems.length > 0
              ? '取消全选'
              : '全选'}
          </button>
        </div>

        {/* 4-Color Size Legend (White Original | Yellow Low | Orange Medium | Red High) */}
        <div
          aria-label="体积字体颜色说明"
          className="frost-card rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#526071] dark:text-[#9AA6B2]"
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-white border border-[#94A3B8]" />
              <span>白色 · 原片</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FACC15]" />
              <span>黄色 · 低压缩(-70%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FB923C]" />
              <span>橙色 · 中压缩(-80%)</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#F87171]" />
              <span>红色 · 高压缩(-90%)</span>
            </span>
          </div>
          <span className="text-[11px] text-[#1677FF] font-medium">
            点画面全屏预览 · 点圆圈多选（支持反复压缩）
          </span>
        </div>

        {/* Size Tier Sections */}
        {sizeTiers.length > 0 ? (
          <div className="space-y-6">
            {sizeTiers.map((tier) => (
              <section key={tier.tierKey} className="space-y-3">
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="text-lg md:text-xl font-bold text-[#101828] dark:text-white">
                    {tier.label}
                  </h2>
                  <span className="text-xs font-mono-num text-[#526071] dark:text-[#9AA6B2]">
                    {tier.items.length} {isVideoChannel ? '个' : '张'}
                  </span>
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2 md:gap-3.5">
                  {tier.items.map((item) => {
                    const isSelected = selectedIds.has(item.id);
                    const sizeColorClass = getCompressionSizeColorClass(
                      item.compressedPreset,
                    );
                    return (
                      <div
                        key={item.id}
                        data-testid={`compress-item-${item.id}`}
                        onClick={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          if (selectedIds.size > 0) {
                            toggleSelect(item.id);
                          } else {
                            setListPreviewId(item.id);
                          }
                        }}
                        className={`relative aspect-square rounded-2xl overflow-hidden bg-[#DCE6F2] dark:bg-[#1C232D] cursor-pointer transition-all ${
                          isSelected
                            ? 'ring-3 ring-[#1677FF] ring-offset-1 dark:ring-offset-[#0D1117]'
                            : ''
                        }`}
                      >
                        <PhotoMedia
                          photo={item}
                          thumbnail={item.mediaType === 'screenshot'}
                        />

                        <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/80 pointer-events-none" />

                        {/* Top-left video icon + top-right duration */}
                        {item.mediaType === 'video' && (
                          <div className="absolute top-2 left-2 right-2 flex items-center justify-between text-white text-[11px] font-mono-num font-semibold pointer-events-none">
                            <Video className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{formatDuration(item.durationSec)}</span>
                          </div>
                        )}

                        {/* Bottom-left 4-color file size text (respects gridShowFileSize preference) */}
                        {showGridFileSize && (
                          <span
                            data-testid={`compress-size-${item.id}`}
                            className={`absolute bottom-2 left-2.5 text-xs font-mono-num font-bold drop-shadow-sm pointer-events-none ${sizeColorClass}`}
                          >
                            {formatBytes(item.sizeBytes)}
                          </span>
                        )}

                        {/* Bottom-right selection circle */}
                        <button
                          type="button"
                          data-testid={`compress-select-${item.id}`}
                          role="checkbox"
                          aria-checked={isSelected}
                          aria-label={`选择压缩 ${item.title}`}
                          onClick={() => toggleSelect(item.id)}
                          className="absolute bottom-0 right-0 min-w-[44px] min-h-[44px] flex items-end justify-end p-2"
                        >
                          <span
                            className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-all ${
                              isSelected
                                ? 'bg-[#1677FF] border-white text-white'
                                : 'bg-black/30 border-white/85 text-transparent'
                            }`}
                          >
                            <Check
                              className="w-3.5 h-3.5"
                              strokeWidth={3}
                              aria-hidden="true"
                            />
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="frost-card rounded-[28px] p-10 text-center text-sm text-[#526071] dark:text-[#9AA6B2]">
            该分类下暂无可压缩文件。
          </div>
        )}

        {/* Bottom Floating Batch Bar */}
        {listItems.length > 0 && (
          <div className="fixed bottom-[72px] md:bottom-6 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-xl flex items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={selectAllToggle}
              className="frost-card min-h-[46px] px-4 py-2 rounded-full text-xs sm:text-sm font-semibold text-[#101828] dark:text-white whitespace-nowrap shadow-md"
            >
              {selectedList.length > 0 ? `已选 ${selectedList.length}` : '选择'}
            </button>

            <button
              type="button"
              disabled={selectedList.length === 0}
              onClick={() => enterStudio(selectedList)}
              className="flex-1 min-h-[48px] px-5 py-2.5 rounded-full bg-[#1677FF] hover:bg-[#0E64DE] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg transition-all whitespace-nowrap"
            >
              <span>
                {isVideoChannel
                  ? `批量压缩视频 (${selectedList.length})`
                  : `批量压缩图片 (${selectedList.length})`}
              </span>
              {selectedBytes > 0 && (
                <span className="font-mono-num text-xs text-white/90">
                  {formatBytes(selectedBytes)}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label={
                selectedList.length > 0
                  ? `将已选 ${selectedList.length} 项移入回收站`
                  : '打开回收站'
              }
              onClick={() => {
                if (selectedList.length > 0) {
                  onBatchTrash(selectedList);
                  setSelectedIds(new Set());
                } else {
                  onOpenTrash();
                }
              }}
              className="frost-card w-12 h-12 rounded-full flex items-center justify-center text-[#E53945] shadow-md shrink-0"
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Full-Screen Single Media Preview Modal (Matches User Screenshot 2) */}
        {listPreviewItem && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`全屏预览 ${listPreviewItem.title}`}
            className="fixed inset-0 z-50 bg-[#0B111A]/95 backdrop-blur-md flex flex-col justify-between p-4 md:p-6"
          >
            {/* Top Bar: Back | Date + Location Pill */}
            <div className="max-w-3xl w-full mx-auto flex items-center justify-between gap-3">
              <button
                type="button"
                aria-label="关闭全屏预览"
                onClick={() => setListPreviewId(null)}
                className="w-11 h-11 rounded-full bg-white/90 dark:bg-[#1E2530] text-[#101828] dark:text-white flex items-center justify-center shadow-md shrink-0"
              >
                <ArrowLeft className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="px-4 py-2 rounded-full bg-white/90 dark:bg-[#1E2530]/95 text-center shadow-md min-w-0">
                <p className="text-xs sm:text-sm font-bold text-[#101828] dark:text-white font-mono-num truncate">
                  {formatShortDate(listPreviewItem.takenAt)}
                </p>
                <p className="text-[11px] text-[#526071] dark:text-[#9AA6B2] truncate">
                  {listPreviewItem.location}
                </p>
              </div>

              <div className="w-11 shrink-0" aria-hidden="true" />
            </div>

            {/* Center Media Canvas */}
            <div className="relative flex-1 my-4 max-w-3xl w-full mx-auto rounded-3xl overflow-hidden bg-black flex items-center justify-center">
              {listPreviewItem.videoUrl ? (
                <video
                  src={listPreviewItem.videoUrl}
                  muted={listPreviewMuted}
                  autoPlay={listPreviewPlaying}
                  loop
                  playsInline
                  className="w-full h-full object-contain"
                />
              ) : (
                <PhotoMedia
                  photo={listPreviewItem}
                  className="w-full h-full object-contain"
                  priority
                  darkSurface
                />
              )}

              {listPreviewItem.mediaType === 'video' && (
                <div className="absolute inset-x-0 bottom-0 pt-10 pb-4 px-4 bg-gradient-to-t from-black/75 via-black/35 to-transparent space-y-2.5">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      aria-label={listPreviewPlaying ? '暂停播放' : '开始播放'}
                      onClick={() => setListPreviewPlaying((p) => !p)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
                    >
                      {listPreviewPlaying ? (
                        <Pause className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={listPreviewMuted ? '取消静音' : '静音'}
                      onClick={() => setListPreviewMuted((m) => !m)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs transition-colors"
                    >
                      {listPreviewMuted ? (
                        <VolumeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/35 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all"
                      style={{ width: `${listPreviewProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Filmstrip + 5-Action Dock (Matches Screenshot 2) */}
            <div className="max-w-3xl w-full mx-auto space-y-3">
              <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar py-1">
                {listItems.map((item) => {
                  const active = item.id === listPreviewItem.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setListPreviewId(item.id)}
                      aria-label={`切换到 ${item.title}`}
                      className={`w-10 h-12 rounded-lg overflow-hidden shrink-0 transition-all ${
                        active
                          ? 'ring-2 ring-white scale-110'
                          : 'opacity-55 hover:opacity-90'
                      }`}
                    >
                      <PhotoMedia photo={item} thumbnail />
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 bg-white/95 dark:bg-[#1E2530] rounded-full p-1 shadow-lg">
                  <button
                    type="button"
                    aria-label="压缩当前文件"
                    onClick={() => enterStudio([listPreviewItem.id])}
                    className="w-11 h-11 rounded-full hover:bg-[#E9F2FF] dark:hover:bg-white/10 text-[#101828] dark:text-white flex items-center justify-center transition-colors"
                  >
                    <ArrowDownUp className="w-5 h-5 text-[#1677FF]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={listPreviewItem.favorite ? '取消收藏' : '加入收藏'}
                    onClick={() => onToggleFavorite(listPreviewItem.id)}
                    className="w-11 h-11 rounded-full hover:bg-[#FFF0F3] dark:hover:bg-white/10 text-[#101828] dark:text-white flex items-center justify-center transition-colors"
                  >
                    <Heart
                      className={`w-5 h-5 ${
                        listPreviewItem.favorite ? 'text-[#E53945]' : ''
                      }`}
                      fill={listPreviewItem.favorite ? 'currentColor' : 'none'}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <div className="px-5 min-h-[48px] rounded-full bg-white/95 dark:bg-[#1E2530] shadow-lg flex items-center gap-2">
                  {listPreviewItem.compressedPreset && (
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor:
                          COMPRESSION_PRESET_META[
                            listPreviewItem.compressedPreset
                          ].colorHex,
                      }}
                    />
                  )}
                  <span className="text-sm font-bold font-mono-num text-[#101828] dark:text-white">
                    {formatBytes(listPreviewItem.sizeBytes)}
                  </span>
                </div>

                <div className="flex items-center gap-1 bg-white/95 dark:bg-[#1E2530] rounded-full p-1 shadow-lg">
                  <button
                    type="button"
                    aria-label="加入批量压缩队列"
                    onClick={() => toggleSelect(listPreviewItem.id)}
                    className="w-11 h-11 rounded-full flex items-center justify-center"
                  >
                    <span
                      className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${
                        selectedIds.has(listPreviewItem.id)
                          ? 'bg-[#1677FF] border-[#1677FF] text-white'
                          : 'border-[#344054] dark:border-white/70 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label="移入待清理回收站"
                    onClick={() => {
                      onBatchTrash([listPreviewItem.id]);
                      setListPreviewId(null);
                    }}
                    className="w-11 h-11 rounded-full hover:bg-[#FFF0F3] dark:hover:bg-white/10 text-[#E53945] flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== STAGE 3: BATCH COMPRESSION STUDIO (Matches Screenshots 3 & 4) ====================
  const progressPercent =
    queueItems.length > 0
      ? Math.round((completedCount / queueItems.length) * 100)
      : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-28 md:pb-12 space-y-5">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            cancelRef.current = true;
            setIsCompressing(false);
            setReplaceConfirmOpen(false);
            setStage('list');
          }}
          className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>返回列表</span>
        </button>

        <h1 className="text-base md:text-lg font-bold text-[#101828] dark:text-white">
          {isVideoChannel ? '视频压缩' : '图片压缩'}
        </h1>

        <span className="frost-card min-h-[40px] px-3.5 py-1.5 rounded-full inline-flex items-center gap-1.5 text-xs font-mono-num font-semibold text-[#101828] dark:text-white">
          {completedCount} / {queueItems.length}
        </span>
      </div>

      {/* Responsive 2-column Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-5 lg:gap-7 items-start">
        {/* Left: Live Comparison Media Preview */}
        {activeStudioItem && (
          <section
            aria-label="压缩画质实时对比预览"
            className="frost-card rounded-[28px] overflow-hidden p-3 md:p-4 space-y-3"
          >
            <div className="relative aspect-[3/4] max-h-[440px] lg:max-h-[500px] mx-auto rounded-2xl overflow-hidden bg-[#101828]">
              {activeStudioItem.videoUrl ? (
                <video
                  src={activeStudioItem.videoUrl}
                  muted={isMuted}
                  controls={false}
                  autoPlay={isPlaying}
                  loop
                  playsInline
                  className="w-full h-full object-contain"
                />
              ) : (
                <div
                  className="w-full h-full transition-all duration-200"
                  style={{
                    filter:
                      showCompressedPreview && preset === 'low'
                        ? 'contrast(0.98) saturate(0.95)'
                        : undefined,
                  }}
                >
                  <PhotoMedia
                    photo={
                      showCompressedPreview &&
                      completedMap[activeStudioItem.id]?.compressedUrl
                        ? {
                            ...activeStudioItem,
                            src: completedMap[activeStudioItem.id]
                              .compressedUrl,
                          }
                        : activeStudioItem
                    }
                    priority
                    darkSurface
                  />
                </div>
              )}

              {/* Top-left: 压缩后 / 原片 Live Comparison Toggle */}
              <button
                type="button"
                onClick={() => setShowCompressedPreview((v) => !v)}
                className={`absolute top-3 left-3 min-h-[36px] px-3.5 py-1 rounded-full text-xs font-bold shadow-md transition-colors ${
                  showCompressedPreview
                    ? 'bg-[#22C55E] text-white'
                    : 'bg-black/65 text-white backdrop-blur-xs'
                }`}
              >
                {showCompressedPreview ? '压缩后 · 点击看原片' : '原片 · 点击看压缩后'}
              </button>

              {/* Video Playback Controls */}
              {isVideoChannel && (
                <div className="absolute inset-x-0 bottom-0 pt-10 pb-3 px-3 bg-gradient-to-t from-black/75 via-black/35 to-transparent space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      aria-label={isPlaying ? '暂停预览' : '播放预览'}
                      onClick={() => setIsPlaying((p) => !p)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/75 text-white flex items-center justify-center shadow-sm backdrop-blur-xs transition-colors"
                    >
                      {isPlaying ? (
                        <Pause className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      aria-label={isMuted ? '取消静音' : '静音'}
                      onClick={() => setIsMuted((m) => !m)}
                      className="w-10 h-10 rounded-full bg-black/60 hover:bg-black/75 text-white flex items-center justify-center shadow-sm backdrop-blur-xs transition-colors"
                    >
                      {isMuted ? (
                        <VolumeX className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  <div className="h-1.5 rounded-full bg-white/35 overflow-hidden">
                    <div
                      className="h-full bg-white rounded-full transition-all"
                      style={{ width: `${playProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between px-1 text-xs text-[#526071] dark:text-[#9AA6B2]">
              <span className="font-semibold text-[#101828] dark:text-white truncate">
                {activeStudioItem.title}
                {activeStudioItem.compressionCount
                  ? `（已压缩 ${activeStudioItem.compressionCount} 次，可再次压缩）`
                  : ''}
              </span>
              {completedMap[activeStudioItem.id]?.compressedUrl && (
                <a
                  href={completedMap[activeStudioItem.id].compressedUrl}
                  download={`compressed_${activeStudioItem.fileName.replace(/\.[^.]+$/, '')}.jpg`}
                  className="inline-flex items-center gap-1 text-[#1677FF] font-semibold hover:underline shrink-0"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>下载压缩图</span>
                </a>
              )}
            </div>
          </section>
        )}

        {/* Right: Size/Param Change + 3 Presets + Replace/Save Flow */}
        <div className="space-y-4">
          {/* Size & Parameter Change Card (Matches Screenshot 3) */}
          <section className="frost-card rounded-[26px] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#E9F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] flex items-center justify-center shrink-0">
                  <HardDrive className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
                    大小变化（共 {queueItems.length} 项）
                  </p>
                  <div className="flex flex-wrap items-baseline gap-1.5 mt-0.5 font-mono-num">
                    <span className="text-xs text-[#667085] dark:text-[#8B949E] line-through">
                      {formatBytes(queueSummary.totalCurrent)}
                    </span>
                    <ArrowRight
                      className="w-3.5 h-3.5 text-[#526071]"
                      aria-hidden="true"
                    />
                    <span
                      data-testid="compress-target-size"
                      className="text-xl font-bold text-[#16A34A]"
                    >
                      {formatBytes(queueSummary.totalTarget)}
                    </span>
                  </div>
                </div>
              </div>

              <span
                data-testid="compress-percent-badge"
                className="px-3 py-1.5 rounded-xl bg-[#DCFCE7] dark:bg-[#16A34A]/20 border border-[#86EFAC] dark:border-[#16A34A]/40 text-[#15803D] dark:text-[#4ADE80] font-mono-num text-sm font-bold shrink-0"
              >
                -{queueSummary.percent}%
              </span>
            </div>

            {activeStudioItem && activeItemEstimate && (
              <div className="flex items-center gap-3 pt-3 border-t border-[#E6ECF2] dark:border-white/10">
                <div className="w-10 h-10 rounded-full bg-[#E9F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
                    参数变化
                  </p>
                  <p
                    data-testid="compress-param-change"
                    className="text-xs font-mono-num mt-0.5 text-[#526071] dark:text-[#9AA6B2] flex flex-wrap items-center gap-1.5"
                  >
                    <span>
                      {activeStudioItem.width} × {activeStudioItem.height}
                      {isVideoChannel
                        ? ` · ${activeStudioItem.fps ?? 30} fps`
                        : ''}
                    </span>
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                    <strong className="text-[#16A34A]">
                      {activeItemEstimate.targetWidth} ×{' '}
                      {activeItemEstimate.targetHeight}
                      {isVideoChannel
                        ? ` · ${activeItemEstimate.targetFps ?? 30} fps`
                        : ''}
                    </strong>
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* 3-Option Quality Preset Selector + Post-Compression Replace / Save */}
          <section className="frost-card rounded-[26px] p-5 space-y-4">
            {!allDone && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#101828] dark:text-white">
                    压缩设置
                  </h2>
                  <button
                    type="button"
                    onClick={() => onSetDefaultPreset(preset)}
                    className="text-xs font-semibold text-[#1677FF] hover:underline"
                  >
                    {defaultPreset === preset ? '已设为默认' : '设为默认'}
                  </button>
                </div>

                <div
                  role="radiogroup"
                  aria-label="选择压缩画质档位"
                  className="grid grid-cols-3 gap-2"
                >
                  {PRESET_LIST.map((key) => {
                    const meta = COMPRESSION_PRESET_META[key];
                    const active = preset === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isCompressing}
                        onClick={() => setPreset(key)}
                        className={`min-h-[54px] px-2.5 py-2 rounded-2xl transition-all disabled:opacity-50 flex flex-col items-center justify-center gap-0.5 ${
                          active
                            ? 'bg-white dark:bg-[#232B37] text-[#101828] dark:text-white ring-2 ring-[#1677FF] shadow-sm'
                            : 'bg-[#E9EFF7] dark:bg-white/6 text-[#526071] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-white'
                        }`}
                      >
                        <span className="text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5">
                          <span
                            aria-hidden="true"
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: meta.colorHex }}
                          />
                          {key === 'low' ? '低质量' : meta.label}
                        </span>
                        <span className="text-[10px] opacity-80">
                          {meta.levelTag}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-[#526071] dark:text-[#9AA6B2]">
                  当前档位：
                  <strong className="text-[#101828] dark:text-white">
                    {COMPRESSION_PRESET_META[preset].label}
                  </strong>{' '}
                  — {COMPRESSION_PRESET_META[preset].shortDesc}
                </p>
              </>
            )}

            {/* Primary Execution Bar / Post-Compression Replace vs Save (Matches Screenshots 3 & 4) */}
            <div className="pt-1 space-y-3">
              {isCompressing ? (
                <div className="flex items-center gap-2.5">
                  <div
                    role="progressbar"
                    aria-valuenow={progressPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="relative flex-1 h-12 rounded-full bg-[#DCE6F2] dark:bg-white/12 overflow-hidden flex items-center justify-center"
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-[#22C55E] transition-all duration-200"
                      style={{ width: `${Math.max(12, progressPercent)}%` }}
                    />
                    <span className="relative z-10 text-sm font-bold text-white drop-shadow-xs font-mono-num">
                      正在压缩 {currentJobIndex} / {queueItems.length}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleCancelBatch}
                    className="min-h-[48px] px-5 rounded-full bg-[#E53945] hover:bg-[#CC2B36] text-white text-sm font-bold shrink-0 transition-colors"
                  >
                    取消
                  </button>
                </div>
              ) : allDone ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      data-testid="compress-replace-all-btn"
                      onClick={() => setReplaceConfirmOpen(true)}
                      className="min-h-[48px] px-4 rounded-full bg-[#1677FF] hover:bg-[#0E64DE] text-white text-sm font-bold shadow-md transition-all active:scale-[0.98]"
                    >
                      全部替换
                    </button>
                    <button
                      type="button"
                      data-testid="compress-save-all-btn"
                      onClick={() => handleFinalizeCompression('save_copy')}
                      className="min-h-[48px] px-4 rounded-full bg-[#DCE4EE] dark:bg-white/14 hover:bg-[#CFD9E6] dark:hover:bg-white/20 text-[#101828] dark:text-white text-sm font-bold transition-all active:scale-[0.98]"
                    >
                      全部保存
                    </button>
                  </div>

                  <p className="text-[11px] text-center text-[#526071] dark:text-[#9AA6B2]">
                    「全部替换」将原文件移入系统最近删除；「全部保存」保留原文件并另存压缩版
                  </p>

                  <div className="text-center">
                    <button
                      type="button"
                      data-testid="compress-retry-btn"
                      onClick={() => setCompletedMap({})}
                      className="text-xs font-medium text-[#526071] dark:text-[#9AA6B2] hover:text-[#1677FF]"
                    >
                      不满意？
                      <span className="text-[#1677FF] font-semibold ml-1">
                        选择其他设置压缩
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid="compress-start-btn"
                  onClick={handleStartBatchCompress}
                  className="w-full min-h-[48px] px-5 rounded-full bg-[#1677FF] hover:bg-[#0E64DE] text-white text-sm font-bold shadow-md transition-all active:scale-[0.98]"
                >
                  压缩全部 ({queueItems.length}{' '}
                  {isVideoChannel ? '个视频' : '张图片'})
                </button>
              )}
            </div>

            {/* Bottom Completed Queue Thumbnail Strip */}
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar py-1">
                {queueItems.map((item, idx) => {
                  const isDone = Boolean(completedMap[item.id]);
                  const isCurrent = idx === previewIdx;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPreviewIdx(idx)}
                      aria-label={`查看队列第 ${idx + 1} 项：${item.title}`}
                      className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 transition-all ${
                        isCurrent
                          ? 'ring-2 ring-[#1677FF] ring-offset-2 dark:ring-offset-[#161B22]'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                    >
                      <PhotoMedia photo={item} thumbnail />
                      {isDone && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 bg-black/25 flex items-center justify-center"
                        >
                          <span className="w-6 h-6 rounded-full bg-[#22C55E] text-white flex items-center justify-center">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p className="text-center text-xs font-mono-num text-[#526071] dark:text-[#9AA6B2]">
                {previewIdx + 1} / {queueItems.length}
              </p>
            </div>
          </section>
        </div>
      </div>

      {/* System Trash Confirmation Dialog on "全部替换" (Matches User Screenshot 4) */}
      {replaceConfirmOpen && activeStudioItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认将原文件移入系统最近删除"
          className="fixed inset-0 z-50 bg-[#0B1220]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReplaceConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-[#1C2128] border border-[#DCE6F2] dark:border-white/10 rounded-[28px] p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-[#101828] dark:text-white leading-snug">
                允许「永恒相册」将这 {pendingResults.length} 个原
                {isVideoChannel ? '视频' : '照片'}移入最近删除？
              </h2>
              <p className="text-xs text-[#526071] dark:text-[#9AA6B2] leading-relaxed">
                压缩后的新文件已保存。原文件将从图库中移出，并在系统相册的「最近删除」中保留
                30 天，后续如需彻底删除请前往系统相册手动清空。
              </p>
            </div>

            <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#101828]">
              <PhotoMedia photo={activeStudioItem} />
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => setReplaceConfirmOpen(false)}
                className="min-h-[44px] rounded-full bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-sm font-semibold text-[#101828] dark:text-white transition-colors"
              >
                不允许
              </button>
              <button
                type="button"
                data-testid="confirm-system-trash-replace-btn"
                onClick={() => handleFinalizeCompression('replace')}
                className="min-h-[44px] rounded-full bg-[#1677FF] hover:bg-[#0E64DE] text-sm font-bold text-white transition-colors"
              >
                移入最近删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
