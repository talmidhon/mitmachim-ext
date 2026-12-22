// Stands in for the browser's extension APIs, so the extension's own files run unchanged in a userscript.
const handlers = [], watchers = [];
const plain = value => value === undefined ? null : JSON.parse(JSON.stringify(value));
const SYNC = 'mt-sync';
const announce = (keys, old) => {
  const changes = Object.fromEntries(keys.map(key => [key, {oldValue:old?.[key], newValue:GM_getValue(key)}]));
  queueMicrotask(() => watchers.forEach(watch => watch(changes, 'local')));
};
const write = (wanted, next) => {
  const old = Object.fromEntries(wanted.map(key => [key, GM_getValue(key)]));
  const keys = wanted.filter(key => JSON.stringify(old[key]) !== JSON.stringify(next[key]));
  for (const key of keys) if (next[key] === undefined) GM_deleteValue(key); else GM_setValue(key, next[key]);
  if (!keys.length) return;
  // Other tabs are told once per write, and only which keys changed.
  GM_setValue(SYNC, {id:crypto.randomUUID(), keys});
  announce(keys, old);
};
const list = keys => Array.isArray(keys) ? keys : [keys];
const chrome = {
  runtime: {
    id: 'userscript',
    onMessage: {addListener: handler => handlers.push(handler)},
    sendMessage: async message => {
      // The userscript manager updates the script itself, and there is no development reload.
      if (message.action === 'update') return {result:{offer:null, announce:false}};
      if (message.action === 'devCheck') return {result:{ok:true, development:false}};
      const sender = {tab:{id:0}, frameId:0, url:location.href};
      return new Promise(resolve => {
        const pending = handlers.map(handler => handler(plain(message), sender, answer => resolve(plain(answer))));
        if (!pending.includes(true)) resolve(null);
      });
    },
  },
  // The script already shares the page's world, so the function is simply called.
  scripting: {executeScript: async ({func, args = []}) => [{result:plain(await func(...plain(args)))}]},
  storage: {
    local: {
      get: async keys => Object.fromEntries(list(keys).map(key => [key, GM_getValue(key)]).filter(([, value]) => value !== undefined).map(([key, value]) => [key, plain(value)])),
      set: async values => { const next = plain(values); write(Object.keys(next), next); },
      remove: async keys => write(list(keys), {}),
      getBytesInUse: async keys => {
        const encoder = new TextEncoder();
        return list(keys).reduce((sum, key) => {
          const value = GM_getValue(key);
          return value === undefined ? sum : sum + encoder.encode(key + JSON.stringify(value)).length;
        }, 0);
      },
    },
    onChanged: {addListener: watch => watchers.push(watch)},
  },
};
GM_addValueChangeListener(SYNC, (_name, _old, sync, remote) => { if (remote && sync) announce(sync.keys); });
const importScripts = () => {};
// The extension has one background for all tabs; here each tab has its own, so writes take turns.
const inTurn = task => (...args) => navigator.locks ? navigator.locks.request('mt-library', () => task(...args)) : task(...args);
