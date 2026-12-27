import test from 'node:test';
import assert from 'node:assert/strict';

let importCounter = 0;

async function withSilencedConsole(fn) {
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

async function loadBackground(fetchImpl) {
  let onMessage;
  globalThis.fetch = fetchImpl;
  globalThis.self = { performance: globalThis.performance };
  globalThis.chrome = {
    runtime: {
      onMessage: { addListener: (fn) => { onMessage = fn; } },
      onInstalled: { addListener: () => {} },
      setUninstallURL: () => {},
    },
  };
  await withSilencedConsole(() =>
    import(`../src/background.js?test=${++importCounter}`)
  );
  return {
    sendMessage: (message) =>
      withSilencedConsole(
        () =>
          new Promise((resolve) => {
            onMessage(message, {}, resolve);
          })
      ),
  };
}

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

  const background = await loadBackground(fetchImpl);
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

test('GET_TOTALS reports an error when Medium has no logged-in viewer', async () => {
  const background = await loadBackground(() =>
    jsonResponse({ data: { viewer: null } })
  );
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
  const background = await loadBackground(failingFetch);
  const response = await background.sendMessage({ type: 'GET_TOTALS' });
  assert.match(response.error, /status 500/);
});

test('GET_TOTALS reports GraphQL validation errors instead of hanging', async () => {
  const background = await loadBackground(() =>
    jsonResponse({ errors: [{ message: 'Cannot query field "foo"' }] })
  );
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
  const background = await loadBackground(fetchImpl);
  const response = await background.sendMessage({ type: 'GET_NOTIFICATIONS' });
  assert.deepEqual(plain(response), { response: 1, fan: 1 });
  assert.equal(urls.length, 2);
  assert.ok(urls.every((call) => call.options.credentials === 'include'));
});

test('legacy requests reject HTML pages (e.g. removed /me/stats endpoint)', async () => {
  const background = await loadBackground(() =>
    textResponse('<!DOCTYPE html><html></html>')
  );
  const response = await background.sendMessage({ type: 'GET_NOTIFICATIONS' });
  assert.match(response.error, /Unexpected response from Medium/);
});
