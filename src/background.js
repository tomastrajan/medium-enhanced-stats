import { API_URL, legacyRequest } from './shared/medium-api.js';
import {
  fetchAllStories,
  fetchPublicationStories,
  fetchViewer,
  mapStory,
} from './shared/stats-api.js';
import { runSync, getSyncStatus, replaceViewerData, recordSyncFailure } from './sync.js';

const timers = {};
const SYNC_ALARM_NAME = 'mes-sync-daily-stats';
const SYNC_ALARM_PERIOD_MINUTES = 360;
const KEEPALIVE_INTERVAL_MS = 20000;

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const { type, postId } = request;
  if (type === 'GET_TOTALS') {
    respond(handleGetTotals(), sendResponse);
  }
  if (type === 'GET_POST_STATS') {
    respond(handleGetPostStats(postId), sendResponse);
  }

  if (type === 'GET_POST_STATS_TODAY') {
    respond(handleGetPostStatsToday(postId), sendResponse);
  }

  if (type === 'GET_NOTIFICATIONS') {
    respond(handleGetNotifications(), sendResponse);
  }

  if (type === 'SYNC_NOW') {
    respond(withKeepAlive(runSync({ force: true })), sendResponse);
  }

  if (type === 'GET_SYNC_STATUS') {
    respond(getSyncStatus(), sendResponse);
  }

  if (type === 'REPLACE_VIEWER') {
    respond(withKeepAlive(replaceViewerData()), sendResponse);
  }

  return true; // enable async sendResponse
});

function respond(promise, sendResponse) {
  promise.then(
    (response) => sendResponse(response),
    (error) => {
      console.error('Medium Enhanced Stats [background] -', error);
      sendResponse({
        error: error && error.message ? error.message : String(error),
      });
    }
  );
}

function withKeepAlive(promise) {
  if (typeof chrome.runtime.getPlatformInfo !== 'function') {
    return promise;
  }
  const interval = setInterval(() => {
    const info = chrome.runtime.getPlatformInfo();
    if (info && typeof info.catch === 'function') {
      info.catch(() => {});
    }
  }, KEEPALIVE_INTERVAL_MS);
  return promise.finally(() => clearInterval(interval));
}

function startBackgroundSync() {
  return withKeepAlive(runSync()).catch((error) => {
    console.error('Medium Enhanced Stats [background] - sync failed', error);
    return recordSyncFailure(error).catch((recordError) => {
      console.error(
        'Medium Enhanced Stats [background] - failed to record sync error',
        recordError
      );
    });
  });
}

function ensureSyncAlarm() {
  chrome.alarms.create(SYNC_ALARM_NAME, {
    periodInMinutes: SYNC_ALARM_PERIOD_MINUTES,
  });
}

chrome.runtime.onInstalled.addListener((details) => {
  const isInstallOrUpdate = ['install', 'update'].includes(details.reason);
  if (isInstallOrUpdate) {
    const feedbackFormId =
      '1FAIpQLSdItN10f-8zD6amnFu-WfjTB8rq_ACeHW3r-WRse0N620-UNQ';
    const feedbackFormUrl = `https://docs.google.com/forms/d/e/${feedbackFormId}/viewform`;
    if (chrome.runtime.setUninstallURL) {
      chrome.runtime.setUninstallURL(feedbackFormUrl);
    }
  }
  ensureSyncAlarm();
  if (isInstallOrUpdate) {
    startBackgroundSync();
  }
});

chrome.runtime.onStartup.addListener(() => {
  ensureSyncAlarm();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm && alarm.name === SYNC_ALARM_NAME) {
    startBackgroundSync();
  }
});

function handleGetTotals() {
  timer('user');
  return fetchViewer().then((viewer) => {
    if (!viewer || !viewer.username) {
      throw new Error(
        'Your Medium session was not found. Make sure you are logged in at medium.com.'
      );
    }
    return fetchAllStories(viewer.username).then((stories) => {
      console.log(timerToHumanReadableString('user'));
      const posts = stories.map(mapStory);
      const user = {
        id: viewer.id,
        userId: viewer.id,
        username: viewer.username,
        name: viewer.name,
        imageId: viewer.imageId,
        avatar: viewer.imageId,
        mediumMemberAt: viewer.mediumMemberAt,
        isMember: viewer.mediumMemberAt !== 0,
        followers: viewer.followers,
        totals: {
          articles: calculateTotals({ value: posts }),
          // Medium no longer exposes stats for responses (the old
          // /me/stats/responses endpoint now returns HTML).
          responses: calculateTotals({ value: [] }),
        },
        export: {
          articles: posts,
          responses: [],
        },
      };
      const collectionAccounts = (viewer.collections || []).map(
        (collection) => fetchCollectionAccount(collection)
      );
      return Promise.all(collectionAccounts).then((collections) => ({
        user,
        collections,
      }));
    });
  });
}

function fetchCollectionAccount(collection) {
  return Promise.resolve()
    .then(() => fetchPublicationStories(collection.id))
    .then((stories) => buildCollectionAccount(collection, stories))
    .catch((error) => {
      console.error(
        `Medium Enhanced Stats [background] - failed to load publication stats for ${collection.name || collection.id}:`,
        error
      );
      return buildCollectionErrorAccount(collection, error);
    });
}

function buildCollectionAccount(collection, stories) {
  const posts = stories.map(mapStory);
  return {
    id: collection.id,
    name: collection.name,
    slug: collection.slug,
    avatar: collection.avatar || '',
    followers: 0,
    isMember: false,
    totals: {
      articles: calculateTotals({ value: posts }),
      responses: calculateTotals({ value: [] }),
    },
    export: {
      articles: posts,
      responses: [],
    },
  };
}

function buildCollectionErrorAccount(collection, error) {
  return {
    id: collection.id,
    name: collection.name,
    slug: collection.slug,
    avatar: collection.avatar || '',
    followers: 0,
    isMember: false,
    statsError: (error && error.message) || String(error),
    totals: {
      articles: calculateTotals({ value: [] }),
      responses: calculateTotals({ value: [] }),
    },
    export: {
      articles: [],
      responses: [],
    },
  };
}

function handleGetPostStats(postId) {
  timer('post-stats');
  return legacyRequest(`${API_URL}/stats/${postId}/0/${Date.now()}`).then(
    (data) => {
      console.log(timerToHumanReadableString('post-stats'));
      return calculatePostStats(data);
    }
  );
}

function handleGetPostStatsToday(postId) {
  timer('post-stats-today');
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  console.log(
    `${API_URL}/stats/${postId}/${todayStart.getTime()}/${Date.now()}`
  );
  return legacyRequest(
    `${API_URL}/stats/${postId}/${todayStart.getTime()}/${Date.now()}`
  ).then((data) => {
    console.log(timerToHumanReadableString('post-stats-today'));
    return calculatePostStats(data);
  });
}

function handleGetNotifications() {
  timer('notifications');
  return Promise.all([
    legacyRequest(`${API_URL}/_/activity-status`),
    legacyRequest(`${API_URL}/me/activity?limit=50`),
  ]).then(([status, activity]) => {
    console.log(timerToHumanReadableString('notifications'));
    const TYPES = {
      post_added_to_catalog: 'post added to catalog',
      users_email_subscribed: 'email subscribed',
      users_referred_membership: 'referred membership',
      post_recommended: 'fan',
      post_recommended_rollup: 'fan',
      response_created: 'response',
      response_created_rollup: 'response',
      post_recommended_milestone: 'milestone reached',
      users_following_you_rollup: 'follower',
      users_following_you: 'follower',
      quote: 'highlight',
      quote_rollup: 'highlight',
      mention_in_post: 'mention',
      note_replied: 'note',
      post_noted: 'note',
    };
    const count = status.unreadActivityCount;
    return ((activity && activity.value) || [])
      .slice(0, count)
      .reduce((result, item) => {
        const type = TYPES[item.activityType] || 'unknown';
        const count = item.rollupItems ? item.rollupItems.length : 1;
        result[type] = result[type] ? (result[type] += count) : count;
        return result;
      }, {});
  });
}

function calculateTotals(data) {
  const posts = (data && data.value) || [];
  const totals = {
    items: 0,
    views: 0,
    syndicatedViews: 0,
    reads: 0,
    fans: 0,
    claps: 0,
  };
  posts.forEach((article) => {
    totals.items++;
    totals.views += article.views;
    totals.syndicatedViews += article.syndicatedViews;
    totals.reads += article.reads;
    totals.fans += article.upvotes;
    totals.claps += article.claps;
  });
  totals.ratio =
    totals.views === 0 ? 0 : ((totals.reads / totals.views) * 100).toFixed(2);
  totals.clapsPerFan =
    totals.fans === 0 ? 0 : (totals.claps / totals.fans).toFixed(2);
  totals.clapsPerViewsRatio =
    totals.fans === 0 ? 0 : ((totals.claps / totals.views) * 100).toFixed(2);
  totals.fansPerReadsRatio =
    totals.fans === 0 ? 0 : ((totals.fans / totals.reads) * 100).toFixed(2);
  totals.posts = posts;
  return totals;
}

function calculatePostStats(data) {
  const stats = (data && data.value) || [];
  return stats.reduce((result, item) => {
    const date = new Date(item.collectedAt);
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
    result[key] = result[key] || { views: 0, reads: 0, fans: 0, claps: 0 };
    result[key].views += item.views;
    result[key].reads += item.reads;
    result[key].fans += item.upvotes;
    result[key].claps += item.claps;
    return result;
  }, {});
}

function timer(id) {
  if (!timers[id]) {
    timers[id] = self.performance.now();
  } else {
    const result = self.performance.now() - timers[id];
    delete timers[id];
    return result;
  }
}

function timerToHumanReadableString(timerName) {
  return `${timerName}: ${(timer(timerName) || 0).toFixed(2)}ms`;
}
