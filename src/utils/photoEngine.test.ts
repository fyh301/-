import assert from 'node:assert/strict';
import test from 'node:test';
import { SEED_PHOTOS } from '../data/seedPhotos.ts';
import type { PhotoItem } from '../types/photo.ts';
import {
  EMPTY_NATIVE_OVERLAY,
  extractNativeOverlay,
  mergeStreamingBatch,
} from './nativeStateOverlay.ts';
import {
  applyMirrorPrefixToUrl,
  buildAssetFallbackUrls,
  buildManifestRacePlan,
  buildMirrorCandidateUrls,
  evaluateUpdateDecision,
  extractJsDelivrHost,
  extractMirrorPrefix,
  formatUpdateErrorMessage,
  GITHUB_MIRROR_PREFIXES,
  JSDELIVR_CDN_HOSTS,
  parseUpdateManifest,
  raceManifestFetch,
  resolveManifestUrl,
} from './updateEngine.ts';
import {
  applyVisualEnrichmentToPhotos,
  computeDHashFromGrayscale,
  computeExposureScore,
  computeLaplacianSharpnessFromGrayscale,
  computeVHashFromGrayscale,
  computeVisualEnrichmentMap,
  detectIsScreenshot,
  hammingDistanceHex,
  spatialColorDistance,
  type VisualFeatureRecord,
} from './visualAnalysisEngine.ts';
import {
  applyCompressionResults,
  applySwipeDecision,
  batchKeepPhotos,
  batchMoveToTrash,
  computeCleanupStats,
  computeSmartHealthReport,
  computeStorageBreakdown,
  DEFAULT_ORGANIZE_FILTER,
  describeOrganizeFilter,
  emptyTrashPermanently,
  estimateCompression,
  filterOrganizePhotos,
  formatBytes,
  formatDuration,
  formatProgressPercent,
  getCompressionSizeColorClass,
  getDeckScopeKey,
  getFolderSwipePhotos,
  getOnThisDayPhotos,
  getShortClipVideos,
  groupBySizeTier,
  groupByYearMonths,
  groupSimilarPhotos,
  isPureAllFilter,
  movePhotoToAlbum,
  pickSmartBestPhotoIds,
  resetAllReviews,
  resolveDeckStartIndex,
  restoreFromTrash,
  scorePhotoForBestSelection,
  toggleOrganizeMediaType,
  undoLastAction,
} from './photoEngine.ts';

test('formatBytes and formatDuration format storage and video lengths cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1_048_576), '1.0 MB');
  assert.equal(formatBytes(1_073_741_824), '1.00 GB');
  assert.equal(formatBytes(1_099_511_627_776), '1.00 TB');
  assert.equal(formatDuration(273), '4:33');
  assert.equal(formatDuration(51), '0:51');
});

test('groupByYearMonths marks 2024-11 completed and supports desc/asc sort direction', () => {
  const descGroups = groupByYearMonths(SEED_PHOTOS, DEFAULT_ORGANIZE_FILTER, 'desc');
  assert.equal(descGroups[0].yearKey, '2026');
  const y2024 = descGroups.find((g) => g.yearKey === '2024');
  assert.ok(y2024);
  const nov = y2024.months.find((m) => m.monthKey === '2024-11');
  assert.ok(nov);
  assert.equal(nov.isCompleted, true);

  const ascGroups = groupByYearMonths(SEED_PHOTOS, DEFAULT_ORGANIZE_FILTER, 'asc');
  assert.equal(ascGroups[0].yearKey, '2024');
});

test('OrganizeFilterState matches exact 7-icon single/multi-select and exclusion rules', () => {
  // 1) Pure All (default): Icon 1 active, black text "全部照片"
  assert.equal(isPureAllFilter(DEFAULT_ORGANIZE_FILTER), true);
  assert.deepEqual(describeOrganizeFilter(DEFAULT_ORGANIZE_FILTER), {
    text: '全部照片',
    isFiltered: false,
  });

  // 2) Single select: 照片
  const onlyPhoto = toggleOrganizeMediaType(DEFAULT_ORGANIZE_FILTER, 'photo');
  assert.equal(isPureAllFilter(onlyPhoto), false);
  assert.deepEqual(describeOrganizeFilter(onlyPhoto), {
    text: '照片',
    isFiltered: true,
  });
  assert.ok(filterOrganizePhotos(SEED_PHOTOS, onlyPhoto).every((p) => p.mediaType === 'photo'));

  // 3) Single exclusion only: 全部照片 (不在相簿中)
  const onlyExcludeAlbum = { ...DEFAULT_ORGANIZE_FILTER, excludeInAlbum: true };
  assert.equal(isPureAllFilter(onlyExcludeAlbum), false);
  assert.deepEqual(describeOrganizeFilter(onlyExcludeAlbum), {
    text: '全部照片 (不在相簿中)',
    isFiltered: true,
  });
  const uncategorized = filterOrganizePhotos(SEED_PHOTOS, onlyExcludeAlbum);
  assert.ok(uncategorized.length > 0 && uncategorized.length < SEED_PHOTOS.length);

  // 4) Single type + exclusion: 截屏 (不在相簿中)
  const ssNotInAlbum = {
    mediaTypes: ['screenshot'] as const,
    excludeInAlbum: true,
    excludeFavorite: false,
  };
  assert.deepEqual(describeOrganizeFilter({ ...ssNotInAlbum, mediaTypes: ['screenshot'] }), {
    text: '截屏 (不在相簿中)',
    isFiltered: true,
  });
  const ssItems = filterOrganizePhotos(SEED_PHOTOS, {
    mediaTypes: ['screenshot'],
    excludeInAlbum: true,
    excludeFavorite: false,
  });
  assert.ok(ssItems.length >= 2 && ssItems.every((p) => p.mediaType === 'screenshot'));

  // 5) Multi-select + both exclusions: 照片、实况照片 (不在相簿中、不在个人收藏中)
  let multi = toggleOrganizeMediaType(DEFAULT_ORGANIZE_FILTER, 'live');
  multi = toggleOrganizeMediaType(multi, 'photo'); // canonical order keeps 照片 before 实况照片
  multi = { ...multi, excludeInAlbum: true, excludeFavorite: true };
  assert.deepEqual(describeOrganizeFilter(multi), {
    text: '照片、实况照片 (不在相簿中、不在个人收藏中)',
    isFiltered: true,
  });
  const multiItems = filterOrganizePhotos(SEED_PHOTOS, multi);
  assert.ok(
    multiItems.every(
      (p) => (p.mediaType === 'photo' || p.mediaType === 'live') && !p.favorite,
    ),
  );

  // 6) All 4 media types + both exclusions
  const allFourAndExcl = {
    mediaTypes: ['photo', 'live', 'video', 'screenshot'] as Array<'photo' | 'live' | 'video' | 'screenshot'>,
    excludeInAlbum: true,
    excludeFavorite: true,
  };
  assert.deepEqual(describeOrganizeFilter(allFourAndExcl), {
    text: '照片、实况照片、视频、截屏 (不在相簿中、不在个人收藏中)',
    isFiltered: true,
  });

  // 7) Progress percent formatting: 0% (no decimal), 100%, 1 decimal otherwise
  assert.equal(formatProgressPercent(0, 35), '0');
  assert.equal(formatProgressPercent(4, 4), '100');
  assert.equal(formatProgressPercent(40, 3867), '1.0');
  assert.equal(formatProgressPercent(213, 6851), '3.1');
});

test('On This Day returns 4 historical items and swipe + undo + album move work cleanly', () => {
  let state = resetAllReviews(SEED_PHOTOS);
  const otd = getOnThisDayPhotos(state.photos);
  assert.equal(otd.length, 4);

  const targetId = otd[0].id;
  state = applySwipeDecision(state, targetId, 'trash');
  assert.equal(state.photos.find((p) => p.id === targetId)?.status, 'trashed');

  state = undoLastAction(state);
  assert.equal(state.photos.find((p) => p.id === targetId)?.status, 'unreviewed');

  state = movePhotoToAlbum(state, targetId, '家庭影集');
  const moved = state.photos.find((p) => p.id === targetId);
  assert.equal(moved?.album, '家庭影集');
  assert.equal(moved?.status, 'kept');
});

test('groupSimilarPhotos identifies sharpest photo as bestPhotoId', () => {
  const clusters = groupSimilarPhotos(SEED_PHOTOS);
  assert.ok(clusters.length >= 3);
  for (const cluster of clusters) {
    const maxSharpness = Math.max(...cluster.photos.map((p) => p.sharpnessScore));
    const best = cluster.photos.find((p) => p.id === cluster.bestPhotoId);
    assert.equal(best?.sharpnessScore, maxSharpness);
  }
});

test('computeStorageBreakdown and groupBySizeTier separate videos and photos accurately', () => {
  const breakdown = computeStorageBreakdown(SEED_PHOTOS);
  assert.ok(breakdown.categories.video.count >= 8);
  assert.ok(breakdown.categories.photo.count >= 10);

  const videoTiers = groupBySizeTier(SEED_PHOTOS, 'video');
  assert.ok(videoTiers.some((t) => t.tierKey === 'over-100m'));
  assert.ok(videoTiers.some((t) => t.tierKey === '10m-100m'));
  assert.ok(videoTiers.some((t) => t.tierKey === 'under-10m'));

  const photoTiers = groupBySizeTier(SEED_PHOTOS, 'photo');
  assert.ok(photoTiers.some((t) => t.tierKey === 'over-10m'));

  // Real 1 TB Android device storage override must replace 128 GB web demo baseline
  const oneTb = 1024 * 1024 * 1024 * 1024;
  const free720Gb = 720 * 1024 * 1024 * 1024;
  const realBreakdown = computeStorageBreakdown(SEED_PHOTOS, {
    totalBytes: oneTb,
    availableBytes: free720Gb,
  });
  assert.equal(realBreakdown.deviceCapacityBytes, oneTb);
  assert.equal(realBreakdown.availableBytes, free720Gb);
  assert.equal(formatBytes(realBreakdown.deviceCapacityBytes), '1.00 TB');
});

test('compression presets hit ~70%/80%/90% savings and only low preset reduces resolution', () => {
  const sampleVideo = SEED_PHOTOS.find((p) => p.id === 'v-otd-2'); // 1080x1920 30fps
  assert.ok(sampleVideo);

  const high = estimateCompression(sampleVideo, 'high');
  const balanced = estimateCompression(sampleVideo, 'balanced');
  const low = estimateCompression(sampleVideo, 'low');

  // Exact ratios: -70%, -80%, -90%
  assert.equal(high.savedPercent, 70);
  assert.equal(balanced.savedPercent, 80);
  assert.equal(low.savedPercent, 90);

  // Resolution preserved for high (低压缩) & balanced (中压缩); lowered ONLY for low (高压缩)
  assert.equal(high.targetWidth, sampleVideo.width);
  assert.equal(high.targetHeight, sampleVideo.height);
  assert.equal(balanced.targetWidth, sampleVideo.width);
  assert.equal(balanced.targetHeight, sampleVideo.height);
  assert.ok(low.targetWidth < sampleVideo.width);
  assert.ok(low.targetHeight < sampleVideo.height);

  // 4-color text classes match white / yellow / orange / red
  assert.equal(getCompressionSizeColorClass(undefined), 'text-white');
  assert.equal(getCompressionSizeColorClass('high'), 'text-[#FACC15]');
  assert.equal(getCompressionSizeColorClass('balanced'), 'text-[#FB923C]');
  assert.equal(getCompressionSizeColorClass('low'), 'text-[#F87171]');
});

test('applyCompressionResults supports multi-pass Replace and non-destructive Save Copy', () => {
  let state = resetAllReviews(SEED_PHOTOS);
  const initialCount = state.photos.length;
  const video = state.photos.find((p) => p.id === 'v-otd-2')!;
  const origSize = video.sizeBytes;

  // 1) Save Copy keeps original untouched and appends compressed copy
  const estHigh = estimateCompression(video, 'high');
  const savedState = applyCompressionResults(
    state,
    [
      {
        photoId: video.id,
        newSizeBytes: estHigh.targetBytes,
        preset: 'high',
        newWidth: estHigh.targetWidth,
        newHeight: estHigh.targetHeight,
      },
    ],
    'save_copy',
  );
  assert.equal(savedState.photos.length, initialCount + 1);
  assert.equal(savedState.photos.find((p) => p.id === video.id)?.sizeBytes, origSize);
  assert.equal(savedState.photos.find((p) => p.id === video.id)?.compressedPreset, undefined);
  const copy = savedState.photos.find((p) => p.id.startsWith(`${video.id}-cmp-`));
  assert.ok(copy);
  assert.equal(copy.compressedPreset, 'high');
  assert.equal(copy.sizeBytes, estHigh.targetBytes);

  // 2) Multi-pass Replace shrinks repeatedly and increments compressionCount
  state = applyCompressionResults(
    state,
    [
      {
        photoId: video.id,
        newSizeBytes: estHigh.targetBytes,
        preset: 'high',
        newWidth: estHigh.targetWidth,
        newHeight: estHigh.targetHeight,
      },
    ],
    'replace',
  );
  const afterPass1 = state.photos.find((p) => p.id === video.id)!;
  assert.equal(afterPass1.compressedPreset, 'high');
  assert.equal(afterPass1.compressionCount, 1);

  const estPass2 = estimateCompression(afterPass1, 'low');
  state = applyCompressionResults(
    state,
    [
      {
        photoId: video.id,
        newSizeBytes: estPass2.targetBytes,
        preset: 'low',
        newWidth: estPass2.targetWidth,
        newHeight: estPass2.targetHeight,
      },
    ],
    'replace',
  );
  const afterPass2 = state.photos.find((p) => p.id === video.id)!;
  assert.equal(afterPass2.compressedPreset, 'low');
  assert.equal(afterPass2.compressionCount, 2);
  assert.ok(afterPass2.sizeBytes < afterPass1.sizeBytes);
});

test('batchMoveToTrash, restoreFromTrash, and emptyTrashPermanently track freed bytes accurately', () => {
  let state = resetAllReviews(SEED_PHOTOS);
  const ids = [state.photos[0].id, state.photos[1].id];
  const expectedBytes = state.photos[0].sizeBytes + state.photos[1].sizeBytes;

  state = batchMoveToTrash(state, ids);
  assert.equal(computeCleanupStats(state).trashedCount, 2);

  state = restoreFromTrash(state, [ids[0]]);
  assert.equal(computeCleanupStats(state).trashedCount, 1);

  state = batchMoveToTrash(state, [ids[0]]);
  state = emptyTrashPermanently(state);
  const finalStats = computeCleanupStats(state);
  assert.equal(finalStats.trashedCount, 0);
  assert.equal(finalStats.permanentlyDeletedCount, 2);
  assert.equal(finalStats.permanentlyFreedBytes, expectedBytes);
});

test('getShortClipVideos (<=2s), pickSmartBestPhotoIds, and computeSmartHealthReport work accurately', () => {
  const shortClips = getShortClipVideos(SEED_PHOTOS);
  assert.equal(shortClips.length, 3);
  assert.ok(shortClips.every((v) => v.mediaType === 'video' && (v.durationSec ?? 99) <= 2));
  assert.ok((shortClips[0].durationSec ?? 0) <= (shortClips[2].durationSec ?? 0));

  const clusters = groupSimilarPhotos(SEED_PHOTOS);
  const { bestIds, discardIds } = pickSmartBestPhotoIds(clusters);
  assert.equal(bestIds.size, clusters.length);
  for (const id of bestIds) {
    assert.equal(discardIds.has(id), false);
  }
  assert.ok(discardIds.size > 0);

  const reportBefore = computeSmartHealthReport(SEED_PHOTOS);
  assert.equal(reportBefore.analyzedCount, SEED_PHOTOS.length);
  assert.ok(reportBefore.pendingCount > 0);
  assert.ok(reportBefore.reclaimableBytes > 0);
  assert.ok(reportBefore.healthScore >= 48 && reportBefore.healthScore <= 99);

  // Cleaning all discard items + short clips should reduce pendingCount and raise health score
  const cleanedState = batchMoveToTrash(resetAllReviews(SEED_PHOTOS), [
    ...Array.from(discardIds),
    ...shortClips.map((v) => v.id),
  ]);
  const reportAfter = computeSmartHealthReport(cleanedState.photos);
  assert.ok(reportAfter.pendingCount < reportBefore.pendingCount);
  assert.ok(reportAfter.healthScore >= reportBefore.healthScore);
});

test('getFolderSwipePhotos retains kept & trashed items in sequence, resolves start position, and batchKeepPhotos restores cleanly', () => {
  let state = resetAllReviews(SEED_PHOTOS);
  const filter = { mode: 'month' as const, value: '2026-12' };
  assert.equal(getDeckScopeKey(filter), 'month:2026-12');

  const initialItems = getFolderSwipePhotos(state.photos, filter);
  assert.ok(initialItems.length >= 4);

  // Keep item 0, trash item 1 -> both stay in sequence for swipe-right review & filmstrip badges
  state = applySwipeDecision(state, initialItems[0].id, 'keep');
  state = applySwipeDecision(state, initialItems[1].id, 'trash');

  const afterSwipe = getFolderSwipePhotos(state.photos, filter);
  assert.equal(afterSwipe.length, initialItems.length);
  assert.equal(afterSwipe[0].status, 'kept');
  assert.equal(afterSwipe[1].status, 'trashed');
  assert.equal(afterSwipe[2].status, 'unreviewed');

  // Start position: first_unreviewed jumps to index 2; last_viewed jumps to saved item
  assert.equal(resolveDeckStartIndex(afterSwipe, 'first_unreviewed', afterSwipe[0].id), 2);
  assert.equal(resolveDeckStartIndex(afterSwipe, 'last_viewed', afterSwipe[1].id), 1);

  // Batch keep restores trashed item back to kept and supports undo
  state = batchKeepPhotos(state, [initialItems[1].id]);
  assert.equal(state.photos.find((p) => p.id === initialItems[1].id)?.status, 'kept');
  state = undoLastAction(state);
  assert.equal(state.photos.find((p) => p.id === initialItems[1].id)?.status, 'trashed');
});

test('nativeStateOverlay handles 10,500 streamed native photos with compact persistence and live decision preservation', () => {
  const makeNativeItem = (idx: number): PhotoItem => ({
    id: `native-img-${idx}`,
    title: `IMG_${idx}`,
    fileName: `IMG_${idx}.jpg`,
    mediaType: idx % 10 === 0 ? 'video' : 'photo',
    src: `https://localhost/__yh_media__/preview/img/${idx}`,
    thumbSrc: `https://localhost/__yh_media__/thumb/img/${idx}`,
    takenAt: '2026-12-01T10:00:00.000Z',
    yearKey: '2026',
    monthKey: '2026-12',
    monthNumberLabel: '12月',
    monthLabel: '2026年12月',
    album: 'Camera',
    sizeBytes: 3_500_000,
    originalSizeBytes: 3_500_000,
    width: 4096,
    height: 3072,
    location: '本机系统相册',
    device: 'Android MediaStore',
    sharpnessScore: 86,
    isScreenshot: false,
    isBlurry: false,
    status: 'unreviewed',
    favorite: false,
    nativeUri: `content://media/external/images/media/${idx}`,
  });

  // Pre-existing overlay from previous session: item 1 kept + favorited, item 2 trashed, item 3 moved to custom album
  const seedOverlay = {
    ...EMPTY_NATIVE_OVERLAY,
    permanentlyFreedBytes: 50_000_000,
    permanentlyDeletedCount: 12,
    items: {
      'native-img-1': { s: 'k' as const, f: 1 as const },
      'native-img-2': { s: 't' as const },
      'native-img-3': { a: '旅行精选' },
    },
  };

  // Stream 10,500 photos in batches of 500 (simulating VIVO X200 Pro real device scan)
  let photos: PhotoItem[] = [];
  for (let start = 1; start <= 10_500; start += 500) {
    const batch: PhotoItem[] = [];
    for (let i = start; i < start + 500; i++) {
      batch.push(makeNativeItem(i));
    }
    photos = mergeStreamingBatch(photos, batch, seedOverlay);
    // Simulate user swiping item 10 while scan is still streaming!
    if (start === 1) {
      photos = photos.map((p) =>
        p.id === 'native-img-10' ? { ...p, status: 'kept' } : p,
      );
    }
  }

  assert.equal(photos.length, 10_500);
  assert.equal(photos[0].status, 'kept');
  assert.equal(photos[0].favorite, true);
  assert.equal(photos[1].status, 'trashed');
  assert.equal(photos[2].album, '旅行精选');
  assert.equal(photos[2].inUserAlbum, true);
  assert.equal(photos[9].status, 'kept');

  // Re-merging a duplicate batch preserves in-flight live decisions and never duplicates IDs
  photos = mergeStreamingBatch(photos, [makeNativeItem(10)], seedOverlay);
  assert.equal(photos.length, 10_500);
  assert.equal(photos[9].status, 'kept');

  // Compact overlay only stores the 4 touched items out of 10,500 (tiny footprint < 1KB!)
  const extracted = extractNativeOverlay(
    {
      photos,
      history: [],
      permanentlyFreedBytes: 50_000_000,
      permanentlyDeletedCount: 12,
      totalCompressedSavedBytes: 0,
      compressedItemCount: 0,
    },
    seedOverlay,
  );
  assert.equal(Object.keys(extracted.items).length, 4);
  assert.ok(JSON.stringify(extracted).length < 512);
});

test('updateEngine resolves GitHub release URLs, validates HTTPS manifests, and distinguishes OTA vs APK updates', () => {
  assert.equal(
    resolveManifestUrl('alice/eternal-album'),
    'https://github.com/alice/eternal-album/releases/latest/download/version.json',
  );
  assert.equal(
    resolveManifestUrl('https://mirror.example.com/yh/version.json'),
    'https://mirror.example.com/yh/version.json',
  );
  assert.equal(resolveManifestUrl('http://insecure.example.com/version.json'), '');

  // Reject insecure http:// bundle URLs
  assert.equal(
    parseUpdateManifest(
      JSON.stringify({
        webVersion: 12,
        nativeVersion: 2,
        webBundleUrl: 'http://evil.example.com/web-bundle.zip',
        apkUrl: 'https://github.com/alice/eternal-album/releases/latest/download/yongheng-album.apk',
      }),
    ),
    null,
  );

  const manifest = parseUpdateManifest(
    JSON.stringify({
      appId: 'com.yongheng.album',
      versionName: '1.2.15',
      webVersion: 15,
      nativeVersion: 2,
      signedRelease: true,
      webBundleUrl: 'https://github.com/alice/eternal-album/releases/latest/download/web-bundle.zip',
      webBundleSizeBytes: 312_000,
      apkUrl: 'https://github.com/alice/eternal-album/releases/latest/download/yongheng-album.apk',
      apkSizeBytes: 21_500_000,
      releaseNotes: '优化万张相册流畅度与视频自动播放',
      publishedAt: '2026-12-21T19:00:00.000Z',
    }),
  );
  assert.ok(manifest);

  // Same nativeVersion (2), newer webVersion (15 > 10) -> Scheme A OTA hot update
  const otaDecision = evaluateUpdateDecision(
    { versionName: '1.2.10', webVersion: 10, nativeVersion: 2, usingOta: false },
    manifest,
  );
  assert.equal(otaDecision.kind, 'ota');
  assert.equal(otaDecision.sizeBytes, 312_000);

  // Same webVersion (15) & nativeVersion (2) -> Up to date
  const latestDecision = evaluateUpdateDecision(
    { versionName: '1.2.15', webVersion: 15, nativeVersion: 2, usingOta: true },
    manifest,
  );
  assert.equal(latestDecision.kind, 'up_to_date');

  // Higher remote nativeVersion (3 > 2) -> Scheme B APK overlay install
  const apkDecision = evaluateUpdateDecision(
    { versionName: '1.2.15', webVersion: 15, nativeVersion: 2, usingOta: false },
    { ...manifest, nativeVersion: 3, versionName: '1.3.16', webVersion: 16 },
  );
  assert.equal(apkDecision.kind, 'apk');
  assert.equal(apkDecision.sizeBytes, 21_500_000);
});

test('detectIsScreenshot catches historical, cross-brand, migrated PNG, and scrolling screenshots without false positives on camera photos', () => {
  // Standard Android/Chinese folder & filenames
  assert.equal(
    detectIsScreenshot({ fileName: 'Screenshot_20261201.jpg', album: 'Screenshots', width: 1260, height: 2800 }),
    true,
  );
  assert.equal(
    detectIsScreenshot({ fileName: 'IMG_999.jpg', album: '屏幕截图', width: 1080, height: 2400 }),
    true,
  );
  // Old vivo/OPPO legacy screenshot moved into Camera/互传
  assert.equal(
    detectIsScreenshot({ fileName: 'S20230512-143022.jpg', album: '互传', width: 1080, height: 2340 }),
    true,
  );
  // Migrated iPhone PNG screenshot inside DCIM / Camera / WeChat
  assert.equal(
    detectIsScreenshot({ fileName: 'IMG_4821.PNG', album: 'Camera', width: 1170, height: 2532 }),
    true,
  );
  // Migrated JPG screenshot from another phone (Xiaomi/vivo 1.5K) renamed by WeChat
  assert.equal(
    detectIsScreenshot({ fileName: 'mmexport1712345678901.jpg', album: 'WeiXin', width: 1220, height: 2712 }),
    true,
  );
  // Stitched scrolling screenshot with exact phone width
  assert.equal(
    detectIsScreenshot({ fileName: 'long_bill.jpg', album: 'DCIM', width: 1260, height: 6800 }),
    true,
  );

  // Negative cases: regular 4:3 / 3:2 / 1:1 camera photos and videos MUST NOT be flagged as screenshots
  assert.equal(
    detectIsScreenshot({ fileName: 'IMG_20261201_142010.jpg', album: 'Camera', width: 4032, height: 3024 }),
    false,
  );
  assert.equal(
    detectIsScreenshot({ fileName: 'IMG_20261201_142011.jpg', album: 'Camera', width: 3072, height: 4096 }),
    false,
  );
  assert.equal(
    detectIsScreenshot({ fileName: 'IMG_20261201_142012.jpg', album: 'Camera', width: 1080, height: 1080 }),
    false,
  );
  assert.equal(
    detectIsScreenshot({ fileName: 'Screenshot_video.mp4', album: 'Screenshots', width: 1080, height: 2400, mediaType: 'video' }),
    false,
  );
});

test('visualAnalysisEngine computes dHash similarity clusters, Laplacian sharpness/blur scores, and enriches native photos', () => {
  // 1. dHash & Hamming distance
  const gradA = new Float32Array(72);
  const gradB = new Float32Array(72);
  const gradC = new Float32Array(72);
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 9; x += 1) {
      gradA[y * 9 + x] = (8 - x) * 28 + y * 2;
      gradB[y * 9 + x] = (8 - x) * 27 + y * 2;
      gradC[y * 9 + x] = x * 28 + (7 - y) * 2;
    }
  }
  const hashA = computeDHashFromGrayscale(gradA);
  const hashB = computeDHashFromGrayscale(gradB);
  const hashC = computeDHashFromGrayscale(gradC);
  assert.equal(hashA.length, 16);
  assert.equal(hammingDistanceHex(hashA, hashB), 0);
  assert.equal(hammingDistanceHex(hashA, hashC), 64);

  // 2. Laplacian sharpness: crisp checkerboard vs smooth blurry gradient
  const size = 64;
  const sharpImg = new Float32Array(size * size);
  const blurryImg = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      sharpImg[y * size + x] = ((x + y) % 2 === 0 ? 220 : 40);
      blurryImg[y * size + x] = 100 + Math.sin(x / 10) * 18 + Math.cos(y / 10) * 18;
    }
  }
  const sharpRes = computeLaplacianSharpnessFromGrayscale(sharpImg, size);
  const blurryRes = computeLaplacianSharpnessFromGrayscale(blurryImg, size);
  assert.ok(sharpRes.sharpnessScore >= 80, `Expected sharp score >= 80, got ${sharpRes.sharpnessScore}`);
  assert.ok(blurryRes.sharpnessScore < 40, `Expected blurry score < 40, got ${blurryRes.sharpnessScore}`);

  // 3. Visual enrichment clusters burst shots & cross-date duplicates, flags blurry camera shot, excludes screenshots from blur
  const makePhoto = (id: string, overrides: Partial<PhotoItem>): PhotoItem => ({
    id,
    title: id,
    fileName: `${id}.jpg`,
    mediaType: 'photo',
    takenAt: '2026-12-10T10:00:00.000Z',
    yearKey: '2026',
    monthKey: '2026-12',
    monthNumberLabel: '12月',
    monthLabel: '2026年12月',
    album: 'Camera',
    sizeBytes: 3_000_000,
    originalSizeBytes: 3_000_000,
    width: 3000,
    height: 4000,
    location: '本机系统相册',
    device: 'Android MediaStore',
    sharpnessScore: 86,
    isScreenshot: false,
    isBlurry: false,
    status: 'unreviewed',
    favorite: false,
    ...overrides,
  });

  const photos: PhotoItem[] = [
    makePhoto('p1', { takenAt: '2026-12-10T10:00:00.000Z' }),
    makePhoto('p2', { takenAt: '2026-12-10T10:00:04.000Z' }), // burst shot of p1
    makePhoto('p3', { takenAt: '2026-11-01T08:00:00.000Z' }), // distinct blurry photo
    makePhoto('p4', { fileName: 'IMG_9001.PNG', width: 1170, height: 2532 }), // migrated iPhone screenshot
  ];

  const features: Record<string, VisualFeatureRecord> = {
    p1: { dHash: 'ffff0000ffff0000', sharpnessScore: 91, r: 120, g: 130, b: 140, lumaStd: 48 },
    p2: { dHash: 'fffe0000ffff0000', sharpnessScore: 76, r: 122, g: 129, b: 138, lumaStd: 46 },
    p3: { dHash: '0f0f0f0f0f0f0f0f', sharpnessScore: 22, r: 60, g: 70, b: 80, lumaStd: 22 },
    p4: { dHash: '1111222233334444', sharpnessScore: 20, r: 240, g: 240, b: 240, lumaStd: 18 },
  };

  const patches = computeVisualEnrichmentMap(photos, features);
  const enriched = applyVisualEnrichmentToPhotos(photos, patches);

  const clusters = groupSimilarPhotos(enriched);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].photos.length, 2);
  assert.equal(clusters[0].bestPhotoId, 'p1');

  const p3 = enriched.find((p) => p.id === 'p3');
  const p4 = enriched.find((p) => p.id === 'p4');
  assert.equal(p3?.isBlurry, true);
  assert.equal(p3?.sharpnessScore, 22);
  assert.equal(p4?.isScreenshot, true);
  assert.equal(p4?.mediaType, 'screenshot');
  assert.equal(p4?.isBlurry, false);
});

test('multi-feature burst sensitivity (vHash + 3x3 spatial grid) and exposure-aware best photo scoring work accurately', () => {
  // 1. vHash computes 16-char vertical gradient hash
  const vGrad = new Float32Array(72);
  for (let y = 0; y < 9; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      vGrad[y * 8 + x] = (8 - y) * 28;
    }
  }
  const vHash = computeVHashFromGrayscale(vGrad);
  assert.equal(vHash, 'ffffffffffffffff');

  // 2. 3x3 spatial color distance & exposure scoring
  const gridA = '89a89a89a89a89a89a89a89a89a';
  const gridNear = '89b89a89a89b89a89a89a89a89a';
  const gridFar = '000000000fff000fff000fff000';
  assert.ok(spatialColorDistance(gridA, gridNear) < 5);
  assert.ok(spatialColorDistance(gridA, gridFar) > 90);

  const balancedExp = computeExposureScore(130, 44);
  const washedOutExp = computeExposureScore(245, 10);
  assert.ok(balancedExp >= 95);
  assert.ok(washedOutExp < 45);

  // 3. Best photo scorer rewards balanced exposure when sharpness is close
  const basePhoto: PhotoItem = {
    ...SEED_PHOTOS[0],
    sharpnessScore: 86,
    isBlurry: false,
    favorite: false,
    sizeBytes: 3_200_000,
    width: 4032,
    height: 3024,
  };
  const scoreBalanced = scorePhotoForBestSelection({ ...basePhoto, exposureScore: 96 });
  const scoreOverexposed = scorePhotoForBestSelection({ ...basePhoto, exposureScore: 30 });
  assert.ok(scoreBalanced > scoreOverexposed);

  // 4. Shifted-angle burst shot (same scene 15s apart, higher dHash shift but close 3x3 spatial color grid)
  const makeShot = (id: string, takenAt: string): PhotoItem => ({
    ...basePhoto,
    id,
    title: id,
    fileName: `${id}.jpg`,
    takenAt,
    similarGroupId: undefined,
    similarGroupLabel: undefined,
    similarGroupTime: undefined,
  });

  const shots = [
    makeShot('b1', '2026-12-15T12:00:00.000Z'),
    makeShot('b2', '2026-12-15T12:00:15.000Z'),
    makeShot('b3', '2026-12-15T12:00:25.000Z'), // unrelated scene
  ];
  const featMap: Record<string, VisualFeatureRecord> = {
    b1: {
      dHash: 'ffff0000ffff0000',
      vHash: 'aaaa5555aaaa5555',
      grid27: gridA,
      sharpnessScore: 88,
      exposureScore: 94,
      r: 135,
      g: 145,
      b: 160,
      lumaStd: 46,
    },
    b2: {
      // 20-bit shift on dHash (angle changed), 18-bit shift on vHash, but very close 3x3 spatial color
      dHash: '00000000ff0f0000',
      vHash: '55550a55aaaa5555',
      grid27: gridNear,
      sharpnessScore: 84,
      exposureScore: 88,
      r: 138,
      g: 146,
      b: 158,
      lumaStd: 44,
    },
    b3: {
      dHash: '0000ffff0000ffff',
      vHash: '00000000ffffffff',
      grid27: gridFar,
      sharpnessScore: 85,
      exposureScore: 85,
      r: 30,
      g: 40,
      b: 50,
      lumaStd: 40,
    },
  };

  const standardPatches = computeVisualEnrichmentMap(shots, featMap, 'standard');
  const burstPatches = computeVisualEnrichmentMap(shots, featMap, 'burst');

  assert.equal(standardPatches.b1.similarGroupId, undefined);
  assert.ok(burstPatches.b1.similarGroupId);
  assert.equal(burstPatches.b1.similarGroupId, burstPatches.b2.similarGroupId);
  assert.equal(burstPatches.b3.similarGroupId, undefined);
});

test('updateEngine builds China HTTPS mirror fallback chains and formats friendly Chinese network errors', () => {
  const ghUrl = 'https://github.com/alice/eternal-album/releases/latest/download/version.json';
  const candidates = buildMirrorCandidateUrls(ghUrl);
  assert.equal(candidates.length, GITHUB_MIRROR_PREFIXES.length + 1);
  assert.equal(candidates[0], `${GITHUB_MIRROR_PREFIXES[0]}${ghUrl}`);
  assert.equal(candidates[candidates.length - 1], ghUrl);

  const prefix = extractMirrorPrefix(candidates[1]);
  assert.equal(prefix, GITHUB_MIRROR_PREFIXES[1]);

  const zipUrl = 'https://github.com/alice/eternal-album/releases/latest/download/web-bundle.zip';
  const prioritized = applyMirrorPrefixToUrl(zipUrl, prefix);
  assert.equal(prioritized[0], `${prefix}${zipUrl}`);
  assert.equal(prioritized[prioritized.length - 1], zipUrl);

  // Non-GitHub custom HTTPS mirrors stay unmodified
  const customUrl = 'https://cdn.example.com/album/version.json';
  assert.deepEqual(buildMirrorCandidateUrls(customUrl), [customUrl]);

  // Socket timeout error becomes concise Chinese user message
  const friendlyTimeout = formatUpdateErrorMessage(
    new Error('Failed to connect to github.com/20.205.243.166 (port 443) from /10.0.0.1: connect timed out'),
  );
  assert.ok(friendlyTimeout.includes('超时'));
  assert.equal(friendlyTimeout.includes('20.205.243.166'), false);

  const friendly404 = formatUpdateErrorMessage(new Error('HTTP 404 Not Found'));
  assert.ok(friendly404.includes('未找到'));
});

test('updateEngine builds 4-node jsDelivr CDN race plans, prioritizes winning CDN for assets, and races concurrently via Promise.any', async () => {
  // 1. Repo slug (including single-hyphen repo names like fyh301/-) expands to 4 jsDelivr @ota-dist URLs + GitHub fallback
  const slugPlan = buildManifestRacePlan('fyh301/-');
  assert.equal(slugPlan.primary.length, JSDELIVR_CDN_HOSTS.length);
  assert.equal(
    slugPlan.primary[0],
    'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
  );
  assert.equal(
    slugPlan.primary[1],
    'https://gcore.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
  );
  assert.ok(
    slugPlan.fallback.includes(
      'https://github.com/fyh301/-/releases/latest/download/version.json',
    ),
  );

  // 2. Direct jsDelivr URL pasted by user also auto-expands across all 4 CDN hosts
  const directCdnPlan = buildManifestRacePlan(
    'https://gcore.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
  );
  assert.equal(directCdnPlan.primary.length, JSDELIVR_CDN_HOSTS.length);
  assert.equal(
    directCdnPlan.primary[0],
    'https://gcore.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
  );
  assert.ok(
    directCdnPlan.primary.includes(
      'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
    ),
  );

  // 3. Winning CDN host is prioritized first for versioned OTA zip & APK downloads, with GitHub Release fallback mapped cleanly
  const winningHost = extractJsDelivrHost(
    'https://gcore.jsdelivr.net/gh/fyh301/-@ota-dist/version.json',
  );
  assert.equal(winningHost, 'gcore.jsdelivr.net');

  const zipFallbacks = buildAssetFallbackUrls(
    'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/web-bundle-v1.3.12.zip',
    winningHost,
  );
  assert.equal(
    zipFallbacks[0],
    'https://gcore.jsdelivr.net/gh/fyh301/-@ota-dist/web-bundle-v1.3.12.zip',
  );
  assert.equal(
    zipFallbacks[1],
    'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/web-bundle-v1.3.12.zip',
  );
  assert.equal(
    zipFallbacks[zipFallbacks.length - 1],
    'https://github.com/fyh301/-/releases/latest/download/web-bundle.zip',
  );

  const apkFallbacks = buildAssetFallbackUrls(
    'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/yongheng-album-v1.3.12.apk',
    winningHost,
  );
  assert.equal(
    apkFallbacks[apkFallbacks.length - 1],
    'https://github.com/fyh301/-/releases/latest/download/yongheng-album.apk',
  );

  // 4. Parallel Promise.any racing returns the fastest valid manifest even when other nodes fail or return HTML
  const validJson = JSON.stringify({
    appId: 'com.yongheng.album',
    versionName: '1.3.12',
    webVersion: 12,
    nativeVersion: 3,
    signedRelease: true,
    webBundleUrl: 'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/web-bundle-v1.3.12.zip',
    webBundleSizeBytes: 340_000,
    apkUrl: 'https://fastly.jsdelivr.net/gh/fyh301/-@ota-dist/yongheng-album-v1.3.12.apk',
    apkSizeBytes: 4_500_000,
    releaseNotes: '国内多节点 CDN 极速热更新',
    publishedAt: '2026-12-22T00:00:00.000Z',
  });

  const fastWinner = await raceManifestFetch(slugPlan, async (url) => {
    if (url.includes('fastly.jsdelivr.net')) {
      throw new Error('HTTP 502 Bad Gateway');
    }
    if (url.includes('cdn.jsdelivr.net')) {
      return '<html>captive portal</html>';
    }
    if (url.includes('gcore.jsdelivr.net')) {
      return validJson;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    return validJson;
  });
  assert.equal(fastWinner.manifest.webVersion, 12);
  assert.equal(extractJsDelivrHost(fastWinner.url), 'gcore.jsdelivr.net');

  // 5. If all primary CDN nodes fail, raceManifestFetch falls back to secondary tier
  const fallbackWinner = await raceManifestFetch(slugPlan, async (url) => {
    if (url.includes('jsdelivr.net')) {
      throw new Error('HTTP 404 Not Found');
    }
    return validJson;
  });
  assert.equal(fallbackWinner.manifest.versionName, '1.3.12');
  assert.ok(fallbackWinner.url.includes('github.com/fyh301/-/releases/latest/download/version.json'));
});




