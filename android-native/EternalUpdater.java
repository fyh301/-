package com.yongheng.album;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * 永恒相册在线更新引擎（方案 A 前端热更新 + 方案 B APK 覆盖安装）
 * - 热更新：下载几百 KB web-bundle.zip -> Zip Slip 路径防护解压 -> 校验 index.html -> 切换 Capacitor ServerBasePath
 * - 自动清理历史热更包与旧 APK 缓存，绝不占用多余手机空间
 * - 原生底层版本升级时自动清除过期热更目录，并在异常时回退内置稳定版，永不白屏
 */
public final class EternalUpdater {

    // 每次改动 android-native/*.java 或安卓权限时递增此原生版本号
    public static final int NATIVE_APP_VERSION = 3;

    private static final String PREFS_NAME = "yh_updater_prefs";
    private static final String KEY_OTA_PATH = "active_ota_path";
    private static final String KEY_OTA_WEB_VERSION = "active_ota_web_version";
    private static final String KEY_OTA_NATIVE_VERSION = "active_ota_native_version";

    private static final String CAP_PREFS_NAME = "CapWebViewSettings";
    private static final String CAP_SERVER_PATH_KEY = "serverBasePath";

    private static final int MAX_REDIRECTS = 6;
    private static final int MAX_MANIFEST_BYTES = 256 * 1024; // 256 KB
    private static final long MAX_OTA_ZIP_BYTES = 30L * 1024L * 1024L; // 30 MB
    private static final long MAX_APK_BYTES = 180L * 1024L * 1024L; // 180 MB

    public interface ProgressListener {
        void onProgress(int percent, long downloadedBytes, long totalBytes);
    }

    private EternalUpdater() {}

    /**
     * 在 MainActivity super.onCreate() 之前执行健康检查：
     * 1. 若刚安装了更高原生版本的新 APK，则自动清除旧版热更新，确保新 APK 内置资源立即生效；
     * 2. 若已记录的热更新目录损坏或缺少 index.html，则自动回退内置版本，彻底杜绝白屏。
     */
    public static void sanitizeOtaBeforeBridgeInit(Context context) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activePath = prefs.getString(KEY_OTA_PATH, "");
        int savedNativeVer = prefs.getInt(KEY_OTA_NATIVE_VERSION, 0);

        if (activePath == null || activePath.isEmpty()) {
            return;
        }

        File otaDir = new File(activePath);
        File indexHtml = new File(otaDir, "index.html");
        boolean nativeUpgraded = savedNativeVer > 0 && savedNativeVer < NATIVE_APP_VERSION;
        boolean invalidBundle = !otaDir.isDirectory() || !indexHtml.exists() || indexHtml.length() < 64;

        if (nativeUpgraded || invalidBundle) {
            clearPersistedOta(context);
            if (nativeUpgraded) {
                deleteRecursively(new File(context.getFilesDir(), "yh_ota"));
            }
        }
    }

    public static JSObject getUpdaterInfo(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String activePath = prefs.getString(KEY_OTA_PATH, "");
        int activeWebVer = prefs.getInt(KEY_OTA_WEB_VERSION, 0);
        boolean usingOta = activePath != null
            && !activePath.isEmpty()
            && new File(activePath, "index.html").exists();

        JSObject info = new JSObject();
        info.put("nativeVersion", NATIVE_APP_VERSION);
        info.put("activeOtaWebVersion", usingOta ? activeWebVer : 0);
        info.put("usingOta", usingOta);
        return info;
    }

    public static String fetchManifestJson(String manifestUrl) throws IOException {
        validateHttpsUrl(manifestUrl);
        HttpURLConnection conn = openFollowingRedirects(manifestUrl, 12000, 15000);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("HTTP " + code);
            }
            try (InputStream is = new BufferedInputStream(conn.getInputStream())) {
                ByteArrayOutputStream baos = new ByteArrayOutputStream(4096);
                byte[] buf = new byte[4096];
                int n;
                int total = 0;
                while ((n = is.read(buf)) != -1) {
                    total += n;
                    if (total > MAX_MANIFEST_BYTES) {
                        throw new IOException("Manifest exceeds size limit");
                    }
                    baos.write(buf, 0, n);
                }
                return new String(baos.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            conn.disconnect();
        }
    }

    /**
     * 方案 A：下载前端热更新压缩包 -> 安全解压校验 -> 原子切换并清理旧版本
     */
    public static JSObject downloadAndApplyOta(
        Context context,
        Activity activity,
        Bridge bridge,
        String zipUrl,
        int targetWebVersion,
        ProgressListener listener
    ) throws IOException {
        validateHttpsUrl(zipUrl);

        File dlDir = new File(context.getCacheDir(), "yh_ota_dl");
        if (!dlDir.exists()) dlDir.mkdirs();
        File zipFile = new File(dlDir, "bundle_" + targetWebVersion + ".zip");
        if (zipFile.exists()) zipFile.delete();

        downloadToFile(zipUrl, zipFile, MAX_OTA_ZIP_BYTES, listener);

        File otaRoot = new File(context.getFilesDir(), "yh_ota");
        if (!otaRoot.exists()) otaRoot.mkdirs();

        File stagingDir = new File(otaRoot, "v_" + targetWebVersion + "_staging");
        deleteRecursively(stagingDir);
        stagingDir.mkdirs();

        try {
            unzipSafely(zipFile, stagingDir);
        } finally {
            zipFile.delete();
        }

        // 若压缩包顶层包裹了 dist/ 目录，自动定位真正的 index.html 根目录
        File contentRoot = resolveWebBundleRoot(stagingDir);
        if (contentRoot == null) {
            deleteRecursively(stagingDir);
            throw new IOException("更新包校验失败：未找到有效的 index.html");
        }

        File finalDir = new File(otaRoot, "v_" + targetWebVersion);
        deleteRecursively(finalDir);
        if (!contentRoot.renameTo(finalDir)) {
            // 跨子目录重命名失败时降级复制
            copyDirectory(contentRoot, finalDir);
        }
        deleteRecursively(stagingDir);

        File finalIndex = new File(finalDir, "index.html");
        if (!finalIndex.exists() || finalIndex.length() < 64) {
            deleteRecursively(finalDir);
            throw new IOException("更新包写入校验失败");
        }

        String finalPath = finalDir.getAbsolutePath();

        // 1. 保存热更新记录 + Capacitor 持久化路径
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_OTA_PATH, finalPath)
            .putInt(KEY_OTA_WEB_VERSION, targetWebVersion)
            .putInt(KEY_OTA_NATIVE_VERSION, NATIVE_APP_VERSION)
            .apply();

        SharedPreferences capPrefs = context.getSharedPreferences(CAP_PREFS_NAME, Context.MODE_PRIVATE);
        capPrefs.edit().putString(CAP_SERVER_PATH_KEY, finalPath).apply();

        // 2. 清理历史版本目录，保证只保留当前一份热更新资源
        File[] children = otaRoot.listFiles();
        if (children != null) {
            for (File child : children) {
                if (!child.getAbsolutePath().equals(finalPath)) {
                    deleteRecursively(child);
                }
            }
        }

        // 3. 在主线程切换 Capacitor WebView 资源目录并加载新版
        if (activity != null && bridge != null) {
            activity.runOnUiThread(() -> bridge.setServerBasePath(finalPath));
        }

        JSObject res = new JSObject();
        res.put("applied", true);
        res.put("webVersion", targetWebVersion);
        res.put("path", finalPath);
        return res;
    }

    /**
     * 一键回退至 APK 内置稳定前端版本
     */
    public static void rollbackToBundled(Context context, Activity activity) {
        clearPersistedOta(context);
        deleteRecursively(new File(context.getFilesDir(), "yh_ota"));
        if (activity != null) {
            activity.runOnUiThread(activity::recreate);
        }
    }

    /**
     * 方案 B：下载最新 APK（自动清理旧包）并调用系统安装器覆盖安装
     */
    public static JSObject downloadAndInstallApk(
        Context context,
        Activity activity,
        String apkUrl,
        ProgressListener listener
    ) throws IOException {
        validateHttpsUrl(apkUrl);

        // 检查 Android 8+ 未知来源安装权限
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !context.getPackageManager().canRequestPackageInstalls()) {
            if (activity != null) {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + context.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(permIntent);
            }
            JSObject res = new JSObject();
            res.put("started", false);
            res.put("needsInstallPermission", true);
            return res;
        }

        // 先清空历史 APK 缓存，彻底避免重复测试越积越大
        File apkDir = new File(context.getCacheDir(), "apk_updates");
        deleteRecursively(apkDir);
        apkDir.mkdirs();

        File apkFile = new File(apkDir, "yongheng-album-update.apk");
        downloadToFile(apkUrl, apkFile, MAX_APK_BYTES, listener);

        if (!apkFile.exists() || apkFile.length() < 1024 * 100) {
            apkFile.delete();
            throw new IOException("APK 文件下载不完整");
        }

        Uri contentUri = FileProvider.getUriForFile(
            context,
            context.getPackageName() + ".fileprovider",
            apkFile
        );

        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (activity != null) {
            activity.startActivity(installIntent);
        } else {
            context.startActivity(installIntent);
        }

        JSObject res = new JSObject();
        res.put("started", true);
        res.put("needsInstallPermission", false);
        res.put("fileSizeBytes", apkFile.length());
        return res;
    }

    private static void clearPersistedOta(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .remove(KEY_OTA_PATH)
            .remove(KEY_OTA_WEB_VERSION)
            .remove(KEY_OTA_NATIVE_VERSION)
            .apply();

        SharedPreferences capPrefs = context.getSharedPreferences(CAP_PREFS_NAME, Context.MODE_PRIVATE);
        capPrefs.edit().remove(CAP_SERVER_PATH_KEY).apply();
    }

    private static void validateHttpsUrl(String url) throws IOException {
        if (url == null || !url.trim().toLowerCase().startsWith("https://")) {
            throw new IOException("仅允许通过 HTTPS 安全链接下载更新");
        }
    }

    private static HttpURLConnection openFollowingRedirects(
        String rawUrl,
        int connectTimeoutMs,
        int readTimeoutMs
    ) throws IOException {
        String currentUrl = rawUrl;
        for (int hops = 0; hops <= MAX_REDIRECTS; hops++) {
            validateHttpsUrl(currentUrl);
            URL url = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setRequestProperty("User-Agent", "EternalAlbum-Android/" + NATIVE_APP_VERSION);
            conn.setRequestProperty("Cache-Control", "no-cache");

            int status = conn.getResponseCode();
            if (status == HttpURLConnection.HTTP_MOVED_TEMP
                || status == HttpURLConnection.HTTP_MOVED_PERM
                || status == HttpURLConnection.HTTP_SEE_OTHER
                || status == 307
                || status == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IOException("Redirect missing Location");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            return conn;
        }
        throw new IOException("Too many redirects");
    }

    private static void downloadToFile(
        String url,
        File destFile,
        long maxBytes,
        ProgressListener listener
    ) throws IOException {
        HttpURLConnection conn = openFollowingRedirects(url, 15000, 30000);
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("下载失败 (HTTP " + code + ")");
            }
            long contentLength = conn.getContentLengthLong();
            if (contentLength > maxBytes) {
                throw new IOException("更新包超出体积安全上限");
            }

            try (InputStream is = new BufferedInputStream(conn.getInputStream());
                 FileOutputStream fos = new FileOutputStream(destFile)) {
                byte[] buf = new byte[16384];
                long downloaded = 0;
                int lastPercent = -1;
                int n;
                while ((n = is.read(buf)) != -1) {
                    downloaded += n;
                    if (downloaded > maxBytes) {
                        throw new IOException("下载体积超出上限");
                    }
                    fos.write(buf, 0, n);
                    if (listener != null) {
                        int percent = contentLength > 0
                            ? (int) Math.min(99, (downloaded * 100L) / contentLength)
                            : 50;
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            listener.onProgress(percent, downloaded, contentLength);
                        }
                    }
                }
                fos.flush();
                if (listener != null) {
                    listener.onProgress(100, downloaded, Math.max(contentLength, downloaded));
                }
            }
        } catch (IOException e) {
            if (destFile.exists()) destFile.delete();
            throw e;
        } finally {
            conn.disconnect();
        }
    }

    private static void unzipSafely(File zipFile, File targetDir) throws IOException {
        String canonicalTarget = targetDir.getCanonicalPath() + File.separator;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile)))) {
            ZipEntry entry;
            byte[] buf = new byte[16384];
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(targetDir, entry.getName());
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalTarget)) {
                    throw new IOException("Unsafe zip entry blocked: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    outFile.mkdirs();
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists()) {
                        parent.mkdirs();
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static File resolveWebBundleRoot(File dir) {
        File direct = new File(dir, "index.html");
        if (direct.exists() && direct.length() > 64) {
            return dir;
        }
        File nestedDist = new File(dir, "dist");
        File nestedIndex = new File(nestedDist, "index.html");
        if (nestedIndex.exists() && nestedIndex.length() > 64) {
            return nestedDist;
        }
        return null;
    }

    private static void copyDirectory(File src, File dst) throws IOException {
        if (src.isDirectory()) {
            if (!dst.exists()) dst.mkdirs();
            File[] files = src.listFiles();
            if (files != null) {
                for (File f : files) {
                    copyDirectory(f, new File(dst, f.getName()));
                }
            }
        } else {
            try (InputStream is = new FileInputStream(src);
                 FileOutputStream fos = new FileOutputStream(dst)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    fos.write(buf, 0, n);
                }
            }
        }
    }

    private static void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        target.delete();
    }
}
