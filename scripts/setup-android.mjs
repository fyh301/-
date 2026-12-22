import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidAppDir = path.join(rootDir, 'android', 'app', 'src', 'main');
const javaPackageDir = path.join(androidAppDir, 'java', 'com', 'yongheng', 'album');
const manifestPath = path.join(androidAppDir, 'AndroidManifest.xml');
const nativeSrcDir = path.join(rootDir, 'android-native');

if (!fs.existsSync(manifestPath)) {
  console.error('Error: android/ project not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Copy pure Java MainActivity + EternalAlbumPlugin + EternalMediaResponder into com.yongheng.album
fs.mkdirSync(javaPackageDir, { recursive: true });

for (const fileName of ['MainActivity.java', 'EternalAlbumPlugin.java', 'EternalMediaResponder.java']) {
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

// 2. Inject Android 12-15 gallery permissions into AndroidManifest.xml (idempotent)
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
];

const missingXml = permissionsToEnsure
  .filter((entry) => !manifest.includes(entry.key))
  .map((entry) => entry.xml);

if (missingXml.length > 0) {
  const insertion = `\n    <!-- 永恒相册系统相册访问权限 -->\n${missingXml.join('\n')}\n\n    <application`;
  if (manifest.includes('<application')) {
    manifest = manifest.replace('<application', insertion);
  } else {
    manifest = manifest.replace('</manifest>', `${missingXml.join('\n')}\n</manifest>`);
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`Injected ${missingXml.length} Android media permissions into AndroidManifest.xml`);
} else {
  console.log('AndroidManifest.xml already contains all required media permissions.');
}

console.log('Android native setup completed successfully.');
