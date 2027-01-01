import { nf } from "../../lib/locale.js";
import { userName } from "./profile.js";

export const clusterName = (c) => {
  const first = c.sample?.find((s) => s.label) ?? c.sample?.[0];
  const name = first ? userName(first.label, first.account) : "Users";
  return c.size > 1 ? `${name} and ${nf.format(c.size - 1)} more` : name;
};

export const clusterTargets = (c) => [
  ...c.nodes.users.map((u) => ({ kind: "user", value: u.account })),
  ...c.nodes.devices.map((d) => ({ kind: "device", value: d.fp })),
  ...c.nodes.ips.map((i) => ({ kind: "ip", value: i.ip })),
];
