import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  Film,
  Loader2,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import type {
  PhotoItem,
  SimilarCluster,
  SmartCategory,
  SmartHealthReport,
} from '../types/photo';
import {
  formatBytes,
  formatClipDuration,
  formatShortDate,
  pickSmartBestPhotoIds,
  SHORT_CLIP_MAX_SECONDS,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface SmartCleanViewProps {
  category: SmartCategory;
  onSelectCategory: (next: SmartCategory) => void;
  healthReport: SmartHealthReport;
  similarClusters: SimilarCluster[];
  shortClipVideos: PhotoItem[];
  blurryPhotos: PhotoItem[];
  screenshotPhotos: PhotoItem[];
  largePhotos: PhotoItem[];
  trashedCount: number;
  onBatchTrash: (photoIds: string[]) => void;
  onInspect: (photo: PhotoItem) => void;
  onOpenTrash: () => void;
}

/** Circular Blue Segmented Health Gauge matching Screenshot 1 */
function HealthScoreDial({
  score,
  grade,
  analyzing,
}: {
  score: number;
  grade: string;
  analyzing: boolean;
}) {
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const dashOffset = circumference * (1 - clamped / 100);

  // 28 subtle inner dial ticks
  const ticks = Array.from({ length: 28 }, (_, i) => i * (360 / 28));

  return (
    <div
      data-testid="smart-health-dial"
      className="relative w-24 h-24 sm:w-28 sm:h-28 shrink-0 flex items-center justify-center"
      aria-label={`相册健康评分 ${score} 分，等级 ${grade}`}
    >
      <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
        <defs>
          <linearGradient id="healthGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#14B8A6" />
            <stop offset="50%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
        </defs>

        {/* Outer soft glow ring */}
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="7.5"
          className="text-[#E2ECF7] dark:text-white/10"
        />

        {/* Progress arc */}
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="url(#healthGaugeGrad)"
          strokeWidth="7.5"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={analyzing ? circumference * 0.65 : dashOffset}
          className={`transition-all duration-500 ${analyzing ? 'animate-spin origin-center' : ''}`}
        />

        {/* Inner subtle tick marks */}
        {ticks.map((deg) => (
          <line
            key={deg}
            x1="50"
            y1="17"
            x2="50"
            y2="20"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
            transform={`rotate(${deg} 50 50)`}
            className="text-[#CBD5E1] dark:text-white/20"
          />
        ))}
      </svg>

      {/* Center Score + Grade */}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          data-testid="smart-health-score"
          className="text-2xl sm:text-[26px] font-bold font-mono-num leading-none text-[#101828] dark:text-white"
        >
          {analyzing ? '…' : score}
        </span>
        <span className="text-[11px] font-semibold text-[#526071] dark:text-[#9AA6B2] mt-1">
          {analyzing ? '分析中' : grade}
        </span>
      </div>
    </div>
  );
}

/** Colorful Interwoven Rainbow Ring AI Icon matching Screenshot 2's red arrow */
function RainbowAIIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="aiRing1" x1="4" y1="4" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="50%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
        <linearGradient id="aiRing2" x1="32" y1="6" x2="6" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="50%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id="aiRing3" x1="6" y1="28" x2="30" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#10B981" />
          <stop offset="50%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#3B82F6" />
        </linearGradient>
      </defs>
      <ellipse
        cx="18"
        cy="18"
        rx="11.5"
        ry="6.8"
        stroke="url(#aiRing1)"
        strokeWidth="2.5"
        transform="rotate(0 18 18)"
      />
      <ellipse
        cx="18"
        cy="18"
        rx="11.5"
        ry="6.8"
        stroke="url(#aiRing2)"
        strokeWidth="2.5"
        transform="rotate(60 18 18)"
      />
      <ellipse
        cx="18"
        cy="18"
        rx="11.5"
        ry="6.8"
        stroke="url(#aiRing3)"
        strokeWidth="2.5"
        transform="rotate(120 18 18)"
      />
    </svg>
  );
}

export function SmartCleanView({
  category,
  onSelectCategory,
  healthReport,
  similarClusters,
  shortClipVideos,
  blurryPhotos,
  screenshotPhotos,
  largePhotos,
  trashedCount,
  onBatchTrash,
  onInspect,
  onOpenTrash,
}: SmartCleanViewProps) {
  // Smart best photo mapping (updated when user taps the floating rainbow AI button)
  const [aiBestOverrides, setAiBestOverrides] = useState<Record<string, string>>(
    {},
  );
  const [isReanalyzing, setIsReanalyzing] = useState(false);
  const [isDetectingBest, setIsDetectingBest] = useState(false);
  const [bestResultDialogOpen, setBestResultDialogOpen] = useState(false);
  const [lastDetectedStats, setLastDetectedStats] = useState<{
    groupCount: number;
    discardCount: number;
  } | null>(null);

  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) window.clearTimeout(t);
    };
  }, []);

  const getClusterBestId = (cluster: SimilarCluster): string => {
    const override = aiBestOverrides[cluster.groupId];
    if (override && cluster.photos.some((p) => p.id === override)) {
      return override;
    }
    return cluster.bestPhotoId;
  };

  // Default non-best selection helper for Similar Photos
  const defaultSimilarSelection = useMemo(() => {
    const ids = new Set<string>();
    for (const cluster of similarClusters) {
      const bestId =
        aiBestOverrides[cluster.groupId] &&
        cluster.photos.some((p) => p.id === aiBestOverrides[cluster.groupId])
          ? aiBestOverrides[cluster.groupId]
          : cluster.bestPhotoId;
      for (const p of cluster.photos) {
        if (p.id !== bestId) {
          ids.add(p.id);
        }
      }
    }
    return ids;
  }, [aiBestOverrides, similarClusters]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => defaultSimilarSelection,
  );

  // Sync default pre-selection when switching tabs or when clusters change
  useEffect(() => {
    if (category === 'similar') {
      setSelectedIds(defaultSimilarSelection);
    } else {
      setSelectedIds(new Set());
    }
  }, [category, defaultSimilarSelection]);

  const categories = useMemo(
    () => [
      {
        id: 'similar' as const,
        label: '相似照片',
        countText: `${similarClusters.reduce((s, c) => s + c.photos.length - 1, 0)} 张`,
        reclaimBytes: similarClusters.reduce((s, c) => s + c.reclaimableBytes, 0),
      },
      {
        id: 'shortClip' as const,
        label: '极短片段',
        subTag: `≤${SHORT_CLIP_MAX_SECONDS}秒`,
        countText: `${shortClipVideos.length} 个`,
        reclaimBytes: shortClipVideos.reduce((s, p) => s + p.sizeBytes, 0),
      },
      {
        id: 'blurry' as const,
        label: '模糊废片',
        countText: `${blurryPhotos.length} 张`,
        reclaimBytes: blurryPhotos.reduce((s, p) => s + p.sizeBytes, 0),
      },
      {
        id: 'screenshot' as const,
        label: '截屏清理',
        countText: `${screenshotPhotos.length} 张`,
        reclaimBytes: screenshotPhotos.reduce((s, p) => s + p.sizeBytes, 0),
      },
      {
        id: 'large' as const,
        label: '大体积文件',
        countText: `${largePhotos.length} 项`,
        reclaimBytes: largePhotos.reduce((s, p) => s + p.sizeBytes, 0),
      },
    ],
    [blurryPhotos, largePhotos, screenshotPhotos, shortClipVideos, similarClusters],
  );

  const visiblePhotos = useMemo<PhotoItem[]>(() => {
    if (category === 'similar') return similarClusters.flatMap((c) => c.photos);
    if (category === 'shortClip') return shortClipVideos;
    if (category === 'blurry') return blurryPhotos;
    if (category === 'screenshot') return screenshotPhotos;
    return largePhotos;
  }, [
    blurryPhotos,
    category,
    largePhotos,
    screenshotPhotos,
    shortClipVideos,
    similarClusters,
  ]);

  const photoMap = useMemo(
    () => new Map(visiblePhotos.map((p) => [p.id, p])),
    [visiblePhotos],
  );

  const activeSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => photoMap.has(id)),
    [photoMap, selectedIds],
  );

  const selectedBytes = useMemo(
    () =>
      activeSelectedIds.reduce(
        (sum, id) => sum + (photoMap.get(id)?.sizeBytes ?? 0),
        0,
      ),
    [activeSelectedIds, photoMap],
  );

  // Split formatted reclaimable bytes into value + unit for Screenshot 1 typography
  const reclaimParts = useMemo(() => {
    const formatted = formatBytes(healthReport.reclaimableBytes);
    const [val, unit] = formatted.split(' ');
    return { value: val ?? '0', unit: unit ?? 'B' };
  }, [healthReport.reclaimableBytes]);

  const handleReanalyze = () => {
    if (isReanalyzing) return;
    setIsReanalyzing(true);
    const t = window.setTimeout(() => {
      setIsReanalyzing(false);
    }, 520);
    timersRef.current.push(t);
  };

  /** Floating Rainbow AI Button Action (Screenshot 2) */
  const handleRunSmartBestDetection = () => {
    if (isDetectingBest || similarClusters.length === 0) return;
    setIsDetectingBest(true);
    const t = window.setTimeout(() => {
      const { bestByGroup, discardIds } = pickSmartBestPhotoIds(similarClusters);
      setAiBestOverrides(bestByGroup);
      setSelectedIds(new Set(discardIds));
      setLastDetectedStats({
        groupCount: similarClusters.length,
        discardCount: discardIds.size,
      });
      setIsDetectingBest(false);
      setBestResultDialogOpen(true);
    }, 280);
    timersRef.current.push(t);
  };

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const keepAllInCluster = (cluster: SimilarCluster) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const p of cluster.photos) {
        next.delete(p.id);
      }
      return next;
    });
  };

  const deleteSelectedInCluster = (cluster: SimilarCluster) => {
    const clusterSelected = cluster.photos
      .map((p) => p.id)
      .filter((id) => selectedIds.has(id));
    if (clusterSelected.length === 0) return;
    onBatchTrash(clusterSelected);
  };

  const toggleSelectAll = () => {
    if (category === 'similar') {
      if (
        activeSelectedIds.length >= defaultSimilarSelection.size &&
        defaultSimilarSelection.size > 0
      ) {
        setSelectedIds(new Set());
      } else {
        setSelectedIds(new Set(defaultSimilarSelection));
      }
      return;
    }
    if (activeSelectedIds.length === visiblePhotos.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(visiblePhotos.map((p) => p.id)));
    }
  };

  const handleGlobalTrash = () => {
    if (activeSelectedIds.length === 0) return;
    onBatchTrash(activeSelectedIds);
    setSelectedIds(new Set());
  };

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-36 md:pb-20 space-y-5">
      {/* Header Row: 智能清理 | 重新分析 + 回收站 (Matches Screenshot 1) */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl md:text-3xl font-bold text-[#101828] dark:text-white tracking-tight">
          智能清理
        </h1>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="smart-reanalyze-btn"
            onClick={handleReanalyze}
            disabled={isReanalyzing}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#101828] dark:text-white hover:border-[#14B8A6]/60 transition-all"
          >
            <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#14D8A6] to-[#0EA5E9] text-white flex items-center justify-center shrink-0">
              {isReanalyzing ? (
                <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="w-3 h-3" strokeWidth={3} aria-hidden="true" />
              )}
            </span>
            <span>{isReanalyzing ? '正在分析…' : '重新分析'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenTrash}
            aria-label={`打开回收站，当前 ${trashedCount} 项`}
            className="frost-card min-h-[42px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white hover:border-[#E53945]/50 transition-all shrink-0"
          >
            <Trash2
              className={`w-4 h-4 ${
                trashedCount > 0 ? 'text-[#E53945]' : 'text-[#526071] dark:text-[#9AA6B2]'
              }`}
              aria-hidden="true"
            />
            <span className="font-mono-num">{trashedCount}</span>
          </button>
        </div>
      </div>

      {/* Top Hero Health Analysis Frost Card (Matches Screenshot 1) */}
      <section
        data-testid="smart-health-card"
        aria-label="图库健康分析摘要"
        className="frost-card rounded-[28px] p-5 md:p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-1.5">
            <p className="text-xs sm:text-sm font-medium text-[#667085] dark:text-[#9AA6B2]">
              可释放
            </p>
            <div className="flex items-baseline gap-1.5">
              <span
                data-testid="smart-reclaimable-value"
                className="text-4xl sm:text-5xl font-bold font-mono-num tracking-tight bg-gradient-to-r from-[#10D8A6] via-[#0EA5E9] to-[#2563EB] bg-clip-text text-transparent"
              >
                {reclaimParts.value}
              </span>
              <span className="text-xl sm:text-2xl font-bold text-[#667085] dark:text-[#9AA6B2]">
                {reclaimParts.unit}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-[#667085] dark:text-[#9AA6B2] leading-relaxed">
              {isReanalyzing
                ? '正在本地扫描相似连拍、2秒极短片段与模糊废片…'
                : healthReport.healthSummary}
            </p>
          </div>

          <HealthScoreDial
            score={healthReport.healthScore}
            grade={healthReport.healthGrade}
            analyzing={isReanalyzing}
          />
        </div>

        {/* Bottom 3-Column Metric Row: 已分析 | 待处理 | 占图库 */}
        <div className="grid grid-cols-3 divide-x divide-[#E6ECF2] dark:divide-white/10 pt-3 border-t border-[#E6ECF2]/80 dark:border-white/10 text-center">
          <div className="px-2">
            <p
              data-testid="smart-analyzed-count"
              className="text-lg sm:text-xl font-bold font-mono-num text-[#101828] dark:text-white"
            >
              {healthReport.analyzedCount.toLocaleString()}
            </p>
            <p className="text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
              已分析
            </p>
          </div>
          <div className="px-2">
            <p
              data-testid="smart-pending-count"
              className="text-lg sm:text-xl font-bold font-mono-num text-[#101828] dark:text-white"
            >
              {healthReport.pendingCount.toLocaleString()}
            </p>
            <p className="text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
              待处理
            </p>
          </div>
          <div className="px-2">
            <p
              data-testid="smart-library-ratio"
              className="text-lg sm:text-xl font-bold font-mono-num text-[#101828] dark:text-white"
            >
              {healthReport.libraryRatioLabel}
            </p>
            <p className="text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
              占图库
            </p>
          </div>
        </div>
      </section>

      {/* Section Title: 清理建议 */}
      <div className="flex items-baseline justify-between gap-2 pt-1">
        <h2 className="text-lg md:text-xl font-bold text-[#101828] dark:text-white">
          清理建议
        </h2>
        <span className="text-xs text-[#667085] dark:text-[#9AA6B2]">
          {category === 'similar'
            ? '点右下角彩色图标可一键智能保留最佳'
            : category === 'shortClip'
              ? `已自动识别 ≤${SHORT_CLIP_MAX_SECONDS} 秒误触短视频`
              : '勾选后安全移入回收站 / 系统最近删除'}
        </span>
      </div>

      {/* 5 Category Segmented Cards (4 existing + new 极短片段 ≤2秒) */}
      <div
        role="tablist"
        aria-label="智能清理类别"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 md:gap-3"
      >
        {categories.map((cat, idx) => {
          const active = category === cat.id;
          const isFifthFullMobile = idx === 4;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              data-testid={`smart-cat-${cat.id}`}
              aria-selected={active}
              onClick={() => onSelectCategory(cat.id)}
              className={`p-3.5 rounded-[22px] text-left transition-all min-h-[76px] ${
                isFifthFullMobile ? 'col-span-2 sm:col-span-1' : ''
              } ${
                active
                  ? 'bg-[#1677FF] text-white shadow-md'
                  : 'frost-card text-[#101828] dark:text-white hover:border-[#1677FF]/40'
              }`}
            >
              <div className="flex items-baseline justify-between gap-1.5">
                <span className="text-sm font-bold whitespace-nowrap inline-flex items-center gap-1">
                  <span>{cat.label}</span>
                  {'subTag' in cat && cat.subTag && (
                    <span
                      className={`text-[10px] font-mono-num px-1.5 py-0.5 rounded-full ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E9F2FF] dark:bg-[#1677FF]/20 text-[#1677FF]'
                      }`}
                    >
                      {cat.subTag}
                    </span>
                  )}
                </span>
                <span
                  className={`text-xs font-mono-num font-semibold shrink-0 ${
                    active ? 'text-white/90' : 'text-[#526071] dark:text-[#9AA6B2]'
                  }`}
                >
                  {cat.countText}
                </span>
              </div>
              <p
                className={`text-xs font-mono-num mt-1.5 ${
                  active ? 'text-white/85' : 'text-[#14B8A6] dark:text-[#2DD4BF] font-semibold'
                }`}
              >
                可释放 {formatBytes(cat.reclaimBytes)}
              </p>
            </button>
          );
        })}
      </div>

      {/* Similar Photos View (With ✨最佳 badge & Floating Rainbow AI Button) */}
      {category === 'similar' ? (
        similarClusters.length > 0 ? (
          <div className="space-y-5">
            {similarClusters.map((cluster) => {
              const bestId = getClusterBestId(cluster);
              const clusterSelectedCount = cluster.photos.filter((p) =>
                selectedIds.has(p.id),
              ).length;

              return (
                <section
                  key={cluster.groupId}
                  className="frost-card rounded-[26px] p-4 md:p-5 space-y-3.5"
                >
                  {/* Group Header: Timestamp + Count */}
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm md:text-base font-bold text-[#101828] dark:text-white font-mono-num">
                        {cluster.timestampLabel}
                      </h3>
                      <p className="text-xs text-[#526071] dark:text-[#9AA6B2] mt-0.5">
                        {cluster.label} · 清理其余可省{' '}
                        <span className="font-mono-num font-semibold">
                          {formatBytes(cluster.reclaimableBytes)}
                        </span>
                      </p>
                    </div>
                    <span className="text-xs font-mono-num font-semibold text-[#526071] dark:text-[#9AA6B2] shrink-0">
                      {cluster.photos.length} 张
                    </span>
                  </div>

                  {/* 3-col mobile / 4-col desktop photo comparison grid */}
                  <div className="grid grid-cols-3 lg:grid-cols-4 gap-2 md:gap-3">
                    {cluster.photos.map((photo) => {
                      const isBest = photo.id === bestId;
                      const isSelected = selectedIds.has(photo.id);

                      return (
                        <div
                          key={photo.id}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).closest('button')) return;
                            toggleId(photo.id);
                          }}
                          className={`relative aspect-square rounded-2xl overflow-hidden bg-[#DCE6F2] dark:bg-[#1C232D] cursor-pointer transition-all ${
                            isBest
                              ? 'ring-3 ring-[#F4C430] ring-offset-1 dark:ring-offset-[#161B22]'
                              : ''
                          }`}
                        >
                          <PhotoMedia photo={photo} />

                          {isSelected && (
                            <div
                              aria-hidden="true"
                              className="absolute inset-0 bg-black/25 pointer-events-none"
                            />
                          )}

                          <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />

                          {/* ✨ 最佳 Badge (Matching Screenshot 2 top-right pill) */}
                          {isBest && (
                            <span
                              data-testid={`best-badge-${photo.id}`}
                              className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-[#111827]/75 backdrop-blur-xs text-white text-[11px] font-bold inline-flex items-center gap-1 shadow-sm pointer-events-none"
                            >
                              <Sparkles className="w-3 h-3 text-[#FACC15]" aria-hidden="true" />
                              <span>最佳</span>
                            </span>
                          )}

                          {/* Bottom-left File Size */}
                          <span className="absolute bottom-2 left-2.5 text-[11px] sm:text-xs font-mono-num font-semibold text-white drop-shadow-xs pointer-events-none">
                            {formatBytes(photo.sizeBytes)}
                          </span>

                          {/* Bottom-right Selection Checkbox Circle */}
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={isSelected}
                            aria-label={`选择清理 ${photo.title}`}
                            onClick={() => toggleId(photo.id)}
                            className="absolute bottom-0 right-0 min-w-[44px] min-h-[44px] flex items-end justify-end p-2"
                          >
                            <span
                              className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-all ${
                                isSelected
                                  ? 'bg-[#1677FF] border-white text-white shadow-xs'
                                  : 'bg-black/25 border-white/85 text-transparent hover:bg-black/45'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Per-Group Action Row: 保留全部 | 删除已选 */}
                  <div className="flex items-center justify-around pt-1 border-t border-[#E6ECF2] dark:border-white/10 text-xs sm:text-sm font-semibold">
                    <button
                      type="button"
                      onClick={() => keepAllInCluster(cluster)}
                      className="min-h-[40px] px-4 py-1.5 inline-flex items-center gap-1.5 text-[#526071] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-white transition-colors"
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>保留全部</span>
                    </button>

                    <button
                      type="button"
                      disabled={clusterSelectedCount === 0}
                      onClick={() => deleteSelectedInCluster(cluster)}
                      className="min-h-[40px] px-4 py-1.5 inline-flex items-center gap-1.5 text-[#1677FF] hover:text-[#0E64DE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>
                        删除已选{clusterSelectedCount > 0 ? ` (${clusterSelectedCount})` : ''}
                      </span>
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <EmptySmartCard label="相似照片" />
        )
      ) : visiblePhotos.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
          {visiblePhotos.map((photo) => {
            const isSelected = selectedIds.has(photo.id);
            const isShortClip = category === 'shortClip';
            return (
              <div
                key={photo.id}
                data-testid={`smart-item-${photo.id}`}
                className={`frost-card rounded-[22px] overflow-hidden transition-all ${
                  isSelected ? 'ring-2 ring-[#1677FF]' : ''
                }`}
              >
                <div
                  className="relative aspect-[3/4] bg-[#DCE6F2] dark:bg-[#1C232D] cursor-pointer"
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('button')) return;
                    toggleId(photo.id);
                  }}
                >
                  <PhotoMedia photo={photo} />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/75 pointer-events-none" />

                  {/* Short clip duration pill top-left */}
                  {isShortClip && (
                    <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-xs text-[#FACC15] text-xs font-mono-num font-bold inline-flex items-center gap-1 pointer-events-none">
                      <Film className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{formatClipDuration(photo.durationSec)}</span>
                    </span>
                  )}

                  {!isShortClip && photo.mediaType === 'video' && (
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-full bg-black/55 text-white text-[11px] font-mono-num font-semibold inline-flex items-center gap-1 pointer-events-none">
                      <Video className="w-3 h-3" aria-hidden="true" />
                      <span>{formatClipDuration(photo.durationSec)}</span>
                    </span>
                  )}

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={`选择清理 ${photo.title}`}
                    onClick={() => toggleId(photo.id)}
                    className="absolute bottom-0 right-0 min-w-[44px] min-h-[44px] flex items-end justify-end p-2.5"
                  >
                    <span
                      className={`w-6 h-6 rounded-full flex items-center justify-center border-2 transition-colors ${
                        isSelected
                          ? 'bg-[#1677FF] border-white text-white'
                          : 'bg-black/30 border-white/85 text-transparent'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onInspect(photo)}
                    aria-label={`放大查看 ${photo.title}`}
                    className="absolute top-2 right-2 min-w-[40px] min-h-[40px] rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-colors"
                  >
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <div className="absolute left-3 right-12 bottom-2.5 text-xs text-white font-mono-num font-semibold truncate pointer-events-none">
                    {isShortClip
                      ? formatBytes(photo.sizeBytes)
                      : `${formatBytes(photo.sizeBytes)} · 清晰 ${photo.sharpnessScore}`}
                  </div>
                </div>

                <div className="p-3">
                  <p className="text-sm font-semibold text-[#101828] dark:text-white truncate">
                    {photo.title}
                  </p>
                  <p className="text-xs text-[#526071] dark:text-[#9AA6B2] font-mono-num mt-0.5 truncate">
                    {isShortClip
                      ? `${photo.width}×${photo.height} · ${formatShortDate(photo.takenAt)}`
                      : `${formatShortDate(photo.takenAt)} · ${photo.album}`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptySmartCard
          label={categories.find((c) => c.id === category)?.label ?? '该分类'}
        />
      )}

      {/* Floating Rainbow AI Smart Best-Photo Button (Matches Screenshot 2 Red Arrow) */}
      {category === 'similar' && similarClusters.length > 0 && (
        <button
          type="button"
          data-testid="smart-best-ai-btn"
          onClick={handleRunSmartBestDetection}
          disabled={isDetectingBest}
          aria-label="智能识别并保留每组最佳照片"
          title="智能识别并保留每组最佳照片"
          className="fixed bottom-[126px] md:bottom-[82px] right-4 md:right-8 z-30 w-14 h-14 rounded-full frost-card shadow-xl hover:scale-105 active:scale-95 flex items-center justify-center transition-all border border-white/80 dark:border-white/15"
        >
          {isDetectingBest ? (
            <Loader2 className="w-7 h-7 text-[#1677FF] animate-spin" aria-hidden="true" />
          ) : (
            <RainbowAIIcon className="w-9 h-9" />
          )}
        </button>
      )}

      {/* Bottom Floating Selection Bar */}
      {visiblePhotos.length > 0 && (
        <div className="fixed bottom-[72px] md:bottom-6 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-2rem)] max-w-xl flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="frost-card min-h-[44px] px-4 py-2 rounded-full text-xs sm:text-sm font-semibold text-[#101828] dark:text-white whitespace-nowrap shadow-md"
          >
            {activeSelectedIds.length > 0 ? '取消全选' : '全选'}
          </button>

          <div className="frost-card min-h-[44px] px-4 py-2 rounded-full inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#101828] dark:text-white shadow-md min-w-0">
            <span data-testid="smart-selected-summary" className="truncate">
              已选择{' '}
              <strong className="font-mono-num text-[#1677FF]">
                {activeSelectedIds.length}
              </strong>{' '}
              项
              {selectedBytes > 0 ? ` · ${formatBytes(selectedBytes)}` : ''}
            </span>
            {activeSelectedIds.length > 0 && (
              <button
                type="button"
                aria-label="清空已选"
                onClick={() => setSelectedIds(new Set())}
                className="text-[#667085] hover:text-[#101828] dark:hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSelectedIds.length > 0 && (
              <button
                type="button"
                aria-label="预览第一张选中照片"
                onClick={() => {
                  const first = photoMap.get(activeSelectedIds[0]);
                  if (first) onInspect(first);
                }}
                className="frost-card w-11 h-11 rounded-full flex items-center justify-center text-[#101828] dark:text-white shadow-md"
              >
                <Eye className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              disabled={activeSelectedIds.length === 0}
              onClick={handleGlobalTrash}
              aria-label={`移入回收站（${activeSelectedIds.length} 项）`}
              className="min-w-[44px] min-h-[44px] px-4 rounded-full bg-[#E53945] hover:bg-[#CC2B36] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-md transition-all"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">移入回收站</span>
            </button>
          </div>
        </div>
      )}

      {/* Smart Best-Photo Detection Success Modal (Matches Screenshot 2) */}
      {bestResultDialogOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="识别成功"
          data-testid="smart-best-success-dialog"
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-5"
          onClick={() => setBestResultDialogOpen(false)}
        >
          <div
            className="w-full max-w-[320px] rounded-[28px] bg-white/92 dark:bg-[#1C232D]/95 backdrop-blur-xl border border-white/80 dark:border-white/15 p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-[#101828] dark:text-white">
                识别成功
              </h3>
              <p className="text-sm text-[#475467] dark:text-[#B8C4D0]">
                已为每组照片保留最佳照片
              </p>
              {lastDetectedStats && (
                <p className="text-xs text-[#667085] dark:text-[#8B949E] pt-0.5">
                  共保留 {lastDetectedStats.groupCount} 张最佳，自动勾选{' '}
                  {lastDetectedStats.discardCount} 张相似照片
                </p>
              )}
            </div>

            <button
              type="button"
              data-testid="smart-best-confirm-btn"
              onClick={() => setBestResultDialogOpen(false)}
              className="w-full min-h-[46px] rounded-full bg-[#E6ECF2] hover:bg-[#DCE4EE] dark:bg-white/14 dark:hover:bg-white/20 text-[#101828] dark:text-white text-sm font-bold transition-colors"
            >
              确定
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptySmartCard({ label }: { label: string }) {
  return (
    <div className="frost-card rounded-[28px] p-10 text-center space-y-3">
      <div className="w-12 h-12 rounded-2xl bg-[#DCFCE7] dark:bg-[#16A34A]/20 text-[#16A34A] flex items-center justify-center mx-auto">
        <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
      </div>
      <h2 className="text-lg font-bold text-[#101828] dark:text-white">
        暂无待清理的{label}
      </h2>
      <p className="text-sm text-[#526071] dark:text-[#9AA6B2]">
        当前相册在此分类下已经非常干净。
      </p>
    </div>
  );
}
