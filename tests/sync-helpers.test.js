import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toDayKey, subtractDays, dayKeyToUtcMs, computeSyncWindow,
  mapDailyBucketsToRows, getMaxBucketDay, nextWatermark, hasStoredDeficit,
  toArticleBase, mapWithConcurrency,
  toHourStart, computeHourlySyncWindow, mapHourlyBucketsToRows,
  getMaxHourlyBucket, nextHourlyWatermark,
} from '../src/shared/sync-helpers.js';

const bucket = (overrides = {}) => ({
  dayStartsAt: 1797811200000, membershipType: 'MEMBER',
  readersThatViewedCount: 0, readersThatReadCount: 0, readersThatClappedCount: 0,
  readersThatRepliedCount: 0, readersThatHighlightedCount: 0,
  readersThatInitiallyFollowedAuthorFromThisPostCount: 0, readersThatRepostedCount: 0,
  ...overrides,
});

test('toDayKey uses UTC calendar date', () => {
  assert.equal(toDayKey(1797811200000), '2026-12-21');
  assert.equal(toDayKey(1641826800000), '2022-01-10');
  assert.equal(toDayKey(Date.UTC(2026, 11, 21, 23, 30)), '2026-12-21');
});

test('subtractDays crosses month/year/leap boundaries without DST drift', () => {
  assert.equal(subtractDays('2026-12-21', 2), '2026-12-19');
  assert.equal(subtractDays('2026-01-01', 2), '2025-12-30');
  assert.equal(subtractDays('2024-03-01', 1), '2024-02-29');
  assert.equal(dayKeyToUtcMs('2026-12-21'), 1797811200000);
});

test('computeSyncWindow: full for first sync / needsFullSync, else lastDailyDay - 2 days', () => {
  assert.deepEqual(computeSyncWindow({ lastDailyDay: null, needsFullSync: false, now: 1798360000000 }), { full: true, fromDay: null, fromMs: 0 });
  assert.deepEqual(computeSyncWindow({ lastDailyDay: '2026-12-19', needsFullSync: true, now: 1798360000000 }), { full: true, fromDay: null, fromMs: 0 });
  assert.deepEqual(computeSyncWindow({ lastDailyDay: '2026-12-19', needsFullSync: false, now: 1798360000000 }), { full: false, fromDay: '2026-12-17', fromMs: Date.UTC(2026, 11, 17) });
});

test('mapDailyBucketsToRows maps fields, keeps membership rows, skips zero buckets', () => {
  const rows = mapDailyBucketsToRows('a1', [
    bucket({ readersThatViewedCount: 5, readersThatReadCount: 2, readersThatClappedCount: 1, readersThatHighlightedCount: 1 }),
    bucket({ membershipType: 'NONMEMBER' }),
    bucket({ membershipType: 'UNKNOWN', readersThatViewedCount: 1 }),
  ], 1234);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    articleId: 'a1', day: '2026-12-21', membershipType: 'MEMBER', views: 5, reads: 2,
    clappers: 1, replies: 0, highlights: 1, follows: 0, reposts: 0, syncedAt: 1234,
  });
  assert.equal(rows[1].membershipType, 'UNKNOWN');
});

test('getMaxBucketDay handles empty and unordered buckets', () => {
  assert.equal(getMaxBucketDay([]), null);
  assert.equal(getMaxBucketDay([{ dayStartsAt: 1797897600000 }, { dayStartsAt: 1797811200000 }]), '2026-12-22');
});

test('nextWatermark advances, holds on lag, and handles empty buckets', () => {
  assert.equal(nextWatermark({ previousDay: '2026-12-19', buckets: [{ dayStartsAt: 1797897600000 }], lifetime: { views: 5, reads: 2 }, todayKey: '2026-12-27' }), '2026-12-22');
  assert.equal(nextWatermark({ previousDay: '2026-12-19', buckets: [{ dayStartsAt: 1797638400000 }], lifetime: { views: 5, reads: 2 }, todayKey: '2026-12-27' }), '2026-12-19');
  assert.equal(nextWatermark({ previousDay: null, buckets: [], lifetime: { views: 0, reads: 0 }, todayKey: '2026-12-27' }), '2026-12-27');
  assert.equal(nextWatermark({ previousDay: '2026-12-19', buckets: [], lifetime: { views: 5, reads: 2 }, todayKey: '2026-12-27' }), '2026-12-19');
  assert.equal(nextWatermark({ previousDay: null, buckets: [], lifetime: { views: 5, reads: 2 }, todayKey: '2026-12-27' }), null);
});

test('hasStoredDeficit flags only shortfalls', () => {
  assert.equal(hasStoredDeficit({ views: 5, reads: 2 }, { views: 6, reads: 2 }), true);
  assert.equal(hasStoredDeficit({ views: 6, reads: 2 }, { views: 6, reads: 2 }), false);
  assert.equal(hasStoredDeficit({ views: 7, reads: 3 }, { views: 6, reads: 2 }), false);
  assert.equal(hasStoredDeficit({ views: 0, reads: 0 }, { views: null, reads: null }), false);
});

test('toArticleBase maps nullable stats and collection', () => {
  const base = toArticleBase({
    id: 'a1', title: 'T', uniqueSlug: 's', mediumUrl: 'u', firstPublishedAt: 10, readingTime: 2,
    clapCount: 3, voterCount: 4, responsesCount: 5,
    totalStats: { presentations: null, views: 6, reads: 7 },
    collection: { id: 'c1', name: 'CodeX', slug: 'codex', domain: null },
  }, 99);
  assert.deepEqual(base, {
    id: 'a1', title: 'T', slug: 's', url: 'u', firstPublishedAt: 10, readingTime: 2,
    collection: { id: 'c1', name: 'CodeX', slug: 'codex' },
    lifetime: { presentations: 0, views: 6, reads: 7, claps: 3, fans: 4, responses: 5 },
    updatedAt: 99,
  });
  assert.deepEqual(toArticleBase({ id: 'a2', title: 'U', uniqueSlug: 'u', mediumUrl: 'x', firstPublishedAt: 1, readingTime: 1, totalStats: null, collection: null }, 1).lifetime,
    { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 });
});

test('mapWithConcurrency respects limit and preserves order', async () => {
  let active = 0, maxActive = 0;
  const result = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (n) => {
    active++; maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 5));
    active--; return n * 2;
  });
  assert.deepEqual(result, [2, 4, 6, 8, 10]);
  assert.equal(maxActive, 2);
});

const HOUR = 3600000;
const hourBucket = (collectedAt, overrides = {}) => ({
  collectedAt, views: 0, internalReferrerViews: 0, ...overrides,
});

test('toHourStart floors timestamps to the UTC hour', () => {
  assert.equal(toHourStart(0), 0);
  assert.equal(toHourStart(1797811200000 + 1234567), 1797811200000);
  assert.equal(toHourStart(1797811200000 + HOUR - 1), 1797811200000);
  assert.equal(toHourStart(1797811200000 + HOUR), 1797811200000 + HOUR);
});

test('computeHourlySyncWindow: full for first sync, else 2h rewind clamped at 0', () => {
  assert.deepEqual(computeHourlySyncWindow({ lastHourlyAt: null, now: 1798360000000 }),
    { full: true, fromHour: null, fromMs: 0 });
  assert.deepEqual(computeHourlySyncWindow({ lastHourlyAt: 1797811200000, now: 1798360000000 }),
    { full: false, fromHour: 1797811200000 - 2 * HOUR, fromMs: 1797811200000 - 2 * HOUR });
  assert.deepEqual(computeHourlySyncWindow({ lastHourlyAt: HOUR, now: 1798360000000 }),
    { full: false, fromHour: 0, fromMs: 0 });
});

test('mapHourlyBucketsToRows floors hours, skips zero buckets and malformed entries', () => {
  const base = 1797811200000;
  const rows = mapHourlyBucketsToRows('a1', [
    hourBucket(base + 1234, { views: 5, internalReferrerViews: 2 }),
    hourBucket(base + HOUR + 59, { views: 0, internalReferrerViews: 3 }),
    hourBucket(base + 2 * HOUR, { views: 0, internalReferrerViews: 0 }),
    hourBucket('not-a-number', { views: 9 }),
    hourBucket(base + 3 * HOUR, { views: null, internalReferrerViews: undefined }),
    hourBucket(base + 4 * HOUR, { views: NaN, internalReferrerViews: 1 }),
    null,
  ], 999);
  assert.deepEqual(rows, [
    { articleId: 'a1', hourStart: base, views: 5, internalReferrerViews: 2, syncedAt: 999 },
    { articleId: 'a1', hourStart: base + HOUR, views: 0, internalReferrerViews: 3, syncedAt: 999 },
    { articleId: 'a1', hourStart: base + 4 * HOUR, views: 0, internalReferrerViews: 1, syncedAt: 999 },
  ]);
  assert.deepEqual(mapHourlyBucketsToRows('a1', null, 1), []);
});

test('getMaxHourlyBucket returns the latest finite collectedAt', () => {
  const base = 1797811200000;
  assert.equal(getMaxHourlyBucket([]), null);
  assert.equal(getMaxHourlyBucket(null), null);
  assert.equal(getMaxHourlyBucket([
    hourBucket(base + 2 * HOUR), hourBucket(base), hourBucket('bad'), hourBucket(base + HOUR),
  ]), base + 2 * HOUR);
});

test('nextHourlyWatermark advances, holds previous, and handles empty first syncs', () => {
  const base = 1797811200000;
  assert.equal(nextHourlyWatermark({
    previousHour: base, buckets: [hourBucket(base + 2 * HOUR)], lifetime: { views: 5 }, nowMs: base + 5 * HOUR,
  }), base + 2 * HOUR);
  assert.equal(nextHourlyWatermark({
    previousHour: base + 4 * HOUR, buckets: [hourBucket(base + 2 * HOUR)], lifetime: { views: 5 }, nowMs: base + 5 * HOUR,
  }), base + 4 * HOUR);
  assert.equal(nextHourlyWatermark({
    previousHour: null, buckets: [hourBucket(base + 2 * HOUR)], lifetime: { views: 5 }, nowMs: base + 5 * HOUR,
  }), base + 2 * HOUR);
  assert.equal(nextHourlyWatermark({
    previousHour: base, buckets: [], lifetime: { views: 5 }, nowMs: base + 5 * HOUR,
  }), base);
  assert.equal(nextHourlyWatermark({
    previousHour: null, buckets: [], lifetime: { views: 0 }, nowMs: base + 5 * HOUR + 123,
  }), base + 5 * HOUR);
  assert.equal(nextHourlyWatermark({
    previousHour: null, buckets: [], lifetime: { views: 5 }, nowMs: base + 5 * HOUR,
  }), null);
});
