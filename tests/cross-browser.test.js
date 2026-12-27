import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBackground } from './helpers/load-background.js';

const json = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });

function totalsFetch() {
  return async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.query.includes('ViewerStats')) {
      return json({
        viewer: {
          id: 'user-1',
          username: 'user-1',
          name: 'Test User',
          imageId: 'avatar.png',
          mediumMemberAt: 0,
          socialStats: { followerCount: 3 },
        },
      });
    }
    if (body.query.includes('StoryStats')) {
      return json({
        user: {
          postsConnection: {
            edges: [
              {
                node: {
                  id: 'p1',
                  title: 'Story 1',
                  uniqueSlug: 'story-1',
                  mediumUrl: 'https://medium.com/story-1',
                  firstPublishedAt: 1000,
                  readingTime: 1,
                  clapCount: 2,
                  voterCount: 1,
                  responsesCount: 0,
                  totalStats: { presentations: 5, views: 10, reads: 4 },
                  collection: null,
                },
              },
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      });
    }
    throw new Error(`Unexpected query: ${body.query}`);
  };
}

test('background loads and serves messages when chrome.alarms is absent', async () => {
  const bg = await loadBackground({ fetchImpl: totalsFetch(), alarms: false });

  assert.equal(bg.listeners.onAlarm, undefined);
  assert.equal(typeof bg.listeners.onInstalled, 'function');
  assert.equal(typeof bg.listeners.onStartup, 'function');

  assert.doesNotThrow(() =>
    bg.listeners.onInstalled({ reason: 'browser_update' })
  );
  assert.doesNotThrow(() => bg.listeners.onStartup());
  assert.equal(bg.alarmCalls.length, 0);

  const response = await bg.sendMessage({ type: 'GET_TOTALS' });
  assert.equal(response.error, undefined);
  assert.equal(response.user.id, 'user-1');
  assert.equal(response.user.totals.articles.items, 1);
  assert.equal(response.user.totals.articles.views, 10);
  assert.equal(response.user.totals.articles.reads, 4);
});

test('background sync status works when chrome.alarms is absent', async () => {
  const bg = await loadBackground({ fetchImpl: totalsFetch(), alarms: false });
  const status = await bg.sendMessage({ type: 'GET_SYNC_STATUS' });
  assert.equal(status.running, false);
  assert.equal(status.interrupted, false);
});
