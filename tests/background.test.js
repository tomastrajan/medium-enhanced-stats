import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBackground } from './helpers/load-background.js';

function jsonResponse(payload) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(payload),
    text: () => Promise.resolve(JSON.stringify(payload)),
  });
}

function textResponse(text) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(JSON.parse(text)),
    text: () => Promise.resolve(text),
  });
}

// Objects created inside the vm context have a different prototype, so
// normalize them before using deep equality assertions.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function story(overrides) {
  return {
    id: 'post-id',
    title: 'Story title',
    uniqueSlug: 'story-slug',
    mediumUrl: 'https://medium.com/story',
    firstPublishedAt: 1000,
    readingTime: 1.5,
    clapCount: 0,
    voterCount: 0,
    responsesCount: 0,
    totalStats: { presentations: 0, views: 0, reads: 0 },
    collection: null,
    ...overrides,
  };
}

test('GET_TOTALS fetches viewer + paginated stories via GraphQL and computes totals', async () => {
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return jsonResponse({
        data: {
          viewer: {
            id: 'user-1',
            username: 'ion-utale',
            name: 'Ion Utale',
            imageId: 'avatar.png',
            mediumMemberAt: 0,
            socialStats: { followerCount: 205 },
          },
        },
      });
    }
    if (body.query.includes('StoryStats')) {
      assert.equal(body.variables.username, 'ion-utale');
      if (!body.variables.after) {
        return jsonResponse({
          data: {
            user: {
              id: 'user-1',
              postsConnection: {
                edges: [
                  {
                    node: story({
                      id: 'post-1',
                      title: 'First story',
                      uniqueSlug: 'first-story',
                      clapCount: 51,
                      voterCount: 2,
                      responsesCount: 1,
                      totalStats: {
                        presentations: 100,
                        views: 1000,
                        reads: 200,
                      },
                      collection: {
                        id: 'collection-1',
                        name: 'CodeX',
                        slug: 'codex',
                        domain: null,
                      },
                    }),
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
              },
            },
          },
        });
      }
      assert.equal(body.variables.after, 'cursor-1');
      return jsonResponse({
        data: {
          user: {
            id: 'user-1',
            postsConnection: {
              edges: [
                {
                  node: story({
                    id: 'post-2',
                    title: 'Second story',
                    uniqueSlug: 'second-story',
                    clapCount: 4,
                    voterCount: 1,
                    totalStats: {
                      presentations: 10,
                      views: 500,
                      reads: 50,
                    },
                  }),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };

  const background = await loadBackground({ fetchImpl });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });

  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.url, 'https://medium.com/_/graphql');
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.credentials, 'include');
  }

  assert.equal(response.error, undefined);
  assert.deepEqual(plain(response.collections), []);
  assert.equal(response.user.id, 'user-1');
  assert.equal(response.user.username, 'ion-utale');
  assert.equal(response.user.name, 'Ion Utale');
  assert.equal(response.user.avatar, 'avatar.png');
  assert.equal(response.user.followers, 205);
  assert.equal(response.user.isMember, false);

  const { articles, responses } = response.user.totals;
  assert.equal(articles.items, 2);
  assert.equal(articles.views, 1500);
  assert.equal(articles.reads, 250);
  assert.equal(articles.fans, 3);
  assert.equal(articles.claps, 55);
  assert.equal(articles.ratio, '16.67');
  assert.equal(articles.clapsPerFan, '18.33');
  assert.equal(responses.items, 0);
  assert.equal(responses.views, 0);

  assert.equal(response.user.export.articles.length, 2);
  assert.deepEqual(
    plain(
      response.user.export.articles.map((post) => ({
        postId: post.postId,
        title: post.title,
        slug: post.slug,
        views: post.views,
        reads: post.reads,
        upvotes: post.upvotes,
        claps: post.claps,
        presentations: post.presentations,
      }))
    ),
    [
      {
        postId: 'post-1',
        title: 'First story',
        slug: 'first-story',
        views: 1000,
        reads: 200,
        upvotes: 2,
        claps: 51,
        presentations: 100,
      },
      {
        postId: 'post-2',
        title: 'Second story',
        slug: 'second-story',
        views: 500,
        reads: 50,
        upvotes: 1,
        claps: 4,
        presentations: 10,
      },
    ]
  );
  assert.deepEqual(plain(response.user.export.responses), []);
});

test('GET_TOTALS fetches and maps stats for adminCollections publications', async () => {
  const calls = [];
  const fetchImpl = (url, options) => {
    calls.push({ url, options });
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return jsonResponse({
        data: {
          viewer: {
            id: 'user-1',
            username: 'ion-utale',
            name: 'Ion Utale',
            imageId: 'avatar.png',
            mediumMemberAt: 0,
            socialStats: { followerCount: 205 },
            adminCollections: [
              {
                id: 'col-1',
                name: 'CodeX',
                slug: 'codex',
                avatar: { id: 'col-avatar.png' },
              },
              {
                id: 'col-2',
                name: 'System Weakness',
                slug: 'system-weakness',
                avatar: null,
              },
            ],
          },
        },
      });
    }
    if (body.query.includes('PublicationStoryStats')) {
      assert.match(body.query, /publicationPostsConnection/);
      if (body.variables.publicationId === 'col-1') {
        if (!body.variables.after) {
          return jsonResponse({
            data: {
              publication: {
                id: 'col-1',
                publicationPostsConnection: {
                  edges: [
                    {
                      node: story({
                        id: 'pub-1-post-1',
                        title: 'Publication one',
                        uniqueSlug: 'publication-one',
                        clapCount: 10,
                        voterCount: 2,
                        responsesCount: 1,
                        totalStats: {
                          presentations: 100,
                          views: 400,
                          reads: 80,
                        },
                        collection: {
                          id: 'col-1',
                          name: 'CodeX',
                          slug: 'codex',
                          domain: null,
                        },
                      }),
                    },
                  ],
                  pageInfo: { hasNextPage: true, endCursor: 'pub-cursor-1' },
                },
              },
            },
          });
        }
        assert.equal(body.variables.after, 'pub-cursor-1');
        return jsonResponse({
          data: {
            publication: {
              id: 'col-1',
              publicationPostsConnection: {
                edges: [
                  {
                    node: story({
                      id: 'pub-1-post-2',
                      title: 'Publication two',
                      uniqueSlug: 'publication-two',
                      clapCount: 5,
                      voterCount: 1,
                      totalStats: {
                        presentations: 50,
                        views: 600,
                        reads: 120,
                      },
                    }),
                  },
                ],
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        });
      }
      assert.equal(body.variables.publicationId, 'col-2');
      assert.equal(body.variables.after, '');
      return jsonResponse({
        data: {
          publication: {
            id: 'col-2',
            publicationPostsConnection: {
              edges: [
                {
                  node: story({
                    id: 'pub-2-post-1',
                    title: 'System story',
                    uniqueSlug: 'system-story',
                    clapCount: 4,
                    voterCount: 2,
                    totalStats: {
                      presentations: 60,
                      views: 300,
                      reads: 60,
                    },
                  }),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    if (body.query.includes('StoryStats')) {
      assert.equal(body.variables.username, 'ion-utale');
      return jsonResponse({
        data: {
          user: {
            id: 'user-1',
            postsConnection: {
              edges: [
                {
                  node: story({
                    id: 'personal-1',
                    title: 'Personal story',
                    uniqueSlug: 'personal-story',
                    clapCount: 3,
                    voterCount: 1,
                    totalStats: {
                      presentations: 40,
                      views: 200,
                      reads: 40,
                    },
                  }),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };

  const background = await loadBackground({ fetchImpl });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });

  assert.equal(response.error, undefined);
  assert.equal(calls.length, 5);
  const publicationCalls = calls
    .map((call) => JSON.parse(call.options.body))
    .filter((body) => body.query.includes('PublicationStoryStats'));
  assert.deepEqual(
    publicationCalls.map((body) => body.variables),
    [
      { publicationId: 'col-1', first: 50, after: '' },
      { publicationId: 'col-2', first: 50, after: '' },
      { publicationId: 'col-1', first: 50, after: 'pub-cursor-1' },
    ]
  );

  assert.equal(response.user.name, 'Ion Utale');
  assert.equal(response.user.totals.articles.items, 1);
  assert.equal(response.user.totals.articles.views, 200);
  assert.equal(response.user.export.articles.length, 1);
  assert.equal(response.user.export.articles[0].postId, 'personal-1');

  assert.equal(response.collections.length, 2);
  const [codex, systemWeakness] = response.collections;
  assert.deepEqual(
    plain({
      id: codex.id,
      name: codex.name,
      slug: codex.slug,
      avatar: codex.avatar,
      followers: codex.followers,
      isMember: codex.isMember,
    }),
    {
      id: 'col-1',
      name: 'CodeX',
      slug: 'codex',
      avatar: 'col-avatar.png',
      followers: 0,
      isMember: false,
    }
  );
  assert.equal(codex.statsError, undefined);
  assert.equal(codex.totals.articles.items, 2);
  assert.equal(codex.totals.articles.views, 1000);
  assert.equal(codex.totals.articles.reads, 200);
  assert.equal(codex.totals.articles.fans, 3);
  assert.equal(codex.totals.articles.claps, 15);
  assert.equal(codex.totals.articles.syndicatedViews, 0);
  assert.equal(codex.totals.articles.ratio, '20.00');
  assert.equal(codex.totals.articles.clapsPerFan, '5.00');
  assert.equal(codex.totals.articles.clapsPerViewsRatio, '1.50');
  assert.equal(codex.totals.articles.fansPerReadsRatio, '1.50');
  assert.equal(codex.totals.responses.items, 0);
  assert.equal(codex.totals.responses.views, 0);
  assert.equal(codex.totals.responses.reads, 0);
  assert.equal(codex.totals.responses.fans, 0);
  assert.equal(codex.totals.responses.claps, 0);
  assert.deepEqual(
    plain(
      codex.export.articles.map((post) => ({
        postId: post.postId,
        title: post.title,
        slug: post.slug,
        views: post.views,
        reads: post.reads,
        upvotes: post.upvotes,
        claps: post.claps,
        presentations: post.presentations,
      }))
    ),
    [
      {
        postId: 'pub-1-post-1',
        title: 'Publication one',
        slug: 'publication-one',
        views: 400,
        reads: 80,
        upvotes: 2,
        claps: 10,
        presentations: 100,
      },
      {
        postId: 'pub-1-post-2',
        title: 'Publication two',
        slug: 'publication-two',
        views: 600,
        reads: 120,
        upvotes: 1,
        claps: 5,
        presentations: 50,
      },
    ]
  );
  assert.deepEqual(plain(codex.export.responses), []);

  assert.equal(systemWeakness.avatar, '');
  assert.equal(systemWeakness.totals.articles.items, 1);
  assert.equal(systemWeakness.totals.articles.views, 300);
  assert.equal(systemWeakness.export.articles[0].postId, 'pub-2-post-1');
  assert.deepEqual(plain(systemWeakness.export.responses), []);
});

test('GET_TOTALS includes empty publications with zero totals and empty export', async () => {
  const fetchImpl = (url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return jsonResponse({
        data: {
          viewer: {
            id: 'user-1',
            username: 'ion-utale',
            name: 'Ion Utale',
            imageId: 'avatar.png',
            mediumMemberAt: 0,
            socialStats: { followerCount: 205 },
            adminCollections: [
              {
                id: 'col-empty',
                name: 'Empty Pub',
                slug: 'empty-pub',
                avatar: { id: 'empty.png' },
              },
            ],
          },
        },
      });
    }
    if (body.query.includes('PublicationStoryStats')) {
      return jsonResponse({
        data: {
          publication: {
            id: 'col-empty',
            publicationPostsConnection: {
              edges: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    if (body.query.includes('StoryStats')) {
      return jsonResponse({
        data: {
          user: {
            id: 'user-1',
            postsConnection: {
              edges: [],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };

  const background = await loadBackground({ fetchImpl });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });

  assert.equal(response.error, undefined);
  assert.equal(response.collections.length, 1);
  const [collection] = response.collections;
  assert.equal(collection.id, 'col-empty');
  assert.equal(collection.name, 'Empty Pub');
  assert.equal(collection.avatar, 'empty.png');
  assert.equal(collection.statsError, undefined);
  assert.equal(collection.totals.articles.items, 0);
  assert.equal(collection.totals.articles.views, 0);
  assert.equal(collection.totals.articles.reads, 0);
  assert.equal(collection.totals.articles.fans, 0);
  assert.equal(collection.totals.articles.claps, 0);
  assert.equal(collection.totals.articles.ratio, 0);
  assert.equal(collection.totals.articles.clapsPerFan, 0);
  assert.deepEqual(plain(collection.totals.articles.posts), []);
  assert.equal(collection.totals.responses.items, 0);
  assert.deepEqual(plain(collection.export), { articles: [], responses: [] });
});

test('GET_TOTALS keeps other accounts when one publication fails', async () => {
  const fetchImpl = (url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return jsonResponse({
        data: {
          viewer: {
            id: 'user-1',
            username: 'ion-utale',
            name: 'Ion Utale',
            imageId: 'avatar.png',
            mediumMemberAt: 0,
            socialStats: { followerCount: 205 },
            adminCollections: [
              {
                id: 'col-fail',
                name: 'Failing Pub',
                slug: 'failing-pub',
                avatar: null,
              },
              {
                id: 'col-ok',
                name: 'Working Pub',
                slug: 'working-pub',
                avatar: { id: 'ok.png' },
              },
            ],
          },
        },
      });
    }
    if (body.query.includes('PublicationStoryStats')) {
      if (body.variables.publicationId === 'col-fail') {
        return jsonResponse({
          errors: [{ message: 'Publication stats unavailable' }],
        });
      }
      return jsonResponse({
        data: {
          publication: {
            id: 'col-ok',
            publicationPostsConnection: {
              edges: [
                {
                  node: story({
                    id: 'pub-ok-1',
                    title: 'Working story',
                    uniqueSlug: 'working-story',
                    clapCount: 7,
                    voterCount: 2,
                    totalStats: { presentations: 20, views: 250, reads: 50 },
                  }),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    if (body.query.includes('StoryStats')) {
      return jsonResponse({
        data: {
          user: {
            id: 'user-1',
            postsConnection: {
              edges: [
                {
                  node: story({
                    id: 'personal-1',
                    title: 'Personal story',
                    uniqueSlug: 'personal-story',
                    clapCount: 3,
                    voterCount: 1,
                    totalStats: { presentations: 40, views: 200, reads: 40 },
                  }),
                },
              ],
              pageInfo: { hasNextPage: false, endCursor: null },
            },
          },
        },
      });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };

  const background = await loadBackground({ fetchImpl });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });

  assert.equal(response.error, undefined);
  assert.equal(response.user.totals.articles.items, 1);
  assert.equal(response.user.totals.articles.views, 200);
  assert.equal(response.user.export.articles[0].postId, 'personal-1');
  assert.equal(response.collections.length, 2);

  const [failed, working] = response.collections;
  assert.equal(failed.id, 'col-fail');
  assert.equal(failed.name, 'Failing Pub');
  assert.equal(failed.statsError, 'Publication stats unavailable');
  assert.equal(failed.totals.articles.items, 0);
  assert.equal(failed.totals.articles.views, 0);
  assert.equal(failed.totals.responses.items, 0);
  assert.deepEqual(plain(failed.export), { articles: [], responses: [] });

  assert.equal(working.id, 'col-ok');
  assert.equal(working.statsError, undefined);
  assert.equal(working.totals.articles.items, 1);
  assert.equal(working.totals.articles.views, 250);
  assert.equal(working.export.articles[0].postId, 'pub-ok-1');
  assert.deepEqual(plain(working.export.responses), []);
});

test('GET_TOTALS reports an error when Medium has no logged-in viewer', async () => {
  const background = await loadBackground({
    fetchImpl: () => jsonResponse({ data: { viewer: null } }),
  });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });
  assert.match(response.error, /session/i);
});

test('GET_TOTALS reports GraphQL request failures instead of hanging', async () => {
  const failingFetch = () =>
    Promise.resolve({
      ok: false,
      status: 500,
      json: () => Promise.resolve({}),
      text: () => Promise.resolve(''),
    });
  const background = await loadBackground({ fetchImpl: failingFetch });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });
  assert.match(response.error, /status 500/);
});

test('GET_TOTALS reports GraphQL validation errors instead of hanging', async () => {
  const background = await loadBackground({
    fetchImpl: () =>
      jsonResponse({ errors: [{ message: 'Cannot query field "foo"' }] }),
  });
  const response = await background.sendMessage({ type: 'GET_TOTALS' });
  assert.equal(response.error, 'Cannot query field "foo"');
});

test('GET_NOTIFICATIONS still parses the legacy prefixed response', async () => {
  const urls = [];
  const fetchImpl = (url, options) => {
    urls.push({ url, options });
    if (url.endsWith('/_/activity-status')) {
      return textResponse(
        '])}while(1);</x>' +
          JSON.stringify({ success: true, payload: { unreadActivityCount: 2 } })
      );
    }
    if (url.includes('/me/activity?limit=50')) {
      return textResponse(
        '])}while(1);</x>' +
          JSON.stringify({
            success: true,
            payload: {
              value: [
                { activityType: 'response_created' },
                { activityType: 'post_recommended' },
              ],
            },
          })
      );
    }
    throw new Error(`Unexpected url: ${url}`);
  };
  const background = await loadBackground({ fetchImpl });
  const response = await background.sendMessage({ type: 'GET_NOTIFICATIONS' });
  assert.deepEqual(plain(response), { response: 1, fan: 1 });
  assert.equal(urls.length, 2);
  assert.ok(urls.every((call) => call.options.credentials === 'include'));
});

test('legacy requests reject HTML pages (e.g. removed /me/stats endpoint)', async () => {
  const background = await loadBackground({
    fetchImpl: () => textResponse('<!DOCTYPE html><html></html>'),
  });
  const response = await background.sendMessage({ type: 'GET_NOTIFICATIONS' });
  assert.match(response.error, /Unexpected response from Medium/);
});
