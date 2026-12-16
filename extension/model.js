globalThis.MTModel = {
  expiry(period, now = new Date()) {
    const date = new Date(now);
    if (period === 'week') date.setDate(date.getDate() + 7);
    else {
      const months = { month: 1, six: 6, year: 12 }[period];
      if (!months) throw new Error('Invalid period');
      const day = date.getDate();
      date.setDate(1); date.setMonth(date.getMonth() + months);
      const end = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      date.setDate(Math.min(day, end));
    }
    return date.getTime();
  },
  active(rule, now = Date.now()) { return !!rule && Number.isFinite(rule.until) && rule.until > now; },
  account(uid, origin = globalThis.location?.origin) { return !origin || origin === 'https://mitmachim.top' ? uid : `${uid}@${origin}`; },
  key(uid) { return `muted:${this.account(uid)}`; },
};
