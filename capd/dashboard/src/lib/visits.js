const AWAY = 4 * 3_600_000;
const OLDEST = 90 * 86_400_000;

const storeKey = (siteKey) => `cap_visit:${siteKey}`;

const read = (siteKey) => {
  try {
    return JSON.parse(localStorage.getItem(storeKey(siteKey))) ?? {};
  } catch {
    return {};
  }
};

const write = (siteKey, visit) => {
  try {
    localStorage.setItem(storeKey(siteKey), JSON.stringify(visit));
  } catch {}
};

export const noteVisit = (siteKey, now = Date.now()) => {
  const { last = 0, since = 0 } = read(siteKey);
  const returned = last && now - last >= AWAY;
  const from = returned ? last : since;
  if (!globalThis.document?.hidden) write(siteKey, { last: now, since: from });
  const age = now - from;
  return from && age >= AWAY && age <= OLDEST ? from : null;
};
