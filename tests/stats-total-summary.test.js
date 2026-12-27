const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const statsTotalSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'stats', 'stats-total.js'),
  'utf8'
);

const sampleData = {
  items: 3,
  views: 1500,
  syndicatedViews: 0,
  reads: 250,
  fans: 3,
  claps: 55,
  clapsPerFan: '18.33',
  clapsPerViewsRatio: '3.67',
  fansPerReadsRatio: '1.20',
  ratio: '16.67',
  posts: [],
};

function stubObservable() {
  const observable = {
    pipe: () => observable,
    subscribe: () => ({ unsubscribe: () => {} }),
    asObservable: () => observable,
    next: () => {},
  };
  return observable;
}

function identityOperator() {
  return (source) => source;
}

function loadStatsTotal(overrides = {}) {
  class Subject {
    constructor() {
      this.observable = stubObservable();
    }
    asObservable() {
      return this.observable;
    }
    next() {}
  }
  class BehaviorSubject extends Subject {
    constructor(value) {
      super();
      this.value = value;
    }
  }
  const observableFactory = () => stubObservable();
  const rxjs = {
    from: observableFactory,
    fromEvent: observableFactory,
    merge: observableFactory,
    combineLatest: observableFactory,
    timer: observableFactory,
    BehaviorSubject,
    Subject,
  };
  const operators = {
    tap: identityOperator,
    map: identityOperator,
    mapTo: identityOperator,
    exhaustMap: identityOperator,
    filter: identityOperator,
    debounceTime: identityOperator,
    delay: identityOperator,
  };

  const createdElements = [];
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tagName) => {
      const element = {
        tagName,
        title: '',
        className: '',
        innerHTML: '',
        style: {},
        children: [],
        appendChild: (child) => {
          element.children.push(child);
        },
      };
      createdElements.push(element);
      return element;
    },
  };

  const window = {
    location: { pathname: '/me/stats' },
    addEventListener: () => {},
    pageYOffset: 0,
  };

  const chrome = {
    runtime: {
      sendMessage: () => {},
    },
  };

  const sandbox = {
    rxjs: { ...rxjs, operators },
    document: overrides.document || document,
    window: overrides.window || window,
    chrome: overrides.chrome || chrome,
    console: { log: () => {}, error: () => {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    Date,
    Promise,
    Math,
    Array,
    Object,
  };

  // Allow rxjs.operators to be accessed on rxjs as well.
  sandbox.rxjs.operators = operators;

  vm.createContext(sandbox);
  vm.runInContext(statsTotalSource, sandbox, {
    filename: 'stats-total.js',
  });

  return { sandbox, document, createdElements };
}

test('updateTableSummary does nothing when the stats table is missing', () => {
  let createElementCalls = 0;
  const document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tagName) => {
      createElementCalls += 1;
      return { tagName };
    },
  };
  const { sandbox } = loadStatsTotal({ document });

  assert.doesNotThrow(() => sandbox.updateTableSummary(sampleData));
  assert.equal(createElementCalls, 0);
});

test('updateTableSummary creates tfoot and renders totals when stats table exists', () => {
  const appendedChildren = [];
  const fakeTable = {
    querySelector: (selector) => {
      assert.equal(selector, 'tfoot');
      return null;
    },
    appendChild: (child) => {
      appendedChildren.push(child);
    },
  };
  const createdTfoot = {
    tagName: 'tfoot',
    innerHTML: '',
  };
  const document = {
    querySelector: (selector) => {
      if (selector === 'table') {
        return fakeTable;
      }
      return null;
    },
    querySelectorAll: () => [],
    createElement: (tagName) => {
      assert.equal(tagName, 'tfoot');
      return createdTfoot;
    },
  };
  const { sandbox } = loadStatsTotal({ document });

  assert.doesNotThrow(() => sandbox.updateTableSummary(sampleData));
  assert.deepEqual(appendedChildren, [createdTfoot]);
  assert.ok(createdTfoot.innerHTML.includes('1.5K'));
  assert.ok(createdTfoot.innerHTML.includes('250'));
  assert.ok(createdTfoot.innerHTML.includes('55'));
  assert.ok(createdTfoot.innerHTML.includes('16.67%'));
});
