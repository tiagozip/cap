<script>
import Avatar from "../../components/Avatar.svelte";
import {
  Button,
  Empty,
  Icon,
  LoadError,
  Select,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt, until } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { me } from "../../lib/me.svelte.js";
import { samples } from "../../lib/samples.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { device } from "../../polish/instance-settings/device.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let {
  instance,
  browsers = $bindable(),
  filter = $bindable(),
  people,
  reload,
} = $props();

const directory = $derived(
  new Map(people.map((p) => [p.id, p.id === me.person?.id ? me.person : p])),
);
const choices = $derived([
  ["", "All users"],
  ...(filter === "unassigned" || browsers.rows?.some((s) => !s.personId)
    ? [["unassigned", "Without a user account"]]
    : []),
  ...Array.from(directory.values(), (p) => [
    p.id,
    p.name ? `${p.name} · ${p.email}` : p.email,
  ]),
]);
const owner = (s) =>
  directory.get(s.personId)?.name ||
  directory.get(s.personId)?.email ||
  s.person ||
  s.method ||
  "Unknown user";
const sessions = $derived(
  browsers.rows?.filter((s) =>
    instance
      ? !filter || (s.personId ?? "unassigned") === filter
      : s.personId === me.person?.id,
  ),
);
const others = $derived(
  instance ? [] : (sessions?.filter((s) => !s.current) ?? []),
);
const leaving = $derived(browsers.leaving);

const details = (s) => {
  const parts = [];
  if (s.seen) parts.push(`active ${ago(Date.parse(s.seen))}`);
  else if (s.created) parts.push(`signed in ${ago(Date.parse(s.created))}`);
  parts.push(`signs out in ${until(Date.parse(s.expires))}`);
  const text = parts.join(", ");
  return s.country ? text : text.charAt(0).toUpperCase() + text.slice(1);
};

const stamp = (s) =>
  [
    s.created && `Signed in ${fullFmt.format(new Date(s.created))}`,
    s.seen && `Last active ${fullFmt.format(new Date(s.seen))}`,
    `Signs out ${fullFmt.format(new Date(s.expires))}`,
  ]
    .filter(Boolean)
    .join("\n");

const end = async (gone) => {
  const tokens = gone.map((s) => s.token);
  browsers.leaving = new Set([...leaving, ...tokens]);
  const results = await Promise.all(
    tokens.map((session) =>
      api("POST", "/logout", { session, own: !instance }),
    ),
  );
  const ended = new Set(tokens.filter((_, i) => results[i]?.success));
  browsers.leaving = new Set([...leaving].filter((t) => !tokens.includes(t)));
  browsers.rows = browsers.rows.filter((s) => !ended.has(s.token));
  reload();
  return {
    failed: gone.length - ended.size,
    reason: results.find((r) => !r?.success)?.error,
  };
};

const revokeOthers = async () => {
  if (instance) return;
  const gone = others;
  const count = gone.length;
  const ok = await confirm({
    title: `Sign out ${count} other browsers?`,
    message:
      "Only your other browsers will be signed out. This browser stays signed in.",
    confirmText: "Sign out browsers",
    danger: true,
  });
  if (!ok || !count || leaving.size) return;
  const { failed, reason } = await end(gone);
  if (!failed) toast(`Signed out ${gone.length} other browsers`);
  else if (failed === gone.length)
    toast(reason || "Couldn't sign out those browsers", "error");
  else
    toast(
      `Signed out ${gone.length - failed} browsers, but ${failed} are still signed in`,
      "error",
    );
};

const revoke = async (s) => {
  if (s.current || leaving.has(s.token)) return;
  if (
    instance &&
    !(await confirm({
      title: `Sign out ${owner(s)}?`,
      message: `Only this session on ${device(s)?.name ?? "an unknown browser"} will end.`,
      confirmText: "Sign out",
      danger: true,
    }))
  )
    return;
  const { failed, reason } = await end([s]);
  if (failed) toast(reason || "Couldn't sign out that browser", "error");
  else toast("Browser signed out");
};
</script>

{#if instance}
  <div class="flex items-center justify-between gap-3 py-3">
    <Select aria-label="Filter sessions by user" size="sm" options={choices} bind:value={filter} />
    <Button size="sm" variant="ghost" icon aria-label="Refresh sessions" onclick={reload}><Icon name="refresh" size={16} /></Button>
  </div>
{/if}
<Ready data={sessions} sample={samples.sessions} error={browsers.error} empty={sessions?.length === 0}>
  {#snippet errorMessage()}
    <LoadError message={browsers.error} onretry={reload} />
  {/snippet}
  {#snippet emptyMessage()}
    <Empty art="devices" title="No active sessions" />
  {/snippet}
  {#snippet children(rows)}
    <ul class="@container flex flex-col divide-y divide-border" aria-label={instance ? "Active sessions" : "Signed-in browsers"}>
      {#each rows as s (s.token)}
        {@const current = s.current}
        {@const user = directory.get(s.personId)}
        {@const d = device(s)}
        {@const flag = flagUrl(s.country)}
        <li class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="flex min-h-14 items-center gap-3 py-3">
          {#if instance && user}
            <Avatar person={user} />
          {:else}
          <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/60 text-muted-foreground" aria-hidden="true">
            {#if d?.phone}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>
            {:else}
              <Icon name="monitor" size={16} />
            {/if}
          </span>
          {/if}
          <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-1 @2xl:flex-row @2xl:items-center">
            {#if instance}
              <div class="min-w-0 @2xl:w-60">
                <p class="truncate text-sm font-medium">{owner(s)}</p>
                {#if user?.name}<p class="truncate text-xs text-muted-foreground" title={user.email}>{user.email}</p>{/if}
              </div>
            {/if}
            <div class="min-w-0 flex-1">
              <p class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
                <span class="truncate">{d?.name ?? "Unknown browser"}</span>
                {#if s.method && (!instance || s.personId)}<span class="truncate text-xs font-normal text-muted-foreground">{s.method}</span>{/if}
                {#if current}<Tag tone="brand">This browser</Tag>{/if}
              </p>
              <p class="text-xs text-muted-foreground tabular-nums" title={stamp(s)}>
                {#if s.country}
                  <span class="whitespace-nowrap">{#if flag}<img src={flag} alt="" width="16" height="12" class="me-1.5 inline-block h-3 w-4 rounded-[2px] object-cover align-[-1px]" />{/if}{countryName(s.country.toUpperCase())},</span>
                {/if}
                {details(s)}
              </p>
            </div>
          </div>
          {#if !current}
            <Button
              variant="ghost"
              size="sm"
              class="-me-2.5 shrink-0 text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
              aria-label="Sign out {owner(s)} on {d?.name ?? 'unknown browser'}"
              progress="Signing out" loading={leaving.has(s.token)}
              onclick={() => revoke(s)}
            >
              Sign out
            </Button>
          {/if}
        </div></div></li>
      {/each}
    </ul>
    <Unfold open={others.length > 1}>
      <div class="flex justify-end py-3">
        <Button size="sm" progress="Signing out" loading={leaving.size > 1} onclick={revokeOthers}>Sign out other browsers</Button>
      </div>
    </Unfold>
  {/snippet}
</Ready>
