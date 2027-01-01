import { Elysia, t } from "elysia";
import { db, incrWithTtl } from "#db";
import {
  addedBy,
  applyBlocks,
  BLOCK_ACTIONS,
  blockedEntries,
  ENTRY_KINDS,
  SYNC_ACTIONS,
} from "./account/blocking.js";
import { ACCOUNTS_OFF, accountConfig } from "./account/policy.js";
import { labels } from "./account/profiles.js";
import { dropVerdicts } from "./account/review.js";
import { checkSecret } from "./account/routes.js";
import { accountsGate, readableKeys, scopeOf } from "./account/scope.js";
import { record } from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { getQueries } from "./events/index.js";
import { ExploreError } from "./events/queries.js";
import { scopeGuard } from "./guards.js";
import {
  exploreReady,
  filterLists,
  resolveExploreRange,
} from "./insight-routes.js";
import { setFlags } from "./policy/lists.js";
import valkeyRateLimit from "./ratelimit.js";

const MASS_CAP = 10_000;
const SAMPLE = 20;
const SYNC_MAX = 1_000;
const SYNC_PER_MINUTE = 120;
const COLUMN = { user: "account", device: "fp", ip: "ip" };
const MAX_EXPIRES = 315_360_000;

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const actionSchema = t.Union(BLOCK_ACTIONS.map((a) => t.Literal(a)));
const syncActionSchema = t.Union(SYNC_ACTIONS.map((a) => t.Literal(a)));
const expiresSchema = t.Optional(
  t.Union([t.Number({ minimum: 0, maximum: MAX_EXPIRES }), t.Null()]),
);

export const blockRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .post(
    "/keys/:siteKey/blocks",
    async ({ params, body, set, actor, scope }) => {
      const sk = params.siteKey;
      if (!(await db.exists(`key:${sk}`)))
        return fail(set, 404, "Key not found");
      const pid = await scopeOf(sk);
      const targets = [...(body.targets ?? [])];
      let matched = null;
      if (body.filter != null || body.entity) {
        if (!body.entity)
          return fail(set, 400, "Pick an entity: user, device or ip");
        if (!exploreReady())
          return fail(set, 409, "This server doesn't keep single events");
        try {
          const r = await resolveExploreRange(sk, body.range);
          matched = await getQueries().exploreDistinct(
            { siteKey: await readableKeys(scope, sk), from: r.from, to: r.to },
            body.filter ?? null,
            await filterLists(sk, body.filter),
            COLUMN[body.entity],
            MASS_CAP,
          );
        } catch (e) {
          if (e instanceof ExploreError) return fail(set, 400, e.message);
          throw e;
        }
        targets.push(
          ...matched.values.map((value) => ({ kind: body.entity, value })),
        );
      }
      if (body.dryRun) {
        const sample = targets.slice(0, SAMPLE);
        const names = await labels(
          pid,
          sample.filter((s) => s.kind === "user").map((s) => s.value),
        );
        const listed = body.targets?.length ?? 0;
        return {
          count: (matched?.count ?? 0) + listed,
          sample: sample.map((s) => ({
            kind: s.kind,
            value: s.value,
            label: names[s.value] ?? null,
          })),
          ...(matched && { capped: matched.count > MASS_CAP }),
        };
      }
      if (!targets.length) return fail(set, 400, "Nothing matched");
      const res = await applyBlocks(pid, {
        action: body.action,
        targets,
        expires: body.expires ?? null,
        note: body.note ?? "",
        by: addedBy(actor),
      });
      if (res.error) return fail(set, 400, res.error);
      await dropVerdicts(
        pid,
        [...targets, ...res.changed]
          .filter((t) => t.kind === "user")
          .map((t) => t.value),
        body.action,
        addedBy(actor),
      );
      return {
        success: true,
        ...res,
        ...(matched && {
          matched: matched.count,
          capped: matched.count > MASS_CAP,
        }),
      };
    },
    {
      body: t.Object({
        action: actionSchema,
        targets: t.Optional(
          t.Array(
            t.Object({
              kind: t.Union(ENTRY_KINDS.map((k) => t.Literal(k))),
              value: t.String({ minLength: 1, maxLength: 512 }),
              expires: expiresSchema,
            }),
            { maxItems: MASS_CAP },
          ),
        ),
        filter: t.Optional(t.Any()),
        entity: t.Optional(
          t.Union([t.Literal("user"), t.Literal("device"), t.Literal("ip")]),
        ),
        range: t.Optional(
          t.Union([
            t.Union(
              ["1h", "24h", "7d", "30d", "90d", "1y", "all"].map((r) =>
                t.Literal(r),
              ),
            ),
            t.Object({ from: t.Number(), to: t.Number() }),
          ]),
        ),
        expires: expiresSchema,
        note: t.Optional(t.String({ maxLength: 200 })),
        dryRun: t.Optional(t.Boolean()),
      }),
      detail: {
        tags: ["Lists"],
        summary: "Block, challenge or unblock users, devices and IPs",
        description:
          "action is block, challenge, allow or unblock. targets is a list of { kind, value } where kind is user (account hash or the site's user id), email, device (pawprint), ip or cidr. Instead of, or with, targets, pass a filter tree in filter with entity user, device or ip and a range, which picks every distinct one that matched, up to 10,000. Blocked entries go on the key's block list and the siteverify account verdict denies them. Challenged entries go on the key's challenge list and siteverify asks the site to step up. Allowed entries go on the key's allow list, whose rule sits above every other account rule, so siteverify lets them through. Unblock removes an entry from all three. expires is seconds, or null for forever. dryRun returns count and a sample without changing anything.",
      },
    },
  )
  .post(
    "/keys/:siteKey/flags",
    async ({ params, body, set, actor }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      const res = await setFlags(
        await scopeOf(params.siteKey),
        body.targets,
        body.flagged,
        addedBy(actor),
      );
      if (res.error) set.status = 400;
      return res;
    },
    {
      body: t.Object({
        flagged: t.Boolean(),
        targets: t.Array(
          t.Object({
            kind: t.Union([
              t.Literal("user"),
              t.Literal("device"),
              t.Literal("ip"),
            ]),
            value: t.String({ minLength: 1, maxLength: 128 }),
          }),
          { minItems: 1, maxItems: MASS_CAP },
        ),
      }),
      detail: {
        tags: ["Lists"],
        summary: "Flag users, devices and IPs, or remove their flag",
        description:
          "Flagged entries go on the project's Flagged list, which Cap creates with the first flag. A flag changes nothing for the visitor unless one of your rules uses that list. kind is user (account hash), device (pawprint) or ip. changed has the entries that weren't already in the state you asked for.",
      },
    },
  )
  .get(
    "/keys/:siteKey/blocks",
    async ({ params, query, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`)))
        return fail(set, 404, "Key not found");
      return blockedEntries(await scopeOf(params.siteKey), query);
    },
    {
      query: t.Object({
        action: t.Optional(
          t.Union([
            t.Literal("block"),
            t.Literal("challenge"),
            t.Literal("allow"),
          ]),
        ),
        kind: t.Optional(t.String({ maxLength: 20 })),
        search: t.Optional(t.String({ maxLength: 120 })),
        page: t.Optional(t.Integer({ minimum: 1, maximum: 10_000 })),
      }),
      detail: {
        tags: ["Lists"],
        summary: "List blocked and challenged entries",
        description:
          "Entries on the key's block and challenge lists, or its allow list with action allow, newest first, 50 per page. Each row has kind (user, device, ip, cidr or an older list kind), value, the user's label, action, expiresAt, note, by and addedAt. action and kind narrow the rows, and search matches the value, label or note.",
      },
    },
  );

export const syncRoutes = new Elysia({ detail: { tags: ["Accounts"] } })
  .use(valkeyRateLimit({ duration: 10_000, max: 30 }))
  .post(
    "/:siteKey/sync",
    async ({ params, body, set }) => {
      const sk = params.siteKey;
      const [status, keyConfig] = await checkSecret(sk, body.secret);
      if (status) return fail(set, status, keyConfig);
      if (!accountConfig(keyConfig).enabled)
        return fail(set, 403, ACCOUNTS_OFF);
      const minute = Math.floor(Date.now() / 60_000);
      if ((await incrWithTtl(`syncrl:${sk}:${minute}`, 61)) > SYNC_PER_MINUTE)
        return fail(set, 429, "Rate limit exceeded");
      const errors = [];
      const runs = [];
      body.events.forEach((event, index) => {
        const [range, prefix] = event.ip?.includes("/")
          ? event.ip.split("/")
          : [];
        if (
          /^\d+$/.test(prefix ?? "") &&
          Number(prefix) < (range.includes(":") ? 16 : 8)
        ) {
          errors.push({
            index,
            error:
              "Sync can't take a range wider than /8, or /16 on IPv6. Send smaller ranges",
          });
          return;
        }
        if (event.ip && event.action === "allow") {
          errors.push({
            index,
            error:
              "Sync can't mark an IP address or range safe. Name a user or a device, or mark it safe from the dashboard",
          });
          return;
        }
        const id = event.user?.id;
        const targets = [
          id != null && id !== ""
            ? { kind: "user", value: String(id), siteId: true }
            : event.user?.email && { kind: "email", value: event.user.email },
          event.ip && {
            kind: event.ip.includes("/") ? "cidr" : "ip",
            value: event.ip,
          },
          event.device && { kind: "device", value: event.device },
        ]
          .filter(Boolean)
          .map((target) => ({ ...target, index }));
        if (!targets.length) {
          errors.push({ index, error: "Name a user, ip or device" });
          return;
        }
        const key = `${event.action}|${event.expires ?? ""}|${event.reason ?? ""}`;
        const last = runs.at(-1);
        if (last?.key === key) last.targets.push(...targets);
        else runs.push({ key, event, targets });
      });
      let applied = 0;
      const tally = {};
      for (const run of runs) {
        const res = await applyBlocks(await scopeOf(sk), {
          action: run.event.action,
          targets: run.targets,
          expires: run.event.expires ?? null,
          note: run.event.reason ?? "",
          by: "sync",
          owner: "sync",
        });
        if (res.error) {
          for (const index of new Set(run.targets.map((x) => x.index)))
            errors.push({ index, error: res.error });
          continue;
        }
        applied += res.applied;
        tally[run.event.action] = (tally[run.event.action] ?? 0) + res.applied;
        for (const s of res.skipped) {
          const target = run.targets.find(
            (x) => String(x.value).trim() === s.value,
          );
          errors.push({
            index: target?.index ?? -1,
            error:
              s.reason === "held"
                ? `The dashboard or a feed already manages this ${target?.kind ?? "value"}, so sync left it alone: ${s.value}`
                : `${s.reason === "invalid" ? "Invalid" : "Unknown"} ${target?.kind ?? "value"}: ${s.value}`,
          });
        }
      }
      errors.sort((a, b) => a.index - b.index);
      if (applied)
        record({
          siteKey: sk,
          kind: "blocks",
          actor: { type: "sync", name: "Site sync" },
          count: applied,
          route: "POST /:siteKey/sync",
          summary: Object.entries(tally)
            .filter(([, n]) => n)
            .map(
              ([action, n]) =>
                `${
                  {
                    block: "blocked",
                    challenge: "challenged",
                    allow: "marked safe",
                    unblock: "unblocked",
                    unallow: "unmarked safe",
                  }[action] ?? action
                } ${n.toLocaleString("en")} ${n === 1 ? "entry" : "entries"}`,
            )
            .join(", "),
        }).catch(() => {});
      return { success: true, applied, errors };
    },
    {
      body: t.Object({
        secret: t.String({ maxLength: 256 }),
        events: t.Array(
          t.Object({
            action: syncActionSchema,
            user: t.Optional(
              t.Object({
                id: t.Optional(
                  t.Union([t.String({ maxLength: 256 }), t.Number()]),
                ),
                email: t.Optional(t.String({ maxLength: 320 })),
              }),
            ),
            ip: t.Optional(t.String({ maxLength: 64 })),
            device: t.Optional(t.String({ maxLength: 64 })),
            expires: expiresSchema,
            reason: t.Optional(t.String({ maxLength: 200 })),
          }),
          { minItems: 1, maxItems: SYNC_MAX },
        ),
      }),
      detail: {
        summary: "Sync the site's bans and safe accounts",
        description:
          "Send the site's own bans and safe accounts so Cap enforces them. Authenticate with the key's secret, like siteverify. Each event has action block, challenge, allow, unblock or unallow and names a user by id or email, an ip or CIDR range, or a pawprint. Allow puts a user or device on the allow list, and never an ip or range. Ranges can't be wider than /8, or /16 on IPv6. Unblock removes it from every list, and unallow only from the allow list. Sync only changes or removes entries that sync added, and reports the others in errors. expires is seconds, or null for forever, and reason becomes the entry's note. Up to 1,000 events per call. Sending the same events again changes nothing, and Cap doesn't send these back through entity webhooks.",
      },
    },
  );
