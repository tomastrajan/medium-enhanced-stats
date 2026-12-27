import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const popupSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'popup', 'popup.js'),
  'utf8'
);

const AVATAR_URL = 'https://cdn-images-1.medium.com/fit/c/64/64/';
const CSV_HEADER =
  'postId;title;slug;firstPublishedAt;readingTime;views;reads;upvotes;claps';
const CSV_PREFIX = 'data:text/csv;charset=utf-8,';

function createClassList() {
  const classes = new Set();
  return {
    add(...names) {
      names.forEach((name) => classes.add(name));
    },
    remove(...names) {
      names.forEach((name) => classes.delete(name));
    },
    contains(name) {
      return classes.has(name);
    },
  };
}

function createElement(tagName, downloads) {
  const listeners = {};
  const attributes = {};
  const element = {
    tagName: String(tagName).toUpperCase(),
    style: {},
    textContent: '',
    innerHTML: '',
    src: '',
    href: '',
    download: '',
    classList: createClassList(),
    setAttribute(name, value) {
      attributes[name] = String(value);
    },
    getAttribute(name) {
      return attributes[name] !== undefined ? attributes[name] : null;
    },
    removeAttribute(name) {
      delete attributes[name];
      if (name === 'src') {
        element.src = '';
      }
    },
    addEventListener(type, listener) {
      (listeners[type] = listeners[type] || []).push(listener);
    },
    dispatchEvent(type) {
      (listeners[type] || []).forEach((listener) =>
        listener({ target: element })
      );
    },
    click() {
      if (element.tagName === 'A') {
        downloads.push({ download: element.download, href: element.href });
      }
      element.dispatchEvent('click');
    },
  };
  return element;
}

function loadPopup(payload) {
  const downloads = [];
  const create = (tagName = 'div') => createElement(tagName, downloads);

  const body = create('body');
  const table = create('table');
  const responsesRow = create('tr');
  const articleCells = Array.from({ length: 8 }, () => create('td'));
  const responseCells = Array.from({ length: 8 }, () => create('td'));
  table.querySelector = (selector) =>
    selector === 'tr.responses' ? responsesRow : null;
  table.querySelectorAll = (selector) => {
    if (selector === '.articles td') {
      return articleCells;
    }
    if (selector === '.responses td') {
      return responseCells;
    }
    return [];
  };

  const userSelector = create('div');
  const selectorOptions = [];
  let selectorHtml = '';
  Object.defineProperty(userSelector, 'innerHTML', {
    get() {
      return selectorHtml;
    },
    set(value) {
      selectorHtml = value;
      selectorOptions.length = 0;
      for (const match of value.matchAll(/data-id="([^"]+)"/g)) {
        const option = create('div');
        option.setAttribute('data-id', match[1]);
        selectorOptions.push(option);
      }
    },
  });

  const elements = {
    body,
    table,
    '.year': create('span'),
    '.version': create('span'),
    '.welcome': create('span'),
    '.user': create('span'),
    '.user-avatar': create('img'),
    '.user-membership': create('svg'),
    '.user-followers': create('span'),
    '.user-selector': userSelector,
    '.confetti': create('div'),
    '.milestone-reached-value': create('div'),
    '.milestone-reached-value .value': create('span'),
    '.milestone-reached-value .unit': create('span'),
    '.info .milestone-prev': create('span'),
    '.info .milestone-next': create('span'),
    '.info .milestone-current': create('span'),
    '.info .milestone-progress': create('span'),
    '.info .milestone-diff': create('span'),
    '.chart .progress': create('path'),
    '.chart .reach': create('text'),
    '.chart .milestone': create('text'),
    '.open-stats': create('button'),
    '.open-dashboard': create('button'),
    '.refresh-stats': create('button'),
    '.screenshot-stats': create('button'),
    '.export-stats': create('button'),
    '.error-message .error-detail': create('span'),
    'tr.responses': responsesRow,
  };

  const document = {
    body,
    querySelector(selector) {
      if (!elements[selector]) {
        throw new Error(`Unexpected querySelector: ${selector}`);
      }
      return elements[selector];
    },
    querySelectorAll(selector) {
      if (selector === '.user-selector div') {
        return selectorOptions;
      }
      return [];
    },
    createElement(tagName) {
      return create(tagName);
    },
  };

  const chrome = {
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version: '7.0.1' }),
      sendMessage(message, options, callback) {
        if (message && message.type === 'GET_TOTALS') {
          callback(payload);
        }
      },
    },
    storage: {
      sync: {
        get(keys, callback) {
          callback({});
        },
        set() {},
      },
    },
    tabs: {
      create() {},
    },
  };

  const sandbox = {
    document,
    chrome,
    console: { log() {}, error() {} },
    setTimeout,
    clearTimeout,
    window: { devicePixelRatio: 1 },
    html2canvas: () =>
      Promise.resolve({ getContext: () => ({}), toDataURL: () => '' }),
    confetti() {},
  };
  vm.createContext(sandbox);
  vm.runInContext(popupSource, sandbox, { filename: 'popup.js' });

  function optionByDataId(id) {
    const option = selectorOptions.find(
      (candidate) => candidate.getAttribute('data-id') === id
    );
    assert.ok(option, `Expected selector option with data-id="${id}"`);
    return option;
  }

  return {
    body,
    elements,
    articleCells,
    selectorOptions,
    selectorHtml: () => userSelector.innerHTML,
    downloads,
    optionByDataId,
    clickExport() {
      elements['.export-stats'].click();
    },
    lastDownload() {
      assert.ok(downloads.length > 0, 'Expected a download to be triggered');
      return downloads[downloads.length - 1];
    },
  };
}

function waitForAccountSwitch() {
  return new Promise((resolve) => setTimeout(resolve, 10));
}

function decodeCsv(download) {
  assert.ok(
    download.href.startsWith(CSV_PREFIX),
    `Expected CSV data URI, got ${download.href}`
  );
  return decodeURIComponent(download.href.slice(CSV_PREFIX.length));
}

function assertCsv(csv, expectedRows, unexpectedPostIds = []) {
  assert.ok(csv.startsWith(`\uFEFF${CSV_HEADER}\n`));
  for (const row of expectedRows) {
    assert.ok(csv.includes(row), `Expected CSV to include row: ${row}`);
  }
  for (const postId of unexpectedPostIds) {
    assert.ok(
      !csv.includes(`${postId};`),
      `Expected CSV not to include postId: ${postId}`
    );
  }
}

function makeArticle({
  postId,
  title,
  slug,
  firstPublishedAt = 1000,
  readingTime = 2,
  views = 10,
  reads = 5,
  upvotes = 1,
  claps = 2,
}) {
  return {
    postId,
    title,
    slug,
    firstPublishedAt,
    readingTime,
    views,
    reads,
    upvotes,
    claps,
  };
}

function csvRow(article) {
  const props = [
    'postId',
    'title',
    'slug',
    'firstPublishedAt',
    'readingTime',
    'views',
    'reads',
    'upvotes',
    'claps',
  ];
  return props.map((prop) => article[prop]).join(';');
}

function totalsFor(articles) {
  return {
    items: articles.length,
    views: articles.reduce((total, article) => total + article.views, 0),
    reads: articles.reduce((total, article) => total + article.reads, 0),
    fans: articles.reduce((total, article) => total + article.upvotes, 0),
    claps: articles.reduce((total, article) => total + article.claps, 0),
    syndicatedViews: 0,
    ratio: '0.00',
    clapsPerFan: '0.00',
    clapsPerViewsRatio: '0.00',
    fansPerReadsRatio: '0.00',
    posts: articles,
  };
}

function makeAccount({
  id,
  name,
  slug,
  avatar = '',
  followers = 0,
  isMember = false,
  articles = [],
  responses = [],
  statsError,
}) {
  const account = {
    id,
    name,
    slug,
    avatar,
    followers,
    isMember,
    totals: {
      articles: totalsFor(articles),
      responses: totalsFor(responses),
    },
    export: {
      articles,
      responses,
    },
  };
  if (statsError) {
    account.statsError = statsError;
    account.totals = {
      articles: totalsFor([]),
      responses: totalsFor([]),
    };
    account.export = { articles: [], responses: [] };
  }
  return account;
}

const personalArticles = [
  makeArticle({
    postId: 'personal-1',
    title: 'Personal story one',
    slug: 'personal-story-one',
    views: 100,
    reads: 50,
  }),
  makeArticle({
    postId: 'personal-2',
    title: 'Personal story two',
    slug: 'personal-story-two',
    views: 200,
    reads: 100,
  }),
];

const codexArticles = [
  makeArticle({
    postId: 'codex-1',
    title: 'Codex story one',
    slug: 'codex-story-one',
    views: 300,
    reads: 120,
  }),
];

const systemArticles = [
  makeArticle({
    postId: 'system-1',
    title: 'System story one',
    slug: 'system-story-one',
    views: 400,
    reads: 160,
  }),
];

function makePayload({ withSystem = true, withBroken = false } = {}) {
  const collections = [
    makeAccount({
      id: 'col-1',
      name: 'CodeX',
      slug: 'codex',
      articles: codexArticles,
    }),
  ];
  if (withSystem) {
    collections.push(
      makeAccount({
        id: 'col-2',
        name: 'System Weakness',
        slug: 'system-weakness',
        articles: systemArticles,
      })
    );
  }
  if (withBroken) {
    collections.push(
      makeAccount({
        id: 'col-broken',
        name: 'Broken Pub',
        slug: 'broken-pub',
        statsError: 'Publication stats could not be loaded',
      })
    );
  }
  return {
    user: makeAccount({
      id: 'user-1',
      name: 'Ion Utale',
      slug: null,
      avatar: 'avatar.png',
      followers: 205,
      isMember: false,
      articles: personalArticles,
    }),
    collections,
  };
}

test('popup export downloads personal stories with a slugified CSV filename', () => {
  const popup = loadPopup(makePayload());
  popup.clickExport();
  const download = popup.lastDownload();

  assert.equal(download.download, 'medium-enhanced-stats-ion-utale.csv');
  const csv = decodeCsv(download);
  assertCsv(
    csv,
    personalArticles.map(csvRow),
    ['codex-1', 'system-1']
  );
});

test('selecting a publication exports only that publication stories', async () => {
  const popup = loadPopup(makePayload());
  popup.optionByDataId('0').click();
  await waitForAccountSwitch();

  assert.equal(popup.body.classList.contains('loading'), false);
  assert.equal(popup.body.classList.contains('error'), false);
  assert.equal(popup.elements['.user'].textContent, 'CodeX');

  popup.clickExport();
  const download = popup.lastDownload();
  assert.equal(download.download, 'medium-enhanced-stats-codex.csv');
  const csv = decodeCsv(download);
  assertCsv(csv, codexArticles.map(csvRow), ['personal-1', 'personal-2']);
});

test('switching back to the personal account recovers from a failed publication', async () => {
  const popup = loadPopup(makePayload({ withBroken: true }));

  popup.optionByDataId('0').click();
  await waitForAccountSwitch();
  popup.clickExport();
  assert.equal(
    popup.lastDownload().download,
    'medium-enhanced-stats-codex.csv'
  );

  popup.optionByDataId('2').click();
  assert.equal(popup.body.classList.contains('error'), true);
  assert.equal(popup.body.classList.contains('loading'), false);
  assert.equal(
    popup.elements['.error-message .error-detail'].textContent,
    'Publication stats could not be loaded'
  );
  assert.equal(popup.elements['.user'].textContent, 'CodeX');

  popup.optionByDataId('user').click();
  assert.equal(popup.body.classList.contains('error'), false);
  await waitForAccountSwitch();
  assert.equal(popup.body.classList.contains('error'), false);
  assert.equal(popup.body.classList.contains('loading'), false);
  assert.equal(popup.elements['.user'].textContent, 'Ion Utale');

  popup.clickExport();
  const download = popup.lastDownload();
  assert.equal(download.download, 'medium-enhanced-stats-ion-utale.csv');
  const csv = decodeCsv(download);
  assertCsv(
    csv,
    personalArticles.map(csvRow),
    ['codex-1', 'system-1']
  );
});

test('publication names with spaces slugify to hyphenated CSV filenames', async () => {
  const popup = loadPopup(makePayload());
  popup.optionByDataId('1').click();
  await waitForAccountSwitch();

  popup.clickExport();
  const download = popup.lastDownload();
  assert.equal(
    download.download,
    'medium-enhanced-stats-system-weakness.csv'
  );
  const csv = decodeCsv(download);
  assertCsv(csv, systemArticles.map(csvRow), [
    'personal-1',
    'personal-2',
    'codex-1',
  ]);
  assert.ok(
    popup.selectorHtml().includes(`src="${AVATAR_URL}avatar.png"`),
    'Personal avatar should still render an image'
  );
  assert.ok(
    !popup.selectorHtml().includes(`src="${AVATAR_URL}"`),
    'Empty publication avatars should not request a broken avatar URL'
  );
});
