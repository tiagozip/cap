<script>
import { onMount } from "svelte";
import { Button, Empty } from "../components/cap/index.js";
import { loadRuleNames } from "../lib/catalog.svelte.js";
import { app, pageHref } from "../lib/state.svelte.js";
import BlockHost from "./accounts/BlockHost.svelte";
import { loadCustomSignals } from "./accounts/custom-signals.js";
import {
  accountsOn,
  DETAIL_VIEWS,
  DIRECTORY_KINDS,
  keyTab,
  MOVED,
} from "./keyTabs.js";

const VIEWS = {
  activity: () => import("./activity/Activity.svelte"),
  events: () => import("./events/Events.svelte"),
  gate: () => import("./gate/Gate.svelte"),
  explore: () => import("./explore/Explore.svelte"),
  accounts: () => import("./accounts/Accounts.svelte"),
  users: () => import("./accounts/UserProfile.svelte"),
  devices: () => import("./accounts/DeviceProfile.svelte"),
  directory: () => import("./accounts/Directory.svelte"),
  review: () => import("./accounts/Review.svelte"),
  signals: () => import("./accounts/Signals.svelte"),
  ip: () => import("./accounts/IpProfile.svelte"),
  clusters: () => import("./accounts/Clusters.svelte"),
  cluster: () => import("./accounts/ClusterDetail.svelte"),
  signal: () => import("./accounts/SignalDetail.svelte"),
  lists: () => import("./accounts/ListsIndex.svelte"),
  list: () => import("./accounts/ListDetail.svelte"),
  protection: () => import("./protection/Protection.svelte"),
  configuration: () => import("./config/Configuration.svelte"),
  project: () => import("./config/Configuration.svelte"),
  "account-settings": () => import("./config/Configuration.svelte"),
  audit: () => import("./audit/Audit.svelte"),
};

const page = $derived(keyTab(app.route.tab));
const kind = $derived(app.route.id ? undefined : DIRECTORY_KINDS[page]);
const tab = $derived(
  kind ? "directory" : app.route.id ? (DETAIL_VIEWS[page] ?? page) : page,
);
const stale = $derived(
  app.loadingKey &&
    app.route.view === "key" &&
    app.route.siteKey !== app.key?.siteKey,
);
const views = $state({});

const failed = $state({});

const load = (id) => {
  failed[id] = false;
  return VIEWS[id]?.()
    .then(({ default: View }) => {
      views[id] = View;
    })
    .catch(() => {
      failed[id] = true;
    });
};

$effect.pre(() => {
  const to = MOVED[app.route.tab];
  if (!to || app.route.id) return;
  history.replaceState(
    null,
    "",
    pageHref(`/keys/${app.route.siteKey}/${to.tab}?show=${to.hash}`),
  );
  app.route = { ...app.route, tab: to.tab };
});

$effect(() => {
  if (!views[tab]) load(tab);
});

let signalsFor = null;
$effect(() => {
  const sk = app.key?.siteKey;
  if (sk && accountsOn(sk) && signalsFor !== sk) {
    signalsFor = sk;
    loadCustomSignals(sk);
  }
  loadRuleNames(sk);
});

onMount(() => {
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1200));
  idle(() => {
    for (const id of Object.keys(VIEWS)) if (!views[id]) load(id);
  });
});
</script>

{#key `${app.key.siteKey}/${page}/${app.route.id ?? ""}`}
  {#if views[tab]}
    {@const View = views[tab]}
    <div class="kd-view flex flex-1 flex-col" class:stale aria-busy={stale || undefined}>
      <View {kind} />
    </div>
  {:else if failed[tab]}
    <div class="flex flex-1 items-center justify-center p-6">
      <Empty art="offline" title="Couldn't load this page">
        Check your connection, then try again.
        {#snippet action()}
          <Button onclick={() => load(tab)}>Try again</Button>
        {/snippet}
      </Empty>
    </div>
  {/if}
{/key}

<BlockHost />

<style>
  .kd-view.stale {
    opacity: 0.55;
    pointer-events: none;
  }

  @media (prefers-reduced-motion: no-preference) {
    .kd-view {
      transition: opacity 160ms ease-out;
    }

    .kd-view.stale {
      transition: opacity 240ms ease-out 150ms;
    }
  }
</style>
