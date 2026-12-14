<script>
import {
  Button,
  CopyText,
  Dialog,
  Field,
  Group,
  Icon,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  Row,
  Select,
  Spinner,
  Switch,
  Table,
} from "../../components/cap/index.js";
import {
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt } from "../../lib/format.js";
import { app } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";

let { hooks = [] } = $props();

const sk = app.key.siteKey;
const syncUrl = `${location.origin}/${sk}/sync`;
const MIRROR = ["entity_blocked", "entity_unblocked", "entity_challenged"];
const DOCS = "https://trycap.dev/guide/capd/feeds-and-syncing";

const FORMATS = [
  ["lines", "One entry per line"],
  ["csv", "CSV"],
  ["json", "JSON"],
];
const KINDS = [
  ["user", "User IDs"],
  ["email", "Emails"],
  ["device", "Devices"],
  ["ip", "IPs"],
  ["cidr", "IP ranges"],
];
const ACTIONS = [
  ["block", "Block"],
  ["challenge", "Ask for a code"],
  ["allow", "Mark safe"],
];
const DOES = {
  block: "Blocks",
  challenge: "Asks for a code from",
  allow: "Marks safe",
};
const INTERVALS = [
  ["300", "Every 5 minutes"],
  ["900", "Every 15 minutes"],
  ["3600", "Every hour"],
  ["21600", "Every 6 hours"],
  ["86400", "Every day"],
  ["259200", "Every 3 days"],
  ["604800", "Every week"],
];
const KIND_NOUN = {
  user: "users",
  email: "emails",
  device: "devices",
  ip: "IPs",
  cidr: "IP ranges",
};
const intervalText = (s) =>
  INTERVALS.find(([v]) => Number(v) === s)?.[1] ??
  (s % 3600 === 0
    ? `Every ${s / 3600} hours`
    : `Every ${Math.round(s / 60)} minutes`);
const intervalOptions = (current) =>
  INTERVALS.some(([v]) => v === current)
    ? INTERVALS
    : [...INTERVALS, [current, intervalText(Number(current))]].sort(
        (a, b) => Number(a[0]) - Number(b[0]),
      );

const mirrors = $derived(
  hooks.filter((h) => h.triggers.some((t) => MIRROR.includes(t))),
);

function mirror() {
  app.webhookPreset = {
    name: "Mirror bans",
    triggers: [...MIRROR],
  };
}

let feeds = $state(null);
let loadError = $state("");
let editing = $state(null);
let running = $state({});
let secret = $state(null);

async function load() {
  const res = await api("GET", `/keys/${sk}/feeds`);
  if (!Array.isArray(res?.feeds)) {
    loadError = res?.error || "Couldn't load the feeds";
    feeds = [];
    return;
  }
  loadError = "";
  feeds = res.feeds;
}

load();

const replace = (feed) => {
  feeds = feeds.map((f) => (f.id === feed.id ? feed : f));
};

function startAdd() {
  editing = {
    id: null,
    name: "",
    url: "",
    format: "lines",
    kind: "ip",
    action: "challenge",
    interval: "3600",
    headers: [],
    showHeaders: false,
    error: "",
    field: "",
    busy: false,
  };
}

function startEdit(f) {
  editing = {
    id: f.id,
    name: f.name,
    url: f.url,
    format: f.format,
    kind: f.kind,
    action: f.action,
    interval: String(f.interval),
    headers: f.headers.map((h) => ({ ...h, saved: true })),
    showHeaders: f.headers.length > 0,
    secretHint: f.secretHint,
    original: { kind: f.kind, action: f.action },
    error: "",
    field: "",
    busy: false,
  };
}

const resets = $derived(
  !!editing?.original &&
    (editing.kind !== editing.original.kind ||
      editing.action !== editing.original.action),
);

async function save() {
  if (editing.busy) return;
  const e = editing;
  if (!e.name.trim()) {
    e.error = "Give the feed a name";
    e.field = "name";
    document.getElementById("feedName")?.focus();
    return;
  }
  if (!/^https?:\/\//i.test(e.url.trim())) {
    e.error = "Enter the feed's URL, starting with https://";
    e.field = "url";
    document.getElementById("feedUrl")?.focus();
    return;
  }
  e.busy = true;
  e.error = "";
  const body = {
    name: e.name.trim(),
    url: e.url.trim(),
    format: e.format,
    kind: e.kind,
    action: e.action,
    interval: Number(e.interval),
    headers: e.headers
      .filter((h) => h.name.trim())
      .map((h) => ({ name: h.name.trim(), value: h.value })),
  };
  const res = e.id
    ? await api("PUT", `/keys/${sk}/feeds/${e.id}`, body)
    : await api("POST", `/keys/${sk}/feeds`, body);
  e.busy = false;
  if (!res?.success) {
    e.error = res?.error || "Couldn't save the feed";
    e.field = res?.field ?? "";
    const target = {
      name: "feedName",
      url: "feedUrl",
      format: "feedFormat",
      kind: "feedKind",
      action: "feedAction",
      interval: "feedInterval",
      headers: "feedHeaderName-0",
    }[e.field];
    if (target) document.getElementById(target)?.focus();
    return;
  }
  if (e.id) replace(res.feed);
  else feeds = [...feeds, res.feed];
  editing = null;
  if (res.secret) secret = { value: res.secret, rotated: false };
  else toast("Feed saved");
  setTimeout(load, 4000);
}

async function run(f) {
  running[f.id] = true;
  const res = await api("POST", `/keys/${sk}/feeds/${f.id}/run`);
  running[f.id] = false;
  if (res?.feed) replace(res.feed);
  if (!res?.feed) toast(res?.error || "Couldn't run the feed", "error");
  else if (!res.success) toast(res.feed.lastRun?.error, "error");
  else toast(summary(res.feed.lastRun));
}

async function rotate(f) {
  const ok = await confirm({
    title: "Rotate the signing secret?",
    message:
      "Cap signs with a new secret from now on, so update your server right after.",
    confirmText: "Rotate secret",
    danger: true,
  });
  if (!ok) return;
  const res = await api("POST", `/keys/${sk}/feeds/${f.id}/rotate`);
  if (!res?.success) {
    toast(res?.error || "Couldn't rotate the secret", "error");
    return;
  }
  replace(res.feed);
  secret = { value: res.secret, rotated: true };
}

async function toggle(f, enabled) {
  replace({ ...f, enabled });
  const res = await api("PUT", `/keys/${sk}/feeds/${f.id}`, { enabled });
  if (res?.success) return replace(res.feed);
  replace(f);
  toast(res?.error || "Couldn't change the feed", "error");
}

async function remove(f) {
  const ok = await confirm({
    title: `Delete ${f.name}?`,
    message:
      "Cap stops fetching it and removes the entries it added. Entries added another way stay.",
    confirmText: "Delete feed",
    danger: true,
  });
  if (!ok) return;
  const res = await api("DELETE", `/keys/${sk}/feeds/${f.id}`);
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the feed", "error");
    return;
  }
  feeds = feeds.filter((x) => x.id !== f.id);
  toast(
    res.removed
      ? `Feed deleted, ${res.removed.toLocaleString()} ${res.removed === 1 ? "entry" : "entries"} removed`
      : "Feed deleted",
  );
}

function summary(r) {
  if (!r) return "";
  if (!r.ok) return r.error;
  const parts = [];
  if (r.added) parts.push(`${r.added.toLocaleString()} added`);
  if (r.removed) parts.push(`${r.removed.toLocaleString()} removed`);
  return parts.join(", ") || "No changes";
}

function detail(r) {
  return [
    r.ok &&
      typeof r.total === "number" &&
      `${r.total.toLocaleString()} in the feed`,
    ago(r.at),
    r.status && `HTTP ${r.status}`,
  ]
    .filter(Boolean)
    .join(", ");
}
</script>

<Group id="cfgSync" title="Feeds and syncing">
  {#snippet action()}
    <Button size="sm" href={DOCS} target="_blank" rel="noopener">
      <Icon name="external" size={14} />
      Docs
    </Button>
  {/snippet}
  <Row label="Push endpoint" wide>
    <CopyText value={syncUrl} label="Copy push endpoint" />
  </Row>
  <Row label="Mirror to your site" help={mirrors.length ? `Sent to ${mirrors.map((h) => h.name || h.label).join(", ")}` : undefined}>
    <Button size="sm" onclick={mirror}>
      <Icon name="plus" size={14} />
      Add mirror webhook
    </Button>
  </Row>
  <Row label="Feeds">
    <Button size="sm" onclick={startAdd}>
      <Icon name="plus" size={14} />
      Add feed
    </Button>
  </Row>
  {#if feeds === null}
    <div class="flex justify-center py-6"><Spinner class="size-4" label="Loading feeds" /></div>
  {:else if loadError}
    <p class="py-4 text-sm text-destructive" role="alert">{loadError}</p>
  {:else if feeds.length}
    <div class="-mx-5">
      <div class="@container/feed">
      <Table flush>
        <TableHeader>
          <TableRow>
            <TableHead>Feed</TableHead>
            <TableHead class="@max-2xl/feed:hidden">Does</TableHead>
            <TableHead class="w-px whitespace-nowrap @max-3xl/feed:hidden">Secret</TableHead>
            <TableHead class="min-w-48 whitespace-nowrap @max-md/feed:hidden">Last run</TableHead>
            <TableHead class="w-px"><span class="sr-only">On</span></TableHead>
            <TableHead class="w-px"><span class="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {#each feeds as f (f.id)}
            {@const r = f.lastRun}
            <TableRow class={f.enabled ? "" : "[&>td:not(:nth-last-child(-n+2))]:opacity-55"}>
              <TableCell class="w-full max-w-0 py-2.5!">
                <span class="flex min-w-0 flex-col gap-0.5">
                  <span class="truncate font-medium">{f.name}</span>
                  <span class="truncate text-xs text-muted-foreground" title={f.url}>{f.url.replace(/^https?:\/\//, "")}</span>
                </span>
              </TableCell>
              <TableCell class="whitespace-nowrap @max-2xl/feed:hidden">
                <span class="flex flex-col gap-0.5">
                  <span>{DOES[f.action]} {KIND_NOUN[f.kind]}</span>
                  <span class="text-xs text-muted-foreground">{intervalText(f.interval)}</span>
                </span>
              </TableCell>
              <TableCell class="whitespace-nowrap @max-3xl/feed:hidden">
                <code class="font-mono text-xs text-muted-foreground">{f.secretHint}</code>
              </TableCell>
              <TableCell class="min-w-48 whitespace-normal @max-md/feed:hidden">
                {#if running[f.id]}
                  <span class="flex items-center gap-2 text-muted-foreground">
                    <Spinner class="size-3.5" label="Running feed" />
                    Running
                  </span>
                {:else if r}
                  <span class="flex flex-col gap-0.5" title={fullFmt.format(new Date(r.at))}>
                    <span class="flex items-start gap-1.5 {r.ok ? '' : 'text-destructive'}">
                      <Icon name={r.ok ? "check" : "x"} size={14} class="mt-[3px] shrink-0" />
                      <span class="tabular-nums {r.ok ? '' : 'w-56 whitespace-normal text-pretty'}">{summary(r)}</span>
                    </span>
                    <span class="ps-5 text-xs text-muted-foreground tabular-nums">{detail(r)}</span>
                  </span>
                {:else}
                  <span class="text-muted-foreground">Not run yet</span>
                {/if}
              </TableCell>
              <TableCell class="pe-1">
                <Switch checked={f.enabled} label="Fetch {f.name} on schedule" onchange={(v) => toggle(f, v)} />
              </TableCell>
              <TableCell class="ps-1 pe-2.5">
                <Menu width="w-44">
                  {#snippet trigger(props)}
                    <Button {...props} variant="ghost" size="sm" icon aria-label="More for {f.name}">
                      <Icon name="more" size={16} stroke={3} />
                    </Button>
                  {/snippet}
                  <MenuItem icon="refresh" disabled={running[f.id]} onselect={() => run(f)}>Run now</MenuItem>
                  <MenuItem icon="edit" onselect={() => startEdit(f)}>Edit</MenuItem>
                  <MenuItem icon="key" onselect={() => rotate(f)}>Rotate secret</MenuItem>
                  <MenuSeparator />
                  <MenuItem icon="trash" danger onselect={() => remove(f)}>Delete</MenuItem>
                </Menu>
              </TableCell>
            </TableRow>
          {/each}
        </TableBody>
      </Table>
      </div>
    </div>
  {/if}
</Group>

{#if editing}
  <Dialog title={editing.id ? "Edit feed" : "Add feed"} size="md" onclose={() => (editing = null)}>
    <form
      id="feedForm"
      class="flex flex-col gap-4"
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Name" for="feedName">
        <Input id="feedName" type="text" maxlength="60" autocomplete="off" placeholder="Banned users" invalid={editing.field === "name"} aria-describedby={editing.field === "name" && editing.error ? "feedError" : undefined} bind:value={editing.name} />
      </Field>
      <Field label="URL" for="feedUrl">
        <Input id="feedUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://example.com/cap/bans.txt" invalid={editing.field === "url"} aria-describedby={editing.field === "url" && editing.error ? "feedError" : undefined} bind:value={editing.url} />
      </Field>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field label="Format" for="feedFormat">
          <Select id="feedFormat" class="w-full" options={FORMATS} aria-invalid={editing.field === "format"} aria-describedby={editing.field === "format" && editing.error ? "feedError" : undefined} bind:value={editing.format} />
        </Field>
        <Field label="Entries are" for="feedKind">
          <Select id="feedKind" class="w-full" options={KINDS} aria-invalid={editing.field === "kind"} aria-describedby={editing.field === "kind" && editing.error ? "feedError" : undefined} bind:value={editing.kind} />
        </Field>
        <Field label="Action" for="feedAction">
          <Select id="feedAction" class="w-full" options={ACTIONS} aria-invalid={editing.field === "action"} aria-describedby={editing.field === "action" && editing.error ? "feedError" : undefined} bind:value={editing.action} />
        </Field>
        <Field label="Check" for="feedInterval">
          <Select id="feedInterval" class="w-full" options={intervalOptions(editing.interval)} aria-invalid={editing.field === "interval"} aria-describedby={editing.field === "interval" && editing.error ? "feedError" : undefined} bind:value={editing.interval} />
        </Field>
      </div>
      <Field label="Authentication">
        <div class="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5 text-sm">
          <span class="flex items-center gap-2 font-medium"><Icon name="key" size={15} class="text-muted-foreground" />Signed by Cap, always on</span>
          <span class="text-pretty text-muted-foreground">
            {#if editing.id}
              Signed with <code class="font-mono text-xs">{editing.secretHint}</code>. Rotate it from the feed's menu.
            {:else}
              You get the signing secret when you add the feed. Return the list only to requests your server verifies.
            {/if}
            <a class="text-foreground underline underline-offset-2" href="{DOCS}#check-the-signature" target="_blank" rel="noopener">How to check it</a>
          </span>
        </div>
      </Field>
      {#if editing.showHeaders}
        <Field label="Extra headers">
          <div class="flex flex-col gap-2">
            {#each editing.headers as h, i (i)}
              <div class="flex gap-2">
                <Input type="text" class="w-40 shrink-0" aria-label="Header name" autocomplete="off" placeholder="X-Tenant" bind:value={h.name} />
                <Input type="text" class="min-w-0 flex-1" aria-label="Header value" autocomplete="off" placeholder={h.saved ? "Saved, leave blank to keep" : "Value"} bind:value={h.value} />
                <Button variant="ghost" icon aria-label="Remove header" onclick={() => (editing.headers = editing.headers.toSpliced(i, 1))}>
                  <Icon name="x" size={16} />
                </Button>
              </div>
            {/each}
            {#if editing.headers.length < 10}
              <Button size="sm" variant="link" class="w-max px-0" onclick={() => (editing.headers = [...editing.headers, { name: "", value: "" }])}>Add a header</Button>
            {/if}
          </div>
        </Field>
      {:else}
        <Button size="sm" variant="link" class="w-max px-0" onclick={() => {
          editing.headers = [{ name: "", value: "" }];
          editing.showHeaders = true;
        }}>Add a header</Button>
      {/if}
      {#if resets}
        <p class="text-sm text-pretty text-warning-ink">Cap removes this feed's current entries and fetches it again with the new setting.</p>
      {/if}
      {#if editing.error}<p id="feedError" class="text-sm text-destructive" role="alert">{editing.error}</p>{/if}
    </form>
    {#snippet footer()}
      <Button disabled={editing.busy} onclick={() => (editing = null)}>Cancel</Button>
      <Button variant="primary" type="submit" form="feedForm" disabled={editing.busy} aria-busy={editing.busy}>
        {#if editing.busy}<Spinner class="size-3.5" label="Saving feed" />{/if}
        {editing.id ? "Save feed" : "Add feed"}
      </Button>
    {/snippet}
  </Dialog>
{/if}

{#if secret}
  <Dialog
    guard
    title={secret.rotated ? "New signing secret" : "Feed added"}
    description="Copy the signing secret now. Cap only shows it once."
    size="md"
    onclose={() => (secret = null)}
  >
    <Field label="Signing secret">
      <CopyText value={secret.value} label="Copy secret" />
    </Field>
    <p class="text-sm text-pretty text-muted-foreground">
      Check this signature on your server before returning the list. <a class="text-foreground underline underline-offset-2" href="{DOCS}#check-the-signature" target="_blank" rel="noopener">How to check it</a>
    </p>
    {#snippet footer()}
      <Button variant="primary" onclick={() => (secret = null)}>Done</Button>
    {/snippet}
  </Dialog>
{/if}
