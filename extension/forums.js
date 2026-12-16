// Forums the user added. The manifest's own forum needs no registration.
(() => {
  const HOME = 'https://mitmachim.top/*';
  const added = origins => (origins || []).filter(pattern => pattern !== HOME && pattern.startsWith('https://') && !pattern.includes('://*'));
  async function register(pattern) {
    const ids = chrome.runtime.getManifest().content_scripts.map((_, index) => `${pattern}#${index}`);
    const known = await chrome.scripting.getRegisteredContentScripts({ids});
    if (known.length) await chrome.scripting.unregisterContentScripts({ids:known.map(script => script.id)});
    await chrome.scripting.registerContentScripts(chrome.runtime.getManifest().content_scripts.map((script, index) => ({
      id:ids[index], matches:[pattern], runAt:script.run_at, ...(script.js ? {js:script.js} : {}), ...(script.css ? {css:script.css} : {}),
    })));
  }
  chrome.permissions?.onAdded.addListener(async ({origins}) => {
    for (const pattern of added(origins)) {
      await register(pattern);
      for (const tab of await chrome.tabs.query({url:pattern})) await chrome.tabs.reload(tab.id);
    }
  });
  chrome.permissions?.onRemoved.addListener(async ({origins}) => {
    const scripts = await chrome.scripting.getRegisteredContentScripts();
    const ids = scripts.filter(script => added(origins).some(pattern => script.id.startsWith(`${pattern}#`))).map(script => script.id);
    if (ids.length) await chrome.scripting.unregisterContentScripts({ids});
  });
  // Registrations are cleared when the extension updates; the permissions are not.
  chrome.runtime.onInstalled?.addListener(async () => {
    for (const pattern of added((await chrome.permissions.getAll()).origins)) await register(pattern);
  });
})();
