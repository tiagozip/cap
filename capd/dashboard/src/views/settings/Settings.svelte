<script>
import { onDestroy, tick, untrack } from "svelte";
import {
  Button,
  Group,
  Icon,
  LinkTabs,
  PageHeader,
  SectionNav,
  Skeleton,
} from "../../components/cap/index.js";
import { api, signOut } from "../../lib/api.js";
import { samples } from "../../lib/samples.js";
import { app, pageHref, swap } from "../../lib/state.svelte.js";
import { unsaved } from "../../polish/instance-settings/dirty.svelte.js";
import SettingsSearch from "../../polish/instance-settings/SettingsSearch.svelte";
import Transfer from "../../polish/instance-settings/Transfer.svelte";
import Appearance from "./Appearance.svelte";
import History from "./History.svelte";
import Location from "./Location.svelte";
import Network from "./Network.svelte";
import Protection from "./Protection.svelte";
import ProxySignIn from "./ProxySignIn.svelte";
import ServerWebhooks from "./ServerWebhooks.svelte";
import Sessions from "./Sessions.svelte";
import SharedLists from "./SharedLists.svelte";
import Storage from "./Storage.svelte";
import UpdateCheck from "./UpdateCheck.svelte";
import WidgetFiles from "./WidgetFiles.svelte";

let { section } = $props();

const SECTIONS = [
  {
    id: "security",
    nav: "protection",
    title: "Default protection",
    text: "Keys can override these.",
    view: Protection,
    items: [
      [
        "Challenges per visitor",
        "rate limit ratelimit throttle requests window",
      ],
      ["Only allow my websites", "cors origins domains allowed websites"],
      ["Block curl, scripts and other non-browsers", "user agent bots ua"],
      [
        "Block requests missing browser headers",
        "sec-ch-ua accept-language accept-encoding referer",
      ],
    ],
  },
  {
    id: "lists",
    nav: "protection",
    title: "Shared lists",
    view: SharedLists,
    items: [["Shared lists", "ip list allowlist blocklist cidr networks"]],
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
      ["Where location comes from", "country geoip asn network"],
      ["Location database", "maxmind geolite ipinfo db-ip ip database"],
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
      ["Visitor IP addresses", "privacy gdpr anonymize shorten"],
      ["Record every challenge shown", "logging log challenges"],
      ["DuckDB memory and threads", "duckdb memory limit threads cpu ram"],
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
    id: "network",
    nav: "network",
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
    ],
  },
  {
    id: "widget",
    nav: "network",
    title: "Widget files",
    view: WidgetFiles,
    items: [
      ["Serve widget files from this server", "jsdelivr cdn self-host assets"],
      ["Versions", "widget version wasm webassembly"],
    ],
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
    id: "sessions",
    nav: "signin",
    title: "Sign-in sessions",
    view: Sessions,
    items: [["Sign-in sessions", "log out sign out browsers devices"]],
  },
  {
    id: "appearance",
    nav: "general",
    title: "Appearance",
    view: Appearance,
    items: [
      ["Theme", "dark mode light mode system"],
      ["Sign-in background", "login page wallpaper image color"],
    ],
  },
  {
    id: "transfer",
    nav: "general",
    title: "Backup",
    view: Transfer,
    items: [["Settings file", "export import backup json migrate copy"]],
  },
  {
    id: "about",
    nav: "general",
    title: "About",
    items: [["About", "version bun updates upgrade release"]],
  },
];

const NAV = [
  ["protection", "Protection"],
  ["data", "Data and location"],
  ["webhooks", "Webhooks"],
  ["network", "Network"],
  ["signin", "Sign-in"],
  ["general", "General"],
].map(([id, label]) => {
  const parts = SECTIONS.filter((s) => s.nav === id);
  return { id, label, first: parts[0].id, parts: parts.map((p) => p.id) };
});
const navOf = (id) => SECTIONS.find((s) => s.id === id)?.nav ?? NAV[0].id;
const auditPage = $derived(section === "audit" || section === "history");

let about = $state(null);
let current = $state(
  SECTIONS.some((s) => s.id === untrack(() => section))
    ? untrack(() => section)
    : "security",
);
let flash = $state(null);
let generation = $state(0);
let flashTimer = null;

let jumping = 0;
const show = (id, smooth = true) => {
  current = id;
  swap(`/settings/${id}`);
  const el = document.getElementById(`settings-${id}`);
  if (!el) return;
  jumping = Date.now();
  el.scrollIntoView({
    behavior:
      smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "smooth"
        : "instant",
    block: "start",
  });
};

$effect(() => {
  if (!section || !SECTIONS.some((s) => s.id === section)) return;
  const id = section;
  const start = Date.now();
  requestAnimationFrame(() => show(id, false));
  const body = document.getElementById("settingsBody");
  if (!body) return;
  const ro = new ResizeObserver(() => {
    if (Date.now() - start < 1500 && current === id) show(id, false);
  });
  ro.observe(body);
  const stop = setTimeout(() => ro.disconnect(), 1500);
  return () => {
    clearTimeout(stop);
    ro.disconnect();
  };
});

$effect(() => {
  const io = new IntersectionObserver(
    (entries) => {
      if (Date.now() - jumping < 800) return;
      const top = entries
        .filter((e) => e.isIntersecting)
        .sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top)[0];
      if (!top) return;
      current = top.target.id.slice(9);
      swap(`/settings/${current}`);
    },
    { rootMargin: "-64px 0px -60% 0px" },
  );
  for (const x of SECTIONS) {
    const el = document.getElementById(`settings-${x.id}`);
    if (el) io.observe(el);
  }
  return () => io.disconnect();
});

const jump = async (id, label) => {
  current = id;
  swap(`/settings/${id}`);
  jumping = Date.now();
  await tick();
  const box = document.getElementById(`settings-${id}`);
  const hit =
    box &&
    label !== SECTIONS.find((s) => s.id === id)?.title &&
    [...box.querySelectorAll("label, p, dt, th, span")].find(
      (el) => el.textContent.trim() === label,
    );
  let row = hit;
  while (row && !row.parentElement?.classList.contains("divide-y"))
    row = row.parentElement;
  row ||= hit;
  if (!row || !box.contains(row)) {
    show(id);
    return;
  }
  row.scrollIntoView({
    block: "center",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
  if (matchMedia("(pointer: fine)").matches)
    row
      .querySelector(
        "input:not([type=hidden]), button, [role=switch], select, textarea, a[href]",
      )
      ?.focus({ preventScroll: true });
  const body = document.getElementById("settingsBody").getBoundingClientRect();
  const r = row.getBoundingClientRect();
  clearTimeout(flashTimer);
  flash = {
    key: Date.now(),
    top: r.top - body.top,
    left: r.left - body.left - 8,
    width: r.width + 16,
    height: r.height,
  };
  flashTimer = setTimeout(() => {
    flash = null;
  }, 1600);
};

api("GET", "/about").then((r) => {
  if (r?.ver) about = r;
});

onDestroy(() => clearTimeout(flashTimer));
</script>

{#snippet signOutAction()}
  <Button onclick={() => signOut({ revoke: true })}>
    <Icon name="logout" size={14} />
    Sign out
  </Button>
{/snippet}

<PageHeader title="Instance settings" />

<LinkTabs
  label="Instance settings"
  items={[
    { href: pageHref("/settings"), label: "Settings", current: !auditPage },
    { href: pageHref("/settings/audit"), label: "Audit log", current: auditPage },
  ]}
/>

{#if auditPage}
<div class="max-w-4xl px-4 pt-5 pb-12 md:px-5">
  <History />
</div>
{:else}
<div id="settingsBody" class="relative flex items-start gap-10 px-4 pt-5 pb-12 max-lg:flex-col max-lg:gap-5 md:px-5">
  {#if flash}
    {#key flash.key}
      <span
        aria-hidden="true"
        class="flash pointer-events-none absolute rounded-lg bg-primary/8"
        style="top: {flash.top}px; left: {flash.left}px; width: {flash.width}px; height: {flash.height}px"
      ></span>
    {/key}
  {/if}
  <SectionNav
    label="Settings sections"
    items={NAV.map((n) => ({ id: n.id, label: n.label, dot: n.parts.some((id) => unsaved.has(id)) }))}
    bind:current={() => navOf(current), (id) => show(NAV.find((n) => n.id === id).first)}
    href={(id) => pageHref(`/settings/${NAV.find((n) => n.id === id).first}`)}
  >
    {#snippet wrap(links)}
      <SettingsSearch sections={SECTIONS} onpick={jump}>
        {@render links()}
      </SettingsSearch>
    {/snippet}
  </SectionNav>

  <div class="flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-6">
    {#each SECTIONS as s (s.id)}
      <div id="settings-{s.id}" class="scroll-mt-20">
        {#if s.bare}
          <s.view />
        {:else}
        <Group id="settings-{s.id}-title" title={s.title} description={s.text} action={s.id === "sessions" ? signOutAction : undefined}>
          {#if s.view}
            {#key s.id === "transfer" ? 0 : generation}
              <s.view onapplied={() => generation++} />
            {/key}
          {:else}
            <Skeleton data={about} sample={samples.about} label="Loading version details">
              {#snippet children(a)}
                <dl class="grid grid-cols-[8rem_1fr] gap-y-2 py-4 text-sm">
                  <dt class="text-muted-foreground">Cap</dt>
                  <dd class="tabular-nums">v{a.ver}</dd>
                  <dt class="text-muted-foreground">Bun</dt>
                  <dd class="tabular-nums">v{a.bun}</dd>
                  <UpdateCheck />
                </dl>
              {/snippet}
            </Skeleton>
          {/if}
        </Group>
        {/if}
      </div>
    {/each}
  </div>
</div>
{/if}

<style>
  @media (prefers-reduced-motion: no-preference) {
    .flash {
      animation: flash 1.6s cubic-bezier(0.23, 1, 0.32, 1) both;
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
