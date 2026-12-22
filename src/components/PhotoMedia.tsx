import { useEffect, useState } from 'react';
import { Film, ImageOff } from 'lucide-react';
import type { PhotoItem, ScreenshotKind } from '../types/photo';

interface PhotoMediaProps {
  photo: PhotoItem;
  className?: string;
  draggable?: boolean;
  priority?: boolean;
  thumbnail?: boolean;
  darkSurface?: boolean;
}

function AndroidScreenshotGraphic({
  kind,
  thumbnail = false,
}: {
  kind: ScreenshotKind;
  thumbnail?: boolean;
}) {
  if (thumbnail) {
    const accent =
      kind === 'delivery'
        ? '#12805C'
        : kind === 'chat'
          ? '#0E76D6'
          : '#0A62B5';
    return (
      <div
        aria-hidden="true"
        className="w-full h-full bg-[#EEF2F7] p-1.5 flex flex-col justify-between select-none"
      >
        <div className="flex items-center justify-between px-0.5">
          <span className="w-3 h-1 rounded-full bg-[#94A3B8]" />
          <span className="w-2 h-1 rounded-full bg-[#94A3B8]" />
        </div>
        <div className="bg-white rounded-md border border-[#DCE4EE] p-1.5 space-y-1 my-auto">
          <div
            className="h-1.5 w-3/4 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <div className="h-1 w-full rounded-full bg-[#CBD5E1]" />
          <div className="h-1 w-2/3 rounded-full bg-[#DCE4EE]" />
        </div>
        <div className="w-4 h-0.5 rounded-full bg-[#94A3B8] mx-auto" />
      </div>
    );
  }

  if (kind === 'delivery') {
    return (
      <div
        aria-hidden="true"
        className="w-full h-full bg-[#F4F6F9] text-[#101828] flex flex-col justify-between p-4 sm:p-5 select-none"
      >
        <div className="flex items-center justify-between text-[11px] text-[#526071] font-mono-num">
          <span>12:40</span>
          <span>5G · 84%</span>
        </div>
        <div className="my-auto bg-white rounded-2xl border border-[#E2E8F0] p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-[#EEF2F6] pb-2.5">
            <span className="text-xs font-semibold text-[#101828]">外卖取餐凭证</span>
            <span className="text-[11px] font-medium text-[#12805C]">已出餐</span>
          </div>
          <div className="text-center py-2">
            <p className="text-[11px] text-[#667085]">取餐号</p>
            <p className="text-3xl font-bold tracking-wider font-mono-num text-[#101828] mt-0.5">
              A048
            </p>
          </div>
          <div className="space-y-1.5 text-[11px] text-[#475467] border-t border-[#EEF2F6] pt-2.5">
            <div className="flex justify-between">
              <span>冰美式（去冰）</span>
              <span className="font-mono-num">x1</span>
            </div>
            <div className="flex justify-between">
              <span>海盐牛角包</span>
              <span className="font-mono-num">x1</span>
            </div>
          </div>
          <div className="pt-2 flex items-center justify-between text-[11px] text-[#667085]">
            <span>2026-12-08 12:38</span>
            <span className="font-mono-num font-semibold text-[#101828]">¥ 34.00</span>
          </div>
        </div>
        <div className="w-24 h-1 rounded-full bg-[#CBD5E1] mx-auto" />
      </div>
    );
  }

  if (kind === 'chat') {
    return (
      <div
        aria-hidden="true"
        className="w-full h-full bg-[#EEF2F6] text-[#101828] flex flex-col justify-between p-4 sm:p-5 select-none"
      >
        <div className="flex items-center justify-between text-[11px] text-[#526071] font-mono-num">
          <span>18:12</span>
          <span>Wi-Fi · 62%</span>
        </div>
        <div className="my-auto space-y-3">
          <div className="text-center text-[11px] text-[#667085]">周日 18:10</div>
          <div className="bg-white rounded-xl rounded-tl-xs border border-[#E2E8F0] p-3 max-w-[85%] text-xs text-[#1D2939] leading-relaxed">
            晚上聚餐改在西湖边那家店，地铁口出来走 300 米就到。
          </div>
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-3 max-w-[88%] space-y-2">
            <div className="h-16 rounded-lg bg-[#E6EFF8] relative overflow-hidden flex items-center justify-center">
              <svg viewBox="0 0 180 64" className="w-full h-full" aria-hidden="true">
                <path d="M0 44 Q60 22 120 36 T180 18" fill="none" stroke="#94B8DB" strokeWidth="4" />
                <path d="M30 0 L68 64 M110 0 L95 64" stroke="#D5E3F0" strokeWidth="3" />
                <circle cx="96" cy="34" r="6" fill="#0E76D6" />
                <circle cx="96" cy="34" r="12" fill="#0E76D6" fillOpacity="0.2" />
              </svg>
            </div>
            <div>
              <p className="text-xs font-semibold text-[#101828]">北山街 78 号院落餐厅</p>
              <p className="text-[11px] text-[#667085] mt-0.5">位置共享 · 距当前位置 2.4 km</p>
            </div>
          </div>
          <div className="bg-[#0E76D6] text-white rounded-xl rounded-tr-xs p-2.5 max-w-[65%] ml-auto text-xs">
            收到，我先截个图保存一下地址
          </div>
        </div>
        <div className="w-24 h-1 rounded-full bg-[#CBD5E1] mx-auto" />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="w-full h-full bg-[#F1F5F9] text-[#101828] flex flex-col justify-between p-4 sm:p-5 select-none"
    >
      <div className="flex items-center justify-between text-[11px] text-[#526071] font-mono-num">
        <span>07:25</span>
        <span>5G · 96%</span>
      </div>
      <div className="my-auto bg-white rounded-2xl border border-[#DCE5EF] overflow-hidden shadow-xs">
        <div className="bg-[#0E76D6] text-white px-4 py-3 flex items-center justify-between">
          <span className="text-xs font-semibold">电子登机牌</span>
          <span className="text-xs font-mono-num">MU 5108</span>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-2xl font-bold font-mono-num text-[#101828]">HGH</p>
              <p className="text-[11px] text-[#667085]">杭州萧山 T4</p>
            </div>
            <div className="text-[11px] text-[#667085] font-mono-num">2h 15m</div>
            <div className="text-right">
              <p className="text-2xl font-bold font-mono-num text-[#101828]">TAO</p>
              <p className="text-[11px] text-[#667085]">青岛胶东</p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 border-t border-dashed border-[#CBD5E1] pt-3 text-[11px]">
            <div>
              <p className="text-[#667085]">登机口</p>
              <p className="font-semibold font-mono-num text-[#101828] mt-0.5">B14</p>
            </div>
            <div>
              <p className="text-[#667085]">座位号</p>
              <p className="font-semibold font-mono-num text-[#101828] mt-0.5">18A</p>
            </div>
            <div className="text-right">
              <p className="text-[#667085]">登机时间</p>
              <p className="font-semibold font-mono-num text-[#101828] mt-0.5">08:05</p>
            </div>
          </div>
          <div className="pt-2 flex items-center justify-center gap-0.5 h-8 opacity-75" aria-hidden="true">
            {[2, 1, 3, 1, 2, 4, 1, 2, 1, 3, 2, 1, 3, 2, 1, 2, 4, 1, 2, 1].map((w, idx) => (
              <div
                key={idx}
                className="bg-[#101828] h-full"
                style={{ width: `${w * 2}px` }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="w-24 h-1 rounded-full bg-[#CBD5E1] mx-auto" />
    </div>
  );
}

export function PhotoMedia({
  photo,
  className = 'w-full h-full object-cover',
  draggable = false,
  priority = false,
  thumbnail = false,
  darkSurface = false,
}: PhotoMediaProps) {
  const [hasError, setHasError] = useState(false);
  const [useThumbFallback, setUseThumbFallback] = useState(false);

  useEffect(() => {
    setHasError(false);
    setUseThumbFallback(false);
  }, [photo.id, photo.src, photo.thumbSrc]);

  if (photo.screenshotKind) {
    return (
      <div className="w-full h-full overflow-hidden">
        <AndroidScreenshotGraphic
          kind={photo.screenshotKind}
          thumbnail={thumbnail}
        />
      </div>
    );
  }

  const activeSrc =
    thumbnail || useThumbFallback
      ? photo.thumbSrc || photo.src
      : photo.src || photo.thumbSrc;

  if (!activeSrc || hasError) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center ${
          darkSurface
            ? 'bg-[#101828] text-[#9AA6B2]'
            : 'bg-[#E9EFF6] dark:bg-[#1C232D] text-[#526071] dark:text-[#9AA6B2]'
        }`}
      >
        {photo.mediaType === 'video' ? (
          <Film className="w-7 h-7 opacity-60" aria-hidden="true" />
        ) : (
          <ImageOff className="w-7 h-7 opacity-60" aria-hidden="true" />
        )}
        <span className="text-xs font-medium line-clamp-2">{photo.title}</span>
      </div>
    );
  }

  const filterParts: string[] = [];
  if (photo.visual?.blurPx) {
    filterParts.push(`blur(${photo.visual.blurPx}px)`);
  }
  if (photo.visual?.brightness) {
    filterParts.push(`brightness(${photo.visual.brightness})`);
  }
  if (photo.visual?.saturate) {
    filterParts.push(`saturate(${photo.visual.saturate})`);
  }

  const style: React.CSSProperties = {
    objectPosition: photo.visual?.objectPosition ?? '50% 50%',
    transform: photo.visual?.scale ? `scale(${photo.visual.scale})` : undefined,
    filter: filterParts.length > 0 ? filterParts.join(' ') : undefined,
  };

  return (
    <div
      className={`w-full h-full overflow-hidden ${
        darkSurface ? 'bg-transparent' : 'bg-[#E9EFF6] dark:bg-[#1C232D]'
      }`}
    >
      <img
        src={activeSrc}
        alt={photo.title}
        referrerPolicy="no-referrer"
        draggable={draggable}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        onError={() => {
          if (!useThumbFallback && photo.thumbSrc && activeSrc !== photo.thumbSrc) {
            setUseThumbFallback(true);
          } else {
            setHasError(true);
          }
        }}
        className={className}
        style={style}
      />
    </div>
  );
}
