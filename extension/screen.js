// A local view in the existing forum content outlet; the forum shell is untouched.
globalThis.MTScreen = ({ui,onRoute}) => {
  let root,marker,parked,originalTitle,scrollTop=0,serial=Promise.resolve();
  const pageTitle=title=>`${title} | ${originalTitle.split(' | ').slice(1).join(' | ') || originalTitle}`;
  const normalize=()=>{if(/^#mt-(projects|skipped|manage)(?:\/|$)/.test(location.hash)){const hash=location.hash.replace(/^#mt-/,'#');history.replaceState(history.state,'',location.pathname+location.search+hash);}};
  normalize();
  const mode=()=>location.hash.match(/^#(?:mt-)?(projects|skipped|manage)(?:\/[^#?]+)?$/)?.[1] || '';
  async function leave(restore=true) {
    if(!root)return;
    const connected=marker?.isConnected;
    root.remove();root=null;
    if(connected && restore){marker.before(parked);marker.remove();document.title=originalTitle;window.scrollTo(0,scrollTop);}
    parked=marker=null;
    await ui('view',{active:false,restore:!!(connected&&restore)}).catch(()=>{});
  }
  async function enter(nextMode,title) {
    if(root?.isConnected){document.title=pageTitle(title);return root;}
    if(root)await leave(false);
    const host=document.getElementById('content');
    if(!host)throw Error('missing-forum-content');
    await ui('view',{active:true});
    if(location.pathname!=='/' || mode()!==nextMode)throw Error('navigation-changed');
    const original=[...host.childNodes];
    originalTitle=document.title;scrollTop=window.scrollY;
    marker=document.createComment('original forum view');host.prepend(marker);
    parked=document.createDocumentFragment();parked.append(...original);
    root=document.createElement('section');root.id='mt-workspace';root.className='row flex-fill';root.lang='he';root.dir='rtl';
    marker.after(root);document.title=pageTitle(title);window.scrollTo(0,0);
    return root;
  }
  function navigate(nextMode,projectId='') {
    if(location.pathname!=='/'){location.assign(`/#${nextMode}${projectId?'/'+encodeURIComponent(projectId):''}`);return;}
    const hash=`#${nextMode}${projectId?'/'+encodeURIComponent(projectId):''}`;
    if(location.hash!==hash)location.hash=hash;else onRoute();
  }
  // Native links own page navigation; local hashes select content after native completion.
  document.addEventListener('mt:page:ready',()=>{normalize();onRoute();});
  window.addEventListener('popstate',()=>{normalize();onRoute();});
  window.addEventListener('hashchange',()=>{normalize();onRoute();});
  return {
    ready:()=>!document.documentElement.dataset.mtPageLoading,mode,navigate,projectId:()=>{try{return decodeURIComponent(location.hash.match(/^#(?:mt-)?projects\/(.+)$/)?.[1]||'');}catch{return '';}},
    enter(nextMode,title){const task=serial.then(()=>enter(nextMode,title));serial=task.catch(()=>{});return task;},
    leave(restore=true){const task=serial.then(()=>leave(restore));serial=task.catch(()=>{});return task;},
    root:()=>root,
    parkedRows:()=>parked?[...parked.querySelectorAll('[component="category/topic"][data-tid]')]:[],
  };
};
