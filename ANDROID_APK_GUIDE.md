# 「永恒相册」安卓 APK 打包指南 (`com.yongheng.album`)

本项目已配好 **GitHub 云端全自动打包 APK 工作流**（`.github/workflows/build-android-apk.yml`）、Capacitor 配置（`capacitor.config.json`）、自动化配置脚本（`scripts/setup-android.mjs`）以及安卓原生相册插件（`android-native/EternalAlbumPlugin.java`）。

安装 `.apk` 到安卓手机后，应用将支持真机自动申请系统相册权限、全盘扫描相册与截屏/视频、识别 ≤2 秒极短片段，并在删除 / 压缩「全部替换」时安全移入系统相册「最近删除」（保留 30 天）。

---

## 方式一：GitHub 云端免安装自动打 APK（最推荐，约 3 分钟出包）

**无需在电脑安装 Android Studio 或配置任何环境**，完全免费：

1. 在 AI Studio 右上角将本项目 **导出为 ZIP**（或直接同步到 GitHub）。
2. 在 [GitHub](https://github.com) 新建一个仓库（公开或私有均可），把项目全部文件上传并推送到 `main` 分支（确保 `.github/workflows/build-android-apk.yml` 一并上传）。
3. 打开 GitHub 仓库顶部的 **Actions** 页面：
   - 推送代码后会自动开始运行 **Build Android APK**；也可以点击左侧 **Build Android APK → Run workflow** 手动触发。
4. 等待约 2～3 分钟变成绿色对勾 ✅ 后，点进本次运行记录，在页面最底部 **Artifacts** 区域点击下载 **`yongheng-album-apk`**，解压即可得到 `yongheng-album-debug.apk`，直接微信/QQ 发给朋友点击安装即可（安卓系统提示“未知来源安装”点允许即可）。

---

## 方式二：在自己电脑用 Android Studio 本地打包

### 环境准备
- **Node.js 20+**
- **Android Studio**（自带 Android SDK 与 JDK 21）

### 一键初始化并打开安卓工程
在项目根目录打开终端，依次运行：

```bash
# 1) 安装依赖并构建最新网页产物 dist/
npm install --legacy-peer-deps
npm run build

# 2) 安装 Capacitor 7 安卓打包依赖并生成原生 android/ 工程
npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/android@7 @capacitor/cli@7
npx cap add android

# 3) 自动注入永恒相册原生相册插件与 Android 12-15 媒体权限
node scripts/setup-android.mjs
npx cap sync android

# 4) 在 Android Studio 中打开工程
npx cap open android
```

在 Android Studio 中等待 Gradle 同步完成后：
- **生成 APK 发给朋友**：点击顶部菜单 **Build → Build Bundle(s) / APK(s) → Build APK(s)**，完成后在 `android/app/build/outputs/apk/debug/app-debug.apk` 找到安装包。
- **数据线直连手机安装**：手机开启「USB 调试」连接电脑，点击顶部绿色 **Run ▶** 按钮直接安装测试。
