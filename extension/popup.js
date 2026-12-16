// The toolbar button: turn the extension on for another NodeBB forum, or off again.
(async () => {
  const HOME = 'https://mitmachim.top';
  const byId = id => document.getElementById(id);
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  let target = HOME;
  const open = () => chrome.tabs.create({url:`${target}/unread`});
  byId('open').addEventListener('click', open);
  const url = tab?.url ? new URL(tab.url) : null;
  if (url?.protocol !== 'https:' || url.origin === HOME) return;
  const origins = [`${url.origin}/*`];
  if (await chrome.permissions.contains({origins})) {
    target = url.origin;
    byId('disable').hidden = false;
    byId('disable').addEventListener('click', async () => {
      await chrome.permissions.remove({origins}); await chrome.tabs.reload(tab.id); window.close();
    });
    return;
  }
  const probe = await chrome.scripting.executeScript({target:{tabId:tab.id}, world:'MAIN',
    func:() => !!(window.ajaxify && window.app?.user && window.config && window.config.relative_path === '')}).catch(() => []);
  if (!probe[0]?.result) return;
  byId('enable').hidden = false;
  // The background registers the forum once the browser confirms the permission.
  byId('enable').addEventListener('click', async () => { if (await chrome.permissions.request({origins})) window.close(); });
})();
