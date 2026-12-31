import { api, qs } from "../../../lib/api.js";
import { app } from "../../../lib/state.svelte.js";
import { PRESETS } from "../../config/presets.js";

const NEW_ISSUE = "https://github.com/tiagozip/cap/issues/new";
const LONGEST = 7800;
const SETTINGS = [
  "protocol",
  "hashwxDifficulty",
  "sha256Fallback",
  "instrumentation",
  "obviousBots",
  "blockAutomatedBrowsers",
  "blockAutomatedInteractions",
  "blockAgents",
  "behavior",
  "behaviorThreshold",
  "behaviorStrict",
  "requireInteraction",
  "signalActions",
  "agentActions",
];
const FIELDS = [
  "type",
  "outcome",
  "reason",
  "flags",
  "flag_details",
  "verdict",
  "score",
  "agent",
  "agent_confidence",
  "browser",
  "os",
  "platform",
  "ua",
  "lang",
  "tz",
  "country",
  "asn",
  "asn_org",
  "protocol",
  "solve_ms",
  "action",
  "risk_ato",
  "risk_abuse",
];
const TOPS = [
  ["browser", "Browsers"],
  ["os", "Systems"],
  ["country", "Countries"],
  ["asn_org", "Networks"],
  ["flag", "Seen with"],
];

const filled = (value) =>
  value != null && value !== "" && !(Array.isArray(value) && !value.length);
const lines = (pairs) =>
  pairs
    .filter(([, value]) => filled(value))
    .map(
      ([name, value]) =>
        `${name}: ${Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : value}`,
    );
const levelOf = (config) =>
  PRESETS.find((p) =>
    Object.entries(p.config).every(
      ([name, value]) => String(config[name]) === String(value),
    ),
  )?.name;
const own = (list) => list.filter((v) => !String(v).startsWith("rule:"));

const eventLines = (event) => [
  "",
  `time: ${new Date(event.ts).toISOString()}`,
  ...lines(
    FIELDS.map((name) => [
      name,
      name === "flags"
        ? own(event.flags ?? [])
        : name === "reason" && /^(rule|list)/.test(event.reason ?? "")
          ? null
          : event[name],
    ]),
  ),
];

export const reportUrl = ({ row, id, text, code }, evidence = {}) => {
  const config = app.key.config ?? {};
  const head = [
    "**What the visitor was using**",
    "Browser, extensions, VPN and device, as far as you know:",
    "",
    "**Why it's wrong**",
    "",
    "",
    "**Rule**",
    "```",
    ...lines([
      ["name", row.title],
      ["id", id],
      ["action", row.value],
      ["matches in 7 days", row.count],
      ["capd", code?.capd],
      ["capjs-core", code?.core],
      ["level", levelOf(config)],
    ]),
    ...lines(SETTINGS.map((name) => [name, config[name]])),
    "```",
    ...(text?.length ? ["", ...text.map((p) => `> ${p}\n>`)] : []),
  ];
  const tops = lines(
    TOPS.map(([dim, label]) => [
      label,
      (evidence.top?.[dim] ?? [])
        .filter((t) => !String(t.value).startsWith("rule:"))
        .map((t) => `${t.value} (${t.n ?? t.count})`),
    ]),
  );
  const url = (events) => {
    const body = [
      ...head,
      ...(tops.length
        ? ["", "**Matches in 7 days**", "```", ...tops, "```"]
        : []),
      ...(events.length
        ? [
            "",
            "**Latest events**",
            "```",
            ...events.flatMap(eventLines).slice(1),
            "```",
          ]
        : []),
    ].join("\n");
    return `${NEW_ISSUE}?${new URLSearchParams({ title: `False positive: ${id ?? row.title}`, body })}`;
  };
  const events = evidence.events ?? [];
  let kept = events.length;
  while (kept && url(events.slice(0, kept)).length > LONGEST) kept--;
  return url(events.slice(0, kept));
};

export const loadEvidence = async (filters) => {
  const site = `/keys/${app.key.siteKey}`;
  const f = filters.length ? filters : null;
  if (!f) return {};
  const [list, top] = await Promise.all([
    api("GET", `${site}/events${qs({ range: "7d", f, limit: 8 })}`),
    api(
      "GET",
      `${site}/analytics/top${qs({ range: "7d", f, dims: TOPS.map(([dim]) => dim).join(","), limit: 5 })}`,
    ),
  ]).catch(() => []);
  return {
    events: list?.events ?? [],
    top: top?.error ? {} : (top ?? {}),
  };
};
