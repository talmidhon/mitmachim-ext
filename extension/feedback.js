globalThis.MTFeedback = (() => {
  function toast(message,type='info',persistent=false) {
    const tray=document.querySelector('[component="toaster/tray"]');
    if(!tray)return null;
    const node=document.createElement('div');node.className=`alert alert-dismissible alert-${type} fade show`;
    node.setAttribute('component','toaster/toast');node.setAttribute('role',type==='danger'?'alert':'status');
    const close=document.createElement('button');close.type='button';close.className='btn-close';close.setAttribute('aria-label',MT.t('close'));
    close.addEventListener('click',()=>node.remove());
    const text=document.createElement('p');text.className='mb-0';text.textContent=message;
    if(!persistent)node.append(close);node.append(text);tray.prepend(node);
    if(!persistent)setTimeout(()=>node.remove(),6500);
    return node;
  }
  function notify(message,error=false) {
    chrome.runtime.sendMessage({action:'notify',text:String(message),kind:error?'danger':'success'})
      .then(response=>{if(!response?.result?.ok)toast(message,error?'danger':'success');})
      .catch(()=>toast(message,error?'danger':'success'));
  }
  return {notify,toast};
})();
