import { Elysia, t } from "elysia";
import { db } from "#db";
import { signalBacktest } from "./account/admin.js";
import {
  CUSTOM_PREFIX,
  listCustomSignals,
  saveCustomSignals,
  validateCustomSignal,
} from "./account/custom-signals.js";
import { accountsGate, scopeOf } from "./account/scope.js";
import {
  listSignalWeights,
  setSignalWeight,
  tunable,
} from "./account/signal-weights.js";
import { authBeforeHandle } from "./auth.js";
import { expandRange } from "./events/analytics.js";
import { scopeGuard } from "./guards.js";
import { keyLists } from "./insight-routes.js";
import { isListField } from "./policy/rules.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const signalBody = t.Object({
  name: t.String({ maxLength: 80 }),
  description: t.Optional(t.String({ maxLength: 300 })),
  enabled: t.Optional(t.Boolean()),
  match: t.Optional(t.Union([t.Literal("all"), t.Literal("any")])),
  conditions: t.Array(t.Any(), { maxItems: 12 }),
  weights: t.Optional(
    t.Object({
      takeover: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
      abuse: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
    }),
  ),
});

const weightBody = t.Object({
  takeover: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
  abuse: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
  bot: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
  off: t.Optional(t.Boolean()),
});

const backtestQuery = t.Object({
  takeover: t.Optional(t.Numeric({ minimum: 0, maximum: 100 })),
  abuse: t.Optional(t.Numeric({ minimum: 0, maximum: 100 })),
  off: t.Optional(t.BooleanString()),
  range: t.Optional(
    t.Union(
      ["1h", "24h", "7d", "30d", "90d", "1y", "all"].map((r) => t.Literal(r)),
    ),
  ),
  from: t.Optional(t.Numeric()),
  to: t.Optional(t.Numeric()),
});

const params = t.Object({ siteKey: t.String() });
const nameParams = t.Object({ siteKey: t.String(), name: t.String() });

const untunable = (set, name) =>
  fail(
    set,
    name.startsWith(CUSTOM_PREFIX) ? 400 : 404,
    name.startsWith(CUSTOM_PREFIX)
      ? "Change a custom signal's weights on the signal itself"
      : "Signal not found or it adds no takeover, abuse or bot score",
  );
const idParams = t.Object({ siteKey: t.String(), id: t.String() });

const checked = async (siteKey, signal) => {
  const lists = new Set((await keyLists(siteKey)).map((l) => l.id));
  return signal.conditions.some(
    (c) => isListField(c.field) && !lists.has(c.value),
  )
    ? `Signal "${signal.name}" uses a list that isn't in this key's project`
    : null;
};

export const customSignalRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .onBeforeHandle(async ({ params, set }) => {
    if (params?.siteKey && !(await db.exists(`key:${params.siteKey}`)))
      return fail(set, 404, "Key not found");
  })
  .get(
    "/keys/:siteKey/custom-signals",
    async ({ params }) => ({
      signals: await listCustomSignals(await scopeOf(params.siteKey)),
    }),
    {
      params,
      detail: {
        tags: ["Accounts"],
        summary: "List custom signals",
        description:
          "List a key's custom signals. Each is a named condition set over account event fields, in the shape rules use. When one matches, the event gets the flag signal:custom_<id> and the signal's takeover and abuse weights from 0 to 100.",
      },
    },
  )
  .post(
    "/keys/:siteKey/custom-signals",
    async ({ params, body, set }) => {
      const current = await listCustomSignals(await scopeOf(params.siteKey));
      const { signal, error } = validateCustomSignal(
        { ...body, id: null },
        current.map((s) => s.id),
      );
      if (error) return fail(set, 400, error);
      const missing = await checked(params.siteKey, signal);
      if (missing) return fail(set, 400, missing);
      const saved = await saveCustomSignals(await scopeOf(params.siteKey), [
        ...current,
        signal,
      ]);
      if (saved.error) return fail(set, 400, saved.error);
      return { success: true, signal };
    },
    {
      params,
      body: signalBody,
      detail: {
        tags: ["Accounts"],
        summary: "Create a custom signal",
        description:
          "Create a custom signal from a name, match (all or any), up to 12 conditions using the fields and operators from the rule catalog, and takeover and abuse weights from 0 to 100. Cap makes the id, which stays the same when you rename the signal. Custom signals only raise scores and show on events, they never deny, and rules can check them through account_signal with custom_<id>.",
      },
    },
  )
  .put(
    "/keys/:siteKey/custom-signals/:id",
    async ({ params, body, set }) => {
      const current = await listCustomSignals(await scopeOf(params.siteKey));
      const at = current.findIndex((s) => s.id === params.id);
      if (at < 0) return fail(set, 404, "Signal not found");
      const { signal, error } = validateCustomSignal(
        { ...body, id: params.id },
        [],
      );
      if (error) return fail(set, 400, error);
      const missing = await checked(params.siteKey, signal);
      if (missing) return fail(set, 400, missing);
      await saveCustomSignals(
        await scopeOf(params.siteKey),
        current.with(at, signal),
      );
      return { success: true, signal };
    },
    {
      params: idParams,
      body: signalBody,
      detail: {
        tags: ["Accounts"],
        summary: "Update a custom signal",
        description:
          "Replace one custom signal's name, conditions, match and weights. The id, and so the flag on new events, stays the same.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/custom-signals/:id",
    async ({ params, set }) => {
      const current = await listCustomSignals(await scopeOf(params.siteKey));
      if (!current.some((s) => s.id === params.id))
        return fail(set, 404, "Signal not found");
      await saveCustomSignals(
        await scopeOf(params.siteKey),
        current.filter((s) => s.id !== params.id),
      );
      return { success: true };
    },
    {
      params: idParams,
      detail: {
        tags: ["Accounts"],
        summary: "Delete a custom signal",
        description:
          "Delete one custom signal. Past events keep their signal:custom_<id> flag.",
      },
    },
  )
  .get(
    "/keys/:siteKey/signal-weights",
    async ({ params }) => ({
      overrides: await listSignalWeights(await scopeOf(params.siteKey)),
    }),
    {
      params,
      detail: {
        tags: ["Accounts"],
        summary: "List signal weight overrides",
        description:
          "List the key's changes to built-in signal weights, keyed by signal or reason id. Each has takeover, abuse and bot from 0 to 100 that replace the default, and off: true when the signal is turned off for the key. A signal that is off stops showing on new events and adds nothing to the scores.",
      },
    },
  )
  .put(
    "/keys/:siteKey/signal-weights/:name",
    async ({ params, body, set }) => {
      if (!tunable(params.name)) return untunable(set, params.name);
      const override = await setSignalWeight(
        await scopeOf(params.siteKey),
        params.name,
        body,
      );
      return { success: true, override };
    },
    {
      params: nameParams,
      body: weightBody,
      detail: {
        tags: ["Accounts"],
        summary: "Change a signal's weights",
        description:
          "Set how much one built-in signal or reason, such as datacenter_ip, adds to the takeover, abuse and bot scores on this key, from 0 to 100, or turn it off with off: true. A field you leave out keeps the default. New events use it within 5 seconds, past events keep their scores. Built-in signals only raise scores, they never deny.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/signal-weights/:name",
    async ({ params, set }) => {
      if (!tunable(params.name)) return untunable(set, params.name);
      await setSignalWeight(await scopeOf(params.siteKey), params.name, null);
      return { success: true };
    },
    {
      params: nameParams,
      detail: {
        tags: ["Accounts"],
        summary: "Reset a signal's weights",
        description:
          "Put one built-in signal back on its default weights and turn it back on.",
      },
    },
  )
  .get(
    "/keys/:siteKey/signals/:name/backtest",
    async ({ params, query, set }) => {
      const res = await signalBacktest(
        await scopeOf(params.siteKey),
        params.name,
        query,
        await expandRange(params.siteKey, {
          range: query.range ?? "7d",
          from: query.from,
          to: query.to,
        }),
      );
      if (res?.unsupported)
        return fail(set, 501, "This event store can't backtest signals");
      return res ?? fail(set, 404, "Signal not found");
    },
    {
      params: nameParams,
      query: backtestQuery,
      detail: {
        tags: ["Accounts"],
        summary: "Backtest a signal's weights",
        description:
          "Rescore the account events a signal fired on in a range, 7 days by default, with the takeover and abuse weights you send or with the signal off, and count the accounts whose peak takeover or abuse score reaches the project's risky score, 70 by default, before and after. Nothing is saved. Looks at up to 20,000 groups of account and signals, and capped says when it hit that.",
      },
    },
  );
