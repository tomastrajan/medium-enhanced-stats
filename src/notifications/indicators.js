(function (global) {
  'use strict';

  if (global.__mesNotificationIndicatorsLoaded) {
    return;
  }
  global.__mesNotificationIndicatorsLoaded = true;

  const NOTIFICATION_BUTTON_SELECTOR =
    'button[data-testid="headerNotificationButton"]';
  const CONTAINER_CLASS = 'mes-notification-indicators';
  const CONTAINER_SELECTOR = '.' + CONTAINER_CLASS;

  const GROUPS = [
    {
      key: 'responses',
      label: 'Responses',
      color: '#2563eb',
      types: ['response'],
    },
    {
      key: 'fans',
      label: 'Fans',
      color: '#db2777',
      types: ['fan'],
    },
    {
      key: 'followers',
      label: 'Followers',
      color: '#7c3aed',
      types: ['follower', 'email subscribed', 'referred membership'],
    },
    {
      key: 'mentions',
      label: 'Mentions & highlights',
      color: '#d97706',
      types: ['mention', 'highlight', 'note'],
    },
  ];

  const OTHER_GROUP = {
    key: 'other',
    label: 'Other',
    color: '#64748b',
  };

  const state = {
    started: false,
    lastUrl: null,
    indicators: [],
    container: null,
    timers: [],
  };

  function groupNotificationCounts(counts) {
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
      return [];
    }
    const totals = {};
    GROUPS.forEach(function (group) {
      totals[group.key] = 0;
    });
    totals[OTHER_GROUP.key] = 0;

    Object.keys(counts).forEach(function (type) {
      const value = counts[type];
      if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        value <= 0
      ) {
        return;
      }
      let matched = null;
      for (let i = 0; i < GROUPS.length; i++) {
        if (GROUPS[i].types.indexOf(type) !== -1) {
          matched = GROUPS[i];
          break;
        }
      }
      if (matched) {
        totals[matched.key] += value;
      } else {
        totals[OTHER_GROUP.key] += value;
      }
    });

    const result = [];
    GROUPS.forEach(function (group) {
      if (totals[group.key] > 0) {
        result.push({
          key: group.key,
          label: group.label,
          color: group.color,
          count: totals[group.key],
        });
      }
    });
    if (totals[OTHER_GROUP.key] > 0) {
      result.push({
        key: OTHER_GROUP.key,
        label: OTHER_GROUP.label,
        color: OTHER_GROUP.color,
        count: totals[OTHER_GROUP.key],
      });
    }
    return result;
  }

  function formatCount(count) {
    return count > 99 ? '99+' : String(count);
  }

  function setClassName(element, className) {
    element.className = className;
    if (typeof element.setAttribute === 'function') {
      element.setAttribute('class', className);
    }
  }

  function hasClass(element, className) {
    if (!element) {
      return false;
    }
    const value =
      typeof element.className === 'string'
        ? element.className
        : typeof element.getAttribute === 'function'
        ? element.getAttribute('class')
        : '';
    if (!value) {
      return false;
    }
    return (' ' + value + ' ').indexOf(' ' + className + ' ') !== -1;
  }

  function findNotificationButton(doc) {
    const scope = doc || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelector !== 'function') {
      return null;
    }
    return scope.querySelector(NOTIFICATION_BUTTON_SELECTOR);
  }

  function findNotificationSlot(button) {
    if (!button) {
      return null;
    }
    const body =
      typeof document !== 'undefined' && document ? document.body : null;
    let slot = button;
    let guard = 0;
    while (
      slot.parentElement &&
      slot.parentElement !== body &&
      slot.parentElement.children &&
      slot.parentElement.children.length === 1 &&
      guard < 64
    ) {
      slot = slot.parentElement;
      guard += 1;
    }
    return slot;
  }

  function removeElement(node) {
    try {
      if (!node) {
        return;
      }
      if (typeof node.remove === 'function') {
        node.remove();
        return;
      }
      const parent = node.parentElement;
      if (parent && typeof parent.removeChild === 'function') {
        parent.removeChild(node);
      }
    } catch (error) {
      // Degrade silently when the DOM changes underneath us.
    }
  }

  function createIndicatorElement(doc, item) {
    const indicator = doc.createElement('button');
    indicator.type = 'button';
    if (typeof indicator.setAttribute === 'function') {
      indicator.setAttribute('type', 'button');
    }
    setClassName(
      indicator,
      'mes-notification-indicator mes-notification-indicator--' + item.key
    );
    indicator.textContent = formatCount(item.count);
    indicator.title = item.count + ' ' + item.label;
    if (typeof indicator.setAttribute === 'function') {
      indicator.setAttribute('title', item.count + ' ' + item.label);
      indicator.setAttribute(
        'aria-label',
        item.count + ' ' + item.label + ' \u2014 open notifications'
      );
    }

    indicator.style.minWidth = '20px';
    indicator.style.height = '20px';
    indicator.style.padding = '0 6px';
    indicator.style.borderRadius = '10px';
    indicator.style.border = 'none';
    indicator.style.backgroundColor = item.color;
    indicator.style.color = '#fff';
    indicator.style.fontSize = '12px';
    indicator.style.fontWeight = '700';
    indicator.style.lineHeight = '20px';
    indicator.style.display = 'inline-flex';
    indicator.style.alignItems = 'center';
    indicator.style.justifyContent = 'center';
    indicator.style.cursor = 'pointer';

    indicator.addEventListener('click', function (event) {
      try {
        if (event && typeof event.preventDefault === 'function') {
          event.preventDefault();
        }
        if (event && typeof event.stopPropagation === 'function') {
          event.stopPropagation();
        }
        const notificationButton = findNotificationButton(doc);
        if (!notificationButton) {
          return;
        }
        const expanded =
          typeof notificationButton.getAttribute === 'function'
            ? notificationButton.getAttribute('aria-expanded')
            : null;
        if (
          expanded !== 'true' &&
          typeof notificationButton.click === 'function'
        ) {
          notificationButton.click();
        }
      } catch (error) {
        // Never break the page if the header was replaced mid-click.
      }
    });

    return indicator;
  }

  function createContainerElement(doc, items) {
    const container = doc.createElement('div');
    setClassName(container, CONTAINER_CLASS);
    container.setAttribute('role', 'group');
    container.setAttribute('aria-label', 'Notification breakdown');
    container.style.display = 'inline-flex';
    container.style.alignItems = 'center';
    container.style.gap = '8px';
    container.style.height = '24px';
    container.style.margin = '0';

    items.forEach(function (item) {
      container.appendChild(createIndicatorElement(doc, item));
    });
    return container;
  }

  function buildSignature(items) {
    return items
      .map(function (item) {
        return item.key + ':' + item.count + ':' + item.label;
      })
      .join('|');
  }

  function refreshIndicators() {
    try {
      if (typeof document === 'undefined' || !document) {
        return false;
      }
      const doc = document;
      const button = findNotificationButton(doc);
      const slot = button ? findNotificationSlot(button) : null;
      const parent = slot && slot.parentElement ? slot.parentElement : null;
      const existing =
        typeof doc.querySelectorAll === 'function'
          ? Array.prototype.slice.call(doc.querySelectorAll(CONTAINER_SELECTOR))
          : [];

      if (!button || !slot || !parent || state.indicators.length === 0) {
        existing.forEach(removeElement);
        if (state.container && state.container.parentElement) {
          removeElement(state.container);
        }
        state.container = null;
        return false;
      }

      const siblings = parent.children || [];
      const slotIndex = Array.prototype.indexOf.call(siblings, slot);
      const previous = slotIndex > 0 ? siblings[slotIndex - 1] : null;
      const keep =
        previous && hasClass(previous, CONTAINER_CLASS) ? previous : null;

      existing.forEach(function (node) {
        if (node !== keep) {
          removeElement(node);
        }
      });

      const signature = buildSignature(state.indicators);
      if (keep && keep.__mesIndicatorSignature === signature) {
        state.container = keep;
        return true;
      }
      if (keep) {
        removeElement(keep);
      }

      const container = createContainerElement(doc, state.indicators);
      container.__mesIndicatorSignature = signature;
      parent.insertBefore(container, slot);
      state.container = container;
      return true;
    } catch (error) {
      return false;
    }
  }

  function refreshCounts() {
    try {
      if (
        typeof chrome === 'undefined' ||
        !chrome ||
        !chrome.runtime ||
        typeof chrome.runtime.sendMessage !== 'function'
      ) {
        return false;
      }
      chrome.runtime.sendMessage(
        { type: 'GET_NOTIFICATIONS' },
        {},
        function (response) {
          try {
            const runtime = chrome.runtime;
            if (runtime && runtime.lastError) {
              state.indicators = [];
              refreshIndicators();
              return;
            }
            if (
              !response ||
              typeof response !== 'object' ||
              Array.isArray(response) ||
              response.error
            ) {
              state.indicators = [];
            } else {
              state.indicators = groupNotificationCounts(response);
            }
            refreshIndicators();
          } catch (error) {
            // Degrade silently when the response is malformed.
          }
        }
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  function getCurrentUrl() {
    try {
      if (typeof window !== 'undefined' && window && window.location) {
        return String(window.location.href);
      }
    } catch (error) {
      // Ignore inaccessible location.
    }
    return null;
  }

  function sync() {
    try {
      const href = getCurrentUrl();
      if (href !== state.lastUrl) {
        state.lastUrl = href;
        refreshCounts();
      }
      refreshIndicators();
    } catch (error) {
      // Keep the sync loop alive even if the page breaks unexpectedly.
    }
  }

  function start() {
    if (state.started) {
      return false;
    }
    state.started = true;
    state.lastUrl = getCurrentUrl();
    refreshCounts();
    refreshIndicators();
    if (typeof setInterval === 'function') {
      state.timers.push(setInterval(sync, 1000));
      state.timers.push(
        setInterval(function () {
          refreshCounts();
        }, 60000)
      );
    }
    return true;
  }

  global.MESNotificationIndicators = {
    groupNotificationCounts: groupNotificationCounts,
    refreshIndicators: refreshIndicators,
    refreshCounts: refreshCounts,
    findNotificationButton: findNotificationButton,
    findNotificationSlot: findNotificationSlot,
    formatCount: formatCount,
    createIndicatorElement: createIndicatorElement,
    createContainerElement: createContainerElement,
    start: start,
    sync: sync,
    getIndicators: function () {
      return state.indicators.slice();
    },
  };

  if (
    typeof chrome !== 'undefined' &&
    chrome &&
    chrome.runtime &&
    chrome.runtime.sendMessage
  ) {
    start();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
