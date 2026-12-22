globalThis.MTWorkspace = options => {
  const {button,notify,api,ui,t,native} = options;
  const state = {uid:0,mode:'',projectId:'',cids:[],type:'',offset:0,projects:null,settings:{showSkipped:true,showProjects:true,markOnOpen:true},version:0};
  let selectorSequence=0,navMarkup;
  const fragment=html=>{const node=document.createElement('template');node.innerHTML=html;return node.content;};
  const hydrate=()=>native('hydrate',{id:'mt-workspace'});
  let routeTask=null;const readChecks=new Map();
  function resolveRead(items){
    const unknown=items.filter(item=>typeof item.unread!=='boolean' && Date.now()-(readChecks.get(item.tid)||0)>60000);if(!unknown.length)return;
    for(const item of unknown)readChecks.set(item.tid,Date.now());while(readChecks.size>100)readChecks.delete(readChecks.keys().next().value);
    if(state.settings.readCheck!==false)options.readStatus?.(unknown.slice(0,30)).catch(()=>{});
  }
  let panel,body,bar,headerControls,headerEnd,toolbar,picker,bulk,activeNav=new Set(),navOrigin='';
  let navHosts=[];const navObserver=new MutationObserver(()=>{if(panel?.isConnected)syncRail();});
  const screen=MTScreen({ui,onRoute:()=>syncRoute().catch(()=>notify(t('error'),true))});
  const element = (tag, className, text) => { const node=document.createElement(tag); if(className)node.className=className; if(text!==undefined)node.textContent=text; return node; };
  function nativeButton(label,icon,callback,iconOnly=false) {
    const control=button(label,callback);control.className='btn btn-ghost btn-sm ff-secondary d-flex align-items-center gap-2';
    const glyph=element('i',`${icon==='fa-folder-open'?'fa-regular':'fa-solid'} fa-fw ${icon}`);glyph.setAttribute('aria-hidden','true');
    const text=element('span',iconOnly?'visually-hidden':'fw-semibold',label);control.replaceChildren(glyph,text);
    if(iconOnly){control.title=label;control.setAttribute('aria-label',label);control.classList.add('text-muted');}else glyph.classList.add('text-primary');
    return control;
  }
  function projectCreator(target,done) {
    const add=button(t('newProject'),async()=>{const account=state.uid,{value}=await native('prompt',{title:t('newProject')});if(value===null)return;if(account!==state.uid)throw Error('account-changed');const {project}=await api('createProject',{name:value});state.projects=null;await done(project);await refreshProjects();});
    add.className='btn btn-primary btn-sm text-nowrap';target.append(add);
  }
  const stayOnScreen=control=>control.addEventListener('click',event=>{if(event.target.closest('[data-cid] a[href="#"]'))event.preventDefault();},true);
  const select=async(label,values,value,change,read=false)=>{
    const control=element('div');control.id='mt-selector-'+(++selectorSequence);control.dataset.mtNativeSelect='';control.dataset.mtSelect=label;control.dataset.mtRead=String(read);stayOnScreen(control);
    const update=async(items,current)=>{
      const choices=items.map(([id,name,icon])=>({id:id===''?'all':id,name,icon:icon || (read?(id==='selected'?'fa-check-square':id==='all'?'fa-inbox':'fa-folder-o'):label===t('category')?'fa-folder-o':'fa-folder-open-o'),selected:id===current}));
      const {html}=await native('render',{part:'selector',items:choices,value:current,label:read?t('read'):items[0]?.[1] || label,read,icon:read?'fa-inbox':label===t('category')?'fa-list':label===t('typeFilter')?'fa-filter':'fa-folder-open-o'});
      const markup=fragment(html).firstElementChild;if(!markup)throw Error('missing-native-selector');
      control.className=markup.className;for(const attr of markup.attributes)if(attr.name!=='id' && attr.name!=='class')control.setAttribute(attr.name,attr.value);
      control.replaceChildren(...markup.childNodes);control.value=current;control.dataset.mtValue=current;control.dataset.mtItems=JSON.stringify(choices);delete control.dataset.mtNativeReady;
      control.querySelector('[data-bs-toggle]')?.setAttribute('aria-label',label);
      for(const entry of control.querySelectorAll('[data-cid]')){const id=entry.dataset.cid;entry.dataset.mtOption=id==='all'?'':id;if(!read && id==='selected')entry.remove();}
      if(control.isConnected)await native('hydrate',{id:control.closest('#mt-workspace, #mt-toolbar').id,force:true});
    };
    control.addEventListener('mt:select',event=>{event.stopPropagation();const {id}=JSON.parse(event.detail);control.value=id;control.dataset.mtValue=id;Promise.resolve(change(read && id===''?'all':id)).catch(()=>notify(t('error'),true));});
    control.updateOptions=update;await update(values,value);return control;
  };
  async function categoryFilter(items){
    const control=element('div');control.dataset.mtNativeFilter='';control.dataset.mtItems=JSON.stringify(items.map(item=>({id:item.cid,name:item.name})));control.dataset.mtCids=JSON.stringify(state.cids);stayOnScreen(control);
    const {html}=await native('render',{part:'categoryFilter',items:items.map(item=>({id:item.cid,name:item.name})),cids:state.cids});
    const markup=fragment(html).firstElementChild;if(!markup)throw Error('missing-native-category-filter');
    for(const attr of markup.attributes)control.setAttribute(attr.name,attr.value);control.replaceChildren(...markup.childNodes);
    control.addEventListener('mt:filter',event=>{event.stopPropagation();state.cids=JSON.parse(event.detail).cids;state.offset=0;render().catch(()=>notify(t('error'),true));});return control;
  }
  async function nativeTopics(items){
    const titlesOnly=state.settings.details==='none';
    const {items:stored={}}=items.length && !titlesOnly?await api('getMeta',{tids:items.map(item=>item.tid)}):{};
    const ages={always:0,hour:36e5,day:864e5,never:1e15},{details,lastReply}=state.settings;
    const maxAge=ages[details] ?? ages.never,teaserAge=!titlesOnly && lastReply && lastReply!=='off'?ages[lastReply]:undefined;
    const {html,unavailable=[],states=[],fresh=[]}=await native('topics',{items:items.map(item=>({...item,cached:stored[item.tid]})),maxAge,teaserAge,titlesOnly,showSelect:state.mode==='projects'});
    if(fresh.length)await api('putMeta',{items:fresh});if(states.length)await api('observeRead',{items:states});const list=fragment(html).querySelector('ul[component="category"]');if(!list)throw Error('missing-native-topics');
    if(teaserAge===undefined)list.querySelectorAll('[component="topic/teaser"]').forEach(teaser=>teaser.remove());
    for(const row of list.querySelectorAll('[component="category/topic"]')){const item=items.find(item=>String(item.tid)===row.dataset.tid);if(titlesOnly)row.querySelectorAll(':scope > .col-lg-5, .avatar-tooltip, .timeago').forEach(node=>node.remove());row.classList.add('mt-topic-row');row.dataset.mtReadState=typeof item?.unread==='boolean'?'known':'unknown';}
    options.enhanceRows(list,true);return {list,unavailable};
  }
  async function projects(force=false) {
    if(!state.projects || force){const account=state.uid;const result=await api('projects');if(account!==state.uid)throw Error('account-changed');state.projects=result.items;}
    return state.projects;
  }
  async function close() {
    state.version++;await closePicker();await screen.leave();panel=body=null;state.mode='';syncRail();
  }
  async function pageShell(mode) {
    panel=await screen.enter(mode,t(mode));
    panel.replaceChildren();panel.setAttribute('aria-label',t(mode));
    const column=element('div','col-12');
    const {html}=await native('render',{part:'bar'});const header=fragment(html).firstElementChild;if(!header)throw Error('missing-native-toolbar');
    header.querySelector('#new-topics-alert')?.remove();header.classList.add('d-none');bar=header;headerControls=header.querySelector('[component="category/controls"]');headerEnd=header.querySelector('.topic-list-header .card-header')?.lastElementChild;
    if(!headerControls || !headerEnd)throw Error('missing-native-controls');
    body=element('div','mt-page-body');column.append(header,body);panel.append(column);syncRail();
  }
  async function open(mode) { screen.navigate(mode); }
  function syncRoute() {
    if(routeTask)return routeTask;
    routeTask=syncRouteView().finally(()=>{
      routeTask=null;
      if(screen.ready() && state.uid && location.pathname==='/' && (screen.mode()!==state.mode || (screen.mode()==='projects' && screen.projectId()!==state.projectId)))queueMicrotask(()=>syncRoute().catch(()=>{}));
    });return routeTask;
  }
  async function syncRouteView() {
    if(!screen.ready())return true;
    const mode=screen.mode();
    if(state.uid && mode && location.pathname!=='/'){screen.navigate(mode,screen.projectId());return true;}
    if(!state.uid || !mode) {
      if(panel || screen.root())await close();
      return false;
    }
    const projectId=mode==='projects'?screen.projectId():'';
    if(state.mode===mode && state.projectId===projectId && panel?.isConnected)return true;
    state.mode=mode;state.projectId=projectId;state.cids=[];state.type='';state.offset=0;state.version++;
    try{await pageShell(mode);await render();return true;}catch(error){if(screen.mode()!==mode)return false;throw error;}
  }
  // A quiet picture instead of an empty list. The filters are shown only when there is something to filter.
  function emptyState(icon,title,hint) {
    const node=element('div','mt-empty text-center'),glyph=element('i',`${icon} text-muted`);glyph.setAttribute('aria-hidden','true');
    node.append(glyph,element('p','fw-semibold mb-0',title));if(hint)node.append(element('p','text-muted text-sm mb-0',hint));return node;
  }
  async function render() {
    if(!body)return;
    const version=++state.version,previous=body,target=element('div','mt-page-body');
    const pageControls=headerControls.cloneNode(false),pageEnd=headerEnd.cloneNode(false);let commitControls=false,hideBar=state.mode==='manage';
    try {
      if(state.mode==='manage') {
        const form=await settingsForm();if(version!==state.version)return;target.replaceChildren(form);return;
      }
      if(state.mode==='skipped') {
        const [categories,page]=await Promise.all([api('skippedCategories'),api('skippedPage',{cids:state.cids,type:state.type,offset:state.offset,limit:20})]);
        const filtered=!!(state.type || state.cids.length);
        if(!page.total && !filtered){hideBar=commitControls=true;target.replaceChildren(emptyState('fa-regular fa-eye-slash',t('noSkipped'),t('noSkippedHint')));return;}
        const types=[['',t('typeAll'),'fa-filter'],['ignored',t('typeIgnored'),'fa-bell-slash'],['muted',t('typeMuted'),'fa-clock'],['read',t('typeRead'),'fa-envelope-open']];
        pageControls.replaceChildren(await select(t('typeFilter'),types,state.type,value=>{state.type=value;state.offset=0;return render();}),await categoryFilter(categories.items));pageEnd.replaceChildren();commitControls=true; if(version!==state.version)return;
        if(!page.items.length && page.total){state.offset=Math.floor((page.total-1)/page.limit)*page.limit;return render();}
        target.replaceChildren();
        if(!page.items.length){target.append(emptyState('fa-solid fa-filter',t('noMatch')));return;}
        const {list:topics,unavailable}=await nativeTopics(page.items);if(version!==state.version)return;target.append(topics);if(unavailable.length)target.append(element('div','alert alert-warning',t('topicsUnavailable',{count:unavailable.length})));
        for(const item of page.items){
          const row=topics.querySelector(`[data-tid="${item.tid}"]`);if(!row)continue;
          row.querySelector('[component="topic/labels"]')?.append(element('span','text-muted text-xs',t('event_'+item.kind)+(item.until?` · ${new Date(item.until).toLocaleDateString(MT.locale)}`:'')));
          const action=['unfollow','ignore'].includes(item.kind)?'follow':item.kind==='mute' && item.until>Date.now()?'cancelMute':item.kind==='read'?'unread':null;
          if(action)row.querySelector('.mt-tools')?.append(nativeButton(t(action==='follow'?'follow':action==='unread'?'markUnread':'cancel'),action==='follow'?'fa-bell':action==='unread'?'fa-envelope':'fa-volume-up',async()=>{await options.mutate(action,item);notify(t(action==='unread'?'unreadDone':action==='follow'?'followed':'canceled'));await render();},true));
        }
        resolveRead(page.items);await pager(target,page); return;
      }
      const list=await projects(); if(version!==state.version)return;
      commitControls=true;pageControls.replaceChildren(await select(t('projectFilter'),[['',t('allProjects')],...list.map(project=>[project.id,project.name])],state.projectId,value=>screen.navigate('projects',value)));
      pageEnd.replaceChildren();
      const project=state.projectId?list.find(item=>item.id===state.projectId):null;
      if(state.projectId && !project){target.replaceChildren(element('p','text-muted',t('projectMissing')));return;}
      const projectId=state.projectId;
      if(!project)projectCreator(pageEnd,async created=>screen.navigate('projects',created.id));
      const [categories,page]=await Promise.all([api('projectCategories',{projectId}),api('savedPage',{projectId,cids:state.cids,offset:state.offset,limit:20})]);
      if(version!==state.version)return;
      if(!page.items.length && page.total){state.offset=Math.floor((page.total-1)/page.limit)*page.limit;return render();}
      target.replaceChildren();
      if(project)pageEnd.append(nativeButton(t('rename'),'fa-pencil',async()=>{
        const account=state.uid,{value}=await native('prompt',{title:t('rename'),value:project.name});if(value===null)return;if(account!==state.uid)throw Error('account-changed');
        await api('renameProject',{projectId,name:value});state.projects=null;await render();await refreshProjects();
      },true),nativeButton(t('deleteProject'),'fa-trash',async()=>{
        const account=state.uid,{confirmed}=await native('confirm',{title:t('deleteProject'),message:t('deleteProjectConfirm',{name:project.name})});if(!confirmed)return;if(account!==state.uid)throw Error('account-changed');
        await api('deleteProject',{projectId});state.projects=null;screen.navigate('projects');await refreshProjects();
      },true));
      pageControls.append(await categoryFilter(categories.items));
      const selectedIds=()=>[...target.querySelectorAll('.mt-topic-row.selected')].map(row=>row.dataset.tid);
      const readMenu=await select(t('read'),[['all',t('all')],['selected',t('selected')],...categories.items.map(item=>[item.cid,item.name])],'',async cid=>{
        const ids=cid==='selected'?selectedIds():(await api('projectIds',{projectId,cids:cid==='all'?state.cids:[cid]})).ids;
        await options.run('read',ids.map(tid=>({tid})));if(panel)await render();
      },true);readMenu.dataset.mtProjectMarkread='';pageControls.append(readMenu);
      if(!page.items.length){target.append(state.cids.length?emptyState('fa-solid fa-filter',t('noMatch')):emptyState('fa-regular fa-folder-open',t('noSaved'),t('noSavedHint')));return;}
      const {list:topics,unavailable}=await nativeTopics(page.items);if(version!==state.version)return;target.append(topics);if(unavailable.length)target.append(element('div','alert alert-warning',t('topicsUnavailable',{count:unavailable.length})));
      for(const item of page.items){const row=topics.querySelector(`[data-tid="${item.tid}"]`);row?.querySelector('.mt-tools')?.append(nativeButton(t('removeSaved'),'fa-times',async()=>{await api('removeSaved',{tid:item.tid});await render();},true));}
      resolveRead(page.items);await pager(target,page);
    } catch { if(version===state.version)target.replaceChildren(button(t('retry'),render),element('p','text-danger',t('error'))); }
    finally{if(version===state.version && previous===body && previous.isConnected){previous.replaceWith(target);body=target;bar.classList.toggle('d-none',hideBar);if(commitControls){headerControls.replaceChildren(...pageControls.childNodes);headerEnd.replaceChildren(...pageEnd.childNodes);}await hydrate();projectSelectionChanged();}}
  }
  function projectSelectionChanged(){
    if(!panel)return;const count=panel.querySelectorAll('.mt-topic-row.selected').length;
    for(const entry of panel.querySelectorAll('[data-mt-project-markread] [data-cid="selected"]')){entry.classList.toggle('disabled',!count);entry.querySelector('a,button')?.setAttribute('aria-disabled',String(!count));}
    for(const row of panel.querySelectorAll('.mt-topic-row'))for(const control of row.querySelectorAll('[component="topic/select"]')){control.setAttribute('role','checkbox');control.tabIndex=0;control.setAttribute('aria-label',t('selectTopic'));control.setAttribute('aria-checked',String(row.classList.contains('selected')));}
  }
  document.addEventListener('mt:selection',projectSelectionChanged);
  async function pager(target,page){
    if(page.total<=page.limit)return;const current=Math.floor(page.offset/page.limit)+1,count=Math.ceil(page.total/page.limit);
    const numbers=[...new Set([1,count,current-2,current-1,current,current+1,current+2].filter(value=>value>0 && value<=count))].sort((a,b)=>a-b),pages=[];
    for(const value of numbers){if(pages.length && value>pages.at(-1).page+1)pages.push({separator:true,page:value-1});pages.push({page:value,active:value===current,qs:'page='+value});}
    const {html}=await native('render',{part:'pager',pagination:{currentPage:current,pageCount:count,pages,prev:{page:current-1,active:current>1,qs:'page='+(current-1)},next:{page:current+1,active:current<count,qs:'page='+(current+1)},first:{qs:'page=1'},last:{qs:'page='+count}}});
    const nav=fragment(html).firstElementChild;
    nav.addEventListener('click',async event=>{const anchor=event.target.closest('a');if(!anchor)return;event.preventDefault();event.stopPropagation();if(anchor.closest('.pe-none'))return;let next=Number(anchor.dataset.page);if(!next){const result=await native('pagePrompt',{title:t('pagination'),current,count});if(result.page===null)return;next=Number(result.page);}if(Number.isInteger(next) && next>=1 && next<=count){state.offset=(next-1)*page.limit;await render();}});target.append(nav);
  }
  async function closePicker(){if(!picker)return;picker=null;await native('closePicker',{});}
  async function savePicker(topics){
    if(!topics.length){notify(t('selectFirst'));return;}if(picker)return;
    const token={};picker=token;const account=state.uid;
    try{
      const list=await projects();let project;
      const anchor=lastSave?.isConnected?lastSave:null;lastSave=null;
      const choice=anchor?await projectMenu(anchor,list):list.length?await native('pickProject',{title:t('saveCount',{count:topics.length}),label:t('selectProject'),items:list.map(item=>({id:item.id,name:item.name,icon:'fa-folder-open-o'})),createLabel:t('newProject')}):{create:true};
      if(choice.canceled || picker!==token)return;
      if(typeof choice.create==='string'){({project}=await api('createProject',{name:choice.create}));state.projects=null;}
      else if(choice.create){const {value}=await native('prompt',{title:t('newProject')});if(value===null)return;if(account!==state.uid)throw Error('account-changed');({project}=await api('createProject',{name:value}));state.projects=null;}
      else project=choice.project||list.find(item=>item.id===choice.projectId);
      if(!project)return;
      for(let offset=0;offset<topics.length;offset+=100){if(account!==state.uid)throw Error('account-changed');const result=await api('saveTopics',{projectId:project.id,topics:topics.slice(offset,offset+100)});if(result.full){notify(t('savedFull',{limit:result.limit}),true);return;}}
      notify(t('savedProject',{name:project.name}));
      if(state.settings.markOnOpen)await options.run('read',topics);
      if(state.mode==='projects' && body)await render();
      if(state.projects===null)refreshProjects().catch(()=>{});
    }catch{notify(t('error'),true);}finally{if(picker===token)picker=null;}
  }
  function syncNativeReadProjects() {
    if(!state.settings.showProjects){document.querySelectorAll('[data-mt-project-options], [data-mt-project-read]').forEach(node=>node.remove());return;}
    if(!state.uid || !state.projects)return;
    for(const list of document.querySelectorAll('.markread [component="category-selector"] [component="category/list"]')) {
      if(list.closest('[data-mt-native-select]'))continue;
      const search=list.closest('[component="category-selector"]')?.querySelector('input')?.value.toLocaleLowerCase() || '';
      const visible=state.projects.filter(project=>project.name.toLocaleLowerCase().includes(search));
      const signature=JSON.stringify(visible.map(p=>[p.id,p.name]));
      if(list.querySelector('[data-mt-project-options]')?.dataset.mtProjectOptions===signature)continue;
      list.querySelectorAll('[data-mt-project-options], [data-mt-project-read]').forEach(node=>node.remove());
      const heading=element('li','dropdown-header border-top mt-1',t('projects'));heading.dataset.mtProjectOptions=signature;list.append(heading);
      for(const project of visible) {
        const item=element('li');item.dataset.mtProjectRead=project.id;
        const action=button(project.name,async()=>{
          const {ids}=await api('projectIds',{projectId:project.id});
          const container=list.closest('[component="category-selector"]'), toggle=container?.querySelector('[data-bs-toggle="dropdown"]');
          if(toggle?.getAttribute('aria-expanded')==='true')toggle.click();
          await options.run('read',ids.map(tid=>({tid})));
        });action.className='dropdown-item rounded-1';item.append(action);list.append(item);
      }
    }
  }
  new MutationObserver(changes=>{
    if(changes.some(change=>change.target.closest?.('.markread [component="category-selector"]')))syncNativeReadProjects();
  }).observe(document.body,{childList:true,subtree:true});
  document.addEventListener('input',event=>{if(event.target.closest('.markread [component="category-selector"]'))syncNativeReadProjects();});
  // The save button opens a small menu right under it: pick a project (or type a new name) in one click.
  let menuNode=null,lastSave=null;
  function closeMenu(){menuNode?.remove();menuNode=null;}
  function projectMenu(anchor,list) {
    closeMenu();
    return new Promise(resolve=>{
      const menu=element('div','dropdown-menu show p-1');menu.id='mt-project-menu';menu.setAttribute('role','menu');
      menu.style.cssText='position:fixed;z-index:2000;max-width:calc(100vw - 8px);';
      const search=element('input','form-control mb-1');search.type='search';search.maxLength=80;search.placeholder=t('searchProject');search.setAttribute('aria-label',t('searchProject'));search.autocomplete='off';
      const items=element('div','');items.style.cssText='max-height:50vh;overflow-y:auto;';
      menu.append(search,items);
      const finish=value=>{if(menuNode===menu)closeMenu();resolve(value);};
      menu.finish=finish;
      const add=(label,run,className='',icon='')=>{
        const item=element('button','dropdown-item rounded-1 text-truncate '+className);item.type='button';item.setAttribute('role','menuitem');item.title=label;
        if(icon){const glyph=element('i',`fa-solid fa-fw ${icon}`);glyph.setAttribute('aria-hidden','true');item.append(glyph);}
        item.append(document.createTextNode(label));item.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();run();});items.append(item);
      };
      let fill=()=>{
        items.replaceChildren();const text=search.value.trim(),needle=text.toLocaleLowerCase();
        for(const project of list)if(project.name.toLocaleLowerCase().includes(needle))add(project.name,()=>finish({project}),'','fa-folder');
        if(text && !list.some(project=>project.name.toLocaleLowerCase()===needle))add(t('createNamed',{name:text}),()=>finish({create:text}),'fw-semibold','fa-plus');
        if(!items.children.length)items.append(element('div','dropdown-item-text text-muted',t('noProjects')));
      };
      // The first match is always highlighted while typing; Enter picks the highlighted one.
      let current=0;
      const mark=index=>{const all=[...items.querySelectorAll('button')];if(!all.length)return;current=Math.max(0,Math.min(all.length-1,index));all.forEach((node,i)=>node.classList.toggle('active',i===current));all[current].scrollIntoView({block:'nearest'});};
      const base=fill;fill=()=>{base();mark(0);for(const [i,node] of [...items.querySelectorAll('button')].entries())node.addEventListener('mousemove',()=>{if(current!==i)mark(i);});};
      search.addEventListener('input',fill);
      search.addEventListener('keydown',event=>{
        if(event.key==='Enter'){event.preventDefault();items.querySelectorAll('button')[current]?.click();}
        else if(event.key==='ArrowDown'){event.preventDefault();mark(current+1);}
        else if(event.key==='ArrowUp'){event.preventDefault();mark(current-1);}
      });
      fill();document.body.append(menu);menuNode=menu;
      const rect=anchor.getBoundingClientRect(),box=menu.getBoundingClientRect();
      menu.style.left=Math.max(4,Math.min(innerWidth-box.width-4,rect.left+rect.width/2-box.width/2))+'px';
      if(rect.bottom+box.height+8>innerHeight && rect.top>innerHeight/2)menu.style.bottom=(innerHeight-rect.top+4)+'px';else menu.style.top=(rect.bottom+4)+'px';
      search.focus();
    });
  }
  document.addEventListener('click',event=>{
    const save=event.target.closest?.('.mt-save');if(save)lastSave=save;
    if(menuNode && !event.target.closest('#mt-project-menu')){const node=menuNode;closeMenu();node.finish?.({canceled:true});}
  },true);
  document.addEventListener('keydown',event=>{if(event.key==='Escape' && menuNode){const node=menuNode;closeMenu();node.finish?.({canceled:true});}});
  async function refreshProjects(){state.projects=null;if(state.uid){await projects();syncNativeReadProjects();}}
  function selectionChanged() {
    if(!bulk)return;
    const count=options.selected().length;
    bulk.classList.toggle('d-none',!count);
    bulk.querySelector('.mt-selection-count').textContent=t('selectedCount',{count});
  }
  function syncRail() {
    const active=!!(state.mode && panel?.isConnected);
    if(active) {
      if(!activeNav.size){navOrigin=location.pathname+location.search;document.querySelectorAll('#main-nav a.active:not([data-mt-mode]), [component="bottombar"] a.active:not([data-mt-mode])').forEach(link=>activeNav.add(link));}
      document.querySelectorAll('#main-nav a.active:not([data-mt-mode]), [component="bottombar"] a.active:not([data-mt-mode])').forEach(link=>link.classList.remove('active'));
    } else {
      if(navOrigin===location.pathname+location.search)for(const link of activeNav)if(link.isConnected)link.classList.add('active');activeNav.clear();
    }
    document.querySelectorAll('.mt-rail-item a').forEach(control=>{
      const current=active && state.mode===control.dataset.mtMode;
      if(control.classList.contains('active')!==current)control.classList.toggle('active',current);
      if(current)control.setAttribute('aria-current','page');else control.removeAttribute('aria-current');
    });
  }
  async function mountNavigation() {
    const hosts=[...document.querySelectorAll('[component="sidebar/left"] #main-nav, [component="sidebar/right"] #logged-in-menu, [component="bottombar"] .bottombar-nav-left ul')];
    if(hosts.length!==navHosts.length || hosts.some((host,index)=>host!==navHosts[index])){navObserver.disconnect();navHosts=hosts;hosts.forEach(host=>navObserver.observe(host,{subtree:true,attributes:true,attributeFilter:['class']}));}
    const entries=[{mode:'skipped',name:t('skipped'),icon:'fa-eye-slash',href:'/#skipped'},{mode:'projects',name:t('projects'),icon:'fa-folder-open',href:'/#projects'},{mode:'manage',name:t('manage'),icon:'fa-sliders',href:'/#manage'}];
    // Management sits with the user menu; the two screens sit with the forum's navigation, when chosen.
    const screens=[state.settings.showSkipped && 'skipped',state.settings.showProjects && 'projects'].filter(Boolean);
    const wanted=host=>host.closest('[component="bottombar"]')?[...screens,'manage']:host.id==='logged-in-menu'?['manage']:screens;
    for(const host of hosts)for(const node of host.querySelectorAll('[data-mt-rail]'))if(!wanted(host).includes(node.dataset.mtRail))node.remove();
    const missing=host=>wanted(host).filter(mode=>!host.querySelector(`[data-mt-rail="${mode}"]`));
    if(hosts.some(host=>missing(host).length)){
      navMarkup ||= native('render',{part:'navigation',items:entries});const markup=await navMarkup;
      for(const host of hosts){const mobile=!!host.closest('[component="bottombar"]');const source=fragment(mobile?markup.mobile:markup.desktop);const list=source.querySelector(mobile?'.bottombar-nav-left .navigation-dropdown':'#main-nav');if(!list)throw Error('missing-native-navigation');
        for(const mode of missing(host)){const {href}=entries.find(entry=>entry.mode===mode);const item=[...list.children].find(node=>node.querySelector(`a[href="${href}"]`));if(!item)throw Error('missing-native-navigation-entry');item.dataset.mtRail=mode;item.querySelector('a').dataset.mtMode=mode;item.querySelectorAll('i.fa').forEach(icon=>icon.classList.replace('fa',mode==='projects'?'fa-regular':'fa-solid'));
          host.append(item);}
      }
    }
    if(hosts.some(host=>host.querySelector('.mt-rail-item[title]')))ui('navigation').catch(()=>{});
    syncRail();return hosts.length>0;
  }
  // An extension loaded from a folder cannot replace itself, so this only leads to the release page.
  async function updateNotice(form) {
    const {result}=await chrome.runtime.sendMessage({action:'update',language:MT.language}),offer=result?.offer;
    if(!offer)return;
    const box=element('div','alert alert-info mb-4'),head=element('div','d-flex align-items-center gap-3'),link=element('a','btn btn-primary btn-sm text-nowrap',t('kit.update.download'));
    box.id='mt-update';link.href=offer.url;link.target='_blank';link.rel='noopener';
    head.append(element('strong','flex-grow-1',`${t('kit.update.title')} ${offer.version}`),link);box.append(head);
    for(const note of offer.notes){const text=element('p','mt-2 mb-0 text-sm',note.text);text.style.whiteSpace='pre-line';box.append(text);}
    box.append(element('p','mt-2 mb-0 text-sm text-muted',t('kit.update.extension')));form.prepend(box);
  }
  // Every choice is saved as it is made; there is no separate save step.
  async function settingsForm() {
    const {settings}=await api('settings');
    const form=element('div','col-12 col-md-8 col-lg-6');form.append(element('h2','fs-5 fw-semibold mb-3',t('manage')));updateNotice(form).catch(()=>{});
    const save=(control,name,read)=>control.addEventListener('change',()=>api('saveSettings',{[name]:read()}).catch(()=>notify(t('error'),true)));
    for(const name of ['showSkipped','showProjects','markOnOpen']){
      const row=element('div','form-check form-switch mb-2'),input=element('input','form-check-input'),label=element('label','form-check-label',t(name));
      input.type='checkbox';input.checked=settings[name];input.id='mt-setting-'+name;label.htmlFor=input.id;save(input,name,()=>input.checked);row.append(input,label);form.append(row);
    }
    form.append(element('h3','fs-6 fw-semibold mt-4 mb-1',t('keepTitle')),element('p','text-muted text-sm',t('keepNote')));
    for(const name of ['keepRead','keepIgnored','keepMuted']){
      const row=element('div','mb-3'),control=element('select','form-select form-select-sm'),label=element('label','form-label text-sm mb-1',t(name));
      for(const [value,text] of [[0,t('keepNone')],[50,'50'],[100,'100'],[500,'500'],[5000,t('keepAll')]]){const option=element('option','',text);option.value=value;control.append(option);}
      control.value=settings[name];control.id='mt-setting-'+name;label.htmlFor=control.id;save(control,name,()=>Number(control.value));row.append(label,control);form.append(row);
    }
    form.append(element('h3','fs-6 fw-semibold mt-4 mb-1',t('detailsTitle')),element('p','text-muted text-sm mb-1',t('detailsNote')),element('p','text-warning-emphasis text-sm',t('botWarning')));
    for(const [name,values] of [['details',['none','never','day','hour','always']],['lastReply',['off','day','hour','always']]]){
      const row=element('div','mb-3'),control=element('select','form-select form-select-sm'),label=element('label','form-label text-sm mb-1',t(name));
      for(const value of values){const option=element('option','',t('every_'+value));option.value=value;control.append(option);}
      control.value=settings[name];control.id='mt-setting-'+name;label.htmlFor=control.id;save(control,name,()=>control.value);row.append(label,control);form.append(row);
    }
    const [rows,reply]=['details','lastReply'].map(name=>form.querySelector('#mt-setting-'+name)),dependent=()=>{reply.disabled=rows.value==='none';};
    rows.addEventListener('change',dependent);dependent();
    const check=element('div','form-check form-switch mb-2'),input=element('input','form-check-input'),caption=element('label','form-check-label',t('readCheck'));
    input.type='checkbox';input.checked=settings.readCheck;input.id='mt-setting-readCheck';caption.htmlFor=input.id;save(input,'readCheck',()=>input.checked);check.append(input,caption);form.append(check);
    form.append(element('h3','fs-6 fw-semibold mt-4 mb-2',t('storageTitle')));
    const {sizes}=await api('usage');
    for(const kind of ['details','skipped','projects']){
      const line=element('div','d-flex align-items-center gap-3 py-1');
      const clear=button(t('clear'),async()=>{
        const account=state.uid,{confirmed}=await native('confirm',{title:t('clear'),message:t('clear_'+kind)});if(!confirmed)return;if(account!==state.uid)throw Error('account-changed');
        await api('clear',{kind});state.projects=null;await render();if(kind==='projects')await refreshProjects();
      });clear.disabled=!sizes[kind];
      line.append(element('span','flex-grow-1',t('storage_'+kind)),element('span','text-muted text-sm',sizes[kind]<1024*1024?`${Math.ceil(sizes[kind]/1024)} KB`:`${(sizes[kind]/1024/1024).toFixed(1)} MB`),clear);form.append(line);
    }
    return form;
  }
  function applySettings() {
    document.querySelectorAll('.mt-save').forEach(node=>node.classList.toggle('d-none',!state.settings.showProjects));
    syncNativeReadProjects();mountNavigation().catch(()=>{});
  }
  async function mountToolbar() {
    if(!state.uid)return;
    await mountNavigation();
    const host=[...document.querySelectorAll('[component="category/controls"]')].find(node=>!node.closest('#mt-workspace')) || [...document.querySelectorAll('.topic-list-header')].find(node=>!node.closest('#mt-workspace'));
    if(!host || !state.uid || location.pathname!=='/unread')return;
    if(toolbar?.isConnected){syncNativeReadProjects();return;}
    toolbar=element('div','d-flex flex-wrap align-items-center gap-1 mw-100');toolbar.id='mt-toolbar';
    bulk=element('div','mt-bulk d-flex flex-wrap align-items-center gap-1');
    bulk.append(element('span','mt-selection-count badge text-bg-secondary'));
    bulk.append(nativeButton(t('unfollow'),'fa-bell-slash',()=>options.run('unfollow',options.selected())),nativeButton(t('saveProject'),'fa-folder-open',()=>savePicker(options.selected())));bulk.lastElementChild.classList.add('mt-save');bulk.lastElementChild.classList.toggle('d-none',!state.settings.showProjects);
    const mute=element('div','dropdown');const toggle=element('button','btn btn-ghost btn-sm ff-secondary d-flex align-items-center gap-2 dropdown-toggle');toggle.append(element('i','fa-solid fa-fw fa-clock text-primary'),element('span','fw-semibold',t('more')));toggle.type='button';toggle.dataset.bsToggle='dropdown';toggle.setAttribute('aria-expanded','false');
    const menu=element('div','dropdown-menu p-1');for(const period of ['week','month','six','year']){const action=button(t(period),()=>options.run('mute',options.selected(),period));action.className='dropdown-item rounded-1';menu.append(action);}mute.append(toggle,menu);bulk.append(mute);toolbar.append(bulk);
    host.append(toolbar);selectionChanged();await refreshProjects();
  }
  return {
    async setAccount(uid) { if(state.uid===uid)return;await close();toolbar?.remove();document.querySelectorAll('.mt-rail-item').forEach(item=>item.remove());toolbar=bulk=null;state.uid=uid;navMarkup=null;readChecks.clear();document.querySelectorAll('[data-mt-project-options], [data-mt-project-read]').forEach(node=>node.remove());state.projects=null;if(uid){try{state.settings=(await api('settings')).settings;}catch{}applySettings();} },
    showProjects:()=>state.settings.showProjects,
    mountToolbar,selectionChanged,savePicker,closePicker,syncRoute,parkedRows:screen.parkedRows,
    changed(changes) {const saved=changes[`settings:${MTModel.account(state.uid)}`]?.newValue;if(saved){state.settings=saved;applySettings();}if(state.mode==='skipped' && changes[`skipIndex:${MTModel.account(state.uid)}`] && saved)render().catch(()=>{});if(changes[`projects:${MTModel.account(state.uid)}`])state.projects=null;for(const row of panel?.querySelectorAll('.mt-topic-row') || []){const status=changes[`read:${MTModel.account(state.uid)}:${row.dataset.tid}`]?.newValue;if(status){row.classList.toggle('unread',status.unread);row.dataset.mtReadState='known';}}if(changes[`projects:${MTModel.account(state.uid)}`])refreshProjects().catch(()=>{});},
  };
};
