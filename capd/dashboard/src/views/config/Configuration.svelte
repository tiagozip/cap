<script>
import { onDestroy, tick, untrack } from "svelte";
import {
  Button,
  Dialog,
  Group,
  Icon,
  Input,
  PageHeader,
  Row,
  SectionNav,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { ago } from "../../lib/format.js";
import { app, loadKeys, navigate } from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { describe } from "../../polish/key-settings/changes.js";
import { drafts } from "../../polish/key-settings/drafts.js";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import PeopleTabs from "../accounts/PeopleTabs.svelte";
import Integration from "../integration/Integration.svelte";
import { accountsOn, PROJECT_SETTINGS_TABS } from "../keyTabs.js";
import Webhooks from "../rules/Webhooks.svelte";
import Accounts from "./Accounts.svelte";
import Advanced from "./Advanced.svelte";
import Connectors from "./Connectors.svelte";
import DangerZone from "./DangerZone.svelte";
import DeleteProject from "./DeleteProject.svelte";
import {
  ACCOUNT_LIMITS,
  CODE_LIMIT_FIELDS,
  changesOf,
  formFrom,
  payloadOf,
} from "./form.js";
import Limits from "./Limits.svelte";
import { normalizeOrigin } from "./origins.js";
import Project from "./Project.svelte";
import ShareLinks from "./ShareLinks.svelte";
import Sync from "./Sync.svelte";
import WidgetDemo from "./WidgetDemo.svelte";

const siteKey = app.key.siteKey;
const gateSeen = $derived(
  app.keys.find((k) => k.siteKey === siteKey)?.gateSeen,
);
let form = $state(drafts.get(siteKey) ?? formFrom(app.key));
drafts.delete(siteKey);
let errors = $state({});
let originBad = $state({});
let saving = $state("");
let hooks = $state(null);
let demoOpen = $state(false);
let bar = $state();
let turningOff = $state(false);

let copyFrom = $state("");
const others = $derived(
  (app.keys ?? [])
    .filter((k) => k.siteKey !== siteKey)
    .map((k) => [k.siteKey, k.name || k.siteKey]),
);

async function copySettings(from) {
  const res = await api("GET", `/keys/${from}`);
  copyFrom = "";
  if (!res?.key?.config) {
    toast(res?.error || "Couldn't load that key's settings", "error");
    return;
  }
  const next = formFrom({ name: form.name, config: res.key.config });
  if (!Object.keys(changesOf(next, form)).length) {
    toast(`${res.key.name || from} already has the same settings`);
    return;
  }
  form = next;
  errors = {};
  originBad = {};
  toast(`Copied from ${res.key.name || from}. Review and save.`);
}

const loadHooks = () =>
  api("GET", `/keys/${app.key.siteKey}/webhooks`).then((h) => {
    hooks = Array.isArray(h) ? h : [];
  });
loadCatalog().then(loadHooks);

const baseline = $derived(formFrom(app.key));
const changes = $derived(changesOf(form, baseline));
const dirty = $derived(
  Object.keys(changes).length > 0 ||
    form.corsOn !== baseline.corsOn ||
    form.headersOn !== baseline.headersOn ||
    JSON.stringify(form.origins.filter((o) => o.trim())) !==
      JSON.stringify(baseline.origins),
);

const items = $derived(
  describe(changes, payloadOf(baseline), {
    ratelimitMax: app.settings.ratelimit?.max ?? 30,
    ratelimitDuration: app.settings.ratelimit?.duration ?? 5000,
  }),
);

onDestroy(() => {
  if (dirty) drafts.set(siteKey, $state.snapshot(form));
});

$effect(() => {
  JSON.stringify(form);
  errors = {};
});

const ACCESS_FIELDS = [
  "ratelimitMax",
  "ratelimitDuration",
  "corsOrigins",
  "blockNonBrowserUA",
  "requiredHeaders",
];
const PUZZLE_FIELDS = [
  "protocol",
  "sha256Fallback",
  "difficulty",
  "hashwxDifficulty",
  "challengeCount",
  "obfuscationLevel",
];
const ERROR_SECTIONS = {
  name: "general",
  difficulty: "puzzle",
  challengeCount: "puzzle",
  ratelimitMax: "access",
  ratelimitSeconds: "access",
  origins: "access",
};

const inRange = (v, min, max) =>
  v !== null && Number.isFinite(v) && v >= min && v <= max;

function validate() {
  const p = payloadOf(form);
  const next = {};
  if (!p.name) next.name = "Give this key a name so you can find it later.";
  const sha = form.protocol === "sha256-pow" || p.sha256Fallback;
  if (sha && !inRange(p.difficulty, 1, 8))
    next.difficulty = "Difficulty must be a whole number from 1 to 8.";
  if (sha && !inRange(p.challengeCount, 1, 500))
    next.challengeCount = "Challenge count must be from 1 to 500.";
  if (p.ratelimitMax !== null && !inRange(p.ratelimitMax, 1, 10000))
    next.ratelimitMax = "Max requests must be from 1 to 10,000.";
  if (
    p.ratelimitDuration !== null &&
    !inRange(p.ratelimitDuration, 1000, 3_600_000)
  )
    next.ratelimitSeconds = "The time window must be from 1 to 3,600 seconds.";
  const badOrigin = form.corsOn
    ? form.origins.findIndex((o) => o.trim() && !normalizeOrigin(o))
    : -1;
  if (badOrigin >= 0) {
    originBad = { [badOrigin]: true };
    next.origins = "Enter a website like example.com or *.example.com.";
  }
  if (form.corsOn && badOrigin < 0 && !p.corsOrigins)
    next.origins = "Add a website, or turn this off.";
  for (const [k, [, min, max]] of Object.entries(ACCOUNT_LIMITS))
    if (
      form.accountEnabled &&
      (!inRange(p.account[k], min, max) || !Number.isInteger(p.account[k]))
    )
      next[`account.${k}`] =
        `Enter a whole number from ${min.toLocaleString()} to ${max.toLocaleString()}.`;
  errors = next;
  const first = Object.keys(next)[0];
  if (!first) return true;
  const ids = {
    name: "cfgName",
    difficulty: "cfgDifficulty",
    challengeCount: "cfgChallengeCount",
    ratelimitMax: "cfgRatelimitMax",
    ratelimitSeconds: "cfgRatelimitSeconds",
    origins: `cfgOrigin-${Math.max(badOrigin, 0)}`,
  };
  show(
    ERROR_SECTIONS[first] ??
      (CODE_LIMIT_FIELDS.includes(first.slice(8)) ? "limits" : "thresholds"),
  );
  tick().then(() =>
    document
      .getElementById(ids[first] ?? `cfgAccount-${first.slice(8)}`)
      ?.focus(),
  );
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    bar?.animate(
      { translate: ["0", "-4px", "3px", "-2px", "1px", "0"] },
      { duration: 320, easing: "ease-out" },
    );
  return false;
}

async function save() {
  if (saving || !validate()) return;
  if (!Object.keys(changes).length) {
    form = formFrom(app.key);
    return;
  }
  if (
    changes.account?.enabled === false &&
    app.key.config.account?.enabled === true
  ) {
    turningOff = true;
    return;
  }
  await persist(false);
}

async function persist(wipe) {
  const body = { ...changes };
  saving = "Saving";
  const res = await api("PUT", `/keys/${app.key.siteKey}/config`, body);
  if (res?.success && wipe) {
    const gone = await api("DELETE", `/keys/${app.key.siteKey}/accounts/data`);
    if (!gone?.success)
      toast(gone?.error || "Couldn't delete account data", "error");
  }
  saving = "";
  turningOff = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't save your changes", "error");
    return;
  }
  const { name, ...config } = body;
  Object.assign(app.key.config, config);
  if (name !== undefined) app.key.name = name;
  if (name !== undefined || config.account?.enabled !== undefined) loadKeys();
  form = formFrom(app.key);
  toast("Settings saved");
}
const projectPage = $derived(app.route.tab === "project");

const accountRest = (f) =>
  JSON.stringify(
    Object.entries(payloadOf(f).account).filter(
      ([k]) => !(k in ACCOUNT_LIMITS),
    ),
  );
const limitDirty = (k) =>
  `${form.accountLimits[k]}` !== `${baseline.accountLimits[k]}`;
const limitsDirty = $derived(CODE_LIMIT_FIELDS.some(limitDirty));
const thresholdsDirty = $derived(
  Object.keys(ACCOUNT_LIMITS)
    .filter((k) => !CODE_LIMIT_FIELDS.includes(k))
    .some(limitDirty),
);

const accountsSaved = $derived(
  app.key.config.account?.enabled === true || accountsOn(app.key.siteKey),
);

const sections = $derived(
  projectPage
    ? [
        { id: "project", label: "Project" },
        {
          id: "accounts",
          label: "Accounts",
          dot: accountRest(form) !== accountRest(baseline),
        },
        ...(form.accountEnabled
          ? [
              { id: "limits", label: "Code limits", dot: limitsDirty },
              {
                id: "thresholds",
                label: "Check thresholds",
                dot: thresholdsDirty,
              },
            ]
          : []),
        ...(accountsSaved ? [{ id: "connectors", label: "Connectors" }] : []),
        { id: "webhooks", label: "Webhooks" },
        { id: "sync", label: "Feeds and syncing" },
        { id: "danger", label: "Danger zone" },
      ]
    : [
        { id: "install", label: "Install" },
        { id: "general", label: "General", dot: "name" in changes },
        {
          id: "access",
          label: "Access",
          dot: ACCESS_FIELDS.some((k) => k in changes),
        },
        {
          id: "puzzle",
          label: "Puzzle",
          dot: PUZZLE_FIELDS.some((k) => k in changes),
        },
        { id: "share-links", label: "Share links" },
        { id: "danger", label: "Danger zone" },
      ],
);

const sectionHref = (id) => `#/keys/${siteKey}/${app.route.tab}?section=${id}`;

const sectionInHash = () =>
  new URLSearchParams(location.hash.split("?")[1]).get("section") ?? "";
let section = $state(sectionInHash());
$effect.pre(() => {
  if (!sections.some((s) => s.id === section)) section = sections[0].id;
});

let jumping = 0;
function show(id, smooth = true) {
  section = id;
  const hash = sectionHref(id);
  if (location.hash !== hash) history.replaceState(null, "", hash);
  const el = document.getElementById(`sec-${id}`);
  if (!el) return;
  jumping = Date.now();
  el.scrollIntoView({
    behavior: smooth ? "smooth" : "instant",
    block: "start",
  });
}

$effect(() => {
  const first = untrack(sectionInHash);
  if (!first) return;
  const start = Date.now();
  requestAnimationFrame(() => show(first, false));
  const body = document.getElementById("configBody");
  if (!body) return;
  const ro = new ResizeObserver(() => {
    if (Date.now() - start < 1500 && section === first) show(first, false);
  });
  ro.observe(body);
  const stop = setTimeout(() => ro.disconnect(), 1500);
  return () => {
    clearTimeout(stop);
    ro.disconnect();
  };
});

$effect(() => {
  const ids = sections.map((x) => x.id);
  const els = ids
    .map((id) => document.getElementById(`sec-${id}`))
    .filter(Boolean);
  const io = new IntersectionObserver(
    (entries) => {
      if (Date.now() - jumping < 800) return;
      const top = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) section = top.target.id.slice(4);
    },
    { rootMargin: "-64px 0px -60% 0px" },
  );
  for (const el of els) io.observe(el);
  return () => io.disconnect();
});
</script>

<PageHeader title={projectPage ? "Project settings" : "Settings"} />
{#if projectPage}<PeopleTabs tabs={PROJECT_SETTINGS_TABS} label="Project settings" />{/if}

<Dialog
  bind:open={turningOff}
  title="Turn off account protection?"
  description="Cap stops checking logins and signups, and the Accounts pages leave the sidebar. You can keep what Cap has collected or delete it for good."
>
  {#snippet footer()}
    <Button disabled={!!saving} onclick={() => (turningOff = false)}>Cancel</Button>
    <Button disabled={!!saving} onclick={() => persist(false)}>Keep data</Button>
    <Button variant="danger" aria-busy={!!saving} disabled={!!saving} onclick={() => persist(true)}>Delete data</Button>
  {/snippet}
</Dialog>

<div id="configBody" class="flex items-start gap-10 px-4 pt-5 pb-12 max-lg:flex-col max-lg:gap-5 md:px-5">
<SectionNav
  label="Settings sections"
  items={sections}
  bind:current={section}
  href={sectionHref}
  onselect={show}
/>
<div class="flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-6">
  {#if !projectPage}
  <div id="sec-install" class="scroll-mt-20">
    <Integration onreset={() => show("danger")} />
  </div>

  <form
    class="flex flex-col gap-6"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <div id="sec-general" class="scroll-mt-20">
    <Group id="cfgGeneral" title="General">
      <Row label="Key name" for="cfgName">
        <div class="flex w-full flex-col gap-1.5 md:max-w-sm">
          <Input
            id="cfgName"
            type="text"
            maxlength="600"
            autocomplete="off"
            invalid={!!errors.name}
            aria-describedby={errors.name ? "cfgName-error" : undefined}
            bind:value={form.name}
          />
          {#if errors.name}<p id="cfgName-error" class="text-sm text-destructive">{errors.name}</p>{/if}
        </div>
      </Row>
      {#if others.length}
        <Row label="Copy settings from" for="cfgCopyFrom">
          <Select
            id="cfgCopyFrom"
            class="w-full md:w-64"
            options={[["", "Choose a key"], ...others]}
            bind:value={
              () => copyFrom,
              (v) => {
                copyFrom = v;
                if (v) copySettings(v);
              }
            }
          />
        </Row>
      {/if}
      <Row label="Try this widget">
        <Button onclick={() => (demoOpen = true)}>
          <Icon name="eye" size={14} />
          Open demo
        </Button>
      </Row>
      <Row
        label="Cap Gate"
        help={gateSeen
          ? `Connected. Last report ${ago(gateSeen)}.`
          : "Run Cap Gate with this key's endpoint and secret to see what it blocks here."}
      >
        {#if gateSeen}
          <Button onclick={() => navigate({ view: "key", siteKey, tab: "gate" })}>Open Gate stats</Button>
        {:else}
          <Button href="https://trycap.dev/guide/gate/#capd-integration" target="_blank" rel="noopener">
            Read the setup guide
            <Icon name="external" size={13} />
          </Button>
        {/if}
      </Row>
    </Group>
    </div>

    <div id="sec-access" class="scroll-mt-20">
      <Limits bind:form bind:originBad {errors} />
    </div>

    <div id="sec-puzzle" class="scroll-mt-20">
      <Advanced bind:form {errors} {baseline} />
    </div>
  </form>

  <div id="sec-share-links" class="scroll-mt-20">
    <ShareLinks />
  </div>

  <div id="sec-danger" class="scroll-mt-20">
    <DangerZone />
  </div>
  {:else}
  <div id="sec-project" class="scroll-mt-20">
    <Project />
  </div>

  <form
    class="flex flex-col gap-6"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <Accounts bind:form {errors} />
  </form>

  {#if accountsSaved}
    <div id="sec-connectors" class="scroll-mt-20">
      <Connectors />
    </div>
  {/if}

  {#if hooks}
    <div id="sec-webhooks" class="scroll-mt-20">
      <Webhooks siteKey={app.key.siteKey} bind:hooks onchange={loadHooks} />
    </div>
    <div id="sec-sync" class="scroll-mt-20">
      <Sync {hooks} />
    </div>
  {/if}

  <div id="sec-danger" class="scroll-mt-20">
    <DeleteProject />
  </div>
  {/if}
</div>
</div>

<WidgetDemo bind:open={demoOpen} {dirty} onsave={save} />

<svelte:window
  onhashchange={() => {
    const next = sectionInHash();
    if (next && next !== section) show(next);
  }}
  onkeydown={(e) => {
    if (e.key !== "s" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    if (!dirty || document.querySelector("[role=dialog]")) return;
    e.preventDefault();
    save();
  }}
  onbeforeunload={(e) => {
    if (dirty) e.preventDefault();
  }}
/>

{#if dirty}
  <SaveBar
    bind:bar
    {items}
    invalid={Object.keys(errors).length > 0}
    saving={!!saving}
    onsave={save}
    ondiscard={() => {
      const kept = $state.snapshot(form);
      form = formFrom(app.key);
      errors = {};
      originBad = {};
      undoable({
        message: "Changes discarded",
        commit: () => null,
        undo: () => {
          form = kept;
        },
      });
    }}
  />
{/if}
