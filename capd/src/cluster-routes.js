import { Elysia, t } from "elysia";
import { db } from "#db";
import { clusterDetail, listClusters } from "./account/clusters.js";
import { listEmailDomains } from "./account/email-domains.js";
import { accountsGate, keysOf, scopeOf } from "./account/scope.js";
import { listUserGroups } from "./account/user-groups.js";
import { authBeforeHandle } from "./auth.js";
import { expandRange, parseFilters, resolveRange } from "./events/analytics.js";
import { getStore } from "./events/index.js";
import { profileQueries } from "./events/profile-queries.js";
import { scopeGuard } from "./guards.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const ready = () => {
  const kind = getStore()?.kind;
  return !!profileQueries(getStore()) && kind !== "redis" && kind !== "off";
};

const rangeOf = async (siteKey, query) => {
  const r = resolveRange(await expandRange(siteKey, { range: "7d", ...query }));
  return {
    siteKey: await keysOf(siteKey),
    from: r.from,
    to: r.to,
    bucket: r.bucket,
  };
};

const range = {
  range: t.Optional(
    t.Union(
      ["1h", "24h", "7d", "30d", "90d", "1y", "all"].map((r) => t.Literal(r)),
    ),
  ),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
};

export const clusterRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .get(
    "/keys/:siteKey/clusters",
    async ({ params, query, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      if (!ready())
        return fail(
          set,
          501,
          "This analytics backend doesn't keep account events",
        );
      const ctx = await rangeOf(await scopeOf(params.siteKey), query);
      return {
        range: { from: ctx.from, to: ctx.to, bucket: ctx.bucket },
        ...(await listClusters(await scopeOf(params.siteKey), ctx, {
          sort: query.sort,
          limit: query.limit ?? 50,
          offset: query.offset ?? 0,
          min: query.min ?? 2,
        })),
      };
    },
    {
      query: t.Object({
        ...range,
        sort: t.Optional(
          t.Union([t.Literal("risk"), t.Literal("size"), t.Literal("recent")]),
        ),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
        offset: t.Optional(t.Integer({ minimum: 0, maximum: 100_000 })),
        min: t.Optional(t.Numeric({ minimum: 2, maximum: 10_000 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "List linked-account clusters",
        description:
          "Groups of accounts tied together over a range, 7d by default, by a shared device, an IP shared with other accounts in two or more 6-hour windows (or once, alongside a device, alias or burst), aliases of one email (plus tags and Gmail dots) or a burst of signups with the same email pattern. Each account joins the cluster of its strongest link, and two links merge only when half or more of the smaller one's accounts are in both, so chains of loosely linked accounts stay apart and clusters over 200 accounts form only when the links overlap by 80% or more. Devices shared by more than 100 accounts and IPs shared by more than 40 accounts in one window are skipped as kiosks or carrier networks, unless the IP is a datacenter or proxy, which is kept up to 1,000. score from 0 to 100 ranks a cluster by size, its share of risky and new accounts, signups within one hour and datacenter or proxy IPs. ring is true for clusters of 5 or more with a score of 50 or more, whose accounts get the account_ring signal. Cap recomputes the past 7 days for every key with account checks on every 15 minutes, and results are cached for a minute.",
      },
    },
  )
  .get(
    "/keys/:siteKey/clusters/:id",
    async ({ params, query, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      if (!ready())
        return fail(
          set,
          501,
          "This analytics backend doesn't keep account events",
        );
      if (!/^[0-9a-f]{16}$/i.test(params.id))
        return fail(set, 400, "Pass an account hash");
      const ctx = await rangeOf(await scopeOf(params.siteKey), query);
      const data = await clusterDetail(
        await scopeOf(params.siteKey),
        ctx,
        params.id,
      );
      return data ?? fail(set, 404, "Cluster not found");
    },
    {
      query: t.Object(range),
      detail: {
        tags: ["Accounts"],
        summary: "Read one linked-account cluster",
        description:
          "The cluster that holds an account, by the cluster id or any member's account hash, over a range, 7d by default. nodes lists its users with scores from 0 to 100 and block state, its shared devices and IPs with how many members used each, and its shared email aliases and patterns. edges lists every link between an account and a device, IP or email, and timeline counts signups, logins and failed logins per bucket. 404 means the account isn't in a cluster in that range.",
      },
    },
  )
  .get(
    "/keys/:siteKey/email-domains",
    async ({ params, query, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      if (!ready())
        return fail(
          set,
          501,
          "This analytics backend doesn't keep account events",
        );
      const sk = await scopeOf(params.siteKey);
      const ctx = await rangeOf(sk, query);
      return {
        range: { from: ctx.from, to: ctx.to, bucket: ctx.bucket },
        ...(await listEmailDomains(
          sk,
          { ...ctx, filters: parseFilters(query.f) },
          query,
        )),
      };
    },
    {
      query: t.Object({
        ...range,
        by: t.Optional(t.Union([t.Literal("domain"), t.Literal("ending")])),
        f: t.Optional(t.Union([t.String(), t.Array(t.String())])),
        search: t.Optional(t.String({ maxLength: 120 })),
        sort: t.Optional(
          t.Union(
            ["users", "signups", "blocked", "last"].map((s) => t.Literal(s)),
          ),
        ),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 20_000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "List email domains",
        description:
          "The email domains of the accounts with events in a range, 7d by default, or their endings such as .com and .co.uk with by=ending. Each row has its users, successful signups and logins, blocked for the users Cap blocked at least once and last for the latest event. Domains also have a kind of disposable, relay or free, or null. sort takes users, signups, blocked for the highest share of blocked users, or last. f filters the users as on the entities endpoint, such as country:DE. Accounts whose synced label isn't an email are left out. Only the 20,000 most recently seen accounts are read. accounts says how many were, and truncated is true when there were more.",
      },
    },
  )
  .get(
    "/keys/:siteKey/user-groups",
    async ({ params, query, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      if (!ready())
        return fail(
          set,
          501,
          "This analytics backend doesn't keep account events",
        );
      const ctx = await rangeOf(await scopeOf(params.siteKey), query);
      return {
        range: { from: ctx.from, to: ctx.to },
        ...(await listUserGroups(
          { ...ctx, filters: parseFilters(query.f) },
          query,
        )),
      };
    },
    {
      query: t.Object({
        ...range,
        by: t.Union(
          ["country", "network", "browser", "os"].map((s) => t.Literal(s)),
        ),
        f: t.Optional(t.Union([t.String(), t.Array(t.String())])),
        search: t.Optional(t.String({ maxLength: 120 })),
        sort: t.Optional(
          t.Union(
            ["users", "signups", "blocked", "last"].map((s) => t.Literal(s)),
          ),
        ),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 20_000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
      }),
      detail: {
        tags: ["Accounts"],
        summary: "Group users by country, network, browser or system",
        description:
          "The countries, networks, browsers or operating systems behind account events in a range, 7d by default, picked with by. Each row has its value, a name, its users, successful signups and logins, blocked for the users Cap blocked at least once, last for the latest event and trend for the users in each of about 24 equal steps of the range. value is a two-letter code for a country and the ASN for a network. f keeps the events that match, such as browser:Firefox, in the form the events endpoint takes. sort takes users, signups, blocked for the highest share of blocked users, or last.",
      },
    },
  );
