export interface UpdateManifest {
  appId: string;
  versionName: string;
  webVersion: number;
  nativeVersion: number;
  signedRelease: boolean;
  webBundleUrl: string;
  webBundleSizeBytes: number;
  apkUrl: string;
  apkSizeBytes: number;
  releaseNotes: string;
  publishedAt: string;
}

export interface LocalVersionInfo {
  versionName: string;
  webVersion: number;
  nativeVersion: number;
  usingOta: boolean;
}

export type UpdateDecision =
  | {
      kind: 'up_to_date';
      manifest: UpdateManifest;
    }
  | {
      kind: 'ota';
      manifest: UpdateManifest;
      sizeBytes: number;
    }
  | {
      kind: 'apk';
      manifest: UpdateManifest;
      sizeBytes: number;
    };

export const DEFAULT_NATIVE_VERSION = 2;

export function getBundledBuildInfo(): {
  updateRepo: string;
  webVersion: number;
  nativeVersion: number;
  versionName: string;
} {
  const env =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env as Record<string, string | undefined>)
      : {};
  const nativeVersion = Math.max(
    1,
    Number(env.VITE_NATIVE_VERSION) || DEFAULT_NATIVE_VERSION,
  );
  const webVersion = Math.max(0, Number(env.VITE_WEB_VERSION) || 0);
  const versionName =
    (env.VITE_APP_VERSION_NAME || '').trim() || `1.${nativeVersion}.${webVersion}`;
  const updateRepo = (env.VITE_UPDATE_REPO || '').trim();
  return {
    updateRepo,
    webVersion,
    nativeVersion,
    versionName,
  };
}

/**
 * Accepts either a GitHub "owner/repo" slug or a direct HTTPS URL to version.json.
 * Returns empty string if input is blank or invalid.
 */
export function resolveManifestUrl(repoOrUrl: string): string {
  const trimmed = (repoOrUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase().startsWith('https://')) {
    return trimmed;
  }
  const normalized = trimmed
    .replace(/^github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '');
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(normalized)) {
    return `https://github.com/${normalized}/releases/latest/download/version.json`;
  }
  return '';
}

function isSafeHttpsUrl(value: unknown): value is string {
  return typeof value === 'string' && value.trim().toLowerCase().startsWith('https://');
}

export function parseUpdateManifest(rawJson: string): UpdateManifest | null {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const webVersion = Number(parsed.webVersion);
    const nativeVersion = Number(parsed.nativeVersion);
    if (!Number.isFinite(webVersion) || webVersion < 0) return null;
    if (!Number.isFinite(nativeVersion) || nativeVersion < 1) return null;
    if (!isSafeHttpsUrl(parsed.webBundleUrl) || !isSafeHttpsUrl(parsed.apkUrl)) {
      return null;
    }

    return {
      appId: typeof parsed.appId === 'string' ? parsed.appId : 'com.yongheng.album',
      versionName:
        typeof parsed.versionName === 'string' && parsed.versionName.trim()
          ? parsed.versionName.trim()
          : `1.${nativeVersion}.${webVersion}`,
      webVersion: Math.floor(webVersion),
      nativeVersion: Math.floor(nativeVersion),
      signedRelease: Boolean(parsed.signedRelease),
      webBundleUrl: parsed.webBundleUrl.trim(),
      webBundleSizeBytes: Math.max(0, Number(parsed.webBundleSizeBytes) || 0),
      apkUrl: parsed.apkUrl.trim(),
      apkSizeBytes: Math.max(0, Number(parsed.apkSizeBytes) || 0),
      releaseNotes:
        typeof parsed.releaseNotes === 'string' && parsed.releaseNotes.trim()
          ? parsed.releaseNotes.trim()
          : '常规功能优化与体验提升',
      publishedAt:
        typeof parsed.publishedAt === 'string' ? parsed.publishedAt : '',
    };
  } catch {
    return null;
  }
}

/**
 * Decides whether a remote release requires:
 * - 'apk' (Scheme B: native layer upgraded -> overlay APK install)
 * - 'ota' (Scheme A: web layer upgraded -> ~300KB instant hot update)
 * - 'up_to_date' (already on latest)
 */
export function evaluateUpdateDecision(
  current: LocalVersionInfo,
  remote: UpdateManifest,
): UpdateDecision {
  if (remote.nativeVersion > current.nativeVersion) {
    return {
      kind: 'apk',
      manifest: remote,
      sizeBytes: remote.apkSizeBytes,
    };
  }
  if (remote.webVersion > current.webVersion) {
    return {
      kind: 'ota',
      manifest: remote,
      sizeBytes: remote.webBundleSizeBytes,
    };
  }
  return {
    kind: 'up_to_date',
    manifest: remote,
  };
}

/**
 * HTTPS-only mirror prefixes for GitHub Releases so mainland China mobile networks
 * can check and download OTA/APK updates reliably without requiring a VPN.
 */
export const GITHUB_MIRROR_PREFIXES: readonly string[] = [
  'https://gh-proxy.com/',
  'https://ghfast.top/',
  'https://ghproxy.net/',
];

export function buildMirrorCandidateUrls(rawUrl: string): string[] {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !trimmed.toLowerCase().startsWith('https://')) {
    return [];
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('https://github.com/')) {
    return [
      ...GITHUB_MIRROR_PREFIXES.map((prefix) => `${prefix}${trimmed}`),
      trimmed,
    ];
  }
  return [trimmed];
}

export function extractMirrorPrefix(succeededUrl: string): string {
  for (const prefix of GITHUB_MIRROR_PREFIXES) {
    if (succeededUrl.startsWith(prefix)) {
      return prefix;
    }
  }
  return '';
}

export function applyMirrorPrefixToUrl(
  rawUrl: string,
  preferredPrefix: string,
): string[] {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !trimmed.toLowerCase().startsWith('https://')) {
    return [];
  }
  if (!trimmed.toLowerCase().startsWith('https://github.com/')) {
    return [trimmed];
  }
  const ordered: string[] = [];
  if (preferredPrefix) {
    ordered.push(`${preferredPrefix}${trimmed}`);
  }
  for (const prefix of GITHUB_MIRROR_PREFIXES) {
    const candidate = `${prefix}${trimmed}`;
    if (!ordered.includes(candidate)) {
      ordered.push(candidate);
    }
  }
  ordered.push(trimmed);
  return ordered;
}

export function formatUpdateErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('failed to connect') ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('connectexception') ||
    lower.includes('econnrefused') ||
    lower.includes('unable to resolve host') ||
    lower.includes('unknownhost')
  ) {
    return '连接更新服务器超时，已自动尝试全部加速线路均未通，请检查网络后重试';
  }
  if (lower.includes('404')) {
    return '未找到已发布版本（请确认 GitHub 仓库已设为公开且已完成至少一次构建发布）';
  }
  if (lower.includes('http ')) {
    return `更新服务器响应异常（${raw.slice(0, 48)}），请稍后重试`;
  }
  return raw ? `更新失败：${raw.slice(0, 60)}` : '检查更新失败，请稍后重试';
}

