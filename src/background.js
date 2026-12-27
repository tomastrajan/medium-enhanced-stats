import {
  API_URL,
  graphqlRequest,
  legacyRequest,
} from './shared/medium-api.js';

const POSTS_PAGE_SIZE = 50;
const MAX_POSTS_PAGES = 100;
const timers = {};

const VIEWER_QUERY = `
  query ViewerStats {
    viewer {
      id
      username
      name
      imageId
      mediumMemberAt
      socialStats {
        followerCount
      }
    }
  }
`;

const STORY_STATS_QUERY = `
  query StoryStats($username: ID!, $first: Int!, $after: String!) {
    user(username: $username) {
      id
      postsConnection(
        first: $first
        after: $after
        orderBy: { publishedAt: DESC }
        filter: { published: true }
      ) {
        edges {
          node {
            id
            title
            uniqueSlug
            mediumUrl
            firstPublishedAt
            readingTime
            clapCount
            voterCount
            responsesCount
            totalStats {
              presentations
              views
              reads
            }
            collection {
              id
              name
              slug
              domain
            }
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  }
`;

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

chrome.runtime.onInstalled.addListener((details) => {
  if (['install', 'update'].includes(details.reason)) {
    const feedbackFormId =
      '1FAIpQLSdItN10f-8zD6amnFu-WfjTB8rq_ACeHW3r-WRse0N620-UNQ';
    const feedbackFormUrl = `https://docs.google.com/forms/d/e/${feedbackFormId}/viewform`;
    if (chrome.runtime.setUninstallURL) {
      chrome.runtime.setUninstallURL(feedbackFormUrl);
    }
  }
});

function handleGetTotals() {
  timer('user');
  return graphqlRequest(VIEWER_QUERY).then(({ viewer }) => {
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
        followers:
          (viewer.socialStats && viewer.socialStats.followerCount) || 0,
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
      return { user, collections: [] };
    });
  });
}

function fetchAllStories(username, after = '', stories = [], pages = 0) {
  if (pages >= MAX_POSTS_PAGES) {
    return Promise.resolve(stories);
  }
  return graphqlRequest(STORY_STATS_QUERY, {
    username,
    first: POSTS_PAGE_SIZE,
    after,
  }).then(({ user }) => {
    const connection = user && user.postsConnection;
    const edges = (connection && connection.edges) || [];
    const nextStories = stories.concat(edges.map((edge) => edge.node));
    const pageInfo = connection && connection.pageInfo;
    if (pageInfo && pageInfo.hasNextPage) {
      return fetchAllStories(
        username,
        pageInfo.endCursor,
        nextStories,
        pages + 1
      );
    }
    return nextStories;
  });
}

function mapStory(story) {
  const stats = story.totalStats || {};
  return {
    postId: story.id,
    title: story.title,
    slug: story.uniqueSlug,
    mediumUrl: story.mediumUrl,
    firstPublishedAt: story.firstPublishedAt,
    readingTime: story.readingTime,
    views: stats.views || 0,
    reads: stats.reads || 0,
    presentations: stats.presentations || 0,
    syndicatedViews: 0,
    upvotes: story.voterCount || 0,
    claps: story.clapCount || 0,
    responsesCount: story.responsesCount || 0,
    collection: story.collection || null,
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
