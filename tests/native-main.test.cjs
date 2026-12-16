const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function fixture(fetcher){
 const renders=[];
 const site={app:{user:{uid:7},parseAndTranslate(name,data,done){renders.push({name,data});done('<native-template/>');}},ajaxify:{data:{topics:[]}},config:{},jQuery(){throw Error('unexpected jquery operation');}};
 const document={createElement(){return {content:{textContent:''},set innerHTML(value){this.content.textContent=value.replace(/<[^>]*>/g,'');}};}};
 const context=vm.createContext({window:site,document,AbortSignal,fetch:fetcher});
 vm.runInContext(fs.readFileSync('extension/native-main.js','utf8'),context);
 return {run:context.MTNativeMain,site,renders};
}
test('native adapter uses installed forum partials rather than constructing replacement markup',async()=>{
 const {run,renders}=fixture();
 await run(7,'render',{part:'bar'});
 await run(7,'render',{part:'selector',label:'Projects',value:'p1',items:[{id:'p1',name:'<img src=x onerror=alert(1)>'}]});
 await run(7,'render',{part:'pager',pagination:{currentPage:2}});
 await run(7,'render',{part:'navigation',items:[{href:'/#projects',name:'Projects',icon:'fa-folder-o'}]});
 assert.deepEqual(renders.map(item=>item.name),['partials/topic-list-bar','partials/category/selector-dropdown-left','partials/paginator','partials/sidebar-left','partials/mobile-nav']);
 assert.equal(renders[1].data.categoryItems[0].name,'&lt;img src=x onerror=alert(1)&gt;');
 assert.equal(renders[1].data.hideAll,true);
 await assert.rejects(run(8,'render',{part:'bar'}),/account-changed/);
 await assert.rejects(run(7,'render',{part:'arbitrary-template'}),/unsupported-native-part/);
});
test('native topics fetch read-only metadata with two workers and render the actual topic-list partial',async()=>{
 let active=0,peak=0;const urls=[];
 const {run,renders}=fixture(async url=>{
  urls.push(url);peak=Math.max(peak,++active);await new Promise(resolve=>setImmediate(resolve));active--;
  const tid=Number(url.split('/').pop());
  return {ok:true,json:async()=>({response:url.startsWith('/api/v3/')?{tid,uid:7,cid:10,title:'Topic',timestamp:1,postcount:2}: {timestamp:2,user:{uid:7,username:'Author'},category:{cid:10,name:'Category'},content:'<b>safe excerpt</b>'}})};
 });
 const result=await run(7,'topics',{items:Array.from({length:8},(_,i)=>({tid:String(i+1),unread:true}))});
 assert.equal(peak,2);assert.ok(urls.length<=10);assert.ok(urls.every(url=>/^\/api\/(v3\/topics|user\/uid)\/\d+$/.test(url)));const asked=urls.length;
 assert.equal(renders.at(-1).name,'partials/topics_list');assert.equal(renders.at(-1).data.topics.length,8);
 assert.equal(Object.keys(renders.at(-1).data.topics[0].teaser).length,0);assert.equal(result.states.length,8);
 await run(7,'topics',{items:[{tid:'1',unread:false}]});assert.equal(urls.length,asked);assert.equal(renders.at(-1).data.topics[0].unread,false);
 await assert.rejects(run(7,'topics',{items:Array.from({length:31},()=>({tid:'1'}))}),/invalid-topic-page/);
});
test('native topic failures retain ids and account changes prevent rendering under another account',async()=>{
 const {run}=fixture(async()=>({ok:false}));
 const result=await run(7,'topics',{items:[{tid:'42'}]});assert.deepEqual(Array.from(result.unavailable),['42']);
 const changed=fixture(async()=>{changed.site.app.user.uid=8;return {ok:true,json:async()=>({})};});
 await assert.rejects(changed.run(7,'topics',{items:[{tid:'42'}]}),/account-changed/);
});
test('native cache compacts metadata and stays bounded across pages',async()=>{
 const {run,site,renders}=fixture();
 for(let page=0;page<4;page++){
  site.ajaxify.data.topics=Array.from({length:30},(_,i)=>({tid:page*30+i+1,unread:true,title:'Topic',body:'not cached',teaser:{content:'x'.repeat(2000)},user:{uid:7,email:'not cached'}}));
  await run(7,'topics',{items:site.ajaxify.data.topics.map(topic=>({tid:String(topic.tid)}))});
 }
 assert.equal(site.__mtNativeTopics.topics.size,60);
 const topic=renders.at(-1).data.topics[0];assert.equal(topic.body,undefined);assert.equal(topic.user.email,undefined);assert.equal(Object.keys(topic.teaser).length,0);
});

test('native project picker supports both legacy asynchronous and returned-modal forum versions',async()=>{
 for(const returnsModal of [false,true]){
  let modalNode,observe,submit,hidden,created=false;
  const selection={html(value){if(value===undefined)return 'native label';return this;},prepend(){return this;}};
  const modal={jquery:'forum',attr(){return this;},one(_event,callback){hidden=callback;return this;},find(){return selection;},get(){return {querySelector(){return null;}};},modal(){hidden?.();}};
  const doc={body:{},querySelectorAll(){return modalNode?[modalNode]:[];},createElement(){created=true;return {addEventListener(){}};}};
  const jq=value=>value===modalNode?modal:{find(){return selection;}};
  const site={jQuery:jq,app:{user:{uid:7},parseAndTranslate(_name,_data,done){done('<native-selector/>');},async require(){return {modal(options){submit=options.onSubmit;modalNode={querySelector(){return {textContent:'Save'};}};queueMicrotask(()=>observe());setImmediate(()=>submit({cid:'p1'}));return returnsModal?modal:undefined;}};}}};
  const context=vm.createContext({window:site,document:doc,MutationObserver:class{constructor(callback){observe=callback;}observe(){}disconnect(){}},setTimeout,clearTimeout});
  vm.runInContext(fs.readFileSync('extension/native-main.js','utf8'),context);
  const result=await context.MTNativeMain(7,'pickProject',{title:'Save',label:'Project',createLabel:'New',items:[{id:'p1',name:'Project'}]});
  assert.equal(result.projectId,'p1');assert.equal(created,true);
 }
});

test('workspace category filtering delegates multi-selection and close behavior to categoryFilter',async()=>{
 const {run,site,renders}=fixture();
 await run(7,'render',{part:'categoryFilter',items:[{id:'10',name:'A'},{id:'20',name:'B'}],cids:['10','20']});
 assert.equal(renders.at(-1).name,'partials/category/filter-dropdown-left');
 assert.ok(renders.at(-1).data.categoryItems.every(item=>item.selected));
 const events=[];let nativeOptions;
 const node={dataset:{mtItems:'[{"id":"10","name":"A"}]',mtCids:'["10","20"]'},dispatchEvent(event){events.push(JSON.parse(event.detail));}};
 const root={closest(){return true;},querySelectorAll(query){return query==='[data-mt-native-filter]'?[node]:[];},querySelector(){return null;}};
 const context=vm.createContext({window:site,document:{getElementById(){return root;}},CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}}});
 site.jQuery=()=>({find(){return {timeago(){}};}});
 site.app.require=async()=>[{}, {}, {}, {init(_node,options){nativeOptions=options;}}];
 vm.runInContext(fs.readFileSync('extension/native-main.js','utf8'),context);
 await context.MTNativeMain(7,'hydrate',{id:'mt-workspace'});
 assert.deepEqual(Array.from(nativeOptions.selectedCids),['10','20']);
 nativeOptions.onHidden({changed:false,selectedCids:['10']});assert.equal(events.length,0);
 nativeOptions.onHidden({changed:true,selectedCids:['20']});assert.deepEqual(events,[{cids:['20']}]);
});
test('a refusal for too many requests stops further fetching',async()=>{
 let calls=0;const {run}=fixture(async()=>{calls++;return {ok:false,status:429};});
 const items=Array.from({length:10},(_,i)=>({tid:String(i+1)}));
 const result=await run(7,'topics',{items});assert.equal(result.unavailable.length,10);assert.ok(calls<=2);
 await run(7,'topics',{items});assert.ok(calls<=2);
});
test('stored details are shown without asking the forum again',async()=>{
 let calls=0;const {run,renders}=fixture(async()=>{calls++;return {ok:false};});
 const cached={at:Date.now()-1000,data:{tid:'5',title:'Kept',user:{},category:{},teaser:{}}};
 const fresh=await run(7,'topics',{items:[{tid:'5',cached}],maxAge:36e5});assert.equal(calls,0);assert.equal(renders.at(-1).data.topics[0].title,'Kept');assert.equal(fresh.fresh.length,0);
 const old=await run(7,'topics',{items:[{tid:'6',cached:{at:0,data:{...cached.data,tid:'6'}}}],maxAge:1});assert.equal(calls,1);assert.equal(old.unavailable.length,0);
});
test('live checks happen only as often as chosen',async()=>{
 const urls=[];const {run,renders}=fixture(async url=>{urls.push(url);return {ok:true,json:async()=>({response:url.includes('teaser')?{user:{uid:7},content:'<b>hi</b>'}:{uid:7,title:'New'}})};});
 const cached={at:Date.now()-5000,data:{tid:'9',title:'Kept',user:{},category:{}}};
 await run(7,'topics',{items:[{tid:'9',cached}],maxAge:1e15});assert.equal(urls.length,0);
 const result=await run(7,'topics',{items:[{tid:'9',cached}],maxAge:1e15,teaserAge:864e5});assert.deepEqual(urls,['/api/topic/teaser/9']);assert.equal(renders.at(-1).data.topics[0].teaser.content,'hi');assert.equal(result.fresh[0].at,cached.at);
 await run(7,'topics',{items:[{tid:'9',cached}],maxAge:0});assert.ok(urls.includes('/api/v3/topics/9'));
});
test('titles only asks the forum for nothing',async()=>{
 let calls=0;const {run,renders}=fixture(async()=>{calls++;return {ok:false};});
 const result=await run(7,'topics',{titlesOnly:true,items:[{tid:'3',cid:'2',title:'<i>x</i>',categoryName:'Cat'}]});
 assert.equal(calls,0);assert.equal(result.fresh.length,0);assert.equal(renders.at(-1).data.topics[0].title,'&#60;i&#62;x&#60;/i&#62;');
});
