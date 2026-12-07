import { getClientIp } from "../events/context.js";
import { rateLimitBucket } from "../ratelimit.js";

export async function edgeLimited(request, env) {
  if (new URL(request.url).pathname.endsWith("/siteverify")) return false;
  const ip = getClientIp(request);
  if (!ip || !env.EDGE_LIMIT) return false;
  const { success } = await env.EDGE_LIMIT.limit({ key: rateLimitBucket(ip) });
  return !success;
}
