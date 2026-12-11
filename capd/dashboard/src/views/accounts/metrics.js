import { api } from "../../lib/api.js";
import { catalog } from "../../lib/catalog.svelte.js";

export const FIELD_NAMES = {
  account: ["user", "users"],
  fp: ["device", "devices"],
  ip: ["IP", "IPs"],
  asn: ["network", "networks"],
  country: ["country", "countries"],
  email_domain: ["email domain", "email domains"],
};

export const WINDOW_NAMES = {
  "5m": "5 minutes",
  "1h": "1 hour",
  "24h": "24 hours",
  "7d": "7 days",
};

export const EVENT_NAMES = {
  "login:attempt": "login attempts",
  "login:failed": "failed logins",
  "login:succeeded": "successful logins",
  "signup:attempt": "signups",
  "password_reset_request:attempt": "password reset requests",
  "otp_request:attempt": "one-time code requests",
  "magic_link_request:attempt": "sign-in link requests",
  "transaction:attempt": "transactions",
};

const upper = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

export const eventName = (event) =>
  EVENT_NAMES[event] ??
  `${event.replaceAll(":", " ").replaceAll("_", " ")} events`;

export const metricSentence = (m) => {
  const per = FIELD_NAMES[m.per]?.[0] ?? m.per;
  const span = WINDOW_NAMES[m.window] ?? m.window;
  if (m.count !== "distinct")
    return `${upper(m.event ? eventName(m.event) : "account events")} per ${per} over ${span}`;
  return `Different ${FIELD_NAMES[m.of]?.[1] ?? m.of} per ${per} over ${span}${m.event ? `, from ${eventName(m.event)}` : ""}`;
};

export async function loadMetricFields(sk) {
  const res = await api("GET", `/keys/${sk}/metrics?top=0`);
  if (!res || res.error) return null;
  for (const id of Object.keys(catalog.fields))
    if (id.startsWith("metric:")) delete catalog.fields[id];
  for (const m of res.metrics)
    catalog.fields[`metric:${m.id}`] = {
      type: "metric",
      stage: "account",
      label: m.name,
    };
  return res;
}
