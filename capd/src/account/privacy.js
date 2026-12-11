import { db, hgetall } from "#db";
import { getQueries, getStore } from "../events/index.js";
import { forgetFeedAccount } from "../policy/feeds.js";
import { listLists, projectLists, removeItems } from "../policy/lists.js";
import { forgetProfile } from "./profiles.js";
import { forgetVerdict } from "./review.js";
import { keysOf } from "./scope.js";
import { forgetAccount } from "./store.js";

const EVENT_MAX = 10_000;

const time = (v) => (Number(v) ? Number(v) : null);

const valuesOf = (record, prefix) =>
  Object.entries(record)
    .filter(([f]) => f.startsWith(prefix))
    .map(([f, v]) => ({ value: f.slice(prefix.length), at: time(v) }))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

const seenOf = (record, prefix) =>
  Object.entries(record)
    .filter(([f]) => f.startsWith(prefix))
    .map(([f, v]) => {
      const [at, family] = String(v).split("|");
      return { value: f.slice(prefix.length), family, at: time(at) };
    })
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

const parseJson = (raw) => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export async function exportAccount(sk, identity) {
  const short = identity.account.slice(0, 16);
  const [live, summary] = await Promise.all([
    hgetall(`acct:${sk}:${identity.account}`),
    hgetall(`acsum:${sk}:${identity.account}`),
  ]);
  const record = { ...summary, ...live };
  const [lists, events] = await Promise.all([
    listLists(),
    getQueries()
      ?.accountTimeline(
        { siteKey: await keysOf(sk), from: 0, to: Date.now() },
        short,
        EVENT_MAX,
      )
      .catch(() => null),
  ]);
  const hits = await Promise.all(
    lists.map((l) => db.hget(`list:${l.id}:items`, `account:${short}`)),
  );
  const [lat, lon, at] = (record.ll ?? "").split(",").map(Number);
  return {
    account: short,
    exportedAt: Date.now(),
    profile: {
      label: record.lb ?? null,
      firstSeen: time(record.first),
      lastSeen: time(record.last),
      lastSuccess: time(record.ok),
      lastActive: time(record.la),
      createdAt: time(record.ca),
      mfa: record.mfa ? record.mfa === "1" : null,
      factors: record.fa ? record.fa.split(",").filter(Boolean) : null,
      emailVerified: record.evf ? record.evf === "1" : null,
      traits: parseJson(record.tr),
      aliases: valuesOf(record, "al:").length,
    },
    trusted: {
      networks: valuesOf(record, "n:"),
      browsers: valuesOf(record, "d:"),
    },
    seen: {
      browsers: seenOf(record, "ds:"),
      ranges: seenOf(record, "dn:"),
    },
    history: {
      os: valuesOf(record, "ho:"),
      languages: valuesOf(record, "hl:"),
      deviceTypes: valuesOf(record, "hp:"),
      countries: valuesOf(record, "hc:"),
      networks: valuesOf(record, "ha:"),
      lastLocation: Number.isFinite(at) ? { lat, lon, at } : null,
    },
    lists: lists
      .filter((_, i) => hits[i] != null)
      .map(({ id, name }) => ({ id, name })),
    events: events?.events ?? [],
    eventsTruncated: (events?.events.length ?? 0) >= EVENT_MAX,
  };
}

export async function eraseAccount(sk, identity) {
  await forgetProfile(sk, identity.account);
  await forgetAccount(sk, identity);
  await forgetVerdict(sk, identity.account?.slice(0, 16));
  const shorts = [...new Set([identity.account, identity.ident])]
    .filter(Boolean)
    .map((h) => h.slice(0, 16));
  for (const list of await projectLists(sk))
    await removeItems(
      list.id,
      shorts.map((value) => ({ kind: "account", value })),
    );
  await forgetFeedAccount(sk, shorts);
  const store = getStore();
  let events = 0;
  for (const h of new Set([identity.account, identity.ident]))
    for (const key of await keysOf(sk))
      if (h && store?.deleteAccount)
        events += Number(await store.deleteAccount(key, h.slice(0, 16))) || 0;
  return { events };
}

export async function eraseSiteAccounts(sk) {
  let keys = 0;
  for (const match of [
    `ac*:${sk}`,
    `ac*:${sk}:*`,
    `rep:${sk}:*`,
    `repu:${sk}:*`,
    `reps:${sk}:*`,
    `emrep*:${sk}:*`,
    `connc:${sk}:*`,
  ]) {
    let cursor = "0";
    do {
      const [next, found] = await db.send("SCAN", [
        cursor,
        "MATCH",
        match,
        "COUNT",
        "1000",
      ]);
      cursor = String(next);
      if (found.length) keys += Number(await db.send("UNLINK", found)) || 0;
    } while (cursor !== "0");
  }
  keys +=
    Number(await db.send("UNLINK", [`review:${sk}`, `reviewlog:${sk}`])) || 0;
  const store = getStore();
  let events = 0;
  for (const key of await keysOf(sk))
    events += Number(await store?.deleteAccounts?.(key)) || 0;
  return { keys, events };
}
