const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
test('development builds reload once per revision and refresh only forum tabs', async()=>{
  let revision='first', reloads=0;
  const stored={}, refreshed=[];
  const chrome={
    storage:{local:{async get(key){return {[key]:stored[key]};},async set(v){Object.assign(stored,v);},async remove(key){delete stored[key];}}},
    runtime:{getURL:file=>`chrome-extension://test/${file}`,reload(){reloads++;},onMessage:{addListener(){}}},
    action:{onClicked:{addListener(){}}},
    tabs:{async query(filter){assert.equal(filter.url,'https://mitmachim.top/*');return[{id:42}];},async reload(id){refreshed.push(id);}},
  };
  const context=vm.createContext({chrome,URL,importScripts(){},fetch:async()=>({json:async()=>({development:true,revision})})});
  vm.runInContext(fs.readFileSync('extension/background.js','utf8'),context);
  await vm.runInContext('checkDevelopmentBuild()',context);
  assert.equal(stored.devBuild,'first');assert.equal(reloads,0);
  revision='second';await vm.runInContext('checkDevelopmentBuild()',context);
  assert.equal(reloads,1);assert.equal(stored.devRefreshPending,true);
  await vm.runInContext('checkDevelopmentBuild()',context);assert.equal(reloads,1);
  await vm.runInContext('resumeDevelopmentRefresh()',context);
  assert.deepEqual(refreshed,[42]);assert.equal(stored.devRefreshPending,undefined);
});
