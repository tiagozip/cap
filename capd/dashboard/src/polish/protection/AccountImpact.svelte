<script>
import { Segmented } from "../../components/cap/index.js";
import Odometer from "../../components/cap/Odometer.svelte";
import { api } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { pageHref } from "../../lib/state.svelte.js";
import Avatar from "../../views/accounts/Avatar.svelte";
import { userName } from "../../views/accounts/profile.js";

let { rule, siteKey, ready = true, ahead = [], behind = [] } = $props();

const OUTCOMES = [
  ["allow", "Allowed", "var(--success)"],
  ["challenge", "Challenged", "var(--warning)"],
  ["deny", "Denied", "var(--destructive)"],
];
const WORDS = { allow: "allowed", challenge: "challenged", deny: "denied" };
const VERBS = {
  block: "Would have denied",
  allow: "Would have allowed",
  challenge: "Would have challenged",
  flag: "Would have flagged",
};
const RANGES = [
  ["24h", "24 hours"],
  ["7d", "7 days"],
  ["30d", "30 days"],
];

let range = $state("7d");
let data = $state(null);
let failed = $state("");
let loading = $state(false);
let seq = 0;

const focusId = $derived(rule.id ?? "draft-rule");
const payload = $derived(
  ready
    ? JSON.stringify({
        range,
        rules: [
          ...ahead,
          { ...rule, id: focusId, name: "This rule" },
          ...behind,
        ].map(({ stage, ...r }) => r),
      })
    : "",
);

$effect(() => {
  const body = payload;
  if (!body) return;
  const mine = ++seq;
  loading = true;
  const timer = setTimeout(async () => {
    const res = await api(
      "POST",
      `/keys/${siteKey}/rules/backtest`,
      JSON.parse(body),
    );
    if (mine !== seq) return;
    loading = false;
    if (!res || res.error || res.success === false) {
      failed = res?.error || "Couldn't replay past account events.";
      return;
    }
    failed = "";
    data = res;
  }, 400);
  return () => clearTimeout(timer);
});

const focus = $derived(data?.rules.find((r) => r.id === focusId));
const peak = $derived(
  Math.max(1, ...(data?.series ?? []).map((d) => d.changed)),
);
const others = $derived(
  (data?.rules ?? []).filter(
    (r) => r.id !== focusId && (r.decided || r.was || r.changed),
  ),
);
const skippedText = (r) =>
  [
    ...new Set(
      r.skipped.map((s) => `${s.label.toLowerCase()}, as it ${s.reason}`),
    ),
  ].join("; ");
const shortDay = (ms) =>
  new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
const signed = (n) =>
  n > 0 ? `+${compact(n)}` : n < 0 ? `−${compact(-n)}` : "no change";
</script>

<section class="flex flex-col gap-3 rounded-xl bg-muted/60 p-3.5 shadow-[inset_0_0_0_1px_var(--border)]" aria-labelledby="accountImpactTitle" aria-live="polite" aria-busy={loading}>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 id="accountImpactTitle" class="text-xs text-muted-foreground">Replayed on past account events</h3>
    <Segmented label="Range" size="sm" bind:value={range} options={RANGES} />
  </div>

  {#if !ready}
    <p class="text-sm text-muted-foreground">Finish the conditions to see what this rule would have changed.</p>
  {:else if failed && !data}
    <p class="text-sm text-pretty text-muted-foreground">{failed}</p>
  {:else if !data}
    <p class="min-h-5 text-sm text-muted-foreground">Replaying past account events</p>
  {:else if !data.events}
    <p class="text-sm text-muted-foreground">No account events in the last {RANGES.find(([id]) => id === range)[1]}.</p>
  {:else}
    <div class="flex flex-col gap-3 motion-safe:transition-opacity motion-safe:duration-200 {loading ? 'opacity-60' : ''}">
      {#if focus}
        <p class="text-sm text-pretty">
          {#if !focus.replayed}
            <span class="text-muted-foreground">Stored events can't replay any condition of this rule.</span>
          {:else if !focus.enabled}
            Would match <Odometer class="font-medium" value={focus.matched} format={compact} /> of {compact(data.events)} account events if on
          {:else}
            {VERBS[focus.action]}
            <Odometer class="font-medium" value={focus.decided} format={compact} />
            of {compact(data.events)} account events<span class="text-muted-foreground">{focus.matched > focus.decided ? `, and earlier rules decide ${compact(focus.matched - focus.decided)} more it matches` : ""}</span>
          {/if}
        </p>
      {/if}

      <dl class="grid grid-cols-3 gap-2">
        {#each OUTCOMES as [key, label, tone] (key)}
          {@const delta = data.after[key] - data.before[key]}
          <div class="flex min-w-0 flex-col gap-0.5 rounded-lg bg-card p-2.5 shadow-[0_0_0_1px_var(--border)]">
            <dt class="text-xs text-muted-foreground">{label}</dt>
            <dd class="text-base font-medium tabular-nums"><Odometer value={data.after[key]} format={compact} /></dd>
            <dd class="text-xs tabular-nums" style:color={delta ? tone : undefined}>
              <span class={delta ? "" : "text-faint-foreground"}>{signed(delta)}</span>
              {#if delta}<span class="text-muted-foreground">{" "}from {compact(data.before[key])}</span>{/if}
            </dd>
          </div>
        {/each}
      </dl>

      {#if data.changed}
        <p class="text-xs text-pretty text-muted-foreground">
          {data.moves.map((m) => `${compact(m.n)} ${m.n === 1 ? "event goes" : "events go"} from ${WORDS[m.from]} to ${WORDS[m.to]}`).join(", ")}, across {compact(data.users)} {data.users === 1 ? "user" : "users"}.
        </p>
        <div>
          <div class="flex h-10 items-end gap-[3px]" aria-hidden="true">
            {#each data.series as d (d.day)}
              <span class="relative h-full flex-1 overflow-hidden rounded-[3px] bg-muted-foreground/10" title="{shortDay(d.day)}: {d.changed.toLocaleString()} changed">
                <span
                  class="absolute inset-0 origin-bottom bg-foreground/70 motion-safe:transition-[scale] motion-safe:duration-300 motion-safe:ease-(--ease-out)"
                  style:scale="1 {d.changed ? Math.max(0.06, d.changed / peak) : 0}"
                ></span>
              </span>
            {/each}
          </div>
          <div class="mt-1 flex justify-between text-[11px] text-faint-foreground tabular-nums" aria-hidden="true">
            <span>{shortDay(data.series[0].day)}</span>
            <span>Today</span>
          </div>
        </div>
      {:else}
        <p class="text-xs text-muted-foreground">No account event changes outcome.</p>
      {/if}

      {#if data.samples.users.length}
        <ul class="-mx-1 flex flex-col">
          {#each data.samples.users.slice(0, 5) as u (u.account)}
            <li>
              <a href={pageHref(`/keys/${siteKey}/users/${u.account}`)} class="trail flex min-w-0 items-center gap-2 rounded-md px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover">
                <Avatar text={u.label} account={u.account} />
                <span class="min-w-0 flex-1 truncate text-[13px]" title="{userName(u.label, u.account)}, {u.account}">{userName(u.label, u.account)}</span>
                <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(u.n)} {u.n === 1 ? "event" : "events"} {WORDS[u.from]} to {WORDS[u.to]}, {ago(u.last)}</span>
              </a>
            </li>
          {/each}
        </ul>
      {/if}

      {#if others.length || data.removed.some((r) => r.was)}
        <table class="w-full text-xs">
          <caption class="sr-only">Events each rule decides now and before</caption>
          <thead class="text-faint-foreground">
            <tr>
              <th scope="col" class="pb-1 text-left font-normal">Other rules</th>
              <th scope="col" class="pb-1 text-right font-normal">Decides</th>
              <th scope="col" class="pb-1 text-right font-normal">Before</th>
            </tr>
          </thead>
          <tbody>
            {#each others as r (r.id)}
              <tr>
                <td class="max-w-0 truncate py-0.5 pe-3" title={r.name}>{r.name}{#if !r.enabled}<span class="text-muted-foreground">, off</span>{/if}</td>
                <td class="py-0.5 text-right tabular-nums">{compact(r.decided)}</td>
                <td class="py-0.5 ps-3 text-right text-muted-foreground tabular-nums">{r.was == null ? "New" : compact(r.was)}</td>
              </tr>
            {/each}
            {#each data.removed.filter((r) => r.was) as r (r.id)}
              <tr>
                <td class="max-w-0 truncate py-0.5 pe-3 text-muted-foreground" title={r.name}>{r.name}, removed</td>
                <td class="py-0.5 text-right tabular-nums">0</td>
                <td class="py-0.5 ps-3 text-right text-muted-foreground tabular-nums">{compact(r.was)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      {/if}

      {#if focus?.skipped.length}
        <p class="text-xs text-pretty text-muted-foreground">Left out of the replay: {skippedText(focus)}. The counts cover the rest of the rule.</p>
      {/if}
      {#if data.rules.some((r) => r.id !== focusId && r.enabled && r.skipped.length)}
        <p class="text-xs text-pretty text-faint-foreground">Some other rules check things stored events don't keep, so the replay leaves those conditions out.</p>
      {/if}
      {#if failed}
        <p class="text-xs text-destructive" role="alert">{failed}</p>
      {/if}
    </div>
  {/if}
</section>
