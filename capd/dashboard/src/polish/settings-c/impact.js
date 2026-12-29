export const reliance = (impact) => {
  const part = (n, one, many) =>
    n ? `${n.toLocaleString()} ${n === 1 ? one : many}` : "";
  const who = [
    part(impact?.sites, "site", "sites"),
    part(impact?.users, "person", "people"),
  ].filter(Boolean);
  if (!who.length) return "";
  const single = who.length === 1 && /^1 /.test(who[0]);
  return `${who.join(" and ")} ${single ? "relies" : "rely"} on this server.`;
};

export const lastMonth = (impact) =>
  [
    ["Logins in the last 30 days", impact?.logins],
    ["Solves in the last 30 days", impact?.solves],
  ]
    .filter(([, n]) => n > 0)
    .map(([label, n]) => [label, n.toLocaleString()]);
