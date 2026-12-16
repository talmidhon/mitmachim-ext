// Constrain only the native unread filter; keep its selection and navigation handlers.
globalThis.MTCategoryFilter = (() => {
  let categories = [], queued = false;
  function apply() {
    queued = false;
    const enabled = /^\/unread(?:\/|$)/.test(location.pathname);
    for (const dropdown of document.querySelectorAll('[component="category/dropdown"]')) {
      if (!enabled) { dropdown.removeAttribute('data-mt-category-filter'); continue; }
      const list = dropdown.querySelector('[component="category/list"]');
      if (!list) continue;
      dropdown.setAttribute('data-mt-category-filter', '');
      const allowed = new Map(categories.map(category => [String(category.cid), category]));
      const search = dropdown.querySelector('[component="category-selector-search"] input')?.value.trim().toLocaleLowerCase() || '';
      const present = new Set();
      for (const item of list.querySelectorAll('[data-cid]')) {
        const cid = item.dataset.cid;
        present.add(cid);
        const category = allowed.get(cid);
        const visible = cid === 'all' || (category && category.name.toLocaleLowerCase().includes(search));
        item.toggleAttribute('data-mt-allowed', !!visible);
      }
      for (const category of categories) {
        const cid = String(category.cid);
        if (present.has(cid) || !category.name.toLocaleLowerCase().includes(search)) continue;
        const item = document.createElement('li'); item.className = 'category'; item.dataset.cid = cid;
        item.setAttribute('role', 'presentation'); item.setAttribute('data-mt-allowed', '');
        const link = document.createElement('a'); link.href = '#'; link.className = 'dropdown-item rounded-1 d-flex align-items-center gap-2'; link.setAttribute('role', 'menuitem');
        const label = document.createElement('span'); label.className = 'flex-grow-1'; label.textContent = category.name;
        const icon = document.createElement('i'); icon.setAttribute('component', 'category/select/icon');
        const params = new URLSearchParams(location.search);
        const selected = [...params.entries()].filter(([key]) => key === 'cid' || /^cid\[\d*\]$/.test(key)).flatMap(([,value]) => value.split(','));
        icon.className = 'flex-shrink-0 fa fa-fw fa-check' + (selected.includes(cid) ? '' : ' invisible');
        link.append(label, icon); item.append(link); list.append(item);
      }
      const visibleCount = list.querySelectorAll('[data-mt-allowed]:not([data-cid="all"])').length;
      list.querySelector('[component="category/no-matches"]')?.classList.toggle('hidden', visibleCount > 0);
    }
  }
  const schedule = () => { if (!queued) { queued = true; queueMicrotask(apply); } };
  new MutationObserver(changes => {
    if(changes.some(change => change.target.closest?.('[component="category/dropdown"]') || [...change.addedNodes].some(node => node.nodeType===1 && (node.matches?.('[component="category/dropdown"]') || node.querySelector?.('[component="category/dropdown"]')))))schedule();
  }).observe(document.body, {childList: true, subtree: true});
  document.addEventListener('input', event => {
    if (event.target.matches('[component="category/dropdown"] input')) schedule();
  });
  return { update(next) {
    // This is the same ajaxify.data.topics category set used by “mark as read”.
    categories = next.filter(category => /^[1-9]\d*$/.test(String(category.cid)) && typeof category.name === 'string');
    apply();
  } };
})();
