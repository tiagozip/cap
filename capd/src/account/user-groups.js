import { getStore } from "../events/index.js";
import { profileQueries } from "../events/profile-queries.js";

const share = (row) => row.blocked / row.users;

export const GROUP_SORTS = {
  users: (a, b) => b.users - a.users,
  signups: (a, b) => b.signups - a.signups,
  blocked: (a, b) => share(b) - share(a),
  last: (a, b) => b.last - a.last,
};

const countries = new Intl.DisplayNames(["en"], {
  type: "region",
  fallback: "code",
});
const countryName = (code) =>
  /^[A-Z]{2}$/.test(code) ? countries.of(code) : code;

export async function listUserGroups(
  ctx,
  { by, search, sort = "users", page = 1, limit = 50 },
) {
  const pq = profileQueries(getStore());
  const needle = search?.trim().toLowerCase();
  const rows = (await pq.userGroups(ctx, by))
    .map(({ k, label, ...row }) => ({
      value: k,
      name: by === "country" ? countryName(k) : label || `AS${k}`,
      ...row,
    }))
    .filter(
      ({ value, name }) =>
        !needle ||
        name.toLowerCase().includes(needle) ||
        value.toLowerCase() === needle ||
        (by === "network" && `as${value}` === needle),
    )
    .sort(
      (a, b) =>
        GROUP_SORTS[sort](a, b) ||
        b.users - a.users ||
        (a.name < b.name ? -1 : 1),
    );
  const shown = rows.slice((page - 1) * limit, page * limit);
  const unnamed = shown.filter((r) => /^AS\d+$/i.test(r.name));
  const [trends, names] = await Promise.all([
    pq.userGroupTrends(
      ctx,
      by,
      shown.map((r) => r.value),
    ),
    by === "network" && unnamed.length
      ? pq.asnNames(
          ctx,
          unnamed.map((r) => r.value),
        )
      : {},
  ]);
  return {
    by,
    page,
    limit,
    total: rows.length,
    rows: shown.map((row) => ({
      ...row,
      name: names[row.value] ?? row.name,
      trend: trends[row.value] ?? [],
    })),
  };
}
