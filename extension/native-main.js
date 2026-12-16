// Runs in the forum's MAIN world. Markup comes from its installed templates.
globalThis.MTNativeMain=async(uid,operation,request)=>{
  if(Number(window.app?.user?.uid)!==uid || !uid)throw Error('account-changed');
  const app=window.app,$=window.jQuery;
  if(!app?.parseAndTranslate || !$)throw Error('native-components-unavailable');
  const render=async(name,data)=>{
    const html=await new Promise((resolve,reject)=>{
      try{const promise=app.parseAndTranslate(name,{...window.ajaxify?.data,config:window.config,...data},resolve);promise?.catch?.(reject);}catch(error){reject(error);}
    });
    if(typeof html==='string')return html;
    return $(html).toArray().map(node=>node.outerHTML || node.textContent || '').join('');
  };
  const escape=value=>String(value || '').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const selectorData=items=>items.map(item=>{
    const actual=/^[1-9]\d*$/.test(String(item.id))?[...(window.__mtNativeTopics?.topics.values() || [])].map(entry=>entry.data.category).find(category=>String(category?.cid)===String(item.id)):null;
    return {...(actual || {}),cid:String(item.id),name:escape(item.name),icon:actual?.icon || item.icon || 'fa-folder-o',bgColor:actual?.bgColor || 'transparent',color:actual?.color || 'var(--bs-body-color)',selected:!!item.selected};
  });
  const localSearch=node=>{
    const input=node.querySelector('[component="category-selector-search"] input');if(!input || input.dataset.mtLocalSearch)return;input.dataset.mtLocalSearch='true';
    input.addEventListener('keyup',event=>{event.stopImmediatePropagation();const term=input.value.toLocaleLowerCase();let visible=0;for(const entry of node.querySelectorAll('[data-cid]')){entry.hidden=!!term && !entry.textContent.toLocaleLowerCase().includes(term);if(!entry.hidden)visible++;}node.querySelector('[component="category/no-matches"]')?.classList.toggle('hidden',visible>0);},true);
    input.addEventListener('keydown',event=>{if(event.key!=='ArrowDown')return;event.stopImmediatePropagation();event.preventDefault();[...node.querySelectorAll('[data-cid]')].find(entry=>!entry.hidden && !entry.classList.contains('disabled'))?.querySelector('a,button')?.focus();},true);
  };
  if(operation==='render'){
    if(request.part==='pager')return {html:await render('partials/paginator',{pagination:request.pagination,template:{}})};
    if(request.part==='bar')return {html:await render('partials/topic-list-bar',{template:{},topic_count:0,topics:[],canPost:false,loggedIn:true,privileges:{}})};
    if(request.part==='categoryFilter'){
      const categories=selectorData(request.items || []),cids=(request.cids || []).map(String);
      categories.forEach(category=>{category.selected=cids.includes(category.cid);});
      const selectedCategory=cids.length>1?{name:'[[unread:multiple-categories-selected]]',icon:'fa-plus',bgColor:'#ddd'}:categories.find(category=>category.cid===cids[0]);
      return {html:await render('partials/category/filter-dropdown-left',{categoryItems:categories,selectedCids:cids,selectedCategory,allCategoriesUrl:'#',hideAll:false})};
    }
    if(request.part==='selector'){
      const categories=selectorData(request.items || []);
      return {html:await render('partials/category/selector-dropdown-left',{categoryItems:categories,selectCategoryLabel:request.label,selectCategoryIcon:request.icon || 'fa-list',showCategorySelectLabel:true,showSelect:false,selectedCategory:categories.find(item=>item.cid===request.value),allCategoriesUrl:'#',hideAll:true})};
    }
    if(request.part==='navigation'){
      const navigation=(request.items || []).map(item=>({route:item.href,text:escape(item.name),title:escape(item.name),iconClass:item.icon,class:'mt-rail-item',enabled:true,groups:[],properties:{loggedIn:true,guest:false,adminOnly:false}}));
      return {desktop:await render('partials/sidebar-left',{navigation}),mobile:await render('partials/mobile-nav',{navigation})};
    }
    throw Error('unsupported-native-part');
  }
  if(operation==='prompt')return await new Promise(resolve=>window.bootbox.prompt({title:escape(request.title),value:request.value || '',maxlength:80,callback:value=>resolve({value})}));
  if(operation==='confirm')return await new Promise(resolve=>window.bootbox.confirm({title:escape(request.title),message:escape(request.message),callback:confirmed=>resolve({confirmed:!!confirmed})}));
  if(operation==='pagePrompt')return await new Promise(resolve=>window.bootbox.prompt({title:escape(request.title),inputType:'number',value:request.current,min:1,max:request.count,callback:page=>resolve({page})}));
  if(operation==='closePicker'){$('[data-mt-project-picker]').modal('hide');return {ok:true};}
  if(operation==='pickProject'){
    const categorySelector=await app.require('categorySelector');let complete;
    const result=new Promise(resolve=>{complete=resolve;});
    const existing=new Set(document.querySelectorAll('.bootbox'));let observer,timer;
    const appeared=new Promise((resolve,reject)=>{
      const find=()=>{const node=[...document.querySelectorAll('.bootbox')].find(node=>!existing.has(node) && node.querySelector('.modal-title')?.textContent===request.title);if(node){observer?.disconnect();clearTimeout(timer);resolve($(node));}};
      observer=new MutationObserver(find);observer.observe(document.body,{childList:true,subtree:true});timer=setTimeout(()=>{observer.disconnect();reject(Error('native-picker-unavailable'));},8000);
    });
    // NodeBB versions differ: some return the modal, others create it asynchronously.
    let returned;try{returned=await categorySelector.modal({title:escape(request.title),defaultCategories:selectorData(request.items || []),selectedCids:[],hideAll:true,openOnLoad:true,onSubmit:category=>complete({projectId:String(category.cid)})});}catch(error){observer.disconnect();clearTimeout(timer);throw error;}
    const modal=returned?.jquery?returned:await appeared;observer?.disconnect();clearTimeout(timer);
    modal.attr('data-mt-project-picker','true');modal.one('hidden.bs.modal',()=>complete({canceled:true}));
    const label=await render('partials/category/selector-dropdown-left',{categoryItems:[],selectCategoryLabel:request.label,selectCategoryIcon:'fa-folder-open-o',showCategorySelectLabel:true,showSelect:false,hideAll:true});
    modal.find('[component="category-selector-selected"]').html($(label).find('[component="category-selector-selected"]').html());
    const add=document.createElement('button');add.type='button';add.className='btn btn-link';add.textContent=request.createLabel;add.addEventListener('click',()=>{complete({create:true});modal.modal('hide');});modal.find('.modal-footer').prepend(add);
    localSearch(modal.get(0));
    return await result;
  }
  if(operation==='topics'){
    if(!Array.isArray(request.items) || request.items.length>30 || !request.items.every(item=>/^[1-9]\d*$/.test(String(item.tid))))throw Error('invalid-topic-page');
    const cache=window.__mtNativeTopics?.uid===uid?window.__mtNativeTopics:(window.__mtNativeTopics={uid,topics:new Map(),users:new Map()});
    const compactUser=user=>Object.fromEntries(['uid','username','displayname','fullname','userslug','picture','status','icon:text','icon:bgColor','isLocal'].filter(key=>user?.[key]!==undefined).map(key=>[key,user[key]]));
    const compact=topic=>{
      const fields=['tid','cid','uid','index','slug','title','txTitle','titleEmoji','bookmark','timestampISO','timestamp','lastposttime','postcount','viewcount','votes','upvotes','downvotes','pinned','pinExpiry','pinExpiryISO','locked','deleted','scheduled','oldCid','followed','ignored','thumbs','tags','icons','unread','unreplied','isLocal'];
      const copy=Object.fromEntries(fields.filter(key=>topic[key]!==undefined).map(key=>[key,topic[key]]));
      copy.user=compactUser(topic.user);copy.category=topic.category?Object.fromEntries(['cid','name','slug','icon','color','bgColor','parentCid','backgroundImage','imageClass'].filter(key=>topic.category[key]!==undefined).map(key=>[key,topic.category[key]])):{};
      copy.teaser={};
      if(topic.teaserAt){copy.teaserAt=topic.teaserAt;copy.teaser=topic.teaser || {};}
      return copy;
    };
    for(const topic of (window.ajaxify?.data?.topics || []).slice(-60))if(topic.tid)cache.topics.set(String(topic.tid),{at:Date.now(),data:compact(topic)});
    const signal=AbortSignal.timeout(30000);let next=0;
    const get=async route=>{
      // The forum blocks bursts: space the requests, and stop altogether once it refuses.
      if(typeof setTimeout==='function'){const wait=next-Date.now();next=Math.max(Date.now(),next)+200;if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));}
      if(Date.now()<(window.__mtBlockedUntil || 0))throw Error('rate-limited');
      const response=await fetch(route,{credentials:'same-origin',signal});if(response.status===429)window.__mtBlockedUntil=Date.now()+600000;if(!response.ok)throw Error('topic-metadata-unavailable');
      const body=await response.json();if(Number(app.user.uid)!==uid)throw Error('account-changed');return body.response || body;
    };
    const age=value=>Number(value),maxAge=request.maxAge===undefined?600000:Number(request.maxAge);
    const excerpt=html=>String(html || '').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,300);
    const plain=value=>String(value || '').replace(/[&<>"']/g,char=>'&#'+char.charCodeAt(0)+';');
    const details=async item=>{
      const tid=String(item.tid),known=cache.topics.get(tid);
      if(known && Date.now()-known.at<Math.min(600000,maxAge))return {data:known.data,at:known.at};
      const stored=item.cached,fromStored=()=>({data:stored.data,at:stored.at});
      if(stored && Date.now()-stored.at<maxAge)return fromStored();
      let raw;try{raw=await get('/api/v3/topics/'+tid);}catch(error){if(stored)return fromStored();throw error;}
      let author=cache.users.get(String(raw.uid));
      if(!author){try{author=compactUser(await get('/api/user/uid/'+raw.uid));cache.users.set(String(raw.uid),author);}catch{author={uid:raw.uid};}}
      const data=compact({...raw,tid,slug:raw.slug || tid,category:{cid:raw.cid,name:plain(item.categoryName),slug:String(raw.cid)},user:author,unreplied:Number(raw.postcount)<=1,thumbs:Array.isArray(raw.thumbs)?raw.thumbs:[],tags:Array.isArray(raw.tags)?raw.tags:[],votes:raw.votes ?? Number(raw.upvotes || 0)-Number(raw.downvotes || 0)});
      return {data,at:Date.now(),changed:true};
    };
    // The last reply is asked for only when the user turned it on, on its own schedule.
    const load=async item=>{
      // Titles only: built from what is already on this computer, without asking the forum for anything.
      if(request.titlesOnly)return {tid:String(item.tid),slug:String(item.tid),cid:item.cid,title:plain(item.title),user:{},category:{cid:item.cid,name:plain(item.categoryName),slug:String(item.cid)},teaser:{},...(typeof item.unread==='boolean'?{unread:item.unread}:{})};
      const tid=String(item.tid);let {data,at,changed}=await details(item);
      if(item.cached?.data?.teaserAt>(data.teaserAt || 0))data={...data,teaser:item.cached.data.teaser,teaserAt:item.cached.data.teaserAt};
      if(request.teaserAge!==undefined && !(data.teaserAt && Date.now()-data.teaserAt<age(request.teaserAge))){
        try{const teaser=await get('/api/topic/teaser/'+tid);data={...data,teaser:teaser?.user?{timestampISO:teaser.timestampISO,timestamp:teaser.timestamp,user:compactUser(teaser.user),content:excerpt(teaser.content),index:teaser.index,pid:teaser.pid}:{},teaserAt:Date.now()};changed=true;}catch{}
      }
      cache.topics.set(tid,{at,data});if(changed)fresh.push({tid,at,data});
      return {...data,...(typeof item.unread==='boolean'?{unread:item.unread}:{})};
    };
    const topics=new Array(request.items.length),unavailable=[],fresh=[];let cursor=0;
    await Promise.all(Array.from({length:Math.min(2,request.items.length)},async()=>{while(cursor<request.items.length){const index=cursor++;try{topics[index]=await load(request.items[index]);topics[index].index=index;}catch{unavailable.push(String(request.items[index].tid));}}}));
    while(cache.topics.size>60)cache.topics.delete(cache.topics.keys().next().value);
    while(cache.users.size>60)cache.users.delete(cache.users.keys().next().value);
    if(Number(app.user.uid)!==uid)throw Error('account-changed');
    const available=topics.filter(Boolean);
    return {unavailable,fresh,states:available.filter(item=>typeof item.unread==='boolean').map(item=>({tid:String(item.tid),unread:item.unread})),html:await render('partials/topics_list',{topics:available,template:{},showSelect:request.showSelect!==false,nextStart:topics.length,config:window.config,'reputation:disabled':window.ajaxify?.data?.['reputation:disabled'] || false})};
  }
  if(operation==='hydrate'){
    const [selector,topicSelect,hooks,categoryFilter]=await app.require(['categorySelector','topicSelect','hooks','categoryFilter']);
    const root=document.getElementById(request.id);if(!root || !root.closest('#mt-workspace, #mt-toolbar'))return {ok:false};
    for(const node of root.querySelectorAll('[data-mt-native-filter]')){
      if(node.dataset.mtNativeReady)continue;node.dataset.mtNativeReady='true';
      categoryFilter.init($(node),{defaultCategories:selectorData(JSON.parse(node.dataset.mtItems || '[]')),selectedCids:JSON.parse(node.dataset.mtCids || '[]'),onHidden:({changed,selectedCids})=>{
        if(changed)node.dispatchEvent(new CustomEvent('mt:filter',{bubbles:true,detail:JSON.stringify({cids:selectedCids})}));
      }});
    }
    for(const node of root.querySelectorAll('[data-mt-native-select]')){
      if(node.dataset.mtNativeReady && !request.force)continue;node.dataset.mtNativeReady='true';
      const items=JSON.parse(node.dataset.mtItems || '[]'),read=node.dataset.mtRead==='true',value=node.dataset.mtValue || '';
      $(node).off('click show.bs.dropdown shown.bs.dropdown hide.bs.dropdown');
      const categories=selectorData(items);
      const options={defaultCategories:categories,selectedCids:read?[]:[value || 'all'],hideAll:true,template:'partials/category/selector-dropdown-left',onSelect:category=>{
        const cid=String(category.cid);if(read || cid==='all')instance.selectCategory(null);
        const toggle=node.querySelector('[data-bs-toggle="dropdown"]');if(toggle?.getAttribute('aria-expanded')==='true')toggle.click();
        node.dispatchEvent(new CustomEvent('mt:select',{bubbles:true,detail:JSON.stringify({id:cid==='all'?'':cid})}));
      }};
      if(read)Object.defineProperty(options,'disabledCids',{get(){categories.forEach(category=>{delete category.disabledClass;});return root.querySelector('.mt-topic-row.selected')?[]:['selected'];}});
      const instance=selector.init($(node),options);
      if(value && !read)instance.selectCategory(value);
      localSearch(node);
    }
    const list=root.querySelector('ul[component="category"]');
    if(list && !list.dataset.mtNativeReady){
      list.dataset.mtNativeReady='true';topicSelect.init(()=>list.dispatchEvent(new Event('mt:selection',{bubbles:true})),()=>root.querySelector('[data-mt-project-markread] [data-bs-toggle]')?.click(),$(list));
      if(hooks?.fire)hooks.fire('action:topics.loaded',{topics:[...list.querySelectorAll('[data-tid]')].map(node=>({tid:node.dataset.tid}))});
    }
    app.createUserTooltips?.($(root));$(root).find('.timeago').timeago?.();return {ok:true};
  }
  throw Error('unsupported-native-operation');
};
