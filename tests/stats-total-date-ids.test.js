const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const statsSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'stats', 'stats-total.js'),
  'utf8'
);

function loadStatsTotal() {
  const noopObservable = {
    pipe() {
      return noopObservable;
    },
    subscribe() {
      return { unsubscribe() {} };
    },
  };
  const makeSubject = () => ({
    asObservable: () => noopObservable,
    next: () => {},
  });
  const rxjs = {
    from: () => noopObservable,
    fromEvent: () => noopObservable,
    merge: () => noopObservable,
    combineLatest: () => noopObservable,
    timer: () => noopObservable,
    BehaviorSubject: function BehaviorSubject() {
      return makeSubject();
    },
    Subject: function Subject() {
      return makeSubject();
    },
  };
  const operators = {};
  for (const name of [
    'tap',
    'map',
    'mapTo',
    'exhaustMap',
    'filter',
    'debounceTime',
    'delay',
  ]) {
    operators[name] = () => (source) => source;
  }
  const documentStub = {
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({}),
    addEventListener: () => {},
  };
  const windowStub = {
    location: { pathname: '' },
    addEventListener: () => {},
  };
  rxjs.operators = operators;
  const sandbox = {
    rxjs,
    document: documentStub,
    window: windowStub,
    console: { log: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
    chrome: {
      runtime: {
        sendMessage: () => {},
        onMessage: { addListener: () => {} },
      },
    },
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    fetch: () => Promise.resolve({ ok: false, text: () => Promise.resolve('') }),
  };
  vm.createContext(sandbox);
  vm.runInContext(statsSource, sandbox, { filename: 'stats-total.js' });
  return sandbox;
}

test('toUtcDayKey uses UTC date components', () => {
  const sandbox = loadStatsTotal();
  assert.equal(sandbox.toUtcDayKey(Date.UTC(2018, 10, 19, 23, 30)), '2018-10-19');
  assert.equal(sandbox.toUtcDayKey(Date.UTC(2018, 10, 20, 0, 30)), '2018-10-20');
  assert.equal(sandbox.toUtcDayKey(0), '1970-0-1');
});

test('generateDateIds produces newest-first UTC day ids for the last 10 years', () => {
  const sandbox = loadStatsTotal();
  const ids = sandbox.generateDateIds();
  const end = new Date();
  const startMs = Date.UTC(
    end.getUTCFullYear() - 10,
    end.getUTCMonth(),
    end.getUTCDate()
  );
  const expectedFirst = sandbox.toUtcDayKey(Date.now());
  const expectedLast = sandbox.toUtcDayKey(startMs);

  assert.equal(ids[0], expectedFirst);
  assert.equal(ids[ids.length - 1], expectedLast);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((id) => /^\d{4}-\d{1,2}-\d{1,2}$/.test(id)));
  // 10 years of days, allowing for leap years.
  assert.ok(ids.length >= 3652 && ids.length <= 3654, `got ${ids.length}`);
});
