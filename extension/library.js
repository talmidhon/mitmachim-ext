// Metadata only. Bodies, avatars and attachments are never cached by the extension.
globalThis.MTLibrary = (() => {
  let queue = Promise.resolve();
  const storage = () => chrome.storage.local;
  const id = value => { if (!/^[1-9]\d*$/.test(String(value))) throw Error('invalid-id'); return String(value); };
  const text = value => String(value || '').slice(0, 2000);
  const serial = task => {
    const result = queue.then(task); queue = result.catch(() => {}); return result;
  };
  const get = async key => (await storage().get(key))[key];
  // Hard ceiling for each list, far above normal use, so storage never fills up.
  const CAP = 5000, KEEP = [0, 50, 100, 500, CAP];
  const DEFAULTS = {keepRead:100, keepIgnored:CAP, keepMuted:CAP, showSkipped:true, showProjects:true, markOnOpen:true, details:'never', lastReply:'off', readCheck:true};
  const DETAILS = ['always','hour','day','never','none'], LAST_REPLY = ['off','day','hour','always'], META_CAP = 2000;
  const settings = async uid => ({...DEFAULTS, ...await get(`settings:${uid}`)});
  const typeOf = kind => kind === 'mute' ? 'muted' : ['ignore','unfollow'].includes(kind) ? 'ignored' : 'read';
  const ref = entry => ({tid:entry.tid, cid:entry.cid, categoryName:entry.categoryName, kind:entry.kind, until:entry.until || null});
  const topic = value => ({tid:id(value.tid), title:text(value.title) || `#${value.tid}`, cid:/^[1-9]\d*$/.test(String(value.cid)) ? String(value.cid) : '', categoryName:text(value.categoryName),...(typeof value.unread==='boolean'?{unread:value.unread}:{})});
  const page = (items, request) => {
    const offset = Math.max(0, Math.floor(Number(request.offset) || 0));
    const limit = Math.max(1, Math.min(50, Math.floor(Number(request.limit) || 30)));
    return {ids:items.slice(offset, offset + limit), total:items.length, offset, limit};
  };
  async function importLegacy(uid) {
    if (await get(`libraryImported:${uid}`)) return;
    const old = await storage().get([`history:${uid}`, `muted:${uid}`]);
    const index = await get(`skipIndex:${uid}`) || [];
    const known = new Set(index), latest = new Map();
    const events = old[`history:${uid}`] || [];
    for (const event of events) if (/^[1-9]\d*$/.test(String(event.tid))) latest.set(String(event.tid), event);
    for (const [tid, rule] of Object.entries(old[`muted:${uid}`] || {})) {
      if (!latest.has(tid)) latest.set(tid, {...rule, tid, kind:'mute', at:0});
    }
    // Legacy data is read only once, when management is opened, never on page scans.
    let batch = {}, count = 0;
    for (const [tid, event] of latest) {
      if (known.has(tid)) continue;
      index.push(tid); batch[`skip:${uid}:${tid}`] = {...topic(event), kind:event.kind, until:event.until || null, at:event.at || 0};
      if (++count % 50 === 0) { await storage().set(batch); batch = {}; }
    }
    await storage().set({...batch, [`skipIndex:${uid}`]:index, [`libraryImported:${uid}`]:true});
    // Original pre-0.4 journal stays intact for migration/recovery.
  }
  async function skipRefs(uid){
    const key=`skipRefs2:${uid}`,known=await get(key);if(known)return known;
    await importLegacy(uid);const index=await get(`skipIndex:${uid}`) || [],refs=[];
    // One-time migration of old journals, in bounded batches; later filters use metadata only.
    for(let offset=0;offset<index.length;offset+=50){
      const keys=index.slice(offset,offset+50).map(tid=>`skip:${uid}:${tid}`),batch=await storage().get(keys);
      for(const entry of Object.values(batch))if(entry)refs.push(ref(entry));
    }
    await storage().set({[key]:refs});return refs;
  }
  // Keeps the newest entries of each type. A mute that is still running is never dropped: it is needed to cancel it.
  async function prune(uid) {
    const refs = await skipRefs(uid), limits = await settings(uid), now = Date.now();
    const counts = {read:0, ignored:0, muted:0}, keys = {read:'keepRead', ignored:'keepIgnored', muted:'keepMuted'};
    const keep = [], drop = [];
    for (const item of refs) {
      const type = typeOf(item.kind);
      if (item.kind === 'mute' && item.until > now) keep.push(item);
      else if (counts[type] < limits[keys[type]] && keep.length < CAP) { counts[type]++; keep.push(item); }
      else drop.push(item.tid);
    }
    if (!drop.length) return;
    const gone = new Set(drop), index = await get(`skipIndex:${uid}`) || [];
    await storage().set({[`skipRefs2:${uid}`]:keep, [`skipIndex:${uid}`]:index.filter(tid => !gone.has(tid))});
    const saved = await storage().get(drop.map(tid => `saved:${uid}:${tid}`));
    await storage().remove(drop.flatMap(tid => saved[`saved:${uid}:${tid}`] ? [`skip:${uid}:${tid}`] : [`skip:${uid}:${tid}`, `read:${uid}:${tid}`]));
  }
  async function record(uid, message) {
    return serial(async () => {
      const tid = id(message.tid), key = `muted:${uid}`, indexKey = `skipIndex:${uid}`;
      const refs = await skipRefs(uid);
      const keys = [key,indexKey,`skip:${uid}:${tid}`,`saved:${uid}:${tid}`];
      const stored = await storage().get(keys), rules = stored[key] || {};
      for (const [muted, rule] of Object.entries(rules)) if (!(rule.until > Date.now())) delete rules[muted];
      const prior = stored[`skip:${uid}:${tid}`];
      const saved = stored[`saved:${uid}:${tid}`];
      const info = topic({...saved,...prior, ...message, title:message.title || prior?.title || saved?.title || rules[tid]?.title});
      const kind = message.action === 'follow' && message.until ? 'mute' : message.action;
      if (kind === 'mute') rules[tid] = {title:info.title, until:message.until};
      else if (['unfollow','ignore','follow','cancelMute'].includes(kind)) delete rules[tid];
      const event = {...info, kind, until:kind === 'mute' ? message.until : null, at:Date.now()};
      const entry = rules[tid] && ['read','unread'].includes(kind) ? {...event,kind:'mute',until:rules[tid].until} : event;
      await storage().set({
        [`skipRefs2:${uid}`]:[ref(entry), ...refs.filter(item => item.tid !== tid)],
        [key]:rules, [indexKey]:[tid,...(stored[indexKey] || []).filter(item => item !== tid)],
        [`skip:${uid}:${tid}`]:entry,
      });
      await prune(uid);
    });
  }

  // The stored keys of each kind, taken from the indexes so nothing has to be loaded to list them.
  async function keysOf(uid, kind) {
    if (kind === 'details') return [`metaIndex:${uid}`, ...(await get(`metaIndex:${uid}`) || []).map(tid => `meta:${uid}:${tid}`)];
    if (kind === 'skipped') return [`skipIndex:${uid}`, `skipRefs2:${uid}`, ...(await get(`skipIndex:${uid}`) || []).flatMap(tid => [`skip:${uid}:${tid}`, `read:${uid}:${tid}`])];
    return [`projects:${uid}`, `savedIndex:${uid}`, ...(await get(`savedIndex:${uid}`) || []).map(item => `saved:${uid}:${item.tid}`)];
  }
  // Empties one kind. Running mutes stay in the skipped list, so they can still be cancelled.
  async function clear(uid, kind) {
    if (kind === 'skipped') {
      const refs = await skipRefs(uid), now = Date.now(), keep = refs.filter(item => item.kind === 'mute' && item.until > now);
      const kept = new Set(keep.map(item => item.tid)), drop = (await get(`skipIndex:${uid}`) || []).filter(tid => !kept.has(tid));
      const saved = drop.length ? await storage().get(drop.map(tid => `saved:${uid}:${tid}`)) : {};
      await storage().set({[`skipRefs2:${uid}`]:keep, [`skipIndex:${uid}`]:keep.map(item => item.tid)});
      if (drop.length) await storage().remove(drop.flatMap(tid => saved[`saved:${uid}:${tid}`] ? [`skip:${uid}:${tid}`] : [`skip:${uid}:${tid}`, `read:${uid}:${tid}`]));
    } else if (kind === 'details' || kind === 'projects') await storage().remove(await keysOf(uid, kind));
    else throw Error('invalid-kind');
  }
  async function dispatch(uid, operation, request = {}) {
    if (!/^[1-9]\d*(@https:\/\/[^/]+)?$/.test(String(uid))) throw Error('invalid-account');
    return serial(async () => {
      const projectsKey = `projects:${uid}`, indexKey = `savedIndex:${uid}`;
      if(operation==='observeRead') {
        if(!Array.isArray(request.items) || request.items.length>50)throw Error('invalid-read-state');
        const items=request.items.filter(item=>typeof item.unread==='boolean').map(item=>({tid:id(item.tid),unread:item.unread}));
        const keys=items.flatMap(item=>[`saved:${uid}:${item.tid}`,`skip:${uid}:${item.tid}`]);
        const managed=keys.length?await storage().get(keys):{},writes={};
        for(const item of items)if(managed[`saved:${uid}:${item.tid}`] || managed[`skip:${uid}:${item.tid}`])writes[`read:${uid}:${item.tid}`]={unread:item.unread};
        if(Object.keys(writes).length)await storage().set(writes);return {ok:true};
      }

      if (operation === 'settings') return {settings:await settings(uid)};
      if (operation === 'saveSettings') {
        const next = await settings(uid);
        for (const name of ['keepRead','keepIgnored','keepMuted']) if (KEEP.includes(Number(request[name]))) next[name] = Number(request[name]);
        for (const name of ['showSkipped','showProjects','markOnOpen']) if (typeof request[name] === 'boolean') next[name] = request[name];
        if (DETAILS.includes(request.details)) next.details = request.details;
        if (LAST_REPLY.includes(request.lastReply)) next.lastReply = request.lastReply;
        if (typeof request.readCheck === 'boolean') next.readCheck = request.readCheck;
        await storage().set({[`settings:${uid}`]:next});await prune(uid);return {settings:next};
      }
      // What a topic row shows, kept on this computer so it is not asked for again.
      if (operation === 'getMeta') {
        const tids = (request.tids || []).slice(0, 50).map(id), stored = await storage().get(tids.map(tid => `meta:${uid}:${tid}`));
        return {items:Object.fromEntries(tids.map(tid => [tid, stored[`meta:${uid}:${tid}`]]).filter(([,value]) => value))};
      }
      if (operation === 'putMeta') {
        const fresh = (request.items || []).slice(0, 50).filter(item => item.data && JSON.stringify(item.data).length < 6000).map(item => ({tid:id(item.tid), at:Number(item.at) || Date.now(), data:item.data}));
        if (!fresh.length) return {ok:true};
        const tids = fresh.map(item => item.tid), index = [...tids, ...(await get(`metaIndex:${uid}`) || []).filter(tid => !tids.includes(tid))];
        await storage().set({...Object.fromEntries(fresh.map(item => [`meta:${uid}:${item.tid}`, {at:item.at, data:item.data}])), [`metaIndex:${uid}`]:index.slice(0, META_CAP)});
        if (index.length > META_CAP) await storage().remove(index.slice(META_CAP).map(tid => `meta:${uid}:${tid}`));
        return {ok:true};
      }
      if (operation === 'usage') {
        const sizes = {};
        for (const kind of ['details','skipped','projects']) sizes[kind] = await storage().getBytesInUse(await keysOf(uid, kind));
        return {sizes};
      }
      if (operation === 'clear') { await clear(uid, request.kind); return {ok:true}; }
      if (operation === 'projects') return {items:await get(projectsKey) || []};
      if (operation === 'createProject' || operation === 'renameProject') {
        const name = String(request.name || '').trim();
        if (!name || name.length > 80) throw Error('invalid-name');
        const projects = await get(projectsKey) || [];
        if (projects.some(p => p.name === name && p.id !== request.projectId)) throw Error('duplicate-name');
        let project;
        if (operation === 'createProject') { project = {id:crypto.randomUUID(),name,createdAt:Date.now()}; projects.push(project); }
        else { project = projects.find(p => p.id === request.projectId); if (!project) throw Error('missing-project'); project.name = name; }
        await storage().set({[projectsKey]:projects}); return {project};
      }
      if (operation === 'deleteProject') {
        const projects = await get(projectsKey) || [];
        if (!projects.some(p => p.id === request.projectId)) throw Error('missing-project');
        const index = await get(indexKey) || [];
        await storage().set({[projectsKey]:projects.filter(p => p.id !== request.projectId), [indexKey]:index.filter(item => item.projectId !== request.projectId)});
        const keys = index.filter(item => item.projectId === request.projectId).map(item => `saved:${uid}:${item.tid}`);
        if (keys.length) await storage().remove(keys);
        return {ok:true};
      }
      if (operation === 'saveTopics') {
        const projects = await get(projectsKey) || [];
        if (!projects.some(p => p.id === request.projectId)) throw Error('missing-project');
        if (!Array.isArray(request.topics) || !request.topics.length || request.topics.length > 500) throw Error('invalid-topics');
        const index = await get(indexKey) || [], map = new Map(index.map(item => [item.tid,item]));
        const writes = {};
        for (const value of request.topics) {
          const info = topic(value), ref = {tid:info.tid,projectId:request.projectId,cid:info.cid,categoryName:info.categoryName};
          map.set(info.tid,ref); writes[`saved:${uid}:${info.tid}`] = {...info,projectId:request.projectId,savedAt:Date.now()};
        }
        if (map.size > CAP && map.size > index.length) return {full:true, limit:CAP};
        await storage().set({...writes,[indexKey]:[...map.values()]}); return {count:request.topics.length};
      }
      if (operation === 'removeSaved') {
        const tid = id(request.tid), index = await get(indexKey) || [];
        await storage().set({[indexKey]:index.filter(item => item.tid !== tid)});
        await storage().remove(`saved:${uid}:${tid}`); return {ok:true};
      }
      if (['savedPage','projectIds','projectCategories'].includes(operation)) {
        const index = await get(indexKey) || [];
        const items = index.filter(item => (!request.projectId || item.projectId === request.projectId) && (!request.cid || item.cid === String(request.cid)) && (!request.cids?.length || request.cids.map(String).includes(item.cid)));
        if (operation === 'projectIds') return {ids:items.map(item => item.tid)};
        if (operation === 'projectCategories') return {items:[...new Map(items.filter(item => item.cid).map(item => [item.cid,{cid:item.cid,name:item.categoryName || `#${item.cid}`}])).values()]};
        const result = page(items,request), keys = result.ids.map(item => `saved:${uid}:${item.tid}`);
        const readKeys=result.ids.map(item=>`read:${uid}:${item.tid}`);
        const data = keys.length ? await storage().get([...keys,...readKeys]) : {};
        return {...result,ids:undefined,items:keys.map((key,index)=>data[key] && {...data[key],...(data[readKeys[index]] || {})}).filter(Boolean)};
      }
      if(operation==='skippedCategories'){const refs=await skipRefs(uid);return {items:[...new Map(refs.filter(item=>item.cid).map(item=>[item.cid,{cid:item.cid,name:item.categoryName || `#${item.cid}`}])).values()]};}
      if (operation === 'skippedPage') {
        await importLegacy(uid);
        const index = request.cids?.length || request.type?(await skipRefs(uid)).filter(item=>(!request.cids?.length || request.cids.map(String).includes(item.cid)) && (!request.type || typeOf(item.kind)===request.type)).map(item=>item.tid):await get(`skipIndex:${uid}`) || [], result = page(index,request);
        const keys = result.ids.map(tid => `skip:${uid}:${tid}`),readKeys=result.ids.map(tid=>`read:${uid}:${tid}`),data = keys.length ? await storage().get([...keys,...readKeys]) : {};
        return {...result,ids:undefined,items:keys.map((key,index)=>data[key] && {...data[key],...(data[readKeys[index]] || {})}).filter(Boolean)};
      }
      throw Error('invalid-operation');
    });
  }
  return {record,dispatch};
})();
