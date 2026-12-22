const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {source} = require('../scripts/userscript.cjs');

// The adapter with the extension's real background and library, on a fake userscript manager and forum.
function start({store = new Map(), user = 7, fetch = async () => ({ok:true, json:async () => ({status:{code:'ok'}})})} = {}) {
  let sync;
  const page = {app:{user:{uid:user}}, config:{csrf_token:'token'}, ajaxify:{data:{topics:[{tid:42, unread:true, category:{cid:10, name:'כללי'}}]}}};
  const context = vm.createContext({
    unsafeWindow:page, fetch, URL, URLSearchParams, TextEncoder, AbortController, AbortSignal, setTimeout, clearTimeout, queueMicrotask, console,
    crypto:globalThis.crypto, navigator:{language:'he'}, location:{href:'https://mitmachim.top/unread', origin:'https://mitmachim.top', pathname:'/unread'},
    GM_getValue:key => structuredClone(store.get(key)), GM_setValue:(key, value) => store.set(key, structuredClone(value)), GM_deleteValue:key => store.delete(key),
    GM_addValueChangeListener:(_key, listener) => { sync = listener; },
  });
  const adapter = fs.readFileSync('userscript/adapter.js', 'utf8');
  const files = ['library.js', 'native-main.js', 'background.js'].map(name => fs.readFileSync('extension/' + name, 'utf8')).join('\n');
  const chrome = vm.runInContext(`${adapter}\n(window => {${files}\n})(unsafeWindow); chrome`, context);
  const send = message => chrome.runtime.sendMessage({uid:7, ...message}).then(answer => JSON.parse(JSON.stringify(answer)));
  const library = (operation, request = {}) => send({action:'library', operation, request});
  return {chrome, store, send, library, remote:value => sync('mt-sync', undefined, value, true)};
}

test('the built userscript is valid, and declares what it uses', () => {
  const code = source(), header = code.slice(0, code.indexOf('==/UserScript=='));
  new vm.Script(code);
  const version = JSON.parse(fs.readFileSync('extension/manifest.json', 'utf8')).version;
  assert.match(header, new RegExp(`@version +${version.replaceAll('.', '\\.')}\n`));
  assert.match(header, /@match +https:\/\/mitmachim\.top\/\*/);
  for (const used of new Set(code.match(/\bGM_\w+/g))) assert.match(header, new RegExp(`@grant +${used}\n`), used);
  // Nothing of the script is left on the forum's own window.
  assert.ok(!/globalThis\.\w+\s*=[^=]/.test(code));
});

test('every browser API the shared files call exists in the adapter', () => {
  const {chrome} = start();
  const manifest = JSON.parse(fs.readFileSync('extension/manifest.json', 'utf8'));
  const page = manifest.content_scripts.flatMap(entry => entry.js || []);
  for (const name of [...page, 'library.js', 'native-main.js']) {
    for (const [, path] of fs.readFileSync('extension/' + name, 'utf8').matchAll(/\bchrome\.([\w.]+)/g)) {
      assert.notEqual(path.split('.').reduce((value, key) => value?.[key], chrome), undefined, `${name}: chrome.${path}`);
    }
  }
});

test('projects are saved, counted and kept for the next visit', async () => {
  const first = start();
  const {result:{project}} = await first.library('createProject', {name:'לימודים'});
  await first.library('saveTopics', {projectId:project.id, topics:[{tid:'42', title:'נושא', cid:'10', categoryName:'כללי'}]});
  assert.ok((await first.library('usage')).result.sizes.projects > 0);
  const next = start({store:first.store});
  assert.equal((await next.library('savedPage', {projectId:project.id})).result.items[0].title, 'נושא');
  await next.library('clear', {kind:'projects'});
  assert.deepEqual((await next.library('projects')).result.items, []);
});

test('marking as read goes to the forum with its token, and is recorded', async () => {
  const calls = [];
  const {send, library} = start({fetch:async (url, options) => { calls.push([url, options.method, options.headers['x-csrf-token']]); return {ok:true, json:async () => ({status:{code:'ok'}})}; }});
  assert.deepEqual(await send({action:'read', tid:'42', title:'נושא'}), {result:{ok:true}});
  assert.deepEqual(calls, [['/api/v3/topics/42/read', 'PUT', 'token']]);
  assert.equal((await library('skippedPage')).result.items[0].kind, 'read');
});

test('a refused request and a switched account are errors, and nothing is recorded', async () => {
  const refused = start({fetch:async () => ({ok:false, status:403})});
  assert.deepEqual(await refused.send({action:'read', tid:'42'}), {error:true});
  assert.equal((await refused.library('skippedPage')).result.total, 0);
  const switched = start({user:8});
  assert.deepEqual(await switched.library('projects'), {error:true});
});

test('page and other tabs hear of a change once, and unchanged values are silent', async () => {
  const {chrome, store, remote} = start(), heard = [];
  chrome.storage.onChanged.addListener((changes, area) => heard.push([area, Object.keys(changes).join()]));
  await chrome.storage.local.set({a:1, b:2});
  await chrome.storage.local.set({a:1, b:3});
  await chrome.storage.local.set({a:1});
  await new Promise(setImmediate);
  assert.deepEqual(heard, [['local', 'a,b'], ['local', 'b']]);
  assert.deepEqual([...store.get('mt-sync').keys], ['b']);
  remote({id:'x', keys:['a']});
  await new Promise(setImmediate);
  assert.deepEqual(heard.at(-1), ['local', 'a']);
});

test('the script leaves updates to its manager', async () => {
  const {send} = start();
  assert.deepEqual(await send({action:'update'}), {result:{offer:null, announce:false}});
  assert.deepEqual(await send({action:'devCheck'}), {result:{ok:true, development:false}});
});
