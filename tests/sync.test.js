import 'fake-indexeddb/auto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAllData, setMeta, getMeta, upsertArticles, getAllArticles, getAllDailyStats, getAllHourlyStats,
} from '../src/shared/stats-db.js';
import { runSync, getSyncStatus, replaceViewerData, recordSyncFailure, SYNC_THROTTLE_MS, STALE_LOCK_MS } from '../src/sync.js';

const viewer = (overrides = {}) => ({ id: 'user-1', username: 'ion-utale', name: 'Ion Utale', imageId: 'a.png', mediumMemberAt: 0, socialStats: { followerCount: 205 }, ...overrides });
const storyNode = (id, overrides = {}) => ({
  id, title: `Story ${id}`, uniqueSlug: `slug-${id}`, mediumUrl: `https://medium.com/${id}`,
  firstPublishedAt: 1000, readingTime: 1, clapCount: 0, voterCount: 0, responsesCount: 0,
  totalStats: { presentations: 10, views: 0, reads: 0 }, collection: null, ...overrides,
});
const bucket = (dayMs, membershipType, views, reads) => ({
  dayStartsAt: dayMs, membershipType, readersThatViewedCount: views, readersThatReadCount: reads,
  readersThatClappedCount: 0, readersThatRepliedCount: 0, readersThatHighlightedCount: 0,
  readersThatInitiallyFollowedAuthorFromThisPostCount: 0, readersThatRepostedCount: 0,
});
const json = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });

function createFetchMock({ viewerData = viewer(), stories = [], dailyByPost = {}, hourlyByPost = {} } = {}) {
  const calls = { viewer: 0, stories: 0, daily: [], hourly: [] };
  const fetchImpl = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      calls.viewer++;
      return json({ viewer: viewerData });
    }
    if (body.query.includes('StoryStats')) {
      calls.stories++;
      return json({ user: { postsConnection: { edges: stories.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
    }
    if (body.query.includes('PostHourlyStats')) {
      const input = body.variables;
      calls.hourly.push(input);
      const handler = hourlyByPost[input.postId];
      const buckets = typeof handler === 'function' ? await handler(input) : [];
      return json({ post: { hourlyStats: buckets } });
    }
    if (body.query.includes('postStatsDailyBundle')) {
      const input = body.variables.postStatsDailyBundleInput;
      calls.daily.push(input);
      const handler = dailyByPost[input.postId];
      const buckets = typeof handler === 'function' ? await handler(input) : [];
      return json({ postStatsDailyBundle: { buckets } });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };
  return { fetchImpl, calls };
}

beforeEach(async () => { await clearAllData(); globalThis.fetch = undefined; });

test('full first sync stores viewer, articles, daily rows and watermark', async () => {
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 6, reads: 2 } })];
  const dailyByPost = { p1: () => [
    bucket(1797811200000, 'MEMBER', 5, 2), bucket(1797811200000, 'NONMEMBER', 0, 0),
    bucket(1797897600000, 'NONMEMBER', 1, 0),
  ] };
  const { fetchImpl, calls } = createFetchMock({ stories, dailyByPost });
  globalThis.fetch = fetchImpl;

  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'done');
  assert.deepEqual(meta.summary, { succeeded: 1, failed: 0, reconcileMismatch: 0 });
  assert.equal(meta.processed, 1); assert.equal(meta.total, 1);
  assert.deepEqual(await getMeta('viewer'), { id: 'user-1', username: 'ion-utale', name: 'Ion Utale', imageId: 'a.png', followers: 205, isMember: false });
  assert.deepEqual(await getMeta('sync'), meta);
  const articles = await getAllArticles();
  assert.equal(articles.length, 1);
  assert.equal(articles[0].lastDailyDay, '2026-12-22');
  assert.equal(articles[0].lifetime.views, 6);
  const rows = (await getAllDailyStats()).sort((a, b) => a.day.localeCompare(b.day) || a.membershipType.localeCompare(b.membershipType));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => `${r.day}:${r.membershipType}:${r.views}`), ['2026-12-21:MEMBER:5', '2026-12-22:NONMEMBER:1']);
  assert.equal(calls.viewer, 1); assert.equal(calls.stories, 1);
  assert.equal(calls.daily.length, 1);
  assert.equal(calls.daily[0].fromDayStartsAt, 0);
  assert.equal(calls.daily[0].postId, 'p1');
  const status = await getSyncStatus();
  assert.equal(status.running, false); assert.equal(status.processed, 1); assert.equal(status.total, 1);
  assert.equal(status.meta.state, 'done');
});

test('incremental sync rewinds 2 days from lastDailyDay and advances the watermark', async () => {
  const day = (y, m, d) => Date.UTC(y, m - 1, d);
  let materialized = [bucket(day(2026, 12, 19), 'MEMBER', 6, 2)];
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 6, reads: 2 } })];
  const handler = (input) => materialized.filter((b) => b.dayStartsAt >= input.fromDayStartsAt && b.dayStartsAt <= input.toDayStartsAt);
  let mock = createFetchMock({ stories, dailyByPost: { p1: handler } });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });

  materialized = [
    bucket(day(2026, 12, 17), 'MEMBER', 0, 0), bucket(day(2026, 12, 19), 'MEMBER', 6, 2),
    bucket(day(2026, 12, 22), 'NONMEMBER', 2, 1),
  ];
  stories[0].totalStats = { presentations: 10, views: 8, reads: 3 };
  mock = createFetchMock({ stories, dailyByPost: { p1: handler } });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'done');
  assert.equal(mock.calls.daily.length, 1);
  assert.equal(mock.calls.daily[0].fromDayStartsAt, Date.UTC(2026, 11, 17));
  const article = (await getAllArticles())[0];
  assert.equal(article.lastDailyDay, '2026-12-22');
  const rows = (await getAllDailyStats()).filter((r) => r.articleId === 'p1');
  assert.deepEqual(rows.map((r) => `${r.day}:${r.views}`).sort(), ['2026-12-19:6', '2026-12-22:2']);
});

test('partial failure marks failed article and keeps succeeded data', async () => {
  const stories = [
    storyNode('p1', { totalStats: { presentations: 1, views: 1, reads: 0 } }),
    storyNode('p2', { totalStats: { presentations: 1, views: 1, reads: 0 } }),
  ];
  const dailyByPost = { p1: () => [bucket(1797811200000, 'MEMBER', 1, 0)], p2: () => { throw new Error('boom'); } };
  const mock = createFetchMock({ stories, dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'partial');
  assert.deepEqual(meta.summary, { succeeded: 1, failed: 1, reconcileMismatch: 0 });
  const articles = await getAllArticles();
  assert.equal(articles.find((a) => a.id === 'p1').lastError, null);
  assert.equal(articles.find((a) => a.id === 'p2').lastError, 'boom');
  assert.equal((await getAllDailyStats()).filter((r) => r.articleId === 'p1').length, 1);
});

test('not logged in returns error without fetching stories', async () => {
  const mock = createFetchMock({ viewerData: null });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'error');
  assert.equal(meta.errorCode, 'not-logged-in');
  assert.match(meta.errorMessage, /logged in/i);
  assert.equal(mock.calls.stories, 0);
  assert.equal((await getAllArticles()).length, 0);
});

test('auto sync is throttled for an hour, force bypasses it', async () => {
  globalThis.fetch = createFetchMock({ stories: [storyNode('p1')] }).fetchImpl;
  const first = await runSync({ force: true });
  let mock = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = mock.fetchImpl;
  const throttled = await runSync();
  assert.equal(throttled.finishedAt, first.finishedAt);
  assert.equal(mock.calls.viewer, 0);
  await runSync({ force: true });
  assert.equal(mock.calls.viewer, 1);
  await setMeta('sync', { ...first, finishedAt: Date.now() - SYNC_THROTTLE_MS - 1 });
  mock = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = mock.fetchImpl;
  await runSync();
  assert.equal(mock.calls.viewer, 1);
});

test('stored running lock with no live sync is interrupted and recovered', async () => {
  const running = { state: 'running', startedAt: Date.now() - 1000, finishedAt: null, processed: 0, total: 2, currentTitle: null, errorCode: null, errorMessage: null, summary: null, storedViewer: null, currentViewer: null };
  await setMeta('sync', running);
  let status = await getSyncStatus();
  assert.equal(status.running, false);
  assert.equal(status.interrupted, true);
  assert.equal(status.meta.state, 'running');

  let mock = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = mock.fetchImpl;
  const recovered = await runSync({ force: true });
  assert.equal(recovered.state, 'done'); assert.equal(mock.calls.viewer, 1);

  await setMeta('sync', { ...running, startedAt: Date.now() - STALE_LOCK_MS - 1000 });
  status = await getSyncStatus();
  assert.equal(status.running, false);
  assert.equal(status.interrupted, true);
  mock = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = mock.fetchImpl;
  const resumed = await runSync();
  assert.equal(resumed.state, 'done'); assert.equal(mock.calls.viewer, 1);
});

test('live sync is reported running, not interrupted', async () => {
  let releaseViewer;
  const gate = new Promise((resolve) => { releaseViewer = resolve; });
  let markViewerRequested;
  const viewerRequested = new Promise((resolve) => { markViewerRequested = resolve; });
  const { fetchImpl } = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      markViewerRequested();
      await gate;
    }
    return fetchImpl(url, options);
  };
  const syncing = runSync({ force: true });
  await viewerRequested;
  const status = await getSyncStatus();
  assert.equal(status.running, true);
  assert.equal(status.interrupted, false);
  assert.equal(status.meta.state, 'running');
  releaseViewer();
  assert.equal((await syncing).state, 'done');
  assert.equal((await getSyncStatus()).running, false);
});

test('concurrent runSync calls share one in-flight sync', async () => {
  let releaseViewer;
  const gate = new Promise((resolve) => { releaseViewer = resolve; });
  const { fetchImpl, calls } = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) { await gate; }
    return fetchImpl(url, options);
  };
  const p1 = runSync({ force: true });
  const p2 = runSync({ force: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.viewer, 0);
  releaseViewer();
  const [m1, m2] = await Promise.all([p1, p2]);
  assert.equal(m1.state, 'done'); assert.equal(m2.state, 'done');
  assert.equal(calls.viewer, 1);
});

test('incremental gap triggers one full-history refetch and clears flags when totals match', async () => {
  const day = (y, m, d) => Date.UTC(y, m - 1, d);
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 10, reads: 5 } })];
  const fullHistory = [bucket(day(2026, 12, 19), 'MEMBER', 10, 5)];
  let second = false;
  const handler = (input) => {
    if (!second) return fullHistory.filter((b) => b.dayStartsAt >= input.fromDayStartsAt);
    return input.fromDayStartsAt === 0 ? fullHistory : [bucket(day(2026, 12, 19), 'MEMBER', 0, 0)];
  };
  let mock = createFetchMock({ stories, dailyByPost: { p1: handler } });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });

  second = true;
  mock = createFetchMock({ stories, dailyByPost: { p1: handler } });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'done');
  assert.equal(meta.summary.reconcileMismatch, 0);
  assert.equal(mock.calls.daily.length, 2);
  assert.ok(mock.calls.daily[0].fromDayStartsAt > 0);
  assert.equal(mock.calls.daily[1].fromDayStartsAt, 0);
  const article = (await getAllArticles())[0];
  assert.equal(article.reconcileMismatch, false);
  assert.equal(article.needsFullSync, false);
  assert.equal((await getAllDailyStats()).reduce((s, r) => s + r.views, 0), 10);
});

test('persistent mismatch is flagged once and not refetched every sync', async () => {
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 10, reads: 5 } })];
  const partial = () => [bucket(1797811200000, 'MEMBER', 5, 2)];
  let mock = createFetchMock({ stories, dailyByPost: { p1: partial } });
  globalThis.fetch = mock.fetchImpl;
  const first = await runSync({ force: true });
  assert.equal(first.state, 'done');
  assert.equal(first.summary.reconcileMismatch, 1);
  assert.equal(mock.calls.daily.length, 1);
  let article = (await getAllArticles())[0];
  assert.equal(article.reconcileMismatch, true);
  assert.equal(article.needsFullSync, false);

  mock = createFetchMock({ stories, dailyByPost: { p1: partial } });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });
  assert.equal(mock.calls.daily.length, 1);
  assert.ok(mock.calls.daily[0].fromDayStartsAt > 0);
});

test('stories dropped from StoryStats are marked inactive and keep history', async () => {
  const p1 = storyNode('p1', { totalStats: { presentations: 1, views: 1, reads: 0 } });
  const p2 = storyNode('p2', { totalStats: { presentations: 1, views: 1, reads: 0 } });
  const dailyByPost = {
    p1: () => [bucket(1797811200000, 'MEMBER', 1, 0)], p2: () => [bucket(1797811200000, 'MEMBER', 1, 0)],
  };
  let mock = createFetchMock({ stories: [p1, p2], dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });

  mock = createFetchMock({ stories: [p1], dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });
  let articles = await getAllArticles();
  assert.equal(articles.find((a) => a.id === 'p2').active, false);
  assert.equal(typeof articles.find((a) => a.id === 'p2').missingSince, 'number');
  assert.equal((await getAllDailyStats()).filter((r) => r.articleId === 'p2').length, 1);

  mock = createFetchMock({ stories: [p1, p2], dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });
  articles = await getAllArticles();
  assert.equal(articles.find((a) => a.id === 'p2').active, true);
  assert.equal(articles.find((a) => a.id === 'p2').missingSince, null);
});

test('viewer mismatch blocks sync without touching data; replaceViewerData switches account', async () => {
  const aViewer = viewer();
  const bViewer = viewer({ id: 'user-2', username: 'other-user', name: 'Other' });
  const dailyByPost = { p1: () => [bucket(1797811200000, 'MEMBER', 1, 0)], p2: () => [bucket(1797811200000, 'MEMBER', 1, 0)] };
  let mock = createFetchMock({ viewerData: aViewer, stories: [storyNode('p1', { totalStats: { presentations: 1, views: 1, reads: 0 } })], dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });

  mock = createFetchMock({ viewerData: bViewer, stories: [storyNode('p2', { totalStats: { presentations: 1, views: 1, reads: 0 } })], dailyByPost });
  globalThis.fetch = mock.fetchImpl;
  const mismatch = await runSync({ force: true });
  assert.equal(mismatch.state, 'error');
  assert.equal(mismatch.errorCode, 'viewer-mismatch');
  assert.deepEqual(mismatch.storedViewer, { id: 'user-1', username: 'ion-utale' });
  assert.deepEqual(mismatch.currentViewer, { id: 'user-2', username: 'other-user' });
  assert.equal(mock.calls.stories, 0);
  assert.deepEqual((await getAllArticles()).map((a) => a.id), ['p1']);
  assert.equal((await getMeta('viewer')).id, 'user-1');

  const replaced = await replaceViewerData();
  assert.equal(replaced.state, 'done');
  assert.equal((await getMeta('viewer')).id, 'user-2');
  assert.deepEqual((await getAllArticles()).map((a) => a.id), ['p2']);
});

test('error meta preserves the last successful sync timestamp', async () => {
  globalThis.fetch = createFetchMock({ stories: [storyNode('p1')] }).fetchImpl;
  const ok = await runSync({ force: true });
  assert.equal(ok.state, 'done');
  assert.equal(ok.lastSuccessfulAt, ok.finishedAt);

  globalThis.fetch = async () => { throw new Error('network down'); };
  const failed = await runSync({ force: true });
  assert.equal(failed.state, 'error');
  assert.equal(failed.errorCode, 'request-failed');
  assert.equal(failed.errorMessage, 'network down');
  assert.equal(failed.lastSuccessfulAt, ok.finishedAt);
  assert.ok(failed.finishedAt >= ok.finishedAt);
  assert.equal((await getMeta('sync')).lastSuccessfulAt, ok.finishedAt);
});

test('recordSyncFailure persists an error meta and preserves lastSuccessfulAt', async () => {
  globalThis.fetch = createFetchMock({ stories: [storyNode('p1')] }).fetchImpl;
  const ok = await runSync({ force: true });
  const meta = await recordSyncFailure(new Error('unexpected boom'));
  assert.equal(meta.state, 'error');
  assert.equal(meta.errorMessage, 'unexpected boom');
  assert.equal(meta.lastSuccessfulAt, ok.finishedAt);
  assert.deepEqual(await getMeta('sync'), meta);
});

test('replaceViewerData waits for an in-flight sync before clearing and starting fresh', async () => {
  let releaseOldDaily;
  const oldDailyGate = new Promise((resolve) => { releaseOldDaily = resolve; });
  let markOldDailyStarted;
  const oldDailyStarted = new Promise((resolve) => { markOldDailyStarted = resolve; });
  const oldMock = createFetchMock({
    viewerData: viewer(),
    stories: [storyNode('p1', { totalStats: { presentations: 1, views: 1, reads: 0 } })],
    dailyByPost: {
      p1: async () => {
        markOldDailyStarted();
        await oldDailyGate;
        return [bucket(1797811200000, 'MEMBER', 1, 0)];
      },
    },
  });
  globalThis.fetch = oldMock.fetchImpl;
  const oldSync = runSync({ force: true });
  await oldDailyStarted;

  const newMock = createFetchMock({
    viewerData: viewer({ id: 'user-2', username: 'other-user', name: 'Other' }),
    stories: [storyNode('p2', { totalStats: { presentations: 1, views: 1, reads: 0 } })],
    dailyByPost: { p2: () => [bucket(1797811200000, 'MEMBER', 1, 0)] },
  });
  globalThis.fetch = newMock.fetchImpl;
  let replaceSettled = false;
  const replacePromise = replaceViewerData().then((meta) => {
    replaceSettled = true;
    return meta;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(replaceSettled, false);
  assert.equal(newMock.calls.viewer, 0);
  assert.equal((await getMeta('viewer')).id, 'user-1');
  assert.deepEqual((await getAllArticles()).map((a) => a.id), ['p1']);

  releaseOldDaily();
  assert.equal((await oldSync).state, 'done');
  const replaced = await replacePromise;
  assert.equal(replaced.state, 'done');
  assert.equal(replaced.lastSuccessfulAt, replaced.finishedAt);
  assert.equal(newMock.calls.viewer, 1);
  assert.equal((await getMeta('viewer')).id, 'user-2');
  assert.deepEqual((await getAllArticles()).map((a) => a.id), ['p2']);
  assert.ok((await getAllDailyStats()).every((row) => row.articleId === 'p2'));
});

test('needsFullSync forces full-history window on next sync', async () => {
  const day = (y, m, d) => Date.UTC(y, m - 1, d);
  const p1 = storyNode('p1', { totalStats: { presentations: 1, views: 5, reads: 0 } });
  let mock = createFetchMock({ stories: [p1], dailyByPost: { p1: () => [bucket(day(2026, 12, 19), 'MEMBER', 5, 0)] } });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });
  await upsertArticles([{ ...(await getAllArticles())[0], needsFullSync: true }]);

  mock = createFetchMock({ stories: [p1], dailyByPost: { p1: () => [bucket(day(2026, 12, 19), 'MEMBER', 5, 0)] } });
  globalThis.fetch = mock.fetchImpl;
  await runSync({ force: true });
  assert.equal(mock.calls.daily[0].fromDayStartsAt, 0);
});

const HOUR = 3600000;
const hourBucket = (collectedAt, views, internalReferrerViews = 0) => ({ collectedAt, views, internalReferrerViews });
const hourlyFilter = (buckets) => (input) => buckets.filter((b) => b.collectedAt >= input.startAt && b.collectedAt <= input.endAt);

test('first sync fetches full hourly history, stores views, and leaves daily totals untouched', async () => {
  const base = 1797811200000;
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 6, reads: 2 } })];
  const dailyByPost = { p1: () => [bucket(base, 'MEMBER', 5, 2), bucket(base + 86400000, 'NONMEMBER', 1, 0)] };
  const hourlyByPost = { p1: () => [
    hourBucket(base + 15 * 60000, 3, 1), hourBucket(base + HOUR, 0, 0),
    hourBucket(base + 2 * HOUR, 4), hourBucket(base + 3 * HOUR, 7, 2),
  ] };
  const before = Date.now();
  const mock = createFetchMock({ stories, dailyByPost, hourlyByPost });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  const after = Date.now();

  assert.equal(meta.state, 'done');
  assert.deepEqual(meta.summary, { succeeded: 1, failed: 0, reconcileMismatch: 0 });
  assert.equal(mock.calls.hourly.length, 1);
  assert.deepEqual({ postId: mock.calls.hourly[0].postId, startAt: mock.calls.hourly[0].startAt }, { postId: 'p1', startAt: 0 });
  assert.ok(mock.calls.hourly[0].endAt >= before && mock.calls.hourly[0].endAt <= after);

  const hourly = (await getAllHourlyStats()).sort((a, b) => a.hourStart - b.hourStart);
  assert.deepEqual(hourly.map((r) => `${r.articleId}@${r.hourStart}:${r.views}:${r.internalReferrerViews}`), [
    `p1@${base}:3:1`, `p1@${base + 2 * HOUR}:4:0`, `p1@${base + 3 * HOUR}:7:2`,
  ]);
  const article = (await getAllArticles())[0];
  assert.equal(article.lastHourlyAt, base + 3 * HOUR);
  assert.equal(article.lastDailyDay, '2026-12-22');
  assert.equal(article.lifetime.views, 6);

  const daily = await getAllDailyStats();
  assert.equal(daily.reduce((sum, r) => sum + r.views, 0), 6);
  assert.equal(daily.reduce((sum, r) => sum + r.reads, 0), 2);
  assert.ok(daily.every((r) => !('hourStart' in r) && !('internalReferrerViews' in r)));
  assert.equal(meta.summary.reconcileMismatch, 0);
});

test('incremental sync rewinds 2 hours and replaces only the hourly window', async () => {
  const base = 1797811200000;
  const stories = [storyNode('p1', { totalStats: { presentations: 10, views: 10, reads: 2 } })];
  const dailyByPost = { p1: () => [bucket(base, 'MEMBER', 10, 2)] };
  let materialized = [
    hourBucket(base + HOUR, 1), hourBucket(base + 4 * HOUR, 2), hourBucket(base + 5 * HOUR, 3),
  ];
  let mock = createFetchMock({ stories, dailyByPost, hourlyByPost: { p1: hourlyFilter(materialized) } });
  globalThis.fetch = mock.fetchImpl;
  assert.equal((await runSync({ force: true })).state, 'done');

  materialized = [
    hourBucket(base + HOUR, 1), hourBucket(base + 4 * HOUR, 7), hourBucket(base + 5 * HOUR, 5),
    hourBucket(base + 6 * HOUR, 8),
  ];
  mock = createFetchMock({ stories, dailyByPost, hourlyByPost: { p1: hourlyFilter(materialized) } });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'done');
  assert.equal(mock.calls.hourly.length, 1);
  assert.equal(mock.calls.hourly[0].postId, 'p1');
  assert.equal(mock.calls.hourly[0].startAt, base + 3 * HOUR);
  assert.ok(mock.calls.hourly[0].endAt >= mock.calls.hourly[0].startAt);
  assert.ok(Date.now() - mock.calls.hourly[0].endAt < 60000);

  const hourly = (await getAllHourlyStats()).sort((a, b) => a.hourStart - b.hourStart);
  assert.deepEqual(hourly.map((r) => `${r.hourStart}:${r.views}`), [
    `${base + HOUR}:1`, `${base + 4 * HOUR}:7`, `${base + 5 * HOUR}:5`, `${base + 6 * HOUR}:8`,
  ]);
  assert.equal((await getAllArticles())[0].lastHourlyAt, base + 6 * HOUR);
});

test('hourly failure marks only that story failed and keeps prior hourly rows', async () => {
  const base = 1797811200000;
  const stories = [
    storyNode('p1', { totalStats: { presentations: 1, views: 2, reads: 0 } }),
    storyNode('p2', { totalStats: { presentations: 1, views: 2, reads: 0 } }),
  ];
  const dailyByPost = {
    p1: () => [bucket(base, 'MEMBER', 2, 0)], p2: () => [bucket(base, 'MEMBER', 2, 0)],
  };
  let failP2 = false;
  const hourlyByPost = {
    p1: () => [hourBucket(base + HOUR, 2)],
    p2: () => {
      if (failP2) throw new Error('hourly boom');
      return [hourBucket(base + HOUR, 2)];
    },
  };
  let mock = createFetchMock({ stories, dailyByPost, hourlyByPost });
  globalThis.fetch = mock.fetchImpl;
  assert.equal((await runSync({ force: true })).state, 'done');

  failP2 = true;
  mock = createFetchMock({ stories, dailyByPost, hourlyByPost });
  globalThis.fetch = mock.fetchImpl;
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'partial');
  assert.deepEqual(meta.summary, { succeeded: 1, failed: 1, reconcileMismatch: 0 });
  const articles = await getAllArticles();
  assert.equal(articles.find((a) => a.id === 'p1').lastError, null);
  assert.equal(articles.find((a) => a.id === 'p2').lastError, 'hourly boom');
  assert.equal(articles.find((a) => a.id === 'p2').lastHourlyAt, base + HOUR);
  const p2Hourly = (await getAllHourlyStats()).filter((r) => r.articleId === 'p2');
  assert.deepEqual(p2Hourly.map((r) => `${r.hourStart}:${r.views}`), [`${base + HOUR}:2`]);
  const p2Daily = (await getAllDailyStats()).filter((r) => r.articleId === 'p2');
  assert.equal(p2Daily.length, 1);
  assert.equal(p2Daily[0].views, 2);
});

test('first sync with zero lifetime views and no hourly buckets advances watermark to current hour', async () => {
  const mock = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = mock.fetchImpl;
  const before = Date.now();
  const meta = await runSync({ force: true });
  assert.equal(meta.state, 'done');
  const article = (await getAllArticles())[0];
  assert.equal(article.lastHourlyAt % HOUR, 0);
  assert.ok(article.lastHourlyAt <= before && article.lastHourlyAt >= before - HOUR);
  assert.ok(Date.now() - article.lastHourlyAt <= HOUR);
  assert.equal((await getAllHourlyStats()).length, 0);
  assert.equal(mock.calls.hourly.length, 1);
  assert.equal(mock.calls.hourly[0].startAt, 0);

  const next = createFetchMock({ stories: [storyNode('p1')] });
  globalThis.fetch = next.fetchImpl;
  assert.equal((await runSync({ force: true })).state, 'done');
  assert.equal(next.calls.hourly[0].startAt, Math.max(0, article.lastHourlyAt - 2 * HOUR));
});
