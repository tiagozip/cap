<script>
import { untrack } from "svelte";
import {
  Button,
  Checkbox,
  Icon,
  Input,
  Row,
  Segmented,
  Slider,
  Switch,
} from "../../components/cap/index.js";
import { SENSITIVE_EVENT_NAMES } from "../../lib/catalog.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import SlimCard from "../protection/SlimCard.svelte";
import { ACCOUNT_LIMITS, CODE_LIMIT_FIELDS, LIMIT_NOUNS } from "./form.js";
import {
  SENSITIVITY,
  sensitivityOf,
  THRESHOLD_FIELDS,
  thresholdAt,
} from "./sensitivity.js";

let { form = $bindable(), baseline, errors = {}, email } = $props();
const PUZZLES = ["accountMaxFactor", "accountSitePressure"];
const puzzlesShown = $derived(
  form.accountEnforce || PUZZLES.some((k) => form[k] !== baseline[k]),
);

const LIMIT_ROWS = [
  {
    id: "sends",
    label: "Hold sign-in links and codes for one account",
    hint: "Trusted browsers still get theirs",
    parts: ["sendsPerHour", "an hour or", "sendsPerDay", "a day"],
  },
  {
    id: "ipSends",
    label: "Hold sign-in links and codes from one IP",
    parts: ["ipSendsPerHour", "an hour, or for", "ipSendAccounts", "accounts"],
  },
  {
    id: "sms",
    label: "Most SMS codes an hour",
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
    hint: "Email still works",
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
        hint: "Counts accounts that don't exist, at the same failure rate",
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
        hint: "Only when that is ten times its usual number",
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
        hint: "Only when most failures are for unknown accounts",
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
        hint: "Large free providers are never counted",
        parts: ["domainSignups", "signups in an hour"],
      },
      {
        id: "signupSurge",
        label: "Flag a signup surge after",
        hint: "Or five times the usual rate, whichever is higher",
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
        hint: "For visitors without a device fingerprint",
        parts: ["networkBrowserAccounts", "accounts in a day"],
      },
      {
        id: "ipDayAccounts",
        label: "Flag an IP used by",
        parts: ["ipDayAccounts", "accounts in a day"],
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
        parts: ["riskyScore", "takeover, abuse or bot score"],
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

const fieldsOf = (row) => row.parts.filter((_, i) => i % 2 === 0);
const isDefault = (k) => Number(form.accountLimits[k]) === ACCOUNT_LIMITS[k][0];
const baseOf = (k) =>
  THRESHOLD_FIELDS.includes(k) && level !== "custom"
    ? thresholdAt(k, level)
    : ACCOUNT_LIMITS[k][0];
const changed = (row) =>
  fieldsOf(row).some((k) => Number(form.accountLimits[k]) !== baseOf(k));
const reset = (row) => {
  for (const k of fieldsOf(row)) form.accountLimits[k] = ACCOUNT_LIMITS[k][0];
};

const level = $derived(sensitivityOf(form.accountLimits));
const setLevel = (l) => {
  for (const k of THRESHOLD_FIELDS) form.accountLimits[k] = thresholdAt(k, l);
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

<div id="sec-sensitivity" class="scroll-mt-16 max-md:scroll-mt-28">
<SlimCard id="cfgAccounts" title="Sensitivity" icon="gauge">
  <Row label="Sensitivity to attacks">
    <Segmented
      class="w-full @2xl/row:max-w-sm"
      label="Sensitivity to attacks"
      bind:value={() => level, (l) => l !== "custom" && setLevel(l)}
      options={Object.entries(SENSITIVITY).filter(
        ([id]) => id !== "custom" || level === "custom",
      )}
    />
  </Row>
  {#if puzzlesShown}
  <Row label="Longest puzzle" hint="For networks that fail many logins">
    <div id="cfgAccountMaxFactor" class="flex w-full items-center gap-3 @2xl/row:max-w-sm">
      <Slider bind:value={form.accountMaxFactor} min={1} max={10} step={1} size="sm" thumbLabel="Longest puzzle, times the normal one" />
      <output class="w-9 shrink-0 text-end text-sm tabular-nums">{form.accountMaxFactor}×</output>
    </div>
  </Row>
  <Row
    label="Slow down attacks on the whole site"
    for="cfgAccountSitePressure"
  >
    <Switch id="cfgAccountSitePressure" bind:checked={form.accountSitePressure} />
  </Row>
  {/if}
  <Row
    label="Ask every login for a code when Valkey is slow"
    for="cfgAccountChallengeWhenSlow"
  >
    <Switch
      id="cfgAccountChallengeWhenSlow"
      bind:checked={form.accountChallengeWhenSlow}
    />
  </Row>
  <div>
    {@render disclosure("cfgThresholds", tuneShown, () => (tuneOpen = !tuneOpen), "Thresholds", tuned ? `${tuned} changed` : "")}
    <Unfold open={tuneShown} id="cfgThresholds" class="flex flex-col gap-6 border-t border-border pt-4 pb-2">
      {#each CHECK_GROUPS as group (group.id)}
        <section aria-labelledby="cfg-{group.id}">
          <h4 id="cfg-{group.id}" class="pb-1 text-sm font-semibold">{group.title}</h4>
          <div class="divide-y divide-border">
            {#each group.rows as row (row.id)}
              {@render limit(row)}
            {/each}
          </div>
        </section>
      {/each}
    </Unfold>
  </div>
</SlimCard>
</div>
{@render email()}
<div id="sec-proof" class="scroll-mt-16 max-md:scroll-mt-28">
<SlimCard id="cfgAccountProof" title="Sensitive changes" icon="lock">
  {@render proof()}
</SlimCard>
</div>
<div id="sec-limits" class="scroll-mt-16 max-md:scroll-mt-28">
<SlimCard id="cfgAccountLimits" title="Code limits" icon="hourglass">
  <Row
    label="Refuse texts to premium-rate numbers"
    for="cfgAccountRefusePaid"
  >
    <Switch id="cfgAccountRefusePaid" bind:checked={form.accountRefusePaid} />
  </Row>
  <div>
    {@render disclosure("sec-sending", limitsShown, () => (limitsOpen = !limitsOpen), "Sending limits", limitsChanged ? `${limitsChanged} changed` : "")}
    <Unfold open={limitsShown} id="sec-sending" class="divide-y divide-border border-t border-border">
      {#each LIMIT_ROWS as row (row.id)}
        {@render limit(row)}
      {/each}
    </Unfold>
  </div>
</SlimCard>
</div>

{#snippet disclosure(controls, open, toggle, label, note)}
    <button
      type="button"
      class="flex h-11 w-full cursor-pointer items-center gap-1.5 rounded-sm text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [@media(hover:hover)]:hover:text-foreground"
      aria-expanded={open}
      aria-controls={controls}
      onclick={toggle}
    >
      <Icon name="right" size={12} class="chevron {open ? 'rotate-90' : ''}" />
      {label}
      {#if note}<span class="text-faint-foreground tabular-nums">{note}</span>{/if}
    </button>
{/snippet}

{#snippet limit(row)}
  {@const error = fieldsOf(row).map((k) => errors[`account.${k}`]).find(Boolean)}
  <Row label={row.label} hint={row.hint}>
    <div class="flex w-full flex-col @2xl/row:max-w-sm">
      <div class="flex items-start gap-2">
      <div class="flex min-w-0 flex-1 flex-col gap-2 text-sm text-muted-foreground">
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
                aria-label={LIMIT_NOUNS[part]}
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
          <Button size="sm" variant="ghost" class="mt-0.5 -me-2.5 shrink-0 transition-opacity duration-150 {changed(row) ? '' : 'opacity-0'}" onclick={() => reset(row)} aria-label="Reset {row.label.toLowerCase()} to the default">Reset</Button>
        </span>
      </div>
      <Unfold open={!!error}><p id="cfgAccount-{row.id}-error" class="pt-1.5 text-sm text-destructive">{error}</p></Unfold>
    </div>
  </Row>
{/snippet}

{#snippet proof()}
    <Row
      label="Ask for proof on these changes"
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
    >
      <Switch id="cfgAccountNetworkProof" bind:checked={form.accountNetworkProof} />
      {#snippet below()}{#if form.accountNetworkProof}<p class="text-[13px] text-warning-ink">Someone on the same network could match it</p>{/if}{/snippet}
    </Row>
    <Row
      label="Trust browsers after a magic link or code"
      for="cfgAccountMailProof"
    >
      <Switch id="cfgAccountMailProof" bind:checked={form.accountMailProof} />
      {#snippet below()}{#if form.accountMailProof}<p class="text-[13px] text-warning-ink">A password thief may own the mailbox too</p>{/if}{/snippet}
    </Row>
{/snippet}
