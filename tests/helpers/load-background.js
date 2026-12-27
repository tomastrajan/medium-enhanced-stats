let importCounter = 0;

async function withSilencedConsole(fn) {
  const originalLog = console.log;
  const originalError = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = originalLog;
    console.error = originalError;
  }
}

export async function loadBackground({ fetchImpl, alarms = true }) {
  const listeners = {};
  const alarmCalls = [];
  const chrome = {
    runtime: {
      onMessage: { addListener: (fn) => { listeners.onMessage = fn; } },
      onInstalled: { addListener: (fn) => { listeners.onInstalled = fn; } },
      onStartup: { addListener: (fn) => { listeners.onStartup = fn; } },
      setUninstallURL: () => {},
      getPlatformInfo: async () => ({}),
      lastError: undefined,
    },
  };
  if (alarms) {
    chrome.alarms = {
      create: (name, info) => { alarmCalls.push({ name, info }); },
      onAlarm: { addListener: (fn) => { listeners.onAlarm = fn; } },
    };
  }
  globalThis.chrome = chrome;
  globalThis.fetch = fetchImpl;
  globalThis.self = { performance: globalThis.performance };
  await withSilencedConsole(() =>
    import(`../../src/background.js?test=${++importCounter}`)
  );
  return {
    chrome,
    alarmCalls,
    listeners,
    sendMessage: (message) =>
      withSilencedConsole(
        () =>
          new Promise((resolve, reject) => {
            const returned = listeners.onMessage(message, {}, (response) => {
              if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
              } else {
                resolve(response);
              }
            });
            if (returned !== true) {
              reject(new Error('listener did not return true'));
            }
          })
      ),
  };
}
