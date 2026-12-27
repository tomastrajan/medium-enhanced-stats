import { graphqlRequest } from './medium-api.js';

const POSTS_PAGE_SIZE = 50;
const MAX_POSTS_PAGES = 100;

export const VIEWER_QUERY = `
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
      adminCollections {
        id
        name
        slug
        avatar {
          id
        }
      }
    }
  }
`;

export const STORY_STATS_QUERY = `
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

export const PUBLICATION_STORY_STATS_QUERY = `
  query PublicationStoryStats($publicationId: String!, $first: Int!, $after: String!) {
    publication(id: $publicationId) {
      id
      publicationPostsConnection(
        first: $first
        after: $after
        orderBy: { publishedAt: DESC }
        filter: { published: true, includeUnlisted: true }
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

export const POST_DAILY_STATS_QUERY = `
  query DailyStats($postStatsDailyBundleInput: PostStatsDailyBundleInput!) {
    postStatsDailyBundle(postStatsDailyBundleInput: $postStatsDailyBundleInput) {
      buckets {
        dayStartsAt
        membershipType
        readersThatViewedCount
        readersThatReadCount
        readersThatClappedCount
        readersThatRepliedCount
        readersThatHighlightedCount
        readersThatInitiallyFollowedAuthorFromThisPostCount
        readersThatRepostedCount
      }
    }
  }
`;

export function fetchViewer() {
  return graphqlRequest(VIEWER_QUERY).then(({ viewer }) => {
    if (!viewer) {
      return null;
    }
    const adminCollections = Array.isArray(viewer.adminCollections)
      ? viewer.adminCollections
      : [];
    return {
      id: viewer.id,
      username: viewer.username,
      name: viewer.name,
      imageId: viewer.imageId,
      mediumMemberAt: viewer.mediumMemberAt,
      followers:
        (viewer.socialStats && viewer.socialStats.followerCount) || 0,
      collections: adminCollections
        .filter((collection) => Boolean(collection))
        .map((collection) => ({
          id: collection.id,
          name: collection.name,
          slug: collection.slug,
          avatar: (collection.avatar && collection.avatar.id) || '',
        })),
    };
  });
}

export function fetchAllStories(username, after = '', stories = [], pages = 0) {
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

export function fetchPublicationStories(
  publicationId,
  after = '',
  stories = [],
  pages = 0
) {
  if (pages >= MAX_POSTS_PAGES) {
    return Promise.resolve(stories);
  }
  return graphqlRequest(PUBLICATION_STORY_STATS_QUERY, {
    publicationId,
    first: POSTS_PAGE_SIZE,
    after,
  }).then(({ publication }) => {
    const connection = publication && publication.publicationPostsConnection;
    const edges = (connection && connection.edges) || [];
    const nextStories = stories.concat(edges.map((edge) => edge.node));
    const pageInfo = connection && connection.pageInfo;
    if (pageInfo && pageInfo.hasNextPage) {
      return fetchPublicationStories(
        publicationId,
        pageInfo.endCursor,
        nextStories,
        pages + 1
      );
    }
    return nextStories;
  });
}

export function mapStory(story) {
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

export function fetchPostDailyStats(postId, fromMs, toMs) {
  return graphqlRequest(POST_DAILY_STATS_QUERY, {
    postStatsDailyBundleInput: {
      postId,
      fromDayStartsAt: fromMs,
      toDayStartsAt: toMs,
    },
  }).then((data) => {
    const bundle = data && data.postStatsDailyBundle;
    return (bundle && bundle.buckets) || [];
  });
}
