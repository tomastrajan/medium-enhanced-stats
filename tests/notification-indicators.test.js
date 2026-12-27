const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const indicatorsSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'notifications', 'indicators.js'),
  'utf8'
);

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function matchesSelector(element, selector) {
  const attrMatch = selector.match(/^([a-zA-Z]*)\[([\w-]+)="([^"]*)"\]$/);
  if (attrMatch) {
    const tag = attrMatch[1];
    if (tag && element.tagName.toLowerCase() !== tag.toLowerCase()) {
      return false;
    }
    return element.getAttribute(attrMatch[2]) === attrMatch[3];
  }
  if (selector.startsWith('.')) {
    const className = selector.slice(1);
    return (
      (' ' + (element.className || '') + ' ').indexOf(' ' + className + ' ') !==
      -1
    );
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.ownerDocument = ownerDocument;
    this.style = {};
    this.children = [];
    this.parentElement = null;
    this.attributes = Object.create(null);
    this.className = '';
    this._textContent = '';
    this.title = '';
    this.listeners = new Map();
    this.clickCount = 0;
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get nextElementSibling() {
    if (!this.parentElement) {
      return null;
    }
    const siblings = this.parentElement.children;
    const index = siblings.indexOf(this);
    return index >= 0 && index + 1 < siblings.length
      ? siblings[index + 1]
      : null;
  }

  get textContent() {
    return this._textContent;
  }

  set textContent(value) {
    this._textContent = String(value);
  }

  appendChild(child) {
    return this.insertBefore(child, null);
  }

  insertBefore(child, reference) {
    if (child.parentElement) {
      child.parentElement.removeChild(child);
    }
    const index = reference ? this.children.indexOf(reference) : -1;
    if (index === -1) {
      if (reference) {
        throw new Error('reference node is not a child');
      }
      this.children.push(child);
    } else {
      this.children.splice(index, 0, child);
    }
    child.parentElement = this;
    child.ownerDocument = this.ownerDocument;
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index === -1) {
      throw new Error('node is not a child');
    }
    this.children.splice(index, 1);
    child.parentElement = null;
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.removeChild(this);
    }
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'class') {
      this.className = String(value);
    }
    if (name === 'title') {
      this.title = String(value);
    }
  }

  getAttribute(name) {
    if (
      name === 'class' &&
      !Object.prototype.hasOwnProperty.call(this.attributes, name) &&
      this.className
    ) {
      return this.className;
    }
    return Object.prototype.hasOwnProperty.call(this.attributes, name)
      ? this.attributes[name]
      : null;
  }

  hasAttribute(name) {
    return this.getAttribute(name) !== null;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(listener);
  }

  removeEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    const index = listeners.indexOf(listener);
    if (index !== -1) {
      listeners.splice(index, 1);
    }
  }

  dispatchEvent(event) {
    const listeners = this.listeners.get(event.type) || [];
    for (const listener of listeners) {
      listener.call(this, event);
    }
    return true;
  }

  click() {
    this.clickCount += 1;
    this.dispatchEvent({
      type: 'click',
      target: this,
      preventDefault() {},
      stopPropagation() {},
    });
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const result = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          result.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return result;
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) {
        return true;
      }
      current = current.parentElement;
    }
    return false;
  }
}

class FakeDocument {
  constructor() {
    this.documentElement = new FakeElement('html', this);
    this.body = new FakeElement('body', this);
    this.documentElement.appendChild(this.body);
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  querySelectorAll(selector) {
    const result = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          result.push(child);
        }
        walk(child);
      }
    };
    walk(this.documentElement);
    return result;
  }
}

function createHeader(document, options = {}) {
  const attach = options.attach !== false;
  const toolbar = document.createElement('div');
  toolbar.className = 'am k l an ao ap';
  const logo = document.createElement('div');
  logo.className = 'logo';
  const write = document.createElement('div');
  write.className = 'write';
  const avatar = document.createElement('div');
  avatar.className = 'avatar';

  const slot = document.createElement('div');
  slot.className = 'bs bt';

  const inner = document.createElement('div');
  inner.className = 'as';
  const contents = document.createElement('div');
  contents.style.display = 'contents';
  const spanE = document.createElement('span');
  spanE.className = 'e';
  const spanAs = document.createElement('span');
  spanAs.className = 'as';
  const button = document.createElement('button');
  button.type = 'button';
  button.setAttribute('data-testid', 'headerNotificationButton');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-haspopup', 'dialog');

  spanAs.appendChild(button);
  spanE.appendChild(spanAs);
  contents.appendChild(spanE);
  inner.appendChild(contents);
  slot.appendChild(inner);

  toolbar.appendChild(logo);
  toolbar.appendChild(write);
  toolbar.appendChild(slot);
  toolbar.appendChild(avatar);
  if (attach) {
    document.body.appendChild(toolbar);
  }

  return { toolbar, slot, button, logo, write, avatar };
}

function containers(document) {
  return document.querySelectorAll('.mes-notification-indicators');
}

function findContainer(document) {
  return document.querySelector('.mes-notification-indicators');
}

function loadIndicators(options = {}) {
  const document = options.document || new FakeDocument();
  const intervals = [];
  const clearedIntervals = [];
  const messages = [];
  let pendingCallbacks = [];
  const runtime = {
    lastError: undefined,
    sendMessage(message, optionsArg, callback) {
      messages.push({ message, optionsArg });
      if (typeof callback === 'function') {
        pendingCallbacks.push(callback);
      }
    },
  };
  const window = {
    location: { href: options.href || 'https://medium.com/' },
  };
  const sandbox = {
    document,
    window,
    console: {
      log() {},
      warn() {},
      error() {},
      info() {},
      debug() {},
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: (callback, delay) => {
      intervals.push({ callback, delay });
      return intervals.length;
    },
    clearInterval: (id) => {
      clearedIntervals.push(id);
    },
  };
  if (options.withChrome !== false) {
    sandbox.chrome = { runtime };
  }
  vm.createContext(sandbox);
  vm.runInContext(indicatorsSource, sandbox, { filename: 'indicators.js' });
  const api = sandbox.MESNotificationIndicators;
  return {
    sandbox,
    document,
    window,
    runtime,
    intervals,
    clearedIntervals,
    messages,
    api,
    respond(value, responseOptions = {}) {
      const callback = pendingCallbacks[pendingCallbacks.length - 1];
      pendingCallbacks = [];
      if (!callback) {
        throw new Error('no pending sendMessage callback');
      }
      runtime.lastError = responseOptions.lastError;
      try {
        callback(value);
      } finally {
        runtime.lastError = undefined;
      }
    },
    pendingCount() {
      return pendingCallbacks.length;
    },
    runIntervals(delay) {
      for (const interval of intervals) {
        if (interval.delay === delay) {
          interval.callback();
        }
      }
    },
    evaluateAgain() {
      vm.runInContext(indicatorsSource, sandbox, {
        filename: 'indicators.js',
      });
    },
  };
}

test('groupNotificationCounts groups types into fixed-order buckets', () => {
  const { api } = loadIndicators({ withChrome: false });

  const grouped = plain(
    api.groupNotificationCounts({
      response: 2,
      fan: 3,
      follower: 1,
      'email subscribed': 2,
      'referred membership': 1,
      highlight: 1,
      mention: 2,
      note: 1,
      'milestone reached': 4,
      'post added to catalog': 1,
      unknown: 2,
    })
  );

  assert.deepEqual(grouped, [
    { key: 'responses', label: 'Responses', color: '#2563eb', count: 2 },
    { key: 'fans', label: 'Fans', color: '#db2777', count: 3 },
    { key: 'followers', label: 'Followers', color: '#7c3aed', count: 4 },
    {
      key: 'mentions',
      label: 'Mentions & highlights',
      color: '#d97706',
      count: 4,
    },
    { key: 'other', label: 'Other', color: '#64748b', count: 7 },
  ]);

  assert.deepEqual(
    plain(
      api.groupNotificationCounts({
        otherType: 1,
        mention: 1,
        response: 1,
        follower: 0,
        fan: 0,
      })
    ).map((group) => group.key),
    ['responses', 'mentions', 'other']
  );
  assert.deepEqual(
    plain(
      api.groupNotificationCounts({
        mention: 1,
        response: 1,
        fan: 0,
        follower: 0,
      })
    ).map((group) => group.key),
    ['responses', 'mentions']
  );
});

test('groupNotificationCounts ignores empty, missing, and non-numeric values', () => {
  const { api } = loadIndicators({ withChrome: false });

  for (const value of [null, undefined, {}, [], 'nope', 42]) {
    assert.deepEqual(plain(api.groupNotificationCounts(value)), []);
  }

  const filtered = plain(
    api.groupNotificationCounts({
      response: '2',
      fan: null,
      follower: NaN,
      'referred membership': Infinity,
      highlight: -1,
      note: 0,
      mention: 2,
    })
  );
  assert.deepEqual(filtered, [
    {
      key: 'mentions',
      label: 'Mentions & highlights',
      color: '#d97706',
      count: 2,
    },
  ]);
});

test('renders indicators before the notification slot and routes clicks to the bell', () => {
  const document = new FakeDocument();
  const header = createHeader(document);
  const harness = loadIndicators({ document });

  assert.equal(harness.messages.length, 1);
  assert.deepEqual(plain(harness.messages[0].message), {
    type: 'GET_NOTIFICATIONS',
  });
  assert.deepEqual(plain(harness.messages[0].optionsArg), {});
  assert.equal(findContainer(document), null);

  harness.api.refreshCounts();
  harness.respond({
    response: 2,
    fan: 3,
    follower: 1,
    highlight: 1,
    'milestone reached': 4,
  });

  const allContainers = containers(document);
  assert.equal(allContainers.length, 1);
  const container = allContainers[0];
  assert.equal(container.className, 'mes-notification-indicators');
  assert.equal(container.getAttribute('role'), 'group');
  assert.equal(container.getAttribute('aria-label'), 'Notification breakdown');
  assert.equal(container.style.display, 'inline-flex');
  assert.equal(container.style.alignItems, 'center');
  assert.equal(container.style.gap, '8px');
  assert.equal(container.style.height, '24px');
  assert.equal(container.style.margin, '0');
  assert.equal(container.parentElement, header.toolbar);
  const slotIndex = header.toolbar.children.indexOf(header.slot);
  assert.ok(slotIndex > 0);
  assert.equal(header.toolbar.children[slotIndex - 1], container);

  assert.equal(container.children.length, 5);
  const expected = [
    {
      key: 'responses',
      text: '2',
      title: '2 Responses',
      aria: '2 Responses \u2014 open notifications',
      color: '#2563eb',
    },
    {
      key: 'fans',
      text: '3',
      title: '3 Fans',
      aria: '3 Fans \u2014 open notifications',
      color: '#db2777',
    },
    {
      key: 'followers',
      text: '1',
      title: '1 Followers',
      aria: '1 Followers \u2014 open notifications',
      color: '#7c3aed',
    },
    {
      key: 'mentions',
      text: '1',
      title: '1 Mentions & highlights',
      aria: '1 Mentions & highlights \u2014 open notifications',
      color: '#d97706',
    },
    {
      key: 'other',
      text: '4',
      title: '4 Other',
      aria: '4 Other \u2014 open notifications',
      color: '#64748b',
    },
  ];

  container.children.forEach((indicator, index) => {
    const item = expected[index];
    assert.equal(indicator.tagName, 'BUTTON');
    assert.equal(indicator.getAttribute('type'), 'button');
    assert.equal(
      indicator.className,
      `mes-notification-indicator mes-notification-indicator--${item.key}`
    );
    assert.equal(indicator.textContent, item.text);
    assert.equal(indicator.title, item.title);
    assert.equal(indicator.getAttribute('title'), item.title);
    assert.equal(indicator.getAttribute('aria-label'), item.aria);
    assert.equal(indicator.style.minWidth, '20px');
    assert.equal(indicator.style.height, '20px');
    assert.equal(indicator.style.padding, '0 6px');
    assert.equal(indicator.style.borderRadius, '10px');
    assert.equal(indicator.style.border, 'none');
    assert.equal(indicator.style.backgroundColor, item.color);
    assert.equal(indicator.style.color, '#fff');
    assert.equal(indicator.style.fontSize, '12px');
    assert.equal(indicator.style.fontWeight, '700');
    assert.equal(indicator.style.lineHeight, '20px');
    assert.equal(indicator.style.display, 'inline-flex');
    assert.equal(indicator.style.alignItems, 'center');
    assert.equal(indicator.style.justifyContent, 'center');
    assert.equal(indicator.style.cursor, 'pointer');
  });

  assert.equal(header.button.clickCount, 0);
  container.children[0].click();
  assert.equal(header.button.clickCount, 1);

  header.button.setAttribute('aria-expanded', 'true');
  container.children[0].click();
  assert.equal(header.button.clickCount, 1);

  header.button.setAttribute('aria-expanded', 'false');
  container.children[1].click();
  assert.equal(header.button.clickCount, 2);

  const detachedIndicator = container.children[2];
  header.button.remove();
  assert.doesNotThrow(() => detachedIndicator.click());
  assert.equal(header.button.clickCount, 2);
});

test('caps displayed counts at 99+ while keeping real counts in labels', () => {
  const document = new FakeDocument();
  createHeader(document);
  const harness = loadIndicators({ document });

  harness.api.refreshCounts();
  harness.respond({ response: 120 });

  const [indicator] = findContainer(document).children;
  assert.equal(indicator.textContent, '99+');
  assert.equal(indicator.title, '120 Responses');
  assert.equal(
    indicator.getAttribute('aria-label'),
    '120 Responses \u2014 open notifications'
  );
});

test('updates counts without duplicate containers and removes empty states', () => {
  const document = new FakeDocument();
  const header = createHeader(document);
  const harness = loadIndicators({ document });

  harness.api.refreshCounts();
  harness.respond({ response: 2, fan: 1 });
  assert.equal(containers(document).length, 1);
  assert.deepEqual(
    findContainer(document).children.map((child) => child.textContent),
    ['2', '1']
  );

  harness.api.refreshCounts();
  harness.respond({ response: 5, fan: 1, mention: 3 });
  assert.equal(containers(document).length, 1);
  assert.deepEqual(
    findContainer(document).children.map((child) => child.textContent),
    ['5', '1', '3']
  );

  harness.api.refreshCounts();
  harness.respond({});
  assert.equal(containers(document).length, 0);
  assert.equal(findContainer(document), null);

  harness.api.refreshCounts();
  harness.respond({ response: 4 });
  assert.equal(containers(document).length, 1);

  harness.api.refreshCounts();
  harness.respond({ response: 0, fan: 0 });
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  harness.respond({ fan: 2 });
  assert.equal(containers(document).length, 1);
  let container = findContainer(document);
  assert.equal(container.children.length, 1);
  assert.equal(container.children[0].textContent, '2');
  assert.equal(
    container.children[0].className,
    'mes-notification-indicator mes-notification-indicator--fans'
  );
  assert.equal(
    header.toolbar.children[header.toolbar.children.indexOf(header.slot) - 1],
    container
  );

  const stray = document.createElement('div');
  stray.className = 'mes-notification-indicators';
  document.body.appendChild(stray);
  assert.equal(containers(document).length, 2);

  harness.api.refreshIndicators();
  assert.equal(containers(document).length, 1);
  container = findContainer(document);
  assert.equal(container.parentElement, header.toolbar);

  harness.api.refreshIndicators();
  harness.api.refreshIndicators();
  assert.equal(containers(document).length, 1);
  assert.equal(findContainer(document), container);
});

test('degrades silently without a header and re-injects after header replacement', () => {
  const document = new FakeDocument();
  const harness = loadIndicators({ document });

  harness.api.refreshCounts();
  harness.respond({ response: 2 });
  assert.equal(containers(document).length, 0);
  assert.doesNotThrow(() => harness.api.refreshIndicators());

  const header = createHeader(document);
  harness.api.refreshIndicators();
  assert.equal(containers(document).length, 1);
  let container = findContainer(document);
  assert.equal(container.parentElement, header.toolbar);
  assert.equal(
    header.toolbar.children[header.toolbar.children.indexOf(header.slot) - 1],
    container
  );
  assert.equal(container.children[0].textContent, '2');

  header.button.setAttribute('data-testid', 'headerNotificationButtonRenamed');
  assert.doesNotThrow(() => harness.api.refreshIndicators());
  assert.equal(containers(document).length, 0);

  header.button.setAttribute('data-testid', 'headerNotificationButton');
  harness.api.refreshIndicators();
  assert.equal(containers(document).length, 1);

  const replacement = createHeader(document, { attach: false });
  document.body.insertBefore(replacement.toolbar, document.body.children[0]);
  harness.api.refreshIndicators();

  assert.equal(containers(document).length, 1);
  container = findContainer(document);
  assert.equal(container.parentElement, replacement.toolbar);
  assert.equal(
    replacement.toolbar.children[
      replacement.toolbar.children.indexOf(replacement.slot) - 1
    ],
    container
  );
  assert.ok(!header.toolbar.contains(container));

  const orphanButton = document.createElement('button');
  orphanButton.setAttribute('data-testid', 'headerNotificationButton');
  const originalQuerySelector = document.querySelector.bind(document);
  document.querySelector = (selector) =>
    selector === 'button[data-testid="headerNotificationButton"]'
      ? orphanButton
      : originalQuerySelector(selector);
  assert.doesNotThrow(() => harness.api.refreshIndicators());
  assert.equal(containers(document).length, 0);
});

test('failed notification responses degrade silently and clear indicators', () => {
  const document = new FakeDocument();
  createHeader(document);
  const harness = loadIndicators({ document });

  harness.api.refreshCounts();
  assert.doesNotThrow(() => harness.respond(undefined));
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  assert.doesNotThrow(() => harness.respond({ error: 'boom' }));
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  assert.doesNotThrow(() =>
    harness.respond(undefined, {
      lastError: { message: 'Could not establish connection' },
    })
  );
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  harness.respond({ response: 2 });
  assert.equal(containers(document).length, 1);

  harness.api.refreshCounts();
  harness.respond({ error: 'boom' });
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  harness.respond({ response: 3 });
  assert.equal(containers(document).length, 1);

  harness.api.refreshCounts();
  harness.respond(undefined, { lastError: { message: 'gone' } });
  assert.equal(containers(document).length, 0);

  harness.api.refreshCounts();
  harness.respond({ response: '2' });
  assert.equal(containers(document).length, 0);

  harness.runtime.sendMessage = () => {
    throw new Error('extension context invalidated');
  };
  assert.doesNotThrow(() => harness.api.refreshCounts());
  assert.equal(containers(document).length, 0);
});

test('auto-starts sync loops, follows URL changes, and avoids duplicate intervals', () => {
  const document = new FakeDocument();
  const harness = loadIndicators({ document });

  assert.equal(harness.messages.length, 1);
  assert.deepEqual(plain(harness.messages[0].message), {
    type: 'GET_NOTIFICATIONS',
  });
  assert.equal(harness.intervals.length, 2);
  assert.equal(harness.intervals[0].delay, 1000);
  assert.equal(harness.intervals[1].delay, 60000);

  harness.api.refreshCounts();
  harness.respond({ response: 2 });
  assert.equal(containers(document).length, 0);

  const header = createHeader(document);
  harness.runIntervals(1000);
  assert.equal(containers(document).length, 1);
  assert.equal(findContainer(document).parentElement, header.toolbar);
  assert.equal(findContainer(document).children[0].textContent, '2');

  const messagesBeforeUrlChange = harness.messages.length;
  harness.window.location.href = 'https://medium.com/new-page';
  harness.runIntervals(1000);
  assert.equal(harness.messages.length, messagesBeforeUrlChange + 1);
  harness.respond({ fan: 4 });
  assert.equal(findContainer(document).children.length, 1);
  assert.equal(findContainer(document).children[0].textContent, '4');
  assert.equal(
    findContainer(document).children[0].className,
    'mes-notification-indicator mes-notification-indicator--fans'
  );

  const messagesBefore60s = harness.messages.length;
  harness.runIntervals(60000);
  assert.equal(harness.messages.length, messagesBefore60s + 1);

  const intervalCount = harness.intervals.length;
  harness.evaluateAgain();
  assert.equal(harness.intervals.length, intervalCount);
  assert.equal(typeof harness.sandbox.MESNotificationIndicators.refreshIndicators, 'function');
});

test('does not auto-start when chrome runtime messaging is unavailable', () => {
  const document = new FakeDocument();
  const harness = loadIndicators({ document, withChrome: false });

  assert.equal(harness.intervals.length, 0);
  assert.equal(harness.messages.length, 0);
  assert.equal(typeof harness.api.groupNotificationCounts, 'function');
  assert.equal(typeof harness.api.refreshIndicators, 'function');
  assert.equal(typeof harness.api.refreshCounts, 'function');
  assert.doesNotThrow(() => harness.api.refreshCounts());
});
