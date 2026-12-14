<script>
import { untrack } from "svelte";
import {
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
} from "../../components/cap/index.js";
import {
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "../../components/ui/index.js";
import { compact } from "../../lib/format.js";
import { watchKeyCounts } from "../../lib/live-keys.svelte.js";
import { app, navigate, pageHref, projectOf } from "../../lib/state.svelte.js";
import SetupEntry from "../../polish/first-run/SetupEntry.svelte";
import SwitchTrigger from "../../polish/shell/SwitchTrigger.svelte";
import { loadViews, openView, savedViews } from "../explore/views.svelte.js";
import {
  ACCOUNT_NAV,
  accountsOn as accountsFor,
  isAccountTab,
  KEY_TABS,
  keyTab,
} from "../keyTabs.js";
import UpdateNotice from "./UpdateNotice.svelte";

const LETTERS = {
  activity: "o",
  events: "e",
  explore: "x",
  accounts: "n",
  users: "u",
  protection: "p",
  configuration: "s",
};

const ICONS = {
  activity: "dashboard",
  events: "activity",
  gate: "globe",
  accounts: "bars",
  explore: "compass",
  users: "user",
  signals: "radar",
  protection: "shield",
  configuration: "settings",
  project: "folder",
  audit: "clock",
};

const NAV =
  "trail h-9 cursor-pointer gap-2.5 rounded-md px-2 text-[14px] focus-visible:ring-inset text-muted-foreground active:bg-nav-active data-active:bg-nav-active data-active:font-normal data-active:text-foreground [@media(hover:hover)]:hover:bg-nav-hover [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:data-active:hover:bg-nav-active [&_svg]:text-faint-foreground data-active:[&_svg]:text-foreground";

const sidebar = useSidebar();
const onKey = $derived(app.route.view === "key");
const onProject = $derived(app.route.view === "project");
const current = $derived(
  onProject
    ? null
    : (app.keys.find((k) => k.siteKey === app.key?.siteKey) ?? app.keys[0]),
);
const tab = $derived(onKey ? keyTab(app.route.tab) : null);
const projects = $derived(
  app.projects.map((p) => {
    const keys = p.keys
      .map((x) => app.keys.find((k) => k.siteKey === x.siteKey))
      .filter(Boolean);
    const lead = keys.find((k) => k.siteKey === current?.siteKey) ?? keys[0];
    return keys.length === 1
      ? { ...lead, id: p.id, name: p.name, keys }
      : {
          id: p.id,
          name: p.name,
          siteKey: lead?.siteKey,
          keys,
          secretOutdated: keys.some((k) => k.secretOutdated),
          solvesLast24h: keys.reduce((n, k) => n + (k.solvesLast24h || 0), 0),
        };
  }),
);
const project = $derived(
  (onProject && projects.find((p) => p.id === app.route.id)) ||
    projects.find((p) => p.id === projectOf(current?.siteKey)?.id) ||
    (current && { id: current.siteKey, name: current.name, keys: [current] }),
);
const accountsOn = $derived(accountsFor(current?.siteKey));
const inAccounts = $derived(isAccountTab(tab));
const keyTabs = KEY_TABS.filter(
  (t) => !isAccountTab(t.id) && t.id !== "project" && t.id !== "audit",
);
const keyItems = $derived(
  (project?.keys ?? []).map((k) => ({ ...k, id: k.siteKey, keys: [k] })),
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
  const home = tab === ACCOUNT_NAV[0].id && !viewing;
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
  const target =
    inAccounts || tab === "project" || tab === "audit"
      ? tab
      : (tab ?? "activity");
  go(null, { view: "key", siteKey: p.keys[0].siteKey, tab: target });
};
const viewing = $derived(
  inAccounts && savedViews.siteKey === current?.siteKey
    ? savedViews.active
    : null,
);
const views = $derived(
  savedViews.siteKey === current?.siteKey ? savedViews.list : [],
);

$effect(() => {
  const sk = current?.siteKey;
  if (sk && accountsOn) untrack(() => loadViews(sk));
});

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
  if (switcher) loadSwitcher();
});

$effect(() => {
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500));
  idle(loadSwitcher);
});
$effect(() => {
  if (switcher) return watchKeyCounts(10_000);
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
</script>

<svelte:window onkeydown={shortcut} onblur={() => (leader = false)} />

{#snippet group(title, items, active, path, open)}
  {#if items.length}
    <li class="flex h-7 items-end ps-9 pb-1 text-xs text-faint-foreground">{title}</li>
    {#each items as item (item.id)}
      <SidebarMenuItem>
        <SidebarMenuButton
          href={pageHref(`/keys/${current.siteKey}/${path(item)}`)}
          isActive={accountsOpen && active === item.id}
          class="{NAV} h-8 ps-9"
          onclick={(e) => {
            e.preventDefault();
            open(item);
            sidebar.openMobile = false;
          }}
        >
          <span class="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>
          {#if item.count != null}<span class="shrink-0 text-xs text-faint-foreground tabular-nums">{compact(item.count)}</span>{/if}
        </SidebarMenuButton>
      </SidebarMenuItem>
    {/each}
  {/if}
{/snippet}

{#snippet navItem(id, label, active, alert = false)}
  <SidebarMenuItem>
    <SidebarMenuButton
      href={pageHref(`/keys/${current.siteKey}/${id}`)}
      isActive={active}
      class={NAV}
      onclick={(e) => go(e, { view: "key", siteKey: current.siteKey, tab: id })}
    >
      <Icon name={ICONS[id]} size={18} />
      <span class="flex-1">{label}</span>
      {#if LETTERS[id]}{@render hint(LETTERS[id], alert)}{/if}
    </SidebarMenuButton>
  </SidebarMenuItem>
{/snippet}

{#snippet hint(letter, alert = false)}
  <span class="sb-end">
    {#if alert}
      <span class="sb-alert" class:on={leader} title="Secret key needs a reset"><span class="sr-only">, secret key needs a reset</span></span>
    {/if}
    <kbd class="sb-hint" class:on={leader} aria-hidden="true">{letter.toUpperCase()}</kbd>
  </span>
{/snippet}

<SidebarHeader class="gap-3 p-0">
  <div class="flex h-9 min-w-0 items-center gap-1.5 px-2">
    <img src="./public/logo-small.webp" alt="" width="22" height="22" />
    {#if !project}<span class="text-[15px] font-semibold">Cap</span>{/if}
    {#if project}
      <Menu align="start" width="w-64" bind:open={projectMenu}>
        {#snippet trigger(props)}
          <button {...props} type="button" class="trail flex h-7 min-w-0 cursor-pointer items-center gap-1 rounded-md ps-1.5 pe-1 text-[15px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover [@media(pointer:coarse)]:h-9" aria-label="Project, {project.name}">
            <span class="truncate">{project.name}</span>
            <Icon name="down" size={12} class="shrink-0 text-faint-foreground" />
          </button>
        {/snippet}
        {#each projects as p (p.id)}
          <MenuItem icon={p.id === project.id ? "check" : undefined} inset={p.id !== project.id} hint={projects.filter((o) => o.name === p.name).length > 1 ? p.keys[0]?.siteKey : p.keys.length > 1 ? `${p.keys.length} keys` : undefined} onselect={() => pickProject(p)}>{p.name}</MenuItem>
        {/each}
        <MenuSeparator />
        <MenuItem icon="plus" onselect={() => {
          app.createProject = true;
          app.createKeyOpen = true;
        }}>New project</MenuItem>
      </Menu>
    {/if}
  </div>

  {#if current}
    {#if KeySwitcher}
      <KeySwitcher
        projects={keyItems}
        current={keyItems.find((k) => k.siteKey === current?.siteKey)}
        bind:open={switcher}
        hint={leader}
        tab={inAccounts || tab === "project" ? "activity" : (tab ?? "activity")}
        onpick={(k) => go(null, { view: "key", siteKey: k.siteKey, tab: inAccounts || tab === "project" ? tab : (tab ?? "activity") })}
        oncreate={() => {
          app.createKeyProject = project?.id ?? null;
          app.createKeyOpen = true;
        }}
      />
    {:else}
      <SwitchTrigger
        name={current?.name}
        hint={leader}
        aria-haspopup="dialog"
        aria-expanded="false"
        onpointerenter={loadSwitcher}
        onfocus={loadSwitcher}
        onclick={() => (switcher = true)}
      />
    {/if}
  {/if}
</SidebarHeader>

<SidebarContent class="gap-5 p-0 pt-3">
  {#if current}
    <SidebarGroup class="p-0">
      <SidebarGroupLabel class="h-7 px-2 text-xs text-faint-foreground">Key</SidebarGroupLabel>
      <SidebarMenu class="gap-px">
        {#each keyTabs.filter((t) => t.id !== "gate" || current.gate) as t (t.id)}
          {@render navItem(t.id, t.id === "configuration" ? "Key settings" : t.label, onKey && tab === t.id, t.id === "configuration" && current.secretOutdated)}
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
              <Icon name="user" size={18} />
              <span>Accounts</span>
              <span class="sb-caret -ms-1 grid" class:sb-caret-closed={!accountsOpen} aria-hidden="true"><Icon name="down" size={12} class="shrink-0" /></span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <li id="sb-accounts" class="sb-collapse" class:open={accountsOpen} inert={!accountsOpen}>
            <ul class="flex min-h-0 flex-col gap-px overflow-hidden">
              {#each ACCOUNT_NAV as a (a.id)}
                <SidebarMenuItem>
                  <SidebarMenuButton
                    href={pageHref(`/keys/${current.siteKey}/${a.id}`)}
                    isActive={accountsOpen && onKey && a.tabs.includes(tab) && !viewing}
                    class="{NAV} h-8 ps-9"
                    onclick={(e) => go(e, { view: "key", siteKey: current.siteKey, tab: a.id })}
                  >
                    <span class="flex-1">{a.label}</span>
                    {#if LETTERS[a.id]}{@render hint(LETTERS[a.id])}{/if}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              {/each}
              {@render group("Saved views", views, viewing, (v) => `explore?view=${v.id}`, (v) => openView(current.siteKey, v.id))}
            </ul>
          </li>
        {/if}
        {@render navItem("project", "Project settings", onKey && (tab === "project" || tab === "audit"))}
      </SidebarMenu>
    </SidebarGroup>
  {:else}
    <SidebarGroup class="p-0">
      <SidebarMenu class="gap-px">
        <SidebarMenuItem>
          <SidebarMenuButton class={NAV} onclick={() => {
            app.createKeyProject = project?.keys.length ? null : project?.id;
            app.createKeyOpen = true;
          }}>
            <Icon name="plus" size={18} />
            <span>Create your first key</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  {/if}

  <SidebarGroup class="mt-auto p-0">
    <UpdateNotice />
    <SetupEntry />
    <SidebarMenu class="relative gap-px">
      <SidebarMenuItem>
        <SidebarMenuButton
          href={pageHref(`/settings`)}
          isActive={app.route.view === "settings"}
          class={NAV}
          onclick={(e) => go(e, { view: "settings" })}
        >
          <Icon name="server" size={18} />
          <span class="flex-1">Instance settings</span>
          {@render hint("i")}
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          href={pageHref(`/api`)}
          isActive={app.route.view === "api"}
          class={NAV}
          onclick={(e) => go(e, { view: "api" })}
        >
          <Icon name="code" size={18} />
          <span class="flex-1">API and MCP</span>
          {@render hint("a")}
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton class="{NAV} sb-docs" href="https://trycap.dev/guide/capd/" target="_blank" rel="noopener">
          <Icon name="book" size={18} />
          <span class="flex-1">Docs</span>
          <Icon name="external" size={13} class="sb-docs-arrow" />
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  </SidebarGroup>
</SidebarContent>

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
    background: var(--destructive);
  }

  .sb-alert.on {
    opacity: 0;
    scale: 0.5;
  }

  .sb-hint {
    display: grid;
    place-items: center;
    min-width: 20px;
    height: 20px;
    padding-inline: 4px;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--muted);
    font: 500 11px/1 var(--font-sans);
    color: var(--muted-foreground);
    opacity: 0;
    scale: 0.9;
    pointer-events: none;
  }

  .sb-hint.on {
    opacity: 1;
    scale: 1;
  }


  .sb-collapse {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
  }

  .sb-collapse.open {
    grid-template-rows: 1fr;
    opacity: 1;
  }

  .sb-collapse > ul > :global(*) {
    opacity: 0;
  }

  .sb-collapse.open > ul > :global(*) {
    opacity: 1;
  }

  .sb-caret-closed {
    rotate: -90deg;
  }

  @media (prefers-reduced-motion: no-preference) {
    .sb-caret {
      transition: rotate 0.15s var(--ease-out-quart);
    }

    .sb-collapse {
      transition:
        grid-template-rows 0.18s var(--ease-out-quart),
        opacity 0.15s var(--ease-out-quad);
    }

    .sb-collapse > ul > :global(*) {
      transition: opacity 0.1s var(--ease-out-quad);
    }

    .sb-collapse.open > ul > :global(*) {
      transition-duration: 0.18s;
    }

    .sb-collapse.open > ul > :global(:nth-child(2)) {
      transition-delay: 15ms;
    }

    .sb-collapse.open > ul > :global(:nth-child(3)) {
      transition-delay: 30ms;
    }

    .sb-collapse.open > ul > :global(:nth-child(n + 4)) {
      transition-delay: 45ms;
    }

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
    :global(.sb-switcher) {
      transition: scale 160ms ease-out;
    }

    :global(.sb-switcher:active) {
      scale: 0.98;
    }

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
