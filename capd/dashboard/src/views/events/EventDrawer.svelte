<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  CopyButton,
  Drawer,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
  ScoreRing,
  Skeleton,
  Tip,
} from "../../components/cap/index.js";
import { Kbd } from "../../components/ui/kbd/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api } from "../../lib/api.js";
import {
  agentName,
  catalog,
  EVENT_TYPES,
  loadCatalog,
  reasonLabel,
  ruleName,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { ago, compact, fullFmt, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app, openAccount, pageHref } from "../../lib/state.svelte.js";
import { undoable } from "../../lib/ui.svelte.js";
import { scrollToTop } from "../../lib/utils.js";
import History from "../../polish/event-detail/History.svelte";
import { BROWSER_LOGOS, LOGOS, OS_LOGOS } from "../accounts/logos.js";
import { loadMetricFields } from "../accounts/metrics.js";
import Pawprint from "../accounts/Pawprint.svelte";
import AsnIcon from "../activity/AsnIcon.svelte";
import { riskLevel } from "../explore/fields.js";
import { accountsOn } from "../keyTabs.js";
import AddToListModal, { prefetchLists } from "./AddToListModal.svelte";
import {
  accountTitle,
  eventSentence,
  failKind,
  filterValueLabel,
  groupSolves,
  isFlagged,
} from "./labels.js";

let {
  open = $bindable(false),
  id,
  solve = null,
  timedOut = false,
  siteKey,
  onopen,
  onfilter,
  onstep,
} = $props();

const ipMap = import("./IpMap.svelte");
let mapFailed = $state(null);

let res = $state(null);
let ctx = $state(null);
let missing = $state(false);
let blockedIps = $state(null);
let blockedFor = null;
let listCandidates = $state(null);
let top = $state(null);
let openSteps = $state(new Set());

$effect(() => {
  const sk = siteKey;
  if (open) prefetchLists();
  if (!open || !sk || blockedFor === sk) return;
  blockedFor = sk;
  blockedIps = null;
  api("GET", `/keys/${sk}/blocked-ips`).then((r) => {
    if (sk !== siteKey || !Array.isArray(r)) return;
    blockedIps = new Set(
      r
        .filter((x) => x.type === "ip" || x.type === "asn")
        .map((x) => (x.type === "asn" ? asnKey(x.ip) : `ip:${x.ip}`)),
    );
  });
});

$effect(() => {
  const want = id;
  if (!want) return;
  res = null;
  ctx = null;
  missing = false;
  openSteps = new Set();
  scrollToTop(top);
  api(
    "GET",
    `/keys/${siteKey}/events/${encodeURIComponent(want)}/context`,
  ).then((r) => {
    if (want === id && r && r.success !== false) ctx = r;
  });
  api("GET", `/keys/${siteKey}/events/${encodeURIComponent(want)}`).then(
    (r) => {
      if (want !== id) return;
      if (r?.event) res = r;
      else missing = true;
    },
  );
});

const DECISIONS = {
  timeout: [
    "Not solved",
    "text-muted-foreground",
    "clock",
    "bg-muted text-muted-foreground",
  ],
  issued: ["Issued", "text-muted-foreground", "radar", "bg-info/12 text-info"],
  pass: [
    "Allowed",
    "text-foreground",
    "check",
    "bg-success/12 text-success-ink",
  ],
  flagged: [
    "Flagged",
    "text-warning-ink",
    "flag",
    "bg-warning/15 text-warning-ink",
  ],
  fail: [
    "Failed",
    "text-muted-foreground",
    "x",
    "bg-muted text-muted-foreground",
  ],
  failBad: [
    "Failed",
    "text-destructive",
    "x",
    "bg-destructive/12 text-destructive",
  ],
  block: [
    "Blocked",
    "text-destructive",
    "ban",
    "bg-destructive/12 text-destructive",
  ],
  limit: [
    "Rate limited",
    "text-violet",
    "hourglass",
    "bg-violet/12 text-violet",
  ],
  challenge: [
    "Asked for a code",
    "text-warning-ink",
    "shield",
    "bg-warning/15 text-warning-ink",
  ],
};
const KINDS = {
  challenge: ["Challenge issued", "radar", "bg-info/12 text-info"],
  redeem: ["Challenge solved", "check", "bg-primary/12 text-primary"],
  siteverify: ["Token verified", "key", "bg-success/12 text-success-ink"],
  account: ["Account check", "shield", "bg-warning/12 text-warning-ink"],
  gate: ["Page request", "globe", "bg-muted text-muted-foreground"],
};
const GATE_DECISIONS = {
  allow: DECISIONS.pass,
  challenge: ["Challenged", "text-foreground", "radar", "bg-info/12 text-info"],
  deny: [
    "Denied",
    "text-destructive",
    "ban",
    "bg-destructive/12 text-destructive",
  ],
  maze: [
    "Sent to maze",
    "text-warning-ink",
    "ban",
    "bg-warning/15 text-warning-ink",
  ],
};
const ORDER = { challenge: 0, redeem: 1, siteverify: 2, account: 3 };
const issued = (x) => x.type === "challenge" && x.outcome === "pass";
const decisionOf = (x) =>
  (x.type === "gate" && GATE_DECISIONS[x.action]) ||
  (DECISIONS[
    issued(x)
      ? "issued"
      : isFlagged(x)
        ? "flagged"
        : x.outcome === "fail"
          ? failKind(x)
          : x.outcome
  ] ?? [x.outcome, "text-foreground"]);
const STEPS = {
  challenge: "Challenge request",
  redeem: "Solve",
  siteverify: "Token check",
};
const kindOf = (x) =>
  x.outcome === "block" && STEPS[x.type]
    ? [STEPS[x.type], "ban", "bg-destructive/12 text-destructive"]
    : x.outcome === "limit" && STEPS[x.type]
      ? [STEPS[x.type], "hourglass", "bg-violet/12 text-violet"]
      : x.outcome === "fail" && (x.type === "redeem" || x.type === "siteverify")
        ? [STEPS[x.type], "x", "bg-muted text-muted-foreground"]
        : x.type === "account"
          ? [accountTitle(x), ...KINDS.account.slice(1)]
          : (KINDS[x.type] ?? [
              EVENT_TYPES[x.type] ?? x.type,
              "events",
              "bg-muted text-muted-foreground",
            ]);

const stepMark = (x) =>
  x.type !== "account"
    ? x.outcome === "pass"
      ? ["check", "bg-success/15 text-success-ink"]
      : ["x", "bg-destructive/15 text-destructive"]
    : x.action?.includes(":failed") || x.outcome === "block"
      ? ["x", "bg-destructive/15 text-destructive"]
      : x.outcome === "challenge"
        ? ["shield", "bg-warning/15 text-warning-ink"]
        : ["check", "bg-success/15 text-success-ink"];

const stepNote = (x) =>
  x.type === "account" && x.action?.includes(":failed")
    ? ""
    : x.type === "challenge"
      ? (x.origin ?? "")
      : x.type === "redeem" && x.outcome === "pass" && x.solve_ms
        ? `in ${latency(x.solve_ms)}`
        : x.type === "siteverify" && x.outcome === "pass"
          ? verifyNote(x)
          : x.reason
            ? reasonLabel(x.reason)
            : "";
const verifyNote = (x) => {
  const r = steps?.find((y) => y.type === "redeem" && y.outcome === "pass");
  const d = r && x.ts - r.ts;
  return d > 0
    ? `By your server, ${latency(d)} after the solve`
    : "By your server";
};
const stepTime = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

const e = $derived(res?.event);
const steps = $derived.by(() => {
  if (!solve) {
    if (!e) return null;
    if (issued(e)) return [e];
    const c = e.type === "redeem" ? res.related.challenge : null;
    const all = [...(c ? [c] : []), e, ...res.related.chain].toSorted(
      (a, b) => ORDER[a.type] - ORDER[b.type] || a.ts - b.ts,
    );
    return all.length > 1 ? all : null;
  }
  const c = res?.related.challenge;
  return c && !solve.events.some((x) => x.type === "challenge")
    ? [c, ...solve.events]
    : solve.events;
});
const account = $derived(
  accountsOn(siteKey)
    ? (e?.account ?? steps?.find((x) => x.account)?.account ?? null)
    : null,
);

$effect(() => {
  if (account) wantLabels(app.key.siteKey, [account]);
});

const took = $derived(steps?.length > 1 ? steps.at(-1).ts - steps[0].ts : 0);
const gap = $derived.by(() => {
  if (!steps) return null;
  const redeem = steps.find((x) => x.type === "redeem");
  if (!redeem)
    return timedOut
      ? ["Not solved", "The challenge expired after 15 minutes"]
      : ["Not solved yet", "The challenge is still waiting for a solution"];
  if (redeem.outcome === "pass" && !steps.some((x) => x.type === "siteverify"))
    return ["Not verified", "Your server never checked this token"];
  return null;
});
const decision = $derived(
  solve
    ? (DECISIONS[
        solve.decision === "fail"
          ? failKind(solve.events.find((x) => x.outcome === "fail") ?? {})
          : solve.decision
      ] ?? DECISIONS.pass)
    : timedOut
      ? DECISIONS.timeout
      : e
        ? decisionOf(e)
        : null,
);
const kind = $derived(e ? kindOf(e) : null);
const ipGroups = $derived.by(() => {
  if (!res) return [];
  const own = new Set((steps ?? []).map((x) => x.id));
  return groupSolves(res.related.ip.filter((x) => !own.has(x.id)));
});
const ipSolves = $derived(ipGroups.slice(0, 12));
const DAY = 86_400_000;
const rel = (t) => {
  const m = Math.round(Math.abs(t - e.ts) / 60_000);
  if (!m) return "Same minute";
  const n = m >= 60 ? `${Math.round(m / 60)}h` : `${m}m`;
  return `${n} ${t < e.ts ? "before" : "after"}`;
};
const shortFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const span = $derived.by(() => {
  if (!e) return null;
  const from = Math.min(e.ts - DAY, ...ipGroups.map((g) => g.ts));
  const to = Math.max(Math.min(e.ts + DAY, Date.now()), e.ts + 1);
  const hours = Math.round((to - from) / 3_600_000);
  return {
    from: rel(from),
    to: to >= Date.now() - 60_000 ? "Now" : rel(to),
    at: ((e.ts - from) / (to - from)) * 100,
    label: `${hours} hours`,
    start: from,
    end: to,
  };
});
const pos = (t) =>
  Math.min(
    100,
    Math.max(0, ((t - span.start) / (span.end - span.start)) * 100),
  );
const groupDecision = (g) =>
  g.timedOut
    ? DECISIONS.timeout
    : g.events.length > 1
      ? (DECISIONS[
          g.decision === "fail"
            ? failKind(g.events.find((y) => y.outcome === "fail") ?? {})
            : g.decision
        ] ?? DECISIONS.pass)
      : decisionOf(g.main);
const DOTS = {
  Allowed: "bg-success",
  Issued: "bg-info",
  Flagged: "bg-warning",
  Failed: "bg-muted-foreground",
  Blocked: "bg-destructive",
  "Rate limited": "bg-violet",
  "Not solved": "bg-faint-foreground",
};
const PROTOCOLS = { hashwx: "HashWX", "sha256-pow": "SHA-256" };
const facts = (x) =>
  [
    ["Time", fullFmt.format(new Date(x.ts))],
    ["Website", x.origin],
    ["Path", x.path],
    ["Reason", x.reason && reasonLabel(x.reason)],
    ["Solve time", x.solve_ms != null && `${(x.solve_ms / 1000).toFixed(2)}s`],
    ["Protocol", x.protocol && (PROTOCOLS[x.protocol] ?? x.protocol)],
    [
      "Verdict",
      x.verdict &&
        (x.verdict === "ok"
          ? "OK"
          : `${x.verdict.charAt(0).toUpperCase()}${x.verdict.slice(1)}`),
    ],
    ["Risk", x.score != null && `${Math.round(x.score * 100)} of 100`],
    [
      "Signals",
      x.flags?.length && x.flags.map((f) => signalInfo(f).text).join(", "),
    ],
    ["Rule", x.rule],
    ["IP", x.ip !== e?.ip && x.ip],
    ["Browser", x.ua !== e?.ua && [x.browser, x.os].filter(Boolean).join(", ")],
    ["Token", x.token_id],
    ["Event ID", x.id],
  ].filter(([, v]) => v);
const metricValues = $derived(
  (e?.flags ?? [])
    .filter((f) => f.startsWith("metric:"))
    .map((f) => {
      const [metric, value] = f.slice(7).split("=");
      return { id: f, metric, value: Number(value) };
    }),
);
let metricsFor = null;
$effect(() => {
  if (!metricValues.length || metricsFor === siteKey) return;
  metricsFor = siteKey;
  loadCatalog().then(() => loadMetricFields(siteKey));
});
const signals = $derived(
  (e?.flags ?? [])
    .filter(
      (f) =>
        !(e.rule && f.startsWith("rule:")) &&
        !(e.agent && f.startsWith("agent:")) &&
        !f.startsWith("metric:"),
    )
    .map((f) => {
      const w = catalog.risk.weights[f];
      return {
        ...signalInfo(f),
        id: f,
        w: w == null ? null : Math.round(w * 100),
      };
    })
    .toSorted((a, b) => (b.w ?? -1) - (a.w ?? -1)),
);
const IMPACT = [
  ["High impact", (s) => s.strength === "strong" || s.w >= 40],
  ["Medium impact", (s) => s.w >= 15],
  ["Low impact", () => true],
];
const impact = $derived.by(() => {
  const left = new Set(signals);
  return IMPACT.map(([label, test]) => {
    const list = [...left].filter(test);
    for (const x of list) left.delete(x);
    return [label, list];
  }).filter(([, list]) => list.length);
});
const scores = $derived(
  e
    ? [
        [
          "Bot",
          "How likely this came from automation",
          e.score == null ? null : Math.round(e.score * 100),
        ],
        [
          "Takeover",
          "How likely this is someone taking over the account",
          e.risk_ato,
        ],
        [
          "Abuse",
          "How likely this is fake or abusive account use",
          e.risk_abuse,
        ],
      ].filter(([, , v]) => v != null)
    : [],
);

const BEHAVIOR_ICONS = {
  "Click source": "pointer",
  "Pointer path": "route",
  "Click placement": "target",
  "Reaction time": "bolt",
  "Press length": "clock",
  "Typing rhythm": "keyboard",
  Visibility: "eye",
  Scrolling: "arrows-vertical",
  Touch: "hand-click",
  Trace: "activity",
};

const BEHAVIOR = [
  ["Click source", "Trusted", [["bh_untrusted_activation", "Script"]]],
  [
    "Pointer path",
    "Not flagged",
    [
      ["bh_linear_path", "Straight line"],
      ["bh_polynomial_path", "Sampled curve"],
      ["bh_warp_click", "Jumped"],
    ],
  ],
  ["Click placement", "Not flagged", [["bh_center_hit", "Exact center"]]],
  [
    "Reaction time",
    "Not flagged",
    [
      ["bh_too_fast", "Under 120 ms"],
      ["bh_idle_then_act", "Idle, then a jump"],
    ],
  ],
  [
    "Press length",
    "Not flagged",
    [
      ["bh_instant_press", "Under 8 ms"],
      ["bh_instant_key", "Under 8 ms"],
    ],
  ],
  [
    "Typing rhythm",
    "Not flagged",
    [
      ["bh_uniform_typing", "Machine-regular"],
      ["bh_superhuman_typing", "Superhuman"],
    ],
  ],
  [
    "Visibility",
    "On screen",
    [
      ["bh_hidden_activation", "Tab hidden"],
      ["bh_activation_unseen", "Never on screen"],
    ],
  ],
  [
    "Scrolling",
    "Not flagged",
    [["bh_unexplained_scroll", "No input behind it"]],
  ],
  ["Touch", "Not flagged", [["bh_touch_geometry", "Synthetic"]]],
  [
    "Trace",
    "Fresh",
    [
      ["bh_replayed", "Replayed"],
      ["bh_malformed", "Malformed"],
      ["bh_missing", "Missing"],
      ["bh_screen_coords_leak", "Automation path"],
    ],
  ],
];
const behavior = $derived.by(() => {
  if (!e || e.type !== "redeem") return null;
  const flags = new Set(e.flags ?? []);
  const ran =
    [...flags].some((f) => f.startsWith("bh_")) ||
    ["report", "block"].includes(app.key?.config?.behavior);
  if (!ran) return null;
  return BEHAVIOR.map(([label, ok, fails]) => {
    const hit = fails.find(([f]) => flags.has(f));
    return { label, verdict: hit ? hit[1] : ok, bad: !!hit, id: hit?.[0] };
  });
});

const RELAYS = {
  tor: "Tor",
  vpn: "VPN",
  proxy: "Proxy",
  datacenter: "Data center",
};
const kinds = $derived(res?.ipKinds ?? []);
const relay = $derived(kinds.map((k) => RELAYS[k]).filter(Boolean));
const clockOff = $derived(
  !!e?.flags?.some(
    (f) => f === "timezone_country_mismatch" || f === "timezone_area_mismatch",
  ),
);
const place = $derived(
  e
    ? [e.city, countryName(e.country) || e.country].filter(Boolean).join(", ")
    : "",
);

const similar = $derived(
  e
    ? [
        e.ip && ["ip", e.ip, "From this IP"],
        e.fp && ["fp", e.fp, "From this visitor"],
        e.reason && ["reason", e.reason, "With this reason"],
        e.asn_org && ["asn_org", e.asn_org, "From this network"],
        e.country && [
          "country",
          e.country,
          `From ${filterValueLabel("country", e.country)}`,
        ],
        e.agent && ["agent", e.agent, `From ${agentName(e.agent)}`],
        e.browser && ["browser", e.browser, `From ${e.browser}`],
      ].filter(Boolean)
    : [],
);

const asnKey = (v) => `asn:${String(v).replace(/^AS/i, "")}`;
const blocked = $derived(!!e?.ip && !!blockedIps?.has(`ip:${e.ip}`));
const netBlocked = $derived(!!e?.asn && !!blockedIps?.has(asnKey(e.asn)));
const DURATIONS = { 3600: "for an hour", 86400: "for a day" };

const setBlocked = (k, on) => {
  const next = new Set(blockedIps);
  if (on) next.add(k);
  else next.delete(k);
  blockedIps = next;
};

function toggleBlock(type = "ip", duration = 0) {
  const value = type === "asn" ? String(e.asn) : e.ip;
  const k = type === "asn" ? asnKey(value) : `ip:${value}`;
  const name = type === "asn" ? e.asn_org || `AS${value}` : value;
  const on = !blockedIps?.has(k);
  setBlocked(k, on);
  undoable({
    message: on
      ? `Blocked ${name} ${DURATIONS[duration] ?? "on this key"}`
      : `Unblocked ${name}`,
    commit: async () => {
      const r = await api(
        "POST",
        `/keys/${siteKey}/${on ? "block-ip" : "unblock-ip"}`,
        { type, value, ...(on && duration ? { duration } : {}) },
      );
      return r?.success
        ? null
        : r?.error ||
            `Couldn't ${on ? "block" : "unblock"} this ${type === "asn" ? "network" : "IP"}`;
    },
    undo: () => setBlocked(k, !on),
  });
}

const openList = () => {
  listCandidates = [
    { kind: "ip", value: e.ip },
    ...(e.fp ? [{ kind: "visitor", value: e.fp }] : []),
    ...(e.asn ? [{ kind: "asn", value: String(e.asn), label: e.asn_org }] : []),
  ];
};

const shortcut = (ev) => {
  if (
    !open ||
    !e?.ip ||
    listCandidates ||
    ev.defaultPrevented ||
    ev.metaKey ||
    ev.ctrlKey ||
    ev.altKey ||
    ev.isComposing ||
    ev.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=alertdialog][data-state=open], [role=menu][data-state=open]",
    )
  )
    return;
  const k = ev.key.toLowerCase();
  if (k === "b") {
    ev.preventDefault();
    toggleBlock("ip");
  } else if (k === "a") {
    ev.preventDefault();
    openList();
  }
};
</script>

{#snippet row(label, value, filter, center = false)}
  <div class="ed-row grid grid-cols-[6.5rem_minmax(0,1fr)] {center ? 'items-center' : 'items-baseline'} gap-3 py-1.5 sm:grid-cols-[7.5rem_minmax(0,1fr)]">
    <dt class="text-xs text-muted-foreground">{label}</dt>
    <dd class="min-w-0 text-sm break-words tabular-nums">
      {#if filter}
        <span class="flex items-baseline gap-2">
          <span class="min-w-0 flex-1">{@render value()}</span>
          <button
            type="button"
            class="shrink-0 cursor-pointer rounded-sm text-xs text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
            aria-label="Filter by this {label.toLowerCase()}"
            title="Show only events with this {label.toLowerCase()}"
            onclick={() => onfilter(filter)}
          >Filter</button>
        </span>
      {:else}
        {@render value()}
      {/if}
    </dd>
  </div>
{/snippet}

{#snippet section(title)}
  <h3 class="pb-1.5 text-sm font-semibold">{title}</h3>
{/snippet}

{#snippet mini(list, around)}
  <ul class="-mx-2 flex flex-col">
    {#each list as g (g.id)}
      {@const x = g.main}
      {@const many = g.events.length > 1}
      {@const d = groupDecision(g)}
      {@const quiet = d[0] === "Issued" || d[0] === "Allowed"}
      {@const origin = g.client.origin ? `on ${g.client.origin}` : ""}
      {@const note = many && x.type === "redeem" && x.outcome === "pass" && x.solve_ms ? `in ${latency(x.solve_ms)} ${origin}` : x.type === "challenge" || many ? origin : x.type === "siteverify" && x.outcome === "pass" ? "by your server" : stepNote(x)}
      <li>
        <button
          type="button"
          class="trail flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
          onclick={() => onopen(x.id, g)}
        >
          <span class="min-w-0 flex-1 truncate">
            {g.timedOut ? "Challenge expired" : many ? g.title : kindOf(x)[0]}
            {#if note}<span class="ms-1 text-muted-foreground">{note}</span>{/if}
          </span>
          {#if !quiet}<span class="shrink-0 text-xs font-medium {d[1]}">{d[0]}</span>{/if}
          <span class="{around ? 'w-20' : 'w-14'} shrink-0 text-right text-xs text-muted-foreground tabular-nums">{around ? rel(g.ts) : ago(g.ts)}</span>
        </button>
      </li>
    {/each}
  </ul>
{/snippet}

<svelte:window onkeydown={shortcut} />

<Drawer
  bind:open
  docked
  title={!solve && !timedOut && e && issued(e) ? kind[0] : decision ? decision[0] : "Event"}
  titleClass={!solve && !timedOut && e && issued(e) ? "" : decision ? decision[1] : ""}
  description={e ? (solve || issued(e) ? shortFmt.format(new Date(e.ts)) : `${(e.rule && ruleName(e.rule)) || kind[0]}, ${shortFmt.format(new Date(e.ts)).replaceAll(" ", "\u00a0")}`) : "Loading the event"}
>
  {#snippet actions()}
    {#if onstep}
      {#each [[-1, "up", "Previous event", "K"], [1, "down", "Next event", "J"]] as [d, icon, label, key] (d)}
        <Button variant="ghost" size="sm" icon aria-label={label} aria-keyshortcuts={key} title="{label}, {key}" onclick={() => onstep(d)}>
          <Icon name={icon} size={16} />
        </Button>
      {/each}
    {/if}
  {/snippet}
  {#snippet lead()}
    {#if decision?.[2]}
      <span class="flex size-8 shrink-0 items-center justify-center rounded-lg transition-[background-color,color] duration-200 {decision[3]}" aria-hidden="true">
        {#key decision[2]}
          <span class="ed-swap flex"><Icon name={decision[2]} size={15} stroke={2.25} /></span>
        {/key}
      </span>
    {/if}
  {/snippet}
  <div bind:this={top} class="flex flex-col text-sm">
    {#if missing}
      <p class="text-muted-foreground">This event is past its retention period and was deleted.</p>
    {:else}
      <Skeleton loading={!e} label="Loading the event">
        {#if e}
          {@const v = res.related.visitor}
          {@const flags = e.flags ?? []}
          {@const line = Math.round((app.key?.config?.behaviorThreshold ?? catalog.risk.threshold) * 100)}
          <div class="flex flex-col">
            {#if timedOut}
              <p class="pb-3 text-pretty">Nothing solved this challenge within 15 minutes, so it expired.</p>
            {:else if !solve && !issued(e) && e.outcome === "pass"}
              <p class="pb-3 text-pretty">{eventSentence(e)}</p>
            {/if}
            <div class="-mt-1 flex flex-wrap items-center gap-2 pb-4">
              {#if e.ip}
                <div class="flex">
                  <Tip side="bottom">
                    {#snippet content()}<span class="flex items-center gap-2">{blocked ? "Unblock" : "Block"} this IP <Kbd>B</Kbd></span>{/snippet}
                    {#snippet children(props)}
                      <Button {...props} size="sm" class="rounded-e-none {blocked ? '' : 'text-destructive'}" aria-pressed={blocked} onclick={() => toggleBlock("ip")}>
                        {#key blocked}
                          <span class="ed-swap flex"><Icon name={blocked ? "check" : "ban"} size={14} class={blocked ? "text-success-ink" : ""} /></span>
                        {/key}
                        {blocked ? "Blocked" : "Block this IP"}
                      </Button>
                    {/snippet}
                  </Tip>
                  <Menu width="w-64" align="start">
                    {#snippet trigger(props)}
                      <Button {...props} size="sm" icon class="-ms-px rounded-s-none" aria-label="More ways to block">
                        <Icon name="down" size={14} class="text-muted-foreground" />
                      </Button>
                    {/snippet}
                    {#if !blocked}
                      <MenuItem icon="clock" onselect={() => toggleBlock("ip", 3600)}>Block this IP for an hour</MenuItem>
                      <MenuItem icon="clock" onselect={() => toggleBlock("ip", 86400)}>Block this IP for a day</MenuItem>
                    {/if}
                    {#if e.asn}
                      {#if !blocked}<MenuSeparator />{/if}
                      <MenuItem icon={netBlocked ? "check" : "ban"} danger={!netBlocked} onselect={() => toggleBlock("asn")}>
                        <span class="block truncate">{netBlocked ? "Unblock" : "Block"} {e.asn_org || "this network"}</span>
                        <span class="block text-xs text-muted-foreground">AS{e.asn}, every IP on it</span>
                      </MenuItem>
                    {/if}
                    {#if blocked && !e.asn}
                      <MenuItem icon="check" onselect={() => toggleBlock("ip")}>Unblock this IP</MenuItem>
                    {/if}
                  </Menu>
                </div>
                <Tip side="bottom">
                  {#snippet content()}<span class="flex items-center gap-2">Add to a list <Kbd>A</Kbd></span>{/snippet}
                  {#snippet children(props)}
                    <Button {...props} size="sm" onclick={openList}>
                      <Icon name="list" size={14} />
                      Add to list
                    </Button>
                  {/snippet}
                </Tip>
              {/if}
              {#if similar.length}
                <Menu width="w-60" align="start">
                  {#snippet trigger(props)}
                    <Button size="sm" {...props}>
                      Similar events
                      <Icon name="down" size={14} class="text-muted-foreground" />
                    </Button>
                  {/snippet}
                  {#each similar as [field, value, label] (field)}
                    <MenuItem onselect={() => onfilter(`${field}:${value}`)}>{label}</MenuItem>
                  {/each}
                </Menu>
              {/if}
            </div>


              {#if scores.length}
                {@const weighted = signals.filter((s) => s.w != null)}
                {@const capped = e.score != null && weighted.length > 0 && weighted.every((s) => s.strength !== "strong") && Math.round(e.score * 100) === Math.round(catalog.risk.weakCap * 100)}
                <section class="-mx-5 flex flex-col gap-3 border-t border-border px-5 py-4" aria-label="Scores">
                  <dl class="flex flex-wrap gap-x-8 gap-y-3">
                    {#each scores as [label, about, value] (label)}
                      {@const lvl = riskLevel(value)}
                      <div class="flex items-center gap-3" title={about}>
                        <ScoreRing {value} label={label === "Bot" ? "Bot score" : `${label} risk`} size="md" />
                        <div class="flex min-w-0 flex-col">
                          <dt class="text-sm font-medium">{label === "Bot" ? "Bot score" : `${label} risk`}</dt>
                          <dd class="text-xs">
                            <span class={lvl[2]}>{lvl[1]}</span>{#if label === "Bot"}<span class="text-muted-foreground">, blocks at {line}</span>{/if}
                          </dd>
                        </div>
                      </div>
                    {/each}
                  </dl>
                  {#if capped}
                    <p class="text-xs text-pretty text-muted-foreground">Only weak signals fired, so the bot score stops at {Math.round(e.score * 100)}.</p>
                  {/if}
                </section>
              {/if}

              {#if e.agent}
                <section class="-mx-5 flex items-start gap-3.5 border-t border-border px-5 py-4" aria-label="AI agent">
                  <span class="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted"><AgentIcon id={e.agent} size={26} /></span>
                  <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="flex items-center gap-2 text-base font-semibold">{agentName(e.agent)}{#if e.agent_verified}<Icon name="check" size={14} class="text-info" />{/if}</span>
                    <span class="text-xs text-muted-foreground">{e.agent_confidence ? `${e.agent_confidence.charAt(0).toUpperCase()}${e.agent_confidence.slice(1)} confidence` : "AI agent"}{e.agent_verified ? ", signature verified" : ""}</span>
                  </div>
                  <Button size="sm" variant="ghost" onclick={() => onfilter(`agent:${e.agent}`)}>Show its events</Button>
                </section>
              {/if}

              {#each impact as [label, list] (label)}
                {@const shared = list.length > 1 && list.every((x) => (x.group ?? "Signal") === (list[0].group ?? "Signal")) ? (list[0].group ?? "Signal") : null}
                <section class="-mx-5 flex flex-col border-t border-border px-5 py-4" aria-label={label}>
                  <h3 class="flex items-center gap-2 pb-1.5 text-sm font-semibold">
                    <span class="size-2 rounded-full {label === 'High impact' ? 'bg-destructive' : label === 'Medium impact' ? 'bg-warning' : 'bg-muted-foreground'}" aria-hidden="true"></span>
                    {label}
                    <span class="font-normal text-muted-foreground tabular-nums">{list.length}</span>
                    {#if shared}<span class="ms-auto truncate text-xs font-normal text-muted-foreground">{shared}</span>{/if}
                  </h3>
                  <ul class="-mx-2 flex flex-col">
                    {#each list as s, i (s.id)}
                      <li class="ed-step" style="--i: {i}">
                        <button
                          type="button"
                          class="trail flex w-full cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
                          title="Show events with this signal"
                          onclick={() => onfilter(`flag:${s.id}`)}
                        >
                          <span class="flex min-w-0 flex-1 flex-col">
                            <span class="text-pretty">{s.text}</span>
                            {#if !shared}<span class="text-xs text-muted-foreground">{s.group ?? "Signal"}</span>{/if}
                          </span>
                          {#if s.w != null}
                            <span class="flex h-lh shrink-0 items-center text-xs whitespace-nowrap text-muted-foreground tabular-nums">Weight {s.w}</span>
                          {/if}
                        </button>
                      </li>
                    {/each}
                  </ul>
                </section>
              {/each}

              {#if behavior}
                <section class="-mx-5 flex flex-col px-5 pt-1 pb-4" aria-labelledby="ed-behavior">
                  <h3 id="ed-behavior" class="pb-2.5 text-sm font-semibold">Interaction</h3>
                  <dl class="grid overflow-hidden rounded-lg border border-border sm:grid-cols-2">
                    {#each behavior as b (b.label)}
                      <div class="flex items-center justify-between gap-3 border-border px-3 py-2 not-last:border-b sm:nth-last-2:odd:border-b-0 sm:odd:border-e">
                        <dt class="flex items-center gap-2 text-xs text-muted-foreground"><Icon name={BEHAVIOR_ICONS[b.label] ?? "activity"} size={14} class="shrink-0" />{b.label}</dt>
                        <dd class="flex items-center gap-1.5 text-xs font-medium {b.bad ? 'text-destructive' : b.verdict === 'Not flagged' ? 'font-normal text-muted-foreground' : 'text-foreground'}">
                          {b.verdict}
                          {#if b.bad}<Icon name="alert" size={12} />{/if}
                        </dd>
                      </div>
                    {/each}
                  </dl>
                </section>
              {/if}

            {#if steps}
              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                <div class="flex items-baseline justify-between gap-3 pb-1.5">
                  <h3 class="text-sm font-semibold">{steps.some((x) => x.type === "redeem" && x.outcome === "pass") ? "This solve" : steps.some((x) => x.type !== "challenge") ? "This attempt" : "This challenge"}</h3>
                  {#if took > 0}<span class="text-xs text-muted-foreground tabular-nums">{latency(took)} start to finish</span>{/if}
                </div>
                <ol class="-mx-2 flex flex-col">
                  {#each steps as x, i (x.id)}
                    {@const mark = stepMark(x)}
                    {@const shown = openSteps.has(x.id)}
                    <li class="ed-step relative" style="--i: {i}">
                      {#if i < steps.length - 1}
                        <span class="absolute top-7 bottom-[-0.375rem] left-[1.0625rem] w-px bg-border" aria-hidden="true"></span>
                      {:else if gap}
                        <span class="absolute top-7 bottom-[-0.375rem] left-[1.0625rem] border-s border-dashed border-border" aria-hidden="true"></span>
                      {/if}
                      <button
                        type="button"
                        class="trail flex w-full cursor-pointer items-start gap-3 rounded-md px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
                        aria-expanded={shown}
                        aria-controls="step-{x.id}"
                        onclick={() => {
                          const next = new Set(openSteps);
                          if (shown) next.delete(x.id);
                          else next.add(x.id);
                          openSteps = next;
                        }}
                      >
                        <span class="flex h-lh items-center">
                          <span class="flex size-[18px] items-center justify-center rounded-full {mark[1]}" aria-hidden="true">
                            <Icon name={mark[0]} size={11} stroke={2.5} />
                          </span>
                        </span>
                        <span class="flex min-w-0 flex-1 flex-col">
                          <span class={!solve && x.id === e.id && steps.length > 1 ? "font-medium" : ""}>{kindOf(x)[0]}{#if !solve && x.id === e.id && steps.length > 1}<span class="sr-only">, this event</span>{/if}</span>
                          {#if stepNote(x)}<span class="text-xs text-pretty break-words text-muted-foreground">{stepNote(x)}</span>{/if}
                        </span>
                        <span class="flex h-lh items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                          {stepTime.format(new Date(x.ts))}
                          <Icon name="down" size={14} class="transition-[rotate] duration-150 motion-reduce:transition-none {shown ? 'rotate-180' : ''}" />
                        </span>
                      </button>
                      {#if shown}
                        <dl id="step-{x.id}" class="ed-facts mb-1 ms-[2.375rem] me-2 flex flex-col rounded-lg bg-muted/60 px-3 py-1.5">
                          {#each facts(x) as [label, value] (label)}
                            <div class="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-3 py-1">
                              <dt class="text-xs text-muted-foreground">{label}</dt>
                              <dd class="min-w-0 text-xs break-words tabular-nums {label === 'Token' || label === 'Event ID' || label === 'IP' ? 'font-mono' : ''}">{value}</dd>
                            </div>
                          {/each}
                        </dl>
                      {/if}
                    </li>
                  {/each}
                  {#if gap}
                    <li class="ed-step flex items-start gap-3 px-2 py-1.5 text-muted-foreground" style="--i: {steps.length}">
                      <span class="flex h-lh items-center">
                        <span class="relative flex size-[18px] items-center justify-center rounded-full border border-dashed border-faint-foreground" aria-hidden="true">
                          <span class="h-2.5 w-px rotate-45 rounded-full bg-faint-foreground"></span>
                        </span>
                      </span>
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span>{gap[0]}</span>
                        <span class="truncate text-xs">{gap[1]}</span>
                      </span>
                    </li>
                  {/if}
                </ol>
              </section>
            {/if}


              {#if e.ip}
                {@const hasMap = e.lat != null && e.lon != null}
                <section class="@container -mx-5 flex flex-col border-t border-border px-5 py-4" aria-labelledby="ed-ip">
                  <h3 id="ed-ip" class="pb-2 text-sm font-semibold">IP</h3>
                  <div class="grid gap-4 {hasMap && mapFailed !== e.id ? '@[30rem]:grid-cols-[minmax(0,1fr)_11rem]' : ''}">
                    <div class="flex min-w-0 flex-col gap-3">
                    <dl class="flex min-w-0 flex-col">
                      {#snippet fact(label, value)}
                        <div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 py-1.5">
                          <dt class="text-muted-foreground">{label}</dt>
                          <dd class="flex min-w-0 items-center gap-2">{@render value()}</dd>
                        </div>
                      {/snippet}
                      {#snippet address()}
                        <span class="truncate font-mono text-xs">{e.ip}</span>
                        {#if blocked}<span class="ed-swap shrink-0 rounded-sm bg-destructive/12 px-1.5 text-xs leading-5 font-medium text-destructive">Blocked</span>{/if}
                        <CopyButton text={e.ip} label="Copy IP" size="icon-xs" class="ed-copy -my-1 text-muted-foreground" />
                      {/snippet}
                      {@render fact("Address", address)}
                      {#snippet network()}
                        {#if e.asn_org}
                          {#if e.asn}<span class="flex shrink-0"><AsnIcon asn={e.asn} size={16} /></span>{/if}
                          <button type="button" class="ev-filter min-w-0 cursor-pointer truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Show events from {e.asn_org}" onclick={() => onfilter(`asn_org:${e.asn_org}`)}>{e.asn_org}</button>
                          {#if e.asn}<span class="shrink-0 text-faint-foreground tabular-nums">AS{e.asn}</span>{/if}
                        {:else}<span class="text-muted-foreground">Unknown</span>{/if}
                      {/snippet}
                      {#if e.asn_org}{@render fact("Network", network)}{/if}
                      {#snippet location()}
                        {#if e.country}
                          {#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-3.5 w-[18px] shrink-0 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="18" height="14" />{/if}
                          <button type="button" class="ev-filter min-w-0 cursor-pointer truncate rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" title="Show events from {countryName(e.country)}" onclick={() => onfilter(`country:${e.country}`)}>{place}</button>
                          {#if relay.length}
                            <Tip side="top">
                              {#snippet content()}<span class="block max-w-56 text-pretty">The IP belongs to a {relay.join(" or ").toLowerCase()} network, so the visitor is likely somewhere else.</span>{/snippet}
                              {#snippet children(props)}
                                <button {...props} type="button" class="flex shrink-0 cursor-default rounded-sm text-warning-ink outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="The IP belongs to a {relay.join(' or ').toLowerCase()} network, so the visitor is likely somewhere else."><Icon name="alert" size={14} /></button>
                              {/snippet}
                            </Tip>
                          {/if}
                        {:else}<span class="text-muted-foreground">Unknown</span>{/if}
                      {/snippet}
                      {#if e.country}{@render fact("Location", location)}{/if}
                    </dl>
                    <ul class="grid grid-cols-2 overflow-hidden rounded-lg border border-border" aria-label="IP checks">
                      {#each [...Object.entries(RELAYS).map(([k, label]) => [k, { tor: "lock", vpn: "shield", proxy: "server", datacenter: "database" }[k], kinds.includes(k), `${label} detected`, `No ${k === "vpn" || k === "tor" ? label : label.toLowerCase()}`]), ["clock", "clock", clockOff, "Clock is off", "Clock matches"]] as [k, icon, hit, yes, no] (k)}
                        <li class="flex min-w-0 items-center gap-2 border-border px-3 py-1.5 text-xs not-last:border-b odd:not-last:border-e last:odd:col-span-2 {hit ? 'font-medium text-warning-ink' : 'text-muted-foreground'}">
                          <Icon name={icon} size={14} class="shrink-0" />
                          <span class="min-w-0 flex-1 text-pretty">{hit ? yes : no}</span>
                          {#if !hit}<Icon name="check" size={13} class="shrink-0 text-success-ink" />{/if}
                        </li>
                      {/each}
                    </ul>
                    </div>
                    {#if hasMap}
                      {@const mapGone = mapFailed === e.id}
                      <figure class="flex flex-col overflow-hidden rounded-lg border border-border {mapGone ? '' : 'min-h-40'}">
                        {#if !mapGone}
                          <div class="relative flex-1 bg-foreground/[0.03]">
                            {#await ipMap then { default: IpMap }}
                              <div class="absolute inset-0"><IpMap lat={e.lat} lon={e.lon} label={e.city || countryName(e.country)} onfail={() => (mapFailed = e.id)} /></div>
                            {/await}
                          </div>
                        {/if}
                        <figcaption class="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs {mapGone ? '' : 'border-t border-border'}">
                          <span class="tabular-nums">{Math.abs(e.lat).toFixed(2)} {e.lat >= 0 ? "N" : "S"}, {Math.abs(e.lon).toFixed(2)} {e.lon >= 0 ? "E" : "W"}</span>
                          <a class="flex items-center text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" href="https://www.openstreetmap.org/?mlat={e.lat}&mlon={e.lon}#map=10/{e.lat}/{e.lon}" target="_blank" rel="noreferrer" aria-label="Open in OpenStreetMap" title="Open in OpenStreetMap"><Icon name="external" size={13} /></a>
                        </figcaption>
                      </figure>
                    {/if}
                  </div>
                </section>
              {/if}



              {#if (ctx && (ctx.ip || ctx.visitor || ctx.network)) || (v && v.solved + v.failed + v.blocked + v.limited > 1) || ipGroups.length}
                <History ctx={ctx ?? {}} {siteKey} day={v && v.solved + v.failed + v.blocked + v.limited > 1 ? { ...v, total: v.solved + v.failed + v.blocked + v.limited } : null}>
                {#if ipGroups.length}
                  <h4 class="pb-1 text-xs text-muted-foreground pt-2">This IP over {span.label}</h4>
                  <div class="relative mt-1 h-10" role="group" aria-label="Events from this IP over {span.label}">
                    <span class="absolute inset-x-0 top-4 h-px bg-border" aria-hidden="true"></span>
                    <span class="absolute top-1.5 h-5 w-0.5 -translate-x-1/2 rounded-full bg-foreground" style="left: {span.at}%" aria-hidden="true"></span>
                    {#each ipGroups as g, i (g.id)}
                      {@const d = groupDecision(g)}
                      <Tip side="top">
                        {#snippet content()}<span class="tabular-nums">{g.timedOut ? "Challenge expired" : g.events.length > 1 ? g.title : kindOf(g.main)[0]}, {d[0].toLowerCase()}, {ago(g.ts)}</span>{/snippet}
                        {#snippet children(props)}
                          <button
                            {...props}
                            type="button"
                            class="ed-dot absolute top-4 flex size-5 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            style="left: {pos(g.ts)}%; --i: {i}"
                            aria-label="{d[0]}, {ago(g.ts)}"
                            onclick={() => onopen(g.main.id, g)}
                          >
                            <span class="size-2 rounded-full ring-2 ring-popover {DOTS[d[0]] ?? 'bg-muted-foreground'}"></span>
                          </button>
                        {/snippet}
                      </Tip>
                    {/each}
                    <span class="absolute bottom-0 left-0 text-[11px] text-muted-foreground tabular-nums" aria-hidden="true">{span.from}</span>
                    <span class="absolute bottom-0 text-[11px] whitespace-nowrap text-muted-foreground {span.at > 82 ? '-translate-x-full' : span.at < 18 ? '' : '-translate-x-1/2'}" style="left: {span.at}%" aria-hidden="true">This event</span>
                    <span class="absolute right-0 bottom-0 text-[11px] text-muted-foreground tabular-nums {span.at > 82 ? 'hidden' : ''}" aria-hidden="true">{span.to}</span>
                  </div>
                  <h4 class="pt-4 pb-1 text-xs text-muted-foreground">Other events from this IP</h4>
                  {@render mini(ipSolves, true)}
                {/if}
                </History>
              {/if}
            {#if res.related.chain.length && !steps}
              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                {@render section("Same token")}
                {@render mini(res.related.chain.map((x) => ({ id: x.id, ts: x.ts, main: x, client: x, events: [x] })))}
              </section>
            {/if}

              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                {@render section("Device")}
                <dl class="flex flex-col">
                  {#if e.browser || e.os || e.platform}
                    {#snippet client()}
                      <span class="flex items-center gap-2">
                        {#if LOGOS[BROWSER_LOGOS[e.browser]]}<svg class="shrink-0 text-muted-foreground" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={LOGOS[BROWSER_LOGOS[e.browser]]} /></svg>{/if}
                        {#if LOGOS[OS_LOGOS[e.os]]}<svg class="shrink-0 text-muted-foreground" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={LOGOS[OS_LOGOS[e.os]]} /></svg>{/if}
                        <span class="min-w-0">{[e.browser, e.os, e.platform].filter(Boolean).join(", ")}</span>
                      </span>
                    {/snippet}
                    {@render row("Browser", client, e.browser && `browser:${e.browser}`)}
                  {/if}
                  {#if e.lang}
                    {#snippet lang()}{filterValueLabel("lang", e.lang)}{/snippet}
                    {@render row("Language", lang, `lang:${e.lang}`)}
                  {/if}
                  {#if e.tz}
                    {#snippet zone()}
                      {e.tz.replaceAll("_", " ")}<span class="text-muted-foreground tabular-nums">, {new Intl.DateTimeFormat(undefined, { timeZone: e.tz, hour: "numeric", minute: "2-digit" }).format(e.ts)} there</span>
                    {/snippet}
                    {@render row("Timezone", zone)}
                  {/if}
                  {#if e.ua}
                    {#snippet ua()}<span class="text-xs text-muted-foreground">{e.ua}</span>{/snippet}
                    {@render row("User agent", ua)}
                  {/if}
                  {#if e.fp}
                    {#snippet fp()}
                      <span class="flex items-center gap-2">
                        <Pawprint device={e} fp={e.fp} href={accountsOn(siteKey) ? pageHref(`/keys/${siteKey}/devices/${e.fp}`) : null} class="-my-1" />
                        <CopyButton text={e.fp} label="Copy pawprint" size="icon-xs" class="ed-copy -my-1 ms-auto text-muted-foreground" />
                      </span>
                    {/snippet}
                    {@render row("Pawprint", fp, null, true)}
                  {/if}
                  {#if e.origin}
                    {#snippet origin()}{e.origin}{/snippet}
                    {@render row("Website", origin, `origin:${e.origin}`)}
                  {/if}
                  {#if e.path}
                    {#snippet path()}<span class="break-all">{e.path}</span>{/snippet}
                    {@render row("Path", path, `path:${e.path}`)}
                  {/if}
                </dl>
              </section>
            <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
              {@render section("What happened")}
              <dl class="flex flex-col">
                {#snippet kindValue()}{kindOf(e)[0]}{/snippet}
                {@render row("Type", kindValue)}
                {#snippet when()}<span class="tabular-nums">{fullFmt.format(new Date(e.ts))}</span>{/snippet}
                {@render row("Time", when)}
                {#if account}
                  {#snippet accountValue()}
                    <span class="block truncate" title={account}>{accountLabels[account] ?? "Unknown user"}</span>
                    <button type="button" class="cursor-pointer text-xs text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={() => openAccount(account)}>Open account</button>
                  {/snippet}
                  {@render row("Account", accountValue, `account:${account}`)}
                {/if}
                {#if e.reason && e.reason !== "rate_limited" && e.reason !== `rule:${e.rule}`}
                  {#snippet reason()}{reasonLabel(e.reason)}{/snippet}
                  {@render row("Reason", reason, `reason:${e.reason}`)}
                {/if}
                {#if e.solve_ms != null}
                  {#snippet solve()}{(e.solve_ms / 1000).toFixed(2)}s{/snippet}
                  {@render row("Solve time", solve)}
                {/if}
                {#if e.verdict && e.verdict !== "ok" && !e.reason}
                  {#snippet verdict()}{e.verdict === "ok" ? "OK" : `${e.verdict.charAt(0).toUpperCase()}${e.verdict.slice(1)}`}{/snippet}
                  {@render row("Verdict", verdict)}
                {/if}
                {#if e.rule}
                  {#snippet rule()}{ruleName(e.rule) ?? e.rule}{/snippet}
                  {@render row("Rule", rule, `rule:${e.rule}`)}
                {/if}
                {#if metricValues.length}
                  {#snippet metrics()}
                    {#each metricValues as m (m.id)}
                      <span class="flex items-baseline justify-between gap-3">
                        <a href={pageHref(`/keys/${siteKey}/metrics`)} class="min-w-0 truncate rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline" title={catalog.fields[`metric:${m.metric}`]?.label ?? m.metric}>{catalog.fields[`metric:${m.metric}`]?.label ?? m.metric}</a>
                        <span class="shrink-0 font-medium tabular-nums">{m.value}</span>
                      </span>
                    {/each}
                  {/snippet}
                  {@render row(metricValues.length > 1 ? "Metrics" : "Metric", metrics)}
                {/if}
                {#if e.protocol}
                  {#snippet protocol()}{({ hashwx: "HashWX", "sha256-pow": "SHA-256" })[e.protocol] ?? e.protocol}{/snippet}
                  {@render row("Protocol", protocol)}
                {/if}
                {#if e.token_id}
                  {#snippet token()}
                    <span class="flex items-center gap-2">
                      <span class="min-w-0 truncate font-mono text-xs">{e.token_id}</span>
                      <CopyButton text={e.token_id} label="Copy token ID" size="icon-xs" class="ed-copy -my-1 ms-auto text-muted-foreground" />
                    </span>
                  {/snippet}
                  {@render row("Token", token)}
                {/if}
                {#snippet eventId()}
                  <span class="flex items-center gap-2">
                    <span class="min-w-0 truncate font-mono text-xs">{e.id}</span>
                    <CopyButton text={e.id} label="Copy event ID" size="icon-xs" class="ed-copy -my-1 ms-auto text-muted-foreground" />
                  </span>
                {/snippet}
                {@render row("Event ID", eventId)}
              </dl>
            </section>
            <details class="group -mx-5 -mb-5 flex flex-col border-t border-border px-5 py-3">
              <summary
                class="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
              >
                <Icon name="right" size={14} class="text-muted-foreground transition-[rotate] duration-150 group-open:rotate-90 motion-reduce:transition-none" />
                Raw event
              </summary>
              <CodeBlock class="mt-2 mb-2" code={JSON.stringify(e, null, 2)} language="json" lineNumbers={false} download={false} />
            </details>
          </div>
        {:else}
          <div class="flex flex-col">
            {#if timedOut || !solve}
              <p class="pb-3">Someone on Chrome in Germany solved a challenge.</p>
            {/if}
            <div class="flex flex-wrap items-center gap-2 pb-5">
              <Button size="sm"><Icon name="ban" size={14} />Block this IP</Button>
              <Button size="sm"><Icon name="list" size={14} />Add to list</Button>
            </div>
            {#if solve}
              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                {@render section("This solve")}
                <ol class="-mx-2 flex flex-col">
                  {#each solve.events as x (x.id)}
                    <li class="flex items-start gap-3 px-2 py-1.5">
                      <span class="flex h-lh items-center"><span class="size-[18px] rounded-full"></span></span>
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span>{kindOf(x)[0]}</span>
                        <span class="text-xs">example.com</span>
                      </span>
                      <span class="flex h-lh items-center text-xs tabular-nums">12:00:00 PM</span>
                    </li>
                  {/each}
                </ol>
              </section>
            {/if}
            <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
              {@render section("What happened")}
              <dl class="flex flex-col">
                {#each ["Browser", "Location", "Network", "Website"] as label (label)}
                  <div class="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-3 py-1.5">
                    <dt>{label}</dt>
                    <dd>Chrome on macOS</dd>
                  </div>
                {/each}
              </dl>
            </section>
          </div>
        {/if}
      </Skeleton>
    {/if}
  </div>
</Drawer>

{#if listCandidates}
  <AddToListModal candidates={listCandidates} onLists={ctx?.lists ?? []} onclose={() => (listCandidates = null)} />
{/if}

<style>
  @media (hover: hover) {
    .ed-dot:hover > span {
      scale: 1.5;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .ed-swap {
      animation: ed-swap 260ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ed-facts {
      animation: ed-drop 200ms cubic-bezier(0.22, 1, 0.36, 1);
      transform-origin: top;
    }
    .ed-dot {
      animation: ed-pop 360ms cubic-bezier(0.22, 1, 0.36, 1) both;
      animation-delay: calc(80ms + var(--i) * 20ms);
    }
    .ed-dot > span {
      transition: scale 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ed-fill {
      animation: ed-fill 700ms cubic-bezier(0.22, 1, 0.36, 1) both;
      animation-delay: calc(120ms + var(--i, 0) * 45ms);
    }
  }

  @keyframes ed-swap {
    from {
      opacity: 0;
      scale: 0.25;
      filter: blur(4px);
    }
  }

  @keyframes ed-drop {
    from {
      opacity: 0;
      translate: 0 -4px;
      scale: 1 0.98;
    }
  }

  @keyframes ed-pop {
    from {
      opacity: 0;
      scale: 0.4;
    }
  }

  @keyframes ed-fill {
    from {
      scale: 0 1;
    }
  }
</style>
