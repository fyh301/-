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
  evaluateUpdateDecision,
  parseUpdateManifest,
  resolveManifestUrl,
} from './updateEngine.ts';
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
  toggleOrganizeMediaType,
  undoLastAction,
} from './photoEngine.ts';

test('formatBytes and formatDuration format storage and video lengths cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1_048_576), '1.0 MB');
  assert.equal(formatBytes(1_073_741_824), '1.00 GB');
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


