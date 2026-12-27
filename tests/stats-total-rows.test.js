const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const statsSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'stats', 'stats-total.js'),
  'utf8'
);

const sampleData = {
  posts: [
    {
      postId: 'p1',
      title: 'Post 1',
      firstPublishedAt: 1797811200000,
      views: 100,
      reads: 10,
      upvotes: 2,
      claps: 20,
    },
  ],
};

const todayStats = {
  '2026-12-21': { views: 5, reads: 2, fans: 1, claps: 3 },
};

function makeObservable() {
  const observable = {
    subscribe() {
      return { unsubscribe() {} };
    },
    pipe() {
      return observable;
    },
  };
  return observable;
}

function makeRxjs() {
  const operator = () => (source) => source;
  class BehaviorSubject {
    constructor(value) {
      this.value = value;
    }
    asObservable() {
      return makeObservable();
    }
    next() {}
    subscribe() {
      return { unsubscribe() {} };
    }
  }
  class Subject {
    constructor() {}
    asObservable() {
      return makeObservable();
    }
    next() {}
    subscribe() {
      return { unsubscribe() {} };
    }
  }
  return {
    from: () => makeObservable(),
    fromEvent: () => makeObservable(),
    merge: () => makeObservable(),
    combineLatest: () => makeObservable(),
    timer: () => makeObservable(),
    BehaviorSubject,
    Subject,
    operators: {
      tap: operator,
      map: operator,
      mapTo: operator,
      exhaustMap: operator,
      filter: operator,
      debounceTime: operator,
      delay: operator,
    },
  };
}

function makeEl(props = {}) {
  const el = {
    innerHTML: '',
    title: '',
    className: '',
    textContent: '',
    style: {},
    children: [],
    attributes: {},
    listeners: {},
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    addEventListener(type, fn) {
      this.listeners[type] = fn;
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
    ...props,
  };
  return el;
}

function createSandbox({
  querySelector = () => null,
  querySelectorAll = () => [],
  todayPostStats = todayStats,
} = {}) {
  const sentMessages = [];
  const sandbox = {
    rxjs: makeRxjs(),
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    document: {
      querySelector: (selector) => querySelector(selector),
      querySelectorAll: (selector) => querySelectorAll(selector),
      createElement: (tag) => makeEl({ tagName: String(tag).toUpperCase() }),
    },
    window: {
      location: { pathname: '/me/stats' },
      addEventListener() {},
      pageYOffset: 0,
    },
    chrome: {
      runtime: {
        sendMessage(message, options, callback) {
          sentMessages.push(message);
          if (typeof callback === 'function') {
            callback(todayPostStats);
          }
        },
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(statsSource, sandbox, { filename: 'stats-total.js' });
  return { sandbox, sentMessages };
}

test('updateTableRows does not throw when legacy header and table rows are missing', () => {
  const { sandbox } = createSandbox();
  assert.doesNotThrow(() => sandbox.updateTableRows(sampleData));
});

test('updateTableRows updates existing header and tolerates partial rows', () => {
  const fansHeadCell = makeEl();
  const tableHeadRow = makeEl({
    querySelector: () => null,
  });
  const row = makeEl({
    getAttribute: (name) => (name === 'data-action-value' ? 'p1' : null),
    querySelector: () => null,
  });

  const { sandbox, sentMessages } = createSandbox({
    querySelector: (selector) => {
      if (selector === 'table thead th:nth-child(5) button') {
        return fansHeadCell;
      }
      if (selector === 'table thead tr') {
        return tableHeadRow;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === 'table tbody tr') {
        return [row];
      }
      return [];
    },
  });

  assert.doesNotThrow(() => sandbox.updateTableRows(sampleData));
  assert.equal(
    fansHeadCell.innerHTML,
    'Fans <span class="claps">Claps</span>'
  );
  assert.equal(fansHeadCell.title, 'Fans, Claps and Claps per Fan');
  assert.ok(
    sentMessages.some((m) => m.type === 'GET_POST_STATS_TODAY'),
    'row should still be processed'
  );
});

test('updateTableRows handles missing tfoot today cell without unhandled rejection', async () => {
  const headerButton = makeEl();
  const tableHeadRow = makeEl();
  const todayCell = makeEl();
  const claps = makeEl();
  const fansCell = makeEl({ querySelector: () => claps });
  const articleTitle = makeEl();
  const actions = makeEl({ children: [{}, {}, {}, {}, {}] });
  const postTitleCell = makeEl({
    querySelector: (selector) =>
      selector === '.sortableTable-text' ? actions : null,
  });
  const row = makeEl({
    getAttribute: (name) => (name === 'data-action-value' ? 'p1' : null),
    querySelector: (selector) => {
      if (selector === 'td:nth-child(5) .sortableTable-number') {
        return fansCell;
      }
      if (selector === '.sortableTable-title') {
        return articleTitle;
      }
      if (selector === '.today') {
        return todayCell;
      }
      if (selector === 'td:first-child') {
        return postTitleCell;
      }
      return null;
    },
  });

  const { sandbox } = createSandbox({
    querySelector: (selector) => {
      if (selector === 'table thead th:nth-child(5) button') {
        return headerButton;
      }
      if (selector === 'table thead tr') {
        return tableHeadRow;
      }
      if (selector === 'table tfoot tr .today') {
        return null;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === 'table tbody tr') {
        return [row];
      }
      return [];
    },
  });

  const unhandled = [];
  const onUnhandled = (reason) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  try {
    sandbox.updateTableRows(sampleData);
    await new Promise((resolve) => setTimeout(resolve, 10));
  } finally {
    process.removeListener('unhandledRejection', onUnhandled);
  }

  assert.deepEqual(unhandled, []);
  assert.match(todayCell.innerHTML, /5/);
  assert.match(todayCell.innerHTML, /2/);
});

test('updateTableRows populates today cell and tfoot today cell when present', async () => {
  const headerButton = makeEl();
  const tableHeadRow = makeEl();
  const todayCell = makeEl();
  const todayTotalsCell = makeEl();
  const claps = makeEl();
  const fansCell = makeEl({ querySelector: () => claps });
  const articleTitle = makeEl();
  const actions = makeEl({ children: [{}, {}, {}, {}, {}] });
  const postTitleCell = makeEl({
    querySelector: (selector) =>
      selector === '.sortableTable-text' ? actions : null,
  });
  const row = makeEl({
    getAttribute: (name) => (name === 'data-action-value' ? 'p1' : null),
    querySelector: (selector) => {
      if (selector === 'td:nth-child(5) .sortableTable-number') {
        return fansCell;
      }
      if (selector === '.sortableTable-title') {
        return articleTitle;
      }
      if (selector === '.today') {
        return todayCell;
      }
      if (selector === 'td:first-child') {
        return postTitleCell;
      }
      return null;
    },
  });

  const { sandbox } = createSandbox({
    querySelector: (selector) => {
      if (selector === 'table thead th:nth-child(5) button') {
        return headerButton;
      }
      if (selector === 'table thead tr') {
        return tableHeadRow;
      }
      if (selector === 'table tfoot tr .today') {
        return todayTotalsCell;
      }
      return null;
    },
    querySelectorAll: (selector) => {
      if (selector === 'table tbody tr') {
        return [row];
      }
      return [];
    },
  });

  sandbox.updateTableRows(sampleData);
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.match(todayCell.innerHTML, /5/);
  assert.match(todayTotalsCell.innerHTML, /👁️ 5/);
  assert.match(todayTotalsCell.innerHTML, /📖 2/);
  assert.match(claps.innerHTML, /Claps per Fan/);
});
