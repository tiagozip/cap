<script>
import { flagName } from "../../../../src/flags.js";
import { Button, Dialog, Icon, Row } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { durationText, windowSeconds } from "../../lib/duration.js";
import { refreshSettings } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { mapStyleName } from "../../views/events/map-styles.js";
import Unfold from "../settings-c/Unfold.svelte";

let { onapplied } = $props();

const onOff = (v) => (v ? "On" : "Off");
const orNone = (v) => v || "Not set";
const IP_MODES = {
  full: "Keep in full",
  truncate: "Shorten right away",
  none: "Don't keep",
};
const INTERVALS = {
  daily: "Every day",
  weekly: "Every week",
  monthly: "Every month",
};

const PROXY_MODES = {
  off: "Off",
  allow: "Proxy or admin key",
  require: "Proxy only",
};
const BACKGROUNDS = {
  default: "Default",
  color: "Color",
  image: "Image",
  flag: "Pride flag",
};

const GROUPS = {
  ratelimit: "/settings/ratelimit",
  cors: "/settings/cors",
  filtering: "/settings/filtering",
  headers: "/settings/headers",
  analytics: "/settings/analytics",
  assets: "/settings/assets",
  updateCheck: "/settings/update-check",
  server: "/settings/server",
  proxyAuth: "/settings/proxy-auth",
  loginBackground: "/settings/login-background",
};

const FIELDS = [
  ["ratelimit", "max", "Challenges per visitor", String],
  ["ratelimit", "duration", "Rate limit window", (v) => `${v / 1000} seconds`],
  [
    "cors",
    "origins",
    "Only allow my websites",
    (v) => (v?.length ? v.join("\n") : "Off"),
  ],
  [
    "filtering",
    "blockNonBrowserUA",
    "Block curl, scripts and other non-browsers",
    onOff,
  ],
  [
    "filtering",
    "requiredHeaders",
    "Required browser headers",
    (v) => (v?.length ? v.join("\n") : "None"),
  ],
  ["headers", "ipHeader", "Visitor IP header", orNone],
  ["headers", "countryHeader", "Country header", orNone],
  ["headers", "asnHeader", "Network header", orNone],
  [
    "analytics",
    "retentionDays",
    "Keep events for",
    (v) => (v ? `${v} day${v === 1 ? "" : "s"}` : "Forever"),
  ],
  ["analytics", "ipMode", "Visitor IP addresses", (v) => IP_MODES[v] ?? v],
  [
    "analytics",
    "anonymizeDays",
    "Shorten IP addresses after",
    (v) => (v ? `${v} day${v === 1 ? "" : "s"}` : "Never"),
  ],
  ["analytics", "logChallenges", "Record every challenge shown", onOff],
  ["assets", "enabled", "Serve widget files from this server", onOff],
  ["assets", "autoUpdate", "Update widget files automatically", onOff],
  ["assets", "widget", "Widget version", String],
  ["assets", "wasm", "WebAssembly version", String],
  ["updateCheck", "enabled", "Check for updates", onOff],
  ["updateCheck", "sidebar", "Show notices in the sidebar", onOff],
  ["updateCheck", "errorReports", "Send crash reports", onOff],
  [
    "updateCheck",
    "interval",
    "How often to check for updates",
    (v) => INTERVALS[v] ?? (v ? `Every ${durationText(windowSeconds(v))}` : v),
  ],
  [
    "server",
    "webBotAuthHosts",
    "Extra hostnames for signed AI agents",
    (v) => (v?.length ? v.join("\n") : "None"),
  ],
  [
    "server",
    "webhookAllowPrivate",
    "Let webhooks and feeds reach private addresses",
    onOff,
  ],
  ["server", "disposableUpdates", "Update the temporary email list", onOff],
  [
    "server",
    "disposableUrl",
    "Temporary email list address",
    (v) => v || "Built in",
  ],
  [
    "server",
    "ipListUpdates",
    "Update the VPN, datacenter and Tor lists",
    onOff,
  ],
  ["server", "ipListHours", "Hours between IP list downloads", String],
  ["server", "vpnListUrl", "VPN list address", (v) => v || "Built in"],
  [
    "server",
    "datacenterListUrl",
    "Datacenter list address",
    (v) => v || "Built in",
  ],
  ["server", "torListUrl", "Tor list address", (v) => v || "Built in"],
  [
    "server",
    "disposableHours",
    "Hours between temporary email list downloads",
    String,
  ],
  [
    "server",
    "auditDays",
    "Keep the audit log for",
    (v) => (v ? durationText(v * 86_400) : "Forever"),
  ],
  ["server", "eventMap", "Show a map on events", onOff],
  ["server", "eventMapUrl", "Map style", mapStyleName],
  ["server", "duckdbMemoryLimit", "DuckDB memory", String],
  ["server", "duckdbThreads", "DuckDB threads", String],
  ["proxyAuth", "mode", "Sign-in proxy", (v) => PROXY_MODES[v] ?? v],
  ["proxyAuth", "header", "Sign-in proxy header", String],
  [
    "proxyAuth",
    "emailHeader",
    "Sign-in proxy email header",
    (v) => v || "Not set",
  ],
  ["loginBackground", "mode", "Sign-in background", (v) => BACKGROUNDS[v] ?? v],
  ["loginBackground", "color", "Sign-in background color", orNone],
  ["loginBackground", "flag", "Sign-in flag", (v) => flagName(v) ?? orNone(v)],
];

let busy = $state("");
let file = $state(null);
let plan = $state(null);
let applying = $state(false);
let problem = $state("");
let open = $state(false);
let exported = $state(false);
let exportTimer;
let picker = $state(null);

const pick = (source, keys) =>
  source && Object.fromEntries(keys.map((k) => [k, source[k]]));

const fieldsOf = (group) =>
  FIELDS.filter(([g]) => g === group).map(([, k]) => k);

const current = async () => {
  const [
    ratelimit,
    cors,
    filtering,
    headers,
    analytics,
    assets,
    updateCheck,
    server,
    proxyAuth,
    loginBackground,
  ] = await Promise.all(Object.values(GROUPS).map((p) => api("GET", p)));
  const ok = (r) => (r && !r.error ? r : null);
  return {
    ratelimit: pick(ok(ratelimit), fieldsOf("ratelimit")),
    cors: pick(ok(cors), fieldsOf("cors")),
    filtering: pick(ok(filtering), fieldsOf("filtering")),
    headers: pick(ok(headers), fieldsOf("headers")),
    analytics: pick(ok(analytics)?.settings, fieldsOf("analytics")),
    assets: pick(ok(assets)?.builtWith && assets, fieldsOf("assets")),
    updateCheck: pick(
      ok(updateCheck)?.report && updateCheck,
      fieldsOf("updateCheck").filter(
        (k) =>
          !(k === "enabled" && updateCheck.lockedByEnv) &&
          !(k === "errorReports" && updateCheck.errorReportsLockedByEnv),
      ),
    ),
    server: pick(ok(server), fieldsOf("server")),
    proxyAuth: pick(ok(proxyAuth), fieldsOf("proxyAuth")),
    loginBackground: ok(loginBackground) && {
      mode: loginBackground.mode,
      color: loginBackground.color ?? "",
      flag: loginBackground.flag ?? "",
    },
  };
};

const exportFile = async () => {
  busy = "export";
  const settings = Object.fromEntries(
    Object.entries(await current()).filter(([, v]) => v && v.mode !== "image"),
  );
  busy = "";
  const blob = new Blob(
    [
      `${JSON.stringify({ cap: "settings", version: 1, exported: new Date().toISOString(), settings }, null, 2)}\n`,
    ],
    { type: "application/json" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `cap-settings-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  exported = true;
  clearTimeout(exportTimer);
  exportTimer = setTimeout(() => {
    exported = false;
  }, 1600);
};

const sameType = (a, b) =>
  Array.isArray(a)
    ? Array.isArray(b) && b.every((x) => typeof x === "string")
    : a === null
      ? b === null || Array.isArray(b)
      : typeof a === typeof b;

const readFile = async (e) => {
  const f = e.currentTarget.files?.[0];
  e.currentTarget.value = "";
  if (!f) return;
  let parsed;
  try {
    parsed = JSON.parse(await f.text());
  } catch {
    toast("That file isn't valid JSON", "error");
    return;
  }
  if (parsed?.cap !== "settings" || typeof parsed.settings !== "object") {
    toast("That isn't a Cap settings file", "error");
    return;
  }
  busy = "import";
  const now = await current();
  busy = "";
  const changes = [];
  const groups = {};
  for (const [group, key, label, fmt] of FIELDS) {
    const from = now[group];
    const next = parsed.settings[group]?.[key];
    if (!from || next === undefined || !sameType(from[key], next)) continue;
    if (JSON.stringify(from[key]) === JSON.stringify(next)) continue;
    changes.push({ group, key, label, now: fmt(from[key]), next: fmt(next) });
    groups[group] = { ...(groups[group] ?? from), [key]: next };
  }
  if (!changes.length) {
    toast("This server already matches that file");
    return;
  }
  file = f.name;
  plan = { changes, groups };
  problem = "";
  open = true;
};

const apply = async () => {
  applying = true;
  problem = "";
  const failed = {};
  for (const [group, body] of Object.entries(plan.groups)) {
    const payload =
      group === "cors"
        ? { origins: body.origins?.length ? body.origins : null }
        : body;
    const r = await api("PUT", GROUPS[group], payload);
    if (!r?.success) failed[group] = r?.error || "Couldn't reach the server.";
  }
  applying = false;
  await refreshSettings();
  const left = plan.changes.filter((c) => c.group in failed);
  const count = plan.changes.length - left.length;
  if (count) onapplied?.();
  if (left.length) {
    plan = {
      changes: left,
      groups: Object.fromEntries(
        Object.entries(plan.groups).filter(([g]) => g in failed),
      ),
    };
    problem = `Couldn't import ${left.length === 1 ? "this setting" : "these settings"}: ${Object.values(failed)[0]}`;
    return;
  }
  open = false;
  toast(count === 1 ? "Imported 1 setting" : `Imported ${count} settings`);
};
</script>

<input bind:this={picker} type="file" accept="application/json,.json" class="hidden" tabindex="-1" aria-hidden="true" onchange={readFile} />
<Row label="Export settings" help="Doesn't include secrets, site keys, users or events.">
  <Button size="sm" loading={busy === "export"} onclick={exportFile}>
    <span class="grid place-items-center">
      <span class="tr-face" data-off={exported || undefined}>Download file</span>
      <span class="tr-face flex text-success-ink" data-off={!exported || undefined}><Icon name="check" size={16} /></span>
    </span>
    <span class="sr-only" role="status">{exported ? "Exported" : ""}</span>
  </Button>
</Row>
<Row label="Import settings">
  <Button size="sm" loading={busy === "import"} onclick={() => picker?.click()}>Choose file</Button>
</Row>

{#if plan}
  <Dialog
    bind:open
    title="Import settings"
    description="{plan.changes.length === 1 ? '1 setting' : `${plan.changes.length} settings`} in {file} {plan.changes.length === 1 ? 'differs' : 'differ'} from this server."
    size="md"
  >
    <table class="w-full table-fixed text-sm">
      <thead class="text-xs text-muted-foreground">
        <tr class="border-b border-border">
          <th class="w-[42%] pe-4 pb-2 text-start font-medium">Setting</th>
          <th class="w-[23%] pe-4 pb-2 text-start font-medium">Now</th>
          <th class="pb-2 text-start font-medium">From file</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-border">
        {#each plan.changes as c (`${c.group}.${c.key}`)}
          <tr>
            <td class="py-2.5 pe-4 align-top text-pretty">{c.label}</td>
            <td class="py-2.5 pe-4 align-top text-muted-foreground tabular-nums whitespace-pre-line [overflow-wrap:anywhere]">{c.now}</td>
            <td class="py-2.5 align-top font-medium tabular-nums whitespace-pre-line [overflow-wrap:anywhere]">{c.next}</td>
          </tr>
        {/each}
      </tbody>
    </table>
    <Unfold open={!!problem}><p class="pt-3 text-sm text-pretty text-destructive" role="alert">{problem}</p></Unfold>
    {#snippet footer()}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button variant="primary" loading={applying} onclick={apply}>
        {plan.changes.length === 1 ? "Import 1 setting" : `Import ${plan.changes.length} settings`}
      </Button>
    {/snippet}
  </Dialog>
{/if}

<style>
  .tr-face {
    grid-area: 1 / 1;
  }

  .tr-face[data-off] {
    opacity: 0;
    scale: 0.6;
  }

  @media (prefers-reduced-motion: no-preference) {
    .tr-face {
      transition:
        opacity 150ms var(--ease-out),
        scale 250ms var(--spring);
    }
  }
</style>
