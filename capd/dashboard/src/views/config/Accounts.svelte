<script>
import { untrack } from "svelte";
import {
  Button,
  Checkbox,
  Group,
  Icon,
  Input,
  Row,
  Segmented,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { Collapsible, CollapsibleContent } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { SENSITIVE_EVENT_NAMES } from "../../lib/catalog.svelte.js";
import EmailChecks from "../protection/EmailChecks.svelte";
import { ACCOUNT_LIMITS, CODE_LIMIT_FIELDS } from "./form.js";

let { form = $bindable(), errors = {}, page = "project" } = $props();
let supported = $state(true);
api("GET", "/about").then((r) => {
  supported = r?.runtime !== "cloudflare-workers";
});

const LIMIT_ROWS = [
  {
    id: "sends",
    label: "Hold sign-in links and codes for one account",
    help: "Trusted browsers still get theirs.",
    parts: ["sendsPerHour", "an hour or", "sendsPerDay", "a day"],
  },
  {
    id: "ipSends",
    label: "Hold sign-in links and codes from one IP",
    help: "Stops one IP from mailing or texting many people.",
    parts: ["ipSendsPerHour", "an hour, or for", "ipSendAccounts", "accounts"],
  },
  {
    id: "sms",
    label: "Most SMS codes an hour",
    help: "Texts cost money, so this is lower than email.",
    parts: ["smsPerHour", "per account and", "smsPerIpHour", "per IP"],
  },
  {
    id: "smsPhone",
    label: "Hold texts to one phone number after",
    parts: ["smsPerPhoneHour", "codes an hour"],
  },
  {
    id: "tollIp",
    label: "Refuse texts from an IP that reaches",
    help: "Stops SMS toll fraud. Email still works.",
    parts: [
      "tollIpAccounts",
      "accounts or",
      "tollIpCountries",
      "countries an hour",
    ],
  },
  {
    id: "tollAsn",
    label: "Refuse texts from a network that reaches",
    help: "The same check for a whole network.",
    parts: [
      "tollAsnAccounts",
      "accounts or",
      "tollAsnCountries",
      "countries an hour",
    ],
  },
  {
    id: "phoneBlock",
    label: "Refuse texts to a number range after",
    help: "Catches attackers walking through neighbouring numbers.",
    parts: ["phoneBlockNumbers", "numbers in it an hour"],
  },
];

const CHECK_GROUPS = [
  {
    id: "loginChecks",
    title: "Login checks",
    rows: [
      {
        id: "accountFailures",
        label: "Challenge an account after",
        parts: ["accountFailures", "failed logins in a day"],
      },
      {
        id: "accountNetworks",
        label: "Challenge an account tried from",
        parts: ["accountNetworks", "networks in an hour"],
      },
      {
        id: "newNetworkFailures",
        label: "Challenge a new network after",
        parts: ["newNetworkFailures", "failed logins in a day"],
      },
      {
        id: "successNetworks",
        label: "Challenge an account that signs in from",
        help: "Shared or stolen accounts sign in from many places.",
        parts: ["successNetworks", "networks in a day"],
      },
      {
        id: "ipAccounts",
        label: "Challenge an IP that tries",
        parts: [
          "ipAccounts",
          "accounts,",
          "ipFailures",
          "failures,",
          "ipFailurePercent",
          "% failing an hour",
        ],
      },
      {
        id: "unknownAccounts",
        label: "Challenge a network that guesses",
        help: "Counts accounts that don't exist, at the same failure rate.",
        parts: [
          "ipUnknownAccounts",
          "unknown accounts per IP or",
          "rangeUnknownAccounts",
          "per range in an hour",
        ],
      },
      {
        id: "asnAccounts",
        label: "Challenge a provider that tries",
        help: "Only when that is ten times its usual number.",
        parts: ["asnAccounts", "accounts in an hour"],
      },
      {
        id: "sprayAccounts",
        label: "Challenge one password tried on",
        parts: ["sprayAccounts", "accounts in an hour"],
      },
      {
        id: "siteFailures",
        label: "Treat the site as under attack after",
        help: "Only when most failures are for unknown accounts.",
        parts: ["siteFailures", "failed logins in an hour"],
      },
      {
        id: "dormantDays",
        label: "Challenge a dormant account from a new country after",
        parts: ["dormantDays", "days inactive"],
      },
      {
        id: "travelKm",
        label: "Flag travel between logins over",
        parts: ["travelKm", "km at plane speed or faster"],
      },
    ],
  },
  {
    id: "signupChecks",
    title: "Signup checks",
    rows: [
      {
        id: "ipSignups",
        label: "Challenge an IP after",
        parts: ["ipSignups", "signups in an hour"],
      },
      {
        id: "domainSignups",
        label: "Challenge an email domain after",
        help: "Large free providers are never counted.",
        parts: ["domainSignups", "signups in an hour"],
      },
      {
        id: "signupSurge",
        label: "Flag a signup surge after",
        help: "Or five times the usual rate, whichever is higher.",
        parts: ["signupSurge", "signups in 5 minutes"],
      },
      {
        id: "emailAliases",
        label: "Flag one mailbox behind",
        parts: ["emailAliases", "accounts in a day"],
      },
    ],
  },
  {
    id: "activityChecks",
    title: "Activity signals",
    rows: [
      {
        id: "deviceAccounts",
        label: "Flag a device used by",
        parts: ["deviceAccounts", "accounts in a day"],
      },
      {
        id: "deviceAttempts",
        label: "Flag a device after",
        parts: ["deviceAttempts", "attempts in an hour"],
      },
      {
        id: "accountAttempts",
        label: "Flag an account after",
        parts: ["accountAttempts", "attempts or codes in an hour"],
      },
      {
        id: "networkBrowserAccounts",
        label: "Flag a network and browser pair used by",
        help: "For visitors without a device fingerprint.",
        parts: ["networkBrowserAccounts", "accounts in a day"],
      },
    ],
  },
  {
    id: "scoreChecks",
    title: "Risk scores",
    rows: [
      {
        id: "takeoverScore",
        label: "Challenge a login from an unknown device at",
        parts: ["takeoverScore", "takeover score"],
      },
      {
        id: "abuseScore",
        label: "Challenge a signup at",
        parts: ["abuseScore", "abuse score"],
      },
      {
        id: "riskyScore",
        label: "Call an account risky at",
        help: "Used for the risk lists, review and backtests.",
        parts: ["riskyScore", "takeover or abuse score"],
      },
    ],
  },
  {
    id: "botChecks",
    title: "Bot score",
    rows: [
      {
        id: "fastSolveBot",
        label: "Raise it for a puzzle solved under 50 ms by",
        parts: ["fastSolveBot", "points"],
      },
      {
        id: "agentBot",
        label: "Raise it for an AI agent by",
        parts: ["agentBot", "points"],
      },
      {
        id: "verifiedAgentBot",
        label: "Raise it for a verified AI agent by",
        parts: ["verifiedAgentBot", "points"],
      },
    ],
  },
];

const NOUNS = {
  sendsPerHour: "Requests an hour per account",
  sendsPerDay: "Requests a day per account",
  ipSendsPerHour: "Requests an hour per IP",
  ipSendAccounts: "Accounts per IP",
  smsPerHour: "SMS codes per account",
  smsPerIpHour: "SMS codes per IP",
  smsPerPhoneHour: "SMS codes per phone number",
  tollIpAccounts: "Accounts per IP",
  tollIpCountries: "Country codes per IP",
  tollAsnAccounts: "Accounts per network",
  tollAsnCountries: "Country codes per network",
  phoneBlockNumbers: "Numbers per range",
  accountFailures: "Failed logins per account",
  accountNetworks: "Networks per account",
  newNetworkFailures: "Failed logins before a new network",
  successNetworks: "Networks with successful logins",
  ipAccounts: "Accounts per IP",
  ipFailures: "Failed logins per IP",
  ipFailurePercent: "Percent of logins failing",
  ipUnknownAccounts: "Unknown accounts per IP",
  rangeUnknownAccounts: "Unknown accounts per IP range",
  asnAccounts: "Accounts per provider",
  sprayAccounts: "Accounts per password",
  siteFailures: "Failed logins on the site",
  dormantDays: "Days inactive",
  travelKm: "Kilometres between logins",
  ipSignups: "Signups per IP",
  domainSignups: "Signups per email domain",
  signupSurge: "Signups in 5 minutes",
  emailAliases: "Accounts per mailbox",
  deviceAccounts: "Accounts per device",
  deviceAttempts: "Attempts per device",
  accountAttempts: "Attempts per account",
  networkBrowserAccounts: "Accounts per network and browser",
  takeoverScore: "Takeover score",
  abuseScore: "Abuse score",
  riskyScore: "Risky score",
  fastSolveBot: "Bot points for a fast solve",
  agentBot: "Bot points for an AI agent",
  verifiedAgentBot: "Bot points for a verified AI agent",
};

const fieldsOf = (row) => row.parts.filter((_, i) => i % 2 === 0);
const isDefault = (k) => Number(form.accountLimits[k]) === ACCOUNT_LIMITS[k][0];
const baseOf = (k) =>
  THRESHOLD_FIELDS.includes(k) && level !== "custom"
    ? presetValue(k, level)
    : ACCOUNT_LIMITS[k][0];
const changed = (row) =>
  fieldsOf(row).some((k) => Number(form.accountLimits[k]) !== baseOf(k));
const reset = (row) => {
  for (const k of fieldsOf(row)) form.accountLimits[k] = ACCOUNT_LIMITS[k][0];
};

const THRESHOLD_FIELDS = Object.keys(ACCOUNT_LIMITS).filter(
  (k) => !CODE_LIMIT_FIELDS.includes(k),
);
const SCORES = ["takeoverScore", "abuseScore", "riskyScore"];
const POINTS = ["fastSolveBot", "agentBot", "verifiedAgentBot"];
const LEVELS = {
  relaxed: "Fewer codes for real people. Attacks get twice the attempts.",
  balanced: "Cap's defaults.",
  strict: "Steps in after half the attempts. Real people see more codes.",
};
const presetValue = (k, level) => {
  const [d, min, max] = ACCOUNT_LIMITS[k];
  if (level === "balanced") return d;
  const up = level === "relaxed";
  const v = SCORES.includes(k)
    ? d + (up ? 10 : -10)
    : POINTS.includes(k)
      ? Math.round(d * (up ? 0.5 : 1.5))
      : Math.round(up ? d * 2 : d / 2);
  return Math.min(max, Math.max(min, v));
};
const level = $derived(
  Object.keys(LEVELS).find((l) =>
    THRESHOLD_FIELDS.every(
      (k) => Number(form.accountLimits[k]) === presetValue(k, l),
    ),
  ) ?? "custom",
);
const setLevel = (l) => {
  for (const k of THRESHOLD_FIELDS) form.accountLimits[k] = presetValue(k, l);
};
const tuned = $derived(
  level === "custom" ? THRESHOLD_FIELDS.filter((k) => !isDefault(k)).length : 0,
);
const limitsChanged = $derived(
  CODE_LIMIT_FIELDS.filter((k) => !isDefault(k)).length,
);
const hasError = (fields) => fields.some((k) => errors[`account.${k}`]);
let tuneOpen = $state(untrack(() => level === "custom"));
let limitsOpen = $state(false);
const tuneShown = $derived(tuneOpen || hasError(THRESHOLD_FIELDS));
const limitsShown = $derived(limitsOpen || hasError(CODE_LIMIT_FIELDS));
</script>

{#if supported}
{#if page === "project"}
<div id="sec-features" class="scroll-mt-20">
<Group id="cfgFeatures" title="Features">
  <Row
    label="Account protection"
    for="cfgAccountEnabled"
    tag="Experimental beta"
    help="Catches account takeovers and fake signups."
  >
    <Switch id="cfgAccountEnabled" bind:checked={form.accountEnabled} />
  </Row>
</Group>
</div>
{:else}
<div id="sec-mode" class="scroll-mt-20">
<Group id="cfgAccounts" title="Checks">
  <Row
    label="Act on account checks"
    for="cfgAccountEnforce"
    help="When off, Cap only records what it would do."
  >
    <Switch id="cfgAccountEnforce" bind:checked={form.accountEnforce} />
  </Row>
  <Row label="Sensitivity" help={LEVELS[level] ?? "Some thresholds below differ from every preset."}>
    <Segmented
      class="self-start @2xl/row:self-auto"
      label="Sensitivity"
      bind:value={() => level, (l) => setLevel(l)}
      options={[
        ["relaxed", "Relaxed"],
        ["balanced", "Balanced"],
        ["strict", "Strict"],
        ...(level === "custom" ? [["custom", "Custom"]] : []),
      ]}
    />
  </Row>
  <Row
    label="Longest puzzle"
    for="cfgAccountMaxFactor"
    help="For networks that fail many logins."
  >
    <Select
      id="cfgAccountMaxFactor"
      class="w-full @2xl/row:w-48"
      options={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [n, n === 1 ? "The normal puzzle" : `${n}x the normal puzzle`])}
      bind:value={form.accountMaxFactor}
    />
  </Row>
  <Row
    label="Slow down attacks on the whole site"
    for="cfgAccountSitePressure"
    help="Longer puzzles for everyone while most logins fail."
  >
    <Switch id="cfgAccountSitePressure" bind:checked={form.accountSitePressure} />
  </Row>
  {@render disclosure("sec-thresholds", tuneShown, () => (tuneOpen = !tuneOpen), "Fine-tune thresholds", tuned ? `${tuned} changed` : "")}
</Group>
</div>
<Collapsible open={tuneShown} class="contents">
<CollapsibleContent id="sec-thresholds" class="scroll-mt-20">
<div class="flex flex-col gap-6">
{#each CHECK_GROUPS as group (group.id)}
<Group id="cfg-{group.id}" title={group.title}>
  {#each group.rows as row (row.id)}
    {@render limit(row)}
  {/each}
</Group>
{/each}
</div>
</CollapsibleContent>
</Collapsible>
<div id="sec-email" class="scroll-mt-20">
<Group id="cfgEmailChecks" title="Email checks">
  <EmailChecks />
</Group>
</div>
<div id="sec-proof" class="scroll-mt-20">
<Group id="cfgAccountProof" title="Sensitive changes">
  {@render proof()}
</Group>
</div>
<div id="sec-limits" class="scroll-mt-20">
<Group id="cfgAccountLimits" title="Code limits">
  <Row
    label="Refuse texts to premium-rate numbers"
    for="cfgAccountRefusePaid"
    help="These numbers bill you per text. Off, Cap only flags them."
  >
    <Switch id="cfgAccountRefusePaid" bind:checked={form.accountRefusePaid} />
  </Row>
  {#if limitsShown}
    {#each LIMIT_ROWS as row (row.id)}
      {@render limit(row)}
    {/each}
  {/if}
  {@render disclosure(undefined, limitsShown, () => (limitsOpen = !limitsOpen), "Sending limits", limitsChanged ? `${limitsChanged} changed` : "")}
</Group>
</div>
{/if}
{/if}

{#snippet disclosure(controls, open, toggle, label, note)}
  <div class="py-3">
    <button
      type="button"
      class="flex cursor-pointer items-center gap-1.5 rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      aria-expanded={open}
      aria-controls={controls}
      onclick={toggle}
    >
      <Icon name="right" size={12} class="transition-[rotate] duration-150 motion-reduce:transition-none {open ? 'rotate-90' : ''}" />
      {label}
      {#if note}<span class="text-faint-foreground tabular-nums">{note}</span>{/if}
    </button>
  </div>
{/snippet}

{#snippet limit(row)}
  {@const error = fieldsOf(row).map((k) => errors[`account.${k}`]).find(Boolean)}
  <Row label={row.label} help={row.help}>
    <div class="flex flex-col gap-1.5 @2xl/row:items-end">
      <div class="flex items-center gap-2 @2xl/row:w-[23rem]">
      <div class="flex flex-1 flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {#each fieldsOf(row) as part, i (part)}
          <span class="flex items-center gap-2">
            <div class="w-24 shrink-0">
              <Input
                id="cfgAccount-{part}"
                type="number"
                inputmode="numeric"
                min={ACCOUNT_LIMITS[part][1]}
                max={ACCOUNT_LIMITS[part][2]}
                class="tabular-nums"
                placeholder={String(ACCOUNT_LIMITS[part][0])}
                aria-label={NOUNS[part]}
                invalid={!!errors[`account.${part}`]}
                aria-describedby={error ? `cfgAccount-${row.id}-error` : undefined}
                bind:value={form.accountLimits[part]}
              />
            </div>
            <span class="whitespace-nowrap">{row.parts[i * 2 + 1]}</span>
          </span>
        {/each}
      </div>
        <span class="contents" inert={!changed(row)}>
          <Button size="sm" variant="ghost" class="shrink-0 transition-opacity duration-150 {changed(row) ? '' : 'opacity-0'}" onclick={() => reset(row)} aria-label="Reset {row.label.toLowerCase()} to the default">Reset</Button>
        </span>
      </div>
      {#if error}<p id="cfgAccount-{row.id}-error" class="text-sm text-destructive">{error}</p>{/if}
    </div>
  </Row>
{/snippet}

{#snippet proof()}
    <Row
      label="Ask for proof on these changes"
      help="Untrusted browsers need a code first."
    >
      <fieldset class="min-w-0 grid w-full grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-x-6 gap-y-2.5 @2xl/row:max-w-sm">
        <legend class="sr-only">Sensitive changes</legend>
        {#each Object.entries(SENSITIVE_EVENT_NAMES) as [id, name] (id)}
          <label class="flex min-w-0 cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox
              label={name}
              bind:checked={
                () => form.accountSensitive.includes(id),
                (on) =>
                  (form.accountSensitive = on
                    ? [...form.accountSensitive, id]
                    : form.accountSensitive.filter((x) => x !== id))
              }
            />
            <span class="min-w-0">{name}</span>
          </label>
        {/each}
      </fieldset>
    </Row>
    <Row
      label="Let a trusted network prove a sensitive change"
      for="cfgAccountNetworkProof"
      help="Someone at the same ISP could match it."
    >
      <Switch id="cfgAccountNetworkProof" bind:checked={form.accountNetworkProof} />
    </Row>
    <Row
      label="Trust browsers after a magic link or code"
      for="cfgAccountMailProof"
      help="A password thief may own the mailbox too."
    >
      <Switch id="cfgAccountMailProof" bind:checked={form.accountMailProof} />
    </Row>
    <Row
      label="Ask for a code when account checks time out"
      for="cfgAccountChallengeWhenSlow"
      help="A slow Valkey then asks every login for a code."
    >
      <Switch
        id="cfgAccountChallengeWhenSlow"
        bind:checked={form.accountChallengeWhenSlow}
      />
    </Row>
{/snippet}
