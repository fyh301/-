package com.yongheng.album;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.LruCache;
import android.util.Size;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 同源按需媒体响应器（拦截 https://localhost/__yh_media__/...）
 * - 零混合内容、零明文端口、零 VPN 冲突，由 WebView IO 线程池并发按需吐图
 * - 缩略图使用 24MB RAM LRU 缓存 + 磁盘缓存，支持 10,000+ 张相册极速滑动
 * - 预览图自动支持 HEIC / 超高像素降采样 / EXIF 方向校正 / GIF 原生流式动图播放
 */
public final class EternalMediaResponder {

    public static final String MEDIA_PATH_PREFIX = "/__yh_media__/";
    private static final int THUMB_MAX_PX = 360;
    private static final int PREVIEW_MAX_PX = 1440;
    private static final int MEMORY_CACHE_BYTES = 24 * 1024 * 1024; // 24MB RAM cache for thumbnails

    private static final LruCache<String, byte[]> THUMB_MEMORY_CACHE =
        new LruCache<String, byte[]>(MEMORY_CACHE_BYTES) {
            @Override
            protected int sizeOf(String key, byte[] value) {
                return value != null ? value.length : 0;
            }
        };

    private EternalMediaResponder() {}

    public static boolean isMediaRequest(Uri uri) {
        if (uri == null) return false;
        String path = uri.getPath();
        return path != null && path.startsWith(MEDIA_PATH_PREFIX);
    }

    public static WebResourceResponse handle(Context context, WebResourceRequest request) {
        if (context == null || request == null) return null;
        Uri uri = request.getUrl();
        if (!isMediaRequest(uri)) return null;

        // Expected path: /__yh_media__/{thumb|preview}/{img|vid}/{numericId}
        List<String> segments = uri.getPathSegments();
        if (segments == null || segments.size() < 4) {
            return notFoundResponse();
        }
        String mode = segments.get(1);
        String kind = segments.get(2);
        String rawId = segments.get(3);

        if (!("thumb".equals(mode) || "preview".equals(mode))) {
            return notFoundResponse();
        }
        if (!("img".equals(kind) || "vid".equals(kind))) {
            return notFoundResponse();
        }

        long mediaId;
        try {
            mediaId = Long.parseLong(rawId);
            if (mediaId <= 0) {
                return notFoundResponse();
            }
        } catch (NumberFormatException e) {
            return notFoundResponse();
        }

        boolean isVideo = "vid".equals(kind);
        Uri mediaUri = ContentUris.withAppendedId(
            isVideo
                ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                : MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            mediaId
        );

        ContentResolver resolver = context.getContentResolver();
        if ("preview".equals(mode) && !isVideo) {
            return serveImagePreview(resolver, mediaUri);
        }
        return serveThumbnail(context, resolver, mediaUri, mediaId, isVideo);
    }

    private static WebResourceResponse serveThumbnail(
        Context context,
        ContentResolver resolver,
        Uri mediaUri,
        long mediaId,
        boolean isVideo
    ) {
        String cacheKey = (isVideo ? "vid_" : "img_") + mediaId;

        // 1. RAM LRU cache hit (< 1ms)
        byte[] cached = THUMB_MEMORY_CACHE.get(cacheKey);
        if (cached != null && cached.length > 0) {
            return jpegResponse(cached);
        }

        // 2. Disk cache hit (~2ms)
        File thumbDir = new File(context.getCacheDir(), "yh_thumbs");
        if (!thumbDir.exists()) {
            thumbDir.mkdirs();
        }
        File diskFile = new File(thumbDir, cacheKey + ".jpg");
        if (diskFile.exists() && diskFile.length() > 0) {
            byte[] fromDisk = readFileBytes(diskFile);
            if (fromDisk != null && fromDisk.length > 0) {
                THUMB_MEMORY_CACHE.put(cacheKey, fromDisk);
                return jpegResponse(fromDisk);
            }
        }

        // 3. On-demand decode & compress thumbnail
        Bitmap bmp = loadThumbnailBitmap(resolver, mediaUri, mediaId, isVideo);
        if (bmp == null) {
            return notFoundResponse();
        }

        byte[] jpegBytes;
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream(24 * 1024);
            bmp.compress(Bitmap.CompressFormat.JPEG, 80, baos);
            jpegBytes = baos.toByteArray();
        } finally {
            bmp.recycle();
        }

        if (jpegBytes.length == 0) {
            return notFoundResponse();
        }

        THUMB_MEMORY_CACHE.put(cacheKey, jpegBytes);
        writeFileBytesQuietly(diskFile, jpegBytes);
        return jpegResponse(jpegBytes);
    }

    private static WebResourceResponse serveImagePreview(
        ContentResolver resolver,
        Uri mediaUri
    ) {
        // Stream animated GIFs directly so they auto-play natively with zero disk copy
        try {
            String mime = resolver.getType(mediaUri);
            if (mime != null && "image/gif".equalsIgnoreCase(mime)) {
                InputStream gifStream = resolver.openInputStream(mediaUri);
                if (gifStream != null) {
                    return new WebResourceResponse(
                        "image/gif",
                        null,
                        200,
                        "OK",
                        immutableHeaders(-1),
                        gifStream
                    );
                }
            }
        } catch (Exception ignored) {
            // Fall through to decoded preview
        }

        Bitmap bmp = loadPreviewBitmap(resolver, mediaUri);
        if (bmp == null) {
            return notFoundResponse();
        }

        byte[] jpegBytes;
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream(128 * 1024);
            bmp.compress(Bitmap.CompressFormat.JPEG, 88, baos);
            jpegBytes = baos.toByteArray();
        } finally {
            bmp.recycle();
        }

        if (jpegBytes.length == 0) {
            return notFoundResponse();
        }
        return jpegResponse(jpegBytes);
    }

    private static Bitmap loadThumbnailBitmap(
        ContentResolver resolver,
        Uri mediaUri,
        long mediaId,
        boolean isVideo
    ) {
        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bmp = resolver.loadThumbnail(mediaUri, new Size(THUMB_MAX_PX, THUMB_MAX_PX), null);
            } else if (isVideo) {
                bmp = MediaStore.Video.Thumbnails.getThumbnail(
                    resolver,
                    mediaId,
                    MediaStore.Video.Thumbnails.MINI_KIND,
                    null
                );
            } else {
                bmp = MediaStore.Images.Thumbnails.getThumbnail(
                    resolver,
                    mediaId,
                    MediaStore.Images.Thumbnails.MINI_KIND,
                    null
                );
            }
        } catch (Exception ignored) {
            // Fallback below for images
        }

        if (bmp == null && !isVideo) {
            bmp = decodeDownsampledImage(resolver, mediaUri, THUMB_MAX_PX);
        }
        return bmp;
    }

    private static Bitmap loadPreviewBitmap(ContentResolver resolver, Uri mediaUri) {
        // Android 9+ ImageDecoder handles HEIC, EXIF orientation, and safe downsampling natively
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                ImageDecoder.Source source = ImageDecoder.createSource(resolver, mediaUri);
                return ImageDecoder.decodeBitmap(source, (decoder, info, src) -> {
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    Size size = info.getSize();
                    int w = size.getWidth();
                    int h = size.getHeight();
                    int longest = Math.max(w, h);
                    if (longest > PREVIEW_MAX_PX && w > 0 && h > 0) {
                        float ratio = (float) PREVIEW_MAX_PX / (float) longest;
                        int tw = Math.max(1, Math.round(w * ratio));
                        int th = Math.max(1, Math.round(h * ratio));
                        decoder.setTargetSize(tw, th);
                    }
                });
            } catch (Exception ignored) {
                // Fallback to BitmapFactory below
            }
        }
        return decodeDownsampledImage(resolver, mediaUri, PREVIEW_MAX_PX);
    }

    private static Bitmap decodeDownsampledImage(
        ContentResolver resolver,
        Uri mediaUri,
        int maxLongestPx
    ) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream is = resolver.openInputStream(mediaUri)) {
                if (is == null) return null;
                BitmapFactory.decodeStream(is, null, bounds);
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
                return null;
            }
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            int sampleSize = 1;
            while (longest / (sampleSize * 2) >= maxLongestPx) {
                sampleSize *= 2;
            }
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sampleSize;
            try (InputStream is = resolver.openInputStream(mediaUri)) {
                if (is == null) return null;
                return BitmapFactory.decodeStream(is, null, opts);
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private static byte[] readFileBytes(File file) {
        try (FileInputStream fis = new FileInputStream(file)) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream((int) Math.min(file.length(), 256 * 1024));
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
            return baos.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static void writeFileBytesQuietly(File file, byte[] data) {
        File tmp = new File(file.getParentFile(), file.getName() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
            fos.flush();
            if (!tmp.renameTo(file)) {
                tmp.delete();
            }
        } catch (Exception ignored) {
            if (tmp.exists()) {
                tmp.delete();
            }
        }
    }

    private static Map<String, String> immutableHeaders(int contentLength) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "public, max-age=31536000, immutable");
        if (contentLength >= 0) {
            headers.put("Content-Length", String.valueOf(contentLength));
        }
        return headers;
    }

    private static WebResourceResponse jpegResponse(byte[] jpegBytes) {
        return new WebResourceResponse(
            "image/jpeg",
            null,
            200,
            "OK",
            immutableHeaders(jpegBytes.length),
            new ByteArrayInputStream(jpegBytes)
        );
    }

    private static WebResourceResponse notFoundResponse() {
        return new WebResourceResponse(
            "text/plain",
            "utf-8",
            404,
            "Not Found",
            new HashMap<>(),
            new ByteArrayInputStream(new byte[0])
        );
    }
}
