const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const notificationsSource = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'notifications', 'notifications.js'),
  'utf8'
);

function observable() {
  return {
    pipe: () => observable(),
    subscribe: () => ({ unsubscribe() {} }),
  };
}

function fakeElement() {
  const listeners = new Map();
  const children = [];
  const element = {
    className: '',
    innerHTML: '',
    offsetLeft: 200,
    style: {},
    children,
    listeners,
    removed: false,
    classList: {
      values: new Set(),
      add(name) {
        this.values.add(name);
      },
      remove(name) {
        this.values.delete(name);
      },
    },
    appendChild(child) {
      children.push(child);
      child.parent = element;
      return child;
    },
    remove() {
      element.removed = true;
      if (element.parent) {
        const index = element.parent.children.indexOf(element);
        if (index !== -1) {
          element.parent.children.splice(index, 1);
        }
        element.parent = undefined;
      }
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(listener);
    },
    removeEventListener(type, listener) {
      if (listeners.has(type)) listeners.get(type).delete(listener);
    },
    querySelector() {
      return null;
    },
    listenerCount() {
      let count = 0;
      for (const set of listeners.values()) count += set.size;
      return count;
    },
  };
  return element;
}

function loadNotifications({ holder, button, response } = {}) {
  const state = {
    holder,
    button,
    response,
    createdExtras: [],
  };
  const observers = [];

  class MutationObserverStub {
    constructor(callback) {
      this.callback = callback;
      this.observed = [];
      this.active = false;
      this.disconnectCount = 0;
      observers.push(this);
    }
    observe(target, options) {
      this.target = target;
      this.options = options;
      this.active = true;
      this.observed.push(target);
    }
    disconnect() {
      this.active = false;
      this.disconnectCount += 1;
    }
  }

  const document = {
    querySelector(selector) {
      if (selector === '.metabar-block .buttonSet') {
        return state.holder;
      }
      if (selector === '.metabar-block .buttonSet button[title="Notifications"]') {
        return state.button;
      }
      if (selector === '.notifications-extras') {
        const extras = state.createdExtras[state.createdExtras.length - 1];
        return extras && !extras.removed ? extras : undefined;
      }
      throw new Error(`Unexpected selector: ${selector}`);
    },
    createElement(tag) {
      assert.equal(tag, 'div');
      const element = fakeElement();
      state.createdExtras.push(element);
      return element;
    },
  };

  const chrome = {
    runtime: {
      sendMessage(message, options, callback) {
        assert.deepEqual(JSON.parse(JSON.stringify(message)), {
          type: 'GET_NOTIFICATIONS',
        });
        callback(state.response);
      },
    },
  };

  const window = { location: { href: 'https://medium.com/' } };
  const console = { log: () => {}, error: () => {} };

  const sandbox = {
    document,
    window,
    chrome,
    console,
    MutationObserver: MutationObserverStub,
    timer: () => observable(),
    fromEvent: () => observable(),
    map: () => (source) => source,
    filter: () => (source) => source,
    tap: () => (source) => source,
    debounceTime: () => (source) => source,
    setTimeout,
    clearTimeout,
  };

  vm.createContext(sandbox);
  vm.runInContext(notificationsSource, sandbox, {
    filename: 'notifications.js',
  });

  return {
    state,
    observers,
    initNotifications: sandbox.initNotifications,
    updateNotificationExtraLeftPosition:
      sandbox.updateNotificationExtraLeftPosition,
    showNotifications: sandbox.showNotifications,
    hideNotifications: sandbox.hideNotifications,
    loadNotificationDataAndUpdateDom:
      sandbox.loadNotificationDataAndUpdateDom,
  };
}

test('initNotifications creates one observer and rebinding cleans up previous observer, listeners and extras', () => {
  const holder = fakeElement();
  const button = fakeElement();
  const context = loadNotifications({
    holder,
    button,
    response: { response: 1 },
  });

  context.initNotifications();

  assert.equal(context.observers.length, 1);
  assert.equal(context.observers[0].active, true);
  assert.equal(context.observers[0].target, holder);
  assert.equal(context.observers[0].disconnectCount, 0);
  assert.equal(context.state.createdExtras.length, 1);

  const firstExtras = context.state.createdExtras[0];
  assert.equal(firstExtras.className, 'notifications-extras');
  assert.ok(holder.children.includes(firstExtras));
  assert.equal(firstExtras.removed, false);
  assert.equal(button.listenerCount(), 3);
  assert.ok(button.listeners.has('mouseenter'));
  assert.ok(button.listeners.has('mouseleave'));
  assert.ok(button.listeners.has('click'));

  context.initNotifications();

  assert.equal(context.observers.length, 2);
  const firstObserver = context.observers[0];
  const secondObserver = context.observers[1];
  assert.equal(firstObserver.disconnectCount, 1);
  assert.equal(firstObserver.active, false);
  assert.equal(secondObserver.active, true);
  assert.equal(secondObserver.target, holder);
  assert.equal(
    context.observers.filter((observer) => observer.active).length,
    1
  );

  assert.equal(context.state.createdExtras.length, 2);
  assert.equal(firstExtras.removed, true);
  assert.ok(!holder.children.includes(firstExtras));
  const secondExtras = context.state.createdExtras[1];
  assert.ok(holder.children.includes(secondExtras));
  assert.equal(button.listenerCount(), 3);
});

test('missing notification holder on the new Medium layout does not throw', () => {
  const context = loadNotifications({});

  assert.doesNotThrow(() => context.initNotifications());
  assert.equal(context.observers.length, 0);
  assert.equal(
    context.observers.filter((observer) => observer.active).length,
    0
  );
  assert.equal(context.state.createdExtras.length, 0);
  assert.doesNotThrow(() => context.updateNotificationExtraLeftPosition());
  assert.doesNotThrow(() => context.showNotifications());
  assert.doesNotThrow(() => context.hideNotifications());
});

test('holder without notification button does not throw and handles null responses', async () => {
  const holder = fakeElement();
  const context = loadNotifications({
    holder,
    button: undefined,
    response: undefined,
  });

  assert.doesNotThrow(() => context.initNotifications());
  assert.equal(context.state.createdExtras.length, 1);
  assert.ok(holder.children.includes(context.state.createdExtras[0]));
  assert.equal(context.observers.length, 1);
  assert.equal(context.observers[0].active, true);

  assert.doesNotThrow(() => context.updateNotificationExtraLeftPosition());
  assert.doesNotThrow(() => context.updateNotificationExtraLeftPosition());

  await assert.doesNotReject(() =>
    context.loadNotificationDataAndUpdateDom()
  );
  assert.match(
    context.state.createdExtras[0].innerHTML,
    /No new notifications/
  );
});

test('transition from holder present to missing disconnects observer and removes extras', () => {
  const holder = fakeElement();
  const button = fakeElement();
  const context = loadNotifications({
    holder,
    button,
    response: { response: 1 },
  });

  context.initNotifications();
  assert.equal(context.observers.length, 1);
  const firstObserver = context.observers[0];
  const firstExtras = context.state.createdExtras[0];
  assert.equal(firstObserver.active, true);
  assert.equal(button.listenerCount(), 3);

  context.state.holder = undefined;
  context.state.button = undefined;

  assert.doesNotThrow(() => context.initNotifications());
  assert.equal(firstObserver.disconnectCount, 1);
  assert.equal(firstObserver.active, false);
  assert.equal(
    context.observers.filter((observer) => observer.active).length,
    0
  );
  assert.equal(context.observers.length, 1);
  assert.equal(firstExtras.removed, true);
  assert.equal(button.listenerCount(), 0);
  assert.doesNotThrow(() => context.updateNotificationExtraLeftPosition());
  assert.doesNotThrow(() => context.showNotifications());
  assert.doesNotThrow(() => context.hideNotifications());
});
