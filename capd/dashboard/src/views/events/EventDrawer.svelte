<script>
import { untrack } from "svelte";
import { SvelteSet } from "svelte/reactivity";
import { botMarks, botName, namedBotId } from "../../../../src/policy/bots.js";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  FACTOR_LABELS,
  METHOD_LABELS,
} from "../../../../src/policy/reasons.js";
import {
  Button,
  CodeBlock,
  CopyButton,
  Drawer,
  Icon,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  ScoreRing,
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
  ruleLabel,
  ruleName,
  signalInfo,
} from "../../lib/catalog.svelte.js";
import { fullFmt, latency } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { locale } from "../../lib/locale.js";
import {
  app,
  keyPath,
  navigate,
  openAccount,
  pageHref,
  projectOf,
} from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { decided, wouldBlock } from "../../polish/event-detail/decided.js";
import Evidence from "../../polish/event-detail/Evidence.svelte";
import History from "../../polish/event-detail/History.svelte";
import {
  eventPath,
  forgetEvents,
  readEvent,
  readLists,
  readyOnRest,
  recall,
  scopeOf,
} from "../../polish/event-detail/known.js";
import RuleCheck from "../../polish/event-detail/RuleCheck.svelte";
import { SHORTENED } from "../../polish/event-detail/rule-check.js";
import Who from "../../polish/event-detail/Who.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { entityHover } from "../accounts/entity/hover.svelte.js";
import { lazy } from "../accounts/lazy.js";
import { loadMetricFields } from "../accounts/metrics.js";
import Pawprint from "../accounts/Pawprint.svelte";
import BrowserIcon from "../activity/BrowserIcon.svelte";
import OsIcon from "../activity/OsIcon.svelte";
import BlockBot from "../bots/BlockBot.svelte";
import { riskLevel } from "../explore/fields.js";
import { accountsOn } from "../keyTabs.js";
import { ruleDraft } from "../rules/draft.svelte.js";
import AddToListModal from "./AddToListModal.svelte";
import {
  accountKind,
  accountTitle,
  filterValueLabel,
  groupSolves,
  isFlagged,
} from "./labels.js";
import NetworkLogo from "./NetworkLogo.svelte";
import Value from "./Value.svelte";

let {
  open = $bindable(false),
  id,
  solve: group = null,
  preview = null,
  timedOut: expired = false,
  siteKey,
  onopen,
  onfilter,
  onstep,
  onmenu,
  named = false,
  first = false,
  last = false,
} = $props();

const loadMap = lazy(() => import("./IpMap.svelte"));
let ipMap = $state.raw(null);
let mapFor = $state(null);
let mapFailed = $state(null);

let blockedIps = $state(null);
let blockedFor = null;
let blockWrites = 0;
let listCandidates = $state(null);
let top = $state(null);
let pressed = $state(null);
let rawOpen = $state(false);
let openSteps = $state.raw(new Set());
const scope = $derived(siteKey && scopeOf(siteKey));

$effect(() => {
  if (!open || !scope) return;
  const asked = scope;
  const sk = untrack(() => siteKey);
  untrack(() => readLists(sk));
  if (blockedFor !== asked) blockedIps = null;
  blockedFor = asked;
  const writes = blockWrites;
  api("GET", `/keys/${sk}/blocked-ips`).then((r) => {
    if (asked !== scope || writes !== blockWrites || !Array.isArray(r)) return;
    blockedIps = new Map(
      r
        .filter((x) => x.type === "ip" || x.type === "asn")
        .map((x) => [
          x.type === "asn" ? asnKey(x.ip) : `ip:${x.ip}`,
          x.expires || 0,
        ]),
    );
  });
});

const NOTHING = {
  id: null,
  preview: null,
  solve: null,
  timedOut: false,
  res: null,
  ctx: null,
  partial: false,
  pending: false,
  failed: "",
};
const sketch = ({ fresh, ...event }) => ({
  res: {
    event,
    ipKinds: null,
    related: { ip: [], visitor: null, chain: [], challenge: null },
  },
  partial: true,
});
let at = $state.raw(NOTHING);
let entering = $state(true);
const res = $derived(at.res);
const ctx = $derived(at.ctx);
const solve = $derived(at.solve);
const timedOut = $derived(at.timedOut);

let stepped = 0;
const fetchEvent = (want, pause = 0) => {
  const next = {
    ...NOTHING,
    id: want,
    preview,
    solve: group,
    timedOut: expired,
  };
  let stale = false;
  const show = (more) => {
    if (stale) return;
    at = { ...next, ...more };
  };
  const path = eventPath(siteKey, want);
  const known = recall(path);
  const quick = known ?? (preview?.id === want ? sketch(preview) : null);
  if (quick) {
    openSteps = new Set();
    show(quick);
    top?.parentElement?.scrollTo(0, 0);
  } else if (entering || !at.res) show();
  if (known) return { done: Promise.resolve(), stop: () => {} };
  const load = async () => {
    if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
    if (stale) return;
    const { event, about } = readEvent(path);
    const r = await event;
    if (stale) return;
    if (!quick) openSteps = new Set();
    const error = /not found/i.test(r?.error ?? "")
      ? "missing"
      : (r?.error ?? "missing");
    if (!r?.event) {
      show(
        quick && error !== "missing" ? { ...quick, failed: error } : { error },
      );
      return;
    }
    show({ res: r, pending: true });
    if (!quick) top?.parentElement?.scrollTo(0, 0);
    about.then((found) => {
      show({ res: r, ctx: found });
    });
  };
  return {
    done: load(),
    stop: () => {
      stale = true;
    },
  };
};

let request;
let opened = false;
$effect(() => {
  const want = id;
  if (!want) return;
  untrack(() => {
    entering = !opened;
    const now = performance.now();
    request = fetchEvent(want, now - stepped < 150 ? 100 : 0);
    stepped = now;
  });
  return () => request?.stop();
});

$effect(() => {
  opened = open;
});

const retry = () => {
  request?.stop();
  request = fetchEvent(id);
  return request.done;
};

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
    "bg-foreground/8 text-foreground",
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
  redeem: ["Challenge solved", "check", "bg-foreground/8 text-foreground"],
  siteverify: ["Token verified", "key", "bg-success/12 text-success-ink"],
  gate: ["Page request", "globe", "bg-muted text-muted-foreground"],
};
const GATE_DECISIONS = {
  allow: DECISIONS.pass,
  challenge: ["Challenged", "text-foreground", "radar", "bg-info/12 text-info"],
  deny: [
    "Blocked",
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
  (DECISIONS[issued(x) ? "issued" : isFlagged(x) ? "flagged" : x.outcome] ?? [
    x.outcome,
    "text-foreground",
  ]);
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
          ? [accountTitle(x), ...accountKind(x).slice(1)]
          : (KINDS[x.type] ?? [
              EVENT_TYPES[x.type] ?? x.type,
              "events",
              "bg-muted text-muted-foreground",
            ]);

const STEP_MARKS = {
  block: ["x", "bg-destructive/15 text-destructive"],
  limit: ["x", "bg-violet/15 text-violet"],
  challenge: ["shield", "bg-warning/15 text-warning-ink"],
  fail: ["x", "bg-muted text-muted-foreground"],
  pass: ["check", "bg-foreground/8 text-foreground"],
};
const stepMark = (x) =>
  STEP_MARKS[x.action?.includes(":failed") ? "fail" : x.outcome] ??
  STEP_MARKS.pass;

const stepNote = (x) =>
  (story && x.id === decider?.id) ||
  (x.type === "account" && x.action?.includes(":failed"))
    ? ""
    : x.type === "challenge"
      ? (x.origin ?? "")
      : x.type === "redeem" && x.outcome === "pass" && x.solve_ms
        ? `in ${latency(x.solve_ms)}`
        : x.reason
          ? reasonLabel(x.reason)
          : "";
const stepTime = new Intl.DateTimeFormat(locale, {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

const e = $derived(res?.event);
const head = $derived(e ?? at.preview);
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
const people = $derived(accountsOn(siteKey));
const account = $derived(
  people
    ? (e?.account ?? steps?.find((x) => x.account)?.account ?? null)
    : null,
);

$effect(() => {
  if (account) wantLabels(siteKey, [account]);
});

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
    ? (DECISIONS[solve.decision] ?? DECISIONS.pass)
    : timedOut
      ? DECISIONS.timeout
      : head
        ? decisionOf(head)
        : null,
);
const kind = $derived(head ? kindOf(head) : null);
const plain = $derived(!solve && !timedOut && !!head && issued(head));
const ipGroups = $derived.by(() => {
  if (!res) return [];
  const own = new Set([e.id, ...(steps ?? []).map((x) => x.id)]);
  return groupSolves(
    res.related.ip
      .filter((x) => !own.has(x.id))
      .toSorted((a, b) => b.ts - a.ts),
  );
});
const ipSolves = $derived(ipGroups.slice(0, 6));
const rel = (t) => {
  const m = Math.round(Math.abs(t - e.ts) / 60_000);
  if (!m) return "Same minute";
  const n = m >= 60 ? `${Math.round(m / 60)}h` : `${m}m`;
  return `${n} ${t < e.ts ? "before" : "after"}`;
};
const shortFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const groupDecision = (g) =>
  g.timedOut
    ? DECISIONS.timeout
    : g.events.length > 1
      ? (DECISIONS[g.decision] ?? DECISIONS.pass)
      : decisionOf(g.main);
const LINK =
  "rounded-sm font-medium underline decoration-current/30 underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-current";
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
const SELF_EXPLAINED = new Set([
  "webdriver_true",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
]);
const flagDetails = $derived(
  Object.fromEntries(
    (e?.flag_details ?? []).map((d) => {
      const at = d.indexOf(": ");
      return [d.slice(0, at), d.slice(at + 2)];
    }),
  ),
);
const signals = $derived(
  (e?.flags ?? [])
    .filter(
      (f) =>
        !(e.rule && f.startsWith("rule:")) &&
        !(e.agent && f.startsWith("agent:")) &&
        !/^(metric|method|factor):/.test(f),
    )
    .map((f) => {
      const w = catalog.risk.weights[f];
      return {
        ...signalInfo(f),
        ...(f.startsWith("rule:") && {
          text: `Matched your rule ${ruleLabel(f.slice(5))}`,
        }),
        id: f,
        detail: SELF_EXPLAINED.has(f) ? null : flagDetails[f],
        w: w == null ? null : Math.round(w * 100),
      };
    })
    .toSorted((a, b) => (b.w ?? -1) - (a.w ?? -1)),
);
const labelled = (prefix, names) =>
  (e?.flags ?? [])
    .filter((f) => f.startsWith(prefix))
    .map((f) => names[f.slice(prefix.length)] ?? f.slice(prefix.length))
    .join(", ");
const method = $derived(labelled("method:", METHOD_LABELS));
const factor = $derived(labelled("factor:", FACTOR_LABELS));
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

const riskName = (label) =>
  label === "Bot" && scores.length === 1 ? "Risk" : `${label} risk`;

const RELAYS = {
  tor: "Tor",
  vpn: "VPN",
  proxy: "Proxy",
  datacenter: "Data center",
};
const kinds = $derived(res?.ipKinds ?? []);
const relay = $derived(kinds.map((k) => RELAYS[k]).filter(Boolean));
const place = $derived(
  e
    ? [e.city, countryName(e.country) || e.country].filter(Boolean).join(", ")
    : "",
);

const bot = $derived(
  e?.type === "redeem" ? namedBotId(e.flags, e.outcome) : null,
);
const DRAFTED = new Set(["challenge", "redeem"]);
const decider = $derived(
  solve?.events.find(
    (x) => x.outcome !== "pass" && x.outcome === solve.decision,
  ) ?? e,
);
let others = $state.raw({});
const config = $derived(
  app.key?.siteKey === siteKey ? app.key.config : others[siteKey],
);
$effect(() => {
  if (!open || app.key?.siteKey === siteKey || others[siteKey]) return;
  const sk = siteKey;
  api("GET", keyPath(sk)).then((r) => {
    const found = r?.config ?? r?.key?.config;
    if (found) others = { ...others, [sk]: found };
  });
});
const line = $derived(
  Math.round((config?.behaviorThreshold ?? catalog.risk.threshold) * 100),
);
const story = $derived.by(() => {
  if (!e || timedOut) return null;
  const known = decided(decider, {
    config: config ?? {},
    names: {
      rule: ruleName,
      signal: (id) => signalInfo(id).text,
      reason: reasonLabel,
    },
  });
  if (!known && e.type === "account" && !e.rule && !e.reason)
    return {
      before:
        e.outcome === "pass"
          ? "Allowed because no rule matched."
          : "Decided by Cap's built-in checks.",
    };
  if (known || !isFlagged(e)) return known;
  if (ruleName(e.rule))
    return {
      before: "Flagged by your rule ",
      label: ruleName(e.rule),
      rule: e.rule,
      after: ".",
    };
  return e.score != null && Math.round(e.score * 100) < line
    ? { before: `Allowed because its risk is under your limit of ${line}.` }
    : null;
});
const now = $derived(
  DRAFTED.has(e?.type) && e.outcome !== "block" ? wouldBlock(ctx?.rules) : null,
);
const heldBots = new SvelteSet();
let blockingBot = $state.raw(null);
const botHeld = $derived(heldBots.has(`${siteKey}:${bot}`));
const catchable = $derived(!!bot && e.outcome !== "block" && !now && !botHeld);
const blockBot = () => {
  const mark = `${siteKey}:${bot}`;
  blockingBot = {
    siteKey,
    onchange: (on) => {
      heldBots[on ? "add" : "delete"](mark);
      forgetEvents();
    },
    bot: { id: bot, name: botName(bot), marks: botMarks(bot) },
  };
};
const editRule = (id) => {
  ruleDraft.edit = id;
};

const similar = $derived(
  e
    ? [
        e.ip && ["ip", e.ip, "From this IP"],
        e.fp && ["fp", e.fp, "From this device"],
        bot && ["bot", bot, `From ${botName(bot)}`],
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

const MALFORMED = new Set(["instr_wasm_available", "behavior_missing"]);
const AFTER_SOLVE =
  /^(rule:|signal:|behavior_agent$|instr_(host_unreachable|isolated|widget_outdated)$)/;

const letIn = $derived.by(() => {
  const reason = e?.reason ?? "";
  if (
    e?.outcome !== "block" ||
    e.type === "account" ||
    MALFORMED.has(reason) ||
    blockedIps?.has(`ip:${e.ip}`)
  )
    return null;
  if (e.type === "redeem" && e.fp && AFTER_SOLVE.test(reason))
    return {
      name: `Allow ${pawName(e.fp)}`,
      conditions: [{ field: "visitor", op: "eq", value: e.fp }],
    };
  if (!e.ip || SHORTENED.test(e.ip)) return null;
  return {
    name: `Allow ${e.ip}`,
    conditions: [{ field: "ip", op: "eq", value: e.ip }],
  };
});

const asnKey = (v) => `asn:${String(v).replace(/^AS/i, "")}`;
const blocked = $derived(!!e?.ip && !!blockedIps?.has(`ip:${e.ip}`));
const netBlocked = $derived(!!e?.asn && !!blockedIps?.has(asnKey(e.asn)));
const DURATIONS = {
  3600: "for an hour",
  86400: "for a day",
  604800: "for 7 days",
  2592000: "for 30 days",
};

const setBlocked = (k, on, until) => {
  blockWrites++;
  const next = new Map(blockedIps);
  if (on) next.set(k, until);
  else next.delete(k);
  blockedIps = next;
};

const saveBlock = async (type, value, on, duration) => {
  const r = await api(
    "POST",
    `/keys/${siteKey}/${on ? "block-ip" : "unblock-ip"}`,
    { type, value, ...(on && duration ? { duration } : {}) },
  );
  if (r?.success) {
    forgetEvents();
    return null;
  }
  return (
    r?.error ||
    `Couldn't ${on ? "block" : "unblock"} this ${type === "asn" ? "network" : "IP"}`
  );
};

let saving = $state(false);
async function toggleBlock(type = "ip", duration = 0) {
  if (saving) return;
  const { id: from, ip, asn, asn_org } = e;
  const value = type === "asn" ? String(asn) : ip;
  const k = type === "asn" ? asnKey(value) : `ip:${value}`;
  const name = type === "asn" ? asn_org || `AS${value}` : value;
  const on = !blockedIps?.has(k);
  const until = on
    ? duration && Date.now() + duration * 1000
    : blockedIps.get(k);
  saving = true;
  pressed = from;
  setBlocked(k, on, until);
  const error = await saveBlock(type, value, on, duration);
  saving = false;
  if (error) {
    setBlocked(k, !on, until);
    toast(error, "error");
    return;
  }
  undoable({
    message: on
      ? `Blocked ${name} ${projectOf(siteKey) ? "in this project" : "on this key"}${duration ? ` ${DURATIONS[duration]}` : ""}`
      : `Unblocked ${name}`,
    commit: () => null,
    undo: async () => {
      const left = until && Math.ceil((until - Date.now()) / 1000);
      if (until && left <= 0) return;
      setBlocked(k, !on, until);
      const failed = await saveBlock(type, value, !on, left);
      if (!failed) return;
      setBlocked(k, on, until);
      toast(failed, "error");
    },
  });
}

const pick = (token, neg = false) => onfilter(`${neg ? "-" : ""}${token}`);
const pickValue = (field, value, neg) => pick(`${field}:${value}`, neg);

const nearMap = (node) => {
  const { id: want } = e;
  const watch = new IntersectionObserver(
    (seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      watch.disconnect();
      mapFor = want;
      ipMap ??= loadMap();
    },
    { root: top?.parentElement, rootMargin: "240px 0px" },
  );
  watch.observe(node);
  return () => watch.disconnect();
};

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
    at.id !== id ||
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
  } else if (k === "f") {
    ev.preventDefault();
    pick(`ip:${e.ip}`);
  }
};
</script>

{#snippet row(label, value, filter, center = false)}
  <div class="ed-row grid grid-cols-[6.5rem_minmax(0,1fr)] {center ? 'items-center' : 'items-baseline'} gap-3 py-1.5">
    <dt class="text-muted-foreground">{label}</dt>
    <dd class="min-w-0 text-sm break-words tabular-nums">
      {#if filter}
        <span class="flex items-baseline gap-2">
          <span class="min-w-0 flex-1">{@render value()}</span>
          <button
            type="button"
            class="ed-filter shrink-0 cursor-pointer rounded-sm text-xs text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
            aria-label="Filter by this {label.toLowerCase()}"
            title="Show only events with this {label.toLowerCase()}. Alt-click to exclude them."
            onclick={(ev) => pick(filter, ev.altKey)}
          >Filter</button>
        </span>
      {:else}
        {@render value()}
      {/if}
    </dd>
  </div>
{/snippet}

{#snippet toRule(id, name)}<a class={LINK} href={pageHref(`/keys/${siteKey}/protection`)} {@attach entityHover("rule", id, { siteKey })} onclick={() => editRule(id)}>{name}</a>{/snippet}

{#snippet section(title)}
  <h3 class="pb-1.5 text-sm font-semibold">{title}</h3>
{/snippet}

{#snippet mini(list)}
  <ul class="-mx-2 flex flex-col">
    {#each list as g (g.id)}
      {@const x = g.main}
      {@const many = g.events.length > 1}
      {@const d = groupDecision(g)}
      {@const quiet = d[0] === "Issued" || d[0] === "Allowed"}
      {@const origin = g.client.ip && g.client.ip !== e.ip ? `from ${g.client.ip}` : g.client.origin ? `on ${g.client.origin}` : ""}
      {@const note = many && x.type === "redeem" && x.outcome === "pass" && x.solve_ms ? `in ${latency(x.solve_ms)} ${origin}` : x.type === "challenge" || many ? origin : x.type === "siteverify" && x.outcome === "pass" ? "by your server" : stepNote(x)}
      <li>
        <button
          type="button"
          class="trail flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
          {@attach readyOnRest(siteKey, x.id)}
          onclick={() => onopen(x.id, g)}
        >
          <span class="min-w-0 flex-1 truncate">
            {g.timedOut ? "Challenge expired" : many ? g.title : kindOf(x)[0]}
            {#if note}<span class="ms-1 text-muted-foreground">{note}</span>{/if}
          </span>
          {#if !quiet}<span class="shrink-0 text-xs font-medium {d[1]}">{d[0]}</span>{/if}
          <span class="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{rel(g.ts)}</span>
        </button>
      </li>
    {/each}
  </ul>
{/snippet}

<svelte:window onkeydown={shortcut} />

<Drawer
  bind:open
  docked
  title={plain ? kind[0] : decision ? decision[0] : "Event"}
  titleClass={plain ? "" : decision ? decision[1] : ""}
  description={head ? (solve || story || issued(head) ? shortFmt.format(new Date(head.ts)) : `${(head.rule && ruleName(head.rule)) || kind[0]}, ${shortFmt.format(new Date(head.ts)).replaceAll(" ", "\u00a0")}`) : undefined}
>
  {#snippet actions()}
    {#if onstep}
      {#each [[-1, "up", "Previous event", "K"], [1, "down", "Next event", "J"]] as [d, icon, label, key] (d)}
        <Button variant="ghost" size="sm" icon aria-label={label} aria-keyshortcuts={key} title="{label}, {key}" aria-disabled={d < 0 ? first : last} class={(d < 0 ? first : last) ? "opacity-40" : ""} onclick={() => (d < 0 ? first : last) || onstep(d)}>
          <Icon name={icon} size={16} />
        </Button>
      {/each}
    {/if}
  {/snippet}
  {#snippet lead()}
    {#if decision?.[2]}
      <span class="flex size-8 shrink-0 items-center justify-center rounded-lg {decision[3]}" aria-hidden="true">
        <Icon name={decision[2]} size={15} stroke={2.25} />
      </span>
    {/if}
  {/snippet}
  <div bind:this={top} class="flex flex-col text-sm" aria-busy={at.id !== id || (at.partial && !at.failed)}>
    {#if at.error === "missing"}
      <p class="text-muted-foreground">This event is past its retention period and was deleted.</p>
    {:else if at.error}
      <LoadError class="py-0" message="Couldn't load this event." onretry={retry} />
    {:else if e}
          <div class="flex flex-col">
            <div class="ed-next sticky -top-5 z-10 -mx-5 -mt-5 -mb-px flex flex-wrap items-center gap-2 border-b border-border px-5 py-3" role="group" aria-label="What to do next">
              {#if catchable}
                <Button size="sm" variant="primary" onclick={blockBot}>Block this bot</Button>
              {:else if botHeld}
                <Button size="sm" disabled><Icon name="check" size={14} class="text-success-ink" />Bot blocked</Button>
              {/if}
              {#if e.ip}
                <div class="flex">
                  <Tip side="bottom">
                    {#snippet content()}<span class="flex items-center gap-2">{blocked ? "Unblock" : "Block"} this IP {projectOf(siteKey) ? "in this project" : "on this key"} <Kbd>B</Kbd></span>{/snippet}
                    {#snippet children(props)}
                      <Button {...props} size="sm" class="rounded-e-none" aria-pressed={blocked} aria-busy={saving} onclick={() => toggleBlock("ip")}>
                        {#key blocked}
                          <span class="flex {pressed === e.id ? 'ed-swap' : ''}"><Icon name={blocked ? "check" : "ban"} size={14} class={blocked ? "text-success-ink" : ""} /></span>
                        {/key}
                        {blocked ? "IP blocked" : "Block IP"}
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
                      {#each Object.entries(DURATIONS) as [seconds, text] (seconds)}
                        <MenuItem icon="ban" onselect={() => toggleBlock("ip", Number(seconds))}>Block this IP {text}</MenuItem>
                      {/each}
                    {/if}
                    {#if e.asn}
                      {#if !blocked}<MenuSeparator />{/if}
                      <MenuItem icon={netBlocked ? "check" : "ban"} danger={!netBlocked} onselect={() => toggleBlock("asn")}>
                        <span class="block truncate">{netBlocked ? "Unblock" : "Block"} {e.asn_org || "this network"}</span>
                        <span class="block text-xs text-muted-foreground">AS{e.asn}, every IP on it</span>
                      </MenuItem>
                    {/if}
                    {#if letIn || catchable || botHeld}
                      <MenuSeparator />
                      <MenuItem icon="list" onselect={openList}>Add to list</MenuItem>
                    {/if}
                    {#if blocked && !e.asn}
                      <MenuItem icon="unlock" onselect={() => toggleBlock("ip")}>Unblock this IP</MenuItem>
                    {/if}
                  </Menu>
                </div>
                {#if !letIn && !catchable && !botHeld}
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
              {/if}
              {#if letIn}
                <Button size="sm" title="Add a rule that lets this visitor in" onclick={() => {
                  ruleDraft.rule = { ...$state.snapshot(letIn), enabled: true, match: "all", action: "allow" };
                  open = false;
                  navigate({ view: "key", siteKey, tab: "protection" });
                }}>
                  <Icon name="check" size={14} />
                  Allow
                </Button>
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
                    <MenuItem hint={field === "ip" ? "F" : undefined} onselect={() => pick(`${field}:${value}`)}>{label}</MenuItem>
                  {/each}
                </Menu>
              {/if}
            </div>
            <Who event={e} {bot} {siteKey} onfilter={pick} />
            {#if timedOut}
              <p class="py-4 text-pretty">Nothing solved this challenge within 15 minutes, so it expired.</p>
            {/if}
            {#if story}
              <p class="-mx-5 border-t border-border px-5 py-4 text-[15px] leading-5 font-medium text-pretty">{story.before}{#if story.rule}{@render toRule(story.rule, story.label)}{:else if story.to}<a class={LINK} href={pageHref(`/keys/${siteKey}/${story.to.tab}?${story.to.query}`)}>{story.label}</a>{/if}{story.after ?? ""}</p>
            {/if}
            {#if scores.length}
              <dl class="-mx-5 flex flex-wrap gap-x-8 gap-y-3 border-t border-border px-5 py-4">
                {#each scores as [label, about, value] (label)}
                  {@const lvl = riskLevel(value)}
                  <div class="flex items-center gap-3" title={about}>
                    <ScoreRing {value} label={riskName(label)} size="md" />
                    <div class="flex min-w-0 flex-col">
                      <dt class="text-sm font-medium">{riskName(label)}</dt>
                      <dd class="text-xs">
                        <span class={lvl[2]}>{lvl[1]}</span>{#if label === "Bot"}<span class="text-muted-foreground">, blocks at {line}</span>{/if}
                      </dd>
                    </div>
                  </div>
                {/each}
              </dl>
            {/if}
            <Evidence
              {signals}
              onfilter={pick}
            />
            {#if e.ip || e.browser || e.os || e.platform || e.fp || account}
              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                {@render section("Visitor")}
                <dl class="flex flex-col">
                  {#if e.ip}
                      {#snippet fact(label, value)}
                        <div class="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 py-1.5">
                          <dt class="text-muted-foreground">{label}</dt>
                          <dd class="flex min-w-0 items-center gap-2">{@render value()}</dd>
                        </div>
                      {/snippet}
                      {#snippet address()}
                        <span class="truncate font-mono text-xs" {@attach entityHover("ip", e.ip, { siteKey, known: { country: e.country, city: e.city, asn: e.asn, org: e.asn_org } })}>{e.ip}</span>
                        {#if blocked}<span class="{pressed === e.id ? 'ed-swap' : ''} shrink-0 rounded-sm bg-destructive/12 px-1.5 text-xs leading-5 font-medium text-destructive">Blocked</span>{/if}
                        <CopyButton text={e.ip} label="Copy IP" size="icon-xs" class="-my-1 text-muted-foreground" />
                        {#if people}<a class="ms-auto shrink-0 rounded-sm text-xs text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" href={pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(e.ip)}`)}>Open IP</a>{/if}
                      {/snippet}
                      {@render fact("IP", address)}
                      {#snippet network()}
                        {#if e.asn_org}
                          {#if e.asn}<NetworkLogo asn={e.asn} />{/if}
                          <Value plain={people && !!e.asn} {@attach entityHover("network", e.asn, { siteKey, known: { org: e.asn_org, country: e.country } })} field="asn_org" value={e.asn_org} text={e.asn_org} onfilter={pickValue} onmore={onmenu} />
                          {#if e.asn}<Value field="asn" value={e.asn} text="AS{e.asn}" onfilter={pickValue} onmore={onmenu} class="shrink-0 text-muted-foreground tabular-nums" />{/if}
                        {:else}<span class="text-muted-foreground">Unknown</span>{/if}
                      {/snippet}
                      {#if e.asn_org}{@render fact("Network", network)}{/if}
                      {#snippet location()}
                        {#if e.country}
                          {#if flagUrl(e.country)}<img src={flagUrl(e.country)} alt="" class="h-3.5 w-[18px] shrink-0 rounded-[2px] object-cover outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10" width="18" height="14" />{/if}
                          <Value field="country" value={e.country} text={place} onfilter={pickValue} onmore={onmenu} />
                        {:else}<span class="text-muted-foreground">Unknown</span>{/if}
                      {/snippet}
                      {#if e.country}{@render fact("Location", location)}{/if}
                  {/if}
                {#if account}
                  {#snippet accountValue()}
                    <span class="block truncate" {@attach entityHover("user", account, { siteKey })}>{accountLabels[account] ?? "Unknown user"}</span>
                    <button type="button" class="cursor-pointer text-xs text-muted-foreground underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={() => openAccount(account)}>Open user</button>
                  {/snippet}
                  {@render row("User", accountValue, `account:${account}`)}
                {/if}
                  {#if e.browser || e.os || e.platform}
                    {#snippet client()}
                      <span class="flex items-center gap-2">
                        {#if e.browser}<BrowserIcon name={e.browser} />{/if}
                        {#if e.os}<OsIcon name={e.os} />{/if}
                        <span class="min-w-0">{[e.browser, e.os, e.platform].filter(Boolean).join(", ")}</span>
                      </span>
                    {/snippet}
                    {@render row("Browser", client, e.browser && `browser:${e.browser}`, true)}
                  {/if}
                  {#if e.fp}
                    {#snippet fp()}
                      <span class="flex items-center gap-2">
                        <Pawprint device={e} fp={e.fp} href={accountsOn(siteKey) ? pageHref(`/keys/${siteKey}/devices/${e.fp}`) : null} class="-my-1" />
                        <CopyButton text={e.fp} label="Copy device ID" size="icon-xs" class="-my-1 ms-auto text-muted-foreground" />
                      </span>
                    {/snippet}
                    {@render row("Device", fp, null, true)}
                  {/if}
                </dl>
                {#if relay.length}
                  <ul class="flex flex-wrap gap-x-6 gap-y-1 pt-1.5 text-xs font-medium text-warning-ink" aria-label="IP checks">
                    {#each relay as label (label)}<li class="flex items-center gap-2"><Icon name="alert" size={14} />{label} detected</li>{/each}
                  </ul>
                {/if}
              </section>
            {/if}
            {#if steps}
              <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
                {@render section(steps.some((x) => x.type === "redeem" && x.outcome === "pass") ? "This solve" : steps.some((x) => x.type !== "challenge") ? "This attempt" : "This challenge")}
                <ol class="-mx-2 flex flex-col">
                  {#each steps as x, i (x.id)}
                    {@const mark = stepMark(x)}
                    {@const shown = openSteps.has(x.id)}
                    <li class="relative">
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
                        <span class="min-w-0 flex-1 text-pretty break-words">
                          <span class={!solve && x.id === e.id && steps.length > 1 ? "font-medium" : ""}>{kindOf(x)[0]}{#if !solve && x.id === e.id && steps.length > 1}<span class="sr-only">, this event</span>{/if}</span>
                          {#if stepNote(x)}<span class="text-muted-foreground">{stepNote(x)}</span>{/if}
                        </span>
                        <span class="flex h-lh items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                          {stepTime.format(new Date(x.ts))}
                          <Icon name="down" size={14} class="chevron {shown ? 'rotate-180' : ''}" />
                        </span>
                      </button>
                      <Unfold open={shown} id="step-{x.id}">
                        <dl class="mb-1 ms-[2.375rem] me-2 flex flex-col rounded-lg bg-muted/60 px-3 py-1.5">
                          {#each facts(x) as [label, value] (label)}
                            <div class="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-3 py-1">
                              <dt class="text-xs text-muted-foreground">{label}</dt>
                              <dd class="min-w-0 text-xs break-words tabular-nums {label === 'Token' || label === 'Event ID' || label === 'IP' ? 'font-mono' : ''}">{value}</dd>
                            </div>
                          {/each}
                        </dl>
                      </Unfold>
                    </li>
                  {/each}
                  {#if gap}
                    <li class="flex items-start gap-3 px-2 py-1.5 text-muted-foreground">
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

            {#if at.failed || !(at.partial || at.pending)}
              {#if at.failed}
                <section class="-mx-5 border-t border-border px-5 py-4">
                  <LoadError class="py-0" message="Couldn't load this visitor's history." onretry={retry} />
                </section>
              {:else if ctx?.ip || ctx?.visitor || ctx?.network || ipGroups.length}
                <History ctx={ctx ?? {}} {siteKey}>
                {#if ipGroups.length}
                  <h4 class="pt-4 pb-1 text-xs text-muted-foreground">Other events from this IP</h4>
                  {@render mini(ipSolves)}
                {/if}
                </History>
              {/if}

              {#if window.CAP_PAGE?.eventMap !== false && e.lat != null && e.lon != null && mapFailed !== e.id}
                <section class="-mx-5 border-t border-border px-5 py-4" aria-label="Map">
                  <div {@attach nearMap} class="relative h-40 overflow-hidden rounded-lg border border-border bg-foreground/[0.03]">
                    {#if mapFor === e.id}
                      {#await ipMap then IpMap}
                        <div class="absolute inset-0"><IpMap lat={e.lat} lon={e.lon} label={e.city || countryName(e.country)} onfail={() => (mapFailed = e.id)} /></div>
                      {:catch}
                        <div class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center text-xs text-muted-foreground" role="alert">
                          Couldn't load the map
                          <Button size="sm" onclick={() => (ipMap = loadMap())}>Try again</Button>
                        </div>
                      {/await}
                    {/if}
                  </div>
                </section>
              {/if}

              {#if e.type === "challenge" || e.type === "redeem"}
                {#key e.id}<RuleCheck event={e} {siteKey} />{/key}
              {/if}

            <section class="-mx-5 flex flex-col border-t border-border px-5 py-4">
              {@render section("Details")}
              <dl class="flex flex-col">
                  {#if e.lang}
                    {#snippet lang()}{filterValueLabel("lang", e.lang)}{/snippet}
                    {@render row("Language", lang, `lang:${e.lang}`)}
                  {/if}
                  {#if e.tz}
                    {#snippet zone()}
                      {e.tz.replaceAll("_", " ")}<span class="text-muted-foreground tabular-nums">, {new Intl.DateTimeFormat(locale, { timeZone: e.tz, hour: "numeric", minute: "2-digit" }).format(e.ts)} there</span>
                    {/snippet}
                    {@render row("Timezone", zone)}
                  {/if}
                  {#if e.path}
                    {#snippet path()}<span class="break-all">{e.path}</span>{/snippet}
                    {@render row("Path", path, `path:${e.path}`)}
                  {/if}
                {#if method}
                  {#snippet methodValue()}{method}{/snippet}
                  {@render row("Method", methodValue, `flag:${e.flags.find((f) => f.startsWith("method:"))}`)}
                {/if}
                {#if factor}
                  {#snippet factorValue()}{factor}{/snippet}
                  {@render row("Confirmed with", factorValue)}
                {/if}
                {#if !story && e.reason && e.reason !== "rate_limited" && e.reason !== `rule:${e.rule}`}
                  {#snippet reason()}{reasonLabel(e.reason)}{/snippet}
                  {@render row("Reason", reason, `reason:${e.reason}`)}
                {/if}
                {#if e.solve_ms != null}
                  {#snippet solve()}{(e.solve_ms / 1000).toFixed(2)}s{/snippet}
                  {@render row("Solve time", solve)}
                {/if}
                {#if e.verdict && e.verdict !== "ok" && !e.reason}
                  {#snippet verdict()}{e.verdict.charAt(0).toUpperCase()}{e.verdict.slice(1)}{/snippet}
                  {@render row("Verdict", verdict)}
                {/if}
                {#if e.rule && !story?.rule}
                  {#snippet rule()}<span {@attach entityHover("rule", e.rule, { siteKey })}>{ruleLabel(e.rule)}</span>{/snippet}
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
                  {#snippet protocol()}{PROTOCOLS[e.protocol] ?? e.protocol}{/snippet}
                  {@render row("Protocol", protocol)}
                {/if}
                {#if e.lists?.length}
                  {#snippet lists()}{#each e.lists as l, i (l.id)}{i ? ", " : ""}<span {@attach entityHover("list", l.id, { siteKey })}>{l.name}</span>{/each}{/snippet}
                  {@render row(e.lists.length > 1 ? "Lists" : "List", lists)}
                {/if}
                {#if named}
                  {#snippet keyName()}{app.keys.find((k) => k.siteKey === siteKey)?.name ?? siteKey}{/snippet}
                  {@render row("Key", keyName)}
                {/if}
                {#if e.ua}
                  {#snippet agent()}<span class="text-xs break-all">{e.ua}</span>{/snippet}
                  {@render row("User agent", agent)}
                {/if}
                {#if e.token_id}
                  {#snippet token()}
                    <span class="flex items-center gap-2">
                      <span class="min-w-0 truncate font-mono text-xs">{e.token_id}</span>
                      <CopyButton text={e.token_id} label="Copy token ID" size="icon-xs" class="-my-1 ms-auto text-muted-foreground" />
                    </span>
                  {/snippet}
                  {@render row("Token", token)}
                {/if}
                {#snippet eventId()}
                  <span class="flex items-center gap-2">
                    <span class="min-w-0 truncate font-mono text-xs">{e.id}</span>
                    <CopyButton text={e.id} label="Copy event ID" size="icon-xs" class="-my-1 ms-auto text-muted-foreground" />
                  </span>
                {/snippet}
                {@render row("Event ID", eventId)}
              </dl>
            </section>
            <div class="-mx-5 -mb-5 flex flex-col border-t border-border px-5 py-3">
              <button
                type="button"
                class="flex h-8 cursor-pointer items-center gap-1.5 rounded-md text-start text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={rawOpen}
                aria-controls="ed-raw"
                onclick={() => (rawOpen = !rawOpen)}
              >
                <Icon name="right" size={14} class="-me-1 chevron text-muted-foreground {rawOpen ? 'rotate-90' : ''}" />
                Raw event
              </button>
              <Unfold open={rawOpen} id="ed-raw"><CodeBlock wrap class="mt-2 mb-2" code={JSON.stringify(e, null, 2)} language="json" lineNumbers={false} download={false} /></Unfold>
            </div>
            {/if}
          </div>
    {/if}
  </div>
</Drawer>

{#if blockingBot}
  <BlockBot
    bot={blockingBot.bot}
    siteKey={blockingBot.siteKey}
    onchange={blockingBot.onchange}
    onclose={() => (blockingBot = null)}
  />
{/if}

{#if listCandidates}
  <AddToListModal {siteKey} candidates={listCandidates} onLists={ctx?.lists ?? []} onclose={() => (listCandidates = null)} />
{/if}

<style>
  .ed-next {
    background-color: var(--pane-bg);
  }

  @media (hover: hover) {
    .ed-filter {
      opacity: 0;
    }

    .ed-row:hover .ed-filter,
    .ed-filter:focus-visible {
      opacity: 1;
    }

  }

  @media (prefers-reduced-motion: no-preference) {
    .ed-swap {
      animation: ed-swap 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
  }

  @keyframes ed-swap {
    from {
      opacity: 0;
      scale: 0.25;
      filter: blur(4px);
    }
  }

</style>
