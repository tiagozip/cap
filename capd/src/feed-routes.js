import { Elysia, t } from "elysia";
import { db } from "#db";
import { defer } from "#platform";
import { scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import {
  clearFeedStatus,
  FEED_ACTIONS,
  FEED_FORMATS,
  FEED_KINDS,
  feedStatus,
  getFeeds,
  lockFeed,
  newFeedId,
  newFeedSecret,
  publicFeed,
  releaseFeed,
  runFeed,
  saveFeeds,
  validateFeed,
} from "./policy/feeds.js";
import valkeyRateLimit from "./ratelimit.js";

const keyExists = async (siteKey) => !!(await db.exists(`key:${siteKey}`));

const fail = (set, status, error, field) => {
  set.status = status;
  return { success: false, error, ...(field && { field }) };
};

const withStatus = async (siteKey, feed) =>
  publicFeed(feed, await feedStatus(siteKey, feed.id));

const header = t.Object({
  name: t.String({ maxLength: 64 }),
  value: t.Optional(t.String({ maxLength: 1000 })),
});

const feedBody = (optional) => {
  const wrap = optional ? t.Optional : (x) => x;
  return t.Object({
    name: wrap(t.String({ maxLength: 60 })),
    url: wrap(t.String({ maxLength: 2048 })),
    format: wrap(t.Union(FEED_FORMATS.map((f) => t.Literal(f)))),
    kind: wrap(t.Union(FEED_KINDS.map((k) => t.Literal(k)))),
    action: wrap(t.Union(FEED_ACTIONS.map((a) => t.Literal(a)))),
    interval: t.Optional(t.Integer({ minimum: 300, maximum: 604_800 })),
    enabled: t.Optional(t.Boolean()),
    headers: t.Optional(t.Array(header, { maxItems: 10 })),
  });
};

export const feedRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get(
    "/keys/:siteKey/feeds",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const pid = await scopeOf(params.siteKey);
      const feeds = await getFeeds(pid);
      return {
        feeds: await Promise.all(feeds.map((f) => withStatus(pid, f))),
      };
    },
    {
      detail: {
        tags: ["Lists"],
        summary: "List feeds",
        description:
          "The URLs Cap pulls blocks, challenges or allowed entries from for this key's project, with the last run and secret hint of each.",
      },
    },
  )
  .post(
    "/keys/:siteKey/feeds",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const { feed, error, field } = validateFeed(body, null);
      if (error) return fail(set, 400, error, field);
      const feeds = await getFeeds(await scopeOf(params.siteKey));
      const secret = newFeedSecret();
      const created = {
        ...feed,
        id: newFeedId(),
        secret,
        created: Date.now(),
      };
      if (
        !(await saveFeeds(await scopeOf(params.siteKey), [...feeds, created]))
      )
        return fail(set, 400, "You can add at most 10 feeds to a key");
      if (created.enabled)
        defer(runFeed(await scopeOf(params.siteKey), created).catch(() => {}));
      return { success: true, feed: publicFeed(created, null), secret };
    },
    {
      body: feedBody(false),
      detail: {
        tags: ["Lists"],
        summary: "Add a feed",
        description:
          'Creates a feed and returns its signing secret once in secret. Cap signs every fetch with a cap-signature header, t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.GET <url>" with the secret>.',
      },
    },
  )
  .put(
    "/keys/:siteKey/feeds/:id",
    async ({ params, body, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const feeds = await getFeeds(await scopeOf(params.siteKey));
      const current = feeds.find((f) => f.id === params.id);
      if (!current) return fail(set, 404, "Feed not found");
      const { feed, error, field } = validateFeed(body, current);
      if (error) return fail(set, 400, error, field);
      const next = { ...current, ...feed };
      const release =
        next.kind !== current.kind || next.action !== current.action;
      const refetch =
        release ||
        next.format !== current.format ||
        next.url !== current.url ||
        JSON.stringify(next.headers) !== JSON.stringify(current.headers);
      const pid = await scopeOf(params.siteKey);
      const save = async () => {
        if (release) await releaseFeed(pid, current);
        else if (refetch) await clearFeedStatus(pid, current.id);
        await saveFeeds(
          pid,
          feeds.map((f) => (f.id === params.id ? next : f)),
        );
      };
      if (
        (refetch ? await lockFeed(pid, current.id, save) : await save())?.busy
      )
        return fail(set, 409, "This feed is running. Try again soon");
      if (refetch && next.enabled)
        defer(runFeed(await scopeOf(params.siteKey), next).catch(() => {}));
      return {
        success: true,
        feed: await withStatus(await scopeOf(params.siteKey), next),
      };
    },
    {
      body: feedBody(true),
      detail: { tags: ["Lists"], summary: "Change a feed" },
    },
  )
  .delete(
    "/keys/:siteKey/feeds/:id",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const feeds = await getFeeds(await scopeOf(params.siteKey));
      const current = feeds.find((f) => f.id === params.id);
      if (!current) return fail(set, 404, "Feed not found");
      const pid = await scopeOf(params.siteKey);
      const done = await lockFeed(pid, current.id, async () => {
        await saveFeeds(
          pid,
          feeds.filter((f) => f.id !== params.id),
        );
        return { removed: await releaseFeed(pid, current) };
      });
      if (done.busy)
        return fail(set, 409, "This feed is running. Try again soon");
      return { success: true, removed: done.removed };
    },
    { detail: { tags: ["Lists"], summary: "Delete a feed" } },
  )
  .post(
    "/keys/:siteKey/feeds/:id/run",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const feed = (await getFeeds(await scopeOf(params.siteKey))).find(
        (f) => f.id === params.id,
      );
      if (!feed) return fail(set, 404, "Feed not found");
      const res = await runFeed(await scopeOf(params.siteKey), feed, {
        force: true,
        shrink: true,
      });
      if (res.busy)
        return fail(set, 409, "This feed is already running. Try again soon");
      if (!res.status) return fail(set, 404, "Feed not found");
      return { success: res.status.ok, feed: publicFeed(feed, res.status) };
    },
    { detail: { tags: ["Lists"], summary: "Run a feed now" } },
  )
  .post(
    "/keys/:siteKey/feeds/:id/rotate",
    async ({ params, set }) => {
      if (!(await keyExists(params.siteKey)))
        return fail(set, 404, "Key not found");
      const pid = await scopeOf(params.siteKey);
      const feeds = await getFeeds(pid);
      const current = feeds.find((f) => f.id === params.id);
      if (!current) return fail(set, 404, "Feed not found");
      const secret = newFeedSecret();
      const next = { ...current, secret };
      await saveFeeds(
        pid,
        feeds.map((f) => (f.id === params.id ? next : f)),
      );
      return { success: true, feed: await withStatus(pid, next), secret };
    },
    {
      detail: {
        tags: ["Lists"],
        summary: "Rotate a feed's secret",
        description:
          "Replaces the secret Cap signs this feed's requests with. The response holds the new secret, shown only once.",
      },
    },
  );
