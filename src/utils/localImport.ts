import type { CompressionPreset, PhotoItem } from '../types/photo';
import { COMPRESSION_PRESET_META } from './photoEngine';

interface AnalyzedImageMetrics {
  width: number;
  height: number;
  sharpnessScore: number;
  colorBucket: string;
}

function analyzeImageElement(img: HTMLImageElement): AnalyzedImageMetrics {
  const sampleSize = 64;
  const canvas = document.createElement('canvas');
  canvas.width = sampleSize;
  canvas.height = sampleSize;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  if (!ctx) {
    return {
      width: img.naturalWidth || 1080,
      height: img.naturalHeight || 1440,
      sharpnessScore: 82,
      colorBucket: 'neutral',
    };
  }

  ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
  const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

  const gray = new Float32Array(sampleSize * sampleSize);
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;

  for (let i = 0; i < sampleSize * sampleSize; i += 1) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    rSum += r;
    gSum += g;
    bSum += b;
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < sampleSize - 1; y += 1) {
    for (let x = 1; x < sampleSize - 1; x += 1) {
      const idx = y * sampleSize + x;
      const lap =
        gray[idx - 1] +
        gray[idx + 1] +
        gray[idx - sampleSize] +
        gray[idx + sampleSize] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count += 1;
    }
  }

  const mean = lapSum / Math.max(1, count);
  const variance = lapSqSum / Math.max(1, count) - mean * mean;
  const sharpnessScore = Math.max(
    12,
    Math.min(98, Math.round(Math.sqrt(Math.max(0, variance)) * 3.1)),
  );

  const totalPx = sampleSize * sampleSize;
  const rBucket = Math.floor(rSum / totalPx / 48);
  const gBucket = Math.floor(gSum / totalPx / 48);
  const bBucket = Math.floor(bSum / totalPx / 48);

  return {
    width: img.naturalWidth || 1080,
    height: img.naturalHeight || 1440,
    sharpnessScore,
    colorBucket: `${rBucket}-${gBucket}-${bBucket}`,
  };
}

function loadImageMetrics(url: string): Promise<AnalyzedImageMetrics> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(analyzeImageElement(img));
    img.onerror = () =>
      resolve({
        width: 1080,
        height: 1440,
        sharpnessScore: 80,
        colorBucket: 'unknown',
      });
    img.src = url;
  });
}

function loadVideoMetadata(
  url: string,
): Promise<{ width: number; height: number; durationSec: number; posterUrl?: string }> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const finish = (posterUrl?: string) => {
      resolve({
        width: video.videoWidth || 1080,
        height: video.videoHeight || 1920,
        durationSec: Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : 15,
        posterUrl,
      });
    };

    video.onloadeddata = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(480, video.videoWidth || 480);
        canvas.height = Math.round(
          canvas.width * ((video.videoHeight || 640) / Math.max(1, video.videoWidth || 480)),
        );
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          finish(canvas.toDataURL('image/jpeg', 0.78));
          return;
        }
      } catch {
        // fallback without poster
      }
      finish();
    };

    video.onerror = () => finish();
    video.src = url;
  });
}

export async function analyzeLocalFiles(files: FileList | File[]): Promise<PhotoItem[]> {
  const mediaFiles = Array.from(files).filter(
    (file) => file.type.startsWith('image/') || file.type.startsWith('video/'),
  );
  if (mediaFiles.length === 0) return [];

  const analyzed = await Promise.all(
    mediaFiles.map(async (file, idx) => {
      const objectUrl = URL.createObjectURL(file);
      const modifiedDate = new Date(file.lastModified || Date.now());
      const year = String(modifiedDate.getFullYear());
      const monthNum = modifiedDate.getMonth() + 1;
      const month = String(monthNum).padStart(2, '0');
      const monthKey = `${year}-${month}`;
      const monthLabel = `${year}年${monthNum}月`;
      const baseTitle = file.name.replace(/\.[^.]+$/, '');

      if (file.type.startsWith('video/')) {
        const meta = await loadVideoMetadata(objectUrl);
        return {
          colorBucket: 'video',
          item: {
            id: `local-vid-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            title: baseTitle || `本地视频 #${idx + 1}`,
            fileName: file.name,
            mediaType: 'video' as const,
            src: meta.posterUrl,
            videoUrl: objectUrl,
            takenAt: modifiedDate.toISOString(),
            yearKey: year,
            monthKey,
            monthNumberLabel: `${monthNum}月`,
            monthLabel,
            album: '本地导入',
            sizeBytes: file.size,
            originalSizeBytes: file.size,
            width: meta.width,
            height: meta.height,
            durationSec: meta.durationSec,
            fps: 30,
            location: '本机视频文件',
            device: '本地导入视频',
            sharpnessScore: 90,
            isScreenshot: false,
            isBlurry: false,
            status: 'unreviewed' as const,
            favorite: false,
            isLocalImport: true,
          },
        };
      }

      const metrics = await loadImageMetrics(objectUrl);
      const lowerName = file.name.toLowerCase();
      const aspectRatio = metrics.height / Math.max(1, metrics.width);
      const isScreenshot =
        lowerName.includes('screenshot') ||
        lowerName.includes('screen') ||
        lowerName.includes('截屏') ||
        lowerName.includes('截图') ||
        (file.type === 'image/png' && aspectRatio > 1.85);
      const isBlurry = !isScreenshot && metrics.sharpnessScore < 38;

      return {
        colorBucket: metrics.colorBucket,
        item: {
          id: `local-img-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          title: baseTitle || `本地照片 #${idx + 1}`,
          fileName: file.name,
          mediaType: isScreenshot ? ('screenshot' as const) : ('photo' as const),
          src: objectUrl,
          takenAt: modifiedDate.toISOString(),
          yearKey: year,
          monthKey,
          monthNumberLabel: `${monthNum}月`,
          monthLabel,
          album: isScreenshot ? '屏幕截图' : '本地导入',
          sizeBytes: file.size,
          originalSizeBytes: file.size,
          width: metrics.width,
          height: metrics.height,
          location: '本机相册文件',
          device: '本地导入照片',
          sharpnessScore: metrics.sharpnessScore,
          isScreenshot,
          isBlurry,
          status: 'unreviewed' as const,
          favorite: false,
          isLocalImport: true,
        },
      };
    }),
  );

  const bucketCounts = new Map<string, number>();
  for (const entry of analyzed) {
    if (entry.item.mediaType !== 'photo') continue;
    const key = `local-sim-${entry.item.monthKey}-${entry.colorBucket}`;
    bucketCounts.set(key, (bucketCounts.get(key) ?? 0) + 1);
  }

  return analyzed.map((entry) => {
    const key = `local-sim-${entry.item.monthKey}-${entry.colorBucket}`;
    if (entry.item.mediaType === 'photo' && (bucketCounts.get(key) ?? 0) >= 2) {
      return {
        ...entry.item,
        similarGroupId: key,
        similarGroupLabel: `本地相似连拍`,
        similarGroupTime: entry.item.monthLabel,
      };
    }
    return entry.item;
  });
}

export async function compressImageOnCanvas(
  item: PhotoItem,
  preset: CompressionPreset,
): Promise<{
  newSizeBytes: number;
  compressedUrl?: string;
  newWidth: number;
  newHeight: number;
} | null> {
  if (!item.src || item.mediaType === 'video') return null;

  const meta = COMPRESSION_PRESET_META[preset];

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const natW = img.naturalWidth || item.width;
      const natH = img.naturalHeight || item.height;
      const longest = Math.max(natW, natH);
      const scale = longest > meta.maxImageEdge ? meta.maxImageEdge / longest : 1;
      const targetW = Math.max(320, Math.round(natW * scale));
      const targetH = Math.max(320, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }

      ctx.drawImage(img, 0, 0, targetW, targetH);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(null);
            return;
          }
          const compressedUrl = URL.createObjectURL(blob);
          const estimatedTarget = Math.max(
            24_000,
            Math.round(item.sizeBytes * meta.imageRatio),
          );
          const finalBytes = item.isLocalImport
            ? Math.min(item.sizeBytes, blob.size)
            : estimatedTarget;

          resolve({
            newSizeBytes: finalBytes,
            compressedUrl,
            newWidth: targetW,
            newHeight: targetH,
          });
        },
        'image/jpeg',
        meta.jpegQuality,
      );
    };
    img.onerror = () => resolve(null);
    img.src = item.src!;
  });
}
