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

export const DEFAULT_NATIVE_VERSION = 3;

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
 * Enterprise multi-CDN hosts backed by GitHub ota-dist branch so mainland China
 * mobile networks can check and download OTA/APK updates reliably without a VPN.
 */
export const JSDELIVR_CDN_HOSTS: readonly string[] = [
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
  'cdn.jsdelivr.net',
  'testingcf.jsdelivr.net',
];

/**
 * Secondary HTTPS-only mirror prefixes for GitHub Releases fallback.
 */
export const GITHUB_MIRROR_PREFIXES: readonly string[] = [
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
];

interface ParsedJsDelivrGhUrl {
  host: string;
  repo: string;
  ref: string;
  filePath: string;
}

const JSDELIVR_GH_RE =
  /^https:\/\/([a-z0-9.-]+\.jsdelivr\.net)\/gh\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([^/\s?#]+)\/([^?\s#]+)(?:[?#].*)?$/i;

const GITHUB_RELEASE_RE =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/releases\/latest\/download\/([^?\s#]+)$/i;

function parseJsDelivrGhUrl(rawUrl: string): ParsedJsDelivrGhUrl | null {
  const match = rawUrl.trim().match(JSDELIVR_GH_RE);
  if (!match) return null;
  return {
    host: match[1].toLowerCase(),
    repo: match[2],
    ref: match[3],
    filePath: match[4],
  };
}

export function extractJsDelivrHost(url: string): string {
  const parsed = parseJsDelivrGhUrl(url);
  return parsed ? parsed.host : '';
}

export interface ManifestRacePlan {
  primary: string[];
  fallback: string[];
}

/**
 * Builds a two-tier manifest race plan:
 * - primary: all 4 jsDelivr CDN nodes pointing to @ota-dist/version.json (raced in parallel)
 * - fallback: GitHub Release mirrors + direct GitHub Release URL
 */
export function buildManifestRacePlan(repoOrUrl: string): ManifestRacePlan {
  const trimmed = (repoOrUrl || '').trim();
  if (!trimmed) {
    return { primary: [], fallback: [] };
  }

  // Case 1: User pasted a direct jsDelivr URL (e.g. https://fastly.jsdelivr.net/gh/owner/repo@ota-dist/version.json)
  const parsedCdn = parseJsDelivrGhUrl(trimmed);
  if (parsedCdn) {
    const hosts = [
      parsedCdn.host,
      ...JSDELIVR_CDN_HOSTS.filter((h) => h !== parsedCdn.host),
    ];
    const primary = hosts.map(
      (host) => `https://${host}/gh/${parsedCdn.repo}@${parsedCdn.ref}/${parsedCdn.filePath}`,
    );
    const ghReleaseUrl = `https://github.com/${parsedCdn.repo}/releases/latest/download/version.json`;
    const fallback =
      parsedCdn.ref === 'ota-dist'
        ? [...GITHUB_MIRROR_PREFIXES.map((prefix) => `${prefix}${ghReleaseUrl}`), ghReleaseUrl]
        : [];
    return { primary, fallback };
  }

  // Case 2: GitHub repo slug ("owner/repo") or GitHub Releases latest version.json URL
  const resolved = resolveManifestUrl(trimmed);
  if (!resolved) {
    return { primary: [], fallback: [] };
  }

  const ghMatch = resolved.match(GITHUB_RELEASE_RE);
  if (ghMatch) {
    const repo = ghMatch[1];
    const primary = JSDELIVR_CDN_HOSTS.map(
      (host) => `https://${host}/gh/${repo}@ota-dist/version.json`,
    );
    const fallback = [
      ...GITHUB_MIRROR_PREFIXES.map((prefix) => `${prefix}${resolved}`),
      resolved,
    ];
    return { primary, fallback };
  }

  // Case 3: Custom non-GitHub HTTPS manifest URL
  return { primary: [resolved], fallback: [] };
}

function pickBestRaceError(errors: unknown[]): Error {
  const normalized = errors.map((e) => (e instanceof Error ? e : new Error(String(e || 'Unknown error'))));
  // Prefer a concrete HTTP error (e.g. 404) over generic parse errors if present, else first error
  const httpErr = normalized.find((e) => /http\s+\d+/i.test(e.message));
  return httpErr || normalized[0] || new Error('连接更新服务器超时');
}

async function raceUrlGroup(
  urls: string[],
  fetcher: (url: string) => Promise<string>,
): Promise<{ manifest: UpdateManifest; url: string }> {
  if (urls.length === 0) {
    throw new Error('No candidate URLs');
  }
  const tasks = urls.map(async (url) => {
    const rawJson = await fetcher(url);
    const manifest = parseUpdateManifest(rawJson);
    if (!manifest) {
      throw new Error('Invalid update manifest');
    }
    return { manifest, url };
  });
  try {
    return await Promise.any(tasks);
  } catch (err) {
    if (err instanceof AggregateError && Array.isArray(err.errors)) {
      throw pickBestRaceError(err.errors);
    }
    throw err;
  }
}

/**
 * Concurrently races all primary CDN nodes via Promise.any so checks resolve
 * as fast as the quickest reachable node (~0.2s), falling back to secondary
 * release mirrors only if the entire primary tier fails.
 */
export async function raceManifestFetch(
  plan: ManifestRacePlan,
  fetcher: (url: string) => Promise<string>,
): Promise<{ manifest: UpdateManifest; url: string }> {
  let primaryErr: unknown = null;
  if (plan.primary.length > 0) {
    try {
      return await raceUrlGroup(plan.primary, fetcher);
    } catch (err) {
      primaryErr = err;
    }
  }
  if (plan.fallback.length > 0) {
    try {
      return await raceUrlGroup(plan.fallback, fetcher);
    } catch (fallbackErr) {
      throw primaryErr ?? fallbackErr;
    }
  }
  throw primaryErr ?? new Error('未配置有效的更新源');
}

/**
 * Builds an ordered download URL list for web-bundle.zip or yongheng-album.apk:
 * - Prioritizes the fastest jsDelivr CDN host that just won the manifest race
 * - Fails over across the remaining 3 jsDelivr CDN hosts
 * - Falls back to GitHub Releases mirrors + direct GitHub Release asset
 */
export function buildAssetFallbackUrls(
  rawUrl: string,
  preferredCdnHost = '',
  preferredMirrorPrefix = '',
): string[] {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed || !trimmed.toLowerCase().startsWith('https://')) {
    return [];
  }

  const parsedCdn = parseJsDelivrGhUrl(trimmed);
  if (parsedCdn) {
    const orderedHosts: string[] = [];
    const normalizedPreferred = preferredCdnHost.trim().toLowerCase();
    if (
      normalizedPreferred &&
      normalizedPreferred.endsWith('.jsdelivr.net')
    ) {
      orderedHosts.push(normalizedPreferred);
    }
    if (!orderedHosts.includes(parsedCdn.host)) {
      orderedHosts.push(parsedCdn.host);
    }
    for (const host of JSDELIVR_CDN_HOSTS) {
      if (!orderedHosts.includes(host)) {
        orderedHosts.push(host);
      }
    }

    const urls = orderedHosts.map(
      (host) => `https://${host}/gh/${parsedCdn.repo}@${parsedCdn.ref}/${parsedCdn.filePath}`,
    );

    // Map versioned ota-dist filenames back to standard GitHub Release asset names as final fallback
    const baseName = parsedCdn.filePath.split('/').pop() || parsedCdn.filePath;
    let releaseFileName = baseName;
    if (/^web-bundle.*\.zip$/i.test(baseName)) {
      releaseFileName = 'web-bundle.zip';
    } else if (/^yongheng-album.*\.apk$/i.test(baseName)) {
      releaseFileName = 'yongheng-album.apk';
    }
    const ghReleaseUrl = `https://github.com/${parsedCdn.repo}/releases/latest/download/${releaseFileName}`;
    for (const prefix of GITHUB_MIRROR_PREFIXES) {
      urls.push(`${prefix}${ghReleaseUrl}`);
    }
    urls.push(ghReleaseUrl);
    return urls;
  }

  if (trimmed.toLowerCase().startsWith('https://github.com/')) {
    return applyMirrorPrefixToUrl(trimmed, preferredMirrorPrefix);
  }

  return [trimmed];
}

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
    return '连接更新服务器超时，已并发尝试全部国内 CDN 与加速线路均未通，请检查网络后重试';
  }
  if (lower.includes('404')) {
    return '未找到已发布版本（请确认 GitHub 仓库已设为公开且已完成至少一次构建发布）';
  }
  if (lower.includes('http ')) {
    return `更新服务器响应异常（${raw.slice(0, 48)}），请稍后重试`;
  }
  return raw ? `更新失败：${raw.slice(0, 60)}` : '检查更新失败，请稍后重试';
}

