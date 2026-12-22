// The toolbar button: opens the extension's screens, and turns it on or off for another NodeBB forum.
(async () => {
  const HOME = 'https://mitmachim.top';
  const byId = id => document.getElementById(id);
  document.documentElement.lang = MT.language;
  document.documentElement.dir = MT.dir;
  for (const node of document.querySelectorAll('[data-text]')) node.textContent = MT.t(node.dataset.text);
  for (const node of document.querySelectorAll('[data-title]')) { node.title = MT.t(node.dataset.title); node.setAttribute('aria-label', node.title); }
  byId('version').textContent = MT.t('kit.version', {version:chrome.runtime.getManifest().version});
  const leadTo = target => {
    byId('site').textContent = new URL(target).host;
    byId('unread').href = `${target}/unread`;
    for (const screen of ['skipped','projects','manage']) byId(screen).href = `${target}/#${screen}`;
  };
  leadTo(HOME);
  document.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (link) { event.preventDefault(); chrome.tabs.create({url:link.href}); }
  });
  KitUpdate.check({language:MT.language}).then(({offer}) => {
    if (!offer) return;
    const update = byId('update');
    update.querySelector('span').textContent = `${MT.t('kit.update.title')} ${offer.version}`;
    update.href = offer.url;
    update.hidden = false;
  }).catch(() => {});
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  const url = tab?.url ? new URL(tab.url) : null;
  if (url?.protocol !== 'https:' || url.origin === HOME) return;
  const origins = [`${url.origin}/*`], enabled = await chrome.permissions.contains({origins});
  if (enabled) leadTo(url.origin);
  else {
    const probe = await chrome.scripting.executeScript({target:{tabId:tab.id}, world:'MAIN',
      func:() => !!(window.ajaxify && window.app?.user && window.config && window.config.relative_path === '')}).catch(() => []);
    if (!probe[0]?.result) return;
  }
  const row = byId('active'), toggle = row.querySelector('input');
  row.querySelector('small').textContent = url.host;
  toggle.checked = enabled;
  row.hidden = false;
  toggle.addEventListener('change', async () => {
    // The background registers the forum once the browser confirms the permission.
    if (toggle.checked) { if (await chrome.permissions.request({origins}).catch(() => false)) window.close(); else toggle.checked = false; return; }
    await chrome.permissions.remove({origins}); await chrome.tabs.reload(tab.id); window.close();
  });
})();
