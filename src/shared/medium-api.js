export const API_URL = 'https://medium.com';
export const GRAPHQL_URL = 'https://medium.com/_/graphql';
export const REQUEST_TIMEOUT_MS = 30000;

export function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal }).finally(() =>
    clearTimeout(timeout)
  );
}

export function legacyRequest(url) {
  return fetchWithTimeout(url, {
    credentials: 'include',
    headers: {
      accept: 'application/json',
    },
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Medium request failed with status ${res.status}`);
      }
      return res.text();
    })
    .then((text) => {
      if (!text.startsWith('])}while(1);</x>')) {
        throw new Error('Unexpected response from Medium');
      }
      return JSON.parse(text.slice(16)).payload;
    });
}

export function graphqlRequest(query, variables = {}) {
  return fetchWithTimeout(GRAPHQL_URL, {
    method: 'POST',
    credentials: 'include',
    headers: {
      Accept: 'application/graphql-response+json,application/json;q=0.9',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(
          `Medium GraphQL request failed with status ${res.status}`
        );
      }
      return res.json();
    })
    .then((payload) => {
      if (payload && payload.errors && payload.errors.length) {
        throw new Error(
          payload.errors[0].message || 'Medium GraphQL request failed'
        );
      }
      return (payload && payload.data) || {};
    });
}
