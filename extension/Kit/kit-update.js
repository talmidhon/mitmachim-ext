// בדיקת גרסה חדשה לתוסף דפדפן. תוסף לא יכול להתקין את עצמו מחדש, ולכן הוא רק מציע קישור לדף הגרסה.
// רק GitHub: ל-GitLab הדפדפן היה דורש הרשאה נוספת מהמשתמש.
// נשלחת רק בקשה לקובץ version.json, בלי עוגיות ובלי מידע על המשתמש.
globalThis.KitUpdate = (() => {
  const KEY = 'kitUpdate', DAY = 24 * 3600 * 1000, RETRY = 3600 * 1000, MAX_BYTES = 64 * 1024, MAX_HISTORY = 5;
  let pending = null;

  // תמיד ארבעה מספרים, כך ש-1.0.1 ו-1.0.1.0 שוות
  function parse(text) {
    const found = /^v?(\d+(?:\.\d+){1,3})$/.exec(String(text ?? '').trim());
    return found ? [...found[1].split('.').map(Number), 0, 0].slice(0, 4) : null;
  }
  function newer(a, b) {
    const [x, y] = [parse(a), parse(b)];
    if (!x || !y) return false;
    const at = x.findIndex((n, i) => n !== y[i]);
    return at >= 0 && x[at] > y[at];
  }
  const localized = (hebrew, others, language) => others?.[language]?.trim() ? others[language] : hebrew;

  // כל מה שהתחדש מאז הגרסה המותקנת, מהחדש לישן
  function notes(feed, installed, language) {
    const list = (Array.isArray(feed.history) ? feed.history : [])
      .filter(entry => newer(entry?.version, installed) && !newer(entry.version, feed.latest_version))
      .map(entry => ({version: entry.version, text: localized(entry.text, entry.text_i18n, language)}))
      .filter(entry => typeof entry.text === 'string' && entry.text.trim())
      .sort((a, b) => newer(a.version, b.version) ? -1 : 1).slice(0, MAX_HISTORY);
    if (list.length) return list;
    const text = localized(feed.whats_new, feed.whats_new_i18n, language);
    return typeof text === 'string' && text.trim() ? [{version: feed.latest_version, text}] : [];
  }

  /** הגרסה שמוצעת, או null כשאין חדשה. קובץ לא תקין נזרק כשגיאה ולא מוצע. */
  function read(feed, identity, installed, language) {
    if (!parse(feed?.latest_version)) throw Error('feed-invalid');
    if (!newer(feed.latest_version, installed)) return null;
    const version = feed.latest_version.trim().replace(/^v/, '');
    if (!/^[0-9a-f]{64}$/i.test(feed.sha256 ?? '')) throw Error('feed-invalid');
    if (feed.download_url !== `https://github.com/${identity.repository}/releases/download/v${version}/${identity.file}`) throw Error('feed-link');
    return {version, url: `https://github.com/${identity.repository}/releases/tag/v${version}`, notes: notes(feed, installed, language)};
  }

  async function download(identity) {
    const response = await fetch(`https://raw.githubusercontent.com/${identity.repository}/main/version.json`,
      {cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000)});
    if (!response.ok) throw Error(`http-${response.status}`);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw Error('feed-large');
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  async function run(language) {
    const manifest = chrome.runtime.getManifest();
    // מי שהתקין מחנות התוספים מתעדכן דרכה
    if (manifest.update_url) return {offer: null, announce: false};
    let state = (await chrome.storage.local.get(KEY))[KEY] ?? {};
    const now = Date.now();
    if (!(now >= state.checkedAt && now - state.checkedAt < (state.failed ? RETRY : DAY))) {
      try { state = {...state, offer: read(await download(KitIdentity), KitIdentity, manifest.version, language), failed: false}; }
      // בלי רשת או בסינון נשארים עם מה שידוע ומנסים שוב אחרי שעה
      catch { state = {...state, failed: true}; }
      state.checkedAt = now;
      await chrome.storage.local.set({[KEY]: state});
    }
    const offer = state.offer && newer(state.offer.version, manifest.version) ? state.offer : null;
    // על כל גרסה מודיעים פעם אחת בלבד
    const announce = !!offer && state.announced !== offer.version;
    return {offer, announce};
  }
  async function announced(version) {
    const state = (await chrome.storage.local.get(KEY))[KEY] ?? {};
    await chrome.storage.local.set({[KEY]: {...state, announced: version}});
  }
  return {
    KEY, newer, read,
    /** בודק לכל היותר פעם ביום. קריאות במקביל מקבלות אותה תשובה, ורק אחת מהן תודיע. */
    async check({language = 'he', announce = false} = {}) {
      const first = !pending;
      pending ??= run(language).finally(() => { pending = null; });
      const result = await pending;
      const tell = announce && first && result.announce;
      if (tell) await announced(result.offer.version);
      return {offer: result.offer, announce: tell};
    },
  };
})();
