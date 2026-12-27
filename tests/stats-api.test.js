import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPostDailyStats, fetchPostHourlyStats, fetchViewer, fetchAllStories } from '../src/shared/stats-api.js';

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
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { viewer: { id: 'u1', username: 'ion-utale', name: 'Ion', imageId: 'a.png', mediumMemberAt: 0, socialStats: { followerCount: 205 } } } }) });
  assert.deepEqual(await fetchViewer(), { id: 'u1', username: 'ion-utale', name: 'Ion', imageId: 'a.png', mediumMemberAt: 0, followers: 205 });
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { viewer: null } }) });
  assert.equal(await fetchViewer(), null);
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

test('fetchPostHourlyStats sends postId/startAt/endAt and returns hourly buckets', async () => {
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url, body: JSON.parse(options.body) };
    return { ok: true, json: async () => ({ data: { post: { hourlyStats: [{ collectedAt: 3600000, views: 3, internalReferrerViews: 1 }] } } }) };
  };
  const buckets = await fetchPostHourlyStats('a1', 0, 7200000);
  assert.equal(captured.url, 'https://medium.com/_/graphql');
  assert.deepEqual(captured.body.variables, { postId: 'a1', startAt: 0, endAt: 7200000 });
  assert.match(captured.body.query, /PostHourlyStats/);
  assert.match(captured.body.query, /hourlyStats\(startAt: \$startAt, endAt: \$endAt\)/);
  assert.deepEqual(buckets, [{ collectedAt: 3600000, views: 3, internalReferrerViews: 1 }]);

  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { post: null } }) });
  assert.deepEqual(await fetchPostHourlyStats('a1', 0, 100), []);
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: { post: {} } }) });
  assert.deepEqual(await fetchPostHourlyStats('a1', 0, 100), []);
});
