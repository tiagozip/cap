<script>
import { onMount, tick, untrack } from "svelte";
import { Failed } from "./components/cap/index.js";
import NotchFilter from "./components/cap/NotchFilter.svelte";
import ScrollThumb from "./components/cap/ScrollThumb.svelte";
import Toasts from "./components/Toasts.svelte";
import {
  Sidebar as KSidebar,
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "./components/ui/index.js";
import { toast } from "./components/ui/toast.svelte.js";
import { wantLabels } from "./lib/account-labels.svelte.js";
import { prepare, prepareAll, watchReads } from "./lib/ahead.js";
import { fadeArrivals } from "./lib/arrive.js";
import { settleFrame } from "./lib/frame.js";
import { sinceActed } from "./lib/loading.svelte.js";
import {
  failed,
  loaded,
  pull,
  pullAll,
  ready,
  warm,
} from "./lib/pages.svelte.js";
import { quiet } from "./lib/quiet.js";
import {
  app,
  beforePage,
  currentRoute,
  init,
  keyPath,
  linkRoute,
  navigate,
  openEvents,
} from "./lib/state.svelte.js";
import { eventPeek, palette, pushRecent } from "./lib/ui.svelte.js";
import HoverHost from "./views/accounts/entity/HoverHost.svelte";
import { warm as warmProfile } from "./views/accounts/place.js";
import KeyDetail from "./views/KeyDetail.svelte";
import { accountsOn, isAccountTab, keyTab } from "./views/keyTabs.js";
import Sidebar from "./views/shell/Sidebar.svelte";
import { widthStyle } from "./views/shell/width.svelte.js";

const orTell = (load, what, reset) =>
  load().catch((error) => {
    if (reset())
      toast.error(`Couldn't open ${what}`, {
        id: "load-failed",
        lifetime: 12_000,
        action: { label: "Reload page", run: () => location.reload() },
      });
    throw error;
  });
const NeedsTwoFactor = () => import("./views/settings/NeedsTwoFactor.svelte");
const Consent = () => import("./views/api/Consent.svelte");
const Palette = () => import("./polish/global/Palette.svelte");
const Shortcuts = () => import("./polish/global/Shortcuts.svelte");
const EventPeek = () => import("./views/events/EventDrawer.svelte");

beforePage(ready);
watchReads((path, text) => {
  const siteKey = /^\/keys\/([^/]+)\//.exec(path)?.[1];
  const accounts = text.matchAll(/"account":"([0-9a-f]{16})"/g);
  if (siteKey) wantLabels(siteKey, new Set(Array.from(accounts, (m) => m[1])));
});
let locked = $state(false);
addEventListener("cap:two-factor", () => {
  locked = true;
});
warm(currentRoute());
init();

const POINT_MS = 50;
let pointed = null;
let pointTimer;

const warmLink = (link) => {
  const route = linkRoute(link);
  if (!route || !app.ready) return;
  warm(route);
  warmProfile(link);
  if (navigator.connection?.saveData) return;
  const { view, siteKey } = route;
  prepare(
    route,
    view === "key" && siteKey !== app.key?.siteKey ? [keyPath(siteKey)] : [],
  );
};

const WARM_EVERY = 10_000;
const RESTED = 1200;
let warmedAt = -WARM_EVERY;
let warmTimer;
const warmSidebar = () => {
  if (!app.ready || navigator.connection?.saveData) return;
  if (performance.now() - warmedAt < WARM_EVERY) return;
  clearTimeout(warmTimer);
  if (sinceActed() < RESTED) {
    warmTimer = setTimeout(() => {
      if (document.querySelector("[data-slot=sidebar]:hover")) warmSidebar();
    }, RESTED);
    return;
  }
  warmedAt = performance.now();
  prepareAll(
    [...document.querySelectorAll("a[data-slot=sidebar-menu-button][href]")]
      .map(linkRoute)
      .filter((r) => r?.view === "key" && r.siteKey === app.key?.siteKey),
  );
};

const onPoint = (e) => {
  if (e.target.closest?.("[data-slot=sidebar]")) warmSidebar();
  const link = e.target.closest?.("a[href]") ?? null;
  if (link === pointed) return;
  pointed = link;
  clearTimeout(pointTimer);
  if (link) pointTimer = setTimeout(warmLink, POINT_MS, link);
};

const onPress = (e) => {
  const link = e.target.closest?.("a[href]");
  if (!link || e.button) return;
  clearTimeout(pointTimer);
  warmLink(link);
};

const screen = $derived(
  !app.ready
    ? "loading"
    : app.route.view === "settings"
      ? "settings"
      : app.route.view === "project"
        ? "start"
        : app.route.view === "key" && app.key
          ? "key"
          : "home",
);

$effect(() => {
  const r = app.route;
  if (r.view === "key" && app.key?.siteKey === r.siteKey)
    pushRecent(`key:${r.siteKey}:${keyTab(r.tab)}`);
  else if (r.view === "settings")
    pushRecent(`settings:${r.section ?? "security"}`);
});

$effect(() => {
  if (app.ready)
    untrack(() =>
      tick()
        .then(() => thumb?.sync())
        .then(tick)
        .then(() => settleFrame($state.snapshot(app.route))),
    );
});

$effect(() => {
  if (screen === "home" && !loaded.home) pull("home");
  if (app.createKeyOpen && !loaded.createKey) pull("createKey");
});

let main = $state();
let side = $state(null);
let thumb = $state(null);

let paletteMounted = $state(false);
let shortcutsMounted = $state(false);
let chord = null;
let chordTimer;

$effect(() => {
  if (!app.ready) return;
  quiet().then(() => {
    paletteMounted = true;
    pullAll(() => app.route.view !== "oauth");
  });
});

$effect(() => {
  if (palette.open) paletteMounted = true;
  if (palette.shortcuts) shortcutsMounted = true;
});

const GO = {
  o: "activity",
  e: "events",
  b: "bots",
  n: "accounts",
  u: "users",
  d: "users",
  r: "review",
  c: "account-settings",
  l: "lists",
  p: "protection",
  s: "configuration",
  i: "settings",
  a: "api",
};

const go = (target) => {
  if (target === "settings" || target === "api") {
    navigate({ view: "settings", section: target === "api" ? "api" : null });
    return;
  }
  const siteKey = app.key?.siteKey ?? app.keys[0]?.siteKey;
  if (!siteKey || (isAccountTab(target) && !accountsOn(siteKey))) return;
  navigate({ view: "key", siteKey, tab: target });
};

const focusSearch = () => {
  const own = document.querySelector("[data-page-search]");
  if (own) return own.focus();
  let tries = 0;
  const attempt = () => {
    const el = document.getElementById("evSearch");
    if (el) return el.focus();
    if (++tries < 60) requestAnimationFrame(attempt);
  };
  if (!document.getElementById("evSearch")) go("events");
  attempt();
};

const typeAhead = (e) => {
  if (!palette.open || document.querySelector("[data-slot=palette]")) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === "Escape") palette.open = false;
  else if (e.key === "Backspace") palette.early = palette.early.slice(0, -1);
  else if (e.key.length === 1) palette.early += e.key;
  else return;
  e.preventDefault();
  e.stopPropagation();
};

const onKeydown = (e) => {
  if (!app.ready || locked || app.route.view === "oauth") return;
  if (e.key === "Meta" || e.key === "Control") paletteMounted = true;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === "k") {
    e.preventDefault();
    palette.shortcuts = false;
    palette.early = "";
    palette.open = !palette.open;
    return;
  }
  if (
    e.defaultPrevented ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.isComposing ||
    e.target.closest?.(
      "input, textarea, select, [contenteditable]:not([contenteditable=false])",
    ) ||
    document.querySelector(
      "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [role=listbox]:not([hidden])",
    )
  ) {
    chord = null;
    return;
  }
  if (chord === "g") {
    chord = null;
    clearTimeout(chordTimer);
    if (GO[key]) {
      e.preventDefault();
      go(GO[key]);
    }
    return;
  }
  if (e.key === "?") {
    e.preventDefault();
    palette.shortcuts = true;
  } else if (e.key === "/") {
    e.preventDefault();
    focusSearch();
  } else if (key === "g" && !e.shiftKey) {
    warmSidebar();
    chord = "g";
    clearTimeout(chordTimer);
    chordTimer = setTimeout(() => {
      chord = null;
    }, 1200);
  } else if (key === "c" && !e.shiftKey && !app.createKeyOpen) {
    e.preventDefault();
    app.createKeyOpen = true;
  }
};

onMount(() => main && fadeArrivals([main, side].filter(Boolean)));

let sidebarOpen = $state(localStorage.getItem("cap_sidebar") !== "0");

const onFold = (open) => {
  localStorage.setItem("cap_sidebar", open ? "1" : "0");
  const { activeElement } = document;
  if (
    !(open
      ? activeElement.matches("[aria-label='Open sidebar']")
      : side?.contains(activeElement))
  )
    return;
  tick().then(() =>
    document
      .querySelector(`[aria-label="${open ? "Close" : "Open"} sidebar"]`)
      ?.focus({ preventScroll: true }),
  );
};
</script>

<svelte:window
  onkeydowncapture={typeAhead}
  onkeydown={onKeydown}
  onpointerover={onPoint}
  onpointerdowncapture={onPress}
  onfocusin={onPoint}
/>

<a
  class="fixed start-3 top-3 z-[200] -translate-y-24 rounded-lg bg-popover px-3 py-2 text-sm text-popover-foreground shadow-overlay focus-visible:translate-y-0 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-[cubic-bezier(0.23,1,0.32,1)]"
  href="#main">Skip to content</a>

<NotchFilter />

{#if locked}
  {#await NeedsTwoFactor() then { default: View }}<View />{:catch}<Failed variant="panel" what="this page" class="min-h-dvh" />{/await}
{:else if app.route.view === "oauth"}
  {#key app.route.id}
    {#await Consent() then { default: View }}<View id={app.route.id} />{:catch}<Failed variant="panel" what="this page" class="min-h-dvh" />{/await}
  {/key}
{:else}
<SidebarProvider bind:open={sidebarOpen} onOpenChange={onFold} class="h-dvh min-h-0 text-foreground" style="--sidebar-width: {widthStyle()};">
  <KSidebar bind:ref={side} variant="inset" label="Main">
    <Sidebar />
  </KSidebar>

  <SidebarInset class="min-h-0 flex-row overflow-hidden md:peer-data-[variant=inset]:shadow-none">
    <div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
    <div id="main" tabindex="-1" bind:this={main} class="flex min-h-0 flex-1 flex-col overflow-y-auto outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
    <div class="flex flex-1 flex-col [&>*]:shrink-0">
    {#if screen === "key"}
      <KeyDetail />
    {:else if loaded[screen]}
      {@const View = loaded[screen]}
      <View section={app.route.section} />
    {:else}
      <header class="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-background px-1 md:hidden">
        <SidebarTrigger label="Open menu" />
      </header>
      {#if failed[screen]}
        <div class="grid flex-1 place-items-center p-6">
          <Failed what="this page" error="Check your connection, then reload." />
        </div>
      {/if}
    {/if}
    </div>
    </div>
    <ScrollThumb bind:this={thumb} of={main} top={52} slot="panel-scrollbar" />
    </div>
    <div id="detail-pane" class="contents"></div>
    <div data-slot="panel-edge" class="pointer-events-none absolute inset-0 z-50 hidden rounded-[inherit] border border-b-0 border-border md:block" aria-hidden="true"></div>
  </SidebarInset>
</SidebarProvider>
{/if}

{#if app.createKeyOpen && loaded.createKey}
  <loaded.createKey />
{/if}

<Toasts />
<HoverHost />
{#if paletteMounted}
  {#await orTell(Palette, "search", () => {
    const asked = palette.open;
    palette.open = false;
    paletteMounted = false;
    return asked;
  }) then { default: View }}<View />{:catch}{/await}
{/if}
{#if shortcutsMounted}
  {#await orTell(Shortcuts, "keyboard shortcuts", () => {
    palette.shortcuts = false;
    shortcutsMounted = false;
    return true;
  }) then { default: View }}<View />{:catch}{/await}
{/if}
{#if eventPeek.id}
  {#await orTell(EventPeek, "this event", () => {
    eventPeek.id = null;
    return true;
  }) then { default: View }}
    <View
      bind:open={eventPeek.open}
      id={eventPeek.id}
      siteKey={eventPeek.siteKey}
      onopen={(id) => {
        eventPeek.id = id;
      }}
      onfilter={(f) => {
        eventPeek.open = false;
        openEvents([f], eventPeek.siteKey);
      }}
    />
  {:catch}{/await}
{/if}
