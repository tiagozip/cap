import { Elysia, t } from "elysia";
import { db } from "#db";
import {
  CONNECTOR_KINDS,
  CONNECTOR_SIGNALS,
  CONNECTORS,
} from "./account/connector-catalog.js";
import {
  connectorStatus,
  listConnectors,
  publicConnector,
  saveConnector,
  testConnector,
  validateConnector,
} from "./account/connectors.js";
import { accountsGate, scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import { SIGNAL_LABELS } from "./policy/reasons.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const params = t.Object({ siteKey: t.String() });
const idParams = t.Object({ siteKey: t.String(), id: t.String() });

const connectorBody = t.Object({
  enabled: t.Optional(t.Boolean()),
  secret: t.Optional(t.String({ maxLength: 512 })),
  options: t.Optional(t.Record(t.String(), t.Any())),
  events: t.Optional(t.Union([t.Literal("all"), t.Array(t.String())])),
});

const testBody = t.Object({
  secret: t.Optional(t.String({ maxLength: 512 })),
  options: t.Optional(t.Record(t.String(), t.Any())),
  ip: t.Optional(t.String({ maxLength: 64 })),
  email: t.Optional(t.String({ maxLength: 254 })),
  device_token: t.Optional(t.String({ maxLength: 32_768 })),
});

const catalog = Object.entries(CONNECTORS).map(([id, c]) => ({
  id,
  ...c,
  signals: c.signals.map((s) => ({
    id: s,
    label: SIGNAL_LABELS[s] ?? CONNECTOR_SIGNALS[s]?.label ?? s,
  })),
}));

const view = async (scope) => {
  const [saved, status] = await Promise.all([
    listConnectors(scope),
    connectorStatus(scope),
  ]);
  return Object.keys(CONNECTORS).map((id) => ({
    ...publicConnector(id, saved[id]),
    status: status[id] ?? null,
  }));
};

export const connectorRoutes = new Elysia({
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
    if (params?.id && !Object.hasOwn(CONNECTORS, params.id))
      return fail(set, 404, "Connector not found");
  })
  .get(
    "/keys/:siteKey/connectors",
    async ({ params }) => ({
      kinds: CONNECTOR_KINDS,
      catalog,
      connectors: await view(await scopeOf(params.siteKey)),
    }),
    {
      params,
      detail: {
        tags: ["Accounts"],
        summary: "List connectors",
        description:
          "List the outside services this key's project can send account events to. The device intelligence services are Fingerprint Pro, Stytch, SEON and Verisoul. The IP reputation services are IPQualityScore, MaxMind, IPinfo, AbuseIPDB, Spur, GreyNoise, ipdata, proxycheck.io, ipapi.is, IP2Location.io and VPNDetection. The email reputation services are IPQualityScore, Kickbox, ZeroBounce, NeverBounce and Emailable. The webhook connector calls your own HTTP service. Each shows whether it's on, which events it runs on, its options, and today's ok and failed lookups with the last error. Keys are never returned, only whether one is set. Connector signals add to the takeover and abuse scores, and rules can check their numbers through connector_value, such as ipqs.fraud_score.",
      },
    },
  )
  .put(
    "/keys/:siteKey/connectors/:id",
    async ({ params, body, set }) => {
      const scope = await scopeOf(params.siteKey);
      const saved = await listConnectors(scope);
      const { connector, error } = validateConnector(
        scope,
        params.id,
        body,
        saved[params.id],
      );
      if (error) return fail(set, 400, error);
      await saveConnector(scope, params.id, connector);
      return {
        success: true,
        connector: publicConnector(params.id, connector),
      };
    },
    {
      params: idParams,
      body: connectorBody,
      detail: {
        tags: ["Accounts"],
        summary: "Set up a connector",
        description:
          "Turn a connector on or off and change its key, options and events. Leave out secret to keep the stored key, or send an empty string to remove it. Options depend on the connector: region for fingerprint and seon, region prod or sandbox for verisoul, account for stytch, which is its project ID, threshold from 1 to 100 for ipqs, seon, abuseipdb, proxycheck, ip2location and ipqs_email, account for maxmind, url and email for webhook, and timeout in ms from 200 to 1000, the default, for all. events is all or a list of login, signup, password_reset, otp_request and custom. Lookups that fail or time out never block a visitor.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/connectors/:id",
    async ({ params }) => {
      await saveConnector(await scopeOf(params.siteKey), params.id, null);
      return { success: true };
    },
    {
      params: idParams,
      detail: {
        tags: ["Accounts"],
        summary: "Remove a connector",
        description:
          "Turn a connector off and forget its key and options. Past events keep the signals it added.",
      },
    },
  )
  .post(
    "/keys/:siteKey/connectors/:id/test",
    async ({ params, body, set }) => {
      const scope = await scopeOf(params.siteKey);
      const saved = await listConnectors(scope);
      const { connector, error } = validateConnector(
        scope,
        params.id,
        { secret: body.secret, options: body.options },
        saved[params.id],
      );
      if (error) return fail(set, 400, error);
      const def = CONNECTORS[params.id];
      if (def.fields.some((f) => f.secret && !f.optional) && !connector.secret)
        return fail(set, 400, "Add a key to test the connector");
      if (def.kind === "device" && !body.device_token)
        return fail(
          set,
          400,
          "Send a device token from a real page load to test",
        );
      return testConnector(
        scope,
        params.id,
        connector,
        {
          event: "login",
          account: "test",
          ip: body.ip || "1.1.1.1",
          email: body.email || "test@example.com",
          deviceTokens: body.device_token
            ? { [params.id]: body.device_token }
            : null,
        },
        !body.secret,
      );
    },
    {
      params: idParams,
      body: testBody,
      detail: {
        tags: ["Accounts"],
        summary: "Test a connector",
        description:
          "Run one lookup with the stored key, or with a secret and options sent in the body without saving them. A test with a secret in the body leaves the connector status alone. IP connectors look up ip, 1.1.1.1 by default, and email connectors look up email. Device connectors need a device_token from a real page load, such as a Fingerprint requestId, a Stytch telemetry_id, a SEON session or a Verisoul session_id. The webhook gets a sample login. Returns ok with the signals and values it found and how long it took, or the error.",
      },
    },
  );
