package com.yongheng.album;

import android.Manifest;
import android.app.Activity;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.util.Size;
import android.view.HapticFeedbackConstants;
import android.view.View;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * 永恒相册 (com.yongheng.album) 原生 Android MediaStore 插件（纯 Java 实现，兼容 Capacitor 7）
 * 1. 自动申请 Android 13+ 照片/视频权限（兼容 Android 14+ 部分授权与 Android 12 及以下存储权限）
 * 2. 后台线程扫描手机相册并为视频/图片/HEIC 生成本地 JPEG 缩略图缓存，彻底解决 WebView 预览图不显示问题
 * 3. 调用 Android 11+ MediaStore.createTrashRequest 安全移入系统相册「最近删除」（保留 30 天）
 * 4. 支持图片三档原生压缩（低/中压缩保持原分辨率，高压缩降低分辨率）
 */
@CapacitorPlugin(
    name = "EternalAlbum",
    permissions = {
        @Permission(
            alias = "media",
            strings = {
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            }
        ),
        @Permission(
            alias = "legacyStorage",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE
            }
        )
    }
)
public class EternalAlbumPlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> trashLauncher;
    private PluginCall pendingTrashCall;
    private int pendingTrashRequestedCount = 0;

    @Override
    public void load() {
        super.load();
        trashLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                PluginCall call = pendingTrashCall;
                int requestedCount = pendingTrashRequestedCount;
                pendingTrashCall = null;
                pendingTrashRequestedCount = 0;
                if (call == null) {
                    return;
                }
                JSObject payload = new JSObject();
                if (result.getResultCode() == Activity.RESULT_OK) {
                    payload.put("trashedCount", requestedCount);
                    payload.put("cancelled", false);
                } else {
                    payload.put("trashedCount", 0);
                    payload.put("cancelled", true);
                }
                call.resolve(payload);
            }
        );
    }

    private String requiredAlias() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ? "media" : "legacyStorage";
    }

    private boolean hasAnyMediaAccess() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean images = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.READ_MEDIA_IMAGES
            ) == PackageManager.PERMISSION_GRANTED;
            boolean videos = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.READ_MEDIA_VIDEO
            ) == PackageManager.PERMISSION_GRANTED;
            boolean visualSelected = Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE
                && ContextCompat.checkSelfPermission(
                    getContext(),
                    Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
                ) == PackageManager.PERMISSION_GRANTED;
            return images || videos || visualSelected;
        }
        return getPermissionState("legacyStorage") == PermissionState.GRANTED;
    }

    @PluginMethod
    @Override
    public void checkPermissions(PluginCall call) {
        call.resolve(new JSObject().put("granted", hasAnyMediaAccess()));
    }

    @PluginMethod
    @Override
    public void requestPermissions(PluginCall call) {
        if (hasAnyMediaAccess()) {
            call.resolve(new JSObject().put("granted", true));
            return;
        }
        requestPermissionForAlias(requiredAlias(), call, "onMediaPermissionResult");
    }

    @PermissionCallback
    private void onMediaPermissionResult(PluginCall call) {
        call.resolve(new JSObject().put("granted", hasAnyMediaAccess()));
    }

    /**
     * 为任意本机照片（含 HEIC/RAW/超清图）或视频生成本地 JPEG 缩略图缓存并返回 file:// URI
     */
    private String ensureCachedThumbnail(
        ContentResolver resolver,
        File thumbDir,
        Uri mediaUri,
        long mediaId,
        boolean isVideo
    ) {
        String prefix = isVideo ? "vid_" : "img_";
        File thumbFile = new File(thumbDir, prefix + mediaId + ".jpg");
        if (thumbFile.exists() && thumbFile.length() > 0) {
            return Uri.fromFile(thumbFile).toString();
        }

        Bitmap bmp = null;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                bmp = resolver.loadThumbnail(mediaUri, new Size(540, 540), null);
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
            try {
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream is = resolver.openInputStream(mediaUri)) {
                    BitmapFactory.decodeStream(is, null, bounds);
                }
                int longest = Math.max(bounds.outWidth, bounds.outHeight);
                int sampleSize = 1;
                while (longest / sampleSize > 720) {
                    sampleSize *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sampleSize;
                try (InputStream is = resolver.openInputStream(mediaUri)) {
                    bmp = BitmapFactory.decodeStream(is, null, opts);
                }
            } catch (Exception ignored) {
                bmp = null;
            }
        }

        if (bmp == null) {
            return "";
        }

        try (FileOutputStream fos = new FileOutputStream(thumbFile)) {
            bmp.compress(Bitmap.CompressFormat.JPEG, 82, fos);
            fos.flush();
            return Uri.fromFile(thumbFile).toString();
        } catch (Exception ignored) {
            return "";
        } finally {
            bmp.recycle();
        }
    }

    /**
     * 为 GIF 动图缓存原始动图文件（上限 20MB），确保在 WebView 滑动整理中自动循环播放动图
     */
    private String ensureCachedAnimatedGif(
        ContentResolver resolver,
        File thumbDir,
        Uri mediaUri,
        long mediaId,
        long sizeBytes
    ) {
        if (sizeBytes <= 0 || sizeBytes > 20L * 1024L * 1024L) {
            return "";
        }
        File gifFile = new File(thumbDir, "gif_" + mediaId + ".gif");
        if (gifFile.exists() && gifFile.length() > 0) {
            return Uri.fromFile(gifFile).toString();
        }
        try (InputStream is = resolver.openInputStream(mediaUri);
             FileOutputStream fos = new FileOutputStream(gifFile)) {
            if (is == null) return "";
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) != -1) {
                fos.write(buf, 0, n);
            }
            fos.flush();
            return Uri.fromFile(gifFile).toString();
        } catch (Exception ignored) {
            if (gifFile.exists()) {
                gifFile.delete();
            }
            return "";
        }
    }

    @PluginMethod
    public void scanDeviceMedia(PluginCall call) {
        final int limit = call.getInt("limit", 360);
        new Thread(() -> {
            ContentResolver resolver = getContext().getContentResolver();
            File thumbDir = new File(getContext().getCacheDir(), "yh_thumbs");
            if (!thumbDir.exists()) {
                thumbDir.mkdirs();
            }

            JSArray items = new JSArray();

            // 1. 扫描系统视频并生成视频首帧 JPEG 缩略图
            String[] videoProjection = new String[] {
                MediaStore.Video.Media._ID,
                MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.SIZE,
                MediaStore.Video.Media.WIDTH,
                MediaStore.Video.Media.HEIGHT,
                MediaStore.Video.Media.DURATION,
                MediaStore.Video.Media.DATE_TAKEN,
                MediaStore.Video.Media.DATE_ADDED,
                MediaStore.Video.Media.BUCKET_DISPLAY_NAME
            };

            try (Cursor cursor = resolver.query(
                MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
                videoProjection,
                null,
                null,
                MediaStore.Video.Media.DATE_ADDED + " DESC"
            )) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID);
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.SIZE);
                    int widthCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.WIDTH);
                    int heightCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.HEIGHT);
                    int durationCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DURATION);
                    int takenCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_TAKEN);
                    int addedCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_ADDED);
                    int bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.BUCKET_DISPLAY_NAME);

                    int count = 0;
                    int maxVideos = Math.max(80, limit / 3);
                    while (cursor.moveToNext() && count < maxVideos) {
                        long id = cursor.getLong(idCol);
                        Uri uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id);
                        String displayName = cursor.getString(nameCol);
                        if (displayName == null || displayName.isEmpty()) {
                            displayName = "VID_" + id + ".mp4";
                        }
                        long sizeBytes = cursor.getLong(sizeCol);
                        long durationMs = cursor.getLong(durationCol);
                        long takenMs = cursor.getLong(takenCol);
                        if (takenMs <= 0) {
                            takenMs = cursor.getLong(addedCol) * 1000L;
                        }
                        int width = cursor.getInt(widthCol);
                        int height = cursor.getInt(heightCol);
                        String bucket = cursor.getString(bucketCol);
                        double durationSec = Math.max(0.1, Math.round(durationMs / 100.0) / 10.0);

                        String thumbUri = ensureCachedThumbnail(resolver, thumbDir, uri, id, true);

                        JSObject obj = new JSObject();
                        obj.put("id", "vid-" + id);
                        obj.put("uri", uri.toString());
                        obj.put("previewUrl", uri.toString());
                        obj.put("thumbUrl", thumbUri);
                        obj.put("title", stripExtension(displayName));
                        obj.put("fileName", displayName);
                        obj.put("mediaType", "video");
                        obj.put("takenAtMs", takenMs);
                        obj.put("album", (bucket != null && !bucket.isEmpty()) ? bucket : "相机视频");
                        obj.put("sizeBytes", sizeBytes);
                        obj.put("width", width > 0 ? width : 1080);
                        obj.put("height", height > 0 ? height : 1920);
                        obj.put("durationSec", durationSec);
                        obj.put("fps", 30);
                        items.put(obj);
                        count++;
                    }
                }
            } catch (Exception ignored) {
                // Skip unreadable video store rows gracefully
            }

            // 2. 扫描系统图片与截屏并生成本地 JPEG 预览图
            String[] imageProjection = new String[] {
                MediaStore.Images.Media._ID,
                MediaStore.Images.Media.DISPLAY_NAME,
                MediaStore.Images.Media.SIZE,
                MediaStore.Images.Media.WIDTH,
                MediaStore.Images.Media.HEIGHT,
                MediaStore.Images.Media.DATE_TAKEN,
                MediaStore.Images.Media.DATE_ADDED,
                MediaStore.Images.Media.BUCKET_DISPLAY_NAME
            };

            try (Cursor cursor = resolver.query(
                MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                imageProjection,
                null,
                null,
                MediaStore.Images.Media.DATE_ADDED + " DESC"
            )) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE);
                    int widthCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.WIDTH);
                    int heightCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.HEIGHT);
                    int takenCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN);
                    int addedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
                    int bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);

                    int count = 0;
                    while (cursor.moveToNext() && count < limit) {
                        long id = cursor.getLong(idCol);
                        Uri uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
                        String displayName = cursor.getString(nameCol);
                        if (displayName == null || displayName.isEmpty()) {
                            displayName = "IMG_" + id + ".jpg";
                        }
                        String bucket = cursor.getString(bucketCol);
                        String album = (bucket != null && !bucket.isEmpty()) ? bucket : "手机相册";
                        String lowerAlbum = album.toLowerCase();
                        String lowerName = displayName.toLowerCase();
                        boolean isScreenshot = lowerAlbum.contains("screenshot")
                            || lowerName.contains("screenshot")
                            || album.contains("截屏")
                            || album.contains("截图");

                        long takenMs = cursor.getLong(takenCol);
                        if (takenMs <= 0) {
                            takenMs = cursor.getLong(addedCol) * 1000L;
                        }
                        int width = cursor.getInt(widthCol);
                        int height = cursor.getInt(heightCol);

                        long sizeBytes = cursor.getLong(sizeCol);
                        String thumbUri = ensureCachedThumbnail(resolver, thumbDir, uri, id, false);
                        String animatedGifUri = lowerName.endsWith(".gif")
                            ? ensureCachedAnimatedGif(resolver, thumbDir, uri, id, sizeBytes)
                            : "";
                        String previewUri = !animatedGifUri.isEmpty()
                            ? animatedGifUri
                            : (!thumbUri.isEmpty() ? thumbUri : uri.toString());

                        JSObject obj = new JSObject();
                        obj.put("id", "img-" + id);
                        obj.put("uri", uri.toString());
                        obj.put("previewUrl", previewUri);
                        obj.put("thumbUrl", thumbUri);
                        obj.put("title", stripExtension(displayName));
                        obj.put("fileName", displayName);
                        obj.put("mediaType", isScreenshot ? "screenshot" : "photo");
                        obj.put("takenAtMs", takenMs);
                        obj.put("album", album);
                        obj.put("sizeBytes", sizeBytes);
                        obj.put("width", width > 0 ? width : 1080);
                        obj.put("height", height > 0 ? height : 1440);
                        items.put(obj);
                        count++;
                    }
                }
            } catch (Exception ignored) {
                // Skip unreadable image store rows gracefully
            }

            call.resolve(new JSObject().put("items", items));
        }).start();
    }

    /**
     * 安全移入安卓系统相册「最近删除」（保留 30 天）
     */
    @PluginMethod
    public void trashMediaItems(PluginCall call) {
        JSArray rawUris = call.getArray("uris");
        if (rawUris == null || rawUris.length() == 0) {
            call.resolve(new JSObject().put("trashedCount", 0).put("cancelled", false));
            return;
        }

        List<Uri> uriList = new ArrayList<>();
        for (int i = 0; i < rawUris.length(); i++) {
            String uriStr = rawUris.optString(i, "");
            if (uriStr != null && !uriStr.trim().isEmpty()) {
                uriList.add(Uri.parse(uriStr));
            }
        }

        if (uriList.isEmpty()) {
            call.resolve(new JSObject().put("trashedCount", 0).put("cancelled", false));
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            try {
                PendingIntent pendingIntent = MediaStore.createTrashRequest(
                    getContext().getContentResolver(),
                    uriList,
                    true
                );
                pendingTrashCall = call;
                pendingTrashRequestedCount = uriList.size();
                IntentSenderRequest request = new IntentSenderRequest.Builder(
                    pendingIntent.getIntentSender()
                ).build();
                trashLauncher.launch(request);
            } catch (Exception ex) {
                pendingTrashCall = null;
                pendingTrashRequestedCount = 0;
                call.reject("Unable to launch Android system trash request: " + ex.getMessage());
            }
        } else {
            int deleted = 0;
            for (Uri uri : uriList) {
                try {
                    deleted += getContext().getContentResolver().delete(uri, null, null);
                } catch (Exception ignored) {
                    // ignore individual permission errors on legacy Android
                }
            }
            call.resolve(new JSObject().put("trashedCount", deleted).put("cancelled", false));
        }
    }

    /**
     * 原生图片压缩并写回系统相册
     */
    @PluginMethod
    public void compressImageToGallery(PluginCall call) {
        String uriStr = call.getString("uri");
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("Missing uri");
            return;
        }
        String preset = call.getString("preset", "balanced");
        ContentResolver resolver = getContext().getContentResolver();
        Uri sourceUri = Uri.parse(uriStr);

        Bitmap bitmap;
        try (InputStream is = resolver.openInputStream(sourceUri)) {
            bitmap = BitmapFactory.decodeStream(is);
        } catch (Exception ex) {
            call.reject("Cannot decode image: " + ex.getMessage());
            return;
        }

        if (bitmap == null) {
            call.reject("Cannot decode image");
            return;
        }

        Bitmap outputBitmap = bitmap;
        if ("low".equals(preset)) {
            int longest = Math.max(bitmap.getWidth(), bitmap.getHeight());
            int targetMax = longest > 1920 ? 1920 : 1280;
            if (longest > targetMax) {
                float scale = (float) targetMax / (float) longest;
                int newW = Math.max(1, Math.round(bitmap.getWidth() * scale));
                int newH = Math.max(1, Math.round(bitmap.getHeight() * scale));
                outputBitmap = Bitmap.createScaledBitmap(bitmap, newW, newH, true);
            }
        }

        int jpegQuality = "high".equals(preset) ? 82 : ("low".equals(preset) ? 48 : 68);

        ContentValues values = new ContentValues();
        values.put(
            MediaStore.Images.Media.DISPLAY_NAME,
            "YH_CMP_" + preset + "_" + System.currentTimeMillis() + ".jpg"
        );
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/永恒相册");
        }

        Uri newUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (newUri == null) {
            call.reject("Cannot insert compressed image");
            return;
        }

        long writtenSize = 0L;
        try (OutputStream out = resolver.openOutputStream(newUri)) {
            if (out != null) {
                outputBitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality, out);
            }
        } catch (Exception ex) {
            call.reject("Failed to write compressed image: " + ex.getMessage());
            return;
        }

        try (AssetFileDescriptor afd = resolver.openAssetFileDescriptor(newUri, "r")) {
            if (afd != null) {
                writtenSize = afd.getLength();
            }
        } catch (Exception ignored) {
            // fallback to 0 if length unavailable
        }

        JSObject result = new JSObject();
        result.put("newUri", newUri.toString());
        result.put("newSizeBytes", writtenSize);
        result.put("newWidth", outputBitmap.getWidth());
        result.put("newHeight", outputBitmap.getHeight());
        result.put("preset", preset);
        call.resolve(result);
    }

    /**
     * 极轻微气泡感触感反馈（用于上滑删除），优先使用 Android 原生 PRIMITIVE_LOW_TICK / EFFECT_TICK
     */
    @PluginMethod
    public void triggerLightHaptic(PluginCall call) {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    vibrator = vm.getDefaultVibrator();
                }
            } else {
                vibrator = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            }

            if (vibrator != null && vibrator.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    && vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_LOW_TICK)) {
                    VibrationEffect effect = VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_LOW_TICK, 0.42f)
                        .compose();
                    vibrator.vibrate(effect);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                    && vibrator.areAllPrimitivesSupported(VibrationEffect.Composition.PRIMITIVE_TICK)) {
                    VibrationEffect effect = VibrationEffect.startComposition()
                        .addPrimitive(VibrationEffect.Composition.PRIMITIVE_TICK, 0.32f)
                        .compose();
                    vibrator.vibrate(effect);
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    vibrator.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK));
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createOneShot(6, 48));
                } else {
                    vibrator.vibrate(6);
                }
            } else if (getActivity() != null && getActivity().getWindow() != null) {
                View decorView = getActivity().getWindow().getDecorView();
                decorView.post(() -> decorView.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK));
            }
        } catch (Exception ignored) {
            // Ignore devices without vibrator hardware
        }
        call.resolve();
    }

    private String stripExtension(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot) : fileName;
    }
}
