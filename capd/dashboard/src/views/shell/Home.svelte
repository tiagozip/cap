<script>
import { Button, Empty, Icon, PageHeader } from "../../components/cap/index.js";
import { compact } from "../../lib/format.js";
import { canCreateKey } from "../../lib/me.svelte.js";
import { app, keyHref } from "../../lib/state.svelte.js";

const missing = $derived(app.route.error === "Key not found");
</script>

<PageHeader title="Site keys" bare={!app.route.error && !app.keysError} />

{#if app.route.error}
  <div class="grid flex-1 place-items-center p-6">
    <div class="flex w-full max-w-sm flex-col gap-6">
      <Empty class="py-0" art={missing ? "search" : "offline"} title={missing ? "This key doesn't exist" : "Couldn't open this key"}>
        {missing ? "Someone may have deleted it, or the link is wrong." : app.route.error}
        {#snippet action()}
          {#if !app.keys.length && canCreateKey()}
            <Button variant="primary" onclick={() => (app.createKeyOpen = true)}>Create site key</Button>
          {:else if !missing}
            <Button onclick={() => location.reload()}>Try again</Button>
          {/if}
        {/snippet}
      </Empty>
      {#if app.keys.length}
        <nav aria-label="Your site keys">
          <ul class="flex max-h-72 flex-col overflow-y-auto rounded-xl bg-card p-1 shadow-raised">
            {#each app.keys as k (k.siteKey)}
              <li>
                <a href={keyHref("activity", [], k.siteKey)} class="trail flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover">
                  <Icon name="key" size={15} class="shrink-0 text-muted-foreground" />
                  <span class="min-w-0 flex-1 truncate font-medium" title={k.name}>{k.name}</span>
                  {#if k.solvesLast24h}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{compact(k.solvesLast24h)} {k.solvesLast24h === 1 ? "solve" : "solves"} in 24h</span>{/if}
                </a>
              </li>
            {/each}
          </ul>
        </nav>
      {/if}
    </div>
  </div>
{:else if app.keysError}
  <div class="px-4 md:px-5"><Empty art="offline" title="Couldn't load your site keys">{app.keysError}</Empty></div>
{:else if !app.keys.length}
  {#if canCreateKey()}
    {#await import("./EmptyKeys.svelte") then { default: EmptyKeys }}<EmptyKeys />{/await}
  {:else}
    <div class="grid flex-1 place-items-center px-4 pb-16">
      <Empty art="keys" title="No site keys yet">Ask a project admin to give you access to a site key.</Empty>
    </div>
  {/if}
{/if}
