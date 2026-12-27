import 'fake-indexeddb/auto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackground } from './helpers/load-background.js';
import { clearAllData, getAllArticles, getMeta } from '../src/shared/stats-db.js';

const json = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const storyNode = (id) => ({
  id, title: `Story ${id}`, uniqueSlug: `slug-${id}`, mediumUrl: `https://medium.com/${id}`,
  firstPublishedAt: 1000, readingTime: 1, clapCount: 0, voterCount: 0, responsesCount: 0,
  totalStats: { presentations: 1, views: 1, reads: 0 }, collection: null,
});
function syncFetch(viewerId = 'user-1', stories = [storyNode('p1')]) {
  return async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return json({ viewer: { id: viewerId, username: `user-${viewerId}`, name: 'Test', imageId: 'a.png', mediumMemberAt: 0, socialStats: { followerCount: 1 } } });
    }
    if (body.query.includes('StoryStats')) {
      return json({ user: { postsConnection: { edges: stories.map((node) => ({ node })), pageInfo: { hasNextPage: false, endCursor: null } } } });
    }
    const input = body.variables.postStatsDailyBundleInput;
    return json({ postStatsDailyBundle: { buckets: input.fromDayStartsAt === 0
      ? [{ dayStartsAt: 1797811200000, membershipType: 'MEMBER', readersThatViewedCount: 1, readersThatReadCount: 0, readersThatClappedCount: 0, readersThatRepliedCount: 0, readersThatHighlightedCount: 0, readersThatInitiallyFollowedAuthorFromThisPostCount: 0, readersThatRepostedCount: 0 }]
      : [] } });
  };
}

beforeEach(async () => { await clearAllData(); });

test('GET_SYNC_STATUS returns idle state before any sync', async () => {
  const bg = await loadBackground({ fetchImpl: syncFetch() });
  const status = await bg.sendMessage({ type: 'GET_SYNC_STATUS' });
  assert.equal(status.running, false);
  assert.equal(status.meta, null);
});

test('SYNC_NOW runs a sync and returns final meta; REPLACE_VIEWER switches accounts', async () => {
  const bg = await loadBackground({ fetchImpl: syncFetch('user-1') });
  const meta = await bg.sendMessage({ type: 'SYNC_NOW' });
  assert.equal(meta.state, 'done');
  assert.equal((await getAllArticles())[0].id, 'p1');

  globalThis.fetch = syncFetch('user-2', [storyNode('p2')]);
  const replaced = await bg.sendMessage({ type: 'REPLACE_VIEWER' });
  assert.equal(replaced.state, 'done');
  assert.deepEqual((await getAllArticles()).map((a) => a.id), ['p2']);
  assert.equal((await getMeta('viewer')).id, 'user-2');
});

test('onInstalled schedules the 6h alarm and starts an install sync; onAlarm syncs', async () => {
  const bg = await loadBackground({ fetchImpl: syncFetch('user-1') });
  bg.listeners.onInstalled({ reason: 'install' });
  assert.deepEqual(bg.alarmCalls[0], { name: 'mes-sync-daily-stats', info: { periodInMinutes: 360 } });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await getMeta('sync')).state, 'done');

  await clearAllData();
  bg.listeners.onAlarm({ name: 'mes-sync-daily-stats' });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await getMeta('sync')).state, 'done');
  assert.equal((await getAllArticles()).length, 1);
});

test('onStartup schedules the sync alarm without syncing', async () => {
  const bg = await loadBackground({ fetchImpl: syncFetch('user-1') });
  bg.listeners.onStartup();
  assert.equal(bg.alarmCalls.length, 1);
  assert.equal(bg.alarmCalls[0].name, 'mes-sync-daily-stats');
  assert.equal(await getMeta('sync'), undefined);
});
