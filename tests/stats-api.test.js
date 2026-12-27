import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchPostDailyStats,
  fetchViewer,
  fetchAllStories,
  fetchPublicationStories,
} from '../src/shared/stats-api.js';

test('fetchPostDailyStats sends postStatsDailyBundleInput and returns buckets', async () => {
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ data: { postStatsDailyBundle: { buckets: [{ dayStartsAt: 1 }] } } }) };
  };
  const buckets = await fetchPostDailyStats('a1', 100, 200);
  assert.equal(captured.url, 'https://medium.com/_/graphql');
  assert.deepEqual(captured.body.variables, { postStatsDailyBundleInput: { postId: 'a1', fromDayStartsAt: 100, toDayStartsAt: 200 } });
  assert.match(captured.body.query, /postStatsDailyBundle/);
  assert.deepEqual(buckets, [{ dayStartsAt: 1 }]);
});

test('fetchViewer maps followers and returns null when logged out', async () => {
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ data: { viewer: { id: 'u1', username: 'ion-utale', name: 'Ion', imageId: 'a.png', mediumMemberAt: 0, socialStats: { followerCount: 205 } } } }) };
  };
  assert.deepEqual(await fetchViewer(), { id: 'u1', username: 'ion-utale', name: 'Ion', imageId: 'a.png', mediumMemberAt: 0, followers: 205, collections: [] });
  assert.match(captured.body.query, /adminCollections\s*{\s*id\s+name\s+slug\s+avatar\s*{\s*id\s*}\s*}/);
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { viewer: null } }) });
  assert.equal(await fetchViewer(), null);
});

test('fetchViewer maps adminCollections with avatar ids and defaults', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      data: {
        viewer: {
          id: 'u1',
          username: 'ion-utale',
          name: 'Ion',
          imageId: 'a.png',
          mediumMemberAt: 0,
          socialStats: { followerCount: 205 },
          adminCollections: [
            { id: 'col-1', name: 'CodeX', slug: 'codex', avatar: { id: 'col-avatar.png' } },
            { id: 'col-2', name: 'System Weakness', slug: 'system-weakness', avatar: null },
            null,
          ],
        },
      },
    }),
  });
  assert.deepEqual(await fetchViewer(), {
    id: 'u1',
    username: 'ion-utale',
    name: 'Ion',
    imageId: 'a.png',
    mediumMemberAt: 0,
    followers: 205,
    collections: [
      { id: 'col-1', name: 'CodeX', slug: 'codex', avatar: 'col-avatar.png' },
      { id: 'col-2', name: 'System Weakness', slug: 'system-weakness', avatar: '' },
    ],
  });

  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      data: {
        viewer: {
          id: 'u2',
          username: 'other',
          name: 'Other',
          imageId: null,
          mediumMemberAt: 0,
          socialStats: null,
          adminCollections: null,
        },
      },
    }),
  });
  const viewer = await fetchViewer();
  assert.deepEqual(viewer.collections, []);
  assert.equal(viewer.followers, 0);
});

test('fetchAllStories follows pageInfo cursors', async () => {
  const bodies = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body); bodies.push(body.variables);
    const second = body.variables.after === 'c1';
    return { ok: true, json: async () => ({ data: { user: { postsConnection: {
      edges: [{ node: { id: second ? 'p2' : 'p1' } }],
      pageInfo: { hasNextPage: !second, endCursor: second ? null : 'c1' },
    } } } }) };
  };
  const nodes = await fetchAllStories('ion-utale');
  assert.deepEqual(nodes.map((n) => n.id), ['p1', 'p2']);
  assert.deepEqual(bodies, [
    { username: 'ion-utale', first: 50, after: '' },
    { username: 'ion-utale', first: 50, after: 'c1' },
  ]);
});

test('fetchPublicationStories sends publicationId and follows pagination', async () => {
  const bodies = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    bodies.push({ url, query: body.query, variables: body.variables });
    const secondPage = body.variables.after === 'pub-c1';
    return {
      ok: true,
      json: async () => ({
        data: {
          publication: {
            id: 'col-1',
            publicationPostsConnection: {
              edges: [
                {
                  node: {
                    id: secondPage ? 'p2' : 'p1',
                    totalStats: { presentations: 1, views: 2, reads: 3 },
                  },
                },
              ],
              pageInfo: {
                hasNextPage: !secondPage,
                endCursor: secondPage ? null : 'pub-c1',
              },
            },
          },
        },
      }),
    };
  };

  const stories = await fetchPublicationStories('col-1');

  assert.deepEqual(stories.map((story) => story.id), ['p1', 'p2']);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0].url, 'https://medium.com/_/graphql');
  assert.deepEqual(bodies[0].variables, {
    publicationId: 'col-1',
    first: 50,
    after: '',
  });
  assert.match(bodies[0].query, /PublicationStoryStats/);
  assert.match(bodies[0].query, /publication\(id: \$publicationId\)/);
  assert.match(bodies[0].query, /publicationPostsConnection\(/);
  assert.match(bodies[0].query, /filter:\s*{\s*published:\s*true,\s*includeUnlisted:\s*true\s*}/);
  assert.match(bodies[0].query, /totalStats\s*{\s*presentations\s+views\s+reads\s*}/);
  assert.deepEqual(bodies[1].variables, {
    publicationId: 'col-1',
    first: 50,
    after: 'pub-c1',
  });
});

test('fetchPublicationStories handles a missing publication or connection', async () => {
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { publication: null } }) });
  assert.deepEqual(await fetchPublicationStories('missing'), []);

  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { publication: { id: 'missing' } } }) });
  assert.deepEqual(await fetchPublicationStories('missing'), []);

  const existing = [{ id: 'existing' }];
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { publication: null } }) });
  assert.deepEqual(
    await fetchPublicationStories('missing', 'cursor', existing),
    existing
  );
});
