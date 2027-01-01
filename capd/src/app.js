import { randomBytes } from "node:crypto";
import { openapi } from "@elysiajs/openapi";
import { Elysia } from "elysia";
import { db } from "#db";
import { loadIPDB } from "#ipdb";
import { liveServer, startLive } from "#live";
import { every, uuidv7 } from "#platform";
import { publicStatic, servePage } from "#static";
import pkg from "../package.json";
import { startClusterSweep } from "./account/clusters.js";
import { privacyRoutes } from "./account/privacy-routes.js";
import { startReviewAgents } from "./account/review-agent.js";
import { accountServer } from "./account/routes.js";
import { assetsServer, startAssets } from "./assets.js";
import { auditHook } from "./audit.js";
import { auditRoutes } from "./audit-routes.js";
import { auth } from "./auth.js";
import { blockRoutes, syncRoutes } from "./blocking-routes.js";
import { capServer } from "./cap.js";
import { clusterRoutes } from "./cluster-routes.js";
import { compressAnswers } from "./compress.js";
import { connectorRoutes } from "./connector-routes.js";
import { customSignalRoutes } from "./custom-signal-routes.js";
import { reportError } from "./error-reports.js";
import { initEvents } from "./events/index.js";
import { feedRoutes } from "./feed-routes.js";
import { withFirstData } from "./first-data.js";
import { gateEventsServer } from "./gate-events.js";
import { migrateOldHashes } from "./hash-migration.js";
import { healthServer } from "./health.js";
import {
  backtestRoutes,
  exportRoutes,
  insightRoutes,
} from "./insight-routes.js";
import { instanceEvents } from "./instance-events.js";
import { mcpServer } from "./mcp.js";
import { metricRoutes } from "./metric-routes.js";
import { noticePage } from "./notice-page.js";
import { oauthServer } from "./oauth.js";
import { panelRoutes } from "./panel-routes.js";
import { hidePersonal } from "./people/personal.js";
import { peopleRoutes } from "./people/routes.js";
import { signInOptions, signInRoutes } from "./people/sign-in-routes.js";
import { startFeeds } from "./policy/feeds.js";
import { startListMigration } from "./policy/list-migration.js";
import { startDisposableRefresh, startListRefresh } from "./policy/lists.js";
import { migrateLegacyBlocks } from "./policy/rules.js";
import { startWebhooks } from "./policy/webhooks.js";
import { policyRoutes } from "./policy-routes.js";
import { projectRoutes } from "./project-routes.js";
import { queryRoutes } from "./query-routes.js";
import valkeyRateLimit from "./ratelimit.js";
import { endSessionsOnKeyChange, resealStored } from "./reseal.js";
import {
  reviewAgentRoutes,
  reviewWorkerRoutes,
} from "./review-agent-routes.js";
import { reviewRoutes } from "./review-routes.js";
import { server } from "./server.js";
import { eventMapPage, loadServerSettings } from "./server-settings.js";
import {
  checkCorsOrigin,
  corsTarget,
  getLoginBackground,
  loadCorsDefault,
  loadFiltering,
  loadHeaders,
  loadLoginBackground,
  loadRatelimit,
  loginBackgroundImageKey,
  publicLoginBackground,
} from "./settings-cache.js";
import { applySettingsFile } from "./settings-file.js";
import { shareServer } from "./share.js";
import { siteverifyServer } from "./siteverify.js";
import { startUpdateCheck } from "./update-check.js";

export async function startup() {
  await loadServerSettings();
  await initEvents();
  await migrateLegacyBlocks().catch((e) =>
    console.warn("[cap] blocklist migration:", e.message),
  );
  await startListMigration();
  await migrateOldHashes().catch((e) =>
    console.warn("[cap] hash migration:", e.message),
  );
  await resealStored().catch((e) =>
    console.warn("[cap] re-encrypting stored secrets:", e.message),
  );
  await endSessionsOnKeyChange().catch((e) =>
    console.warn("[cap] checking for an ADMIN_KEY change:", e.message),
  );
  startWebhooks();
  await startLive();
  startAssets();
  await loadSettingsCaches();
  every(() => loadSettingsCaches().catch(() => {}), 10_000);
  await applySettingsFile();
  loadIPDB().catch((e) => console.warn("[cap] IP DB load:", e.message));
  startUpdateCheck();
  startFeeds();
  startClusterSweep();
  startReviewAgents();
  startDisposableRefresh();
  startListRefresh();
}

export async function loadSettingsCaches() {
  await Promise.all([
    loadHeaders(),
    loadRatelimit(),
    loadCorsDefault(),
    loadFiltering(),
    loadLoginBackground(),
  ]);
  await loadServerSettings();
}

const loginBackgroundServer = new Elysia({ name: "cap-login-background" })
  .use(valkeyRateLimit({ duration: 10_000, max: 60 }))
  .get("/login-background.json", async ({ set }) => {
    set.headers["cache-control"] = "no-cache";
    set.headers["x-content-type-options"] = "nosniff";
    await loadLoginBackground().catch(() => {});
    return publicLoginBackground();
  })
  .get("/login-background", async ({ request, query }) => {
    const { mode, image } = await loadLoginBackground().catch(() =>
      getLoginBackground(),
    );
    const missing = () =>
      new Response("Not found", {
        status: 404,
        headers: { "cache-control": "no-cache" },
      });
    if (mode !== "image" || !image) return missing();
    const headers = {
      etag: `"${image.etag}"`,
      "cache-control":
        query.v === image.etag
          ? "public, max-age=31536000, immutable"
          : "public, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
    };
    if (request.headers.get("if-none-match") === headers.etag)
      return new Response(null, { status: 304, headers });
    const bytes = await db.getBuffer(loginBackgroundImageKey(image.etag));
    if (!bytes) return missing();
    return new Response(bytes, {
      headers: { ...headers, "content-type": image.type },
    });
  });

export function createApp(options = {}, { docs = true } = {}) {
  const loginPage = async ({ set, path, request }) => {
    const base = "../".repeat(path.split("/").length - 2) || "./";
    await loadLoginBackground().catch(() => {});
    const loginBackground = publicLoginBackground();
    return servePage(
      "login.html",
      set,
      {
        loginBackground,
        signIn: await signInOptions(request),
        preload:
          loginBackground.mode === "image"
            ? `${base}login-background?v=${loginBackground.version}`
            : undefined,
      },
      base,
    );
  };
  const dashboardPage = async (ctx) => {
    const { cookie, set, path, request, server: srv } = ctx;
    const base = "../".repeat(path.split("/").length - 2) || "./";
    if (cookie.cap_authed?.value === "yes") {
      const nonce = randomBytes(16).toString("base64");
      const html = await servePage(
        "index.html",
        set,
        eventMapPage(),
        base,
        nonce,
        path,
      );
      return withFirstData(html, {
        app,
        request,
        server: srv,
        cookie,
        set,
        nonce,
      });
    }
    return loginPage(ctx);
  };
  const app = new Elysia(options);
  if (docs)
    app.use(
      openapi({
        path: "/swagger",
        scalar: {
          version: "1.89.0",
          showDeveloperTools: "never",
          agent: { disabled: true },
          hideClientButton: true,
          hideOpenInAiLinks: true,
          customCss: `.section-header-wrapper .section-header.tight { margin-top: 10px; }`,
        },
        exclude: {
          paths: [
            "/",
            "/auth/login",
            "/share",
            "/login-background",
            "/login-background.json",
            "/server/live",
            /\/\*$/,
          ],
        },
        documentation: {
          tags: [
            {
              name: "Keys",
              description:
                "Managing, creating and viewing keys. Requires API or session token",
            },
            {
              name: "Settings",
              description:
                "Managing sessions, API keys, and other settings. Requires API or session token",
            },
            {
              name: "Challenges",
              description: "Creating and managing challenges and tokens",
            },
            {
              name: "Accounts",
              description:
                "Reporting login and signup outcomes and checking one-time codes. Requires the site key's secret",
            },
            {
              name: "Assets",
              description: "Reading static assets from the assets server",
            },
            {
              name: "Share",
              description:
                "Read-only stats for a site key via a share link token. No authentication required",
            },
            {
              name: "Analytics",
              description:
                "Event log, charts and top lists per site key. Requires API or session token",
            },
            {
              name: "Rules",
              description:
                "Per-key rules evaluated on every challenge and redeem",
            },
            {
              name: "Lists",
              description:
                "A project's lists of IPs, ranges, networks, countries, user agents, visitors and accounts that its rules can reference",
            },
            {
              name: "Webhooks",
              description:
                "Signed POST notifications for blocks, flags, agents and rule matches",
            },
            {
              name: "Health",
              description:
                "Liveness and Valkey readiness checks. No authentication required",
            },
          ],
          info: {
            title: "capd",
            version: pkg.version,
            description:
              "API endpoints for capd. Both Keys and Settings endpoints require an API key or session token.\n\n[Learn more](https://trycap.dev)",
          },
          securitySchemes: {
            apiKey: {
              type: "http",
            },
          },
        },
      }),
    );
  return app
    .onBeforeHandle(({ set }) => {
      set.headers["X-Powered-By"] = "capd";
    })
    .onError(({ error, code, request, set, path }) => {
      const serializeError = (err) =>
        err instanceof Error
          ? {
              name: err.name,
              message: err.message,
              stack: err.stack,
              ...(err.code ? { code: err.code } : {}),
              ...(err.cause ? { cause: String(err.cause) } : {}),
            }
          : err;

      if (error?.status === 503)
        return { success: false, error: error.message };

      if (
        code === "NOT_FOUND" &&
        request.method === "GET" &&
        request.headers.get("sec-fetch-dest") === "document"
      ) {
        set.status = 404;
        return noticePage(set, {
          title: "This page doesn't exist",
          text: "The address may be incomplete.",
          path,
          home: true,
        });
      }

      if (["VALIDATION", "NOT_FOUND"].includes(code)) {
        return {
          success: false,
          error: error.code || code || "Request rejected",
          ...(code === "VALIDATION" && {
            detail: error.all?.slice(0, 5).map((e) => {
              const choices = e.schema?.anyOf?.map((o) => o.const);
              return {
                path: e.path || "/",
                message: choices?.every((c) => c !== undefined)
                  ? `Send one of: ${choices.join(", ")}. ${e.schema.description ?? ""}`.trim()
                  : (e.summary ?? e.message),
              };
            }),
          }),
        };
      }

      if (error?.message === "ValueClone: Unable to clone value") {
        set.status = 400;
        return {
          success: false,
          error: "VALIDATION",
          detail: [{ path: "/", message: "Send a JSON object as the body" }],
        };
      }

      const errorId = uuidv7().split("-").pop();
      reportError(error, "request");

      console.error(
        `[${error.code || "ERR"} ${errorId}]`,
        JSON.stringify({
          timestamp: new Date().toISOString(),
          error: serializeError(error),
          env: {
            bun: process.versions.bun,
            platform: process.platform,
            mem: process.memoryUsage?.(),
          },
        }),
      );

      return {
        success: false,
        error: error.code || "Internal server error",
        detail: { id: errorId },
      };
    })
    .onRequest(async ({ request, set }) => {
      const target = corsTarget(new URL(request.url).pathname);
      if (!target) return;
      const from = request.headers.get("origin");
      if (target.any) set.headers["access-control-allow-origin"] = "*";
      else {
        set.headers.vary = "Origin";
        if (from && (await checkCorsOrigin(target.siteKey, from)))
          set.headers["access-control-allow-origin"] = from;
      }
      if (request.method !== "OPTIONS") return;
      set.headers["access-control-allow-methods"] = "GET, POST";
      const asked = request.headers.get("access-control-request-headers");
      if (asked) set.headers["access-control-allow-headers"] = asked;
      set.headers["access-control-max-age"] = "600";
      return new Response(null, { status: 204, headers: set.headers });
    })
    .onAfterHandle({ as: "global" }, hidePersonal)
    .use(compressAnswers)
    .use(publicStatic)
    .use(healthServer)
    .use(loginBackgroundServer)
    .get("/", dashboardPage)
    .get("/keys/*", dashboardPage)
    .get("/settings", dashboardPage)
    .get("/settings/*", dashboardPage)
    .get("/api", dashboardPage)
    .get("/projects/*", dashboardPage)
    .get("/oauth/:id", dashboardPage)
    .get("/link", loginPage)
    .get("/join", loginPage)
    .use(instanceEvents)
    .use(auditHook)
    .use(auth)
    .use(signInRoutes)
    .use(peopleRoutes)
    .use(oauthServer)
    .use(mcpServer(() => app))
    .use(liveServer)
    .use(server)
    .use(projectRoutes)
    .use(auditRoutes)
    .use(policyRoutes)
    .use(privacyRoutes)
    .use(exportRoutes)
    .use(insightRoutes)
    .use(backtestRoutes)
    .use(metricRoutes)
    .use(blockRoutes)
    .use(clusterRoutes)
    .use(reviewAgentRoutes)
    .use(reviewWorkerRoutes)
    .use(reviewRoutes)
    .use(queryRoutes)
    .use(customSignalRoutes)
    .use(connectorRoutes)
    .use(panelRoutes)
    .use(feedRoutes)
    .use(shareServer)
    .use(assetsServer)
    .use(capServer)
    .use(siteverifyServer)
    .use(gateEventsServer)
    .use(syncRoutes)
    .use(accountServer);
}
