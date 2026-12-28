import { createHmac } from "node:crypto";
import { ipKinds } from "../ipintel.js";

const PRIVATE_RELAY_ASNS = new Set([13335, 36183, 54113]);

const markOf = (secret, name, value) =>
  createHmac("sha256", secret)
    .update(`cap-asker|${name}|${value}`)
    .digest("base64url")
    .slice(0, 8);

export const askerMark = (secret, { ua, asn }) => [
  markOf(secret, "browser", ua ?? ""),
  asn ? markOf(secret, "network", asn) : 0,
];

export function handoffFlags(secret, asker, ctx) {
  const flags = [];
  if (!Array.isArray(asker)) return flags;
  const [browser, network] = askerMark(secret, ctx);
  const roams = PRIVATE_RELAY_ASNS.has(ctx.asn) || ipKinds(ctx).includes("tor");
  if (asker[0] !== browser) flags.push("solver_browser_changed");
  if (asker[1] && network && asker[1] !== network && !roams)
    flags.push("solver_network_changed");
  return flags;
}
