import test from 'node:test';
import assert from 'node:assert/strict';
import { graphqlRequest, legacyRequest } from '../src/shared/medium-api.js';

test('graphqlRequest returns data and rejects GraphQL errors', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ data: { viewer: { id: 'u1' } } }),
  });
  assert.deepEqual(await graphqlRequest('query V { viewer { id } }'), { viewer: { id: 'u1' } });

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ errors: [{ message: 'boom' }] }),
  });
  await assert.rejects(() => graphqlRequest('query V { viewer { id } }'), /boom/);
});

test('legacyRequest parses prefixed payload and rejects HTML', async () => {
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => '])}while(1);</x>{"success":true,"payload":{"ok":1}}',
  });
  assert.deepEqual(await legacyRequest('https://medium.com/_/activity-status'), { ok: 1 });

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => '<!DOCTYPE html><html></html>',
  });
  await assert.rejects(() => legacyRequest('https://medium.com/me/stats'), /Unexpected response from Medium/);
});
