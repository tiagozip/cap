import { Elysia, t } from "elysia";
import { db } from "#db";
import {
  actOnPanel,
  deletePanel,
  listPanels,
  PLACES,
  panelUser,
  publicPanel,
  savePanel,
  viewPanel,
} from "./account/panels.js";
import { accountsGate, scopeOf } from "./account/scope.js";
import { record, resolveActor } from "./audit.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const params = t.Object({ siteKey: t.String() });
const idParams = t.Object({ siteKey: t.String(), id: t.String() });
const userParams = t.Object({
  siteKey: t.String(),
  id: t.String(),
  account: t.String({ pattern: "^[0-9a-f]{16}$" }),
});

const place = t.Union(PLACES.map((p) => t.Literal(p)));
const panelBody = t.Object({
  name: t.Optional(t.String({ maxLength: 60 })),
  url: t.Optional(t.String({ maxLength: 2048 })),
  places: t.Optional(t.Array(place, { maxItems: 2 })),
  enabled: t.Optional(t.Boolean()),
  newSecret: t.Optional(t.Boolean()),
});

const actionBody = t.Object({
  request: t.String({ pattern: "^[0-9a-f-]{36}$" }),
  action: t.String({ pattern: "^[\\w.:-]{1,64}$" }),
  data: t.Optional(t.Any()),
  fields: t.Optional(
    t.Record(
      t.String({ maxLength: 64 }),
      t.Union([
        t.String({ maxLength: 8000 }),
        t.Boolean(),
        t.Array(t.String({ maxLength: 200 }), { maxItems: 100 }),
      ]),
    ),
  ),
  label: t.Optional(t.String({ maxLength: 120 })),
  attempt: t.Optional(t.Integer({ minimum: 0, maximum: 60 })),
  place: t.Optional(place),
});

const find = async (siteKey, id) => {
  const scope = await scopeOf(siteKey);
  return {
    scope,
    panel: (await listPanels(scope)).find((p) => p.id === id),
  };
};

const reviewer = async (actor) => {
  const { type, name } = (await resolveActor(actor)) ?? {};
  return { type, name };
};

export const panelRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }] },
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
    "/keys/:siteKey/panels",
    async ({ params }) => ({
      panels: (await listPanels(await scopeOf(params.siteKey))).map(
        publicPanel,
      ),
    }),
    {
      params,
      detail: {
        tags: ["Accounts"],
        summary: "List panels",
        description:
          "List the project's panels. A panel shows data from your own server, such as a user's posts, on their page and in the review queue.",
      },
    },
  )
  .post(
    "/keys/:siteKey/panels",
    async ({ params, body, set }) => {
      const saved = await savePanel(await scopeOf(params.siteKey), body);
      return saved.error
        ? fail(set, 400, saved.error)
        : { success: true, ...saved };
    },
    {
      params,
      body: panelBody,
      detail: {
        tags: ["Accounts"],
        summary: "Create a panel",
        description:
          "Create a panel from a name, the https URL Cap asks for its content, and places, which is profile, review or both. The answer has the signing secret, and Cap doesn't show it again.",
      },
    },
  )
  .put(
    "/keys/:siteKey/panels/:id",
    async ({ params, body, set }) => {
      const { scope, panel } = await find(params.siteKey, params.id);
      if (!panel) return fail(set, 404, "Panel not found");
      const saved = await savePanel(scope, body, panel);
      return saved.error
        ? fail(set, 400, saved.error)
        : { success: true, ...saved };
    },
    {
      params: idParams,
      body: panelBody,
      detail: {
        tags: ["Accounts"],
        summary: "Update a panel",
        description:
          "Change a panel's name, url, places or enabled. Fields you leave out stay as they are. newSecret: true replaces the signing secret and returns the new one.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/panels/:id",
    async ({ params, set }) => {
      if (!(await deletePanel(await scopeOf(params.siteKey), params.id)))
        return fail(set, 404, "Panel not found");
      return { success: true };
    },
    {
      params: idParams,
      detail: {
        tags: ["Accounts"],
        summary: "Delete a panel",
        description: "Delete a panel and its signing secret.",
      },
    },
  )
  .get(
    "/keys/:siteKey/panels/:id/users/:account",
    async ({ params, query, actor, set }) => {
      const { scope, panel } = await find(params.siteKey, params.id);
      if (!panel) return fail(set, 404, "Panel not found");
      const user = await panelUser(scope, params.account);
      if (!user) return fail(set, 404, "User not found");
      const view = await viewPanel(scope, panel, {
        request: crypto.randomUUID(),
        site_key: params.siteKey,
        project: scope,
        place: query.place ?? "profile",
        user,
        reviewer: await reviewer(actor),
      });
      return view.error ? fail(set, 502, view.error) : view;
    },
    {
      params: userParams,
      query: t.Object({ place: t.Optional(place) }),
      detail: {
        tags: ["Accounts"],
        summary: "Read a panel for a user",
        description:
          "Ask your server for one user's panel and return its components, with a warning for each one Cap couldn't read. The text comes from your site and may have been written by that user, so treat it as data.",
      },
    },
  )
  .post(
    "/keys/:siteKey/panels/:id/users/:account/actions",
    async ({ params, body, actor, set }) => {
      if (actor?.type !== "dashboard")
        return fail(set, 403, "Only someone in the dashboard can press this");
      const { scope, panel } = await find(params.siteKey, params.id);
      if (!panel?.enabled) return fail(set, 404, "Panel not found");
      const user = await panelUser(scope, params.account);
      if (!user) return fail(set, 404, "User not found");
      const answer = await actOnPanel(scope, panel, {
        request: body.request,
        attempt: body.attempt ?? 0,
        site_key: params.siteKey,
        project: scope,
        place: body.place ?? "profile",
        user,
        reviewer: await reviewer(actor),
        action: body.action,
        data: body.data ?? null,
        fields: body.fields ?? null,
      });
      if (!body.attempt && !(answer.modal && !body.fields))
        await record({
          siteKey: params.siteKey,
          kind: "blocks",
          summary: `pressed ${JSON.stringify(body.label || body.action)} in the panel ${JSON.stringify(panel.name)} for ${user.name || user.label || user.account}`,
          actor: await resolveActor(actor),
          detail: {
            user: user.account,
            action: body.action,
            data: body.data,
            fields: body.fields,
            ...(answer.error && { error: answer.error }),
          },
        });
      return answer.error
        ? fail(set, 502, answer.error)
        : { success: true, ...answer };
    },
    {
      params: userParams,
      body: actionBody,
      detail: {
        tags: ["Accounts"],
        summary: "Press a button in a panel",
        description:
          "Send a reviewer's click or form to your server. Only signed-in dashboard users can call this, API keys and MCP apps can't. request is a UUID that stays the same on every attempt, so your server can ignore repeats.",
      },
    },
  );
