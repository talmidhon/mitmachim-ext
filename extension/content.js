(() => {
  'use strict';
  // The extension and the userscript may both be installed; only the first one runs.
  if(document.documentElement.dataset.mtActive)return;document.documentElement.dataset.mtActive='true';
  const t=MT.t.bind(MT), rowSelector='[component="category/topic"][data-tid]';
  let updateAsked=false, nativeConnected=false, observedReadSignature='';
  let uid=0, rules={}, running=false, queued=false, needsContext=true, route=location.href, checkedAt=0, job=null, readinessRetries=0;
  const attempted=new Map();
  const unread=()=>/^\/unread(?:\/|$)/.test(location.pathname);
  const rows=()=>[...document.querySelectorAll(rowSelector)].filter(row=>!row.closest('#mt-workspace'));
  const info=row=>({tid:row.dataset.tid,title:row.querySelector('[component="topic/header"]')?.textContent.trim() || `#${row.dataset.tid}`,cid:row.dataset.cid || '',categoryName:row.querySelector('[component="topic/category"]')?.textContent.trim() || '',unread:row.classList.contains('unread')});
  const selected=()=>rows().filter(row=>row.classList.contains('selected')).map(info);
  async function rpc(action,tid,metadata={}) {
    const response=await chrome.runtime.sendMessage({action,tid,uid,...metadata});
    if(response?.error || !response?.result)throw Error('request-failed');return response.result;
  }
  const api=(operation,request={})=>rpc('library',undefined,{operation,request});
  const ui=async(operation,request={})=>{const result=await rpc('ui',undefined,{operation,request});if(!result.ok)throw Error('native-ui-unavailable');return result;};
  function button(label,callback) {
    const el=document.createElement('button');el.type='button';el.textContent=label;el.className='btn btn-ghost btn-sm ff-secondary';
    el.addEventListener('click',async event=>{
      event.preventDefault();event.stopPropagation();el.disabled=true;
      try{await callback();}catch{notify(t('error'),true);}finally{el.disabled=false;}
    });return el;
  }
  const notify=MTFeedback.notify;
  function reflectRead(tid) {
    for(const row of [...rows(),...workspace.parkedRows()].filter(row=>row.dataset.tid===String(tid))) {
      if(unread())row.remove();else row.classList.remove('unread');
    }
    workspace.selectionChanged();
  }
  async function mutate(action,topic,period) {
    const metadata={...topic};
    if(action==='mute'){action='follow';metadata.until=MTModel.expiry(period);}
    await rpc(action,topic.tid,metadata);
    if(action==='read')reflectRead(topic.tid);
    if(action==='unfollow' && unread())for(const row of rows().filter(row=>row.dataset.tid===String(topic.tid)))row.remove();
    if(action==='unfollow' || action==='follow')for(const row of rows().filter(row=>row.dataset.tid===String(topic.tid)))row.querySelector('[component="topic/watched"]')?.classList.toggle('hidden',action==='unfollow');
  }
  async function run(action,topics,period) {
    if(job){notify(t('jobRunning'));return;}
    if(!topics.length){notify(t('selectFirst'));return;}
    const account=uid, currentJob={cancelled:false};job=currentJob;
    const progress=MTFeedback.toast(t('progress',{done:0,total:topics.length}),'info',true) || document.createElement('div');progress.classList.add('d-flex','align-items-center','justify-content-between','gap-3');
    const label=document.createElement('span'), stop=button(t('stop'),()=>{currentJob.cancelled=true;});progress.querySelector('p')?.remove();progress.append(label,stop);
    let done=0, failed=false;
    try{
      for(const topic of topics){
        if(currentJob.cancelled || account!==uid)break;
        label.textContent=t('progress',{done,total:topics.length});
        try{await mutate(action,topic,period);done++;}catch{failed=true;break;}
        if(topics.length>5)await new Promise(resolve=>setTimeout(resolve,300));
      }
    }finally{job=null;progress.remove();}
    notify(t(failed?'partialResult':'batchResult',{done,total:topics.length}),failed);
  }
  const workspace=MTWorkspace({button,notify,api,ui,t,rows,selected,mutate,run,native:(operation,request)=>rpc('native',undefined,{operation,request}),enhanceRows:(root,management)=>root.querySelectorAll(rowSelector).forEach(row=>tools(row,management)),readStatus:items=>rpc('readStatus',undefined,{tids:items.map(item=>item.tid),cids:[...new Set(items.map(item=>item.cid).filter(Boolean))]})});
  const icons={read:'fa-inbox',unfollow:'fa-bell-slash',mute:'fa-clock',save:'fa-folder-open'};
  function actionButton(label,path,callback) {
    const el=button(label,callback);el.classList.add('mt-topic-action','text-muted','py-0','px-1','text-sm');el.title=label;el.setAttribute('aria-label',label);
    const span=document.createElement('span');span.className='visually-hidden';span.textContent=label;el.replaceChildren(span);const glyph=document.createElement('i');glyph.className=`${path===icons.save?'fa-regular':'fa-solid'} fa-fw ${path}`;glyph.setAttribute('aria-hidden','true');el.prepend(glyph);return el;
  }
  function tools(row,management=false) {
    if(row.querySelector('.mt-tools') || !/^[1-9]\d*$/.test(row.dataset.tid))return;
    const topic=info(row), group=document.createElement('div');group.className='mt-tools d-inline-flex align-items-center flex-shrink-0';group.dir='rtl';group.setAttribute('role','group');group.setAttribute('aria-label',t('topicActions',{title:topic.title}));
    enhanceNativeSelect(row);
    if(!management){
    const read=actionButton(t('read'),icons.read,async()=>{await mutate('read',topic);notify(t('done'));});read.classList.add('mt-read');group.append(read);
    const unfollow=actionButton(t('unfollow'),icons.unfollow,async()=>{await mutate('unfollow',topic);notify(t('unfollowed'));});unfollow.classList.add('mt-unfollow');group.append(unfollow);
    const dropdown=document.createElement('div');dropdown.className='dropdown';
    const toggle=document.createElement('button');toggle.type='button';toggle.className='btn btn-ghost btn-sm ff-secondary mt-topic-action text-muted py-0 px-1 text-sm';toggle.dataset.bsToggle='dropdown';toggle.setAttribute('aria-label',t('more'));toggle.title=t('more');toggle.setAttribute('aria-expanded','false');const glyph=document.createElement('i');glyph.className='fa-solid fa-fw fa-clock';glyph.setAttribute('aria-hidden','true');toggle.append(glyph);
    const menu=document.createElement('div');menu.className='dropdown-menu p-1 mt-menu';
    for(const period of ['week','month','six','year']){const item=button(t(period),async()=>{await mutate('mute',topic,period);if(toggle.getAttribute('aria-expanded')==='true')toggle.click();notify(t('saved'));schedule();});item.className='dropdown-item rounded-1';menu.append(item);}
    // Cancellation belongs to management, not to the unread list.
    dropdown.append(toggle,menu);group.append(dropdown);
    }
    const save=actionButton(t('saveProject'),icons.save,()=>workspace.savePicker([topic]));save.classList.add('mt-save');if(!workspace.showProjects())save.classList.add('d-none');group.append(save);
    let details=row.querySelector('[component="topic/labels"]');
    if(!details){details=document.createElement('span');details.setAttribute('component','topic/labels');details.className='d-flex flex-wrap gap-1 w-100';row.querySelector('[component="topic/header"]')?.after(details);}
    details.classList.add('align-items-center');details.prepend(group);
    group.querySelectorAll('button').forEach(button=>{button.disabled=!uid;});
  }
  async function scan() {
    if(running){queued=true;return;}running=true;
    try{
      if(route!==location.href){if(route.split('#')[0]!==location.href.split('#')[0]){needsContext=true;attempted.clear();}route=location.href;}
      if(!nativeConnected){await ui('connect');nativeConnected=true;}
      if(needsContext){
        const context=await rpc('context');checkedAt=Date.now();needsContext=false;
        MTCategoryFilter.update(context.categories || []);scan.readTid=context.readTid;
        if(context.uid && context.topics?.length)await rpc('library',undefined,{uid:context.uid,operation:'observeRead',request:{items:context.topics}});
        if(!context.uid && !document.body.classList.contains('user-guest') && readinessRetries++<10)setTimeout(()=>{needsContext=true;schedule();},250);
        if(uid!==context.uid){
          uid=context.uid;attempted.clear();await workspace.setAccount(uid);
          document.querySelectorAll('.mt-tools button').forEach(button=>{button.disabled=!uid;});
          if(!uid)removeTools();
          rules=uid?(await chrome.storage.local.get(MTModel.key(uid)))[MTModel.key(uid)] || {}:{};
        }
      }
      if(!uid)return;
      if(document.documentElement.dataset.mtPageLoading)return;
      const snapshot=rows().map(row=>({tid:row.dataset.tid,unread:row.classList.contains('unread')}));
      if(typeof scan.readTid==='string' && /^[1-9]\d*$/.test(scan.readTid))snapshot.push({tid:scan.readTid,unread:false});
      const signature=uid+JSON.stringify(snapshot);
      if(snapshot.length && signature!==observedReadSignature){observedReadSignature=signature;await api('observeRead',{items:snapshot.slice(-50)});}

      if(!updateAsked){
        updateAsked=true;
        rpc('update',undefined,{language:MT.language,announce:true}).then(({offer,announce})=>{if(announce)notify(t('updateToast',{version:offer.version}));}).catch(()=>{});
      }
      await workspace.mountToolbar();
      if(await workspace.syncRoute())return;
      rows().forEach(row=>tools(row));
      if(unread()){
        const account=uid,currentRoute=location.href;let count=0,failed=false;
        for(const row of rows()){
          const tid=row.dataset.tid,rule=rules[tid];
          if(!MTModel.active(rule) || attempted.get(tid)===rule.until)continue;
          if(account!==uid || currentRoute!==location.href)break;
          attempted.set(tid,rule.until);
          try{await rpc('read',tid,{automatic:true});if(currentRoute===location.href)reflectRead(tid);count++;}
          catch{failed=true;break;}
          await new Promise(resolve=>setTimeout(resolve,150));
        }
        if(failed)notify(t('autoError'),true);else if(count)notify(t('autoDone',{count}));
      }
    }catch{needsContext=true;}
    finally{running=false;if(queued){queued=false;schedule();}}
  }
  function schedule(){if(!chrome.runtime?.id)return;clearTimeout(schedule.timer);schedule.timer=setTimeout(scan,120);}
  let selectionFrame;
  const pageObserver=new MutationObserver(changes=>{
    let relevant=false,selection=false;
    for(const change of changes){
      if(change.target.closest?.('#mt-workspace'))continue;
      if(change.type==='attributes' && change.target.matches?.(rowSelector)){
        change.target.querySelectorAll('[component="topic/select"]').forEach(select=>select.setAttribute('aria-checked',String(change.target.classList.contains('selected'))));selection=true;
      }
      if(change.type==='childList' && [...change.addedNodes].some(node=>node.nodeType===1 && (node.matches?.(rowSelector+', [component="category/controls"], [component="sidebar/left"]') || node.querySelector?.(rowSelector+', [component="category/controls"], [component="sidebar/left"]'))))relevant=true;
    }
    if(relevant){if(!document.body.classList.contains('user-guest'))rows().forEach(row=>tools(row));schedule();}
    if(selection){cancelAnimationFrame(selectionFrame);selectionFrame=requestAnimationFrame(()=>workspace.selectionChanged());}
  });
  pageObserver.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    if(changes[MTModel.key(uid)]){rules=changes[MTModel.key(uid)].newValue || {};schedule();}
    workspace.changed(changes);
  });
  document.addEventListener('mt:page:ready',()=>{needsContext=true;schedule();});
  const routeTimer=setInterval(()=>{
    if(!chrome.runtime?.id){
      clearInterval(routeTimer);pageObserver.disconnect();
      document.querySelectorAll('.mt-tools, #mt-toolbar, .mt-rail-item').forEach(node=>node.remove());return;
    }
    if(route!==location.href){if(route.split('#')[0]!==location.href.split('#')[0]){needsContext=true;attempted.clear();}route=location.href;schedule();}
    else if(!document.hidden && Date.now()-checkedAt>30000){needsContext=true;schedule();}
  },1500);
  // A reloaded extension leaves this script on the page without a runtime; stop calling it.
  // Only a development build reloads itself; a released build stops after the first answer.
  const devTimer=setInterval(async()=>{
    if(!chrome.runtime?.id){clearInterval(devTimer);return;}
    const response=await chrome.runtime.sendMessage({action:'devCheck'}).catch(()=>null);
    if(response?.result?.development===false)clearInterval(devTimer);
  },3000);
  if(!document.body.classList.contains('user-guest'))rows().forEach(row=>tools(row));
  scan();
  function removeTools() { document.querySelectorAll('.mt-tools').forEach(group=>group.remove()); }
  function enhanceNativeSelect(row) {
    for(const select of row.querySelectorAll('[component="topic/select"]')) {
      select.setAttribute('role','checkbox');select.setAttribute('tabindex','0');select.setAttribute('aria-label',t('selectTopic'));
      select.setAttribute('aria-checked',String(row.classList.contains('selected')));
      if(select._mtKeyboard)continue;
      select.addEventListener('keydown',event=>{
        if(![' ','Enter'].includes(event.key))return;
        event.preventDefault();select.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:event.shiftKey}));
      });select._mtKeyboard=true;
    }
  }
})();
