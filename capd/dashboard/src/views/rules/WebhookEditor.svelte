<script>
import { tick, untrack } from "svelte";
import { botId, botMarks, botName } from "../../../../src/policy/bots.js";
import { FACTOR_LABELS, REASONS } from "../../../../src/policy/reasons.js";
import { formatMessage } from "../../../../src/policy/webhook-message.js";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Checkbox,
  Dialog,
  DurationPicker,
  Field,
  Icon,
  Input,
  Menu,
  MenuSeparator,
  Select,
  Slider,
} from "../../components/cap/index.js";
import {
  DropdownMenuCheckboxItem,
  DropdownMenuItem,
  MultiSelect,
} from "../../components/ui/index.js";
import { agentIconId } from "../../lib/agents.js";
import { api } from "../../lib/api.js";
import {
  catalog,
  fetchRules,
  SENSITIVE_EVENT_NAMES,
} from "../../lib/catalog.svelte.js";
import { countryNames, flagUrl } from "../../lib/geo.js";
import { app } from "../../lib/state.svelte.js";
import ConditionPicker from "../../polish/lists-hooks/ConditionPicker.svelte";
import {
  DIGEST_LABELS,
  TRIGGER_LABELS,
} from "../../polish/lists-hooks/conditions.js";
import MessagePreview from "../../polish/lists-hooks/MessagePreview.svelte";
import ServiceIcon from "../../polish/lists-hooks/ServiceIcon.svelte";
import { ACTION_LABELS } from "./rules.js";

let {
  siteKey,
  instance,
  base,
  projectKeys,
  services,
  serviceOf,
  hook = null,
  preset = {},
  onclose,
  onsaved,
} = $props();

const dashboard = new URL(".", document.baseURI).href;

let picker = $state(false);
let rules = $state(null);
let samples = $state(null);

const MIN_LABELS = {
  0: "Any number of events",
  5: "5 events or more",
  10: "10 events or more",
  25: "25 events or more",
  50: "50 events or more",
  100: "100 events or more",
  500: "500 events or more",
};
const keyOptions = $derived(
  projectKeys.map((k) => ({ value: k.siteKey, label: k.name || k.siteKey })),
);
const KEY_SCOPES = [
  ["all", "All keys"],
  ["some", "Only these keys"],
];

const WHERE = [
  ["any", "Anywhere"],
  ["only", "Only from these countries"],
  ["except", "Anywhere except these countries"],
];

const noFilters = () => ({
  rules: [],
  flags: [],
  agents: [],
  reasons: [],
  accountReasons: [],
  sensitiveEvents: [],
  sensitiveChallenged: false,
  proofFactors: [],
  countries: [],
  score: 0.75,
});

const ruleOptions = $derived(
  (rules ?? []).map((r) => ({
    value: r.id,
    label: r.name || r.id,
    hint: [ACTION_LABELS[r.action], r.enabled === false ? "Off" : ""]
      .filter(Boolean)
      .join(", "),
  })),
);
const flagOptions = $derived(
  catalog.signals.flatMap((g) =>
    g.signals.map(([id, text]) => ({ value: id, label: text, group: g.label })),
  ),
);
const agentOptions = $derived(
  catalog.agents.map(([id, name]) => ({ value: id, label: name })),
);
const reasonOptions = Object.entries(REASONS).map(([value, label]) => ({
  value,
  label,
  hint: value,
}));
const countryOptions = Object.entries(countryNames)
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label));

const SCOPES = {
  rule: {
    key: "rules",
    any: "Any rule",
    noun: ["rule", "rules"],
    empty: "This key has no rules yet",
  },
  flagged: { key: "flags", any: "Any risk flag", noun: ["flag", "flags"] },
  agent: { key: "agents", any: "Any AI agent", noun: ["agent", "agents"] },
  reason: { key: "reasons", any: "Any reason", noun: ["reason", "reasons"] },
  account_failed: {
    key: "accountReasons",
    any: "Any failure",
    noun: ["failure reason", "failure reasons"],
  },
  account_sensitive: {
    key: "sensitiveEvents",
    any: "Any sensitive change",
    noun: ["change", "changes"],
  },
  account_proof: {
    key: "proofFactors",
    any: "Any factor",
    noun: ["factor", "factors"],
  },
};
const accountReasonOptions = [
  "bad_password",
  "unknown_account",
  "locked",
  "mfa_failed",
  "other",
].map((value) => ({ value, label: REASONS[value] ?? "Other" }));
const sensitiveOptions = Object.entries(SENSITIVE_EVENT_NAMES).map(
  ([value, label]) => ({ value, label }),
);
const proofOptions = Object.entries(FACTOR_LABELS)
  .filter(([value]) => value !== "recovery_codes")
  .map(([value, label]) => ({ value, label }));
const scopeOptions = (t) =>
  ({
    rule: ruleOptions,
    flagged: flagOptions,
    agent: agentOptions,
    reason: reasonOptions,
    account_failed: accountReasonOptions,
    account_sensitive: sensitiveOptions,
    account_proof: proofOptions,
  })[t];

const available = $derived(
  instance ? catalog.webhookInstanceTriggers : catalog.webhookTriggers,
);

const defaults = (service) =>
  Object.fromEntries(
    serviceOf(service).fields.map((f) => [f.key, f.value ?? ""]),
  );

const blank = () => ({
  id: null,
  service: "generic",
  url: "",
  name: "",
  triggers: instance ? ["login_failed", "security"] : ["block"],
  digest: 0,
  secrets: {},
  headers: [],
  min: 0,
  where: "any",
  keyScope: "all",
  keys: [],
  error: "",
  field: "",
  busy: false,
  ...preset,
  config: { ...defaults(preset.service ?? "generic"), ...preset.config },
  filters: { ...noFilters(), ...preset.filters },
});

const saved = (h) => ({
  id: h.id,
  service: h.service ?? "generic",
  url: h.url ?? "",
  name: h.name ?? "",
  triggers: [...h.triggers],
  digest: h.digest ?? 0,
  config: { ...defaults(h.service ?? "generic"), ...h.config },
  secrets: { ...h.secrets },
  headers: (h.headers ?? []).map((x) => ({ ...x, saved: true })),
  min: h.min ?? 0,
  where: h.filters?.countries?.length
    ? h.filters.exceptCountries
      ? "except"
      : "only"
    : "any",
  filters: { ...noFilters(), ...h.filters },
  keyScope: h.keys?.length ? "some" : "all",
  keys: [...(h.keys ?? [])],
  original: h.service ?? "generic",
  error: "",
  field: "",
  busy: false,
});

let adding = $state(untrack(() => (hook ? saved(hook) : blank())));

if (!untrack(() => instance))
  fetchRules(untrack(() => siteKey)).then((r) => {
    rules = Array.isArray(r) ? r : [];
  });

function pickService(id) {
  if (adding.service === id) return;
  const before = adding.original === id ? hook : null;
  adding.service = id;
  adding.config = { ...defaults(id), ...before?.config };
  adding.secrets = { ...before?.secrets };
  adding.error = "";
  adding.field = "";
  tick().then(() =>
    document.querySelector("#hookForm input:not([type=checkbox])")?.focus(),
  );
}

const urlProblem = (raw) => {
  const v = raw.trim();
  if (!v) return "Enter the URL Cap should send events to";
  let u;
  try {
    u = new URL(v);
  } catch {
    return /^[a-z][\w+.-]*:/i.test(v)
      ? "Enter a valid URL"
      : "Start the URL with https://";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    return "Webhooks must use http or https";
  if (u.username || u.password)
    return "Put credentials in a header, not the URL";
  return "";
};

const svc = $derived(serviceOf(adding.service));
const digesting = $derived(!instance && !!Number(adding.digest));

const ruleNames = $derived(
  Object.fromEntries((rules ?? []).map((r) => [r.id, r.name || r.id])),
);

const previewOptions = $derived(
  digesting ? ["digest", ...adding.triggers] : adding.triggers,
);
const previewShown = $derived.by(() => {
  const picked = (samples ?? []).filter((t) => previewOptions.includes(t));
  return picked.length ? picked : previewOptions.slice(0, 1);
});
const toggleSample = (t, on) => {
  const next = on ? [...previewShown, t] : previewShown.filter((x) => x !== t);
  samples = previewOptions.filter((x) => next.includes(x));
};

function sampleEvent(t, i = 0) {
  const f = adding.filters;
  const picked = adding.where === "only" && f.countries[i % f.countries.length];
  const country =
    picked ||
    ["DE", "US", "NL", "SG", "BR"].filter(
      (c) => adding.where !== "except" || !f.countries.includes(c),
    )[i % 5] ||
    "DE";
  const base = {
    id: `evt_preview${i}`,
    ts: Date.now() - i * 41_000,
    type: "redeem",
    outcome: "block",
    ip: `203.0.113.${42 + i * 7}`,
    country,
    city: { DE: "Frankfurt", US: "Ashburn", NL: "Amsterdam" }[country] ?? "",
    asn_org: ["Hetzner Online", "Amazon.com", "DigitalOcean"][i % 3],
    origin: "shop.example",
    browser: "Chrome 131",
    os: "Linux",
    flags: [],
  };
  const account = {
    ...base,
    type: "account",
    account: ["0ac2e576a0439c38", "e1f512839a69bcc9", "3b7b10e343e35a0f"][
      i % 3
    ],
    account_label: ["Tomás Santos", "Maria Costa", ""][i % 3] || undefined,
  };
  if (t === "account_failed") {
    const r =
      f.accountReasons[i % (f.accountReasons.length || 1)] ?? "bad_password";
    return {
      ...account,
      outcome: "challenge",
      action: `login:failed:${r}`,
      reason: r,
    };
  }
  if (t === "account_challenge")
    return {
      ...account,
      outcome: "challenge",
      action: "login:attempt",
      reason: "account_many_failures",
      flags: ["account:account_many_failures"],
    };
  if (t === "account_stepup")
    return { ...account, outcome: "pass", action: "login:stepup", reason: "" };
  if (t === "account_attack")
    return {
      ...account,
      outcome: "challenge",
      action: "login:attempt",
      reason: "site_stuffing",
      flags: ["account:site_stuffing", "account:ip_many_accounts"],
    };
  if (t === "account_sensitive") {
    const name =
      f.sensitiveEvents[i % (f.sensitiveEvents.length || 1)] ?? "email_change";
    return {
      ...account,
      outcome: "challenge",
      action: `${name}:attempt`,
      reason: "sensitive_unproven",
      flags: ["account:sensitive_unproven"],
    };
  }
  if (t === "account_sms_fraud")
    return {
      ...account,
      outcome: "block",
      action: "otp_request:stepup_refused",
      reason: "sms_toll_fraud",
      flags: ["account:sms_toll_fraud", "factor:sms"],
    };
  if (t === "account_send_held")
    return {
      ...account,
      outcome: "challenge",
      action: "magic_link_request:attempt",
      reason: "account_many_sends",
      flags: ["account:account_many_sends", "method:magic_link"],
    };
  if (t === "account_proof") {
    const factor =
      f.proofFactors[i % (f.proofFactors.length || 1)] ?? "passkey";
    return {
      ...account,
      outcome: "pass",
      action: "login:succeeded",
      reason: "",
      flags: [
        `method:${factor === "passkey" ? "passkey" : "password"}`,
        `factor:${factor}`,
        "account:proof",
      ],
    };
  }
  if (t === "challenge")
    return { ...base, type: "challenge", outcome: "pass", reason: "" };
  if (t === "solve")
    return { ...base, outcome: "pass", reason: "", score: 0.08 };
  if (t === "siteverify")
    return { ...base, type: "siteverify", outcome: "pass", reason: "" };
  if (t === "siteverify_fail")
    return {
      ...base,
      type: "siteverify",
      outcome: "fail",
      reason: "token_not_found",
    };
  if (t === "limit")
    return { ...base, outcome: "limit", reason: "rate_limited" };
  if (t === "score")
    return {
      ...base,
      outcome: "pass",
      reason: "",
      score: Math.round(Math.min(0.99, Number(f.score) + 0.07) * 100) / 100,
      flags: ["window_exceeds_screen"],
    };
  if (t === "reason")
    return {
      ...base,
      reason: f.reasons[i % (f.reasons.length || 1)] ?? "behavior_automated",
    };
  if (t === "fail")
    return { ...base, outcome: "fail", reason: "invalid_solution" };
  if (t === "flagged")
    return {
      ...base,
      outcome: "pass",
      reason: "",
      flags: f.flags.length ? f.flags.slice(0, 2) : ["webdriver_true"],
    };
  if (t === "agent")
    return {
      ...base,
      reason: "behavior_agent",
      agent: f.agents[i % (f.agents.length || 1)] ?? "claude-in-chrome",
      os: "macOS",
    };
  if (t === "rule") {
    const id = f.rules[i % (f.rules.length || 1)] ?? rules?.[0]?.id;
    const rule = rules?.find((r) => r.id === id);
    return {
      ...base,
      outcome: rule?.action === "allow" ? "pass" : "block",
      reason: `rule:${id ?? "block-datacenters"}`,
      rule: id ?? "block-datacenters",
    };
  }
  return {
    ...base,
    reason: "instr_automated_browser",
    flags: ["webdriver_true", "headless_token"],
  };
}

const ENTITY_SAMPLES = {
  entity_blocked: "block",
  entity_unblocked: "unblock",
  entity_challenged: "challenge",
};

const RELEASES = "https://github.com/tiagozip/cap/releases";

const INSTANCE_SAMPLES = {
  login: {
    summary: "Someone signed in to the dashboard",
    actor: { type: "dashboard", name: "Admin key" },
    ip: "198.51.100.7",
    ua: "Firefox 133 on macOS",
  },
  login_failed: {
    summary: "A dashboard sign-in failed",
    ip: "203.0.113.80",
    ua: "Chrome 131 on Linux",
  },
  access: {
    summary: 'Created the API key "deploy bot"',
    actor: { type: "dashboard", name: "Dashboard" },
  },
  keys: {
    summary: 'Changed the rules of "Shop"',
    actor: { type: "dashboard", name: "Dashboard" },
    keyName: "Shop",
  },
  list_items: {
    action: "created",
    summary: 'Added 2 entries to the list "Blocked devices"',
    list: { id: "l_blocked", name: "Blocked devices" },
    items: [
      { kind: "visitor", value: "9c1f0e4b7a2d3e58" },
      { kind: "ip", value: "203.0.113.80" },
    ],
    count: 2,
  },
  settings: {
    summary: "Changed the rate limits",
    actor: { type: "dashboard", name: "Dashboard" },
  },
  automation: {
    trigger: "keys",
    summary: 'Blocked 203.0.113.0/24 on "Shop"',
    actor: { type: "mcp", name: "Claude" },
    keyName: "Shop",
  },
};

function samplePayload(t, n = 0) {
  if (INSTANCE_SAMPLES[t])
    return {
      type: "cap.instance",
      at: Date.now(),
      trigger: t,
      ...INSTANCE_SAMPLES[t],
    };
  if (t === "update")
    return {
      type: "cap.update",
      current: "4.0.18",
      latest: { version: "4.0.19", url: RELEASES },
    };
  if (t === "security")
    return {
      type: "cap.security",
      current: "4.0.18",
      latest: { version: "4.0.19", url: RELEASES },
      advisories: [
        {
          id: "example",
          summary: "Example advisory text appears here.",
          severity: "high",
          url: "https://github.com/tiagozip/cap/security/advisories",
          fixedIn: "4.0.19",
        },
      ],
    };
  if (t === "config_changed")
    return {
      type: "cap.config_changed",
      at: Date.now(),
      summary: "Dashboard blocked 12 users from Events",
      change: {
        kind: "blocks",
        summary: "blocked 12 users from Events",
        count: 12,
        actor: { type: "dashboard", name: "Dashboard" },
        ...(!instance && { siteKey, keyName: app.key?.name }),
      },
    };
  if (ENTITY_SAMPLES[t])
    return {
      type: "cap.entity",
      site_key: siteKey,
      trigger: t,
      at: Date.now(),
      entities: [
        {
          siteKey,
          action: ENTITY_SAMPLES[t],
          kind: "ip",
          value: "203.0.113.80",
          label: "",
          expiresAt: null,
          note: "",
          by: "Dashboard",
        },
      ],
    };
  if (t === "review_done")
    return {
      type: "cap.review",
      site_key: siteKey,
      run: {
        at: Date.now(),
        ms: 21_000,
        trigger: "schedule",
        looked: 12,
        block: 3,
        challenge: 2,
        allow: 6,
        unsure: 1,
        applied: 0,
        left: 0,
        input: 18_400,
        output: 1_300,
        error: null,
        sample: [
          {
            account: "0123456789abcdef",
            label: "ana@example.com",
            decision: "block",
            reason: "12 signups from one device in an hour",
            applied: false,
          },
        ],
      },
    };
  if (t === "bot_new") {
    const event = sampleEvent(t, n);
    const id = botId(event.flags);
    return {
      type: "cap.bot_new",
      site_key: siteKey,
      bot: { id, name: botName(id), marks: botMarks(id) },
      checked_days: 90,
      event,
    };
  }
  if (t === "digest") {
    const kinds = adding.triggers.length ? adding.triggers : ["block"];
    const events = Array.from({ length: 6 }, (_, i) =>
      sampleEvent(kinds[i % kinds.length], i),
    );
    const now = Date.now();
    return {
      type: "cap.digest",
      site_key: siteKey,
      from: now - Number(adding.digest) * 1000,
      to: now,
      count: Math.max(Number(adding.min) || 0, 14),
      events,
    };
  }
  return {
    type:
      {
        account_attack: "cap.account_attack",
        account_sms_fraud: "cap.account_sms_fraud",
        account_send_held: "cap.account_send_held",
      }[t] ?? "cap.event",
    site_key: siteKey,
    event: sampleEvent(t, n),
  };
}

const previewItems = $derived(
  previewShown.map((t, n) => {
    const payload = samplePayload(t, n);
    return {
      id: t,
      payload,
      message: formatMessage(payload, {
        keyName: app.key?.name,
        ruleNames,
        dashboard,
      }),
    };
  }),
);

async function add() {
  adding.error = "";
  adding.field = "";
  const generic = adding.service === "generic";
  if (generic) {
    const problem = urlProblem(adding.url);
    if (problem) {
      adding.error = problem;
      adding.field = "url";
      document.getElementById("hookUrl")?.focus();
      return;
    }
  }
  if (!adding.triggers.length) return;
  if (
    !instance &&
    projectKeys.length > 1 &&
    adding.keyScope === "some" &&
    !adding.keys.length
  ) {
    adding.error = "Pick at least one key";
    adding.field = "keys";
    document.getElementById("hook-keys")?.focus();
    return;
  }
  if (!instance && adding.where !== "any" && !adding.filters.countries.length) {
    adding.error = "Pick at least one country";
    adding.field = "countries";
    document.getElementById("hook-countries")?.focus();
    return;
  }
  adding.busy = true;
  const body = {
    service: adding.service,
    name: adding.name.trim(),
    triggers: adding.triggers,
    digest: digesting ? Number(adding.digest) : 0,
    min: digesting ? Number(adding.min) : 0,
    ...(!instance && {
      keys: adding.keyScope === "some" ? adding.keys : [],
    }),
    filters: {
      ...adding.filters,
      countries: adding.where === "any" ? [] : adding.filters.countries,
      exceptCountries: adding.where === "except",
    },
    ...(generic
      ? {
          url: adding.url.trim(),
          headers: adding.headers.map(({ name, value }) => ({
            name: name.trim(),
            value,
          })),
        }
      : { config: adding.config }),
  };
  const editing = adding.id;
  const res = editing
    ? await api("PUT", `${base}/${editing}`, body)
    : await api("POST", `${base}`, body);
  adding.busy = false;
  if (!res.success) {
    adding.error =
      res.error ||
      (editing ? "Couldn't save this webhook" : "Couldn't add this webhook");
    adding.field = res.field ?? "";
    tick().then(() =>
      document
        .getElementById(
          adding.field === "url" && generic
            ? "hookUrl"
            : `hook-${adding.field}`,
        )
        ?.focus(),
    );
    return;
  }
  onsaved(res, body, editing);
}
</script>

{#snippet scopeLead(o)}
  <AgentIcon id={agentIconId(o.value)} size={16} />
{/snippet}

{#snippet countryLead(o)}
  <img src={flagUrl(o.value)} alt="" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" loading="lazy" />
{/snippet}

{#snippet conditionSettings(t)}
  {@const scope = SCOPES[t]}
  {#if scope}
    <div class="ps-7">
      <MultiSelect
        id="hook-{scope.key}"
        bind:value={adding.filters[scope.key]}
        options={scopeOptions(t)}
        placeholder={scope.any}
        noun={scope.noun}
        empty={scope.empty}
        lead={t === "agent" ? scopeLead : undefined}
        onchange={() => (samples = [t])}
      />
      {#if t === "account_sensitive"}
        <label class="mt-2.5 flex cursor-pointer items-center gap-2.5 text-sm">
          <Checkbox label="Only send changes Cap asked to confirm" bind:checked={adding.filters.sensitiveChallenged} onchange={() => (samples = [t])} />
          <span>Only send changes Cap asked to confirm</span>
        </label>
      {/if}
    </div>
  {:else if t === "score"}
    <div class="flex items-center gap-3 ps-7">
      <Slider
        value={Number(adding.filters.score)}
        onValueChange={(v) => {
          adding.filters.score = v;
          samples = ["score"];
        }}
        min={0.05}
        max={1}
        step={0.05}
        size="sm"
        thumbLabel="Lowest risk score that sends"
        class="min-w-0 flex-1"
      />
      <span class="w-20 text-end text-sm tabular-nums">{Number(adding.filters.score).toFixed(2)} or more</span>
    </div>
  {/if}
{/snippet}
  <Dialog title={adding.id ? "Edit webhook" : "Add webhook"} size="xl" guard {onclose}>
  <div class="grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,23rem)]">
  <form
    id="hookForm"
    class="flex min-w-0 flex-col gap-5"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      add();
    }}
  >
    <Field label="Send to" for="hookService">
      <Menu bind:open={picker} align="start" avoidCollisions={false} width="max-h-[min(20rem,var(--bits-floating-available-height))]">
        {#snippet trigger(props)}
          <button
            {...props}
            type="button"
            id="hookService"
            class="flex h-12 w-full cursor-pointer items-center gap-3 rounded-lg border border-input bg-transparent ps-2.5 pe-3 text-left text-sm transition-[box-shadow] duration-150 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 [@media(hover:hover)]:hover:border-foreground/20"
          >
            <ServiceIcon service={svc.id} size={22} />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate font-medium">{svc.name}</span>
              <span class="truncate text-xs text-muted-foreground">{svc.blurb}</span>
            </span>
            <Icon name="down" size={14} class="text-muted-foreground" />
          </button>
        {/snippet}
        {#each services.filter((s) => !s.off || s.id === adding.service) as s (s.id)}
          <DropdownMenuItem onSelect={() => pickService(s.id)} class="gap-2.5 py-1.5">
            <ServiceIcon service={s.id} size={20} />
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="truncate">{s.name}</span>
              <span class="truncate text-xs text-muted-foreground">{s.blurb}</span>
            </span>
            {#if s.id === adding.service}<Icon name="check" size={14} class="text-muted-foreground" />{/if}
          </DropdownMenuItem>
          {#if s.id === "generic"}<MenuSeparator />{/if}
        {/each}
      </Menu>
    </Field>

    {#if svc.id === "generic"}
      <Field label="Endpoint URL" for="hookUrl" error={adding.field === "url" ? adding.error : ""}>
        <Input
          type="url"
          id="hookUrl"
          inputmode="url"
          autocomplete="off"
          spellcheck="false"
          placeholder="https://example.com/hooks/cap"
          bind:value={adding.url}
          invalid={adding.field === "url" && !!adding.error}
          aria-describedby={adding.field === "url" && adding.error ? "hookUrl-error" : undefined}
          oninput={() => {
            if (adding.field === "url") adding.error = urlProblem(adding.url);
          }}
        />
      </Field>
      <fieldset class="min-w-0 flex flex-col gap-2">
        <legend class="sr-only">Extra headers</legend>
        <div class="flex min-h-5 items-center justify-between gap-2">
          <span class="text-sm font-medium" aria-hidden="true">Extra headers</span>
          {#if adding.headers.length < 10}
            <Button size="sm" variant="ghost" class="-my-2 -me-2 ps-1.5" onclick={() => (adding.headers = [...adding.headers, { name: "", value: "" }])}>
              <Icon name="plus" size={14} />
              Add header
            </Button>
          {/if}
        </div>
        {#each adding.headers as h, i (i)}
          <div class="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2">
            <Input aria-label="Header name" placeholder="Authorization" autocomplete="off" spellcheck="false" mono bind:value={h.name} />
            <Input aria-label="Header value" type="password" autocomplete="off" placeholder={h.saved ? "Saved, blank keeps it" : "Bearer …"} mono bind:value={h.value} />
            <Button variant="ghost" size="sm" icon aria-label="Remove header {h.name}" onclick={() => (adding.headers = adding.headers.toSpliced(i, 1))}>
              <Icon name="x" size={14} />
            </Button>
          </div>
        {/each}
        {#if adding.field === "headers"}<p class="text-sm text-destructive" role="alert">{adding.error}</p>{/if}
      </fieldset>
    {:else}
      {#each svc.fields as f (`${svc.id}:${f.key}`)}
        {@const saved = adding.secrets?.[f.key]}
        <Field label={f.label} for="hook-{f.key}" optional={f.optional} help={f.hint} error={adding.field === f.key ? adding.error : ""}>
          {#if f.kind === "select"}
            <Select id="hook-{f.key}" bind:value={adding.config[f.key]} options={f.options} />
          {:else}
            <Input
              id="hook-{f.key}"
              type={f.kind === "secret" ? "password" : f.kind === "url" ? "url" : "text"}
              inputmode={f.kind === "url" || f.key === "url" ? "url" : undefined}
              autocomplete="off"
              spellcheck="false"
              mono={f.kind === "secret"}
              placeholder={saved ? `Saved, ends in ${saved.slice(-4)}. Blank keeps it.` : (f.placeholder ?? "")}
              bind:value={adding.config[f.key]}
              invalid={adding.field === f.key}
              aria-describedby={adding.field === f.key ? `hook-${f.key}-error` : undefined}
            />
          {/if}
        </Field>
      {/each}
    {/if}

    <Field label="Name" for="hookName" optional>
      <Input id="hookName" maxlength={60} bind:value={adding.name} />
    </Field>

    <fieldset class="min-w-0 flex flex-col" aria-describedby={adding.triggers.length ? undefined : "hookTriggers-error"}>
      <legend class="pb-2 text-sm font-medium">Send when</legend>
      <ConditionPicker
        id="hookConditions"
        bind:value={adding.triggers}
        {available}
        settings={conditionSettings}
        onchange={(t) => (samples = t ? [t] : null)}
      />
      {#if !adding.triggers.length}
        <p id="hookTriggers-error" class="pt-2 text-sm text-muted-foreground">Add at least one condition.</p>
      {/if}
    </fieldset>

    {#if !instance}
    <div class="grid items-start gap-x-4 gap-y-5 {projectKeys.length > 1 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}">
    {#if projectKeys.length > 1}
      <Field label="Keys" for="hookKeyScope" error={adding.field === "keys" ? adding.error : ""} help={adding.keyScope === "some" ? "Account and blocking events still go out for every key." : ""}>
        <div class="flex flex-col gap-2">
          <Select id="hookKeyScope" class="w-full" bind:value={adding.keyScope} options={KEY_SCOPES} />
          {#if adding.keyScope === "some"}
            <MultiSelect
              id="hook-keys"
              bind:value={adding.keys}
              options={keyOptions}
              placeholder="Pick keys"
              noun={["key", "keys"]}
            />
          {/if}
        </div>
      </Field>
    {/if}

      <Field label="From" for="hookWhere" error={adding.field === "countries" ? adding.error : ""}>
        <div class="flex flex-col gap-2">
          <Select id="hookWhere" class="w-full" bind:value={adding.where} options={WHERE} />
          {#if adding.where !== "any"}
            <MultiSelect
              id="hook-countries"
              bind:value={adding.filters.countries}
              options={countryOptions}
              placeholder="Pick countries"
              noun={["country", "countries"]}
              lead={countryLead}
            />
          {/if}
        </div>
      </Field>

      <Field label="How often" for="hookDigest">
        <div class="flex flex-col gap-2">
          <DurationPicker id="hookDigest" name={(text) => `Every ${text}`} start={1800} max={604_800} class="w-full" bind:value={adding.digest} options={(catalog.webhookDigests.length ? catalog.webhookDigests : [0]).map((v) => [v, DIGEST_LABELS[v] ?? `${v}s`])} onchange={() => (samples = null)} />
          {#if Number(adding.digest)}
            <Select aria-label="Fewest events in a summary" class="w-full" bind:value={adding.min} options={(catalog.webhookMinCounts.length ? catalog.webhookMinCounts : [0]).map((v) => [v, MIN_LABELS[v] ?? `${v} events or more`])} />
          {/if}
        </div>
      </Field>
    </div>
    {/if}

    {#if adding.error && !["url", "headers", "keys", "countries", ...svc.fields.map((f) => f.key)].includes(adding.field)}
      <p class="text-sm text-destructive" role="alert">{adding.error}</p>
    {/if}
  </form>

  <aside class="flex min-w-0 flex-col gap-2 md:sticky md:top-0 md:self-start" aria-label="Message preview">
    <div class="flex h-5 items-center gap-2">
      <ServiceIcon service={svc.id} size={16} />
      <h3 class="min-w-0 flex-1 truncate text-sm font-medium">{svc.id === "generic" ? "What your server receives" : `How it looks in ${svc.name}`}</h3>
      {#if previewOptions.length > 1}
        <Menu width="w-64" align="end">
          {#snippet trigger(props)}
            <Button {...props} size="sm" variant="ghost" class="-my-2 -me-1.5 gap-1 pe-1.5">
              Customize
              <Icon name="down" size={13} class="text-muted-foreground" />
            </Button>
          {/snippet}
          {#each previewOptions as t (t)}
            <DropdownMenuCheckboxItem
              checked={previewShown.includes(t)}
              closeOnSelect={false}
              onCheckedChange={(v) => toggleSample(t, v)}
            >
              {t === "digest" ? "Summary" : (TRIGGER_LABELS[t] ?? t)}
            </DropdownMenuCheckboxItem>
          {/each}
        </Menu>
      {/if}
    </div>
    {#if previewItems.length}
      {#key svc.id}
          <MessagePreview service={svc.id} name={svc.name} items={previewItems} url={adding.url} config={adding.config} />
      {/key}
    {:else}
      <div class="grid min-h-40 place-items-center rounded-xl bg-muted/60 p-4 text-center text-sm text-muted-foreground">Add a condition to see the message.</div>
    {/if}
  </aside>
  </div>
  {#snippet footer()}
    <Button onclick={onclose}>Cancel</Button>
    <Button variant="primary" type="submit" form="hookForm" disabled={adding.busy || !adding.triggers.length} aria-busy={adding.busy}>
      {adding.id ? "Save webhook" : "Add webhook"}
    </Button>
  {/snippet}
</Dialog>
