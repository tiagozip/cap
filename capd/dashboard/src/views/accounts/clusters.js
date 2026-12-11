const nf = new Intl.NumberFormat();

const joinWords = (words) =>
  words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const count = (n, one, many) => (n === 1 ? one : `${nf.format(n)} ${many}`);

export const linkText = (links) => {
  const text = joinWords(
    [
      links.device && count(links.device, "a shared device", "shared devices"),
      links.ip && count(links.ip, "a shared IP", "shared IPs"),
      links.email &&
        count(links.email, "aliases of one email", "sets of email aliases"),
      links.pattern &&
        count(links.pattern, "one email pattern", "email patterns"),
    ].filter(Boolean),
  );
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "";
};

export const clusterName = (c) => {
  const first = c.sample?.find((s) => s.label) ?? c.sample?.[0];
  const name = first?.label ?? (first ? "Unknown user" : "Accounts");
  return c.size > 1 ? `${name} and ${nf.format(c.size - 1)} more` : name;
};

export const clusterTargets = (c) => [
  ...c.nodes.users.map((u) => ({ kind: "user", value: u.account })),
  ...c.nodes.devices.map((d) => ({ kind: "device", value: d.fp })),
  ...c.nodes.ips.map((i) => ({ kind: "ip", value: i.ip })),
];

export const targetSummary = (c) => {
  const parts = [
    count(c.nodes.users.length, "1 user", "users"),
    c.nodes.devices.length &&
      count(c.nodes.devices.length, "1 device", "devices"),
    c.nodes.ips.length && count(c.nodes.ips.length, "1 IP", "IPs"),
  ].filter(Boolean);
  return `This covers ${joinWords(parts)}.`;
};
