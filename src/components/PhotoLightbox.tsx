import { useEffect } from 'react';
import { Download, Heart, Trash2, X } from 'lucide-react';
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
  onClose: () => void;
  onTrash: (photoId: string) => void;
  onToggleFavorite: (photoId: string) => void;
}

export function PhotoLightbox({
  photo,
  onClose,
  onTrash,
  onToggleFavorite,
}: PhotoLightboxProps) {
  useEffect(() => {
    if (!photo) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [photo, onClose]);

  if (!photo) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`预览项目：${photo.title}`}
      className="fixed inset-0 z-50 bg-[#0B1220]/90 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white dark:bg-[#161B22] border border-white/20 dark:border-white/10 rounded-3xl overflow-hidden shadow-2xl grid grid-cols-1 md:grid-cols-[1fr_290px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative bg-[#0B111A] aspect-[3/4] md:aspect-auto md:h-[580px] flex items-center justify-center">
          {photo.mediaType === 'video' && photo.videoUrl ? (
            <video
              src={photo.videoUrl}
              poster={photo.src}
              controls
              playsInline
              className="w-full h-full object-contain"
            />
          ) : (
            <PhotoMedia
              photo={photo}
              className="w-full h-full object-contain"
              priority
              darkSurface
            />
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭预览"
            className="absolute top-3 right-3 min-w-[44px] min-h-[44px] rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div>
              <h3 className="text-lg font-bold text-[#101828] dark:text-[#F0F6FC]">
                {photo.title}
              </h3>
              <p className="text-xs text-[#667085] dark:text-[#9AA6B2] font-mono-num mt-1 break-all">
                {photo.fileName}
              </p>
            </div>

            <dl className="space-y-2.5 text-sm border-t border-[#E6ECF2] dark:border-white/10 pt-4">
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">拍摄时间</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                  {formatShortDate(photo.takenAt)}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">文件大小</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num font-semibold">
                  {formatBytes(photo.sizeBytes)}
                  {photo.compressedPreset && photo.originalSizeBytes > photo.sizeBytes && (
                    <span className="ml-1.5 text-xs font-normal text-[#16A34A] dark:text-[#34D399]">
                      (原 {formatBytes(photo.originalSizeBytes)})
                    </span>
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">分辨率</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                  {photo.width} × {photo.height}
                </dd>
              </div>
              {photo.mediaType === 'video' && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">视频参数</dt>
                  <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                    {formatDuration(photo.durationSec)} · {photo.fps ?? 30} fps
                  </dd>
                </div>
              )}
              {photo.compressedPreset && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667085] dark:text-[#9AA6B2]">压缩状态</dt>
                  <dd className="text-[#16A34A] dark:text-[#34D399] font-medium">
                    已按「{COMPRESSION_PRESET_META[photo.compressedPreset].label}」压缩
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">相册</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC]">{photo.album}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">清晰度</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] font-mono-num">
                  {photo.sharpnessScore} / 100
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[#667085] dark:text-[#9AA6B2]">拍摄地点</dt>
                <dd className="text-[#101828] dark:text-[#F0F6FC] text-right">
                  {photo.location}
                </dd>
              </div>
            </dl>
          </div>

          <div className="flex flex-col gap-2.5">
            {photo.compressedUrl && (
              <a
                href={photo.compressedUrl}
                download={`compressed-${photo.fileName.replace(/\.[^.]+$/, '')}.jpg`}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#E8F8EE] dark:bg-[#16A34A]/20 text-[#15803D] dark:text-[#34D399] hover:opacity-90 flex items-center justify-center gap-2 transition-opacity"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>下载压缩后图片</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onToggleFavorite(photo.id)}
              className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                photo.favorite
                  ? 'bg-[#FFF0F3] dark:bg-[#D93848]/20 text-[#D93848] border border-[#F8C6CE] dark:border-[#D93848]/40'
                  : 'bg-[#EEF3F9] dark:bg-white/10 text-[#1D2939] dark:text-[#F0F6FC] hover:bg-[#E2EBF5] dark:hover:bg-white/15'
              }`}
            >
              <Heart
                className="w-4 h-4"
                fill={photo.favorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <span>{photo.favorite ? '已加入收藏' : '加入收藏'}</span>
            </button>

            {photo.status !== 'trashed' && (
              <button
                type="button"
                onClick={() => {
                  onTrash(photo.id);
                  onClose();
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#D93848] hover:bg-[#BE2A39] text-white flex items-center justify-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>移入回收站</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
