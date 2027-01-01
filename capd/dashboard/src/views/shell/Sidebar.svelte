<script>
import {
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import {
  Kbd,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { canCreateKey, managesProject, me } from "../../lib/me.svelte.js";
import {
  app,
  heading,
  navigate,
  pageHref,
  projectOf,
} from "../../lib/state.svelte.js";
import SetupEntry from "../../polish/first-run/SetupEntry.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { activity } from "../../polish/shell/activity.svelte.js";
import SwitchTrigger from "../../polish/shell/SwitchTrigger.svelte";
import {
  loadWaiting,
  waitingFor,
  waitingPath,
} from "../accounts/waiting.svelte.js";
import {
  ACCOUNT_NAV,
  accountsOn as accountsFor,
  canOpen,
  isAccountTab,
  KEY_TABS,
  keyTab,
} from "../keyTabs.js";
import ResizeHandle from "./ResizeHandle.svelte";

const LETTERS = {
  activity: "o",
  events: "e",
  accounts: "n",
  users: "d",
  review: "r",
  "account-settings": "c",
  lists: "l",
  protection: "p",
  configuration: "s",
};

const ICONS = {
  activity: "dashboard",
  events: "activity",
  gate: "globe",
  protection: "shield",
  configuration: "settings",
  lists: "list",
  project: "settings",
};

const NAV =
  "trail touch h-9 [@media(pointer:coarse)]:h-10 cursor-pointer gap-2.5 rounded-md px-2 text-[14px] focus-visible:ring-inset text-muted-foreground active:bg-nav-active data-active:bg-nav-active data-active:font-normal data-active:text-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:data-active:hover:bg-nav-active [&_svg]:text-faint-foreground data-active:[&_svg]:text-foreground";

const sidebar = useSidebar();
const waiting = $derived(!app.ready && !app.keys.length);
const route = $derived(heading());
const onKey = $derived(route.view === "key");
const onProject = $derived(
  route.view === "project" && app.projects.some((p) => p.id === route.id),
);
const current = $derived(
  onProject
    ? null
    : (app.keys.find(
        (k) => k.siteKey === (onKey ? route.siteKey : app.key?.siteKey),
      ) ?? app.keys[0]),
);
const tab = $derived(onKey ? keyTab(route.tab, route.siteKey) : null);
const projects = $derived.by(() => {
  const listed = new Map(app.keys.map((k) => [k.siteKey, k]));
  return app.projects.map(({ id, name, keys }) => ({
    id,
    name,
    keys: keys.map((x) => listed.get(x.siteKey)).filter(Boolean),
  }));
});
const project = $derived(
  (onProject && projects.find((p) => p.id === route.id)) ||
    projects.find((p) => p.id === projectOf(current?.siteKey)?.id) ||
    (current && { id: current.siteKey, name: current.name, keys: [current] }),
);
const accountsOn = $derived(
  accountsFor(current?.siteKey) && canOpen("accounts", current?.siteKey),
);
const creates = $derived(canCreateKey(project?.id));
const onProjectPage = $derived(tab === "project" || tab === "audit");
const inAccounts = $derived(isAccountTab(tab));
const keyTabs = KEY_TABS.filter(
  (t) =>
    !isAccountTab(t.id) &&
    !["bots", "lists", "project", "audit"].includes(t.id),
);
const keyLabel = (t) => (t.id === "configuration" ? "Settings" : t.label);
const fresh = $derived(!current && !waiting);
const keyless = $derived(
  onProject
    ? route.section !== "settings"
    : route.view === "home" && !route.error,
);
let projectMenu = $state(false);
let accountsOpen = $state(
  (() => {
    try {
      return localStorage.getItem("cap_sidebar_accounts") !== "0";
    } catch {
      return true;
    }
  })(),
);
const toggleAccounts = () => {
  const home = tab === ACCOUNT_NAV[0].id;
  accountsOpen = !home || !accountsOpen;
  try {
    localStorage.setItem("cap_sidebar_accounts", accountsOpen ? "1" : "0");
  } catch {}
  if (!home)
    go(null, { view: "key", siteKey: current.siteKey, tab: ACCOUNT_NAV[0].id });
};
const pickProject = (p) => {
  if (p.id === project?.id) return;
  if (!p.keys.length) {
    go(null, { view: "project", id: p.id });
    return;
  }
  const target = tab ?? "activity";
  go(null, { view: "key", siteKey: p.keys[0].siteKey, tab: target });
};
let switcher = $state(false);
let KeySwitcher = $state(null);
let loading;

const loadSwitcher = () => {
  loading ??= import("../../polish/shell/KeySwitcher.svelte")
    .then((m) => {
      KeySwitcher = m.default;
    })
    .catch(() => {
      loading = null;
    });
  return loading;
};

$effect(() => {
  if (switcher && !KeySwitcher) loadSwitcher();
});

const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500));

$effect(() => {
  idle(loadSwitcher);
});

$effect(() => {
  const siteKey = current?.siteKey;
  if (!accountsOn || !siteKey) return;
  const sent = window.CAP_FIRST?.answers.has(waitingPath(siteKey));
  if (sent) loadWaiting(siteKey);
  else idle(() => loadWaiting(siteKey));
});

let leader = $state(false);
let leaderTimer;

const shortcut = (e) => {
  const key = e.key.toLowerCase();
  const was = leader;
  leader = false;
  clearTimeout(leaderTimer);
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
  )
    return;
  if (was) {
    if (key !== "k" || !app.keys.length) return;
    e.preventDefault();
    switcher = true;
    return;
  }
  if (key !== "g" || e.shiftKey) return;
  leader = true;
  leaderTimer = setTimeout(() => {
    leader = false;
  }, 1200);
};

const go = (e, route) => {
  e?.preventDefault();
  navigate(route);
  sidebar.openMobile = false;
};

const openCreate = () => {
  app.createKeyOpen = true;
  sidebar.openMobile = false;
};
</script>

<svelte:window
  onkeydown={shortcut}
  onblur={() => (leader = false)}
/>

{#snippet navItem(id, label, active, { alert = false, inner = false, count = 0 } = {})}
  <SidebarMenuItem>
    <SidebarMenuButton
      href={pageHref(`/keys/${current.siteKey}/${id}`)}
      isActive={active}
      class="{NAV} {inner ? 'h-8 ps-8.5' : ''}"
      onclick={(e) => go(e, { view: "key", siteKey: current.siteKey, tab: id })}
    >
      {#if !inner}<Icon name={ICONS[id]} size={16} />{/if}
      <span class="flex-1">{label}</span>
      {#if LETTERS[id]}{@render hint(LETTERS[id], alert, count)}{/if}
    </SidebarMenuButton>
  </SidebarMenuItem>
{/snippet}

{#snippet offItem(id, label)}
  <SidebarMenuItem>
    <SidebarMenuButton disabled class={NAV}>
      <Icon name={ICONS[id]} size={16} />
      <span class="flex-1">{label}</span>
    </SidebarMenuButton>
  </SidebarMenuItem>
{/snippet}

{#snippet projectSettings()}
  <SidebarMenuItem>
    <SidebarMenuButton
      href={pageHref(`/projects/${project.id}/settings`)}
      isActive={onProject && route.section === "settings"}
      class={NAV}
      onclick={(e) => go(e, { view: "project", id: project.id, section: "settings" })}
    >
      <Icon name="settings" size={16} />
      <span class="flex-1">Settings</span>
    </SidebarMenuButton>
  </SidebarMenuItem>
{/snippet}

{#snippet createFirst()}
  <SidebarMenu class="gap-px">
    <SidebarMenuItem>
      <SidebarMenuButton class="{NAV} h-10" onclick={() => {
        if (project) go(null, { view: "project", id: project.id });
        else openCreate();
      }}>
        <Icon name="plus" size={16} />
        <span>Create your first key</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  </SidebarMenu>
{/snippet}

{#snippet hint(letter, alert = false, count = 0)}
  <span class="sb-end">
    {#if alert}
      <span class="sb-alert" class:on={leader} title="Secret key needs a reset"><span class="sr-only">, secret key needs a reset</span></span>
    {/if}
    {#if count}
      <span class="sb-count justify-self-end text-xs text-faint-foreground tabular-nums" class:on={leader}>{compact(count)}<span class="sr-only"> to review</span></span>
    {/if}
    <span class="sb-hint" class:on={leader} aria-hidden="true"><Kbd>{letter.toUpperCase()}</Kbd></span>
  </span>
{/snippet}

{#if !sidebar.isMobile}<ResizeHandle />{/if}

<SidebarHeader class="gap-3 p-0">
  <div class="flex h-9 min-w-0 items-center gap-1.5 px-2">
    <img src="./public/logo-small.webp" alt="" width="22" height="22" />
    {#if !project && !waiting}<span class="text-[15px] font-semibold">Cap</span>{/if}
    {#if project}
      <Menu align="start" width="w-64 max-md:w-56" bind:open={projectMenu}>
        {#snippet trigger(props)}
          <button {...props} type="button" class="trail flex h-7 min-w-0 cursor-pointer items-center gap-1 rounded-md ps-1.5 pe-1 text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(pointer:coarse)]:h-9" aria-label="Project, {project.name}">
            <span class="truncate">{project.name}</span>
            <Icon name="down" size={12} class="shrink-0 text-faint-foreground" />
          </button>
        {/snippet}
        {#each projects as p (p.id)}
          <MenuItem icon={p.id === project.id ? "check" : undefined} inset={p.id !== project.id} hint={projects.filter((o) => o.name === p.name).length > 1 ? p.keys[0]?.siteKey : p.keys.length > 1 ? `${p.keys.length} keys` : undefined} onselect={() => pickProject(p)}>
            <span class="flex items-center gap-2"><span class="truncate">{p.name}</span><activity.Drop keys={p.keys} /></span>
          </MenuItem>
        {/each}
        {#if me.admin}
          <MenuSeparator />
          <MenuItem icon="plus" onselect={() => {
            app.createProject = true;
            openCreate();
          }}>New project</MenuItem>
        {/if}
      </Menu>
    {/if}
    <SidebarTrigger class="ms-auto -me-1 shrink-0 text-muted-foreground not-hover:before:bg-transparent! max-md:hidden" label="Close sidebar" title="Close sidebar" aria-keyshortcuts="Control+B Meta+B" />
  </div>

  {#if current}
    {#if KeySwitcher}
      <KeySwitcher
        {projects}
        {project}
        {current}
        bind:open={switcher}
        hint={leader}
        {tab}
        onpick={(route) => go(null, route)}
        oncreate={creates ? () => {
          app.createKeyProject = project?.id ?? null;
          openCreate();
        } : null}
      />
    {:else}
      <SwitchTrigger
        name={current.name}
        hint={leader}
        aria-haspopup="dialog"
        aria-expanded="false"
        onpointerenter={loadSwitcher}
        onfocus={loadSwitcher}
        onclick={() => (switcher = true)}
      />
    {/if}
  {:else if fresh}
    {#if !creates || keyless}
      <SwitchTrigger name="No site keys" disabled />
    {:else}
      {@render createFirst()}
    {/if}
  {/if}
</SidebarHeader>

{#if !waiting}
<SidebarContent class="gap-5 p-0 pt-3">
  {#if current}
    <SidebarGroup class="p-0">
      <SidebarGroupLabel class="h-7 px-2 text-xs text-faint-foreground">Key</SidebarGroupLabel>
      <SidebarMenu class="gap-px">
        {#each keyTabs.filter((t) => (t.id !== "gate" || current.gate) && canOpen(t.id, current.siteKey)) as t (t.id)}
          {@render navItem(t.id, keyLabel(t), onKey && (tab === t.id || (t.id === "events" && tab === "bots")), { alert: t.id === "configuration" && current.secretOutdated })}
        {/each}
      </SidebarMenu>
    </SidebarGroup>
    <SidebarGroup class="p-0">
      <SidebarGroupLabel class="h-7 px-2 text-xs text-faint-foreground">Project</SidebarGroupLabel>
      <SidebarMenu class="gap-px">
        {#if accountsOn}
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={onKey && inAccounts && !accountsOpen}
              class={NAV}
              aria-expanded={accountsOpen}
              aria-controls="sb-accounts"
              onclick={toggleAccounts}
            >
              <Icon name="user" size={16} />
              <span>Accounts</span>
              <span class="-ms-1 grid" aria-hidden="true"><Icon name="down" size={12} class="chevron shrink-0 {accountsOpen ? '' : '-rotate-90'}" /></span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <li class="-mt-px">
            <Unfold open={accountsOpen} id="sb-accounts">
            <ul class="flex flex-col gap-px pt-px">
              {#each ACCOUNT_NAV as a (a.id)}
                {@render navItem(a.id, a.label, accountsOpen && onKey && a.tabs.includes(tab), { inner: true, count: a.id === "review" ? waitingFor(current.siteKey) : 0 })}
              {/each}
            </ul>
            </Unfold>
          </li>
        {/if}
        {#if canOpen("lists", current.siteKey)}{@render navItem("lists", "Lists", onKey && tab === "lists")}{/if}
        {#if canOpen("project", current.siteKey)}{@render navItem("project", "Settings", onKey && onProjectPage)}{/if}
      </SidebarMenu>
    </SidebarGroup>
  {:else if fresh}
    <SidebarGroup class="p-0">
      <SidebarGroupLabel class="h-7 px-2 text-xs text-faint-foreground">Key</SidebarGroupLabel>
      <SidebarMenu class="gap-px">
        {#each keyTabs.filter((t) => t.id !== "gate") as t (t.id)}{@render offItem(t.id, keyLabel(t))}{/each}
      </SidebarMenu>
    </SidebarGroup>
    <SidebarGroup class="p-0">
      <SidebarGroupLabel class="h-7 px-2 text-xs text-faint-foreground">Project</SidebarGroupLabel>
      <SidebarMenu class="gap-px">
        {@render offItem("lists", "Lists")}
        {#if onProject && managesProject(project.id)}{@render projectSettings()}{:else}{@render offItem("project", "Settings")}{/if}
      </SidebarMenu>
    </SidebarGroup>
  {/if}

  <SidebarGroup class="mt-auto p-0">
    {#if app.ready && me.admin}
      {#await import("./UpdateNotice.svelte") then { default: UpdateNotice }}<UpdateNotice />{:catch}{/await}
    {/if}
    {#if creates}<SetupEntry />{/if}
    <SidebarMenu class="relative gap-px">
      <SidebarMenuItem>
        <SidebarMenuButton
          href={pageHref(`/settings`)}
          isActive={route.view === "settings"}
          class={NAV}
          onclick={(e) => go(e, { view: "settings" })}
        >
          <Icon name="server" size={16} />
          <span class="flex-1">{me.admin ? "Instance settings" : "Settings"}</span>
          {@render hint("i")}
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton class="{NAV} sb-docs" href="https://trycap.dev/guide/capd/" target="_blank" rel="noopener">
          <Icon name="book" size={16} />
          <span class="flex-1">Docs</span>
          <Icon name="external" size={13} class="sb-docs-arrow" />
        </SidebarMenuButton>
      </SidebarMenuItem>
      {#if me.person}
        <SidebarMenuItem>
          {#await import("./UserMenu.svelte") then { default: UserMenu }}
            <UserMenu onpick={() => { sidebar.openMobile = false; }} />
          {:catch}{/await}
        </SidebarMenuItem>
      {/if}
    </SidebarMenu>
  </SidebarGroup>
</SidebarContent>
{/if}


<style>
  .sb-end {
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .sb-end > * {
    grid-area: 1 / 1;
  }

  .sb-alert {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    corner-shape: round;
    background: var(--destructive);
  }

  .sb-alert.on {
    opacity: 0;
    scale: 0.5;
  }

  .sb-count.on {
    opacity: 0;
  }

  .sb-hint {
    display: flex;
    opacity: 0;
    scale: 0.9;
    pointer-events: none;
  }

  .sb-hint.on {
    opacity: 1;
    scale: 1;
  }

  @media (prefers-reduced-motion: no-preference) {
    .sb-hint {
      transition:
        opacity 120ms ease-out,
        scale 120ms ease-out;
    }

    .sb-hint.on {
      transition-duration: 160ms;
      transition-timing-function: cubic-bezier(0.23, 1, 0.32, 1);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    :global(.sb-docs-arrow) {
      transition: translate 160ms ease-out;
    }

    @media (hover: hover) {
      :global(.sb-docs:hover .sb-docs-arrow) {
        translate: 1px -1px;
      }
    }
  }
</style>
