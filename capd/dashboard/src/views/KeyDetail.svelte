<script>
import { onMount, untrack } from "svelte";
import { Button, Empty, toast } from "../components/cap/index.js";
import Locked from "../components/cap/Locked.svelte";
import { dismissToast } from "../components/ui/toast.svelte.js";
import { recheck, watchReuse } from "../lib/ahead.js";
import { loadRuleNames } from "../lib/catalog.svelte.js";
import { here } from "../lib/me.svelte.js";
import { failed, loaded, pageId, pull } from "../lib/pages.svelte.js";
import { app, holdPlace, pageHref } from "../lib/state.svelte.js";
import BlockHost from "./accounts/BlockHost.svelte";
import { loadCustomSignals } from "./accounts/custom-signals.js";
import { GROUP_KINDS } from "./accounts/directory.js";
import {
  accountsOn,
  DIRECTORY_KINDS,
  keyTab,
  movedTo,
  viewOnly,
} from "./keyTabs.js";

const page = $derived(keyTab(app.route.tab));
const kind = $derived(
  app.route.id ? undefined : (DIRECTORY_KINDS[page] ?? GROUP_KINDS[page]),
);
const tab = $derived(pageId(page, app.route.id));
const retry = async (id) => {
  await pull(id);
  if (!failed[id]) return;
  const online = await fetch(location.pathname, { cache: "no-store" })
    .then((r) => r.ok)
    .catch(() => false);
  if (online) location.reload();
};

let drawn = $state(0);
let lost = $state(false);
let touched = false;
const NEWER = "newer-answers";

const redraw = () => {
  app.focusHeading = !!document
    .getElementById("main")
    ?.contains(document.activeElement);
  holdPlace();
  drawn += 1;
};

onMount(() =>
  watchReuse((found) => {
    lost = found === "failed";
    if (found !== "newer") return;
    if (!touched) {
      redraw();
      return;
    }
    toast({
      id: NEWER,
      message: "This page has newer data",
      lifetime: null,
      action: { label: "Refresh", run: redraw },
    });
  }),
);

$effect.pre(() => {
  app.route;
  untrack(() => {
    lost = false;
    touched = false;
    dismissToast(NEWER);
  });
});

const touch = () => {
  touched = true;
};

$effect.pre(() => {
  const to = movedTo(app.route);
  if (!to) return;
  history.replaceState(
    history.state,
    "",
    pageHref(
      `/keys/${app.route.siteKey}/${to.tab}${to.query ? `?${to.query}` : ""}`,
    ),
  );
  app.route = { ...app.route, tab: to.tab, query: to.query };
});

$effect(() => {
  if (!loaded[tab]) pull(tab);
});

$effect.pre(() => {
  here.siteKey = app.key?.siteKey ?? app.route.siteKey;
});

const LOCKS = new Set([
  "protection",
  "lists",
  "configuration",
  "account-settings",
]);
const locked = $derived(LOCKS.has(page) && viewOnly(page, app.key?.siteKey));

let signalsFor = null;
$effect(() => {
  const sk = app.key?.siteKey;
  if (sk && accountsOn(sk) && signalsFor !== sk) {
    signalsFor = sk;
    loadCustomSignals(sk);
  }
  loadRuleNames(sk);
});
</script>

<svelte:window
  onpointerdowncapture={touch}
  onkeydowncapture={touch}
  onwheelcapture={touch}
  ontouchstartcapture={touch}
/>

{#snippet notLoaded(retry)}
  <div class="flex flex-1 items-center justify-center p-6">
    <Empty art="offline" title="Couldn't load this page">
      Check your connection, then try again.
      {#snippet action()}
        <Button onclick={retry}>Try again</Button>
      {/snippet}
    </Empty>
  </div>
{/snippet}

{#if lost}
  {@render notLoaded(recheck)}
{/if}

{#key `${app.key.siteKey}/${page}/${app.route.id ?? ""}/${drawn}`}
  {#if loaded[tab]}
    {@const View = loaded[tab]}
    <div
      class="flex flex-1 flex-col {app.next ? 'pointer-events-none' : ''}"
      hidden={lost}
    >
      <Locked when={locked}><View {kind} /></Locked>
    </div>
  {:else if failed[tab]}
    {@render notLoaded(() => retry(tab))}
  {/if}
{/key}

<BlockHost />
