<script>
import Avatar from "../../components/Avatar.svelte";
import {
  Button,
  Empty,
  Icon,
  LoadError,
  Tag,
} from "../../components/cap/index.js";
import { api, signOut } from "../../lib/api.js";
import { ago, fullFmt, until } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { me } from "../../lib/me.svelte.js";
import { samples } from "../../lib/samples.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { device } from "../../polish/instance-settings/device.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { of = null, browsers = $bindable(), people, reload } = $props();

const named = $derived(of === "all");

const directory = $derived(
  new Map(people.map((p) => [p.id, p.id === me.person?.id ? me.person : p])),
);
const owner = (s) =>
  directory.get(s.personId)?.name ||
  directory.get(s.personId)?.email ||
  s.person ||
  s.method ||
  "Unknown user";
const sessions = $derived(
  browsers.rows?.filter((s) => named || s.personId === (of ?? me.person?.id)),
);
const others = $derived(of ? [] : (sessions?.filter((s) => !s.current) ?? []));
const leaving = $derived(browsers.leaving);

const stamp = (s) =>
  [
    s.created && `Signed in ${fullFmt.format(new Date(s.created))}`,
    s.seen && `Last active ${fullFmt.format(new Date(s.seen))}`,
    s.personId && s.method && `Signed in with ${s.method}`,
    `Signs out ${fullFmt.format(new Date(s.expires))}`,
  ]
    .filter(Boolean)
    .join("\n");

const end = async (gone) => {
  const tokens = gone.map((s) => s.token);
  browsers.leaving = new Set([...leaving, ...tokens]);
  const results = await Promise.all(
    tokens.map((session) =>
      api("POST", "/logout", {
        session,
        own: !of && !!me.person,
      }),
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
  if (leaving.has(s.token)) return;
  if (s.current) return signOut({ revoke: true });
  const { failed, reason } = await end([s]);
  if (failed) toast(reason || "Couldn't sign out that browser", "error");
};
</script>

<Ready data={sessions} sample={samples.sessions} error={browsers.error} empty={sessions?.length === 0}>
  {#snippet errorMessage()}
    <LoadError what="sessions" message={browsers.error} onretry={reload} />
  {/snippet}
  {#snippet emptyMessage()}
    <Empty variant="panel" art="devices" title="No active sessions" />
  {/snippet}
  {#snippet children(rows)}
    <div class="sessions" class:named>
    <div class="heads" aria-hidden="true">
      <span></span>
      <span>{named ? "User" : "Browser"}</span>
      <span>Location</span>
      <span>Last active</span>
      <span>Signs out in</span>
      <span></span>
    </div>
    <ul class="flex flex-col divide-y divide-border" aria-label={of ? "Active sessions" : "Signed-in browsers"}>
      {#each rows as s (s.token)}
        {@const user = directory.get(s.personId)}
        {@const d = device(s)}
        {@const browser = d?.name ?? "Unknown browser"}
        {@const flag = flagUrl(s.country)}
        {@const seen = s.seen ?? s.created}
        <li class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="row" title={stamp(s)}>
          <span class="mark" aria-hidden="true">
            {#if named && user}
              <Avatar person={user} />
            {:else}
              <Icon name={d?.phone ? "phone" : "monitor"} size={16} />
            {/if}
          </span>
          <div class="who">
            <div class="flex min-w-0 items-center gap-2">
              <span class="truncate font-medium text-foreground">{named ? owner(s) : browser}</span>
              {#if s.current}<Tag tone="brand">This browser</Tag>{/if}
            </div>
            {#if named}<span class="truncate text-xs text-muted-foreground">{browser}</span>{/if}
          </div>
          <dl class="facts">
            <div class="place">
              {#if s.country}
                <div><dt>Location</dt><dd class="truncate">{#if flag}<img src={flag} alt="" width="16" height="12" class="me-1.5 inline-block h-3 w-4 rounded-[2px] object-cover align-[-1px]" />{/if}{countryName(s.country.toUpperCase())}</dd></div>
              {/if}
              {#if s.ip}<div class="ip"><dt>IP address</dt><dd class="[overflow-wrap:anywhere] tabular-nums">{s.ip}</dd></div>{/if}
            </div>
            <div><dt>Last active</dt><dd class="tabular-nums">{seen ? ago(Date.parse(seen)) : ""}</dd></div>
            <div><dt>Signs out in</dt><dd class="tabular-nums">{until(Date.parse(s.expires))}</dd></div>
          </dl>
          <div class="act">
            <Button
              size="sm"
              aria-label={s.current ? "Sign out this browser" : `Sign out ${owner(s)} on ${browser}`}
              progress="Signing out" loading={leaving.has(s.token)}
              onclick={() => revoke(s)}
            >
              Sign out
            </Button>
          </div>
        </div></div></li>
      {/each}
    </ul>
    </div>
    <Unfold open={others.length > 1}>
      <div class="flex justify-end py-3">
        <Button size="sm" progress="Signing out" loading={leaving.size > 1} onclick={revokeOthers}>Sign out other browsers</Button>
      </div>
    </Unfold>
  {/snippet}
</Ready>

<style>
  .sessions {
    container-type: inline-size;
  }

  .named {
    --mark: 1.75rem;
  }

  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    column-gap: 0.75rem;
    row-gap: 0.5rem;
    align-items: center;
    padding-block: 0.75rem;
  }

  .mark {
    display: grid;
    min-width: 1rem;
    place-items: center;
    color: var(--muted-foreground);
  }

  .who {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .facts {
    display: grid;
    grid-row: 2;
    grid-column: 2 / -1;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 0.25rem 1rem;
    font-size: 0.75rem;
  }

  .facts div {
    display: contents;
  }

  dt,
  .heads {
    color: var(--muted-foreground);
  }

  .heads {
    display: none;
  }

  .act {
    display: flex;
    justify-content: flex-end;
  }

  @container (width >= 38rem) {
    .heads,
    .row {
      display: grid;
      grid-template-columns: var(--mark, 1rem) minmax(0, 1fr) 10rem 5.5rem 5.5rem 4.75rem;
      column-gap: 0.75rem;
      align-items: center;
    }

    .heads {
      height: 2.25rem;
      border-bottom: 1px solid var(--border);
      font-size: 0.75rem;
    }

    .row {
      min-height: 3.5rem;
      padding-block: 0.5rem;
    }

    .facts {
      display: contents;
      font-size: inherit;
    }

    .facts > div {
      display: block;
      min-width: 0;
    }

    .place > div {
      display: block;
    }

    .ip {
      color: var(--muted-foreground);
      font-size: 0.75rem;
    }

    dt {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
  }
</style>
