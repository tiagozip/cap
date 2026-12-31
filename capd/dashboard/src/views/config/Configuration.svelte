<script>
import { tick, untrack } from "svelte";
import {
  Button,
  Dialog,
  Field,
  Group,
  Icon,
  Input,
  PageHeader,
  Row,
  Section,
  SectionNav,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { loadCatalog } from "../../lib/catalog.svelte.js";
import { can, managesProject } from "../../lib/me.svelte.js";
import { trackSections } from "../../lib/sections.svelte.js";
import { app, keyPath, loadKeys, projectOf } from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import {
  installKnown,
  learnInstall,
} from "../../polish/config-general/install-state.js";
import { remembered } from "../../polish/config-general/remembered.js";
import { describe } from "../../polish/key-settings/changes.js";
import { drafts } from "../../polish/key-settings/drafts.js";
import SaveBar from "../../polish/key-settings/SaveBar.svelte";
import Sections from "../../polish/settings-c/Sections.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { loadWidget } from "../integration/embed.svelte.js";
import Integration from "../integration/Integration.svelte";
import { accountsOn } from "../keyTabs.js";
import ProjectTabs from "../ProjectTabs.svelte";
import Webhooks from "../rules/Webhooks.svelte";
import Users from "../settings/Users.svelte";
import Advanced from "./Advanced.svelte";
import DangerZone from "./DangerZone.svelte";
import DeleteProject from "./DeleteProject.svelte";
import {
  changesOf,
  formFrom,
  keepEdits,
  payloadOf,
  withChanges,
} from "./form.js";
import Limits from "./Limits.svelte";
import { normalizeOrigin } from "./origins.js";
import Panels from "./Panels.svelte";
import Project from "./Project.svelte";
import ShareLinks from "./ShareLinks.svelte";
import Sync from "./Sync.svelte";

const siteKey = app.key.siteKey;
const page = untrack(() => app.route.tab);
const draft = drafts.get(siteKey);
const known = page === "project" || installKnown(siteKey);
const first = known ? undefined : learnInstall(siteKey);
let installed = $state(known);
first?.ready.then(() => {
  installed = true;
});
let form = $state(
  untrack(() =>
    draft
      ? keepEdits(formFrom(app.key), draft.base, draft.form)
      : formFrom(app.key),
  ),
);
let errors = $state({});
let originBad = $state({});
let failure = $state("");
const project = $derived(
  projectOf(siteKey) ?? {
    id: siteKey,
    name: app.key.name,
    keys: [{ siteKey, name: app.key.name }],
  },
);
let projectName = $state(
  drafts.get(`${siteKey}:project`) ?? untrack(() => project.name) ?? "",
);
const projectDirty = $derived(projectName.trim() !== (project.name ?? ""));
let saving = $state(false);
let hooks = $state(remembered.get(`hooks:${siteKey}`) ?? null);
let hooksError = $state("");
let demoOpen = $state(false);
let WidgetDemo = $state();
let bar = $state();

const SERVER_DEFAULTS = {
  ratelimitMax: app.settings.ratelimit?.max ?? 30,
  ratelimitDuration: app.settings.ratelimit?.duration ?? 5000,
};
let copying = $state(false);
let copyFrom = $state("");
let source = $state(null);
let sourceError = $state("");
const others = $derived(
  (app.keys ?? [])
    .filter((k) => k.siteKey !== siteKey)
    .map((k) => [k.siteKey, k.name || k.siteKey]),
);

const copied = $derived(
  source && formFrom({ name: form.name, config: source.config }),
);
const copyRows = $derived(
  copied
    ? describe(changesOf(copied, form), payloadOf(form), SERVER_DEFAULTS)
    : [],
);

async function pickSource(from) {
  copyFrom = from;
  source = null;
  sourceError = "";
  const res = await api("GET", keyPath(from));
  if (copyFrom !== from) return;
  if (res?.key?.config) source = res.key;
  else sourceError = res?.error || "Couldn't load that key's settings";
}

const pullDemo = () => {
  loadWidget().catch(() => {});
  return import("./WidgetDemo.svelte").then((m) => {
    WidgetDemo = m.default;
  });
};
const warmDemo = () => pullDemo().catch(() => {});

const openDemo = async () => {
  try {
    if (!WidgetDemo) await pullDemo();
    await tick();
    demoOpen = true;
  } catch {
    toast("Couldn't load the demo", "error");
  }
};

const openCopy = () => {
  copying = true;
  pickSource(others[0][0]);
};

const copySettings = () => {
  form = copied;
  errors = {};
  originBad = {};
  copying = false;
  toast("Settings copied. Save to apply them.");
};

const loadHooks = () =>
  Promise.all([api("GET", `/keys/${siteKey}/webhooks`), loadCatalog()]).then(
    ([h]) => {
      hooks = Array.isArray(h) ? h : [];
      hooksError = Array.isArray(h) ? "" : (h?.error ?? "Something went wrong");
    },
  );
const seesHooks = $derived(
  can("keys", 2, siteKey) &&
    can("events", 1, siteKey) &&
    can("accounts", 1, siteKey),
);
if (page === "project" && seesHooks) loadHooks();

$effect(() => {
  if (hooks && !hooksError)
    remembered.set(`hooks:${siteKey}`, $state.snapshot(hooks));
});

const baseline = $derived(formFrom(app.key));
const allChanges = $derived(changesOf(form, baseline));
const changes = $derived(page === "project" ? {} : allChanges);
const listsDirty = $derived(
  form.corsOn !== baseline.corsOn ||
    form.headersOn !== baseline.headersOn ||
    JSON.stringify(form.origins.filter((o) => o.trim())) !==
      JSON.stringify(baseline.origins),
);
const dirty = $derived(
  Object.keys(changes).length > 0 ||
    (page === "project" && projectDirty) ||
    (page === "configuration" && listsDirty),
);
const drafted = $derived(Object.keys(allChanges).length > 0 || listsDirty);

const items = $derived([
  ...(page === "project" && projectDirty
    ? [
        {
          key: "projectName",
          label: "Project name",
          target: "cfgProjectName",
          from: project.name,
          to: projectName.trim() || "Empty",
        },
      ]
    : []),
  ...describe(changes, payloadOf(baseline), SERVER_DEFAULTS),
]);

$effect(() => {
  if (drafted)
    drafts.set(siteKey, {
      base: $state.snapshot(baseline),
      form: $state.snapshot(form),
    });
  else drafts.delete(siteKey);
});

$effect(() => {
  if (projectDirty) drafts.set(`${siteKey}:project`, projectName);
  else drafts.delete(`${siteKey}:project`);
});

$effect(() => {
  JSON.stringify(form);
  projectName;
  errors = {};
  failure = "";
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
  projectName: "project",
  name: "general",
  difficulty: "puzzle",
  challengeCount: "puzzle",
  ratelimitMax: "access",
  ratelimitSeconds: "access",
  origins: "access",
};

const inRange = (v, min, max) =>
  v !== null && Number.isFinite(v) && v >= min && v <= max;

const badOrigin = $derived(
  form.corsOn
    ? form.origins.findIndex((o) => o.trim() && !normalizeOrigin(o))
    : -1,
);

function keyErrors(p) {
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
  if (badOrigin >= 0) {
    originBad = { [badOrigin]: true };
    next.origins = "Enter a website like example.com or *.example.com.";
  }
  if (form.corsOn && badOrigin < 0 && !p.corsOrigins)
    next.origins = "Add a website, or turn this off.";
  return next;
}

const pageErrors = {
  configuration: keyErrors,
  project: () =>
    projectName.trim() ? {} : { projectName: "Give this project a name." },
};

function validate() {
  const next = pageErrors[page](payloadOf(form));
  errors = next;
  const first = Object.keys(next)[0];
  if (!first) return true;
  const ids = {
    projectName: "cfgProjectName",
    name: "cfgName",
    difficulty: "cfgDifficulty",
    challengeCount: "cfgChallengeCount",
    ratelimitMax: "cfgRatelimitMax",
    ratelimitSeconds: "cfgRatelimitSeconds",
    origins: `cfgOrigin-${Math.max(badOrigin, 0)}`,
  };
  show(ERROR_SECTIONS[first]);
  tick().then(() => document.getElementById(ids[first])?.focus());
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    bar?.animate(
      { translate: ["0", "-4px", "3px", "-2px", "1px", "0"] },
      { duration: 300, easing: "ease-out" },
    );
  return false;
}

async function save() {
  if (saving || !validate()) return;
  if (!items.length) {
    if (page !== "project") form = formFrom(app.key);
    return;
  }
  await persist();
}

async function rename() {
  const name = projectName.trim();
  const res = await api("PATCH", `/projects/${project.id}`, { name });
  if (!res || res.error) return res?.error || "Couldn't rename the project";
  await loadKeys();
  if (projectName.trim() === name) projectName = name;
  return "";
}

async function persist() {
  const body = $state.snapshot(changes);
  const sent = $state.snapshot(form);
  failure = "";
  saving = true;
  const problem = page === "project" && projectDirty ? await rename() : "";
  if (problem || !Object.keys(body).length) {
    await tick();
    failure = problem;
    saving = false;
    return;
  }
  const res = await api("PUT", `/keys/${siteKey}/config`, body);
  saving = false;
  if (!res?.success) {
    failure = res?.error || "Couldn't save your changes";
    return;
  }
  const { name, ...config } = body;
  if (app.key?.siteKey !== siteKey) return;
  app.key.config = withChanges(app.key.config, config);
  if (name !== undefined) app.key.name = name;
  if (name !== undefined) loadKeys();
  form = keepEdits(formFrom(app.key), sent, $state.snapshot(form));
}
const projectPage = page === "project";
const sections = $derived(
  projectPage
    ? [
        {
          id: "project",
          label: "Project",
          dot: projectDirty,
        },
        ...(managesProject(project.id)
          ? [{ id: "users", label: "Project access" }]
          : []),
        ...(seesHooks ? [{ id: "webhooks", label: "Webhooks" }] : []),
        ...(accountsOn(app.key.siteKey)
          ? [{ id: "panels", label: "Panels" }]
          : []),
        { id: "sync", label: "Feeds and syncing" },
        { id: "danger", label: "Danger zone" },
      ]
    : [
        { id: "general", label: "General", dot: "name" in changes },
        { id: "install", label: "Install" },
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

const spy = trackSections({
  ids: () => sections.map((s) => s.id),
  path: () => `/keys/${siteKey}/${app.route.tab}`,
  body: "configBody",
});
const { show } = spy;
</script>

<PageHeader title={projectPage ? "Project settings" : "Key settings"} />
{#if projectPage}<ProjectTabs />{/if}

<div id="configBody" class="flex items-start gap-10 px-4 pt-5 pb-20 max-lg:flex-col max-lg:gap-5 md:px-5">
<SectionNav
  label="Settings sections"
  class="lg:w-44 max-md:sticky max-md:top-12 max-md:z-20 max-md:-mx-4 max-md:-my-2 max-md:w-auto! max-md:self-stretch! max-md:bg-background max-md:px-4 max-md:py-2"
  items={sections}
  bind:current={spy.current}
  href={spy.href}
  onselect={show}
/>
<Sections>
  {#if !projectPage}
  <form
    class="flex flex-col gap-10"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <Section id="sec-general" title="General">
    <Group id="cfgGeneral" title="General">
      <Row label="Key name" for="cfgName">
        <div class="flex w-full flex-col @2xl/row:max-w-sm">
          <Input
            id="cfgName"
            type="text"
            maxlength="600"
            autocomplete="off"
            invalid={!!errors.name}
            aria-describedby={errors.name ? "cfgName-error" : undefined}
            bind:value={form.name}
          />
          <Unfold open={!!errors.name}><p id="cfgName-error" class="pt-1.5 text-sm text-destructive">{errors.name}</p></Unfold>
        </div>
      </Row>
      {#if others.length}
        <Row label="Copy settings from another key">
          <Button size="sm" class="self-start @2xl/row:self-auto" onclick={openCopy}>Choose a key</Button>
        </Row>
      {/if}
      <Row label="Try this widget">
        <Button view size="sm" class="self-start @2xl/row:self-auto" onpointerenter={warmDemo} onfocus={warmDemo} onclick={openDemo}>
          <Icon name="eye" size={14} />
          Open demo
        </Button>
      </Row>
    </Group>
    </Section>
  </form>

  {#if installed}
  <Section id="sec-install" title="Install">
    <Integration {first} onreset={() => show("danger")} />
  </Section>

  <form
    class="flex flex-col gap-10"
    novalidate
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <Section id="sec-access" title="Access">
      <Limits bind:form bind:originBad {errors} />
    </Section>

    <Section id="sec-puzzle" title="Puzzle">
      <Advanced bind:form {errors} {baseline} />
    </Section>
  </form>

  <Section id="sec-share-links" title="Share links">
    <ShareLinks />
  </Section>

  <Section id="sec-danger" title="Danger zone">
    <DangerZone />
  </Section>
  {/if}
  {:else}
  <Section
    id="sec-project"
    title="Project"
    onsubmit={(e) => {
      e.preventDefault();
      save();
    }}
  >
    <Project {project} bind:name={projectName} error={errors.projectName} />
  </Section>

  {#if managesProject(project.id)}
    <Section id="sec-users" title="Project access"><Users {project} id="cfgUsers" /></Section>
  {/if}

  {#if seesHooks}
    <Section id="sec-webhooks" title="Webhooks">
      <Webhooks siteKey={app.key.siteKey} bind:hooks error={hooksError} onchange={loadHooks} />
    </Section>
  {/if}
  {#if accountsOn(app.key.siteKey)}
  <Section id="sec-panels" title="Panels">
    <Panels siteKey={app.key.siteKey} />
  </Section>
  {/if}
  <Section id="sec-sync" title="Feeds and syncing">
    <Sync {hooks} />
  </Section>
  <Section id="sec-danger" title="Danger zone">
    <DeleteProject />
  </Section>
  {/if}
</Sections>
</div>

<Dialog bind:open={copying} title="Copy settings from another key" size="md">
  <div class="flex min-w-0 flex-col gap-5">
    <Field label="Copy from" for="cfgCopyFrom">
      <Select id="cfgCopyFrom" class="w-full" options={others} bind:value={() => copyFrom, pickSource} />
    </Field>
    <div class="min-h-32">
      {#if sourceError}
        <p class="text-sm text-destructive" role="alert">{sourceError}</p>
      {:else if copyRows.length}
        <table class="w-full table-fixed text-sm">
          <thead class="text-xs text-muted-foreground">
            <tr class="border-b border-border">
              <th class="w-[42%] pe-4 pb-2 text-start font-medium">Setting</th>
              <th class="w-[26%] pe-4 pb-2 text-start font-medium">Now</th>
              <th class="pb-2 text-start font-medium">After</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-border">
            {#each copyRows as c (c.key)}
              <tr>
                <td class="py-2.5 pe-4 align-top text-pretty">{c.label}</td>
                {#if c.added}
                  <td class="py-2.5 pe-4 align-top text-muted-foreground [overflow-wrap:anywhere]">{c.before.join(", ") || c.empty}</td>
                  <td class="py-2.5 align-top font-medium [overflow-wrap:anywhere]">{c.after.join(", ") || c.empty}</td>
                {:else}
                  <td class="py-2.5 pe-4 align-top text-muted-foreground tabular-nums">{c.from}</td>
                  <td class="py-2.5 align-top font-medium tabular-nums">{c.to}</td>
                {/if}
              </tr>
            {/each}
          </tbody>
        </table>
      {:else if source}
        <p class="text-sm" role="status">Both keys have the same settings.</p>
      {/if}
    </div>
  </div>
  {#snippet footer()}
    <Button onclick={() => (copying = false)}>Cancel</Button>
    <Button variant="primary" disabled={!copyRows.length} onclick={copySettings}>Copy settings</Button>
  {/snippet}
</Dialog>

{#if WidgetDemo}
  <WidgetDemo bind:open={demoOpen} {dirty} onsave={save} />
{/if}

<svelte:window
  onkeydown={(e) => {
    if (e.key !== "s" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    if (!dirty || document.querySelector("[role=dialog]")) return;
    e.preventDefault();
    save();
  }}
  onbeforeunload={(e) => {
    if (dirty || drafted || projectDirty) e.preventDefault();
  }}
/>

<SaveBar
  bind:bar
  {dirty}
  {items}
  invalid={Object.keys(errors).length > 0}
  error={failure}
  {saving}
  onsave={save}
  ondiscard={() => {
    const kept = $state.snapshot(form);
    const keptName = projectName;
    if (projectPage) projectName = project.name ?? "";
    else form = formFrom(app.key);
    errors = {};
    originBad = {};
    undoable({
      message: "Changes discarded",
      commit: () => null,
      undo: () => {
        form = kept;
        projectName = keptName;
      },
    });
  }}
/>
