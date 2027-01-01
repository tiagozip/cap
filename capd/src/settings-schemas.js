import { t } from "elysia";
import { PROXY_MODES } from "./proxy-auth.js";

const HEADER_NAME = "[!#$%&'*+.^_`|~0-9A-Za-z-]{1,100}";

export const headerName = t.String({
  pattern: `^\\s*${HEADER_NAME}\\s*$`,
});

const optionalHeaderName = t.Optional(
  t.String({ pattern: `^\\s*(${HEADER_NAME})?\\s*$` }),
);

export const settingsSchemas = {
  ratelimit: t.Object({
    max: t.Optional(t.Number({ minimum: 1, maximum: 10000 })),
    duration: t.Optional(t.Number({ minimum: 1000, maximum: 3600000 })),
  }),
  cors: t.Object({
    origins: t.Union([t.Array(t.String()), t.Null()]),
  }),
  filtering: t.Object({
    blockNonBrowserUA: t.Optional(t.Boolean()),
    requiredHeaders: t.Optional(t.Array(headerName)),
  }),
  headers: t.Object({
    ipHeader: optionalHeaderName,
    countryHeader: optionalHeaderName,
    asnHeader: optionalHeaderName,
  }),
  analytics: t.Object({
    retentionDays: t.Optional(t.Integer({ minimum: 0, maximum: 3650 })),
    anonymizeDays: t.Optional(t.Integer({ minimum: 0, maximum: 3650 })),
    ipMode: t.Optional(
      t.Union([t.Literal("full"), t.Literal("truncate"), t.Literal("none")]),
    ),
    logChallenges: t.Optional(t.Boolean()),
  }),
  assets: t.Object({
    enabled: t.Optional(t.Boolean()),
    autoUpdate: t.Optional(t.Boolean()),
    widget: t.Optional(t.String({ maxLength: 40 })),
    wasm: t.Optional(t.String({ maxLength: 40 })),
  }),
  server: t.Object({
    webBotAuthHosts: t.Optional(
      t.Array(t.String({ minLength: 1, maxLength: 253 }), { maxItems: 50 }),
    ),
    webhookAllowPrivate: t.Optional(t.Boolean()),
    duckdbMemoryLimit: t.Optional(
      t.String({
        pattern: "^[0-9]+(\\.[0-9]+)?\\s*(KB|MB|GB|TB|KiB|MiB|GiB|TiB)$",
      }),
    ),
    duckdbThreads: t.Optional(t.Integer({ minimum: 1, maximum: 64 })),
    disposableUpdates: t.Optional(
      t.Boolean({
        description: "Keep the list of temporary email domains up to date.",
      }),
    ),
    ipListUpdates: t.Optional(
      t.Boolean({
        description:
          "Keep the lists of VPN ranges, datacenter ranges and Tor exits up to date.",
      }),
    ),
    disposableUrl: t.Optional(
      t.String({
        pattern: "^(https?://[^\\s@]+)?$",
        maxLength: 2048,
        description:
          "Where to download that list from, as text with one domain per line. Empty uses the disposable-email-domains project on GitHub.",
      }),
    ),
    disposableHours: t.Optional(
      t.Integer({
        minimum: 1,
        maximum: 8760,
        description: "Hours between downloads of that list.",
      }),
    ),
    ipListHours: t.Optional(
      t.Integer({
        minimum: 1,
        maximum: 8760,
        description: "Hours between downloads of the IP lists.",
      }),
    ),
    ...Object.fromEntries(
      [
        ["vpnListUrl", "VPN ranges"],
        ["datacenterListUrl", "datacenter ranges"],
        ["torListUrl", "Tor exits"],
      ].map(([field, what]) => [
        field,
        t.Optional(
          t.String({
            pattern: "^(https?://[^\\s@]+)?$",
            maxLength: 2048,
            description: `Where to download ${what} from, as text with one IP address or range per line. Empty uses the built-in list.`,
          }),
        ),
      ]),
    ),
    auditDays: t.Optional(
      t.Integer({
        minimum: 0,
        maximum: 3650,
        description: "Days to keep the audit log. 0 keeps it forever.",
      }),
    ),
    eventMap: t.Optional(
      t.Boolean({
        description: "Show a map of the visitor's area on events.",
      }),
    ),
    eventMapUrl: t.Optional(
      t.String({
        pattern:
          "^(https?://([A-Za-z0-9.-]+|\\[[0-9A-Fa-f:.]+\\])(:[0-9]{1,5})?(/[^\\s]*)?)?$",
        maxLength: 2048,
        description:
          "Address of a MapLibre style for that map. Empty uses OpenFreeMap.",
      }),
    ),
  }),
  proxyAuth: t.Object({
    mode: t.Optional(t.Union(PROXY_MODES.map((m) => t.Literal(m)))),
    header: t.Optional(t.String({ pattern: "^[A-Za-z0-9-]{1,64}$" })),
    emailHeader: t.Optional(t.String({ pattern: "^[A-Za-z0-9-]{0,64}$" })),
  }),
  loginBackground: t.Object({
    mode: t.Optional(
      t.Union([t.Literal("default"), t.Literal("color"), t.Literal("flag")]),
    ),
    color: t.Optional(t.String({ pattern: "^(#[0-9a-fA-F]{6})?$" })),
    flag: t.Optional(t.String({ maxLength: 40 })),
  }),
  updateCheck: t.Object({
    enabled: t.Optional(t.Boolean()),
    pauseDays: t.Optional(
      t.Integer({
        minimum: 1,
        description:
          "Pause update checks for this many days. They turn back on afterwards.",
      }),
    ),
    sidebar: t.Optional(t.Boolean()),
    errorReports: t.Optional(t.Boolean()),
    interval: t.Optional(
      t.Union([
        t.Literal("daily"),
        t.String({
          pattern: "^([1-9]|[12][0-9]|30)d$",
          description: "A number of days up to 30, such as 4d",
        }),
        t.Literal("weekly"),
        t.Literal("monthly"),
      ]),
    ),
  }),
};
