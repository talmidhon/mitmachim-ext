const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
test('requests use authenticated account, fixed routes and CSRF; failures propagate', async () => {
  let handler, call;
  const context = {
    URL, chrome: { storage: {local: {get: async () => ({}), set: async () => {}}}, action: {onClicked: {addListener() {}}}, runtime: { onMessage: { addListener(fn) { handler = fn; } } }, scripting: {
      async executeScript(spec) { call = spec; return [{result: {ok: true}}]; }
    } }
  };
  vm.runInNewContext(fs.readFileSync('extension/library.js', 'utf8') + fs.readFileSync('extension/background.js', 'utf8'), {...context,importScripts(){},crypto:require('node:crypto')});
  const sender = {tab: {id: 5}, frameId: 0, url: 'https://mitmachim.top/unread'};
  const result = await new Promise(resolve => handler({action:'read',tid:'42',uid:7}, sender, resolve));
  assert.equal(result.result.ok, true); assert.equal(call.world, 'MAIN');
  const page = {window:{app:{user:{uid:7}},config:{csrf_token:'test-token'}}, AbortController, setTimeout, clearTimeout};
  let request;
  page.fetch = async (url, init) => { request = {url, init}; return {ok:true,json:async()=>({status:{code:'ok'}})}; };
  const execute = vm.runInNewContext(`(${call.func.toString()})`, page);
  await execute('read','42',7);
  assert.equal(request.url, '/api/v3/topics/42/read'); assert.equal(request.init.method,'PUT');
  assert.equal(request.init.headers['x-csrf-token'],'test-token');
  await execute('unfollow','42',7); assert.equal(request.url,'/api/v3/topics/42/ignore'); assert.equal(request.init.method,'PUT');
  await execute('follow','42',7); assert.equal(request.url,'/api/v3/topics/42/follow'); assert.equal(request.init.method,'PUT');
  await assert.rejects(execute('read','42',8), /account-changed/);
  page.fetch = async () => ({ok:false,status:403});
  await assert.rejects(execute('read','42',7), /http-403/);
  call = null; handler({action:'purge',tid:'42'},sender,()=>{}); assert.equal(call,null);
  handler({action:'read',tid:'../all'},sender,()=>{}); assert.equal(call,null);
});
