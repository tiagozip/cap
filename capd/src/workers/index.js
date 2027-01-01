import { setHashwxModule } from "capjs-core";
import hashwxModule from "capjs-core/hashwx.wasm";
import { CloudflareAdapter } from "elysia/adapter/cloudflare-worker";
import { sweepClusters } from "../account/clusters.js";
import { runDueReviewAgents } from "../account/review-agent.js";
import { createApp, loadSettingsCaches, startup } from "../app.js";
import { loadAssetSettings, updateAssets } from "../assets.js";
import { getClientIp } from "../events/context.js";
import { pruneEvents } from "../events/index.js";
import { runDueFeeds } from "../policy/feeds.js";
import { refreshDueLists } from "../policy/lists.js";
import { rateLimitBucket } from "../ratelimit.js";
import { sendPendingErrors, sendUpdateCheck } from "../update-check.js";
import { sweep } from "./db.js";
import { liveUnavailable } from "./live.js";

setHashwxModule(hashwxModule);

const SETTINGS_TTL_MS = 10_000;
const SETTINGS_STALE_MS = 60_000;
const BOOT_TIMEOUT_MS = 30_000;
const WORKER_SUBREQUEST_BUCKET = rateLimitBucket("2a06:98c0:3600::103");
const app = createApp(
  { adapter: CloudflareAdapter },
  { docs: false },
).compile();
let started = false;
let booting = null;
let bootingAt = 0;
let settingsAt = 0;

const withoutEmptyJson = async (request) => {
  if (request.method !== "DELETE" || !request.headers.has("content-type"))
    return request;
  const body = await request.text();
  const headers = new Headers(request.headers);
  if (!body) headers.delete("content-type");
  return new Request(request.url, {
    method: "DELETE",
    headers,
    body: body || null,
  });
};

const boot = (ctx) => {
  if (started) return null;
  if (booting && Date.now() - bootingAt < BOOT_TIMEOUT_MS) return booting;
  bootingAt = Date.now();
  const attempt = startup().then(
    () => {
      started = true;
      settingsAt = Date.now();
    },
    (e) => {
      if (booting === attempt) booting = null;
      throw e;
    },
  );
  booting = attempt;
  ctx.waitUntil(attempt.catch(() => {}));
  return attempt;
};

export default {
  async fetch(request, env, ctx) {
    const live = liveUnavailable(request);
    if (live) return live;
    await boot(ctx);
    const age = Date.now() - settingsAt;
    if (age > SETTINGS_STALE_MS) {
      await loadSettingsCaches()
        .then(() => {
          settingsAt = Date.now();
        })
        .catch(() => {});
    } else if (age > SETTINGS_TTL_MS) {
      settingsAt = Date.now();
      ctx.waitUntil(loadSettingsCaches().catch(() => {}));
    }
    const ip = getClientIp(request);
    const limiter =
      !new URL(request.url).pathname.endsWith("/siteverify") && env.EDGE_LIMIT;
    if (ip && limiter) {
      const bucket = rateLimitBucket(ip);
      const worker =
        bucket === WORKER_SUBREQUEST_BUCKET
          ? request.headers.get("cf-worker")
          : null;
      const { success } = await limiter.limit({
        key: worker ? `${bucket}|${worker}` : bucket,
      });
      if (!success)
        return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }
    return app.fetch(await withoutEmptyJson(request));
  },
  async scheduled(_controller, _env, ctx) {
    ctx.waitUntil(
      Promise.allSettled([
        sweep(),
        Promise.resolve(boot(ctx)).then(() =>
          Promise.all([
            pruneEvents(),
            loadAssetSettings().then(() => updateAssets()),
            sendUpdateCheck().then(() => sendPendingErrors()),
            runDueFeeds(),
            refreshDueLists(),
            sweepClusters(),
            runDueReviewAgents(),
          ]),
        ),
      ]),
    );
  },
};
