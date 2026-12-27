<script>
import { onMount, untrack } from "svelte";
import { Button, Icon, Tip } from "../../components/cap/index.js";
import { pageHref } from "../../lib/state.svelte.js";
import Section from "../accounts/Section.svelte";
import PanelModal from "./PanelModal.svelte";
import PanelNodes from "./PanelNodes.svelte";
import { PanelView } from "./panels.svelte.js";

let { siteKey, panel, account, place } = $props();

const view = untrack(() => new PanelView(siteKey, panel, account, place));
let loading = $state(false);

async function load() {
  loading = true;
  await view.load();
  loading = false;
}
onMount(() => {
  if (!view.fresh) load();
});

const host = $derived(
  URL.canParse(panel.url) ? new URL(panel.url).host : panel.url,
);

$effect(() => {
  if (!view.refresh) return;
  const timer = setInterval(() => {
    if (!document.hidden && !view.busy && !view.open) view.load();
  }, view.refresh * 1000);
  return () => clearInterval(timer);
});
</script>

<Section title={panel.name}>
  {#snippet mark()}
    <Tip>
      {#snippet content()}{panel.name} is a panel from {host}{/snippet}
      {#snippet children(props)}<a {...props} href={pageHref(`/keys/${siteKey}/project?section=panels`)} class="-m-1 grid size-6 place-items-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" aria-label="{panel.name} is a panel from {host}. Open panel settings"><Icon name="info" size={14} /></a>{/snippet}
    </Tip>
  {/snippet}
  {#snippet aside()}<Button size="sm" variant="ghost" icon class="-me-2 text-muted-foreground" aria-label="Refresh {panel.name}" title="Refresh" disabled={loading} onclick={load}><Icon name="refresh" size={14} /></Button>{/snippet}
  <div class="@container/panel min-w-0" style:min-height={view.body || view.error ? null : `${view.height}px`} bind:offsetHeight={() => 0, (px) => (view.height = px)} aria-busy={loading}>
    {#if view.error}
      <div class="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p class="flex items-center gap-2 text-destructive" role="alert"><Icon name="alert" size={14} />{view.error}</p>
      </div>
    {:else if view.body?.length}
      <PanelNodes nodes={view.body} {view} class="gap-4" />
    {:else if view.body}
      <p class="text-sm text-muted-foreground">Nothing to show for this user</p>
    {/if}
  </div>
</Section>

{#if view.modal}<PanelModal {view} />{/if}
