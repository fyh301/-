import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidAppDir = path.join(rootDir, 'android', 'app', 'src', 'main');
const javaPackageDir = path.join(androidAppDir, 'java', 'com', 'yongheng', 'album');
const manifestPath = path.join(androidAppDir, 'AndroidManifest.xml');
const filePathsXmlPath = path.join(androidAppDir, 'res', 'xml', 'file_paths.xml');
const appGradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
const nativeSrcDir = path.join(rootDir, 'android-native');

if (!fs.existsSync(manifestPath)) {
  console.error('Error: android/ project not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Copy pure Java native classes into com.yongheng.album
fs.mkdirSync(javaPackageDir, { recursive: true });

for (const fileName of [
  'MainActivity.java',
  'EternalAlbumPlugin.java',
  'EternalMediaResponder.java',
  'EternalUpdater.java',
]) {
  const src = path.join(nativeSrcDir, fileName);
  const dest = path.join(javaPackageDir, fileName);
  if (!fs.existsSync(src)) {
    console.error(`Error: missing native source file ${src}`);
    process.exit(1);
  }
  fs.copyFileSync(src, dest);
  console.log(`Copied ${fileName} -> ${path.relative(rootDir, dest)}`);
}

// Remove any conflicting Kotlin files if an earlier template placed them
for (const legacyKt of ['MainActivity.kt', 'EternalAlbumPlugin.kt']) {
  const legacyPath = path.join(javaPackageDir, legacyKt);
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
  }
}

// 2. Inject Android 12-15 gallery + install-packages permissions into AndroidManifest.xml (idempotent)
let manifest = fs.readFileSync(manifestPath, 'utf8');

const permissionsToEnsure = [
  {
    key: 'android.permission.READ_MEDIA_IMAGES',
    xml: '    <uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
  },
  {
    key: 'android.permission.READ_MEDIA_VIDEO',
    xml: '    <uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
  },
  {
    key: 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
    xml: '    <uses-permission android:name="android.permission.READ_MEDIA_VISUAL_USER_SELECTED" />',
  },
  {
    key: 'android.permission.READ_EXTERNAL_STORAGE',
    xml: '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  },
  {
    key: 'android.permission.VIBRATE',
    xml: '    <uses-permission android:name="android.permission.VIBRATE" />',
  },
  {
    key: 'android.permission.REQUEST_INSTALL_PACKAGES',
    xml: '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  },
];

const missingXml = permissionsToEnsure
  .filter((entry) => !manifest.includes(entry.key))
  .map((entry) => entry.xml);

if (missingXml.length > 0) {
  const insertion = `\n    <!-- 永恒相册系统相册与在线更新权限 -->\n${missingXml.join('\n')}\n\n    <application`;
  if (manifest.includes('<application')) {
    manifest = manifest.replace('<application', insertion);
  } else {
    manifest = manifest.replace('</manifest>', `${missingXml.join('\n')}\n</manifest>`);
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`Injected ${missingXml.length} Android permissions into AndroidManifest.xml`);
} else {
  console.log('AndroidManifest.xml already contains all required permissions.');
}

// 3. Ensure FileProvider file_paths.xml authorizes cacheDir/apk_updates/ for in-app APK overlay installation
if (fs.existsSync(filePathsXmlPath)) {
  let filePaths = fs.readFileSync(filePathsXmlPath, 'utf8');
  if (!filePaths.includes('apk_updates')) {
    filePaths = filePaths.replace(
      '</paths>',
      '    <cache-path name="apk_updates" path="apk_updates/" />\n</paths>',
    );
    fs.writeFileSync(filePathsXmlPath, filePaths, 'utf8');
    console.log('Authorized cache-path apk_updates/ in res/xml/file_paths.xml');
  }
}

// 4. Configure versionCode, versionName, and optional permanent release keystore signing in android/app/build.gradle
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');

  const versionCode = Number(process.env.ANDROID_VERSION_CODE || 200);
  const versionName = process.env.ANDROID_VERSION_NAME || '1.2.0';
  if (Number.isFinite(versionCode) && versionCode > 0) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${Math.floor(versionCode)}`);
  }
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

  const keystoreFile = path.join(rootDir, 'android', 'app', 'yongheng-release.keystore');
  const hasReleaseSigning =
    fs.existsSync(keystoreFile) &&
    Boolean(process.env.ANDROID_KEYSTORE_PASSWORD) &&
    Boolean(process.env.ANDROID_KEY_ALIAS) &&
    Boolean(process.env.ANDROID_KEY_PASSWORD);

  if (hasReleaseSigning && !gradle.includes('signingConfigs')) {
    const signingBlock = `    signingConfigs {
        release {
            storeFile file("yongheng-release.keystore")
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes {`;

    gradle = gradle.replace(
      /(buildTypes\s*\{\s*release\s*\{)/,
      '$1\n            signingConfig signingConfigs.release',
    );
    gradle = gradle.replace('    buildTypes {', signingBlock);
    console.log('Configured permanent release signingConfig in android/app/build.gradle');
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(`Updated android/app/build.gradle (versionCode=${versionCode}, versionName=${versionName})`);
}

console.log('Android native setup completed successfully.');
