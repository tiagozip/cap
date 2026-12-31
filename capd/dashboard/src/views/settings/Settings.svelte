<script>
import { onDestroy, tick, untrack } from "svelte";
import {
  Button,
  Group,
  Icon,
  LoadError,
  PageHeader,
  Section,
  SectionNav,
} from "../../components/cap/index.js";
import { api, authHash, signOut, url } from "../../lib/api.js";
import { me } from "../../lib/me.svelte.js";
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
import Email from "./Email.svelte";
import History from "./History.svelte";
import InstanceTabs from "./InstanceTabs.svelte";
import Location from "./Location.svelte";
import Network from "./Network.svelte";
import Protection from "./Protection.svelte";
import ServerWebhooks from "./ServerWebhooks.svelte";
import Sessions from "./Sessions.svelte";
import SignInMethod from "./SignInMethod.svelte";
import Storage from "./Storage.svelte";
import UpdateCheck from "./UpdateCheck.svelte";
import Users from "./Users.svelte";
import WidgetFiles from "./WidgetFiles.svelte";
import YourAccount from "./YourAccount.svelte";

let { section } = $props();

const OWN = new Set(["account", "sessions", "api", "mcp", "appearance"]);

const SECTIONS = [
  ...(me.person
    ? [
        {
          id: "account",
          nav: "account",
          title: "Your account",
          view: YourAccount,
          items: [
            ["Profile", "name avatar photo picture email account"],
            ["Password", "change password security"],
            ["Passkeys", "webauthn touch id face id security key"],
          ],
        },
        {
          id: "sessions",
          nav: "account",
          title: "Signed-in browsers",
          view: Sessions,
          items: [
            ["Signed-in browsers", "my sessions log out sign out devices"],
          ],
        },
      ]
    : []),
  {
    id: "method",
    nav: "signin",
    title: "Ways to sign in",
    view: SignInMethod,
    items: [
      [
        "Ways to sign in",
        "users admin key proxy sso authentik authelia oidc google github passkey password magic link recovery",
      ],
    ],
  },
  {
    id: "users",
    nav: "signin",
    title: "Users",
    view: Users,
    bare: true,
    items: [["Users", "people team members invite roles access admin"]],
  },
  {
    id: "active-sessions",
    nav: "active-sessions",
    title: "Active sessions",
    view: Sessions,
    items: [["Active sessions", "all users browsers devices sign out"]],
  },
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
    title: "Server webhooks",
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
    id: "email",
    nav: "webhooks",
    title: "Email",
    view: Email,
    loose: true,
    items: [
      ["Email", "smtp resend postmark cloudflare send test"],
      ["Dashboard address in links", "url domain origin invite callback"],
    ],
  },
  {
    id: "addresses",
    nav: "webhooks",
    title: "Private addresses",
    view: Network,
    part: "addresses",
    loose: true,
    items: [
      [
        "Let webhooks and feeds reach private addresses",
        "private loopback lan localhost n8n ssrf",
      ],
    ],
  },
  {
    id: "security",
    nav: "keys",
    title: "Who can request challenges",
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
    id: "agents",
    nav: "keys",
    title: "Signed AI agents",
    view: Network,
    part: "agents",
    loose: true,
    items: [
      [
        "Hostnames for signed AI agents",
        "web bot auth signature agents hosts domains",
      ],
    ],
  },
  {
    id: "emails",
    nav: "keys",
    title: "Temporary emails",
    view: Network,
    part: "emails",
    loose: true,
    items: [
      [
        "Update the temporary email list every week",
        "disposable temp mail throwaway domains download github mirror url",
      ],
    ],
  },
  {
    id: "widget",
    nav: "widget",
    title: "Widget files",
    loose: true,
    view: WidgetFiles,
    items: [
      [
        "Serve widget files from this server",
        "jsdelivr cdn self-host assets update automatically upgrade release versions wasm webassembly",
      ],
    ],
  },
  {
    id: "ipdata",
    nav: "visitors",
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
    nav: "visitors",
    title: "Event storage",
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
      [
        "Map style",
        "event map openfreemap versatiles maplibre tiles address hide map",
      ],
      ["Sign-in background", "login page wallpaper image color pride flag"],
    ],
  },
  {
    id: "about",
    nav: "updates",
    title: "Versions",
    items: [["About", "version bun updates upgrade release"]],
  },
  {
    id: "transfer",
    nav: "updates",
    title: "Backup",
    loose: true,
    view: Transfer,
    items: [["Settings file", "export import backup json migrate copy"]],
  },
].filter((s) => me.admin || OWN.has(s.id));

const cardsOf = (nav) =>
  SECTIONS.filter((s) => s.nav === nav).reduce((cards, s) => {
    if (s.loose && cards.at(-1)?.[0].loose) cards.at(-1).push(s);
    else cards.push([s]);
    return cards;
  }, []);

const MOVED = {
  ...(!me.person && { sessions: "active-sessions" }),
  network: "agents",
  server: "about",
  proxy: "method",
};

const NAV = [
  ["account", "Your account"],
  ["signin", me.admin ? "Users and sign-in" : "Sign-in"],
  ["active-sessions", "Active sessions"],
  ["api", "API and MCP"],
  ["webhooks", "Webhooks and email"],
  ["keys", "All site keys"],
  ["widget", "Widget files"],
  ["visitors", "Visitor data"],
  ["appearance", "Appearance"],
  ["updates", "Updates and backup"],
]
  .map(([id, label]) => {
    const parts = SECTIONS.filter((s) => s.nav === id).map((s) => s.id);
    return { id, label, parts };
  })
  .filter((n) => n.parts.length);
const navOf = (id) => SECTIONS.find((s) => s.id === id)?.nav ?? NAV[0].id;
const firstOf = (id) => NAV.find((n) => n.id === id).parts[0];
const auditPage = $derived(
  me.admin && (section === "audit" || section === "history"),
);

let about = $state(recall("/about") ?? null);
let aboutError = $state("");
let flash = $state(null);
let generation = $state(0);
let flashTimer = null;
let jumpTurn = 0;

const asked = () => {
  const id = MOVED[section] ?? section;
  return SECTIONS.some((s) => s.id === id) ? id : "";
};
const spy = trackSections({
  ids: () => SECTIONS.map((s) => s.id),
  body: "settingsBody",
  prefix: "settings-",
  asked,
  routed: asked,
  pathOf: (id) => `/settings/${id}`,
  targetOf: (id) =>
    document.getElementById(
      NAV.some((n) => n.parts[0] === id)
        ? `settings-nav-${navOf(id)}`
        : `settings-${id}`,
    ),
});
const { show } = spy;

let directory = $state(null);
let filter = $state("");
let browsers = $state({ rows: null, error: "", leaving: new Set() });
let request = 0;
const loadSessions = async () => {
  const turn = ++request;
  const rows = await api("GET", "/settings/sessions");
  if (turn !== request) return;
  if (!Array.isArray(rows)) {
    browsers.error = rows?.error || "Couldn't load sessions";
    return;
  }
  browsers.error = "";
  const hash = authHash();
  browsers.rows = rows
    .map((s) => ({
      ...s,
      current: s.current ?? !!hash?.endsWith(s.token),
    }))
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        Date.parse(b.seen) - Date.parse(a.seen),
    );
};

$effect(() => {
  if (!auditPage) untrack(loadSessions);
});

const viewSessions = async (id) => {
  filter = id;
  await tick();
  show("active-sessions");
  loadSessions();
};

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

{#snippet view(s)}
  {#key s.id === "transfer" ? 0 : generation}
    {#if s.view === Sessions}
      <Sessions instance={s.id === "active-sessions"} bind:browsers bind:filter people={directory?.people ?? []} reload={loadSessions} />
    {:else if s.view === YourAccount}
      <YourAccount onSessionsChanged={loadSessions} />
    {:else}
    <s.view part={s.part} onapplied={() => {
      drafts.clear();
      generation++;
    }} />
    {/if}
  {/key}
{/snippet}

{#if auditPage}
<History />
{:else}
<PageHeader title={me.admin ? "Instance settings" : "Settings"} />

{#if me.admin}<InstanceTabs />{/if}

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
    {#each NAV as n (n.id)}
      <Section id="settings-nav-{n.id}" title={n.label}>
        {#each cardsOf(n.id) as card (card[0].id)}
        {@const s = card[0]}
        {#if s.loose}
          <Group title={n.label}>
            {#each card as part (part.id)}
              <div id="settings-{part.id}" class="scroll-mt-20 max-md:scroll-mt-28">
                {@render view(part)}
              </div>
            {/each}
          </Group>
        {:else}
          <div id="settings-{s.id}" class="scroll-mt-20 max-md:scroll-mt-28">
            {#if s.view === Users}
              <Users bind:data={directory} {viewSessions} onSessionsChanged={loadSessions} />
            {:else if s.bare}
              <s.view />
            {:else}
            <Group id="settings-{s.id}-title" title={s.title} action={s.id === "sessions" || (!me.person && s.id === "active-sessions") ? signOutAction : s.id === "api" && about?.runtime !== "cloudflare-workers" ? apiDocsAction : undefined}>
              {#if s.view}
                {@render view(s)}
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
        {/if}
        {/each}
      </Section>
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
