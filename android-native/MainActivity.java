package com.yongheng.album;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 启动前校验热更新完整性；若安装了新版 APK 自动清理旧热更，永不白屏
        EternalUpdater.sanitizeOtaBeforeBridgeInit(this);
        registerPlugin(EternalAlbumPlugin.class);
        super.onCreate(savedInstanceState);

        // 挂载同源按需缩略图/预览图拦截器，彻底摆脱扫描期逐张解码，支持万级相册秒开
        if (getBridge() != null) {
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public WebResourceResponse shouldInterceptRequest(
                    WebView view,
                    WebResourceRequest request
                ) {
                    if (request != null && EternalMediaResponder.isMediaRequest(request.getUrl())) {
                        WebResourceResponse response = EternalMediaResponder.handle(
                            getApplicationContext(),
                            request
                        );
                        if (response != null) {
                            return response;
                        }
                    }
                    return super.shouldInterceptRequest(view, request);
                }
            });
        }

        // 适配 Android 15 全面屏边缘到边缘机制与灵动岛 / 挖孔屏安全区，彻底避免顶部和底部遮挡
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().getDecorView().setBackgroundColor(Color.WHITE);

        WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(true);
            insetsController.setAppearanceLightNavigationBars(true);
        }

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.WHITE);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                );
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }
}
