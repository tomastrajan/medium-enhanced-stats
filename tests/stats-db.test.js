import 'fake-indexeddb/auto';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  setMeta, getMeta, deleteMeta, upsertArticles, updateArticle, markMissingArticles,
  getAllArticles, getAllDailyStats, replaceArticleWindow, getStoredDailySums,
  clearStatsData, clearAllData,
} from '../src/shared/stats-db.js';

const article = (id, extra = {}) => ({
  id, title: `T ${id}`, slug: `s-${id}`, url: `https://medium.com/${id}`, firstPublishedAt: 1, readingTime: 1,
  collection: null, lifetime: { presentations: 0, views: 0, reads: 0, claps: 0, fans: 0, responses: 0 },
  active: true, missingSince: null, lastDailyDay: null, lastSyncedAt: null, lastError: null,
  needsFullSync: false, reconcileMismatch: false, updatedAt: 1, ...extra,
});
const row = (articleId, day, membershipType, views = 0, reads = 0) => ({
  articleId, day, membershipType, views, reads, clappers: 0, replies: 0, highlights: 0, follows: 0, reposts: 0, syncedAt: 1,
});

beforeEach(async () => { await clearAllData(); });

test('meta get/set/delete', async () => {
  assert.equal(await getMeta('viewer'), undefined);
  await setMeta('viewer', { id: 'u1' });
  assert.deepEqual(await getMeta('viewer'), { id: 'u1' });
  await deleteMeta('viewer');
  assert.equal(await getMeta('viewer'), undefined);
});

test('upsertArticles, updateArticle and markMissingArticles', async () => {
  await upsertArticles([article('a1'), article('a2', { lastDailyDay: '2026-12-19' })]);
  assert.equal((await getAllArticles()).length, 2);
  const updated = await updateArticle('a1', { lastError: 'boom' });
  assert.equal(updated.lastError, 'boom');
  await assert.rejects(() => updateArticle('missing', {}), /Article not found/);
  const marked = await markMissingArticles(['a1'], 5000);
  assert.equal(marked, 1);
  const a2 = (await getAllArticles()).find((a) => a.id === 'a2');
  assert.equal(a2.active, false); assert.equal(a2.missingSince, 5000);
  assert.equal(await markMissingArticles(['a1'], 6000), 0);
});

test('replaceArticleWindow(null) replaces full history including membership rows', async () => {
  await upsertArticles([article('a1')]);
  await replaceArticleWindow('a1', null, [row('a1', '2026-12-19', 'MEMBER', 5, 2), row('a1', '2026-12-19', 'NONMEMBER', 1, 0)], { lastDailyDay: '2026-12-19' });
  const after = await replaceArticleWindow('a1', null, [row('a1', '2026-12-21', 'UNKNOWN', 2, 1)], { lastDailyDay: '2026-12-21' });
  assert.equal(after.lastDailyDay, '2026-12-21');
  const rows = (await getAllDailyStats()).filter((r) => r.articleId === 'a1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].day, '2026-12-21');
});

test('replaceArticleWindow(fromDay) deletes only rows from fromDay onward', async () => {
  await upsertArticles([article('a1')]);
  await replaceArticleWindow('a1', null, [
    row('a1', '2026-12-15', 'MEMBER', 1, 0), row('a1', '2026-12-18', 'MEMBER', 2, 1),
    row('a1', '2026-12-19', 'MEMBER', 5, 2), row('a1', '2026-12-19', 'NONMEMBER', 1, 0),
  ], {});
  await replaceArticleWindow('a1', '2026-12-17', [row('a1', '2026-12-19', 'MEMBER', 6, 3)], { lastDailyDay: '2026-12-19' });
  const rows = (await getAllDailyStats()).sort((a, b) => a.day.localeCompare(b.day));
  assert.deepEqual(rows.map((r) => `${r.day}:${r.membershipType}:${r.views}`), ['2026-12-15:MEMBER:1', '2026-12-19:MEMBER:6']);
  const sums = await getStoredDailySums('a1');
  assert.equal(sums.views, 7); assert.equal(sums.reads, 3);
});

test('replaceArticleWindow aborts on malformed row without partial delete or patch', async () => {
  await upsertArticles([article('a1')]);
  await replaceArticleWindow('a1', null, [
    row('a1', '2026-12-18', 'MEMBER', 2, 1), row('a1', '2026-12-19', 'MEMBER', 5, 2),
  ], { lastDailyDay: '2026-12-19' });
  const bad = { articleId: 'a1', day: '2026-12-20', views: 9 }; // missing membershipType
  await assert.rejects(() => replaceArticleWindow('a1', null, [bad], { lastDailyDay: '2026-12-20' }));
  await assert.rejects(() => replaceArticleWindow(
    'a1', '2026-12-19', [row('a1', '2026-12-20', 'MEMBER', 1, 0), bad], { lastDailyDay: '2026-12-20' },
  ));
  const rows = (await getAllDailyStats()).sort((a, b) => a.day.localeCompare(b.day));
  assert.deepEqual(rows.map((r) => `${r.day}:${r.membershipType}:${r.views}`), ['2026-12-18:MEMBER:2', '2026-12-19:MEMBER:5']);
  assert.equal((await getAllArticles())[0].lastDailyDay, '2026-12-19');
});

test('upsertArticles aborts on malformed article leaving earlier puts uncommitted', async () => {
  await upsertArticles([article('a1')]);
  await assert.rejects(() => upsertArticles([{ ...article('a1'), title: 'changed' }, article('a2'), { title: 'missing id' }]));
  const articles = await getAllArticles();
  assert.deepEqual(articles.map((a) => a.id), ['a1']);
  assert.equal(articles[0].title, 'T a1');
});

test('clearStatsData keeps meta, clearAllData clears everything', async () => {
  await setMeta('viewer', { id: 'u1' });
  await upsertArticles([article('a1')]);
  await clearStatsData();
  assert.equal((await getAllArticles()).length, 0);
  assert.deepEqual(await getMeta('viewer'), { id: 'u1' });
  await clearAllData();
  assert.equal(await getMeta('viewer'), undefined);
  assert.equal((await getAllDailyStats()).length, 0);
});
