const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
test('feedback uses the native alerts module, escapes HTML and creates no site mutations',async()=>{
  let handler,spec;
  const chrome={storage:{local:{get:async()=>({})}},runtime:{onMessage:{addListener(fn){handler=fn;}}},action:{onClicked:{addListener(){}}},scripting:{async executeScript(value){spec=value;return[{result:{ok:true}}];}}};
  vm.runInNewContext(fs.readFileSync('extension/background.js','utf8'),{chrome,URL,importScripts(){}});
  const reply=await new Promise(resolve=>handler({action:'notify',text:'Saved <script> & "text"',kind:'success'},{tab:{id:1},frameId:0,url:'https://mitmachim.top/unread'},resolve));
  assert.equal(reply.result.ok,true);assert.equal(spec.world,'MAIN');
  let params;
  const execute=vm.runInNewContext(`(${spec.func.toString()})`,{setTimeout,clearTimeout,window:{require(names,done){assert.deepEqual(Array.from(names),['alerts']);done({alert(value){params=value;}});}}});
  assert.equal((await execute('Saved <script> & "text"','success')).ok,true);
  assert.equal(params.message,'Saved &lt;script&gt; &amp; &quot;text&quot;');
  assert.equal(params.alert_id,'mt-feedback');assert.equal(params.type,'success');
  const modern=vm.runInNewContext(`(${spec.func.toString()})`,{setTimeout,clearTimeout,window:{app:{async require(name){assert.equal(name,'alerts');return{alert(value){params=value;}};}}}});
  assert.equal((await modern('Native toast','danger')).ok,true);
  assert.equal(params.message,'Native toast');assert.equal(params.type,'danger');
});
test('native styling is available during parsing, before content scripts initialize',()=>{
  const manifest=JSON.parse(fs.readFileSync('extension/manifest.json','utf8'));
  assert.ok(manifest.content_scripts.some(entry=>entry.run_at==='document_start'&&entry.css?.includes('content.css')));
  assert.ok(manifest.content_scripts.some(entry=>entry.run_at==='document_end'&&entry.js?.includes('feedback.js')));
  const styles=fs.readFileSync('extension/content.css','utf8');
  assert.ok(!styles.includes('.mt-topic-heading-layout'));
  assert.ok(!styles.includes('#mt-notice'));
});
