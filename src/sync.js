import {
  fetchViewer,
  fetchAllStories,
  fetchPostDailyStats,
} from './shared/stats-api.js';
import {
  toDayKey,
  computeSyncWindow,
  mapDailyBucketsToRows,
  nextWatermark,
  hasStoredDeficit,
  toArticleBase,
  mapWithConcurrency,
} from './shared/sync-helpers.js';
import {
  getMeta,
  setMeta,
  deleteMeta,
  upsertArticles,
  updateArticle,
  markMissingArticles,
  getAllArticles,
  replaceArticleWindow,
  getStoredDailySums,
  clearStatsData,
} from './shared/stats-db.js';

export const SYNC_THROTTLE_MS = 60 * 60 * 1000;
export const STALE_LOCK_MS = 5 * 60 * 1000;

const NOT_LOGGED_IN_MESSAGE =
  'Your Medium session was not found. Make sure you are logged in at medium.com.';
const REQUEST_FAILED_MESSAGE = 'Medium request failed';

let activeSync = null;
let progress = null;

function isFreshLock(meta) {
  return (
    meta.state === 'running' &&
    typeof meta.startedAt === 'number' &&
    Date.now() - meta.startedAt < STALE_LOCK_MS
  );
}

function isThrottled(meta) {
  return (
    (meta.state === 'done' || meta.state === 'partial') &&
    typeof meta.finishedAt === 'number' &&
    Date.now() - meta.finishedAt < SYNC_THROTTLE_MS
  );
}

function errorMeta({ startedAt, errorCode, errorMessage }) {
  return {
    state: 'error',
    startedAt,
    finishedAt: Date.now(),
    processed: 0,
    total: 0,
    currentTitle: null,
    errorCode,
    errorMessage,
    summary: null,
    storedViewer: null,
    currentViewer: null,
  };
}

function requestFailedMeta(startedAt, error) {
  return errorMeta({
    startedAt,
    errorCode: 'request-failed',
    errorMessage: (error && error.message) || REQUEST_FAILED_MESSAGE,
  });
}

function toStoredViewer(viewer) {
  return {
    id: viewer.id,
    username: viewer.username,
    name: viewer.name,
    imageId: viewer.imageId,
    followers: viewer.followers ?? 0,
    isMember: Boolean(viewer.mediumMemberAt),
  };
}

async function reconcileArticle(article, { window, current, syncedAt }) {
  const storedSums = await getStoredDailySums(article.id);
  const deficit = hasStoredDeficit(storedSums, article.lifetime);

  if (article.reconcileMismatch) {
    if (!deficit) {
      await updateArticle(article.id, {
        reconcileMismatch: false,
        ...(article.needsFullSync ? { needsFullSync: false } : {}),
      });
    } else if (article.needsFullSync) {
      await updateArticle(article.id, { needsFullSync: false });
    }
    return;
  }

  if (!deficit) {
    if (article.needsFullSync) {
      await updateArticle(article.id, { needsFullSync: false });
    }
    return;
  }

  if (window.full) {
    await updateArticle(article.id, { needsFullSync: false, reconcileMismatch: true });
    return;
  }

  await updateArticle(article.id, { needsFullSync: true });
  const buckets = await fetchPostDailyStats(article.id, 0, syncedAt);
  const rows = mapDailyBucketsToRows(article.id, buckets, syncedAt);
  const watermark = nextWatermark({
    previousDay: current.lastDailyDay,
    buckets,
    lifetime: article.lifetime,
    todayKey: toDayKey(syncedAt),
  });
  await replaceArticleWindow(article.id, null, rows, {
    lastDailyDay: watermark,
    lastSyncedAt: syncedAt,
    lastError: null,
    needsFullSync: false,
  });
  const fullSums = await getStoredDailySums(article.id);
  await updateArticle(article.id, {
    reconcileMismatch: hasStoredDeficit(fullSums, article.lifetime),
  });
}

function mergeArticle(node, existing, now) {
  const base = toArticleBase(node, now);
  const previous = existing || {};
  return {
    ...previous,
    ...base,
    active: true,
    missingSince: null,
    lastDailyDay: previous.lastDailyDay ?? null,
    lastSyncedAt: previous.lastSyncedAt ?? null,
    lastError: previous.lastError ?? null,
    needsFullSync: previous.needsFullSync ?? false,
    reconcileMismatch: previous.reconcileMismatch ?? false,
  };
}

async function doRunSync({ force }) {
  const storedSync = (await getMeta('sync')) ?? null;
  if (storedSync && isFreshLock(storedSync)) {
    return storedSync;
  }
  if (!force && storedSync && isThrottled(storedSync)) {
    return storedSync;
  }

  const startedAt = Date.now();

  let viewer;
  try {
    viewer = await fetchViewer();
  } catch (error) {
    const meta = requestFailedMeta(startedAt, error);
    await setMeta('sync', meta);
    return meta;
  }

  if (!viewer) {
    const meta = errorMeta({
      startedAt,
      errorCode: 'not-logged-in',
      errorMessage: NOT_LOGGED_IN_MESSAGE,
    });
    await setMeta('sync', meta);
    return meta;
  }

  const storedViewer = (await getMeta('viewer')) ?? null;
  if (storedViewer && storedViewer.id !== viewer.id) {
    const meta = {
      ...errorMeta({
        startedAt,
        errorCode: 'viewer-mismatch',
        errorMessage: `Logged in as @${viewer.username}, saved data belongs to @${storedViewer.username}.`,
      }),
      storedViewer: { id: storedViewer.id, username: storedViewer.username },
      currentViewer: { id: viewer.id, username: viewer.username },
    };
    await setMeta('sync', meta);
    return meta;
  }

  await setMeta('viewer', toStoredViewer(viewer));

  let stories;
  try {
    stories = await fetchAllStories(viewer.username);
  } catch (error) {
    const meta = requestFailedMeta(startedAt, error);
    await setMeta('sync', meta);
    return meta;
  }

  const now = Date.now();
  const existingArticles = await getAllArticles();
  const existingById = new Map(existingArticles.map((article) => [article.id, article]));
  const articles = stories.map((node) =>
    mergeArticle(node, existingById.get(node.id), now)
  );
  await upsertArticles(articles);
  await markMissingArticles(
    stories.map((node) => node.id),
    now
  );

  const runningMeta = {
    state: 'running',
    startedAt,
    finishedAt: null,
    processed: 0,
    total: stories.length,
    currentTitle: null,
    errorCode: null,
    errorMessage: null,
    summary: null,
    storedViewer: null,
    currentViewer: null,
  };
  await setMeta('sync', runningMeta);

  progress = {
    startedAt,
    processed: 0,
    total: stories.length,
    currentTitle: null,
  };
  const syncProgress = progress;
  const articlesById = new Map(articles.map((article) => [article.id, article]));
  let succeeded = 0;
  let failed = 0;

  await mapWithConcurrency(stories, 2, async (story) => {
    const article = articlesById.get(story.id);
    const syncedAt = Date.now();
    syncProgress.currentTitle = article.title;
    try {
      const window = computeSyncWindow({
        lastDailyDay: article.lastDailyDay,
        needsFullSync: article.needsFullSync,
        now: syncedAt,
      });
      const buckets = await fetchPostDailyStats(article.id, window.fromMs, syncedAt);
      const rows = mapDailyBucketsToRows(article.id, buckets, syncedAt);
      const watermark = nextWatermark({
        previousDay: article.lastDailyDay,
        buckets,
        lifetime: article.lifetime,
        todayKey: toDayKey(syncedAt),
      });
      const current = await replaceArticleWindow(
        article.id,
        window.full ? null : window.fromDay,
        rows,
        {
          lastDailyDay: watermark,
          lastSyncedAt: syncedAt,
          lastError: null,
        }
      );
      await reconcileArticle(article, { window, current, syncedAt });
      succeeded += 1;
    } catch (error) {
      failed += 1;
      const message = (error && error.message) || String(error);
      try {
        await updateArticle(article.id, { lastError: message });
      } catch {
        // Keep syncing remaining stories even if the article record is gone.
      }
    } finally {
      syncProgress.processed += 1;
    }
  });

  const finalArticles = await getAllArticles();
  const reconcileMismatch = finalArticles.filter(
    (article) => article.reconcileMismatch === true
  ).length;

  const finalMeta = {
    state: failed === 0 ? 'done' : 'partial',
    startedAt,
    finishedAt: Date.now(),
    processed: syncProgress.processed,
    total: syncProgress.total,
    currentTitle: null,
    errorCode: null,
    errorMessage: null,
    summary: { succeeded, failed, reconcileMismatch },
    storedViewer: null,
    currentViewer: null,
  };
  await setMeta('sync', finalMeta);
  return finalMeta;
}

export function runSync({ force = false } = {}) {
  if (activeSync) {
    return activeSync;
  }
  activeSync = doRunSync({ force }).finally(() => {
    activeSync = null;
    progress = null;
  });
  return activeSync;
}

export async function replaceViewerData() {
  await clearStatsData();
  await deleteMeta('viewer');
  return runSync({ force: true });
}

export async function getSyncStatus() {
  const stored = (await getMeta('sync')) ?? null;

  if (progress) {
    const meta = {
      ...(stored || {}),
      state: 'running',
      startedAt: progress.startedAt,
      finishedAt: null,
      processed: progress.processed,
      total: progress.total,
      currentTitle: progress.currentTitle,
      errorCode: null,
      errorMessage: null,
      summary: null,
      storedViewer: null,
      currentViewer: null,
    };
    return {
      running: true,
      processed: progress.processed,
      total: progress.total,
      currentTitle: progress.currentTitle,
      meta,
    };
  }

  if (stored && isFreshLock(stored)) {
    return {
      running: true,
      processed: stored.processed ?? 0,
      total: stored.total ?? 0,
      currentTitle: stored.currentTitle ?? null,
      meta: stored,
    };
  }

  return {
    running: false,
    processed: stored?.processed ?? 0,
    total: stored?.total ?? 0,
    currentTitle: stored?.currentTitle ?? null,
    meta: stored,
  };
}
