importScripts('library.js','native-main.js','forums.js','Kit/kit-identity.js','Kit/kit-update.js');
// Each forum keeps its own records; the first forum keeps the keys it always had.
const accountKey = (uid, sender) => { const origin = new URL(sender.url).origin; return origin === 'https://mitmachim.top' ? uid : `${uid}@${origin}`; };
let checkingBuild = false;
async function checkDevelopmentBuild() {
  if (checkingBuild) return;
  checkingBuild = true;
  try {
    const build = await (await fetch(chrome.runtime.getURL('build.json'), {cache:'no-store'})).json();
    if (!build.development) return false;
    const state = await chrome.storage.local.get('devBuild');
    if (!state.devBuild) await chrome.storage.local.set({devBuild: build.revision});
    else if (state.devBuild !== build.revision) {
      await chrome.storage.local.set({devBuild: build.revision, devRefreshPending: true});
      chrome.runtime.reload();
    }
    return true;
  } finally { checkingBuild = false; }
}
// After the extension restarts, refresh the forum tabs to replace old content scripts.
async function resumeDevelopmentRefresh() {
  const state = await chrome.storage.local.get('devRefreshPending');
  if (!state.devRefreshPending) return;
  const tabs = await chrome.tabs.query({url:'https://mitmachim.top/*'});
  await Promise.all(tabs.map(tab => chrome.tabs.reload(tab.id)));
  await chrome.storage.local.remove('devRefreshPending');
}
resumeDevelopmentRefresh().catch(() => {});
// No arbitrary URL or script can be supplied by the page or content script.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!sender.tab || sender.frameId !== 0 || new URL(sender.url).protocol !== 'https:') return;
  if(message.action==='native') {
    if(!Number.isInteger(message.uid) || message.uid<=0 || !['render','topics','hydrate','prompt','confirm','pickProject','closePicker','pagePrompt'].includes(message.operation) || !message.request || JSON.stringify(message.request).length>200000)return;
    chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',func:MTNativeMain,args:[message.uid,message.operation,message.request]}).then(results=>reply({result:results[0]?.result})).catch(()=>reply({error:true}));return true;
  }
  if(message.action==='readStatus') {
    const tids=message.tids,cids=message.cids || [];
    if(!Number.isInteger(message.uid) || message.uid<=0 || !Array.isArray(tids) || tids.length>30 || !tids.every(tid=>/^[1-9]\d*$/.test(String(tid))) || !Array.isArray(cids) || cids.length>30 || !cids.every(cid=>/^[1-9]\d*$/.test(String(cid))))return;
    chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',func:async(uid,tids,cids)=>{
      if(Number(window.app?.user?.uid)!==uid)throw Error('account-changed');
      const wanted=new Set(tids.map(String)),found=[],signal=AbortSignal.timeout(12000);
      // Positive evidence only: absence from unread can also mean an ignored category.
      // One bounded page is released before the next; topic bodies are never requested.
      for(let page=1;page<=3 && wanted.size && Date.now()>=(window.__mtBlockedUntil || 0);page++){
        if(page>1 && typeof setTimeout==='function')await new Promise(resolve=>setTimeout(resolve,500));
        const query=new URLSearchParams({page:String(page)});cids.forEach(cid=>query.append('cid',cid));
        const response=await fetch('/api/unread?'+query,{credentials:'same-origin',signal});
        if(response.status===429)window.__mtBlockedUntil=Date.now()+600000;
        if(!response.ok)break;
        const data=await response.json();
        if(Number(window.app?.user?.uid)!==uid)throw Error('account-changed');
        for(const topic of data.topics || [])if(wanted.delete(String(topic.tid)))found.push({tid:String(topic.tid),unread:true});
        if(!data.topics?.length || page>=Number(data.pageCount || 1))break;
      }
      return {items:found};
    },args:[message.uid,tids,cids]}).then(async results=>{
      const result=results[0]?.result || {items:[]};if(result.items.length)await MTLibrary.dispatch(accountKey(message.uid,sender),'observeRead',result);reply({result});
    }).catch(()=>reply({result:{items:[]}}));return true;
  }
  if(message.action==='ui') {
    if(!['connect','navigation','view'].includes(message.operation))return;
    const request=message.request || {};
    if(request.title!==undefined && (typeof request.title!=='string' || request.title.length>200))return;
    chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',
      func:async(operation,request)=>{
        if(operation==='connect' || operation==='navigation') {
          for(let retry=0;!window.jQuery && retry<20;retry++)await new Promise(resolve=>setTimeout(resolve,100));
          const jq=window.jQuery;if(!jq)return {ok:false};
          if(operation==='connect' && !window.__mtNativeLifecycle){
            window.__mtNativeLifecycle=true;
            let queuedHash='';
            const localHash=hash=>/^#(?:mt-)?(projects|skipped|manage)(?:\/[^#?]+)?$/.test(hash);
            const start=()=>{queuedHash='';document.documentElement.dataset.mtPageLoading='true';};
            window.addEventListener('hashchange',()=>{if(document.documentElement.dataset.mtPageLoading && localHash(location.hash))queuedHash=location.hash;});
            document.addEventListener('click',event=>{if(!document.documentElement.dataset.mtPageLoading || event.button!==0 || event.ctrlKey || event.shiftKey || event.metaKey)return;const link=event.target.closest('a');if(link)queuedHash=link.matches('[data-mt-mode]') && localHash(link.hash)?link.hash:'';},true);
            const ready=(_event,data)=>queueMicrotask(()=>{
              const pending=queuedHash;queuedHash='';
              // Ajaxify treats a root hash as relative to the previous path. Keep its
              // currentPage and correct the address before the local content mounts.
              if(localHash(data?.url || '')){
                const hash=(pending || data.url).replace(/^#mt-/,'#');history.replaceState({...history.state,url:hash},'','/'+hash);
              }else if(pending){window.ajaxify.go(pending);return;}
              delete document.documentElement.dataset.mtPageLoading;document.dispatchEvent(new Event('mt:page:ready'));
            });
            jq(window).on('action:ajaxify.start.mtNative',start).on('action:ajaxify.end.mtNative',ready);
            if(document.getElementById('content')?.classList.contains('ajaxifying'))start();
          }
          if(jq.fn?.tooltip)document.querySelectorAll('.sidebar .mt-rail-item[title]').forEach(node=>{
            const isRtl=document.documentElement.getAttribute('data-dir')==='rtl';
            jq(node).tooltip({trigger:'manual',animation:false,placement:node.closest('.sidebar-left')?(isRtl?'left':'right'):(isRtl?'right':'left')});
            jq(node).on('mouseenter.mtNative',()=>{if(!node.closest('.sidebar')?.classList.contains('open'))jq(node).tooltip('show');});
            jq(node).on('click.mtNative mouseleave.mtNative',()=>jq(node).tooltip('hide'));
          });
          return {ok:true};
        }
        if(window.config?.usePagination)return {ok:true};
        const template=window.ajaxify?.data?.template?.name || location.pathname.split('/')[1];
        if(!window.__mtWorkspaceScroll && !['unread','recent','popular','category','tag'].includes(template))return {ok:true};
        for(let retry=0;typeof window.app?.require!=='function' && retry<20;retry++)await new Promise(resolve=>setTimeout(resolve,100));
        if(typeof window.app?.require!=='function')return {ok:false};
        const [scroll,topics]=await window.app.require(['forum/infinitescroll','topicList']);
        const jq=window.jQuery;
        if(!scroll?.init || !topics?.loadMoreTopics || !jq)return {ok:false};
        if(request.active) {
          window.__mtWorkspaceScroll=true;
          const pause=()=>{if(window.__mtWorkspaceScroll && /^#(?:mt-)?(projects|skipped|manage)(?:\/[^#?]+)?$/.test(location.hash))scroll.init(()=>{});};
          jq(window).off('action:ajaxify.end.mtWorkspace').on('action:ajaxify.end.mtWorkspace',pause);
          pause();
        } else {
          window.__mtWorkspaceScroll=false;jq(window).off('action:ajaxify.end.mtWorkspace');
          if(request.restore && ['unread','recent','popular','category','tag'].includes(template))scroll.init(topics.loadMoreTopics);
        }
        return {ok:true};
      },args:[message.operation,request],
    }).then(result=>reply({result:result[0]?.result || {ok:false}})).catch(()=>reply({result:{ok:false}}));
    return true;
  }
  if (message.action === 'notify') {
    if(typeof message.text!=='string' || message.text.length>4000 || !['success','danger','info'].includes(message.kind))return;
    chrome.scripting.executeScript({target:{tabId:sender.tab.id},world:'MAIN',
      func:async (text,type)=>{
        const escaped=text.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
        if(typeof window.app?.require==='function') {
          let timer;
          try {
            const alerts=await Promise.race([window.app.require('alerts'),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),2000);})]);
            if(typeof alerts?.alert!=='function')return {ok:false};
            alerts.alert({alert_id:'mt-feedback',message:escaped,type,timeout:5000});return {ok:true};
          } finally { clearTimeout(timer); }
        }
        if(typeof window.require!=='function')return {ok:false};
        return await new Promise(resolve=>{
          let settled=false;const timer=setTimeout(()=>{settled=true;resolve({ok:false});},2000);
          window.require(['alerts'],alerts=>{
            if(settled)return;settled=true;clearTimeout(timer);alerts.alert({alert_id:'mt-feedback',message:escaped,type,timeout:5000});resolve({ok:true});
          },()=>{clearTimeout(timer);resolve({ok:false});});
        });
      },args:[message.text,message.kind],
    }).then(result=>reply({result:result[0]?.result || {ok:false}})).catch(()=>reply({result:{ok:false}}));
    return true;
  }
  if (message.action === 'update') {
    KitUpdate.check({language:String(message.language || 'he').slice(0,2),announce:message.announce===true}).then(result=>reply({result})).catch(()=>reply({error:true}));return true;
  }
  if (message.action === 'devCheck') {
    checkDevelopmentBuild().then(development => reply({result:{ok:true,development}})).catch(() => reply({error:true})); return true;
  }
  if (!['context', 'read', 'follow', 'unfollow', 'cancelMute', 'library', 'unread'].includes(message.action)) return;
  if (message.until !== undefined && (message.action !== 'follow' || !Number.isFinite(message.until) || message.until <= Date.now())) return;
  if (message.title !== undefined && (typeof message.title !== 'string' || message.title.length > 2000)) return;
  if (!['context','library'].includes(message.action) && !/^[1-9]\d*$/.test(String(message.tid))) return;
  chrome.scripting.executeScript({
    target: { tabId: sender.tab.id }, world: 'MAIN',
    func: async (action, tid, expectedUid, includeCategories) => {
      const uid = Number(window.app?.user?.uid || 0);
      if (action === 'context' && !includeCategories) return {uid};
      if (action === 'context') return { uid, topics:(window.ajaxify?.data?.topics || []).slice(0,50).filter(t=>t.tid && typeof t.unread==='boolean').map(t=>({tid:String(t.tid),unread:t.unread})), readTid:window.ajaxify?.data?.template?.topic?String(window.ajaxify.data.tid || ''):'', categories: Array.from(new Map(
        (window.ajaxify?.data?.topics || []).filter(t => t.category?.cid)
          .map(t => [String(t.category.cid), {cid: String(t.category.cid), name: t.category.name}])
      ).values()) };
      if (!uid || uid !== expectedUid) throw new Error('account-changed');
      const token = window.config?.csrf_token;
      if (!token) throw new Error('missing-csrf');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(`/api/v3/topics/${tid}/${['read','unread'].includes(action) ? 'read' : action==='unfollow'?'ignore':'follow'}`, {
          method: action==='unread' ? 'DELETE' : 'PUT', credentials: 'same-origin',
          headers: { 'x-csrf-token': token, 'Content-Type': 'application/json' },
          body: '{}', signal: controller.signal,
        });
        if (!response.ok) throw new Error(`http-${response.status}`);
        const body = await response.json();
        if (body.status?.code && body.status.code !== 'ok') throw new Error('api-error');
        const cache=window.__mtNativeTopics?.uid===expectedUid?window.__mtNativeTopics:null;
        const cached=cache?.topics.get(String(tid));if(cached && ['read','unread'].includes(action))cached.data.unread=action==='unread';if(cached && ['follow','unfollow'].includes(action)){cached.data.followed=action==='follow';cached.data.ignored=action==='unfollow';}
        return { ok: true };
      } finally { clearTimeout(timeout); }
    }, args: [['cancelMute','library'].includes(message.action) ? 'context' : message.action, String(message.tid || ''), message.uid, message.action === 'context'],
  }).then(async results => {
    const result = results[0]?.result;
    if (['cancelMute','library'].includes(message.action) && (!message.uid || result?.uid !== message.uid)) throw new Error('account-changed');
    if (message.action === 'library') { reply({result:await MTLibrary.dispatch(accountKey(message.uid,sender),message.operation,message.request)}); return; }
    if (result && (message.action === 'unfollow' || message.action === 'cancelMute' || message.action === 'follow' || ((message.action === 'read' && !message.automatic) || message.action === 'unread'))) {
      await MTLibrary.record(accountKey(message.uid,sender),message.action==='unfollow'?{...message,action:'ignore'}:message);
    }
    if(result && ['read','unread'].includes(message.action))await MTLibrary.dispatch(accountKey(message.uid,sender),'observeRead',{items:[{tid:message.tid,unread:message.action==='unread'}]});
    reply({result: message.action === 'cancelMute' ? {ok:true} : result});
  })
    .catch(() => reply({ error: true }));
  return true;
});

