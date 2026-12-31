import { keysOf, scopeOf } from "./account/scope.js";
import { personGuard } from "./people/access.js";
import { personalGuard } from "./people/personal.js";
import { listProject } from "./policy/lists.js";

const readMethods = new Set(["GET", "HEAD"]);
export const readPosts = new Set([
  "/server/keys/:siteKey/accounts/lookup",
  "/server/keys/:siteKey/explore",
  "/server/keys/:siteKey/rules/preview",
  "/server/keys/:siteKey/rules/backtest",
  "/server/keys/:siteKey/query",
  "/server/keys/:siteKey/act",
]);

const openReads = new Set([
  "/server/keys",
  "/server/keys/activity",
  "/server/projects",
]);

const ownWrites = new Set(["/server/keys/:siteKey/config"]);

const projectReads =
  /^\/server\/keys\/:siteKey\/(accounts|users|devices|ips|entities|entity-lists|lists|rules\/backtest|act|signals|review|clusters|email-domains|user-groups|blocks|metrics|feeds|connectors|panels|custom-signals|signal-weights|explore\/schema|query\/schema|blocked-ips|audit|rules\/revisions)(\/|$)/;

const listFiltered = new Set([
  "/server/keys/:siteKey/explore",
  "/server/keys/:siteKey/query",
]);

export const usesList = (n) =>
  Array.isArray(n)
    ? n.some(usesList)
    : !!n &&
      typeof n === "object" &&
      (n.field === "list" || Object.values(n).some(usesList));

export const coversProject = async (scope, siteKey) =>
  (await keysOf(await scopeOf(siteKey))).every((k) =>
    scope.siteKeys.includes(k),
  );

export const scopeGuard = async (ctx) => {
  const { scope, request, params, set, route, body } = ctx;
  if (!scope) return;
  const reads =
    readMethods.has(request.method) ||
    (request.method === "POST" && readPosts.has(route));
  if (scope.readonly && !reads) {
    set.status = 403;
    return { success: false, error: "Forbidden. This API key is read-only." };
  }
  if (scope.keyAccess) {
    const refused =
      (await personGuard(ctx, listProject)) ?? personalGuard(ctx, reads);
    if (refused) return refused;
    if (!scope.partial) return;
  }
  if (!scope.siteKeys) return;
  if (params?.siteKey) {
    if (!scope.siteKeys.includes(params.siteKey)) return refuse(set);
    const writes =
      !reads || (route === "/server/keys/:siteKey/act" && body?.confirmToken);
    if (ownWrites.has(route)) return;
    if (
      !writes &&
      !projectReads.test(route) &&
      !(listFiltered.has(route) && usesList(body))
    )
      return;
    if (await coversProject(scope, params.siteKey)) return;
    set.status = 403;
    return {
      success: false,
      error:
        "Forbidden. This API key is not scoped to every key in this project.",
    };
  }
  if (readMethods.has(request.method) && openReads.has(route)) return;
  if (route === "/server/lists") return;
  if (route?.startsWith("/server/lists/:id")) {
    const project = await listProject(params.id);
    if (project && (await coversProject(scope, project))) return;
    set.status = 403;
    return {
      success: false,
      error:
        "Forbidden. This API key is not scoped to every key in this list's project.",
    };
  }
  return refuse(set);
};

const refuse = (set) => {
  set.status = 403;
  return {
    success: false,
    error: "Forbidden. This API key is not scoped to this site key.",
  };
};
