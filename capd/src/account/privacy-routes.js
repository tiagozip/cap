import { Elysia } from "elysia";
import { db } from "#db";
import { authBeforeHandle } from "../auth.js";
import { scopeGuard } from "../guards.js";
import valkeyRateLimit from "../ratelimit.js";
import { eraseAccount, eraseSiteAccounts, exportAccount } from "./privacy.js";
import { scopeOf } from "./scope.js";

const SHORT = /^[0-9a-f]{16}$/;

const shortIdentity = async (sk, short) => {
  if (!SHORT.test(short ?? "")) return null;
  const full = await db.get(`ach:${sk}:${short}`);
  return full ? { account: full, ident: full, canonical: null } : null;
};

const notFound = (set) => {
  set.status = 404;
  return { success: false, error: "Account not found" };
};

export const privacyRoutes = new Elysia({
  prefix: "/server",
  detail: { tags: ["Accounts"] },
})
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .use(valkeyRateLimit({ max: 30, duration: 60_000 }))
  .get(
    "/keys/:siteKey/users/:account/export",
    async ({ params, set }) => {
      const identity = await shortIdentity(
        await scopeOf(params.siteKey),
        params.account,
      );
      if (!identity) return notFound(set);
      return {
        success: true,
        ...(await exportAccount(await scopeOf(params.siteKey), identity)),
      };
    },
    {
      detail: {
        summary: "Export an account's data",
        description:
          "Returns everything Cap holds about one account: its profile, traits, trusted networks and browsers, the devices and places it signed in from, list memberships and up to 10,000 account events. Use it for access requests.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/users/:account",
    async ({ params, set }) => {
      const identity = await shortIdentity(
        await scopeOf(params.siteKey),
        params.account,
      );
      if (!identity) return notFound(set);
      return {
        success: true,
        ...(await eraseAccount(await scopeOf(params.siteKey), identity)),
      };
    },
    {
      detail: {
        summary: "Delete an account's data",
        description:
          "Deletes an account's counters, profile, trusted networks and browsers, history and account events, and takes it off every list, which lifts a block, challenge or safe mark on it. Use it for erasure requests.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/accounts/data",
    async ({ params, set }) => {
      if (!(await db.exists(`key:${params.siteKey}`))) {
        set.status = 404;
        return { success: false, error: "Key not found" };
      }
      return {
        success: true,
        ...(await eraseSiteAccounts(await scopeOf(params.siteKey))),
      };
    },
    {
      detail: {
        summary: "Delete all account data in a project",
        description:
          "Deletes the counters, profiles, history and account events of every account in the key's project, for all of its keys. Captcha events stay.",
      },
    },
  );
