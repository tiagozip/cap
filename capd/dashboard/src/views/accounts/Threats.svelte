<script>
import { Button } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { Card } from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { go } from "../../lib/state.svelte.js";
import { signalName } from "../explore/fields.js";
import { drill } from "./profile.js";

let {
  login,
  signup,
  risk,
  error,
  onretry,
  siteKey,
  range,
  status = $bindable(null),
} = $props();

const STUFFING = [
  "signal:credential_stuffing",
  "account:site_under_attack",
  "account:site_stuffing",
];

const TAKEOVER = {
  "signal:impossible_travel": "impossible travel",
  "account:account_many_failures": "repeated wrong passwords",
  "account:new_network_after_failures": "new network after failures",
  "signal:new_country": "new country",
  "signal:new_device": "new device",
  "signal:new_isp": "new network",
};
const STRONG = [
  "signal:impossible_travel",
  "account:account_many_failures",
  "account:new_network_after_failures",
];
const FAKE = [
  "signal:account_ring",
  "signal:generated_email",
  "signal:disposable_email_domain",
  "signal:fraudulent_email_domain",
  "signal:multiple_aliases_per_email",
  "signal:multiple_accounts_per_device",
  "account:ip_many_signups",
  "signal:low_quality_email",
  "signal:invalid_email",
];

const plural = (n, one, many = `${one}s`) =>
  `${compact(n)} ${n === 1 ? one : many}`;
const pick = (signals, ids) => (signals ?? []).filter((s) => ids.includes(s.v));

const stuffing = $derived.by(() => {
  if (!login) return null;
  const hits = pick(login.signals, STUFFING);
  const attack = login.attack ?? {};
  const n = attack.n || Math.max(0, ...hits.map((s) => s.n));
  if (!n) return { n: 0 };
  const users = Math.max(0, ...hits.map((s) => s.accounts ?? 0));
  return {
    n,
    now: attack.now,
    note: attack.now
      ? `${compact(attack.now)} in 15 minutes`
      : users
        ? `${plural(users, "user")} targeted`
        : "Flagged logins",
    unit: n === 1 ? "login" : "logins",
    onclick: () =>
      drill([
        "type:account",
        "action:login",
        `flag:${STUFFING.join(",")}`,
        `range:${range}`,
      ]),
  };
});

const takeover = $derived.by(() => {
  if (!login || !risk) return null;
  const threshold = risk.threshold ?? 70;
  const users = (risk.users ?? []).filter(
    (u) => (u.risk_ato ?? 0) >= threshold,
  );
  const strong = pick(login.signals, STRONG)
    .filter((s) => s.accounts)
    .sort((a, b) => b.accounts - a.accounts);
  if (!users.length && !strong.length) return { n: 0 };
  const lead = strong[0];
  return {
    n: lead?.accounts ?? users.length,
    unit: lead ? (lead.accounts === 1 ? "user" : "users") : "top users",
    note: lead
      ? `${TAKEOVER[lead.v][0].toUpperCase()}${TAKEOVER[lead.v].slice(1)}`
      : `Takeover score ${threshold}+`,
    title: strong
      .slice(1)
      .map((s) => `${plural(s.accounts, "user")} with ${TAKEOVER[s.v]}`)
      .join(", "),
    onclick: () => {
      if (lead)
        return drill([
          "type:account",
          "action:login",
          `flag:${lead.v}`,
          `range:${range}`,
        ]);
      go(`/keys/${siteKey}/users?preset=risky`);
    },
  };
});

const fake = $derived.by(() => {
  if (!signup) return null;
  const hits = pick(signup.signals, FAKE)
    .filter((s) => s.accounts)
    .sort((a, b) => b.accounts - a.accounts);
  if (!hits.length) return { n: 0 };
  return {
    n: hits[0].accounts,
    unit: hits[0].accounts === 1 ? "user" : "users",
    note: signalName(hits[0].v),
    title: hits
      .slice(0, 3)
      .map((s) => signalName(s.v))
      .join(", "),
    onclick: () =>
      drill([
        "type:account",
        "action:signup:attempt",
        `flag:${hits[0].v}`,
        `range:${range}`,
      ]),
  };
});

const threats = $derived([
  ["Credential stuffing", stuffing],
  ["Possible takeover", takeover],
  ["Suspicious signups", fake],
]);
const ready = $derived(threats.every(([, t]) => t));
const partial = $derived(threats.some(([, t]) => t));
$effect(() => {
  status = stuffing?.now
    ? "live"
    : ready
      ? threats.some(([, t]) => t.n)
        ? "seen"
        : "clear"
      : null;
});
</script>

<section class="min-w-0" aria-label="Threats">
  {#if error && !partial}
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-popover px-4 py-3" role="status">
      <Icon name="info" size={16} class="shrink-0 text-muted-foreground" />
      <p class="min-w-0 flex-1 text-sm text-pretty text-muted-foreground">Couldn't check for attacks. {error.replace(/\.+$/, "")}.</p>
      <Button size="sm" variant="secondary" onclick={onretry}>Try again</Button>
    </div>
  {:else if !partial && !error}
    <div class="h-[5.25rem] animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-busy="true"></div>
  {:else}
    <Card variant="layered">
    <div class="grid gap-1 sm:grid-cols-3">
      {#each threats as [label,t] (label)}
        {#if t}
        {#snippet content()}
          <span class="flex min-w-0 items-center gap-1 text-sm font-medium">{label}{#if t.onclick}<Icon name="right" size={13} class="shrink-0 text-muted-foreground" />{/if}</span>
          <span class="min-w-0 text-xs text-muted-foreground sm:order-3">{t.n ? t.note : "Not seen"}</span>
          <span class="col-start-2 row-span-2 row-start-1 self-center text-end sm:order-2 sm:text-start"><span class="text-xl font-semibold tabular-nums {t.now ? 'text-destructive' : t.n ? '' : 'text-faint-foreground'}">{compact(t.n)}</span>{#if t.unit}{" "}<span class="text-xs text-muted-foreground">{t.unit}</span>{/if}</span>
        {/snippet}
        {#if t.onclick}<button type="button" class="grid cursor-pointer grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-lg bg-background px-4 py-3 text-start outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring sm:flex sm:flex-col sm:items-start sm:[&>span]:self-start [@media(hover:hover)]:hover:bg-background/60" title={t.title || 'View matching activity'} onclick={t.onclick}>{@render content()}</button>
        {:else}<div class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-lg bg-background px-4 py-3 sm:flex sm:flex-col sm:items-start sm:[&>span]:self-start">{@render content()}</div>{/if}
        {:else}
          <div class="flex flex-col gap-1 rounded-lg bg-background px-4 py-3"><span class="text-sm font-medium">{label}</span><span class="text-xs text-muted-foreground" role="status">{error ? "Unavailable" : "Loading"}</span>{#if error}<Button size="sm" variant="ghost" class="-ms-2 w-fit" onclick={onretry}>Try again</Button>{/if}</div>
        {/if}
      {/each}
    </div>
    </Card>
  {/if}
</section>
