<script>
import { onDestroy, tick, untrack } from "svelte";
import { PageHeader, Section } from "../../components/cap/index.js";
import { api, authHash, url } from "../../lib/api.js";
import { me } from "../../lib/me.svelte.js";
import { trackSections } from "../../lib/sections.svelte.js";
import { addEntry, app, pageHref } from "../../lib/state.svelte.js";
import {
  drafts,
  unsaved,
} from "../../polish/instance-settings/dirty.svelte.js";
import PageNav from "../../polish/instance-settings/PageNav.svelte";
import SettingsSearch from "../../polish/instance-settings/SettingsSearch.svelte";
import Transfer from "../../polish/instance-settings/Transfer.svelte";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import Block from "../../polish/settings-c/Block.svelte";
import Sections from "../../polish/settings-c/Sections.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import ApiAccess from "../api/ApiAccess.svelte";
import McpAccess from "../api/McpAccess.svelte";
import About from "./About.svelte";
import Appearance from "./Appearance.svelte";
import Email from "./Email.svelte";
import History from "./History.svelte";
import Location from "./Location.svelte";
import Network from "./Network.svelte";
import Protection from "./Protection.svelte";
import SecuritySwitch from "./SecuritySwitch.svelte";
import ServerWebhooks from "./ServerWebhooks.svelte";
import Sessions from "./Sessions.svelte";
import SessionsDialog from "./SessionsDialog.svelte";
import SignInMethod from "./SignInMethod.svelte";
import Storage from "./Storage.svelte";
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
          bare: true,
          nav: "account",
          title: "Account",
          view: YourAccount,
          items: [
            ["Profile", "name avatar photo picture email account"],
            ["Password", "change password security"],
            [
              "Two-factor codes",
              "2fa totp mfa otp authenticator app email recovery backup codes lost phone security passkey",
            ],
            ["Connected accounts", "google github openid oauth link connect"],
            ["Passkeys", "webauthn touch id face id security key"],
          ],
        },
      ]
    : []),
  {
    id: "users",
    nav: "users",
    title: "Users",
    view: Users,
    bare: true,
    items: [
      [
        "Users",
        "people team members invite roles access admin active sessions",
      ],
    ],
  },
  {
    id: "sessions",
    block: "Signed-in browsers",
    nav: me.person ? "account" : "users",
    title: "Signed-in browsers",
    view: Sessions,
    items: [
      ["Signed-in browsers", "my sessions log out sign out devices"],
      ...(me.person
        ? [["Email me about new browsers", "alert notify login security"]]
        : []),
    ],
  },
  {
    id: "method",
    nav: "users",
    bare: true,
    title: "Sign-in",
    view: SignInMethod,
    items: [
      [
        "Ways to sign in",
        "users admin key proxy sso authentik authelia oidc google github passkey password magic link email code otp recovery",
      ],
      ["Require two-factor codes", "2fa mfa force everyone enforce"],
      ["Stay signed in for", "session length timeout expire sign out days"],
    ],
  },
  {
    id: "email",
    nav: "users",
    block: "Email",
    title: "Email",
    view: Email,
    items: [
      ["Email", "smtp resend postmark cloudflare send test"],
      ["Dashboard address in links", "url domain origin invite callback"],
    ],
  },
  {
    id: "security",
    nav: "captcha",
    block: "Defaults",
    title: "Defaults",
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
    nav: "captcha",
    block: "Defaults",
    title: "Signed AI agents",
    view: Network,
    part: "agents",
    items: [
      [
        "Extra hostnames for signed AI agents",
        "web bot auth signature agents hosts domains",
      ],
    ],
  },
  {
    id: "widget",
    nav: "captcha",
    block: "Widget files",
    title: "Widget files",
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
    nav: "data",
    block: "Visitor location",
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
    id: "iplists",
    nav: "data",
    block: "Downloaded lists",
    title: "VPN and datacenter IPs",
    view: Network,
    part: "iplists",
    items: [
      [
        "Update VPN, datacenter and Tor IPs",
        "ip list hosting cloud exit node proxy download github own url address schedule",
      ],
    ],
  },
  {
    id: "emails",
    nav: "data",
    block: "Downloaded lists",
    title: "Temporary emails",
    view: Network,
    part: "emails",
    items: [
      [
        "Update temporary email domains",
        "disposable temp mail throwaway domains download github mirror url schedule",
      ],
    ],
  },
  {
    id: "analytics",
    nav: "data",
    block: "Event storage",
    title: "Event storage",
    view: Storage,
    items: [
      ["ClickHouse database", "storage disk events"],
      ["Keep events for", "retention delete old days"],
      ["Visitor IP addresses", "privacy gdpr anonymize shorten full"],
      ["Record every challenge shown", "logging log challenges"],
      ["DuckDB memory", "limit ram"],
      ["DuckDB threads", "cpu"],
    ],
  },
  {
    id: "api",
    bare: true,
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
    bare: true,
    nav: "api",
    title: "MCP",
    view: McpAccess,
    items: [
      [
        "Connected apps",
        "oauth agents revoke disconnect connect claude code cursor codex gemini vscode",
      ],
      ["Server URL", "mcp address tools"],
    ],
  },
  {
    id: "appearance",
    nav: "general",
    bare: true,
    title: "Appearance",
    view: Appearance,
    items: [
      ...(me.person ? [] : [["Theme", "dark mode light mode system"]]),
      [
        "Charts style",
        "pride flag rainbow trans lesbian gay bi pan lgbt colors chart",
      ],
      ...(me.admin
        ? [
            [
              "Map style",
              "event map openfreemap versatiles maplibre tiles address hide map",
            ],
            [
              "Sign-in background",
              "login page wallpaper image color pride flag",
            ],
          ]
        : []),
    ],
  },
  {
    id: "about",
    nav: "general",
    block: "Updates",
    title: "Updates",
    view: About,
    items: [
      [
        "Update checks",
        "version bun upgrade release security about notices telemetry",
      ],
    ],
  },
  {
    id: "webhooks",
    nav: "general",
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
    id: "addresses",
    nav: "general",
    within: true,
    title: "Private addresses",
    view: Network,
    part: "addresses",
    items: [
      [
        "Let webhooks and feeds reach private addresses",
        "private loopback lan localhost n8n ssrf",
      ],
    ],
  },
  {
    id: "transfer",
    nav: "general",
    block: "Backup",
    title: "Backup",
    view: Transfer,
    items: [
      ["Export settings", "settings file backup json migrate copy download"],
      ["Import settings", "settings file restore json migrate upload"],
    ],
  },
  {
    id: "audit",
    nav: "audit",
    title: "Audit log",
    items: [
      [
        "Audit log",
        "history changes logs sign-ins failed logins who ip retention keep days delete",
      ],
    ],
  },
].filter((s) => me.admin || OWN.has(s.id));

const cardsOf = (nav) =>
  SECTIONS.filter((s) => s.nav === nav && !s.within).reduce((cards, s) => {
    const last = cards.at(-1)?.[0];
    if (last && !last.bare && !s.bare && last.block === s.block)
      cards.at(-1).push(s);
    else cards.push([s]);
    return cards;
  }, []);

const MOVED = {
  "active-sessions": me.person ? "users" : "sessions",
  network: "agents",
  server: "about",
  proxy: "method",
  history: "audit",
};

const PAGES = [
  ["account", "Account", "user"],
  ["general", "General", "settings"],
  ["captcha", "Captcha", "shield"],
  ["data", "Data", "database"],
  ["users", "Users", "users"],
  ["api", "API & MCP", "key"],
  ["audit", "Audit log", "clock"],
]
  .map(([id, label, icon]) => ({
    id,
    label,
    icon,
    parts: SECTIONS.filter((s) => s.nav === id).map((s) => s.id),
  }))
  .filter((p) => p.parts.length);

const ORDER = PAGES.flatMap((p) => p.parts);
const pageOf = (id) => PAGES.find((p) => p.parts.includes(id)) ?? PAGES[0];
const SEARCHED = ORDER.map((id) => SECTIONS.find((s) => s.id === id)).map(
  (s) => ({ ...s, title: pageOf(s.id).label }),
);
const openUser = $derived(
  me.admin && section === "users" ? (app.route.id ?? null) : null,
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
  ids: () => ORDER,
  body: "settingsBody",
  prefix: "settings-",
  asked,
  routed: () => app.route && (asked() || ORDER[0]),
  pathOf: (id) =>
    `/settings/${id}${id === "users" && app.route.id ? `/${app.route.id}` : ""}`,
  targetOf: (id) =>
    document.getElementById(
      pageOf(id).parts[0] === id
        ? `settings-nav-${pageOf(id).id}`
        : `settings-${id}`,
    ),
});
const { show } = spy;
const page = $derived(pageOf(spy.current).id);

const go = (id) => {
  if (pageOf(id).id !== page || app.route.id) addEntry();
  app.route = { view: "settings", section: id };
  return show(id);
};

let directory = $state(null);
let sessionsOf = $state(null);
let sessionsOpen = $state(false);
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

untrack(loadSessions);

const viewSessions = (id) => {
  sessionsOf = id;
  sessionsOpen = true;
  loadSessions();
};

$effect(() => {
  if (section === "active-sessions" && me.admin && me.person)
    untrack(() => viewSessions("all"));
});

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
  await go(id);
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
loadAbout();

onDestroy(() => clearTimeout(flashTimer));

let saving = $state(false);
const pending = $derived(
  [...unsaved].flatMap(([id, s]) =>
    s.changes.map((c) => ({ ...c, key: `${id}:${c.key}` })),
  ),
);

let failure = $state("");
let undo = $state(null);
$effect(() => {
  JSON.stringify(pending);
  failure = "";
});

const saveAll = async () => {
  if (saving) return;
  failure = "";
  saving = true;
  let failed = null;
  const before = [...unsaved.values()].map((s) => s.before());
  for (const [id, s] of [...unsaved])
    if ((await s.save()) === false) failed ??= id;
  await tick();
  if (failed)
    failure = `${SECTIONS.find((s) => s.id === failed).title} didn't save`;
  if (!failed && !unsaved.size)
    undo = () => {
      for (const put of before) put();
    };
  saving = false;
  if (!failed) return;
  await go(failed);
  document
    .querySelector(`#settings-${failed} [role=alert]`)
    ?.scrollIntoView({ block: "center" });
};

const reveal = async (item) => {
  const id = item.key.split(":")[0];
  if (pageOf(id).id !== page) await go(id);
};

const discardAll = () => {
  const restore = [...unsaved.values()].map((s) => s.discard());
  return () => {
    for (const put of restore) put();
  };
};
</script>

{#snippet view(s)}
  {#key s.id === "transfer" ? 0 : generation}
    {#if s.view === Sessions}
      <Sessions bind:browsers people={directory?.people ?? []} reload={loadSessions} />
      {#if me.person?.canChangeEmail || me.person?.alerts}<SecuritySwitch icon="bell" label="Email me about new browsers" field="alerts" />{/if}
    {:else if s.view === YourAccount}
      <YourAccount onSessionsChanged={loadSessions} />
    {:else if s.view === About}
      <About {about} error={aboutError} onretry={loadAbout} />
    {:else if s.view === ApiAccess}
      <ApiAccess docs={!!about && about.runtime !== "cloudflare-workers"} />
    {:else}
    <s.view part={s.part} onapplied={() => {
      drafts.clear();
      generation++;
    }} />
    {/if}
  {/key}
{/snippet}

<PageHeader title={me.admin ? "Instance settings" : "Settings"} />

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
  <nav
    aria-label="Settings sections"
    class="side shrink-0 self-start max-lg:w-full max-md:sticky max-md:top-1 max-md:z-20 max-md:-mx-4 max-md:-my-2 max-md:w-auto max-md:self-stretch max-md:bg-background max-md:px-4 max-md:py-2 lg:sticky lg:top-16 [scrollbar-width:none]"
  >
    <SettingsSearch sections={SEARCHED} onpick={jump}>
      <PageNav
        pages={PAGES.map((p) => ({ ...p, dot: p.parts.some((id) => unsaved.has(id)) }))}
        {page}
        href={(id) => pageHref(`/settings/${PAGES.find((p) => p.id === id).parts[0]}`)}
        onpage={(id) => go(PAGES.find((p) => p.id === id).parts[0])}
      />
    </SettingsSearch>
  </nav>

  {#each PAGES as n (n.id)}
  <div class="w-full min-w-0 flex-1" hidden={n.id !== page}>
  {#if n.id === "audit"}
    {#if page === "audit"}<div id="settings-nav-audit" class="max-w-[52rem]"><div id="settings-audit"><History /></div></div>{/if}
  {:else}
  <Sections>
      <Section id="settings-nav-{n.id}" title={n.label} untitled={n.id === "account" || (n.id === "users" && !!openUser)}>
        {#each cardsOf(n.id) as card (card[0].id)}
        {@const s = card[0]}
        <div class="contents" hidden={n.id === "users" && !!openUser && s.view !== Users}>
        {#if s.view === Users}
          <div id="settings-users" class="scroll-mt-20 max-md:scroll-mt-28">
            <Users open={openUser} bind:browsers bind:data={directory} {viewSessions} onSessionsChanged={loadSessions} />
          </div>
        {:else if s.bare}
          <div id="settings-{s.id}" class="flex scroll-mt-20 flex-col gap-6 max-md:scroll-mt-28">{@render view(s)}</div>
        {:else}
          <Block title={s.block}>
            {#each card as part (part.id)}
              <div id="settings-{part.id}" class="divide-y divide-border scroll-mt-20 max-md:scroll-mt-28">
                {@render view(part)}
              </div>
            {/each}
          </Block>
        {/if}
        </div>
        {/each}
      </Section>
  </Sections>
  {/if}
  </div>
  {/each}
</div>
<SessionsDialog bind:open={sessionsOpen} of={sessionsOf} bind:browsers people={directory?.people ?? []} reload={loadSessions} />
<SaveBar bind:undo dirty={unsaved.size > 0} items={pending} error={failure} {saving} onjump={reveal} onsave={saveAll} ondiscard={discardAll} />

<style>
  @media (min-width: 64rem) {
    .side {
      width: 13rem;
      max-height: calc(100dvh - 5rem);
      overflow-y: auto;
      padding-bottom: 1rem;
    }
  }
  @media (min-width: 80rem) {
    .side {
      width: 14rem;
    }
  }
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
