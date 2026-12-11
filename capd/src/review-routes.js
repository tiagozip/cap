import { Elysia, t } from "elysia";
import { db } from "#db";
import { addedBy } from "./account/blocking.js";
import {
  DECISIONS,
  decideAccount,
  reviewQueue,
  undoDecision,
  verdictQuality,
} from "./account/review.js";
import { accountsGate, scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { expandRange } from "./events/analytics.js";
import { scopeGuard } from "./guards.js";
import valkeyRateLimit from "./ratelimit.js";

const MAX_EXPIRES = 315_360_000;
const SKIP_MAX = 500;
const RANGES = ["1h", "24h", "7d", "30d", "90d", "1y", "all"];

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const rangeQuery = {
  range: t.Optional(t.Union(RANGES.map((r) => t.Literal(r)))),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
};

const accountParams = t.Object({
  siteKey: t.String(),
  account: t.String({ pattern: "^[0-9a-f]{16}$" }),
});

const noEvents = (set) =>
  fail(set, 409, "This server doesn't keep account events");

export const reviewRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }], tags: ["Accounts"] },
})
  .use(valkeyRateLimit({ max: 240, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .onBeforeHandle(async ({ params, set }) => {
    if (params?.siteKey && !(await db.exists(`key:${params.siteKey}`)))
      return fail(set, 404, "Key not found");
  })
  .get(
    "/keys/:siteKey/review",
    async ({ params, query, set }) => {
      const data = await reviewQueue(await scopeOf(params.siteKey), {
        ...(await expandRange(params.siteKey, { range: "7d", ...query })),
        page: query.page,
        limit: query.limit,
        skip: (query.skip ?? "").split(",").filter(Boolean).slice(0, SKIP_MAX),
      });
      return data ?? noEvents(set);
    },
    {
      query: t.Object({
        ...rangeQuery,
        page: t.Optional(t.Integer({ minimum: 1, maximum: 1000 })),
        limit: t.Optional(t.Integer({ minimum: 1, maximum: 50 })),
        skip: t.Optional(t.String({ maxLength: SKIP_MAX * 17 })),
      }),
      detail: {
        summary: "List accounts waiting for review",
        description:
          "Users from account events in a range, 7 days by default, whose latest takeover or abuse score is 70 or more or who were asked for a code, and that nobody has decided on yet. Accounts with a review decision or on the key's block, challenge or allow list are left out. Rows are ordered by the higher of the latest takeover and abuse scores, and each has scores from 0 to 100, the top signals, the rules that matched with how often, the latest and recent events, devices, IPs and countries. skip is a comma-separated list of account hashes to leave out, such as the ones you skipped. total is how many are left.",
      },
    },
  )
  .get(
    "/keys/:siteKey/review/quality",
    async ({ params, query, set }) => {
      const data = await verdictQuality(
        await scopeOf(params.siteKey),
        await expandRange(params.siteKey, { range: "90d", ...query }),
      );
      return data ?? noEvents(set);
    },
    {
      query: t.Object(rangeQuery),
      detail: {
        summary: "Signal and rule quality from review decisions",
        description:
          "For every signal and every rule, how many accounts marked fraud and how many marked legit it fired on in a range, 90 days by default. Block and ask for a code mark an account fraud, mark safe marks it legit. A signal or rule that fires on many legit accounts is noisy. signals is keyed by flag, such as signal:new_device. Uses the 2,000 latest decisions.",
      },
    },
  )
  .post(
    "/keys/:siteKey/review/:account",
    async ({ params, body, set, actor }) => {
      const res = await decideAccount(
        await scopeOf(params.siteKey),
        params.account,
        {
          decision: body.decision,
          note: body.note ?? "",
          expires: body.expires ?? null,
          by: addedBy(actor),
        },
      );
      if (res.error) return fail(set, 400, res.error);
      return res;
    },
    {
      params: accountParams,
      body: t.Object({
        decision: t.Union(DECISIONS.map((d) => t.Literal(d))),
        note: t.Optional(t.String({ maxLength: 200 })),
        expires: t.Optional(
          t.Union([t.Number({ minimum: 0, maximum: MAX_EXPIRES }), t.Null()]),
        ),
      }),
      detail: {
        summary: "Decide on an account in review",
        description:
          "decision is block, challenge or allow. Block puts the account on the key's block list and marks it fraud. Challenge puts it on the challenge list, so siteverify asks the site for a code, and marks it suspect. Allow puts it on the key's allow list, whose rule sits above every other account rule, and marks it legit. expires is seconds, or null for forever. The decision is kept with who made it, when and the note, and shows on the user's profile and in the users list.",
      },
    },
  )
  .post(
    "/keys/:siteKey/review/:account/undo",
    async ({ params, set, actor }) => {
      const res = await undoDecision(
        await scopeOf(params.siteKey),
        params.account,
        addedBy(actor),
      );
      if (res.error) return fail(set, 400, res.error);
      return res;
    },
    {
      params: accountParams,
      detail: {
        summary: "Undo a review decision",
        description:
          "Puts the account's block, challenge or allow entry and its review decision back to how they were before the latest decision.",
      },
    },
  );
