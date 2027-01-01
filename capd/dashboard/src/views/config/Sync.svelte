<script>
import {
  Button,
  CopyText,
  Dialog,
  DurationPicker,
  Field,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  Row,
  Select,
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
import { durationText } from "../../lib/duration.js";
import { ago, fullFmt } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { app } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import Block from "../../polish/settings-c/Block.svelte";
import { settle, unfold } from "../../polish/settings-c/motion.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { hooks } = $props();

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
  INTERVALS.find(([v]) => Number(v) === s)?.[1] ?? `Every ${durationText(s)}`;

const mirrors = $derived(
  (hooks ?? []).filter((h) => h.triggers.some((t) => MIRROR.includes(t))),
);

function mirror() {
  app.webhookPreset = {
    name: "Mirror bans",
    triggers: [...MIRROR],
  };
}

let feeds = $state(remembered.get(`feeds:${sk}`) ?? null);
let loadError = $state("");
let editing = $state(null);
let running = $state({});
let secret = $state(null);
let formOpen = $state(false);
let secretOpen = $state(false);
let box = $state();

const show = (next) => {
  secret = next;
  secretOpen = true;
};

async function load() {
  const res = await api("GET", `/keys/${sk}/feeds`);
  if (!Array.isArray(res?.feeds)) {
    loadError = res?.error || "Couldn't load the feeds";
    return;
  }
  loadError = "";
  feeds = res.feeds;
}

load();

$effect(() => {
  if (feeds) remembered.set(`feeds:${sk}`, $state.snapshot(feeds));
});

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
    error: "",
    field: "",
    busy: false,
  };
  formOpen = true;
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
    secretHint: f.secretHint,
    original: { kind: f.kind, action: f.action },
    error: "",
    field: "",
    busy: false,
  };
  formOpen = true;
}

const fixed = (field) => {
  if (editing.field !== field) return;
  editing.field = "";
  editing.error = "";
};

const said = (field) => (editing.field === field ? editing.error : "");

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
  else
    settle(box, () => {
      feeds = [...(feeds ?? []), res.feed];
    });
  formOpen = false;
  if (res.secret) show({ value: res.secret, rotated: false });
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
  show({ value: res.secret, rotated: true });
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
  const place = feeds.findIndex((x) => x.id === f.id);
  settle(box, () => {
    feeds = feeds.filter((x) => x.id !== f.id);
  });
  const res = await api("DELETE", `/keys/${sk}/feeds/${f.id}`);
  if (!res?.success) {
    feeds = feeds.toSpliced(place, 0, f);
    toast(res?.error || "Couldn't delete the feed", "error");
    return;
  }
  toast(
    res.removed
      ? `Feed deleted, ${res.removed.toLocaleString(locale)} ${res.removed === 1 ? "entry" : "entries"} removed`
      : "Feed deleted",
  );
}

function summary(r) {
  if (!r) return "";
  if (!r.ok) return r.error;
  const parts = [];
  if (r.added) parts.push(`${r.added.toLocaleString(locale)} added`);
  if (r.removed) parts.push(`${r.removed.toLocaleString(locale)} removed`);
  return parts.join(", ") || "No changes";
}

function detail(r) {
  return [
    r.ok &&
      typeof r.total === "number" &&
      `${r.total.toLocaleString(locale)} in the feed`,
    !r.ok && r.status && `HTTP ${r.status}`,
  ]
    .filter(Boolean)
    .join(", ");
}
</script>

{#snippet add()}
  <Button size="sm" class="ps-2" onclick={startAdd}><Icon name="plus" size={14} />Add feed</Button>
{/snippet}

<Block id="sec-sync" title="Feeds" action={add}>
  <div bind:this={box}>
  {#if feeds === null && !loadError}
    <div aria-busy="true"></div>
  {:else if feeds === null}
    <LoadError what="the feeds" class="py-4" message={loadError} onretry={load} />
  {:else if feeds.length}
      <div class="@container/feed">
      <Table class="cap-inline">
        <TableHeader class="bg-transparent @max-md/feed:sr-only">
          <TableRow>
            <TableHead>Feed</TableHead>
            <TableHead class="@max-2xl/feed:hidden">Does</TableHead>
            <TableHead class="@max-2xl/feed:hidden">Runs</TableHead>
            <TableHead class="min-w-60 whitespace-nowrap @max-md/feed:hidden">Last run</TableHead>
            <TableHead class="w-px"><span class="sr-only">On</span></TableHead>
            <TableHead class="w-px"><span class="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {#each feeds as f (f.id)}
            {@const r = f.lastRun}
            <TableRow data-row={f.id}>
              <TableCell class="w-full max-w-0 py-2.5!">
                <span class="flex min-w-0 flex-col gap-0.5">
                  <span class="truncate font-medium" title={f.url}>{f.name}</span>
                  <span class="text-xs text-pretty whitespace-normal @md/feed:hidden {r && !r.ok ? 'text-destructive' : 'text-muted-foreground'}">{r ? `${summary(r)}, ${ago(r.at)}` : "Not run yet"}</span>
                </span>
              </TableCell>
              <TableCell class="whitespace-nowrap @max-2xl/feed:hidden">
                {DOES[f.action]} {KIND_NOUN[f.kind]}
              </TableCell>
              <TableCell class="whitespace-nowrap text-muted-foreground @max-2xl/feed:hidden">{intervalText(f.interval)}</TableCell>
              <TableCell class="min-w-60 whitespace-normal @max-md/feed:hidden">
                {#if r}
                  <span class="flex items-start gap-1.5 {r.ok ? '' : 'text-destructive'}" title="{fullFmt.format(new Date(r.at))}{detail(r) ? `, ${detail(r)}` : ''}">
                    <Icon name={r.ok ? "check" : "x"} size={14} class="mt-[3px] shrink-0" />
                    <span class="text-pretty tabular-nums">{summary(r)}, {ago(r.at)}</span>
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
                    <Button {...props} variant="ghost" size="sm" icon class="-me-2" aria-label="More for {f.name}">
                      <Icon name="more" size={16} stroke={3} />
                    </Button>
                  {/snippet}
                  <MenuItem icon="play" disabled={running[f.id]} onselect={() => run(f)}>Run now</MenuItem>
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
  {:else}
    <p class="py-4 text-sm text-pretty text-muted-foreground">Fetch a list of IPs, users, devices or emails from a URL on a schedule, then block them, ask them for a code or mark them safe.</p>
  {/if}
  </div>
</Block>

<Block id="sec-syncing" title="Syncing">
  {#snippet action()}
    <Button size="sm" href={DOCS} target="_blank" rel="noopener">
      <Icon name="external" size={14} />
      Docs
    </Button>
  {/snippet}
  <Row label="Push endpoint" hint="Your server sends bans here as they happen">
    <div class="w-full @2xl/row:max-w-sm"><CopyText value={syncUrl} label="Copy push endpoint" /></div>
  </Row>
  <Row label="Mirror to your site">
    {#if mirrors.length}
      <p class="text-sm text-pretty text-muted-foreground">Sent to {mirrors.map((h) => h.name || h.label).join(", ")}</p>
    {:else if hooks}
      <Button size="sm" class="self-start @2xl/row:self-auto" onclick={mirror}>
        <Icon name="plus" size={14} />
        Add mirror webhook
      </Button>
    {/if}
  </Row>
</Block>

{#if editing}
  <Dialog title={editing.id ? "Edit feed" : "Add feed"} size="md" bind:open={formOpen}>
    <form
      id="feedForm"
      class="flex flex-col gap-4 pb-2"
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Name" for="feedName" error={said("name")}>
        <Input id="feedName" type="text" maxlength="60" autocomplete="off" placeholder="Banned users" invalid={editing.field === "name"} aria-describedby={editing.field === "name" ? "feedName-error" : undefined} oninput={() => fixed("name")} bind:value={editing.name} />
      </Field>
      <Field label="URL" for="feedUrl" error={said("url")}>
        <Input id="feedUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://example.com/cap/bans.txt" invalid={editing.field === "url"} aria-describedby={editing.field === "url" ? "feedUrl-error" : undefined} oninput={() => fixed("url")} bind:value={editing.url} />
      </Field>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field label="Format" for="feedFormat" error={said("format")}>
          <Select id="feedFormat" class="w-full" options={FORMATS} aria-invalid={editing.field === "format"} aria-describedby={editing.field === "format" ? "feedFormat-error" : undefined} bind:value={editing.format} />
        </Field>
        <Field label="Entries are" for="feedKind" error={said("kind")}>
          <Select id="feedKind" class="w-full" options={KINDS} aria-invalid={editing.field === "kind"} aria-describedby={editing.field === "kind" ? "feedKind-error" : undefined} bind:value={editing.kind} />
        </Field>
        <Field label="Action" for="feedAction" error={said("action")}>
          <Select id="feedAction" class="w-full" options={ACTIONS} aria-invalid={editing.field === "action"} aria-describedby={editing.field === "action" ? "feedAction-error" : undefined} bind:value={editing.action} />
        </Field>
        <Field label="Check" for="feedInterval" error={said("interval")}>
          <DurationPicker id="feedInterval" class="w-full" options={INTERVALS} name={(text) => `Every ${text}`} min={300} max={604_800} aria-invalid={editing.field === "interval"} aria-describedby={editing.field === "interval" ? "feedInterval-error" : undefined} bind:value={editing.interval} />
        </Field>
      </div>
      <Field error={said("headers")}>
        <div class="flex min-h-5 items-center justify-between gap-2">
          <span class="text-sm font-medium">Extra headers</span>
          {#if editing.headers.length < 10}
            <Button size="sm" variant="ghost" class="-my-2 -me-2 ps-1.5" onclick={() => (editing.headers = [...editing.headers, { name: "", value: "" }])}>
              <Icon name="plus" size={14} />
              Add header
            </Button>
          {/if}
        </div>
        {#each editing.headers as h, i (h)}
          <div class="grid" transition:unfold><div class="min-h-0 min-w-0"><div class="flex gap-2">
            <Input id="feedHeaderName-{i}" type="text" class="max-w-32 shrink-0 sm:max-w-40" aria-label="Header name" autocomplete="off" placeholder="X-Tenant" bind:value={h.name} />
            <Input type="text" class="min-w-0 flex-1" aria-label="Header value" autocomplete="off" placeholder={h.saved ? "Saved, leave blank to keep" : "Value"} bind:value={h.value} />
            <Button variant="ghost" icon aria-label="Remove header" onclick={() => (editing.headers = editing.headers.filter((x) => x !== h))}>
              <Icon name="x" size={16} />
            </Button>
          </div></div></div>
        {/each}
      </Field>
      {#if editing.id}
        <p class="text-sm text-pretty text-muted-foreground">
          Cap signs every request with <code class="font-mono text-xs">{editing.secretHint}</code>.
          <a class="text-foreground underline underline-offset-2" href="{DOCS}#check-the-signature" target="_blank" rel="noopener">How to check the signature</a>
        </p>
      {/if}
      <Unfold open={resets}>
        <p class="text-sm text-pretty text-warning-ink">Cap removes this feed's current entries and fetches it again with the new setting.</p>
      </Unfold>
      <Unfold open={!!editing.error && !editing.field}><p class="text-sm text-destructive" role="alert">{editing.error}</p></Unfold>
    </form>
    {#snippet footer()}
      <Button disabled={editing.busy} onclick={() => (formOpen = false)}>Cancel</Button>
      <Button variant="primary" type="submit" form="feedForm" loading={editing.busy}>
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
    bind:open={secretOpen}
  >
    <Field label="Signing secret">
      <CopyText fit value={secret.value} label="Copy secret" />
    </Field>
    <p class="text-sm text-pretty text-muted-foreground">
      Check this signature on your server before returning the list. <a class="text-foreground underline underline-offset-2" href="{DOCS}#check-the-signature" target="_blank" rel="noopener">How to check it</a>
    </p>
    {#snippet footer()}
      <Button variant="primary" onclick={() => (secretOpen = false)}>Done</Button>
    {/snippet}
  </Dialog>
{/if}
