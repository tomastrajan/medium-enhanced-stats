export function toDayKey(timestampMs) {
  return new Date(timestampMs).toISOString().slice(0, 10);
}

export function subtractDays(dayKey, days) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return toDayKey(Date.UTC(year, month - 1, day - days));
}

export function dayKeyToUtcMs(dayKey) {
  const [year, month, day] = dayKey.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function computeSyncWindow({ lastDailyDay, needsFullSync, now }) {
  if (needsFullSync || !lastDailyDay) {
    return { full: true, fromDay: null, fromMs: 0 };
  }
  const fromDay = subtractDays(lastDailyDay, 2);
  return { full: false, fromDay, fromMs: dayKeyToUtcMs(fromDay) };
}

export function mapDailyBucketsToRows(articleId, buckets, syncedAt) {
  const rows = [];
  for (const bucket of buckets || []) {
    const views = bucket.readersThatViewedCount ?? 0;
    const reads = bucket.readersThatReadCount ?? 0;
    const clappers = bucket.readersThatClappedCount ?? 0;
    const replies = bucket.readersThatRepliedCount ?? 0;
    const highlights = bucket.readersThatHighlightedCount ?? 0;
    const follows =
      bucket.readersThatInitiallyFollowedAuthorFromThisPostCount ?? 0;
    const reposts = bucket.readersThatRepostedCount ?? 0;
    if (
      views === 0 &&
      reads === 0 &&
      clappers === 0 &&
      replies === 0 &&
      highlights === 0 &&
      follows === 0 &&
      reposts === 0
    ) {
      continue;
    }
    rows.push({
      articleId,
      day: toDayKey(bucket.dayStartsAt),
      membershipType: bucket.membershipType,
      views,
      reads,
      clappers,
      replies,
      highlights,
      follows,
      reposts,
      syncedAt,
    });
  }
  return rows;
}

export function getMaxBucketDay(buckets) {
  let maxDayStart = null;
  for (const bucket of buckets || []) {
    const dayStartsAt = bucket?.dayStartsAt;
    if (!Number.isFinite(dayStartsAt)) continue;
    if (maxDayStart === null || dayStartsAt > maxDayStart) {
      maxDayStart = dayStartsAt;
    }
  }
  return maxDayStart === null ? null : toDayKey(maxDayStart);
}

export function nextWatermark({ previousDay, buckets, lifetime, todayKey }) {
  const list = buckets || [];
  const maxBucketDay = getMaxBucketDay(list);
  let next = previousDay ?? null;
  if (maxBucketDay && (!next || maxBucketDay > next)) {
    next = maxBucketDay;
  }
  const views = lifetime?.views ?? 0;
  const reads = lifetime?.reads ?? 0;
  if (list.length === 0 && previousDay == null && views === 0 && reads === 0) {
    return todayKey;
  }
  return next;
}

const HOUR_MS = 60 * 60 * 1000;

export function toHourStart(timestampMs) {
  return Math.floor(timestampMs / HOUR_MS) * HOUR_MS;
}

export function computeHourlySyncWindow({ lastHourlyAt }) {
  if (lastHourlyAt == null) {
    return { full: true, fromHour: null, fromMs: 0 };
  }
  const fromHour = Math.max(0, lastHourlyAt - 2 * HOUR_MS);
  return { full: false, fromHour, fromMs: fromHour };
}

export function mapHourlyBucketsToRows(articleId, buckets, syncedAt) {
  const rows = [];
  for (const bucket of buckets || []) {
    const collectedAt = bucket?.collectedAt;
    if (!Number.isFinite(collectedAt)) continue;
    const views = Number.isFinite(bucket.views) ? bucket.views : 0;
    const internalReferrerViews = Number.isFinite(bucket.internalReferrerViews)
      ? bucket.internalReferrerViews
      : 0;
    if (views === 0 && internalReferrerViews === 0) continue;
    rows.push({
      articleId,
      hourStart: toHourStart(collectedAt),
      views,
      internalReferrerViews,
      syncedAt,
    });
  }
  return rows;
}

export function getMaxHourlyBucket(buckets) {
  let max = null;
  for (const bucket of buckets || []) {
    const collectedAt = bucket?.collectedAt;
    if (!Number.isFinite(collectedAt)) continue;
    if (max === null || collectedAt > max) max = collectedAt;
  }
  return max;
}

export function nextHourlyWatermark({ previousHour, buckets, lifetime, nowMs }) {
  const maxBucket = getMaxHourlyBucket(buckets);
  if (maxBucket != null) {
    return Math.max(previousHour ?? maxBucket, maxBucket);
  }
  if (previousHour != null) return previousHour;
  if ((lifetime?.views ?? 0) === 0) return toHourStart(nowMs);
  return null;
}

export function hasStoredDeficit(storedSums, lifetime) {
  const storedViews = storedSums?.views ?? 0;
  const storedReads = storedSums?.reads ?? 0;
  const lifetimeViews = lifetime?.views ?? 0;
  const lifetimeReads = lifetime?.reads ?? 0;
  return storedViews < lifetimeViews || storedReads < lifetimeReads;
}

export function toArticleBase(node, now) {
  const totalStats = node.totalStats || {};
  const collection = node.collection
    ? {
        id: node.collection.id,
        name: node.collection.name,
        slug: node.collection.slug,
      }
    : null;
  return {
    id: node.id,
    title: node.title,
    slug: node.uniqueSlug,
    url: node.mediumUrl,
    firstPublishedAt: node.firstPublishedAt,
    readingTime: node.readingTime,
    collection,
    lifetime: {
      presentations: totalStats.presentations ?? 0,
      views: totalStats.views ?? 0,
      reads: totalStats.reads ?? 0,
      claps: node.clapCount ?? 0,
      fans: node.voterCount ?? 0,
      responses: node.responsesCount ?? 0,
    },
    updatedAt: now,
  };
}

export async function mapWithConcurrency(items, limit, worker) {
  const list = items || [];
  if (list.length === 0) return [];
  const results = new Array(list.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, list.length));
  const run = async () => {
    while (nextIndex < list.length) {
      const index = nextIndex++;
      results[index] = await worker(list[index], index);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, run));
  return results;
}
