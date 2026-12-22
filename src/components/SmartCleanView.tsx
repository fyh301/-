import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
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
  pickSmartBestPhotoIds,
  SHORT_CLIP_MAX_SECONDS,
} from '../utils/photoEngine';
import type {
  SimilaritySensitivity,
  VisualAnalysisProgress,
} from '../utils/visualAnalysisEngine';
import { PhotoMedia } from './PhotoMedia';

interface SmartCleanViewProps {
  detailCategory: SmartCategory | null;
  onOpenCategory: (next: SmartCategory) => void;
  onBackToHub: () => void;
  healthReport: SmartHealthReport;
  similarClusters: SimilarCluster[];
  shortClipVideos: PhotoItem[];
  blurryPhotos: PhotoItem[];
  screenshotPhotos: PhotoItem[];
  largePhotos: PhotoItem[];
  showGridFileSize?: boolean;
  similaritySensitivity?: SimilaritySensitivity;
  onChangeSimilaritySensitivity?: (mode: SimilaritySensitivity) => void;
  visualAnalysisProgress?: VisualAnalysisProgress | null;
  onReanalyze?: () => void;
  onBatchTrash: (photoIds: string[]) => void;
  onInspect: (
    photo: PhotoItem,
    contextPhotos?: PhotoItem[],
    bestPhotoIds?: Set<string>,
  ) => void;
}

const CATEGORY_TITLES: Record<SmartCategory, string> = {
  similar: '相似照片',
  shortClip: '极短片段',
  blurry: '模糊照片',
  screenshot: '屏幕截图',
  large: '超大文件',
};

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
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="7.5"
          className="text-[#E2ECF7] dark:text-white/10"
        />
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

      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          data-testid="smart-health-score"
          className="text-2xl sm:text-[28px] font-bold font-mono-num leading-none text-[#101828] dark:text-white"
        >
          {score}
        </span>
        <span className="text-[11px] font-semibold text-[#526071] dark:text-[#9AA6B2] mt-1">
          {grade}
        </span>
      </div>
    </div>
  );
}

/** Rainbow Interlocking Ring Icon matching Reference Screenshots 2 & 3 */
function RainbowAIIcon() {
  return (
    <svg viewBox="0 0 36 36" className="w-7 h-7" aria-hidden="true">
      <defs>
        <linearGradient id="rainbowAiGrad1" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FF5E7E" />
          <stop offset="50%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#A855F7" />
        </linearGradient>
        <linearGradient id="rainbowAiGrad2" x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="50%" stopColor="#818CF8" />
          <stop offset="100%" stopColor="#EC4899" />
        </linearGradient>
      </defs>
      <g fill="none" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <rect
          x="9"
          y="9"
          width="18"
          height="18"
          rx="6"
          stroke="url(#rainbowAiGrad1)"
          transform="rotate(0 18 18)"
        />
        <rect
          x="9"
          y="9"
          width="18"
          height="18"
          rx="6"
          stroke="url(#rainbowAiGrad2)"
          transform="rotate(30 18 18)"
        />
        <rect
          x="9"
          y="9"
          width="18"
          height="18"
          rx="6"
          stroke="url(#rainbowAiGrad1)"
          opacity="0.8"
          transform="rotate(60 18 18)"
        />
      </g>
    </svg>
  );
}

function splitBytesDisplay(bytes: number): { value: string; unit: string } {
  const formatted = formatBytes(bytes);
  const parts = formatted.split(' ');
  return { value: parts[0] ?? '0', unit: parts[1] ?? 'B' };
}

export function SmartCleanView({
  detailCategory,
  onOpenCategory,
  onBackToHub,
  healthReport,
  similarClusters,
  shortClipVideos,
  blurryPhotos,
  screenshotPhotos,
  largePhotos,
  showGridFileSize = false,
  similaritySensitivity = 'standard',
  onChangeSimilaritySensitivity,
  visualAnalysisProgress = null,
  onReanalyze,
  onBatchTrash,
  onInspect,
}: SmartCleanViewProps) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [smartIdentified, setSmartIdentified] = useState(false);
  const [showBestModal, setShowBestModal] = useState(false);
  const [sortDesc, setSortDesc] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detailRenderLimit, setDetailRenderLimit] = useState(90);
  const analyzeTimerRef = useRef<number | null>(null);

  const isVisualRunning = Boolean(visualAnalysisProgress?.running);
  const effectiveAnalyzing = isAnalyzing || isVisualRunning;

  useEffect(() => {
    return () => {
      if (analyzeTimerRef.current) window.clearTimeout(analyzeTimerRef.current);
    };
  }, []);

  // Reset detail-page transient selection state when entering/switching category
  useEffect(() => {
    setSelectedIds(new Set());
    setSmartIdentified(false);
    setShowBestModal(false);
    setSortDesc(true);
    setDetailRenderLimit(90);
  }, [detailCategory]);

  // Filter out items the user explicitly clicked "保留全部 / 跳过" on
  const visibleSimilarClusters = useMemo(() => {
    const filtered = similarClusters
      .map((cluster) => ({
        ...cluster,
        photos: cluster.photos.filter((p) => !dismissedIds.has(p.id)),
      }))
      .filter((cluster) => cluster.photos.length >= 2);
    return sortDesc ? filtered : [...filtered].reverse();
  }, [dismissedIds, similarClusters, sortDesc]);

  const visibleShortClips = useMemo(() => {
    const list = shortClipVideos.filter((p) => !dismissedIds.has(p.id));
    return sortDesc ? list : [...list].reverse();
  }, [dismissedIds, shortClipVideos, sortDesc]);

  const visibleBlurry = useMemo(() => {
    const list = blurryPhotos.filter((p) => !dismissedIds.has(p.id));
    return sortDesc ? list : [...list].reverse();
  }, [blurryPhotos, dismissedIds, sortDesc]);

  const visibleScreenshots = useMemo(() => {
    const list = screenshotPhotos.filter((p) => !dismissedIds.has(p.id));
    return sortDesc ? list : [...list].reverse();
  }, [dismissedIds, screenshotPhotos, sortDesc]);

  const visibleLarge = useMemo(() => {
    const list = largePhotos.filter((p) => !dismissedIds.has(p.id));
    return sortDesc ? list : [...list].reverse();
  }, [dismissedIds, largePhotos, sortDesc]);

  const similarTotalCount = useMemo(
    () => visibleSimilarClusters.reduce((s, c) => s + c.photos.length, 0),
    [visibleSimilarClusters],
  );
  const similarReclaimableBytes = useMemo(
    () =>
      visibleSimilarClusters.reduce(
        (s, c) =>
          s +
          c.photos
            .filter((p) => p.id !== c.bestPhotoId)
            .reduce((acc, p) => acc + p.sizeBytes, 0),
        0,
      ),
    [visibleSimilarClusters],
  );

  const shortClipBytes = useMemo(
    () => visibleShortClips.reduce((s, p) => s + p.sizeBytes, 0),
    [visibleShortClips],
  );
  const blurryBytes = useMemo(
    () => visibleBlurry.reduce((s, p) => s + p.sizeBytes, 0),
    [visibleBlurry],
  );
  const screenshotBytes = useMemo(
    () => visibleScreenshots.reduce((s, p) => s + p.sizeBytes, 0),
    [visibleScreenshots],
  );
  const largeBytes = useMemo(
    () => visibleLarge.reduce((s, p) => s + p.sizeBytes, 0),
    [visibleLarge],
  );

  const handleReanalyze = () => {
    if (effectiveAnalyzing) return;
    setDismissedIds(new Set());
    if (onReanalyze) {
      onReanalyze();
      return;
    }
    setIsAnalyzing(true);
    analyzeTimerRef.current = window.setTimeout(() => {
      setIsAnalyzing(false);
    }, 650);
  };

  // ==================== VIEW 1: 智能清理一级首页 (Hub) ====================
  if (!detailCategory) {
    const reclaimableDisplay = splitBytesDisplay(healthReport.reclaimableBytes);
    const analysisPercent =
      visualAnalysisProgress && visualAnalysisProgress.total > 0
        ? Math.min(
            100,
            Math.round(
              (visualAnalysisProgress.analyzed / visualAnalysisProgress.total) * 100,
            ),
          )
        : 0;

    const flatSuggestions: Array<{
      id: Exclude<SmartCategory, 'similar'>;
      title: string;
      subtitle: string;
      bytes: number;
      items: PhotoItem[];
    }> = [
      {
        id: 'shortClip',
        title: '极短片段',
        subtitle: `${visibleShortClips.length} 个 · ≤${SHORT_CLIP_MAX_SECONDS}秒`,
        bytes: shortClipBytes,
        items: visibleShortClips,
      },
      {
        id: 'blurry',
        title: '模糊照片',
        subtitle: `${visibleBlurry.length} 张 · 失焦或手抖`,
        bytes: blurryBytes,
        items: visibleBlurry,
      },
      {
        id: 'screenshot',
        title: '屏幕截图',
        subtitle: `${visibleScreenshots.length} 张 · 含历史与跨机型截屏`,
        bytes: screenshotBytes,
        items: visibleScreenshots,
      },
      {
        id: 'large',
        title: '超大文件',
        subtitle: `${visibleLarge.length} 项 · 占用最多空间`,
        bytes: largeBytes,
        items: visibleLarge,
      },
    ];

    return (
      <div className="max-w-3xl mx-auto px-4 md:px-8 pt-3 md:pt-7 pb-28 md:pb-12 space-y-5">
        {/* Top Row: 智能清理 + 重新分析 */}
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl md:text-3xl font-bold text-[#101828] dark:text-[#F0F6FC] tracking-tight">
            智能清理
          </h1>

          <button
            type="button"
            data-testid="smart-reanalyze-btn"
            onClick={handleReanalyze}
            disabled={effectiveAnalyzing}
            className="frost-card min-h-[40px] px-3.5 py-1.5 rounded-full inline-flex items-center gap-1.5 text-xs md:text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] hover:border-[#14B8A6]/60 transition-all shrink-0 disabled:opacity-75"
          >
            {effectiveAnalyzing ? (
              <Loader2 className="w-4 h-4 text-[#14B8A6] animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#14B8A6]" aria-hidden="true" />
            )}
            <span>
              {isVisualRunning && visualAnalysisProgress && visualAnalysisProgress.total > 0
                ? `分析中 ${analysisPercent}%`
                : effectiveAnalyzing
                  ? '分析中…'
                  : '重新分析'}
            </span>
          </button>
        </div>

        {/* Health Analysis Card */}
        <section
          data-testid="smart-health-card"
          aria-label="相册健康分析"
          className="frost-card rounded-[28px] p-5 md:p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0 space-y-1.5">
              <p className="text-xs md:text-sm font-medium text-[#526071] dark:text-[#9AA6B2]">
                可释放
              </p>
              <div className="flex items-baseline gap-1.5">
                <span
                  data-testid="smart-reclaimable-value"
                  className="text-4xl sm:text-5xl font-extrabold font-mono-num tracking-tight bg-gradient-to-r from-[#14B8A6] via-[#0EA5E9] to-[#2563EB] bg-clip-text text-transparent leading-none"
                >
                  {reclaimableDisplay.value}
                </span>
                <span className="text-lg sm:text-xl font-bold text-[#526071] dark:text-[#9AA6B2]">
                  {reclaimableDisplay.unit}
                </span>
              </div>
              <p className="text-xs md:text-sm text-[#526071] dark:text-[#9AA6B2] pt-0.5">
                {isVisualRunning && visualAnalysisProgress && visualAnalysisProgress.total > 0
                  ? `正在深度分析相似画面与清晰度 (${visualAnalysisProgress.analyzed.toLocaleString()}/${visualAnalysisProgress.total.toLocaleString()})`
                  : effectiveAnalyzing
                    ? '正在重新扫描图库与相似分组…'
                    : healthReport.healthSummary}
              </p>
            </div>

            <HealthScoreDial
              score={healthReport.healthScore}
              grade={healthReport.healthGrade}
              analyzing={effectiveAnalyzing}
            />
          </div>

          {isVisualRunning && visualAnalysisProgress && visualAnalysisProgress.total > 0 && (
            <div
              data-testid="smart-visual-progress"
              className="space-y-1.5"
            >
              <div className="flex items-center justify-between text-[11px] font-medium text-[#0D9488] dark:text-[#2DD4BF]">
                <span>边扫边出结果，可随时点击下方卡片清理</span>
                <span className="font-mono-num">{analysisPercent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#DCE9F8] dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#14B8A6] to-[#2563EB] transition-all duration-200"
                  style={{ width: `${Math.max(2, analysisPercent)}%` }}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-3 divide-x divide-[#DCE6F2]/80 dark:divide-white/10 pt-3 border-t border-[#DCE6F2]/70 dark:border-white/10 text-center">
            <div className="px-2">
              <p
                data-testid="smart-analyzed-count"
                className="text-lg sm:text-xl font-bold font-mono-num text-[#101828] dark:text-white"
              >
                {healthReport.analyzedCount.toLocaleString()}
              </p>
              <p className="text-[11px] sm:text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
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
              <p className="text-[11px] sm:text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
                待处理
              </p>
            </div>
            <div className="px-2">
              <p
                data-testid="smart-ratio-label"
                className="text-lg sm:text-xl font-bold font-mono-num text-[#101828] dark:text-white"
              >
                {healthReport.libraryRatioLabel}
              </p>
              <p className="text-[11px] sm:text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5">
                占图库
              </p>
            </div>
          </div>
        </section>

        {/* Section Title: 清理建议 */}
        <h2 className="text-lg md:text-xl font-bold text-[#101828] dark:text-[#F0F6FC] tracking-tight pt-1">
          清理建议
        </h2>

        {/* Suggestion Card 1: 相似照片 (Tilted Stacked Cluster Preview Card matching Screenshot 1) */}
        <section className="space-y-4">
          <button
            type="button"
            data-testid="smart-cat-similar"
            onClick={() => onOpenCategory('similar')}
            className="w-full text-left frost-card rounded-[26px] p-4 sm:p-5 space-y-4 hover:border-[#14B8A6]/50 transition-all active:scale-[0.99]"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-[#101828] dark:text-white leading-tight">
                  相似照片
                </h3>
                <p className="text-xs text-[#667085] dark:text-[#9AA6B2] font-mono-num mt-1">
                  {visibleSimilarClusters.length} 组 · {similarTotalCount} 张
                </p>
              </div>
              <span className="px-3 py-1 rounded-full bg-[#E6FAF5] dark:bg-[#14B8A6]/20 text-[#0D9488] dark:text-[#2DD4BF] text-xs font-bold font-mono-num inline-flex items-center gap-0.5 shrink-0">
                <span>
                  {visibleSimilarClusters.length > 0
                    ? formatBytes(similarReclaimableBytes)
                    : isVisualRunning
                      ? '识别中…'
                      : '无需清理'}
                </span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            </div>

            {visibleSimilarClusters.length > 0 && (
              <div className="grid grid-cols-3 gap-3 pt-1">
                {visibleSimilarClusters.slice(0, 3).map((cluster) => {
                  const frontPhoto = cluster.photos[0];
                  const backPhoto = cluster.photos[1] ?? frontPhoto;
                  return (
                    <div
                      key={cluster.groupId}
                      className="relative aspect-[3/4] mx-1"
                    >
                      {/* Tilted Back Card */}
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 rounded-2xl overflow-hidden -rotate-6 scale-[0.94] -translate-x-1.5 opacity-80 shadow-xs border border-white/80 dark:border-white/10"
                      >
                        <PhotoMedia photo={backPhoto} thumbnail />
                      </div>
                      {/* Front Card */}
                      <div className="relative w-full h-full rounded-2xl overflow-hidden shadow-md border-2 border-white dark:border-[#1E2530]">
                        <PhotoMedia photo={frontPhoto} thumbnail />
                        <span className="absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-full bg-black/70 text-white text-[10px] font-bold font-mono-num">
                          {cluster.photos.length} 张
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </button>

          {/* Suggestion Cards 2–5: 极短片段, 模糊照片, 屏幕截图, 超大文件 */}
          {flatSuggestions.map((cat) => (
            <button
              key={cat.id}
              type="button"
              data-testid={`smart-cat-${cat.id}`}
              onClick={() => onOpenCategory(cat.id)}
              className="w-full text-left frost-card rounded-[26px] p-4 sm:p-5 space-y-3.5 hover:border-[#14B8A6]/50 transition-all active:scale-[0.99]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-[#101828] dark:text-white leading-tight">
                    {cat.title}
                  </h3>
                  <p className="text-xs text-[#667085] dark:text-[#9AA6B2] font-mono-num mt-1">
                    {cat.subtitle}
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-[#E6FAF5] dark:bg-[#14B8A6]/20 text-[#0D9488] dark:text-[#2DD4BF] text-xs font-bold font-mono-num inline-flex items-center gap-0.5 shrink-0">
                  <span>
                    {cat.items.length > 0
                      ? formatBytes(cat.bytes)
                      : isVisualRunning && cat.id === 'blurry'
                        ? '识别中…'
                        : '无需清理'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
              </div>

              {cat.items.length > 0 && (
                <div className="grid grid-cols-3 gap-2.5">
                  {cat.items.slice(0, 3).map((item) => (
                    <div
                      key={item.id}
                      className="relative aspect-square rounded-2xl overflow-hidden bg-[#E9EFF6] dark:bg-[#1C232D] border border-white/80 dark:border-white/10"
                    >
                      <PhotoMedia photo={item} thumbnail />
                      <div className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/70 to-transparent pointer-events-none" />
                      {cat.id === 'shortClip' && (
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold font-mono-num inline-flex items-center gap-0.5">
                          <Film className="w-2.5 h-2.5" aria-hidden="true" />
                          {formatClipDuration(item.durationSec)}
                        </span>
                      )}
                      {cat.id === 'large' && (
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold font-mono-num">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      )}
                      {cat.id === 'blurry' && (
                        <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-bold font-mono-num">
                          清晰度 {item.sharpnessScore}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </button>
          ))}
        </section>
      </div>
    );
  }

  // ==================== VIEW 2: 二级专属详情页 (Matches Screenshots 2 & 3) ====================
  const currentCategoryItems: PhotoItem[] =
    detailCategory === 'similar'
      ? visibleSimilarClusters.flatMap((c) => c.photos)
      : detailCategory === 'shortClip'
        ? visibleShortClips
        : detailCategory === 'blurry'
          ? visibleBlurry
          : detailCategory === 'screenshot'
            ? visibleScreenshots
            : visibleLarge;

  const currentItemIdSet = new Set(currentCategoryItems.map((p) => p.id));
  const activeSelectedIds = Array.from(selectedIds).filter((id) =>
    currentItemIdSet.has(id),
  );
  const allSelected =
    currentCategoryItems.length > 0 &&
    activeSelectedIds.length === currentCategoryItems.length;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(currentCategoryItems.map((p) => p.id)));
    }
  };

  const handleToggleClusterSelectAll = (clusterIds: string[]) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const isClusterAllSelected =
        clusterIds.length > 0 && clusterIds.every((id) => next.has(id));
      if (isClusterAllSelected) {
        clusterIds.forEach((id) => next.delete(id));
      } else {
        clusterIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleKeepIds = (ids: string[]) => {
    if (ids.length === 0) return;
    setDismissedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const handleDeleteIds = (ids: string[]) => {
    if (ids.length === 0) return;
    onBatchTrash(ids);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  };

  const handleSmartBestPick = () => {
    if (visibleSimilarClusters.length === 0) return;
    const { discardIds } = pickSmartBestPhotoIds(visibleSimilarClusters);
    setSmartIdentified(true);
    setSelectedIds(new Set(discardIds));
    setShowBestModal(true);
  };

  const subtitleLabel =
    detailCategory === 'similar'
      ? `${visibleSimilarClusters.length} 组`
      : `${currentCategoryItems.length} 项`;

  return (
    <div className="min-h-[100dvh] max-w-4xl mx-auto px-3.5 md:px-8 pt-safe pb-28">
      {/* Detail Page Top Floating Bar (Matches Screenshot 2 & 3) */}
      <div className="sticky top-0 z-20 pt-3 pb-3 flex items-center justify-between gap-3">
        <button
          type="button"
          data-testid="smart-detail-back-btn"
          onClick={onBackToHub}
          aria-label="返回智能清理"
          className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white hover:border-[#1677FF]/50 transition-all shrink-0"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="text-center min-w-0">
          <h1 className="text-base md:text-lg font-bold text-[#101828] dark:text-white leading-tight truncate">
            {CATEGORY_TITLES[detailCategory]}
          </h1>
          <p className="text-xs font-mono-num text-[#667085] dark:text-[#9AA6B2]">
            {subtitleLabel}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSortDesc((v) => !v)}
          aria-label={sortDesc ? '当前按时间倒序，点击切换正序' : '当前按时间正序，点击切换倒序'}
          className="frost-card w-11 h-11 rounded-full inline-flex items-center justify-center text-[#101828] dark:text-white transition-all shrink-0"
        >
          <ArrowUpDown className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Similarity Sensitivity Mode Selector (Instant Re-cluster on 相似照片 detail page) */}
      {detailCategory === 'similar' && onChangeSimilaritySensitivity && (
        <div
          data-testid="smart-sensitivity-bar"
          className="frost-card rounded-2xl px-3.5 py-2.5 mb-3.5 flex items-center justify-between gap-2.5"
        >
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#101828] dark:text-white leading-tight">
              识别灵敏度
            </p>
            <p className="text-[11px] text-[#667085] dark:text-[#9AA6B2] truncate mt-0.5">
              {similaritySensitivity === 'burst'
                ? '连拍增强 · 提高同场景微调角度检出率'
                : '标准模式 · 精准匹配连拍与重复画面'}
            </p>
          </div>
          <div
            role="group"
            aria-label="相似照片识别灵敏度"
            className="inline-flex items-center p-0.5 rounded-full bg-[#E9EFF6] dark:bg-white/10 shrink-0"
          >
            <button
              type="button"
              data-testid="sensitivity-standard"
              onClick={() => onChangeSimilaritySensitivity('standard')}
              aria-pressed={similaritySensitivity === 'standard'}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                similaritySensitivity === 'standard'
                  ? 'bg-white dark:bg-[#1E2530] text-[#101828] dark:text-white shadow-xs'
                  : 'text-[#667085] dark:text-[#9AA6B2]'
              }`}
            >
              标准
            </button>
            <button
              type="button"
              data-testid="sensitivity-burst"
              onClick={() => onChangeSimilaritySensitivity('burst')}
              aria-pressed={similaritySensitivity === 'burst'}
              className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
                similaritySensitivity === 'burst'
                  ? 'bg-[#1677FF] text-white shadow-xs'
                  : 'text-[#667085] dark:text-[#9AA6B2]'
              }`}
            >
              连拍增强
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {currentCategoryItems.length === 0 ? (
        <div className="frost-card rounded-[28px] p-10 text-center space-y-3 mt-6">
          <div className="w-14 h-14 rounded-full bg-[#DCFCE7] dark:bg-[#16A34A]/20 text-[#16A34A] dark:text-[#34D399] flex items-center justify-center mx-auto">
            <Check className="w-7 h-7" strokeWidth={2.5} aria-hidden="true" />
          </div>
          <p className="text-base font-bold text-[#101828] dark:text-white">
            该分类已全部处理完毕
          </p>
          <p className="text-xs text-[#667085] dark:text-[#9AA6B2]">
            当前没有待清理的{CATEGORY_TITLES[detailCategory]}
          </p>
          <button
            type="button"
            onClick={onBackToHub}
            className="mt-2 min-h-[42px] px-5 py-2 rounded-full bg-[#1677FF] theme-primary-btn text-white text-sm font-semibold"
          >
            返回智能清理
          </button>
        </div>
      ) : detailCategory === 'similar' ? (
        /* ==================== 相似照片分组卡片列表 (Matches Screenshots 2 & 3) ==================== */
        <div className="space-y-4">
          {visibleSimilarClusters.slice(0, detailRenderLimit).map((cluster) => {
            const clusterIds = cluster.photos.map((p) => p.id);
            const clusterSelectedIds = clusterIds.filter((id) =>
              selectedIds.has(id),
            );
            const hasSelection = clusterSelectedIds.length > 0;
            const clusterAllSelected =
              clusterIds.length > 0 &&
              clusterSelectedIds.length === clusterIds.length;

            return (
              <section
                key={cluster.groupId}
                className="frost-card rounded-[24px] p-3.5 sm:p-4 space-y-3"
              >
                {/* Cluster Header */}
                <div className="flex items-center justify-between gap-1.5 px-0.5">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <h2 className="text-[14px] sm:text-base font-bold font-mono-num text-[#101828] dark:text-white truncate">
                      {cluster.timestampLabel}
                    </h2>
                    <span className="text-[11px] sm:text-xs font-medium font-mono-num text-[#667085] dark:text-[#9AA6B2] shrink-0">
                      {cluster.photos.length} 张
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid={`cluster-select-all-${cluster.groupId}`}
                    onClick={() => handleToggleClusterSelectAll(clusterIds)}
                    aria-pressed={clusterAllSelected}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-95 ${
                      clusterAllSelected
                        ? 'bg-[#1677FF] text-white shadow-xs'
                        : 'bg-[#EFF4FA] dark:bg-white/10 text-[#1677FF] dark:text-[#60A5FA] hover:bg-[#E2ECF7] dark:hover:bg-white/15'
                    }`}
                  >
                    {clusterAllSelected ? '取消全选' : '全选'}
                  </button>
                </div>

                {/* 3-Column Square Grid */}
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {cluster.photos.map((photo) => {
                    const isBest = smartIdentified && photo.id === cluster.bestPhotoId;
                    const isSelected = selectedIds.has(photo.id);

                    return (
                      <div
                        key={photo.id}
                        className="relative aspect-square rounded-xl overflow-hidden bg-[#101828]"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onInspect(
                              photo,
                              cluster.photos,
                              new Set([cluster.bestPhotoId]),
                            )
                          }
                          aria-label={`预览 ${photo.title}`}
                          className="w-full h-full block"
                        >
                          <PhotoMedia photo={photo} thumbnail />
                        </button>

                        {/* Top-Right ✨ 最佳 Badge (Only shown after Smart Best Pick runs) */}
                        {isBest && (
                          <span
                            data-testid={`best-badge-${photo.id}`}
                            className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-black/72 backdrop-blur-xs text-white text-[10px] font-semibold inline-flex items-center gap-0.5 pointer-events-none"
                          >
                            <Sparkles className="w-2.5 h-2.5 text-[#FDE047]" aria-hidden="true" />
                            <span>最佳</span>
                          </span>
                        )}

                        {/* Optional file size badge when gridShowFileSize === 'all' */}
                        {showGridFileSize && (
                          <span className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px] font-mono-num font-semibold pointer-events-none">
                            {formatBytes(photo.sizeBytes)}
                          </span>
                        )}

                        {/* Bottom-Right Selection Circle */}
                        <button
                          type="button"
                          onClick={() => toggleSelect(photo.id)}
                          aria-label={isSelected ? `取消选中 ${photo.title}` : `选中 ${photo.title}`}
                          aria-pressed={isSelected}
                          className={`absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${
                            isSelected
                              ? 'bg-[#64748B]/90 border-white text-white shadow-sm'
                              : 'bg-black/25 border-white/90 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5" strokeWidth={2.8} aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Card Footer: 保留全部 (default) OR 保留全部 | 删除已选 (when selected) */}
                <div className="pt-2 border-t border-[#EAECF0]/80 dark:border-white/10 flex items-center justify-around gap-2">
                  <button
                    type="button"
                    onClick={() => handleKeepIds(clusterIds)}
                    className="flex-1 min-h-[38px] rounded-xl text-xs sm:text-sm font-medium text-[#667085] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>保留全部</span>
                  </button>

                  {hasSelection && (
                    <>
                      <span className="w-px h-4 bg-[#E4E7EC] dark:bg-white/15" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => handleDeleteIds(clusterSelectedIds)}
                        className="flex-1 min-h-[38px] rounded-xl text-xs sm:text-sm font-semibold text-[#D93848] hover:bg-[#FFF0F1] dark:hover:bg-[#D93848]/15 inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                        <span>删除已选</span>
                      </button>
                    </>
                  )}
                </div>
              </section>
            );
          })}
          {visibleSimilarClusters.length > detailRenderLimit && (
            <button
              type="button"
              onClick={() => setDetailRenderLimit((n) => n + 50)}
              className="w-full min-h-[44px] rounded-2xl frost-card text-sm font-semibold text-[#1677FF] hover:border-[#1677FF]/50 transition-all"
            >
              加载更多相似分组（剩余 {visibleSimilarClusters.length - detailRenderLimit} 组）
            </button>
          )}
        </div>
      ) : (
        /* ==================== 其余分类统一二级网格 (极短片段 / 模糊 / 截屏 / 超大文件) ==================== */
        <section className="frost-card rounded-[24px] p-3.5 sm:p-4 space-y-3">
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5">
            {currentCategoryItems.slice(0, detailRenderLimit).map((photo) => {
              const isSelected = selectedIds.has(photo.id);
              return (
                <div
                  key={photo.id}
                  data-testid={
                    detailCategory === 'shortClip'
                      ? `short-clip-card-${photo.id}`
                      : undefined
                  }
                  className="relative aspect-square rounded-xl overflow-hidden bg-[#101828]"
                >
                  <button
                    type="button"
                    onClick={() => onInspect(photo, currentCategoryItems)}
                    aria-label={`预览 ${photo.title}`}
                    className="w-full h-full block"
                  >
                    <PhotoMedia photo={photo} thumbnail />
                  </button>

                  <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />

                  {detailCategory === 'shortClip' && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/68 text-white text-[10px] font-bold font-mono-num inline-flex items-center gap-0.5 pointer-events-none">
                      <Film className="w-2.5 h-2.5" aria-hidden="true" />
                      {formatClipDuration(photo.durationSec)}
                    </span>
                  )}

                  {detailCategory === 'blurry' && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-black/68 text-white text-[10px] font-bold font-mono-num pointer-events-none">
                      清晰 {photo.sharpnessScore}
                    </span>
                  )}

                  <span className="absolute bottom-1.5 left-1.5 right-10 text-white text-[10px] font-mono-num font-semibold truncate pointer-events-none">
                    {formatBytes(photo.sizeBytes)}
                  </span>

                  <button
                    type="button"
                    onClick={() => toggleSelect(photo.id)}
                    aria-label={isSelected ? `取消选中 ${photo.title}` : `选中 ${photo.title}`}
                    aria-pressed={isSelected}
                    className={`absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all ${
                      isSelected
                        ? 'bg-[#1677FF] border-white text-white shadow-sm'
                        : 'bg-black/25 border-white/90 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" strokeWidth={2.8} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
          {currentCategoryItems.length > detailRenderLimit && (
            <button
              type="button"
              onClick={() => setDetailRenderLimit((n) => n + 90)}
              className="w-full min-h-[42px] rounded-xl bg-[#EFF4FA] dark:bg-white/8 text-xs sm:text-sm font-semibold text-[#1677FF] transition-colors"
            >
              加载更多（已显示 {detailRenderLimit} / {currentCategoryItems.length} 项）
            </button>
          )}
        </section>
      )}

      {/* Floating Rainbow AI Smart Best-Pick Button (Only on 相似照片 detail page) */}
      {detailCategory === 'similar' && visibleSimilarClusters.length > 0 && (
        <button
          type="button"
          data-testid="smart-best-pick-btn"
          onClick={handleSmartBestPick}
          aria-label="智能识别并保留每组最佳照片"
          title="智能识别并保留每组最佳照片"
          className="fixed bottom-24 right-4 md:right-8 z-30 w-14 h-14 rounded-full frost-card shadow-[0_8px_28px_rgba(16,24,40,0.18)] border border-white/90 dark:border-white/15 flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
        >
          <RainbowAIIcon />
        </button>
      )}

      {/* Detail Page Floating Bottom Action Bar (Matches Screenshots 2 & 3) */}
      {currentCategoryItems.length > 0 && (
        <div
          data-testid="smart-detail-bottom-bar"
          className="fixed bottom-3 left-3 right-3 z-30 pb-safe pointer-events-none"
        >
          <div className="max-w-md mx-auto flex items-center justify-between gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={handleToggleSelectAll}
              className="frost-card min-h-[46px] px-4 rounded-full text-sm font-semibold text-[#101828] dark:text-white shadow-md active:scale-95 transition-all shrink-0"
            >
              {allSelected ? '取消全选' : '全选'}
            </button>

            <div className="frost-card min-h-[46px] px-4 rounded-full inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-white shadow-md">
              <span data-testid="smart-selected-count" className="font-mono-num">
                已选择 {activeSelectedIds.length} 项
              </span>
              {activeSelectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  aria-label="清空已选"
                  className="w-5 h-5 rounded-full hover:bg-black/10 dark:hover:bg-white/15 inline-flex items-center justify-center text-[#667085] dark:text-[#9AA6B2]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="smart-detail-delete-btn"
              disabled={activeSelectedIds.length === 0}
              onClick={() => handleDeleteIds(activeSelectedIds)}
              aria-label={`删除已选 ${activeSelectedIds.length} 项`}
              className={`w-[46px] h-[46px] rounded-full inline-flex items-center justify-center shadow-md active:scale-95 transition-all disabled:opacity-40 shrink-0 ${
                activeSelectedIds.length > 0
                  ? 'bg-[#D93848] text-white'
                  : 'frost-card text-[#667085] dark:text-[#9AA6B2]'
              }`}
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Smart Best-Pick Confirmation Modal (Matches Screenshot 3) */}
      {showBestModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="smart-best-modal-title"
          data-testid="smart-best-modal"
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-6"
          onClick={() => setShowBestModal(false)}
        >
          <div
            className="w-full max-w-[300px] rounded-[28px] bg-white/92 dark:bg-[#1E2530]/95 backdrop-blur-2xl border border-white/80 dark:border-white/12 shadow-2xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-1.5">
              <h3
                id="smart-best-modal-title"
                className="text-lg font-bold text-[#101828] dark:text-white"
              >
                识别成功
              </h3>
              <p className="text-sm text-[#475467] dark:text-[#C9D1D9]">
                已为每组照片保留最佳照片
              </p>
            </div>

            <button
              type="button"
              data-testid="smart-best-modal-confirm"
              onClick={() => setShowBestModal(false)}
              className="w-full min-h-[48px] rounded-full bg-[#E4E7EC] hover:bg-[#D0D5DD] dark:bg-white/15 dark:hover:bg-white/25 text-[#101828] dark:text-white text-sm font-bold transition-colors"
            >
              确定
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
