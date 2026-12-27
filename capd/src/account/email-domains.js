import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";
import { domainKinds } from "./email.js";
import { domainEnding, emailDomain } from "./email-names.js";
import { labels } from "./profiles.js";
import { GROUP_SORTS } from "./user-groups.js";

export const DOMAIN_ACCOUNT_CAP = 20_000;
const LABEL_CHUNK = 500;

export async function listEmailDomains(
  sk,
  ctx,
  {
    by = "domain",
    search,
    sort = "users",
    page = 1,
    limit = 50,
    cap = DOMAIN_ACCOUNT_CAP,
  } = {},
) {
  const found = await profileQueries(getStore()).accountTotals(ctx, cap + 1);
  const accounts = found.slice(0, cap);
  const chunks = [];
  for (let i = 0; i < accounts.length; i += LABEL_CHUNK)
    chunks.push(accounts.slice(i, i + LABEL_CHUNK).map((a) => a.account));
  const names = Object.assign(
    {},
    ...(await Promise.all(chunks.map((chunk) => labels(sk, chunk)))),
  );
  const groups = new Map();
  for (const a of accounts) {
    const domain = emailDomain(names[a.account]);
    if (!domain) continue;
    const name = by === "ending" ? `.${domainEnding(domain)}` : domain;
    const row = groups.get(name) ?? {
      name,
      users: 0,
      signups: 0,
      logins: 0,
      blocked: 0,
      last: 0,
    };
    row.users += 1;
    row.signups += a.signups;
    row.logins += a.logins;
    row.blocked += a.blocked ? 1 : 0;
    row.last = Math.max(row.last, a.last);
    groups.set(name, row);
  }
  const needle = search?.trim().toLowerCase().replace(/^@/, "");
  const rows = [...groups.values()]
    .filter((row) => !needle || row.name.includes(needle))
    .sort(
      (a, b) =>
        GROUP_SORTS[sort](a, b) ||
        b.users - a.users ||
        (a.name < b.name ? -1 : 1),
    );
  const shown = rows.slice((page - 1) * limit, page * limit);
  const kinds =
    by === "domain" ? await domainKinds(shown.map((row) => row.name)) : null;
  return {
    by,
    page,
    limit,
    total: rows.length,
    accounts: accounts.length,
    truncated: found.length > cap,
    rows: kinds
      ? shown.map((row) => ({ ...row, kind: kinds[row.name] }))
      : shown,
  };
}
