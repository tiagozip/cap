import { pawName } from "../../../../src/policy/pawname.js";
import { countryName } from "../../lib/geo.js";
import { locale, nf } from "../../lib/locale.js";
import {
  COUNT_LABELS,
  languageName,
} from "../../polish/lists-hooks/entries.js";
import { userName } from "./profile.js";

export const HOLDS = {
  user: { label: "Users", noun: ["user", "users"], entry: "account" },
  device: { label: "Devices", noun: ["device", "devices"], entry: "visitor" },
  ip: { label: "IPs", noun: ["IP", "IPs"], entry: "ip" },
};

export const HOLD_CHOICES = [
  ["user", "Users", "Users to watch"],
  ["device", "Devices", "Blocked devices"],
  ["ip", "IPs", "Challenged IPs"],
  ["asn", "Networks", "Datacenter networks"],
  ["country", "Countries", "Countries we don't ship to"],
  ["ua", "User agents", "Known scrapers"],
  ["email_domain", "Email domains", "Partner companies"],
  ["origin", "Websites", "Staging sites"],
  ["lang", "Languages", "Languages we support"],
  ["mixed", "Anything", "Attack on December 12"],
];

const ACCOUNT_HOLDS = new Set(["user", "email_domain"]);

export const LIST_ICONS = {
  user: "user",
  device: "monitor",
  ip: "globe",
  cidr: "globe",
  asn: "network",
  org: "network",
  country: "flag",
  ua: "code",
  email_domain: "mail",
  origin: "window",
  lang: "language",
  mixed: "list",
};

export const holdsFor = (accounts) =>
  HOLD_CHOICES.filter(([id]) => accounts || !ACCOUNT_HOLDS.has(id));

export const ENTRY_NOUNS = {
  ...COUNT_LABELS,
  account: ["user", "users"],
  visitor: ["device", "devices"],
};

export const count = (n, [one, many]) =>
  `${nf.format(n)} ${n === 1 ? one : many}`;

export const entryName = ({ kind, value, label }) => {
  if (kind === "account") return userName(label, value);
  if (kind === "visitor") return pawName(value);
  if (kind === "asn") return `AS${value}`;
  if (kind === "lang") return languageName(value) || value;
  if (kind === "country") return countryName(value) ?? value;
  return value;
};

export const holdsLabel = (holds) => {
  if (HOLDS[holds]) return HOLDS[holds].label;
  const chosen = HOLD_CHOICES.find(([id]) => id === holds && id !== "mixed");
  if (chosen) return chosen[1];
  const many = ENTRY_NOUNS[holds]?.[1];
  return many ? `${many[0].toUpperCase()}${many.slice(1)}` : "Mixed";
};

export const holdsNoun = (holds) =>
  HOLDS[holds]?.noun ??
  (holds === "asn" ? ["network", "networks"] : ENTRY_NOUNS[holds]) ?? [
    "entry",
    "entries",
  ];

export const sameNames = (lists) => {
  const seen = {};
  for (const l of lists) seen[l.name] = (seen[l.name] ?? 0) + 1;
  return new Set(Object.keys(seen).filter((n) => seen[n] > 1));
};

const dateFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export const createdOn = (ts) => (ts ? `created ${dateFmt.format(ts)}` : "");
