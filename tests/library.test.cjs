const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function library(seed={}) {
  const data=structuredClone(seed),reads=[];
  const local={
    async get(input){assert.ok(input!==undefined && input!==null,'must not load all storage');const keys=Array.isArray(input)?input:[input];reads.push(keys);return Object.fromEntries(keys.map(key=>[key,structuredClone(data[key])]));},
    async set(values){Object.assign(data,structuredClone(values));},async remove(keys){for(const key of [].concat(keys))delete data[key];},
    async getBytesInUse(keys){return keys.reduce((sum,key)=>sum+(data[key]===undefined?0:JSON.stringify(data[key]).length),0);},
  };
  const context=vm.createContext({chrome:{storage:{local}},crypto:require('node:crypto')});
  vm.runInContext(fs.readFileSync('extension/library.js','utf8'),context);
  return {store:context.MTLibrary,data,reads};
}
test('projects save metadata without marking read; category/project pages and account isolation',async()=>{
  const {store,data}=library();
  const first=(await store.dispatch(7,'createProject',{name:'לימודים'})).project;
  const second=(await store.dispatch(7,'createProject',{name:'עבודה'})).project;
  await store.dispatch(7,'saveTopics',{projectId:first.id,topics:[{tid:'42',title:'A',cid:'10',categoryName:'מחשבים'},{tid:'43',title:'B',cid:'20',categoryName:'מדריכים'}]});
  assert.equal(data['muted:7'],undefined);assert.equal(data['skipIndex:7'],undefined);
  let page=await store.dispatch(7,'savedPage',{projectId:first.id,cid:'10'});
  assert.equal(page.total,1);assert.equal(page.items[0].title,'A');
  assert.equal((await store.dispatch(8,'savedPage',{})).total,0);
  await store.dispatch(7,'saveTopics',{projectId:second.id,topics:[{tid:'42',title:'A',cid:'10'}]});
  assert.equal((await store.dispatch(7,'savedPage',{projectId:first.id})).total,1);
  assert.deepEqual(Array.from((await store.dispatch(7,'projectIds',{projectId:second.id})).ids),['42']);
  await store.dispatch(7,'removeSaved',{tid:'42'});assert.equal(data['saved:7:42'],undefined);
  await assert.rejects(store.dispatch(7,'saveTopics',{projectId:'missing',topics:[{tid:'42'}]}));
});
test('10,000 saved topics load only one bounded page of records; no history reads',async()=>{
  const seed={'savedIndex:7':[]};
  for(let index=1;index<=10000;index++){
    seed['savedIndex:7'].push({tid:String(index),projectId:'p',cid:'10'});
    seed[`saved:7:${index}`]={tid:String(index),title:`Topic ${index}`,projectId:'p',cid:'10'};
  }
  const {store,reads}=library(seed);
  const result=await store.dispatch(7,'savedPage',{projectId:'p',offset:100,limit:30});
  assert.equal(result.total,10000);assert.equal(result.items.length,30);assert.equal(result.items[0].tid,'101');
  const records=reads.flat().filter(key=>key.startsWith('saved:'));
  assert.equal(records.length,30);assert.ok(!reads.flat().some(key=>key.startsWith('history:') || key.startsWith('event:')));
  const capped=await store.dispatch(7,'savedPage',{projectId:'p',limit:100000});assert.equal(capped.items.length,50);
});
test('legacy import happens once; explicit mark-read preserves an active mute',async()=>{
  const {store,data,reads}=library({'history:7':[{tid:'9',title:'Old',kind:'unfollow',at:1}],'muted:7':{'42':{title:'Muted',until:Date.now()+100000}}});
  let page=await store.dispatch(7,'skippedPage',{});assert.equal(page.total,2);
  const before=reads.flat().filter(key=>key==='history:7').length;
  await store.dispatch(7,'skippedPage',{});
  assert.equal(reads.flat().filter(key=>key==='history:7').length,before);
  await store.record(7,{action:'read',tid:'42',title:'Muted'});
  assert.ok(data['muted:7']['42']);assert.equal(data['skip:7:42'].kind,'mute');
  await store.record(7,{action:'cancelMute',tid:'42'});
  assert.equal(data['muted:7']['42'],undefined);assert.equal(data['skip:7:42'].kind,'cancelMute');
  page=await store.dispatch(7,'skippedPage',{});assert.equal(page.total,2);assert.ok(!Object.keys(data).some(key=>key.startsWith('event')));
});

test('native read state overrides a saved snapshot without changing project membership or history',async()=>{
  const {store,data,reads}=library({'projects:7':[{id:'p',name:'Project'}]});
  await store.dispatch(7,'saveTopics',{projectId:'p',topics:[{tid:'42',title:'Saved',unread:true}]});
  assert.equal((await store.dispatch(7,'savedPage',{})).items[0].unread,true);
  await store.dispatch(7,'observeRead',{items:[{tid:'42',unread:false}]});
  const item=(await store.dispatch(7,'savedPage',{})).items[0];
  assert.equal(item.unread,false);assert.equal(item.projectId,'p');assert.equal(data['saved:7:42'].unread,true);
  assert.equal(data['skipIndex:7'],undefined);assert.equal((await store.dispatch(8,'savedPage',{})).total,0);
  assert.ok(!reads.flat().some(key=>key.startsWith('history:')));
});

test('native category filters apply multiple categories across projects without loading other records',async()=>{
 const {store,reads}=library({'savedIndex:7':[{tid:'1',cid:'10',projectId:'p'},{tid:'2',cid:'20',projectId:'p'},{tid:'3',cid:'30',projectId:'p'},{tid:'4',cid:'10',projectId:'q'}],'saved:7:1':{tid:'1',cid:'10'},'saved:7:2':{tid:'2',cid:'20'},'saved:7:3':{tid:'3',cid:'30'}});
 const result=await store.dispatch(7,'savedPage',{projectId:'p',cids:['10','20']});
 assert.equal(result.total,2);assert.deepEqual(Array.from(result.items,item=>item.tid),['1','2']);
 assert.ok(!reads.flat().includes('saved:7:3'));assert.ok(!reads.flat().includes('saved:7:4'));
});
test('skipped category metadata migrates once and ignore keeps its own history while clearing mute',async()=>{
 const {store,data,reads}=library({'libraryImported:7':true,'skipIndex:7':['1','2','3'],'skip:7:1':{tid:'1',cid:'10',categoryName:'A',kind:'unfollow'},'skip:7:2':{tid:'2',cid:'20',categoryName:'B',kind:'mute'},'skip:7:3':{tid:'3',cid:'30',categoryName:'C',kind:'read'},'muted:7':{'2':{until:Date.now()+10000}}});
 assert.equal((await store.dispatch(7,'skippedCategories')).items.length,3);reads.length=0;
 const result=await store.dispatch(7,'skippedPage',{cids:['10','20']});
 assert.deepEqual(Array.from(result.items,item=>item.tid),['1','2']);assert.ok(!reads.flat().includes('skip:7:3'));
 await store.record(7,{action:'ignore',tid:'2',cid:'20',categoryName:'B'});assert.equal(data['skip:7:2'].kind,'ignore');assert.equal(data['muted:7']['2'],undefined);
 await store.record(7,{action:'follow',tid:'2'});assert.equal(data['skip:7:2'].kind,'follow');
 await store.record(7,{action:'ignore',tid:'4',cid:'40',categoryName:'D'});assert.equal((await store.dispatch(7,'skippedCategories')).items.length,4);
 assert.equal((await store.dispatch(8,'skippedCategories')).items.length,0);
});
test('deleting a project drops its saved records only',async()=>{
  const {store,data}=library();
  const a=(await store.dispatch(7,'createProject',{name:'א'})).project,b=(await store.dispatch(7,'createProject',{name:'ב'})).project;
  await store.dispatch(7,'saveTopics',{projectId:a.id,topics:[{tid:'1'}]});await store.dispatch(7,'saveTopics',{projectId:b.id,topics:[{tid:'2'}]});
  await store.dispatch(7,'deleteProject',{projectId:a.id});
  assert.equal(data['saved:7:1'],undefined);assert.ok(data['saved:7:2']);assert.equal((await store.dispatch(7,'savedPage',{})).total,1);
  assert.equal((await store.dispatch(7,'projects')).items.length,1);
});
test('limits keep the newest of each type, never a running mute, and filter by type',async()=>{
  const {store,data}=library();
  await store.record(7,{action:'follow',tid:'1',until:Date.now()+100000});
  for(let tid=2;tid<=121;tid++)await store.record(7,{action:'read',tid:String(tid)});
  assert.equal(data['skip:7:2'],undefined);assert.ok(data['skip:7:121']);assert.equal(data['skipIndex:7'].length,101);
  await store.record(7,{action:'ignore',tid:'200'});
  assert.equal((await store.dispatch(7,'skippedPage',{type:'ignored'})).total,1);
  await store.dispatch(7,'saveSettings',{keepRead:0,keepIgnored:0,showProjects:false,keepMuted:3});
  assert.deepEqual(Array.from(data['skipIndex:7']),['1']);assert.equal(data['settings:7'].showProjects,false);assert.equal(data['settings:7'].keepMuted,5000);
});
test('saved topics stop at the ceiling instead of growing storage',async()=>{
  const seed={'projects:7':[{id:'p',name:'P'}],'savedIndex:7':Array.from({length:5000},(_,i)=>({tid:String(i+1),projectId:'p'}))};
  const {store,data}=library(seed);
  assert.equal((await store.dispatch(7,'saveTopics',{projectId:'p',topics:[{tid:'9000'}]})).full,true);
  assert.equal(data['saved:7:9000'],undefined);
  assert.equal((await store.dispatch(7,'saveTopics',{projectId:'p',topics:[{tid:'1'}]})).count,1);
});
test('stored topic details are bounded',async()=>{
  const {store,data}=library();
  for(let start=0;start<2020;start+=20)await store.dispatch(7,'putMeta',{items:Array.from({length:20},(_,i)=>({tid:String(start+i+1),data:{title:'x'}}))});
  assert.equal(data['metaIndex:7'].length,2000);assert.equal(data['meta:7:1'],undefined);
  assert.equal((await store.dispatch(7,'getMeta',{tids:['2020','1']})).items['2020'].data.title,'x');
});
test('usage is reported and each kind can be emptied on its own',async()=>{
  const {store,data}=library();
  const {project}=await store.dispatch(7,'createProject',{name:'P'});
  await store.dispatch(7,'saveTopics',{projectId:project.id,topics:[{tid:'1'}]});
  await store.record(7,{action:'follow',tid:'2',until:Date.now()+100000});await store.record(7,{action:'read',tid:'3'});
  await store.dispatch(7,'putMeta',{items:[{tid:'1',data:{title:'x'}}]});
  assert.ok(Object.values((await store.dispatch(7,'usage')).sizes).every(size=>size>0));
  await store.dispatch(7,'clear',{kind:'skipped'});assert.ok(data['skip:7:2']);assert.equal(data['skip:7:3'],undefined);assert.ok(data['saved:7:1']);
  await store.dispatch(7,'clear',{kind:'details'});assert.equal(data['meta:7:1'],undefined);assert.ok(data['saved:7:1']);
  await store.dispatch(7,'clear',{kind:'projects'});assert.equal(data['saved:7:1'],undefined);assert.equal((await store.dispatch(7,'projects')).items.length,0);
  await assert.rejects(store.dispatch(7,'clear',{kind:'all'}));
});
