const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const texts = require('../tools/Build-Texts.cjs');

test('texts.js matches the language files', () => assert.ok(texts.current()));

test('every text key used in the code exists', () => {
  const context = vm.createContext({});
  for (const file of ['Kit/kit-texts.js', 'texts.js', 'i18n.js']) vm.runInContext(fs.readFileSync('extension/' + file, 'utf8'), context);
  const code = fs.readdirSync('extension').filter(name => /\.(js|html)$/.test(name) && name !== 'texts.js').map(name => fs.readFileSync('extension/' + name, 'utf8')).join('\n');
  const keys = [...code.matchAll(/\bt\('([\w.]+)'[,)]|data-text="(\w+)"/g)].map(found => found[1] || found[2]);
  assert.ok(keys.length > 50);
  for (const key of keys) assert.notEqual(context.MT.t(key), key, key);
});

test('only a forum tab can ask for the update check, and its answer is passed on', async () => {
  let listener, asked = [];
  const chrome = {runtime: {onMessage: {addListener: fn => { listener = fn; }}, getURL: name => name}, storage: {local: {get: async () => ({})}}};
  vm.runInNewContext(fs.readFileSync('extension/background.js', 'utf8'), {chrome, URL, importScripts(){}, KitUpdate: {check: async options => { asked.push(options); return {offer: null, announce: false}; }}});
  listener({action: 'update'}, {}, () => assert.fail());
  assert.equal(asked.length, 0);
  const result = await new Promise(resolve => listener({action: 'update', language: 'he', announce: 'yes'}, {tab: {id: 1}, frameId: 0, url: 'https://mitmachim.top/unread'}, resolve));
  assert.equal(JSON.stringify(result), '{"result":{"offer":null,"announce":false}}');
  assert.equal(JSON.stringify(asked), '[{"language":"he","announce":false}]');
});
