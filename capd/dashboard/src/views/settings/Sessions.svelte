<script>
import {
  Button,
  Empty,
  Icon,
  LoadError,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt, until } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { samples } from "../../lib/samples.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { device } from "../../polish/instance-settings/device.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let sessions = $state(recall("/settings/sessions") ?? null);
let error = $state("");

const currentHash = (() => {
  try {
    return JSON.parse(localStorage.getItem("cap_auth"))?.hash || "";
  } catch {
    return "";
  }
})();
const isCurrent = (s) => !!currentHash && currentHash.endsWith(s.token);

const load = async () => {
  const r = await api("GET", "/settings/sessions");
  if (!Array.isArray(r)) {
    error = r?.error || "Couldn't load sessions";
    return;
  }
  error = "";
  sessions = r.toSorted((a, b) => isCurrent(b) - isCurrent(a));
};

load();
$effect(() => {
  if (sessions) remember("/settings/sessions", $state.snapshot(sessions));
});

const others = $derived(sessions?.filter((s) => !isCurrent(s)) ?? []);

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

let leaving = $state(new Set());
const end = async (gone) => {
  const tokens = gone.map((s) => s.token);
  leaving = new Set([...leaving, ...tokens]);
  const results = await Promise.all(
    tokens.map((session) => api("POST", "/logout", { session })),
  );
  const ended = new Set(tokens.filter((_, i) => results[i]?.success));
  leaving = new Set([...leaving].filter((t) => !tokens.includes(t)));
  sessions = sessions.filter((s) => !ended.has(s.token));
  return {
    failed: gone.length - ended.size,
    reason: results.find((r) => !r?.success)?.error,
  };
};

const revokeOthers = async () => {
  const count = others.length;
  const ok = await confirm({
    title: `Sign out ${count} other browsers?`,
    message: "They need the admin key to sign in again.",
    confirmText: "Sign out browsers",
    danger: true,
  });
  if (!ok || !others.length || leaving.size) return;
  const gone = others;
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
  if (leaving.has(s.token)) return;
  const { failed, reason } = await end([s]);
  if (failed) toast(reason || "Couldn't sign out that browser", "error");
  else toast("Browser signed out");
};
</script>

<Ready data={sessions} sample={samples.sessions} {error} empty={sessions?.length === 0}>
  {#snippet errorMessage()}
    <LoadError message={error} onretry={load} />
  {/snippet}
  {#snippet emptyMessage()}
    <Empty art="devices" title="No one is signed in" />
  {/snippet}
  {#snippet children(rows)}
    <ul class="@container flex flex-col divide-y divide-border" aria-label="Signed-in browsers">
      {#each rows as s (s.token)}
        {@const current = isCurrent(s)}
        {@const d = device(s)}
        {@const flag = flagUrl(s.country)}
        <li class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="flex min-h-13 items-center gap-3 py-2.5">
          <span class="flex shrink-0 text-muted-foreground" aria-hidden="true">
            {#if d?.phone}
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>
            {:else}
              <Icon name="monitor" size={16} />
            {/if}
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-x-6 gap-y-0.5 @2xl:flex-row @2xl:items-baseline">
            <p class="flex min-w-0 items-center gap-2 text-sm font-medium @2xl:min-w-60">
              {#if d}
                <span class="truncate">{d.name}</span>
              {:else}
                <code class="truncate font-mono text-sm">{s.token}</code>
              {/if}
              {#if current}<Tag tone="brand">This browser</Tag>{/if}
            </p>
            <p class="min-w-0 text-sm text-muted-foreground tabular-nums" title={stamp(s)}>
              {#if s.country}
                <span class="whitespace-nowrap">{#if flag}<img src={flag} alt="" width="16" height="12" class="me-1.5 inline-block h-3 w-4 rounded-[2px] object-cover align-[-1px]" />{/if}{countryName(s.country.toUpperCase())},</span>
              {/if}
              {details(s)}
            </p>
          </div>
          {#if !current}
            <Button
              variant="ghost"
              size="sm"
              class="-me-2.5 shrink-0 text-muted-foreground [@media(hover:hover)]:hover:text-foreground"
              aria-label="Sign out {d?.name ?? 'session'} {s.token}"
              loading={leaving.has(s.token)}
              onclick={() => revoke(s)}
            >
              Sign out
            </Button>
          {/if}
        </div></div></li>
      {/each}
    </ul>
    <Unfold open={others.length > 1}>
      <div class="flex justify-end py-2.5">
        <Button size="sm" loading={leaving.size > 1} onclick={revokeOthers}>Sign out other browsers</Button>
      </div>
    </Unfold>
  {/snippet}
</Ready>
