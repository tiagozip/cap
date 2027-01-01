<script>
import {
  Button,
  Checkbox,
  Dialog,
  Empty,
  Field,
  Icon,
  Input,
  LoadError,
  Segmented,
  Select,
  Switch,
  Tag,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { app } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import SlimCard from "../protection/SlimCard.svelte";
import ConnectorIcon, { warmIcons } from "./ConnectorIcon.svelte";

const EVENT_CHOICES = [
  ["all", "Every event"],
  ["some", "Chosen events"],
];

const EVENTS = [
  ["login", "Logins"],
  ["signup", "Signups"],
  ["password_reset", "Password resets"],
  ["password_reset_request", "Reset requests"],
  ["magic_link_request", "Magic link requests"],
  ["otp_request", "Code requests"],
  ["password_change", "Password changes"],
  ["email_change", "Email changes"],
  ["phone_change", "Phone changes"],
  ["mfa_change", "Two-factor changes"],
  ["recovery", "Account recovery"],
  ["oauth_link", "Linked sign-ins"],
  ["transaction", "Transactions"],
  ["challenge", "Challenges"],
  ["logout", "Logouts"],
  ["custom", "Custom events"],
];

const TEST_INPUTS = {
  ip: ["ip", "1.1.1.1"],
  email: ["email", "test@example.com"],
};
const DEVICE_SAMPLES = {
  fingerprint: "Request ID from a page load",
  stytch: "Telemetry ID from a page load",
  seon: "Session from the SEON SDK",
  verisoul: "Session ID from a page load",
};
const testInputOf = (id, def) =>
  def.kind === "device"
    ? ["device_token", DEVICE_SAMPLES[id] ?? "Device token"]
    : TEST_INPUTS[def.kind];

let { failing = $bindable(0) } = $props();

let data = $state(remembered.get(`connectors:${app.key?.siteKey}`) ?? null);
let failed = $state(null);
let picking = $state(false);
let query = $state("");
let editing = $state(null);
let form = $state(null);
let formOpen = $state(false);
let saving = $state(false);
let error = $state(null);
let testing = $state(false);
let result = $state(null);
const turns = {};

const siteKey = $derived(app.key?.siteKey);
const catalog = $derived(
  Object.fromEntries((data?.catalog ?? []).map((c) => [c.id, c])),
);
const rows = $derived(
  Object.fromEntries((data?.connectors ?? []).map((c) => [c.id, c])),
);
const added = $derived(
  (data?.catalog ?? []).filter((c) => rows[c.id]?.configured),
);
const available = $derived.by(() => {
  const q = query.trim().toLowerCase();
  return (data?.catalog ?? []).filter(
    (c) =>
      !rows[c.id]?.configured &&
      (!q ||
        `${c.name} ${c.site ?? (c.kind === "webhook" ? "Your own API" : "")}`
          .toLowerCase()
          .includes(q)),
  );
});

async function load() {
  const r = await api("GET", `/keys/${siteKey}/connectors`);
  if (r?.error) {
    if (data) toast(r.error, "error");
    else failed = r.error;
    return;
  }
  failed = null;
  data = r;
}

$effect(() => {
  if (data) remembered.set(`connectors:${siteKey}`, $state.snapshot(data));
});

$effect(() => {
  if (siteKey) load();
});

function open(id) {
  const def = catalog[id];
  const row = rows[id];
  picking = false;
  editing = id;
  formOpen = true;
  error = null;
  result = null;
  form = {
    existing: row.configured,
    secret: "",
    region:
      row.options.region ?? def.fields.find((f) => f.id === "region")?.default,
    url: row.options.url ?? "",
    email: !!row.options.email,
    ...Object.fromEntries(
      def.fields
        .filter((f) => f.type === "text")
        .map((f) => [f.id, row.options[f.id] ?? ""]),
    ),
    threshold: row.options.threshold ?? def.threshold?.default ?? "",
    timeout: Math.min(row.options.timeout ?? 1000, 1000),
    runsOn: row.events === "all" ? "all" : "some",
    events: Object.fromEntries(
      EVENTS.map(([id]) => [
        id,
        row.events === "all"
          ? id === "login" || id === "signup"
          : (row.events ?? []).includes(id),
      ]),
    ),
    sample: "",
  };
}

const payload = (def) => {
  const options = { timeout: Number(form.timeout) };
  if (def.threshold) options.threshold = Number(form.threshold);
  for (const f of def.fields) {
    if (f.id === "region") options.region = form.region;
    if (f.id === "url") options.url = form.url.trim();
    if (f.type === "bool") options[f.id] = form[f.id];
    if (f.type === "text") options[f.id] = form[f.id].trim();
  }
  return {
    ...(form.secret.trim() && { secret: form.secret.trim() }),
    options,
    events:
      form.runsOn === "all"
        ? "all"
        : EVENTS.map(([id]) => id).filter((id) => form.events[id]),
  };
};

async function save() {
  const def = catalog[editing];
  const row = rows[editing];
  saving = true;
  error = null;
  const r = await api("PUT", `/keys/${siteKey}/connectors/${editing}`, {
    ...payload(def),
    enabled: row.configured ? row.enabled : true,
  });
  saving = false;
  if (!r?.success) {
    error = r?.error ?? "Couldn't save the connector";
    return;
  }
  toast(row.configured ? `${def.name} saved` : `${def.name} added`);
  formOpen = false;
  load();
}

async function toggle(id, enabled) {
  const turn = (turns[id] ?? 0) + 1;
  turns[id] = turn;
  rows[id].enabled = enabled;
  const r = await api("PUT", `/keys/${siteKey}/connectors/${id}`, { enabled });
  if (turns[id] !== turn) return;
  if (!r?.success) toast(r?.error ?? "Couldn't change the connector", "error");
  load();
}

async function remove() {
  const def = catalog[editing];
  const ok = await confirm({
    title: `Remove ${def.name}?`,
    message: "Cap forgets its key and options. Past events keep their signals.",
    confirmText: "Remove connector",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", `/keys/${siteKey}/connectors/${editing}`);
  if (!r?.success) {
    error = r?.error ?? "Couldn't remove the connector";
    return;
  }
  toast(`${def.name} removed`);
  formOpen = false;
  load();
}

async function test() {
  const def = catalog[editing];
  testing = true;
  const input = testInputOf(editing, def);
  const body = {
    ...(form.secret.trim() && { secret: form.secret.trim() }),
    options: payload(def).options,
    ...(input && form.sample.trim() && { [input[0]]: form.sample.trim() }),
  };
  const r = await api(
    "POST",
    `/keys/${siteKey}/connectors/${editing}/test`,
    body,
  );
  testing = false;
  result = r?.error && r.ok === undefined ? { ok: false, error: r.error } : r;
}

$effect(() => {
  failing = added.filter(
    (def) => rows[def.id].enabled && statusLine(def, rows[def.id]).bad,
  ).length;
});

const signalLabel = (id) =>
  Object.values(catalog)
    .flatMap((c) => c.signals)
    .find((s) => s.id === id)?.label ??
  id.replace(/^hook_/, "").replaceAll("_", " ");

const statusLine = (def, row) => {
  const s = row.status;
  const today = s?.day === Math.floor(Date.now() / 86_400_000);
  if (s?.lastError && s.lastErrorAt > (s.lastOk ?? 0))
    return { text: `${s.lastError}, ${ago(s.lastErrorAt)}`, bad: true };
  if (!row.enabled) return { text: "Off" };
  if (def.kind === "device" && !s?.lastOk && !s?.lastError)
    return {
      text: `Waiting for device_tokens.${def.id}`,
    };
  if (!today || !(s.ok + s.failed)) return { text: "No lookups today" };
  const ok = `${s.ok.toLocaleString(locale)} ${s.ok === 1 ? "lookup" : "lookups"} today`;
  return {
    text: s.failed ? `${ok}, ${s.failed.toLocaleString(locale)} failed` : ok,
  };
};
</script>

{#snippet addButton()}
  <Button size="sm" variant={added.length ? "ghost" : undefined} class={added.length ? "-me-2 ps-2" : ""} onpointerenter={warmIcons} onfocus={warmIcons} onclick={() => {
    query = "";
    picking = true;
  }}>
    <Icon name="plus" size={14} />
    Add connector
  </Button>
{/snippet}

<SlimCard id="cfgConnectors" title="Connectors" icon="link" aside={added.length ? addButton : undefined}>
  {#if failed}
    <LoadError what="the connectors" message={failed} onretry={load} />
  {:else if !data}
    <div aria-busy="true"></div>
  {:else}
  {#if !added.length}
    <Empty variant="panel" art="link" title="No connectors yet" action={addButton}>
      Send account events to Fingerprint, IP and email reputation services or your own API.
    </Empty>
  {:else}
    {#each added as def (def.id)}
      {@const row = rows[def.id]}
      {@const status = statusLine(def, row)}
      <div class="grid" transition:unfold>
      <div class="min-h-0 min-w-0">
      <div class="flex items-center gap-3 py-3">
        <ConnectorIcon id={def.id} />
        <div class="flex min-w-0 flex-1 flex-col">
          <p class="truncate text-sm font-medium">{def.name}</p>
          <p class="line-clamp-2 text-sm text-pretty tabular-nums [overflow-wrap:anywhere] {status.bad ? 'text-destructive' : 'text-muted-foreground'}">{#if status.bad}<Icon name="alert" size={14} class="me-1.5 inline-block align-[-2px]" />{/if}{status.text}</p>
        </div>
        <Button variant="ghost" size="sm" onclick={() => open(def.id)}>Edit</Button>
        <Switch
          label="Use {def.name}"
          checked={row.enabled}
          onchange={(v) => toggle(def.id, v)}
        />
      </div>
      </div>
      </div>
    {/each}
  {/if}
  {/if}
</SlimCard>

{#if data}
  <Dialog bind:open={picking} size="md" title="Add a connector">
    <Input type="search" icon="search" aria-label="Search connectors" placeholder="Search" autocomplete="off" bind:value={query} />
    {#each data.kinds as [kind, label] (kind)}
      {@const items = available.filter((c) => c.kind === kind)}
      {#if items.length}
        <div class="flex flex-col gap-1">
          <h3 class="text-sm font-medium text-muted-foreground">{label}</h3>
          <ul class="-mx-2 grid gap-0.5 sm:grid-cols-2">
            {#each items as def (def.id)}
              <li>
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center gap-3 rounded-lg p-2 text-start duration-100 focus-visible:bg-muted focus-visible:outline-none [@media(hover:hover)]:hover:bg-muted"
                  onclick={() => open(def.id)}
                >
                  <ConnectorIcon id={def.id} size={32} />
                  <span class="flex min-w-0 flex-col">
                    <span class="truncate text-sm font-medium">{def.name}</span>
                    {#if def.site || def.kind === "webhook"}<span class="truncate text-sm text-muted-foreground">{def.site ?? "Your own API"}</span>{/if}
                  </span>
                </button>
              </li>
            {/each}
          </ul>
        </div>
      {/if}
    {/each}
    {#if !available.length}
      <p class="py-6 text-center text-sm text-muted-foreground">{query ? "No connector matches" : "Every connector is added"}</p>
    {/if}
  </Dialog>
{/if}

{#if editing && form}
  {@const def = catalog[editing]}
  {@const row = rows[editing]}
  {@const testInput = testInputOf(editing, def)}
  {@const failing = row.configured && statusLine(def, row).bad ? row.status.lastError : null}
  {@const keyFailing = failing && /\bkey\b/.test(failing) && def.fields.some((f) => f.secret)}
  <Dialog bind:open={formOpen} size="md" title={form.existing ? def.name : `Add ${def.name}`}>
    <form
      id="connectorForm"
      class="flex flex-col gap-4"
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {#if failing && !keyFailing}<p class="text-sm text-pretty text-destructive">{statusLine(def, row).text}</p>{/if}
      {#each def.fields as field (field.id)}
        {#if field.secret}
          <Field label={field.label} for="conn-secret" optional={field.optional} error={keyFailing && !form.secret ? statusLine(def, row).text : undefined}>
            <Input
              id="conn-secret"
              type="password"
              autocomplete="off"
              spellcheck="false"
              placeholder={row.secret ? "Saved, paste a new one to replace it" : ""}
              bind:value={form.secret}
            />
          </Field>
        {:else if field.id === "region"}
          <Field label={field.label} for="conn-region">
            <Select id="conn-region" class="w-full" options={field.options} bind:value={form.region} />
          </Field>
        {:else if field.id === "url"}
          <Field label={field.label} for="conn-url">
            <Input id="conn-url" type="url" inputmode="url" autocomplete="off" placeholder="https://" bind:value={form.url} />
          </Field>
        {:else if field.type === "text"}
          <Field label={field.label} for="conn-{field.id}">
            <Input id="conn-{field.id}" autocomplete="off" spellcheck="false" bind:value={form[field.id]} />
          </Field>
        {:else if field.type === "bool"}
          <div class="flex items-center gap-2.5">
            <Checkbox id="conn-{field.id}" bind:checked={form[field.id]} />
            <label for="conn-{field.id}" class="text-sm">{field.label}</label>
          </div>
        {/if}
      {/each}

      <div class="flex flex-col gap-3">
        <div class="flex flex-col gap-1.5">
          <p class="text-sm font-medium">Runs on</p>
          <Segmented class="w-full" label="Runs on" options={EVENT_CHOICES} bind:value={form.runsOn} />
        </div>
        <Unfold open={form.runsOn === "some"}>
          <fieldset class="min-w-0 grid grid-cols-2 gap-x-4 gap-y-2.5">
            <legend class="sr-only">Events</legend>
            {#each EVENTS as [id, label] (id)}
              <div class="flex items-center gap-2.5">
                <Checkbox id="conn-event-{id}" bind:checked={form.events[id]} />
                <label for="conn-event-{id}" class="text-sm">{label}</label>
              </div>
            {/each}
          </fieldset>
        </Unfold>
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        {#if def.threshold}
          <Field label={def.threshold.label} for="conn-threshold">
            <Input id="conn-threshold" type="number" inputmode="numeric" min="1" max="100" class="tabular-nums" bind:value={form.threshold} />
          </Field>
        {/if}
        <Field label="Give up after" for="conn-timeout">
          <Input id="conn-timeout" type="number" inputmode="numeric" min="200" max="1000" step="100" class="tabular-nums" bind:value={form.timeout}>
            {#snippet suffix()}<span class="px-2 text-sm text-muted-foreground">ms</span>{/snippet}
          </Input>
        </Field>
      </div>


      {#if def.signals.length}
        <div class="flex flex-col gap-1.5">
          <p class="text-sm font-medium">Signals</p>
          <div class="flex flex-wrap gap-1.5">
            {#each def.signals as s (s.id)}<Tag>{s.label}</Tag>{/each}
          </div>
        </div>
      {/if}

      <div class="flex flex-col gap-2 rounded-lg bg-muted/50 p-3">
        <div class="flex items-end gap-2">
          {#if testInput}
            <Field label="Test with" for="conn-sample" class="min-w-0 flex-1">
              <Input id="conn-sample" autocomplete="off" spellcheck="false" placeholder={testInput[1]} bind:value={form.sample} />
            </Field>
          {:else}
            <p class="min-w-0 flex-1 text-sm text-muted-foreground">Sends a sample login to your URL.</p>
          {/if}
          <Button onclick={test} loading={testing}>Run test</Button>
        </div>
        <Unfold open={!!result}>
          <div class="flex flex-col gap-2 text-sm" role="status">
            {#if result.ok}
              <p class="flex items-center gap-1.5 tabular-nums">
                <Icon name="check" size={14} class="text-success-ink" />
                {result.skipped ? "Nothing to look up" : `Answered in ${result.ms} ms`}
              </p>
              {#if result.signals?.length}
                <div class="flex flex-wrap gap-1.5">
                  {#each result.signals as s (s)}<Tag tone="warning">{signalLabel(s)}</Tag>{/each}
                </div>
              {:else if !result.skipped}
                <p class="text-muted-foreground">No signals for this one.</p>
              {/if}
              {#if Object.keys(result.values ?? {}).length}
                <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                  {#each Object.entries(result.values) as [k, v] (k)}
                    <dt class="text-muted-foreground">{def.values?.[k] ?? k}</dt>
                    <dd class="tabular-nums">{v}</dd>
                  {/each}
                </dl>
              {/if}
            {:else}
              <p class="flex items-center gap-1.5 text-destructive">
                <Icon name="alert" size={14} />
                {result.error}
              </p>
            {/if}
          </div>
        </Unfold>
      </div>

      <Unfold open={!!error}><p class="text-sm text-destructive" role="alert">{error}</p></Unfold>
    </form>

    {#snippet footer()}
      {#if form.existing}
        <Button variant="danger-ghost" class="sm:me-auto" onclick={remove}>Remove</Button>
      {/if}
      <Button onclick={() => (formOpen = false)}>Cancel</Button>
      <Button variant="primary" type="submit" form="connectorForm" loading={saving}>
        {form.existing ? "Save" : "Add connector"}
      </Button>
    {/snippet}
  </Dialog>
{/if}
