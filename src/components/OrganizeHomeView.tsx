import { useMemo } from 'react';
import {
  ArrowDownUp,
  ChevronRight,
  CircleDot,
  Image as ImageIcon,
  Layers,
  ListFilter,
  Scan,
  Shuffle,
  Trash2,
  Video,
} from 'lucide-react';
import type {
  AlbumSummary,
  CleanupStats,
  DeckFilter,
  MediaType,
  OrganizeFilterState,
  OrganizeSubMode,
  PhotoItem,
  SortDirection,
  YearMonthGroup,
} from '../types/photo';
import {
  DEFAULT_ORGANIZE_FILTER,
  describeOrganizeFilter,
  formatBytes,
  formatProgressPercent,
  isPureAllFilter,
  toggleOrganizeMediaType,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface OrganizeHomeViewProps {
  subMode: OrganizeSubMode;
  organizeFilter: OrganizeFilterState;
  sortDirection: SortDirection;
  yearMonthGroups: YearMonthGroup[];
  albums: AlbumSummary[];
  onThisDayPhotos: PhotoItem[];
  filteredTotalCount: number;
  filteredReviewedCount: number;
  stats: CleanupStats;
  onChangeSubMode: (mode: OrganizeSubMode) => void;
  onChangeOrganizeFilter: (
    updater:
      | OrganizeFilterState
      | ((prev: OrganizeFilterState) => OrganizeFilterState),
  ) => void;
  onToggleSortDirection: () => void;
  onOpenSwipeDeck: (filter: DeckFilter) => void;
  onOpenTrash: () => void;
  onGoToCompress: () => void;
}

const MEDIA_TYPE_BUTTONS: Array<{
  type: MediaType;
  label: string;
  Icon: typeof ImageIcon;
}> = [
  { type: 'photo', label: '照片', Icon: ImageIcon },
  { type: 'live', label: '实况照片', Icon: CircleDot },
  { type: 'video', label: '视频', Icon: Video },
  { type: 'screenshot', label: '截屏', Icon: Scan },
];

/** Crossed-out stacked album icon matching "不在相簿中" */
function ExcludeAlbumIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7 5h10" />
      <path d="M5.5 8.5h13" />
      <rect x="4" y="11" width="16" height="9" rx="2" />
      <path d="M3 4l18 17" />
    </svg>
  );
}

/** Crossed-out heart icon matching "不在个人收藏中" */
function ExcludeFavoriteIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M19.5 12.6C21 11 21.5 9.2 21.5 7.7A4.7 4.7 0 0 0 12 5.3a4.7 4.7 0 0 0-9.5 2.4c0 4.5 5.4 8.6 9.5 11.8 1.5-1.2 3.2-2.5 4.7-4" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

/** Bright green scalloped seal checkmark badge for completed folders */
function CompletedSealBadge({ size = 'md' }: { size?: 'md' | 'sm' }) {
  const dim = size === 'md' ? 'w-12 h-12 sm:w-13 sm:h-13' : 'w-11 h-11';
  return (
    <span
      data-testid="completed-folder-badge"
      aria-hidden="true"
      className="absolute inset-0 bg-black/22 flex items-center justify-center pointer-events-none"
    >
      <svg
        viewBox="0 0 48 48"
        className={`${dim} drop-shadow-md`}
        fill="none"
      >
        <path
          d="M24 3.5c2.2 0 4.1 1.4 5 3.3 1.9-.9 4.3-.6 5.9.9 1.6 1.6 1.9 4 .9 5.9 1.9.9 3.3 2.8 3.3 5s-1.4 4.1-3.3 5c.9 1.9.6 4.3-.9 5.9-1.6 1.6-4 1.9-5.9.9-.9 1.9-2.8 3.3-5 3.3s-4.1-1.4-5-3.3c-1.9.9-4.3.6-5.9-.9-1.6-1.6-1.9-4-.9-5.9-1.9-.9-3.3-2.8-3.3-5s1.4-4.1 3.3-5c-.9-1.9-.6-4.3.9-5.9 1.6-1.6 4-1.9 5.9-.9.9-1.9 2.8-3.3 5-3.3Z"
          fill="#22D15A"
        />
        <path
          d="M17.5 24.4l4.4 4.4 8.8-9.2"
          stroke="#0F172A"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function OrganizeHomeView({
  subMode,
  organizeFilter,
  sortDirection,
  yearMonthGroups,
  albums,
  onThisDayPhotos,
  filteredTotalCount,
  filteredReviewedCount,
  stats,
  onChangeSubMode,
  onChangeOrganizeFilter,
  onToggleSortDirection,
  onOpenSwipeDeck,
  onOpenTrash,
  onGoToCompress,
}: OrganizeHomeViewProps) {
  const filterDesc = useMemo(
    () => describeOrganizeFilter(organizeFilter),
    [organizeFilter],
  );
  const pureAll = isPureAllFilter(organizeFilter);

  const percentDisplay = formatProgressPercent(
    filteredReviewedCount,
    filteredTotalCount,
  );
  const numericPercent =
    filteredTotalCount > 0
      ? Math.min(100, Math.max(0, (filteredReviewedCount / filteredTotalCount) * 100))
      : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-24 md:pb-12 space-y-5 md:space-y-6">
      {/* Top Floating Control Strip: Pending Compress | 日期 相簿 随机 | Trash */}
      <div className="flex items-center justify-between gap-2.5 sm:gap-4">
        <button
          type="button"
          onClick={onGoToCompress}
          aria-label={`前往压缩，待瘦身 ${stats.uncompressedCount} 项`}
          className="frost-card min-h-[44px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] hover:border-[#1677FF]/50 transition-all shrink-0"
        >
          <ArrowDownUp className="w-4 h-4 text-[#101828] dark:text-[#93C5FD]" aria-hidden="true" />
          <span className="font-mono-num">{stats.uncompressedCount}</span>
        </button>

        {/* Center 3-segment mode pill: 日期 | 相簿 | 随机 */}
        <div
          role="tablist"
          aria-label="整理模式切换"
          className="frost-card p-1 rounded-full inline-flex items-center gap-1"
        >
          {(
            [
              { id: 'date', label: '日期' },
              { id: 'album', label: '相簿' },
              { id: 'random', label: '随机' },
            ] as const
          ).map((item) => {
            const active = subMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeSubMode(item.id)}
                className={`min-h-[40px] px-3.5 sm:px-5 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${
                  active
                    ? 'bg-[#E5ECF5] dark:bg-[#263242] text-[#101828] dark:text-white shadow-xs'
                    : 'text-[#526071] dark:text-[#9AA6B2] hover:text-[#101828] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onOpenTrash}
          aria-label={`打开回收站，当前 ${stats.trashedCount} 项`}
          className="frost-card min-h-[44px] px-3.5 py-2 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] hover:border-[#E53945]/50 transition-all shrink-0"
        >
          <Trash2
            className={`w-4 h-4 ${
              stats.trashedCount > 0
                ? 'text-[#E53945]'
                : 'text-[#101828] dark:text-[#9AA6B2]'
            }`}
            aria-hidden="true"
          />
          <span data-testid="topbar-trash-count" className="font-mono-num">
            {stats.trashedCount}
          </span>
        </button>
      </div>

      {/* Hero Summary Row: Progress Card + On This Day Card */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] gap-4 md:gap-5 items-stretch">
        {/* Progress Frosted Card */}
        <section
          aria-label="相册整理总进度"
          className="frost-card rounded-[28px] p-4 sm:p-6 flex flex-col justify-between gap-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-baseline gap-0.5 shrink-0">
              <span
                data-testid="organize-progress-percent"
                className="text-4xl md:text-5xl font-bold tracking-tight font-mono-num text-[#101828] dark:text-white"
              >
                {percentDisplay}
              </span>
              <span className="text-lg md:text-xl font-bold text-[#101828] dark:text-white">
                %
              </span>
            </div>

            <div className="text-right min-w-0">
              <p
                data-testid="organize-filter-summary"
                className={`text-xs sm:text-sm font-semibold leading-snug break-words ${
                  filterDesc.isFiltered
                    ? 'text-[#2563EB] dark:text-[#60A5FA]'
                    : 'text-[#101828] dark:text-[#F0F6FC]'
                }`}
              >
                {filterDesc.text}
              </p>
              <p
                data-testid="organize-progress-count"
                className="text-xs md:text-sm text-[#667085] dark:text-[#9AA6B2] mt-1"
              >
                已整理{' '}
                <strong className="font-mono-num font-bold text-[#1677FF]">
                  {filteredReviewedCount.toLocaleString()}
                </strong>{' '}
                / <span className="font-mono-num">{filteredTotalCount.toLocaleString()}</span>
              </p>
            </div>
          </div>

          {/* Progress bar with subtle leading dot indicator */}
          <div className="relative h-2.5 rounded-full bg-[#DCE4EE] dark:bg-white/10 overflow-hidden">
            {numericPercent > 0 && (
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#60A5FA] to-[#1677FF] transition-all duration-300 flex items-center justify-end"
                style={{ width: `${Math.max(3, numericPercent)}%` }}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-[#3B82F6] ring-2 ring-[#BFDBFE]/80 shrink-0" />
              </div>
            )}
          </div>

          {/* 7 Filter Icons (All + 4 Multi-Select Types + 2 Exclusions) + Right Sort Button — always 1 clean row */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-2 pt-0.5">
            <div
              role="group"
              aria-label="筛选条件（支持单选与复选）"
              className="flex items-center gap-1.5 sm:gap-2 flex-nowrap"
            >
              {/* Icon 1: 全部照片 (Blue ONLY when pure unfiltered; click resets all filters) */}
              <button
                type="button"
                data-testid="filter-all"
                aria-pressed={pureAll}
                aria-label="全部照片（清空筛选）"
                title="全部照片（清空所有筛选）"
                onClick={() => onChangeOrganizeFilter(DEFAULT_ORGANIZE_FILTER)}
                className={`w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] ${
                  pureAll
                    ? 'bg-[#DCEBFF] dark:bg-[#1677FF]/25 text-[#1677FF]'
                    : 'bg-[#E9EFF7] dark:bg-white/8 text-[#101828] dark:text-[#B8C4D0] hover:bg-[#DDE7F4] dark:hover:bg-white/14'
                }`}
              >
                <Layers className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
              </button>

              {/* Icons 2-5: 照片 / 实况照片 / 视频 / 截屏 (Independent multi-select or single-select) */}
              {MEDIA_TYPE_BUTTONS.map(({ type, label, Icon }) => {
                const active = organizeFilter.mediaTypes.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    data-testid={`filter-type-${type}`}
                    aria-pressed={active}
                    aria-label={label}
                    title={`${label}（可单选或复选）`}
                    onClick={() =>
                      onChangeOrganizeFilter((prev) =>
                        toggleOrganizeMediaType(prev, type),
                      )
                    }
                    className={`w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] ${
                      active
                        ? 'bg-[#DCEBFF] dark:bg-[#1677FF]/25 text-[#1677FF]'
                        : 'bg-[#E9EFF7] dark:bg-white/8 text-[#101828] dark:text-[#B8C4D0] hover:bg-[#DDE7F4] dark:hover:bg-white/14'
                    }`}
                  >
                    <Icon className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
                  </button>
                );
              })}

              {/* Icon 6: 不在相簿中 (Independent red exclusion toggle) */}
              <button
                type="button"
                data-testid="filter-exclude-album"
                aria-pressed={organizeFilter.excludeInAlbum}
                aria-label="不在相簿中"
                title="不在相簿中（排除已归入自建相簿的项）"
                onClick={() =>
                  onChangeOrganizeFilter((prev) => ({
                    ...prev,
                    excludeInAlbum: !prev.excludeInAlbum,
                  }))
                }
                className={`w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E53945] ${
                  organizeFilter.excludeInAlbum
                    ? 'bg-[#FCE3E5] dark:bg-[#E53945]/25 text-[#DC2626] dark:text-[#F87171]'
                    : 'bg-[#E9EFF7] dark:bg-white/8 text-[#101828] dark:text-[#B8C4D0] hover:bg-[#DDE7F4] dark:hover:bg-white/14'
                }`}
              >
                <ExcludeAlbumIcon className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
              </button>

              {/* Icon 7: 不在个人收藏中 (Independent red exclusion toggle) */}
              <button
                type="button"
                data-testid="filter-exclude-favorite"
                aria-pressed={organizeFilter.excludeFavorite}
                aria-label="不在个人收藏中"
                title="不在个人收藏中（排除已收藏的项）"
                onClick={() =>
                  onChangeOrganizeFilter((prev) => ({
                    ...prev,
                    excludeFavorite: !prev.excludeFavorite,
                  }))
                }
                className={`w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E53945] ${
                  organizeFilter.excludeFavorite
                    ? 'bg-[#FCE3E5] dark:bg-[#E53945]/25 text-[#DC2626] dark:text-[#F87171]'
                    : 'bg-[#E9EFF7] dark:bg-white/8 text-[#101828] dark:text-[#B8C4D0] hover:bg-[#DDE7F4] dark:hover:bg-white/14'
                }`}
              >
                <ExcludeFavoriteIcon className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" />
              </button>
            </div>

            {/* Far-right Sort Direction Toggle Button (≡) */}
            <button
              type="button"
              data-testid="sort-direction-toggle"
              onClick={onToggleSortDirection}
              aria-label={
                sortDirection === 'desc'
                  ? '当前按时间倒序，点击切换为正序'
                  : '当前按时间正序，点击切换为倒序'
              }
              title={sortDirection === 'desc' ? '时间倒序（最新在前）' : '时间正序（最早在前）'}
              className={`w-[34px] h-[34px] sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] ${
                sortDirection === 'asc'
                  ? 'bg-[#DCEBFF] dark:bg-[#1677FF]/25 text-[#1677FF]'
                  : 'bg-[#E9EFF7] dark:bg-white/8 text-[#101828] dark:text-[#B8C4D0] hover:bg-[#DDE7F4] dark:hover:bg-white/14'
              }`}
            >
              <ListFilter className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
            </button>
          </div>
        </section>

        {/* Right Column: 那年今日 Card + Quick Space Summary */}
        <div className="flex flex-col gap-4 justify-between">
          <button
            type="button"
            onClick={() =>
              onOpenSwipeDeck({
                mode: 'onThisDay',
                includeReviewed: true,
              })
            }
            className="frost-card rounded-[24px] p-4 md:p-5 flex items-center justify-between gap-4 text-left hover:border-[#1677FF]/50 transition-all group flex-1"
          >
            <div className="flex items-center gap-4 min-w-0">
              {/* 3 Stacked Mini Cover Thumbnails */}
              <div className="relative w-20 h-14 shrink-0" aria-hidden="true">
                {onThisDayPhotos.slice(0, 3).map((item, idx) => (
                  <div
                    key={item.id}
                    style={{
                      left: `${idx * 14}px`,
                      top: idx === 1 ? '0px' : '4px',
                      zIndex: idx === 1 ? 10 : idx,
                      transform:
                        idx === 0
                          ? 'rotate(-6deg)'
                          : idx === 2
                            ? 'rotate(6deg)'
                            : 'none',
                    }}
                    className="absolute w-12 h-12 rounded-xl overflow-hidden border-2 border-white dark:border-[#161B22] shadow-sm bg-[#DCE6F2]"
                  >
                    <PhotoMedia photo={item} thumbnail />
                  </div>
                ))}
              </div>

              <div className="min-w-0">
                <h2 className="text-base md:text-lg font-bold text-[#101828] dark:text-white">
                  那年今日
                </h2>
                <p className="text-xs md:text-sm text-[#526071] dark:text-[#9AA6B2] mt-0.5">
                  去年的今天 ·{' '}
                  <span className="font-mono-num">{onThisDayPhotos.length}</span> 张
                </p>
              </div>
            </div>

            <ChevronRight
              className="w-5 h-5 text-[#667085] dark:text-[#9AA6B2] group-hover:translate-x-0.5 transition-transform shrink-0"
              aria-hidden="true"
            />
          </button>

          {/* Compact Space Saved Ledger */}
          <div className="frost-card rounded-[24px] px-5 py-3.5 flex items-center justify-between gap-4 text-xs md:text-sm">
            <div>
              <span className="text-[#526071] dark:text-[#9AA6B2]">累计已省空间</span>
              <p className="text-base md:text-lg font-bold font-mono-num text-[#16A34A] mt-0.5">
                {formatBytes(
                  stats.permanentlyFreedBytes + stats.totalCompressedSavedBytes,
                )}
              </p>
            </div>
            <div className="text-right">
              <span className="text-[#526071] dark:text-[#9AA6B2]">待清理回收站</span>
              <p className="text-base md:text-lg font-bold font-mono-num text-[#E53945] mt-0.5">
                {formatBytes(stats.trashedBytes)}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area by Sub-Mode: 日期 | 相簿 | 随机 */}
      {subMode === 'date' && (
        <div className="space-y-7">
          {yearMonthGroups.length > 0 ? (
            yearMonthGroups.map((yearGroup) => (
              <section key={yearGroup.yearKey} className="space-y-3.5">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-[#101828] dark:text-white">
                  {yearGroup.yearLabel}
                </h2>

                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 md:gap-4">
                  {yearGroup.months.map((month) => (
                    <button
                      key={month.monthKey}
                      type="button"
                      data-testid={`month-card-${month.monthKey}`}
                      aria-label={`整理 ${month.monthLabel}，共 ${month.totalCount} 项${
                        month.isCompleted ? '（已完成）' : `，待整理 ${month.unreviewedCount} 项`
                      }`}
                      onClick={() =>
                        onOpenSwipeDeck({
                          mode: 'month',
                          value: month.monthKey,
                          organizeFilter,
                          includeReviewed: month.isCompleted,
                        })
                      }
                      className="group relative aspect-square rounded-[22px] overflow-hidden bg-[#DCE6F2] dark:bg-[#1C232D] shadow-sm hover:shadow-md transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1677FF] text-left"
                    >
                      <PhotoMedia
                        photo={month.coverPhoto}
                        thumbnail
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />

                      {/* Measured contrast scrims top & bottom */}
                      <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-transparent to-black/75 pointer-events-none" />

                      <span className="absolute top-2.5 left-3 text-base md:text-lg font-bold text-white drop-shadow-sm">
                        {month.monthNumberLabel}
                      </span>

                      {month.isCompleted && <CompletedSealBadge size="md" />}

                      <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-mono-num font-semibold text-white drop-shadow-xs">
                        <span>{month.totalCount}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ))
          ) : (
            <div className="frost-card rounded-3xl p-10 text-center space-y-2">
              <p className="text-base font-semibold text-[#101828] dark:text-white">
                当前筛选下暂无媒体文件
              </p>
              <button
                type="button"
                onClick={() => onChangeOrganizeFilter(DEFAULT_ORGANIZE_FILTER)}
                className="text-sm font-semibold text-[#1677FF] hover:underline"
              >
                恢复查看全部照片
              </button>
            </div>
          )}
        </div>
      )}

      {subMode === 'album' && (
        <section className="space-y-4">
          <h2 className="text-xl md:text-2xl font-bold text-[#101828] dark:text-white">
            相簿列表
          </h2>
          {albums.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 md:gap-5">
              {albums.map((album) => (
                <button
                  key={album.album}
                  type="button"
                  aria-label={`进入相簿 ${album.album}，共 ${album.totalCount} 项`}
                  onClick={() =>
                    onOpenSwipeDeck({
                      mode: 'album',
                      value: album.album,
                      organizeFilter,
                      includeReviewed: album.isCompleted,
                    })
                  }
                  className="frost-card rounded-[24px] overflow-hidden text-left group hover:border-[#1677FF]/50 transition-all"
                >
                  <div className="relative aspect-[4/3] bg-[#DCE6F2] dark:bg-[#1C232D]">
                    <PhotoMedia
                      photo={album.coverPhoto}
                      thumbnail
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                    {album.isCompleted && <CompletedSealBadge size="sm" />}
                  </div>
                  <div className="p-4">
                    <h3 className="text-base font-bold text-[#101828] dark:text-white truncate">
                      {album.album}
                    </h3>
                    <p className="text-xs text-[#526071] dark:text-[#9AA6B2] font-mono-num mt-1">
                      {album.totalCount} 项 · {formatBytes(album.totalBytes)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="frost-card rounded-3xl p-10 text-center space-y-2">
              <p className="text-base font-semibold text-[#101828] dark:text-white">
                当前筛选下暂无相簿
              </p>
              <button
                type="button"
                onClick={() => onChangeOrganizeFilter(DEFAULT_ORGANIZE_FILTER)}
                className="text-sm font-semibold text-[#1677FF] hover:underline"
              >
                恢复查看全部照片
              </button>
            </div>
          )}
        </section>
      )}

      {subMode === 'random' && (
        <section className="frost-card rounded-[28px] p-6 md:p-10 text-center max-w-2xl mx-auto space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-[#E9F2FF] dark:bg-[#1677FF]/20 text-[#1677FF] flex items-center justify-center mx-auto">
            <Shuffle className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl md:text-2xl font-bold text-[#101828] dark:text-white">
              随机回顾整理
            </h2>
            <p className="text-sm text-[#526071] dark:text-[#9AA6B2] max-w-md mx-auto leading-relaxed">
              打破时间线顺序，随机抽取未整理的照片与视频进行滑卡筛选，边重温回忆边轻松清理冗余废片。
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onOpenSwipeDeck({
                mode: 'random',
                organizeFilter,
                includeReviewed: stats.unreviewedCount === 0,
              })
            }
            className="min-h-[48px] px-7 py-3 rounded-full bg-[#1677FF] hover:bg-[#0E64DE] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md transition-all active:scale-[0.98]"
          >
            <Shuffle className="w-4 h-4" aria-hidden="true" />
            <span>开始随机滑卡 ({stats.unreviewedCount} 项待整理)</span>
          </button>
        </section>
      )}
    </div>
  );
}
