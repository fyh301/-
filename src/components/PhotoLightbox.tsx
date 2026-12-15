import { useEffect, useState } from 'react';
import { ChevronLeft, Download, Heart, Info, Trash2, X } from 'lucide-react';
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
  const [chromeHidden, setChromeHidden] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  useEffect(() => {
    setChromeHidden(false);
    setInfoOpen(false);
  }, [photo?.id]);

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
      className="fixed inset-0 z-50 bg-[#0B111A] flex flex-col justify-between select-none"
    >
      {/* Top Overlay Bar (hides cleanly when user taps image) */}
      <div
        className={`absolute top-0 inset-x-0 z-20 pt-safe px-4 pt-3 pb-4 bg-gradient-to-b from-black/70 via-black/35 to-transparent flex items-center justify-between gap-3 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 -translate-y-2 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭预览"
          className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center transition-colors shrink-0"
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>

        <div className="px-3.5 py-1.5 rounded-full bg-white/15 backdrop-blur-md text-white text-xs font-mono-num truncate">
          {formatShortDate(photo.takenAt)} · {formatBytes(photo.sizeBytes)}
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

      {/* Full-Screen Media Canvas (Single Tap Toggles Menus) */}
      <div
        data-testid="lightbox-media-canvas"
        onClick={() => {
          if (infoOpen) {
            setInfoOpen(false);
          } else {
            setChromeHidden((v) => !v);
          }
        }}
        className="flex-1 w-full h-full flex items-center justify-center cursor-pointer overflow-hidden"
      >
        {photo.mediaType === 'video' && photo.videoUrl ? (
          <video
            src={photo.videoUrl}
            poster={photo.thumbSrc || photo.src}
            controls
            playsInline
            onClick={(e) => e.stopPropagation()}
            className="w-full h-full max-h-screen object-contain"
          />
        ) : (
          <PhotoMedia
            photo={photo}
            className="w-full h-full max-h-screen object-contain"
            priority
            darkSurface
          />
        )}
      </div>

      {/* Optional Slide-Up Metadata Sheet */}
      {infoOpen && !chromeHidden && (
        <div
          className="absolute bottom-24 left-4 right-4 max-w-md mx-auto z-30 rounded-3xl bg-[#161B22]/95 border border-white/15 backdrop-blur-xl p-5 text-white shadow-2xl space-y-3"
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
              <dt className="text-[#9AA6B2]">清晰度</dt>
              <dd className="font-mono-num">{photo.sharpnessScore} / 100</dd>
            </div>
          </dl>
        </div>
      )}

      {/* Bottom Floating Action Bar (hides cleanly on tap) */}
      <div
        className={`absolute bottom-0 inset-x-0 z-20 px-4 pb-6 pb-safe pt-8 bg-gradient-to-t from-black/75 via-black/35 to-transparent flex items-center justify-center gap-3 transition-all duration-200 ${
          chromeHidden
            ? 'opacity-0 translate-y-4 pointer-events-none'
            : 'opacity-100 translate-y-0'
        }`}
      >
        <div className="inline-flex items-center gap-2 px-3 py-2 rounded-full bg-white/15 backdrop-blur-xl border border-white/15">
          {photo.compressedUrl && (
            <a
              href={photo.compressedUrl}
              download={`compressed-${photo.fileName.replace(/\.[^.]+$/, '')}.jpg`}
              aria-label="下载压缩后文件"
              className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-[#34D399] flex items-center justify-center transition-colors"
            >
              <Download className="w-5 h-5" aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(photo.id)}
            aria-label={photo.favorite ? '取消收藏' : '加入收藏'}
            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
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

          {photo.status !== 'trashed' && (
            <button
              type="button"
              onClick={() => {
                onTrash(photo.id);
                onClose();
              }}
              aria-label="移入回收站"
              className="w-11 h-11 rounded-full bg-[#D93848]/85 hover:bg-[#D93848] text-white flex items-center justify-center transition-colors"
            >
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
