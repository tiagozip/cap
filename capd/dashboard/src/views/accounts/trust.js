import { api } from "../../lib/api.js";
import { confirm, toast } from "../../lib/ui.svelte.js";

export const forgetTrust = async (
  siteKey,
  account,
  items,
  { done, ...question },
) => {
  if (!(await confirm({ ...question, danger: true }))) return false;
  const results = await Promise.all(
    items.map((body) =>
      api(
        "DELETE",
        `/keys/${siteKey}/accounts/${encodeURIComponent(account)}/trust`,
        body,
      ),
    ),
  );
  const bad = results.find((r) => !r?.success);
  toast(bad ? bad.error || "Couldn't revoke it" : done, bad && "error");
  return !bad;
};

export const forgetAll = (siteKey, account, name) =>
  forgetTrust(siteKey, account, [{ kind: "all" }], {
    title: "Stop trusting every network and browser?",
    message: `Cap forgets every network and browser it trusts for ${name}, so their next logins may be asked for a code. It doesn't sign anyone out of your site.`,
    confirmText: "Revoke all trust",
    done: "Cap no longer trusts any network or browser for this account",
  });

export const forgetOne = (siteKey, account, name, kind, item, label) =>
  forgetTrust(siteKey, account, [{ kind, value: item.id }], {
    title: `Stop trusting this ${kind}?`,
    message: `${label} stops skipping Cap's checks for ${name}. The next login from there is checked like any other and may be asked for a code.`,
    confirmText: `Revoke ${kind}`,
    done: `${label} revoked`,
  });
