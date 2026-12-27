export const DB_NAME = 'medium-enhanced-stats';
export const DB_VERSION = 2;

const META_STORE = 'meta';
const ARTICLES_STORE = 'articles';
const STATS_STORE = 'daily_stats';
const ARTICLE_DAY_INDEX = 'by_article_day';
const HOURLY_STORE = 'hourly_stats';
const ARTICLE_HOUR_INDEX = 'by_article_hour';
const MAX_KEY = '\uffff';
const SUM_FIELDS = ['views', 'reads', 'clappers', 'replies', 'highlights', 'follows', 'reposts'];

let dbPromise = null;

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

async function runTx(db, storeNames, fn) {
  const tx = db.transaction(storeNames, 'readwrite');
  const done = txDone(tx);
  try {
    const result = await fn(tx);
    await done;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // Transaction already finished (committed or aborted).
    }
    await done.catch(() => {});
    throw error;
  }
}

function articleIdRange(articleId, fromDay = null) {
  const lower = fromDay === null ? [articleId] : [articleId, fromDay];
  return IDBKeyRange.bound(lower, [articleId, MAX_KEY]);
}

function deleteByCursor(index, range) {
  return new Promise((resolve, reject) => {
    const request = index.openCursor(range);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }
      cursor.delete();
      cursor.continue();
    };
  });
}

export function openStatsDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(ARTICLES_STORE)) {
        db.createObjectStore(ARTICLES_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STATS_STORE)) {
        const store = db.createObjectStore(STATS_STORE, {
          keyPath: ['articleId', 'day', 'membershipType'],
        });
        store.createIndex(ARTICLE_DAY_INDEX, ['articleId', 'day']);
      }
      if (!db.objectStoreNames.contains(HOURLY_STORE)) {
        const store = db.createObjectStore(HOURLY_STORE, {
          keyPath: ['articleId', 'hourStart'],
        });
        store.createIndex(ARTICLE_HOUR_INDEX, ['articleId', 'hourStart']);
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        forget();
      };
      db.onclose = forget;
      resolve(db);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
}

export async function getMeta(key) {
  const db = await openStatsDb();
  const tx = db.transaction(META_STORE, 'readonly');
  const record = await requestToPromise(tx.objectStore(META_STORE).get(key));
  return record ? record.value : undefined;
}

export async function setMeta(key, value) {
  const db = await openStatsDb();
  await runTx(db, META_STORE, (tx) => {
    tx.objectStore(META_STORE).put({ key, value });
  });
}

export async function deleteMeta(key) {
  const db = await openStatsDb();
  await runTx(db, META_STORE, (tx) => {
    tx.objectStore(META_STORE).delete(key);
  });
}

export async function upsertArticles(articles) {
  if (!articles || articles.length === 0) return;
  const db = await openStatsDb();
  await runTx(db, ARTICLES_STORE, (tx) => {
    const store = tx.objectStore(ARTICLES_STORE);
    for (const article of articles) store.put(article);
  });
}

export async function updateArticle(id, patch) {
  const db = await openStatsDb();
  return runTx(db, ARTICLES_STORE, async (tx) => {
    const store = tx.objectStore(ARTICLES_STORE);
    const existing = await requestToPromise(store.get(id));
    if (!existing) {
      throw new Error(`Article not found: ${id}`);
    }
    const updated = { ...existing, ...patch, id: existing.id };
    store.put(updated);
    return updated;
  });
}

export async function markMissingArticles(activeIds, now) {
  const active = new Set(activeIds);
  const db = await openStatsDb();
  return runTx(db, ARTICLES_STORE, async (tx) => {
    const store = tx.objectStore(ARTICLES_STORE);
    const all = await requestToPromise(store.getAll());
    let count = 0;
    for (const article of all) {
      if (!active.has(article.id) && article.active !== false) {
        store.put({ ...article, active: false, missingSince: now });
        count += 1;
      }
    }
    return count;
  });
}

export async function getAllArticles() {
  const db = await openStatsDb();
  const tx = db.transaction(ARTICLES_STORE, 'readonly');
  return requestToPromise(tx.objectStore(ARTICLES_STORE).getAll());
}

export async function getAllDailyStats() {
  const db = await openStatsDb();
  const tx = db.transaction(STATS_STORE, 'readonly');
  return requestToPromise(tx.objectStore(STATS_STORE).getAll());
}

export async function getAllHourlyStats() {
  const db = await openStatsDb();
  const tx = db.transaction(HOURLY_STORE, 'readonly');
  return requestToPromise(tx.objectStore(HOURLY_STORE).getAll());
}

export async function replaceArticleWindow(articleId, fromDay, rows, patch) {
  const db = await openStatsDb();
  return runTx(db, [STATS_STORE, ARTICLES_STORE], async (tx) => {
    const statsStore = tx.objectStore(STATS_STORE);
    const articlesStore = tx.objectStore(ARTICLES_STORE);

    const existing = await requestToPromise(articlesStore.get(articleId));
    if (!existing) {
      throw new Error(`Article not found: ${articleId}`);
    }

    await deleteByCursor(statsStore.index(ARTICLE_DAY_INDEX), articleIdRange(articleId, fromDay));

    for (const row of rows || []) statsStore.put(row);

    const updated = { ...existing, ...patch, id: existing.id };
    articlesStore.put(updated);
    return updated;
  });
}

export async function replaceArticleHourWindow(articleId, fromHour, rows, patch) {
  const db = await openStatsDb();
  return runTx(db, [HOURLY_STORE, ARTICLES_STORE], async (tx) => {
    const hourlyStore = tx.objectStore(HOURLY_STORE);
    const articlesStore = tx.objectStore(ARTICLES_STORE);

    const existing = await requestToPromise(articlesStore.get(articleId));
    if (!existing) {
      throw new Error(`Article not found: ${articleId}`);
    }

    await deleteByCursor(
      hourlyStore.index(ARTICLE_HOUR_INDEX),
      articleIdRange(articleId, fromHour)
    );

    for (const row of rows || []) hourlyStore.put(row);

    const updated = { ...existing, ...patch, id: existing.id };
    articlesStore.put(updated);
    return updated;
  });
}

export async function getStoredDailySums(articleId) {
  const db = await openStatsDb();
  const tx = db.transaction(STATS_STORE, 'readonly');
  const rows = await requestToPromise(
    tx.objectStore(STATS_STORE).index(ARTICLE_DAY_INDEX).getAll(articleIdRange(articleId)),
  );
  const sums = Object.fromEntries(SUM_FIELDS.map((field) => [field, 0]));
  for (const row of rows) {
    for (const field of SUM_FIELDS) {
      sums[field] += row[field] || 0;
    }
  }
  return sums;
}

export async function clearStatsData() {
  const db = await openStatsDb();
  await runTx(db, [ARTICLES_STORE, STATS_STORE, HOURLY_STORE], (tx) => {
    tx.objectStore(ARTICLES_STORE).clear();
    tx.objectStore(STATS_STORE).clear();
    tx.objectStore(HOURLY_STORE).clear();
  });
}

export async function clearAllData() {
  const db = await openStatsDb();
  await runTx(db, [META_STORE, ARTICLES_STORE, STATS_STORE, HOURLY_STORE], (tx) => {
    tx.objectStore(META_STORE).clear();
    tx.objectStore(ARTICLES_STORE).clear();
    tx.objectStore(STATS_STORE).clear();
    tx.objectStore(HOURLY_STORE).clear();
  });
}
