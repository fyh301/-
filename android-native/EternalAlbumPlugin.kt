package com.yongheng.album

import android.Manifest
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import androidx.activity.result.ActivityResult
import androidx.activity.result.IntentSenderRequest
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * 永恒相册 (com.yongheng.album) 原生 Android MediaStore 插件
 * 功能：
 * 1. 自动申请 Android 13+ (READ_MEDIA_IMAGES / READ_MEDIA_VIDEO) 及旧版本存储权限
 * 2. 自动全盘扫描系统相册里的照片、截图与视频元数据
 * 3. 调用 Android 11+ MediaStore.createTrashRequest 安全移入系统相册「最近删除」（保留30天）
 * 4. 原生图片三档压缩（低/中压缩保持原分辨率，高压缩降低分辨率）并支持「全部替换」与「全部保存」
 */
@CapacitorPlugin(
    name = "EternalAlbum",
    permissions = [
        Permission(
            alias = "media",
            strings = [
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VIDEO
            ]
        ),
        Permission(
            alias = "legacyStorage",
            strings = [
                Manifest.permission.READ_EXTERNAL_STORAGE
            ]
        )
    ]
)
class EternalAlbumPlugin : Plugin() {

    private fun requiredAlias(): String {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            "media"
        } else {
            "legacyStorage"
        }
    }

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        val granted = getPermissionState(requiredAlias()) == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    override fun requestPermissions(call: PluginCall) {
        val alias = requiredAlias()
        if (getPermissionState(alias) == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true))
            return
        }
        requestPermissionForAlias(alias, call, "onMediaPermissionResult")
    }

    @PermissionCallback
    private fun onMediaPermissionResult(call: PluginCall) {
        val granted = getPermissionState(requiredAlias()) == PermissionState.GRANTED
        call.resolve(JSObject().put("granted", granted))
    }

    @PluginMethod
    fun scanDeviceMedia(call: PluginCall) {
        val limit = call.getInt("limit") ?: 500
        val resolver = context.contentResolver
        val items = JSArray()

        // 1. 扫描系统视频
        val videoProjection = arrayOf(
            MediaStore.Video.Media._ID,
            MediaStore.Video.Media.DISPLAY_NAME,
            MediaStore.Video.Media.SIZE,
            MediaStore.Video.Media.WIDTH,
            MediaStore.Video.Media.HEIGHT,
            MediaStore.Video.Media.DURATION,
            MediaStore.Video.Media.DATE_TAKEN,
            MediaStore.Video.Media.DATE_ADDED,
            MediaStore.Video.Media.BUCKET_DISPLAY_NAME
        )

        resolver.query(
            MediaStore.Video.Media.EXTERNAL_CONTENT_URI,
            videoProjection,
            null,
            null,
            "${MediaStore.Video.Media.DATE_ADDED} DESC"
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
            val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.SIZE)
            val widthCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.WIDTH)
            val heightCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.HEIGHT)
            val durationCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DURATION)
            val takenCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_TAKEN)
            val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.DATE_ADDED)
            val bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Video.Media.BUCKET_DISPLAY_NAME)

            var count = 0
            while (cursor.moveToNext() && count < limit / 2) {
                val id = cursor.getLong(idCol)
                val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
                val displayName = cursor.getString(nameCol) ?: "VID_$id.mp4"
                val sizeBytes = cursor.getLong(sizeCol)
                val durationMs = cursor.getLong(durationCol)
                val takenMs = cursor.getLong(takenCol).let { if (it > 0) it else cursor.getLong(addedCol) * 1000L }

                val obj = JSObject().apply {
                    put("id", "vid-$id")
                    put("uri", uri.toString())
                    put("previewUrl", uri.toString())
                    put("title", displayName.substringBeforeLast('.'))
                    put("fileName", displayName)
                    put("mediaType", "video")
                    put("takenAtMs", takenMs)
                    put("album", cursor.getString(bucketCol) ?: "相机视频")
                    put("sizeBytes", sizeBytes)
                    put("width", cursor.getInt(widthCol).takeIf { it > 0 } ?: 1080)
                    put("height", cursor.getInt(heightCol).takeIf { it > 0 } ?: 1920)
                    put("durationSec", (durationMs / 1000L).toInt().coerceAtLeast(1))
                    put("fps", 30)
                }
                items.put(obj)
                count++
            }
        }

        // 2. 扫描系统图片与截屏
        val imageProjection = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.DISPLAY_NAME,
            MediaStore.Images.Media.SIZE,
            MediaStore.Images.Media.WIDTH,
            MediaStore.Images.Media.HEIGHT,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED,
            MediaStore.Images.Media.BUCKET_DISPLAY_NAME
        )

        resolver.query(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
            imageProjection,
            null,
            null,
            "${MediaStore.Images.Media.DATE_ADDED} DESC"
        )?.use { cursor ->
            val idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID)
            val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME)
            val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE)
            val widthCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.WIDTH)
            val heightCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.HEIGHT)
            val takenCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN)
            val addedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED)
            val bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME)

            var count = 0
            while (cursor.moveToNext() && count < limit) {
                val id = cursor.getLong(idCol)
                val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
                val displayName = cursor.getString(nameCol) ?: "IMG_$id.jpg"
                val album = cursor.getString(bucketCol) ?: "手机相册"
                val isScreenshot = album.contains("Screenshot", ignoreCase = true) ||
                    displayName.contains("Screenshot", ignoreCase = true) ||
                    album.contains("截屏")
                val takenMs = cursor.getLong(takenCol).let { if (it > 0) it else cursor.getLong(addedCol) * 1000L }

                val obj = JSObject().apply {
                    put("id", "img-$id")
                    put("uri", uri.toString())
                    put("previewUrl", uri.toString())
                    put("title", displayName.substringBeforeLast('.'))
                    put("fileName", displayName)
                    put("mediaType", if (isScreenshot) "screenshot" else "photo")
                    put("takenAtMs", takenMs)
                    put("album", album)
                    put("sizeBytes", cursor.getLong(sizeCol))
                    put("width", cursor.getInt(widthCol).takeIf { it > 0 } ?: 1080)
                    put("height", cursor.getInt(heightCol).takeIf { it > 0 } ?: 1440)
                }
                items.put(obj)
                count++
            }
        }

        call.resolve(JSObject().put("items", items))
    }

    /**
     * 安全移入安卓系统相册「最近删除」（保留 30 天）
     * 系统会弹出原生确认弹窗："允许「永恒相册」将这些项目移至回收站吗？"
     */
    @PluginMethod
    fun trashMediaItems(call: PluginCall) {
        val rawUris = call.getArray("uris")
        if (rawUris == null || rawUris.length() == 0) {
            call.resolve(JSObject().put("trashedCount", 0))
            return
        }

        val uriList = mutableListOf<Uri>()
        for (i in 0 until rawUris.length()) {
            rawUris.optString(i)?.takeIf { it.isNotBlank() }?.let {
                uriList.add(Uri.parse(it))
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val pendingIntent = MediaStore.createTrashRequest(context.contentResolver, uriList, true)
            val request = IntentSenderRequest.Builder(pendingIntent.intentSender).build()
            startIntentSenderForResult(call, request, "onSystemTrashResult")
        } else {
            // Android 10 及以下兼容回退
            var count = 0
            for (uri in uriList) {
                count += context.contentResolver.delete(uri, null, null)
            }
            call.resolve(JSObject().put("trashedCount", count))
        }
    }

    @ActivityCallback
    private fun onSystemTrashResult(call: PluginCall, result: ActivityResult) {
        if (result.resultCode == Activity.RESULT_OK) {
            val count = call.getArray("uris")?.length() ?: 0
            call.resolve(JSObject().put("trashedCount", count).put("cancelled", false))
        } else {
            call.resolve(JSObject().put("trashedCount", 0).put("cancelled", true))
        }
    }

    /**
     * 原生图片压缩并写回系统相册（支持 high 低压缩不降分辨率 / balanced 中压缩不降分辨率 / low 高压缩降低分辨率）
     * 视频硬件转码可在此接入 androidx.media3:media3-transformer（详见 ANDROID_APK_GUIDE.md）
     */
    @PluginMethod
    fun compressImageToGallery(call: PluginCall) {
        val uriStr = call.getString("uri") ?: return call.reject("Missing uri")
        val preset = call.getString("preset") ?: "balanced"
        val resolver = context.contentResolver
        val sourceUri = Uri.parse(uriStr)

        val bitmap = resolver.openInputStream(sourceUri)?.use { BitmapFactory.decodeStream(it) }
            ?: return call.reject("Cannot decode image")

        // 仅高压缩 (low 档) 降低分辨率；低压缩 (high) 与中压缩 (balanced) 保持原始分辨率
        val outputBitmap = if (preset == "low") {
            val longest = max(bitmap.width, bitmap.height)
            val targetMax = if (longest > 1920) 1920 else 1280
            if (longest > targetMax) {
                val scale = targetMax.toFloat() / longest.toFloat()
                Bitmap.createScaledBitmap(
                    bitmap,
                    (bitmap.width * scale).roundToInt(),
                    (bitmap.height * scale).roundToInt(),
                    true
                )
            } else {
                bitmap
            }
        } else {
            bitmap
        }

        val jpegQuality = when (preset) {
            "high" -> 82
            "low" -> 48
            else -> 68
        }

        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "YH_CMP_${preset}_${System.currentTimeMillis()}.jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/永恒相册")
            }
        }

        val newUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
            ?: return call.reject("Cannot insert compressed image")

        var writtenSize = 0L
        resolver.openOutputStream(newUri)?.use { out ->
            outputBitmap.compress(Bitmap.CompressFormat.JPEG, jpegQuality, out)
        }
        resolver.openAssetFileDescriptor(newUri, "r")?.use { afd ->
            writtenSize = afd.length
        }

        call.resolve(
            JSObject()
                .put("newUri", newUri.toString())
                .put("newSizeBytes", writtenSize)
                .put("newWidth", outputBitmap.width)
                .put("newHeight", outputBitmap.height)
                .put("preset", preset)
        )
    }
}
