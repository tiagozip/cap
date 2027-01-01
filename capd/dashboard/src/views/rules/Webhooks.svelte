<script>
import { tick, untrack } from "svelte";
import {
  Button,
  CodeBlock,
  CopyText,
  Dialog,
  Empty,
  Failed,
  Field,
  Icon,
  Menu,
  MenuItem,
  MenuSeparator,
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
import { catalog } from "../../lib/catalog.svelte.js";
import { ago } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { app, projectOf } from "../../lib/state.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import { remembered } from "../../polish/config-general/remembered.js";
import {
  digestText,
  TRIGGER_LABELS,
} from "../../polish/lists-hooks/conditions.js";
import DeliveryLog from "../../polish/lists-hooks/DeliveryLog.svelte";
import ServiceIcon from "../../polish/lists-hooks/ServiceIcon.svelte";
import Block from "../../polish/settings-c/Block.svelte";
import { lazy } from "../accounts/lazy.js";
import { VERIFY } from "./verify.js";

let {
  siteKey = null,
  scope = "key",
  hooks = $bindable([]),
  error = "",
  onchange,
  children,
} = $props();

const instance = $derived(scope === "instance");
const groupId = $derived(instance ? "settings-webhooks-title" : "sec-webhooks");
const base = $derived(
  instance ? "/settings/webhooks" : `/keys/${siteKey}/webhooks`,
);

let editor = $state.raw(null);
let secret = $state(null);
let log = $state(null);
let history = $state(remembered.get(`deliveries:${untrack(() => base)}`) ?? {});
let asked = $state(false);
let testing = $state({});
let results = $state({});
const switching = {};
let eventView = $state(null);

const latest = (h) => {
  const rows = history[h.id];
  const mine = results[h.id];
  if (mine && !(rows?.[0]?.at > mine.at)) return mine;
  return rows === undefined ? undefined : (rows[0] ?? null);
};

const projectKeys = $derived(instance ? [] : (projectOf(siteKey)?.keys ?? []));
const keyNames = $derived(
  Object.fromEntries(projectKeys.map((k) => [k.siteKey, k.name || k.siteKey])),
);

const services = $derived(
  catalog.webhookServices.length
    ? catalog.webhookServices
    : [
        {
          id: "generic",
          name: "Webhook",
          blurb: "Signed JSON to your own endpoint",
          fields: [],
        },
      ],
);
const serviceOf = (id) => services.find((s) => s.id === id) ?? services[0];

const loadEditor = lazy(() => import("./WebhookEditor.svelte"));
const warmEditor = () => {
  loadEditor().catch(() => {});
};

async function openEditor(props) {
  try {
    editor = { Component: await loadEditor(), ...props };
  } catch {
    toast("Couldn't open the webhook editor, try again", "error");
  }
}

const loadDrawer = () => import("../events/EventDrawer.svelte");
const warmDrawer = () => {
  loadDrawer().catch(() => {});
};

async function openEvent(id) {
  const { default: Component } = await loadDrawer();
  eventView = { Component, id, hook: log?.hook, open: true };
}

function closeEvent() {
  if (!eventView?.open) return;
  const { hook } = eventView;
  eventView.open = false;
  setTimeout(() => {
    if (!log && hook) showLog(hook);
  }, 120);
}

const idList = $derived(hooks?.map((h) => h.id).join(","));

$effect(() => {
  if (!idList) return;
  const ids = idList.split(",");
  let stale = false;
  const refresh = () =>
    Promise.all(
      ids.map((id) =>
        api("GET", `${base}/${id}/deliveries`).then((l) => [
          id,
          Array.isArray(l) ? l : undefined,
        ]),
      ),
    ).then((pairs) => {
      if (stale) return;
      const next = Object.fromEntries(pairs);
      for (const id of ids)
        if (next[id] === undefined && history[id]) next[id] = history[id];
      history = next;
      asked = true;
      remembered.set(`deliveries:${base}`, $state.snapshot(next));
      if (log && next[log.hook.id]) log.rows = next[log.hook.id];
    });
  refresh();
  const timer = setInterval(() => {
    if (document.visibilityState === "visible") refresh();
  }, 30_000);
  return () => {
    stale = true;
    clearInterval(timer);
  };
});

$effect(() => {
  const preset = app.webhookPreset;
  if (!preset) return;
  const { scope: target = "key", ...rest } = preset;
  if (target !== scope) return;
  app.webhookPreset = null;
  openEditor({ preset: rest });
  tick().then(() =>
    document.getElementById(groupId)?.scrollIntoView({ block: "start" }),
  );
});

const title = (h) => h.name || h.label || h.url;

function saved(res, body, editing) {
  editor = null;
  if (editing) {
    hooks = hooks.map((x) =>
      x.id === editing ? (res.webhook ?? { ...x, ...body }) : x,
    );
    toast("Webhook saved");
    return;
  }
  if (res.webhook) hooks = [...(hooks ?? []), res.webhook];
  else onchange();
  if (res.secret)
    secret = { value: res.secret, rotated: false, hook: res.webhook ?? null };
  else if (res.webhook) test(res.webhook);
}

async function toggle(h, enabled) {
  switching[h.id] = (switching[h.id] ?? 0) + 1;
  const turn = switching[h.id];
  hooks = hooks.map((x) => (x.id === h.id ? { ...x, enabled } : x));
  const res = await api("PUT", `${base}/${h.id}`, {
    enabled,
  });
  if (turn !== switching[h.id]) return;
  if (!res.success) {
    toast(res.error || "Couldn't update the webhook", "error");
    hooks = hooks.map((x) => (x.id === h.id ? { ...x, enabled: !enabled } : x));
    onchange?.();
    return;
  }
  if (res.webhook) hooks = hooks.map((x) => (x.id === h.id ? res.webhook : x));
}

async function refreshLog(h) {
  const l = await api("GET", `${base}/${h.id}/deliveries`);
  if (!Array.isArray(l)) return;
  history = { ...history, [h.id]: l };
  if (log?.hook.id === h.id) log.rows = l;
}

async function test(h) {
  if (testing[h.id]) return;
  testing = { ...testing, [h.id]: true };
  const r = await api("POST", `${base}/${h.id}/test`);
  results = {
    ...results,
    [h.id]: {
      ok: !!r?.ok,
      status: r?.status ?? 0,
      error: r?.error || "",
      at: Date.now(),
    },
  };
  if (!r?.ok && !log && !secret)
    toast(`Test failed: ${r?.error || `HTTP ${r?.status}`}`, "error");
  await refreshLog(h);
  testing = { ...testing, [h.id]: false };
}

async function resend(h, event) {
  const r = await api("POST", `${base}/${h.id}/resend`, {
    event,
  });
  toast(
    r.ok ? "Sent again" : r.error || `Couldn't send it, HTTP ${r.status}`,
    r.ok ? "ok" : "error",
  );
  await refreshLog(h);
}

async function showLog(h) {
  log = { hook: h, rows: history[h.id] ?? null };
  warmDrawer();
  const l = await api("GET", `${base}/${h.id}/deliveries`);
  const open = log?.hook.id === h.id;
  if (!Array.isArray(l)) {
    if (open && !log.rows) log = null;
    toast(l?.error || "Couldn't load the deliveries", "error");
    return;
  }
  history = { ...history, [h.id]: l };
  if (open) log.rows = l;
}

async function rotate(h) {
  const ok = await confirm({
    title: "Rotate the signing secret?",
    message:
      "Cap signs with a new secret from now on, so update your server right after.",
    confirmText: "Rotate secret",
    danger: true,
  });
  if (!ok) return;
  const res = await api("POST", `${base}/${h.id}/rotate`);
  if (!res.success) {
    toast(res.error || "Couldn't rotate the secret", "error");
    return;
  }
  hooks = hooks.map((x) => (x.id === h.id ? (res.webhook ?? x) : x));
  secret = { value: res.secret, rotated: true, hook: res.webhook ?? null };
}

async function remove(h) {
  const ok = await confirm({
    title: `Delete ${title(h)}?`,
    message: "Cap stops sending events to it right away. You can't undo this.",
    confirmText: "Delete webhook",
    danger: true,
  });
  if (!ok) return;
  const res = await api("DELETE", `${base}/${h.id}`);
  if (!res?.success) {
    toast(res?.error || "Couldn't delete the webhook", "error");
    return;
  }
  hooks = hooks.filter((x) => x.id !== h.id);
  toast("Webhook deleted");
}
</script>

{#snippet verdict(h)}
  {@const r = results[h.id]}
  {@const who = (h.service ?? "generic") === "generic" ? "your server" : serviceOf(h.service).name}
  <p class="grid min-w-0 flex-1 items-center text-sm text-pretty max-sm:empty:hidden sm:me-auto [&>*]:col-start-1 [&>*]:row-start-1" role="status">
    {#if r && !testing[h.id]}
      <span class="flex items-start gap-2">
        <span class="flex h-5 shrink-0 items-center"><Icon name={r.ok ? "check" : "alert"} size={14} class={r.ok ? "text-success-ink" : "text-destructive"} /></span>
        <span class="min-w-0 break-words {r.ok ? '' : 'text-destructive'}">{r.ok ? `Test delivered, ${who} answered ${r.status}` : `Test failed: ${r.error || `HTTP ${r.status}`}`}</span>
      </span>
    {/if}
  </p>
{/snippet}

{#snippet delivery(h, d)}
  {#if d}
    <button
      type="button"
      class="flex cursor-pointer items-center gap-1.5 rounded-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:underline {d.ok ? 'text-muted-foreground' : 'text-destructive'}"
      title={d.ok ? `Delivered, ${d.status}` : d.error || undefined}
      onpointerenter={warmDrawer}
      onfocus={warmDrawer}
      onclick={() => showLog(h)}
    >
      <Icon name={d.ok ? "check" : "alert"} size={14} />
      <span class={d.ok ? "sr-only" : ""}>{d.ok ? "Delivered" : "Failed"}</span>
      {Date.now() - d.at < 5000 ? "Just now" : ago(d.at)}
    </button>
  {:else}
    <span class="text-muted-foreground">{d === null ? "Nothing sent" : asked ? "Unknown" : ""}</span>
  {/if}
{/snippet}

{#snippet logFooter()}
  {#if log}{@render verdict(log.hook)}{/if}
  <Button disabled={testing[log?.hook.id]} onclick={() => log && test(log.hook)}>Send test</Button>
  <Button variant="primary" onclick={() => (log = null)}>Done</Button>
{/snippet}

{#snippet addButton()}
  <Button size="sm" class="ps-2" onpointerenter={warmEditor} onfocus={warmEditor} onclick={() => openEditor({})}>
    <Icon name="plus" size={14} />
    Add webhook
  </Button>
{/snippet}

{#snippet when(h)}
  {@const names = h.triggers.map((t) => TRIGGER_LABELS[t] ?? t)}
  {@const extra = names.length > 3 ? names.length - 2 : 0}
  {@const scopes = projectKeys.length > 1 && h.keys?.map((k) => keyNames[k] ?? k).join(", ")}
  {@const list = (all) => [scopes, all.map((n, i) => (i && /^[A-Z][a-z]/.test(n) ? `${n[0].toLowerCase()}${n.slice(1)}` : n)).join(", ")].filter(Boolean).join(" / ")}
  <span class="block text-pretty whitespace-normal text-muted-foreground" title={h.digest ? `${list(names)}, ${digestText(h.digest).toLowerCase()}` : list(names)}>{list(extra ? names.slice(0, 2) : names)}{extra ? ` and ${extra} more` : ""}</span>
{/snippet}

<Block id={groupId} title="Webhooks" action={instance && !error && !hooks?.length ? undefined : addButton}><div>{@render list()}</div>{@render children?.()}</Block>

{#snippet list()}
{#if error}
  <Failed variant="panel" what="webhooks" error={error} onretry={onchange} />
{:else if !hooks}
  <div class="h-37" aria-busy="true"></div>
{:else if !hooks.length && !instance}
  <p class="py-4 text-sm text-pretty text-muted-foreground">Get blocks, rule matches and AI agents in Discord, Slack, Telegram, ntfy or your own server.</p>
{:else if !hooks.length}
  <Empty variant="panel" art="webhooks" title="No webhooks yet">
    Get sign-ins, changes and security advisories in Discord, Slack, Telegram, ntfy or your own server.
    {#snippet action()}
      <Button variant="primary" class="ps-2.5" onpointerenter={warmEditor} onfocus={warmEditor} onclick={() => openEditor({})}><Icon name="plus" size={15} />Add webhook</Button>
    {/snippet}
  </Empty>
{:else}
  <div class="@container/wh">
  <Table class="cap-inline">
    <TableHeader class="bg-transparent @max-md/wh:sr-only">
      <TableRow>
        <TableHead class="w-full @2xl/wh:w-[35%] text-xs text-muted-foreground">Sends to</TableHead>
        <TableHead class="w-[65%] @max-2xl/wh:hidden text-xs text-muted-foreground">When</TableHead>
        <TableHead class="w-px whitespace-nowrap @max-md/wh:hidden text-xs text-muted-foreground">Last delivery</TableHead>
        <TableHead class="w-px"><span class="sr-only">On</span></TableHead>
        <TableHead class="w-px"><span class="sr-only">Actions</span></TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {#each hooks as h (h.id)}
        {@const d = latest(h)}
        {@const svc = serviceOf(h.service ?? "generic")}
        <TableRow data-key={h.id}>
          <TableCell class="max-w-0 py-2.5! @max-2xl/wh:w-full">
            <span class="flex min-w-0 items-center gap-3">
              <ServiceIcon service={svc.id} size={20} />
              <span class="min-w-0">
                <span class="block truncate font-medium" title={h.label}>{h.name || (svc.id === "telegram" ? `Chat ${h.label}` : title(h))}</span>
                {#if h.paused && !h.enabled}
                  <span class="block text-xs text-pretty whitespace-normal text-destructive">Paused after {h.paused.fails} failures</span>
                {:else}
                  <span class="block text-xs @2xl/wh:hidden {d && !d.ok ? '@max-md/wh:hidden' : ''}">{@render when(h)}</span>
                  {#if d && !d.ok}<span class="block text-xs @md/wh:hidden">{@render delivery(h, d)}</span>{/if}
                {/if}
              </span>
            </span>
          </TableCell>
          <TableCell class="max-w-0 @max-2xl/wh:hidden">{@render when(h)}</TableCell>
          <TableCell class="whitespace-nowrap @max-md/wh:hidden">{@render delivery(h, d)}</TableCell>
          <TableCell class="w-px pe-1">
            <Switch checked={h.enabled} label="Send to {title(h)}" onchange={(v) => toggle(h, v)} />
          </TableCell>
          <TableCell class="w-px ps-1 pe-2.5">
            <Menu width="w-48">
              {#snippet trigger(props)}
                <Button {...props} variant="ghost" size="sm" icon class="-me-2" onpointerenter={warmEditor} onfocus={warmEditor} aria-label="More for {title(h)}">
                  <Icon name="more" size={16} stroke={3} />
                </Button>
              {/snippet}
              <MenuItem icon="edit" onselect={() => openEditor({ hook: h })}>Edit</MenuItem>
              <MenuItem icon="send" onselect={() => test(h)}>Send test</MenuItem>
              <MenuItem icon="events" onselect={() => showLog(h)}>Show deliveries</MenuItem>
              {#if svc.id === "generic"}
                <MenuItem icon="key" onselect={() => rotate(h)}>Rotate secret</MenuItem>
              {/if}
              <MenuSeparator />
              <MenuItem icon="trash" danger onselect={() => remove(h)}>Delete</MenuItem>
            </Menu>
          </TableCell>
        </TableRow>
      {/each}
    </TableBody>
  </Table>
  </div>
{/if}
{/snippet}

{#if editor}
  <editor.Component
    {siteKey}
    {instance}
    {base}
    {projectKeys}
    {services}
    {serviceOf}
    hook={editor.hook}
    preset={editor.preset}
    onclose={() => (editor = null)}
    onsaved={saved}
  />
{/if}

{#if secret}
  <Dialog
    guard
    title={secret.rotated ? "New signing secret" : "Webhook added"}
    description="Copy the signing secret now. Cap only shows it once."
    size="md"
    onclose={() => (secret = null)}
  >
    <Field label="Signing secret">
      <CopyText fit value={secret.value} label="Copy secret" />
    </Field>
    <div class="flex flex-col gap-2">
      <p class="text-sm text-pretty text-muted-foreground">
        Each request has a <code class="font-mono text-sm whitespace-nowrap text-foreground">cap-signature: t=&lt;unix&gt;,v1=&lt;hex&gt;</code> header, an HMAC-SHA256 of <code class="font-mono text-sm text-foreground">t.body</code> with this secret. Check it before trusting the body.
      </p>
      <CodeBlock class="min-w-0" filename="verify.js" language="js" download={false} code={VERIFY} html={highlight(VERIFY)} />
    </div>
    {#snippet footer()}
      {#if secret.hook}
        {@const hook = hooks?.find((x) => x.id === secret.hook.id) ?? secret.hook}
        {@render verdict(hook)}
        <Button disabled={testing[hook.id]} onclick={() => test(hook)}>Send test</Button>
      {/if}
      <Button variant="primary" onclick={() => (secret = null)}>Done</Button>
    {/snippet}
  </Dialog>
{/if}

{#if log}
  <Dialog open={!eventView?.open} title="Recent deliveries" description={title(log.hook)} size="md" footer={log.rows?.length ? logFooter : undefined} onclose={() => (log = null)}>
    {#if log.rows}
    <DeliveryLog rows={log.rows} onevent={openEvent} onresend={(id) => resend(log.hook, id)} testing={testing[log.hook.id]} ontest={() => test(log.hook)} />
    {:else}
      <div class="h-96" aria-busy="true"></div>
    {/if}
  </Dialog>
{/if}

{#if eventView}
  <eventView.Component
    bind:open={
      () => eventView?.open ?? false,
      (v) => {
        if (!v) closeEvent();
      }
    }
    id={eventView.id}
    {siteKey}
    onfilter={closeEvent}
  />
{/if}
