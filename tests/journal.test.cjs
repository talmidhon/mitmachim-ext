const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup() {
  const stored = {}; let handler, account = 7;
  const chrome = {
    storage: {local: {
      async get(keys) { return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key, structuredClone(stored[key])])); },
      async set(values) { await new Promise(r=>setTimeout(r,2)); Object.assign(stored, structuredClone(values)); },
    }},
    action:{onClicked:{addListener(){}}},
    runtime:{onMessage:{addListener(fn){handler=fn;}}},
    scripting:{async executeScript({args}) { return [{result:args[0]==='context'?{uid:account}:{ok:true}}]; }},
  };
  vm.runInNewContext(fs.readFileSync('extension/library.js','utf8') + fs.readFileSync('extension/background.js','utf8'), {chrome, URL, Date, importScripts(){}, crypto:require('node:crypto'), fetch:async()=>{throw Error('offline');}});
  const sender={tab:{id:1},frameId:0,url:'https://mitmachim.top/unread'};
  return {stored, setAccount(value){account=value;}, send(message,url=sender.url) {return new Promise(resolve=>handler(message,{...sender,url},resolve));}};
}
test('concurrent topic actions preserve every skipped entry and account isolation', async()=>{
  const app=setup();
  await Promise.all(Array.from({length:10},(_,index)=>app.send({action:'unfollow',uid:7,tid:String(index+1),title:`Topic ${index}`})));
  assert.equal(new Set(app.stored['skipIndex:7']).size,10);
  assert.ok(app.stored['skipIndex:7'].every(tid=>app.stored[`skip:7:${tid}`].tid===tid));
  await app.send({action:'unfollow',uid:8,tid:'20',title:'Other account'});
  assert.equal(app.stored['skipIndex:7'].length,10); assert.equal(app.stored['skipIndex:8'].length,1);
});
test('mute cancellation is recorded and verifies the current account',async()=>{
  const app=setup(); const until=Date.now()+86400000;
  await app.send({action:'follow',uid:7,tid:'42',title:'A thread',until});
  assert.equal(app.stored['muted:7']['42'].until,until);
  assert.equal(app.stored['skip:7:42'].kind,'mute');
  app.setAccount(8);
  assert.equal((await app.send({action:'cancelMute',uid:7,tid:'42'})).error,true);
  assert.ok(app.stored['muted:7']['42']);
  app.setAccount(7);
  await app.send({action:'cancelMute',uid:7,tid:'42'});
  assert.equal(app.stored['muted:7']['42'],undefined);
  assert.equal(app.stored['skip:7:42'].kind,'cancelMute');
});
test('each forum keeps its own settings and records',async()=>{
  const app=setup(), other='https://forum.example/unread';
  const save=(url,keepRead)=>app.send({action:'library',uid:7,operation:'saveSettings',request:{keepRead}},url);
  await save(undefined,50);await save(other,500);
  assert.equal(app.stored['settings:7'].keepRead,50);assert.equal(app.stored['settings:7@https://forum.example'].keepRead,500);
  await app.send({action:'unfollow',uid:7,tid:'3',title:'x'},other);
  assert.equal(app.stored['skip:7:3'],undefined);assert.ok(app.stored['skip:7@https://forum.example:3']);
});
