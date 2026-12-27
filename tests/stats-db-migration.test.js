import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';

const DB_NAME = 'medium-enhanced-stats';

function openV1() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('meta', { keyPath: 'key' });
      db.createObjectStore('articles', { keyPath: 'id' });
      const store = db.createObjectStore('daily_stats', {
        keyPath: ['articleId', 'day', 'membershipType'],
      });
      store.createIndex('by_article_day', ['articleId', 'day']);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('aborted'));
  });
}

test('opening a v1 database upgrades it to add hourly_stats while preserving existing data', async () => {
  const legacyArticle = {
    id: 'a1', title: 'Legacy', slug: 'legacy', url: 'u', firstPublishedAt: 1, readingTime: 1,
    collection: null, lifetime: { presentations: 1, views: 2, reads: 1, claps: 0, fans: 0, responses: 0 },
    active: true, missingSince: null, lastDailyDay: '2026-12-21', lastSyncedAt: 1, lastError: null,
    needsFullSync: false, reconcileMismatch: false, updatedAt: 1,
  };
  const legacyRow = {
    articleId: 'a1', day: '2026-12-21', membershipType: 'MEMBER', views: 2, reads: 1,
    clappers: 0, replies: 0, highlights: 0, follows: 0, reposts: 0, syncedAt: 1,
  };

  const v1 = await openV1();
  const tx = v1.transaction(['meta', 'articles', 'daily_stats'], 'readwrite');
  tx.objectStore('meta').put({ key: 'viewer', value: { id: 'user-1' } });
  tx.objectStore('articles').put(legacyArticle);
  tx.objectStore('daily_stats').put(legacyRow);
  await done(tx);
  v1.close();

  // Fresh module instance so the cached dbPromise does not skip the upgrade.
  const db = await import('../src/shared/stats-db.js?migrate=1');
  assert.equal(db.DB_VERSION, 2);
  const opened = await db.openStatsDb();
  assert.equal(opened.version, 2);
  assert.ok(opened.objectStoreNames.contains('hourly_stats'));
  assert.ok(opened.objectStoreNames.contains('daily_stats'));
  assert.ok(opened.objectStoreNames.contains('articles'));
  assert.ok(opened.objectStoreNames.contains('meta'));
  const hourlyIndex = opened.transaction('hourly_stats', 'readonly')
    .objectStore('hourly_stats').indexNames;
  assert.ok(hourlyIndex.contains('by_article_hour'));

  assert.deepEqual((await db.getAllArticles()).map((a) => a.id), ['a1']);
  assert.equal((await db.getAllDailyStats()).length, 1);
  assert.deepEqual(await db.getMeta('viewer'), { id: 'user-1' });

  const hour = 1797811200000;
  const updated = await db.replaceArticleHourWindow(
    'a1', null, [{ articleId: 'a1', hourStart: hour, views: 3, internalReferrerViews: 1, syncedAt: 2 }],
    { lastHourlyAt: hour },
  );
  assert.equal(updated.lastHourlyAt, hour);
  assert.deepEqual(await db.getAllHourlyStats(), [
    { articleId: 'a1', hourStart: hour, views: 3, internalReferrerViews: 1, syncedAt: 2 },
  ]);
});
