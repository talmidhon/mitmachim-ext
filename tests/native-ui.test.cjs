const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
async function bridge() {
  let listener,spec;
  const chrome={storage:{local:{get:async()=>({})}},runtime:{onMessage:{addListener(fn){listener=fn;}}},action:{onClicked:{addListener(){}}},scripting:{async executeScript(value){spec=value;return[{result:{ok:true}}];}}};
  vm.runInNewContext(fs.readFileSync('extension/background.js','utf8'),{chrome,URL,importScripts(){}});
  await new Promise(resolve=>listener({action:'ui',operation:'view',request:{active:true}},{tab:{id:1},frameId:0,url:'https://mitmachim.top/unread'},resolve));
  return spec.func.toString();
}
test('full content view pauses and restores native paging without enabling it for pagination users',async()=>{
  const source=await bridge(),callbacks=[],handlers=new Map();
  const original=()=>{},scroll={init(fn){callbacks.push(fn);}};
  const events={off(key){handlers.delete(key);return this;},on(key,fn){handlers.set(key,fn);return this;}};
  const site={app:{async require(names){assert.deepEqual(Array.from(names),['forum/infinitescroll','topicList']);return[scroll,{loadMoreTopics:original}];}},jQuery(){return events;},config:{usePagination:false}};
  const execute=vm.runInNewContext(`(${source})`,{window:site,location:{pathname:'/unread',hash:'#mt-projects/p1'},setTimeout,clearTimeout});
  assert.equal((await execute('view',{active:true})).ok,true);assert.equal(callbacks.length,1);assert.notEqual(callbacks[0],original);
  handlers.get('action:ajaxify.end.mtWorkspace')();assert.equal(callbacks.length,2);
  await execute('view',{active:false,restore:true});assert.equal(callbacks.at(-1),original);assert.equal(handlers.size,0);
  site.config.usePagination=true;const before=callbacks.length;
  await execute('view',{active:true});assert.equal(callbacks.length,before);
});
test('independent home-shell views do not initialize unread paging',async()=>{
  const source=await bridge();let requested=false;
  const site={ajaxify:{data:{template:{name:'categories'}}},app:{async require(){requested=true;throw Error('unnecessary paging module');}}};
  const execute=vm.runInNewContext(`(${source})`,{window:site,location:{pathname:'/',hash:'#mt-projects/p1'},setTimeout,clearTimeout});
  assert.equal((await execute('view',{active:true})).ok,true);assert.equal(requested,false);
});

test('read-state backfill only reads bounded unread pages and never guesses missing topics as read',async()=>{
  let listener,spec;
  const chrome={storage:{local:{get:async()=>({})}},runtime:{onMessage:{addListener(fn){listener=fn;}}},action:{onClicked:{addListener(){}}},scripting:{async executeScript(value){spec=value;return[{result:{items:[]}}];}}};
  vm.runInNewContext(fs.readFileSync('extension/background.js','utf8'),{chrome,URL,importScripts(){}});
  await new Promise(resolve=>listener({action:'readStatus',uid:7,tids:['42','43','99'],cids:['10']},{tab:{id:1},frameId:0,url:'https://mitmachim.top/#mt-projects'},resolve));
  const requests=[],site={app:{user:{uid:7}}};
  const run=vm.runInNewContext(`(${spec.func.toString()})`,{window:site,URLSearchParams,AbortSignal,fetch:async(url,options)=>{
    requests.push({url,options});const page=new URL(url,'https://mitmachim.top').searchParams.get('page');
    return {ok:true,json:async()=>({topics:[{tid:page==='1'?'42':'43'}],pageCount:2})};
  }});
  const result=await run(7,['42','43','99'],['10']);assert.equal(result.items.length,2);assert.ok(result.items.every(item=>item.unread===true));
  assert.equal(requests.length,2);assert.ok(requests.every(request=>request.url.startsWith('/api/unread?')&&!request.options.method));
  await assert.rejects(run(8,['42'],[]),/account-changed/);
});

test('native navigation canonicalizes root hashes and preserves the latest click during a pending page',async()=>{
  const source=await bridge(),handlers=new Map(),events=[],addresses=[],go=[];
  const loc={pathname:'/recent',hash:'#mt-projects'};
  const jq=()=>({on(key,fn){handlers.set(key,fn);return this;}});jq.fn={};
  const doc={addEventListener(key,fn){handlers.set('document:'+key,fn);},documentElement:{dataset:{}},getElementById(){return null;},querySelectorAll(){return[];},dispatchEvent(event){events.push(event.type);}};
  const site={jQuery:jq,addEventListener(key,fn){handlers.set(key,fn);},ajaxify:{go(hash){go.push(hash);}}};
  const execute=vm.runInNewContext(`(${source})`,{window:site,document:doc,location:loc,history:{state:{url:'#mt-projects'},replaceState(_state,_title,url){addresses.push(url);}},queueMicrotask:fn=>fn(),Event,setTimeout});
  await execute('connect',{});
  handlers.get('action:ajaxify.end.mtNative')({}, {url:'#mt-projects'});
  assert.equal(addresses.at(-1),'/#projects');assert.equal(events.length,1);
  handlers.get('action:ajaxify.start.mtNative')();loc.hash='#mt-skipped';handlers.get('hashchange')();loc.hash='';
  handlers.get('action:ajaxify.end.mtNative')({}, {url:'recent'});
  assert.deepEqual(go,['#mt-skipped']);assert.equal(events.length,1);assert.equal(doc.documentElement.dataset.mtPageLoading,'true');
  handlers.get('action:ajaxify.end.mtNative')({}, {url:'#mt-skipped'});
  assert.equal(addresses.at(-1),'/#skipped');assert.equal(events.length,2);
  handlers.get('action:ajaxify.start.mtNative')();handlers.get('document:click')({button:0,target:{closest(){return {hash:'#mt-skipped',matches(){return true;}};}}});
  handlers.get('action:ajaxify.end.mtNative')({}, {url:'recent'});assert.equal(go.at(-1),'#mt-skipped');assert.equal(go.length,2);
});
