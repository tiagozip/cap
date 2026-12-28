<script>
import { onDestroy, tick, untrack } from "svelte";
import {
  Button,
  Group,
  Icon,
  LoadError,
  PageHeader,
  SectionNav,
} from "../../components/cap/index.js";
import { api, signOut, url } from "../../lib/api.js";
import { samples } from "../../lib/samples.js";
import { trackSections } from "../../lib/sections.svelte.js";
import { undoable } from "../../lib/ui.svelte.js";
import {
  drafts,
  unsaved,
} from "../../polish/instance-settings/dirty.svelte.js";
import SettingsSearch from "../../polish/instance-settings/SettingsSearch.svelte";
import Transfer from "../../polish/instance-settings/Transfer.svelte";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import Ready from "../../polish/settings-c/Ready.svelte";
import Sections from "../../polish/settings-c/Sections.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import ApiAccess from "../api/ApiAccess.svelte";
import McpAccess from "../api/McpAccess.svelte";
import Appearance from "./Appearance.svelte";
import History from "./History.svelte";
import InstanceTabs from "./InstanceTabs.svelte";
import Location from "./Location.svelte";
import Network from "./Network.svelte";
import Protection from "./Protection.svelte";
import ProxySignIn from "./ProxySignIn.svelte";
import ServerWebhooks from "./ServerWebhooks.svelte";
import Sessions from "./Sessions.svelte";
import Storage from "./Storage.svelte";
import UpdateCheck from "./UpdateCheck.svelte";
import WidgetFiles from "./WidgetFiles.svelte";

let { section } = $props();

const SECTIONS = [
  {
    id: "api",
    nav: "api",
    title: "API",
    view: ApiAccess,
    items: [
      ["API keys", "rest token bot authorization swagger"],
      ["Base URL", "endpoint server address"],
    ],
  },
  {
    id: "mcp",
    nav: "api",
    title: "MCP",
    view: McpAccess,
    items: [
      ["Connected apps", "oauth agents revoke disconnect"],
      ["Agent setup", "claude code cursor codex gemini vscode mcp"],
    ],
  },
  {
    id: "webhooks",
    nav: "webhooks",
    title: "Webhooks",
    view: ServerWebhooks,
    bare: true,
    items: [
      [
        "Webhooks",
        "notifications alerts discord slack telegram sign-in login mcp changes audit",
      ],
    ],
  },
  {
    id: "security",
    nav: "protection",
    title: "Default protection",
    view: Protection,
    items: [
      [
        "Challenges per visitor",
        "rate limit ratelimit throttle requests window",
      ],
      ["Only allow my websites", "cors origins domains allowed websites"],
      ["Block curl, scripts and other non-browsers", "user agent bots ua"],
      [
        "Require browser headers",
        "sec-ch-ua accept-language accept-encoding referer",
      ],
    ],
  },
  {
    id: "ipdata",
    nav: "data",
    title: "Visitor location",
    view: Location,
    items: [
      [
        "Your proxy or CDN",
        "cloudflare vercel nginx ip header x-forwarded-for real ip",
      ],
      [
        "Location database",
        "country geoip asn network maxmind geolite ipinfo db-ip ip database",
      ],
    ],
  },
  {
    id: "analytics",
    nav: "data",
    title: "Data and storage",
    view: Storage,
    items: [
      ["ClickHouse database", "storage disk events"],
      ["Keep events for", "retention delete old days"],
      ["Visitor IP addresses", "privacy gdpr anonymize shorten full"],
      ["Record every challenge shown", "logging log challenges"],
      ["DuckDB memory and threads", "duckdb memory limit threads cpu ram"],
    ],
  },
  {
    id: "sessions",
    nav: "signin",
    title: "Sign-in sessions",
    view: Sessions,
    items: [["Sign-in sessions", "log out sign out browsers devices"]],
  },
  {
    id: "proxy",
    nav: "signin",
    title: "Proxy sign-in",
    view: ProxySignIn,
    items: [
      ["Sign in through a proxy", "sso authentik authelia oidc forward auth"],
      ["Header and secret", "caddy secret header name"],
    ],
  },
  {
    id: "appearance",
    nav: "appearance",
    title: "Appearance",
    view: Appearance,
    items: [
      ["Theme", "dark mode light mode system"],
      [
        "Charts style",
        "pride flag rainbow trans lesbian gay bi pan lgbt colors chart",
      ],
      ["Sign-in background", "login page wallpaper image color pride flag"],
    ],
  },
  {
    id: "network",
    nav: "server",
    title: "Network",
    view: Network,
    items: [
      [
        "Hostnames for signed AI agents",
        "web bot auth signature agents hosts domains",
      ],
      [
        "Let webhooks and feeds reach private addresses",
        "private loopback lan localhost n8n ssrf",
      ],
      [
        "Update the temporary email list every week",
        "disposable temp mail throwaway domains download github mirror url",
      ],
    ],
  },
  {
    id: "widget",
    nav: "server",
    title: "Widget files",
    view: WidgetFiles,
    items: [
      ["Serve widget files from this server", "jsdelivr cdn self-host assets"],
      ["Update automatically", "widget upgrade release"],
      ["Versions", "widget version wasm webassembly"],
    ],
  },
  {
    id: "transfer",
    nav: "server",
    title: "Backup",
    view: Transfer,
    items: [["Settings file", "export import backup json migrate copy"]],
  },
  {
    id: "about",
    nav: "server",
    title: "About",
    items: [["About", "version bun updates upgrade release"]],
  },
];

const NAV = [
  ["api", "API and MCP"],
  ["webhooks", "Webhooks"],
  ["protection", "Protection"],
  ["data", "Data and location"],
  ["signin", "Sign-in"],
  ["appearance", "Appearance"],
  ["server", "Server"],
].map(([id, label]) => {
  const parts = SECTIONS.filter((s) => s.nav === id).map((s) => s.id);
  return { id, label, parts };
});
const navOf = (id) => SECTIONS.find((s) => s.id === id)?.nav ?? NAV[0].id;
const firstOf = (id) => NAV.find((n) => n.id === id).parts[0];
const auditPage = $derived(section === "audit" || section === "history");

let about = $state(recall("/about") ?? null);
let aboutError = $state("");
let flash = $state(null);
let generation = $state(0);
let flashTimer = null;
let jumpTurn = 0;

const asked = () => (SECTIONS.some((s) => s.id === section) ? section : "");
const spy = trackSections({
  ids: () => SECTIONS.map((s) => s.id),
  body: "settingsBody",
  prefix: "settings-",
  asked,
  routed: asked,
  pathOf: (id) => `/settings/${id}`,
});
const { show } = spy;

const arrived = (el) =>
  new Promise((resolve) => {
    const start = el.getBoundingClientRect().top;
    const done = () => {
      clearTimeout(limit);
      document.removeEventListener("scrollend", done, true);
      resolve();
    };
    const limit = setTimeout(done, 900);
    document.addEventListener("scrollend", done, true);
    setTimeout(() => {
      if (Math.abs(el.getBoundingClientRect().top - start) < 1) done();
    }, 80);
  });

const mark = async (el, turn, pad) => {
  await arrived(el);
  if (turn !== jumpTurn || !el.isConnected) return;
  const body = document.getElementById("settingsBody").getBoundingClientRect();
  const r = el.getBoundingClientRect();
  flash = {
    key: turn,
    top: r.top - body.top,
    left: r.left - body.left - pad,
    width: r.width + pad * 2,
    height: r.height,
    card: !pad,
  };
  flashTimer = setTimeout(() => {
    flash = null;
  }, 1600);
};

const jump = async (id, label) => {
  const turn = ++jumpTurn;
  clearTimeout(flashTimer);
  flash = null;
  show(id);
  await tick();
  const box = document.getElementById(`settings-${id}`);
  const hit =
    label !== SECTIONS.find((s) => s.id === id)?.title &&
    [...(box?.querySelectorAll("label, p, dt, th, span, h3") ?? [])].find(
      (el) => el.textContent.trim() === label,
    );
  let row = hit;
  while (row && !row.parentElement?.classList.contains("divide-y"))
    row = row.parentElement;
  row ||= hit;
  if (!row || !box.contains(row)) {
    if (box) mark(box, turn, 0);
    return;
  }
  row.scrollIntoView({ block: "center" });
  if (matchMedia("(pointer: fine)").matches)
    row
      .querySelector(
        "input:not([type=hidden]), button, [role=switch], select, textarea, a[href]",
      )
      ?.focus({ preventScroll: true });
  mark(row, turn, 8);
};

const loadAbout = async () => {
  const r = await api("GET", "/about");
  aboutError = r?.ver || about ? "" : r?.error || "Couldn't load the version";
  if (r?.ver) about = remember("/about", r);
};
$effect(() => {
  if (!auditPage) untrack(loadAbout);
});

onDestroy(() => clearTimeout(flashTimer));

let saving = $state(false);
const pending = $derived(
  [...unsaved].flatMap(([id, s]) =>
    s.changes.map((c) => ({ ...c, key: `${id}:${c.key}` })),
  ),
);

let failure = $state("");
$effect(() => {
  JSON.stringify(pending);
  failure = "";
});

const saveAll = async () => {
  if (saving) return;
  failure = "";
  saving = true;
  let failed = null;
  for (const [id, s] of [...unsaved])
    if ((await s.save()) === false) failed ??= id;
  await tick();
  if (failed)
    failure = `${SECTIONS.find((s) => s.id === failed).title} didn't save`;
  saving = false;
  if (!failed) return;
  show(failed);
  await tick();
  document
    .querySelector(`#settings-${failed} [role=alert]`)
    ?.scrollIntoView({ block: "center" });
};

const discardAll = () => {
  const restore = [...unsaved.values()].map((s) => s.discard());
  undoable({
    message: "Changes discarded",
    commit: () => null,
    undo: () => {
      for (const put of restore) put();
    },
  });
};
</script>

{#snippet signOutAction()}
  <Button size="sm" class="ps-2" onclick={() => signOut({ revoke: true })}>
    <Icon name="logout" size={14} />
    Sign out this browser
  </Button>
{/snippet}

{#snippet apiDocsAction()}
  <Button size="sm" class="ps-2 {about ? '' : 'invisible'}" href={url("swagger")} target="_blank" rel="noopener">
    <Icon name="external" size={14} />
    API docs
  </Button>
{/snippet}

{#if auditPage}
<History />
{:else}
<PageHeader title="Instance settings" />

<InstanceTabs />

<div id="settingsBody" class="relative flex items-start gap-10 px-4 pt-5 pb-20 max-lg:flex-col max-lg:gap-5 md:px-5">
  {#if flash}
    {#key flash.key}
      <span
        aria-hidden="true"
        class="flash pointer-events-none absolute z-10 bg-brand/8 {flash.card ? 'rounded-xl' : 'rounded-lg'}"
        style="top: {flash.top}px; left: {flash.left}px; width: {flash.width}px; height: {flash.height}px"
      ></span>
    {/key}
  {/if}
  <SectionNav
    label="Settings sections"
    class="lg:w-44 max-md:sticky max-md:top-1 max-md:z-20 max-md:-mx-4 max-md:-my-2 max-md:w-auto! max-md:self-stretch! max-md:bg-background max-md:px-4 max-md:py-2"
    items={NAV.map((n) => ({ id: n.id, label: n.label, dot: n.parts.some((id) => unsaved.has(id)) }))}
    bind:current={() => navOf(spy.current), (id) => show(firstOf(id))}
    href={(id) => spy.href(firstOf(id))}
  >
    {#snippet wrap(links)}
      <SettingsSearch sections={SECTIONS} onpick={jump}>
        {@render links()}
      </SettingsSearch>
    {/snippet}
  </SectionNav>

  <Sections>
    {#each SECTIONS as s (s.id)}
      <div id="settings-{s.id}" class="scroll-mt-20 max-md:scroll-mt-28">
        {#if s.bare}
          <s.view />
        {:else}
        <Group id="settings-{s.id}-title" title={s.title} action={s.id === "sessions" ? signOutAction : s.id === "api" && about?.runtime !== "cloudflare-workers" ? apiDocsAction : undefined}>
          {#if s.view}
            {#key s.id === "transfer" ? 0 : generation}
              <s.view onapplied={() => {
                drafts.clear();
                generation++;
              }} />
            {/key}
          {:else}
            <Ready form data={about} sample={samples.about} error={aboutError}>
              {#snippet errorMessage()}
                <LoadError message={aboutError} onretry={loadAbout} />
              {/snippet}
              {#snippet children(a)}
                <dl class="flex flex-col divide-y divide-border py-2 text-sm [&>div]:flex [&>div]:min-h-14 [&>div]:items-center [&>div]:justify-between [&>div]:gap-4 [&>div]:py-3">
                  <div>
                    <dt class="font-medium">Cap</dt>
                    <dd class="text-muted-foreground tabular-nums">v{a.ver}</dd>
                  </div>
                  <div>
                    <dt class="font-medium">Bun</dt>
                    <dd class="text-muted-foreground tabular-nums">v{a.bun}</dd>
                  </div>
                  <div>
                    {#key generation}<UpdateCheck />{/key}
                  </div>
                </dl>
              {/snippet}
            </Ready>
          {/if}
        </Group>
        {/if}
      </div>
    {/each}
  </Sections>
</div>
<SaveBar dirty={unsaved.size > 0} items={pending} error={failure} {saving} onsave={saveAll} ondiscard={discardAll} />
{/if}

<svelte:window
  onkeydown={(e) => {
    if (e.key.toLowerCase() !== "s" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    if (!unsaved.size || document.querySelector("[role=dialog], [role=alertdialog]")) return;
    e.preventDefault();
    saveAll();
  }}
/>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .flash {
      animation: flash 1.6s var(--ease-out) both;
    }
  }
  @keyframes flash {
    0% {
      opacity: 0;
    }
    12% {
      opacity: 1;
    }
    55% {
      opacity: 1;
    }
    100% {
      opacity: 0;
    }
  }
</style>
