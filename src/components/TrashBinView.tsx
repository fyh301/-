import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Expand,
  RotateCcw,
  Trash2,
  Video,
} from 'lucide-react';
import type { CleanupStats, PhotoItem } from '../types/photo';
import {
  formatBytes,
  formatDuration,
  formatShortDate,
} from '../utils/photoEngine';
import { PhotoMedia } from './PhotoMedia';

interface TrashBinViewProps {
  trashedPhotos: PhotoItem[];
  stats: CleanupStats;
  isNativeAndroid?: boolean;
  onBack?: () => void;
  onRestore: (photoIds: string[]) => void;
  onEmptyTrash: () => void;
  onInspect: (photo: PhotoItem) => void;
  onResetDemo: () => void;
}

export function TrashBinView({
  trashedPhotos,
  stats,
  isNativeAndroid = false,
  onBack,
  onRestore,
  onEmptyTrash,
  onInspect,
  onResetDemo,
}: TrashBinViewProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 pt-4 md:pt-7 pb-28 md:pb-12 space-y-5">
      {onBack && (
        <div>
          <button
            type="button"
            onClick={onBack}
            className="frost-card min-h-[42px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] hover:bg-white/95 dark:hover:bg-[#1E2530] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>返回</span>
          </button>
        </div>
      )}

      {/* Header & Reclaim Summary */}
      <div className="frost-card rounded-3xl p-5 md:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <h1 className="text-2xl md:text-3xl font-bold text-[#101828] dark:text-[#F0F6FC] tracking-tight">
            待清理回收站
          </h1>
          <p className="text-sm text-[#526071] dark:text-[#9AA6B2]">
            确认删除后仅移入手机系统相册「最近删除」（保留 30 天）；如需彻底删除释放磁盘，请后续前往系统相册手动清空。
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs md:text-sm text-[#526071] dark:text-[#9AA6B2]">
            <span>
              待移入最近删除：
              <strong
                data-testid="trash-reclaimable-bytes"
                className="font-mono-num text-[#D93848] ml-1"
              >
                {formatBytes(stats.trashedBytes)}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              已移入系统最近删除：
              <strong
                data-testid="trash-cumulative-freed"
                className="font-mono-num text-[#16A34A] dark:text-[#34D399] ml-1"
              >
                {formatBytes(stats.permanentlyFreedBytes)}
              </strong>
              （{stats.permanentlyDeletedCount} 项）
            </span>
            {stats.totalCompressedSavedBytes > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  压缩另省：
                  <strong className="font-mono-num text-[#1677FF] ml-1">
                    {formatBytes(stats.totalCompressedSavedBytes)}
                  </strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {trashedPhotos.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onRestore(trashedPhotos.map((p) => p.id))}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-[#101828] dark:text-[#F0F6FC] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>全部还原</span>
              </button>

              <button
                type="button"
                data-testid="move-to-system-trash-btn"
                onClick={() => setConfirmOpen(true)}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D93848] hover:bg-[#BE2A39] text-white text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>移入系统「最近删除」 ({formatBytes(stats.trashedBytes)})</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Trash Photo Grid */}
      {trashedPhotos.length > 0 ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {trashedPhotos.map((photo) => (
            <article
              key={photo.id}
              className="frost-card rounded-2xl overflow-hidden flex flex-col"
            >
              <div className="relative aspect-[3/4] bg-[#E9EFF6] dark:bg-[#1C2330]">
                <PhotoMedia photo={photo} thumbnail={photo.isScreenshot} />
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 to-transparent pointer-events-none" />
                <button
                  type="button"
                  onClick={() => onInspect(photo)}
                  aria-label={`预览待删项目 ${photo.title}`}
                  className="absolute top-2 right-2 min-w-[40px] min-h-[40px] rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center transition-colors"
                >
                  <Expand className="w-4 h-4" aria-hidden="true" />
                </button>
                {photo.mediaType === 'video' && photo.durationSec && (
                  <span className="absolute left-2.5 top-2.5 px-2 py-0.5 rounded-md bg-black/55 text-white text-[11px] font-mono-num inline-flex items-center gap-1 pointer-events-none">
                    <Video className="w-3 h-3" aria-hidden="true" />
                    {formatDuration(photo.durationSec)}
                  </span>
                )}
                <span className="absolute left-3 bottom-2 text-xs font-mono-num font-semibold text-white pointer-events-none">
                  {formatBytes(photo.sizeBytes)}
                </span>
              </div>

              <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#101828] dark:text-[#F0F6FC] truncate">
                    {photo.title}
                  </h2>
                  <p className="text-xs text-[#667085] dark:text-[#9AA6B2] mt-0.5 font-mono-num">
                    {formatShortDate(photo.takenAt)} · {photo.album}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onRestore([photo.id])}
                  aria-label={`还原 ${photo.title}`}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-[#101828] dark:text-[#F0F6FC] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>还原到相册</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="frost-card rounded-3xl p-10 md:p-14 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#E8F8EE] dark:bg-[#16A34A]/20 text-[#16A34A] dark:text-[#34D399] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-bold text-[#101828] dark:text-[#F0F6FC]">
              回收站已处理完毕
            </h2>
            <p className="text-sm text-[#526071] dark:text-[#9AA6B2] max-w-md mx-auto">
              {stats.permanentlyDeletedCount > 0
                ? `已将 ${stats.permanentlyDeletedCount} 项（${formatBytes(stats.permanentlyFreedBytes)}）移入系统相册「最近删除」，如需彻底清理请前往手机系统相册清空。`
                : '当前没有待清理的项目。你可以在「整理」中上滑删除，或在「智能清理」中批量勾选。'}
            </p>
          </div>
          {stats.permanentlyDeletedCount > 0 && !isNativeAndroid && (
            <button
              type="button"
              onClick={onResetDemo}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-[#DCE6F2] dark:border-white/15 bg-white/80 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-xs font-medium text-[#526071] dark:text-[#D0D7DE] transition-colors"
            >
              重置样例相册重新体验
            </button>
          )}
        </div>
      )}

      {/* System Trash Confirmation Modal (Matches Screenshot 4 semantics) */}
      {confirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="确认移入系统最近删除"
          className="fixed inset-0 z-50 bg-[#0B1220]/65 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#161B22] border border-[#DCE6F2] dark:border-white/10 rounded-[28px] p-6 space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-[#101828] dark:text-[#F0F6FC]">
                允许「永恒相册」将这 {trashedPhotos.length} 项移入系统「最近删除」？
              </h2>
              <p className="text-sm text-[#526071] dark:text-[#9AA6B2] leading-relaxed">
                这些项目（共{' '}
                <strong className="font-mono-num text-[#101828] dark:text-[#F0F6FC]">
                  {formatBytes(stats.trashedBytes)}
                </strong>
                ）将移至手机系统相册的「最近删除」并保留 30 天；后续如需彻底删除，请前往系统相册手动清空。
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#EEF3F9] dark:bg-white/10 hover:bg-[#E2EBF5] dark:hover:bg-white/15 text-sm font-semibold text-[#344054] dark:text-[#E6EDF3] transition-colors"
              >
                不允许
              </button>
              <button
                type="button"
                data-testid="confirm-empty-system-trash-btn"
                onClick={() => {
                  onEmptyTrash();
                  setConfirmOpen(false);
                }}
                className="min-h-[44px] px-5 py-2 rounded-full bg-[#1677FF] hover:bg-[#0E64DE] text-sm font-bold text-white transition-colors"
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
