<script>
import { untrack } from "svelte";
import { MediaQuery } from "svelte/reactivity";
import {
  Button,
  CodeBlock,
  Dialog,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  MenuSeparator,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, fullFmt, offFor, until } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { samples } from "../../lib/samples.js";
import { app } from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { onOff } from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Health from "../../polish/settings-c/Health.svelte";
import { lastMonth, reliance } from "../../polish/settings-c/impact.js";
import SlideOff from "../../polish/settings-c/SlideOff.svelte";
import StopRisks from "../../polish/settings-c/StopRisks.svelte";
import StopStats from "../../polish/settings-c/StopStats.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { setWidgetFiles, widgetScript } from "../integration/embed.svelte.js";
import Disclosure from "./Disclosure.svelte";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,32})?$/;

import Ready from "../../polish/settings-c/Ready.svelte";

const roomy = new MediaQuery("min-width: 40rem");
let status = $state(structuredClone(samples.widgetFiles));
let loadError = $state("");
let form = $state({
  enabled: samples.widgetFiles.enabled,
  autoUpdate: samples.widgetFiles.autoUpdate,
  widget: samples.widgetFiles.widget,
  wasm: samples.widgetFiles.wasm,
});
let ready = $state(false);
let downloading = $state(false);
let checking = $state(false);
let latest = $state(null);
let error = $state("");
let stopping = $state(false);
let switching = $state(false);
let sure = $state(false);
let impact = $state(null);

const apply = (s) => {
  const keep = ready && dirty;
  status = s;
  setWidgetFiles(s);
  ready = true;
  if (keep) return;
  form = {
    enabled: s.enabled,
    autoUpdate: s.autoUpdate,
    widget: s.widget,
    wasm: s.wasm,
  };
};

const load = async () => {
  const r = await api("GET", "/settings/assets");
  if (!r?.builtWith) {
    loadError = r?.error || "Couldn't load widget file settings";
    return;
  }
  loadError = "";
  apply(remember("/settings/assets", r));
};

const pinned = $derived(form.enabled && !form.autoUpdate);
const dirty = $derived(
  !!form &&
    !!status &&
    (form.enabled !== status.enabled ||
      (pinned &&
        (form.widget.trim() !== status.widget ||
          form.wasm.trim() !== status.wasm))),
);
if (recall("/settings/assets")) apply(recall("/settings/assets"));
load();

const builtIn = $derived(
  !!form &&
    form.widget.trim() === status.builtWith.widget &&
    form.wasm.trim() === status.builtWith.wasm,
);
const newer = $derived(
  latest &&
    (latest.widget !== form?.widget.trim() || latest.wasm !== form?.wasm.trim())
    ? latest
    : null,
);
const live = $derived(form.enabled && status.enabled);
const files = $derived.by(() => {
  if (status.updating) return ["warn", "Downloading"];
  if (status.error) return ["bad", "Download failed"];
  if (!status.cached) return ["off", "Nothing downloaded yet"];
  if (
    status.cached.widget !== status.widget ||
    status.cached.wasm !== status.wasm
  )
    return [
      "warn",
      `Still on ${status.cached.widget} and ${status.cached.wasm}`,
    ];
  return ["ok", `Updated ${ago(status.cached.at)}`];
});
const usage = $derived(
  status
    ? `${widgetScript({ selfHosted: true, widget: status.widget, wasm: status.wasm })}

<cap-widget data-cap-api-endpoint="${location.origin}/<site-key>/"></cap-widget>`
    : "",
);

const changes = $derived(
  [
    form.enabled !== status.enabled && {
      key: "enabled",
      label: "Serve widget files",
      target: "assets-enabled",
      from: onOff(status.enabled),
      to: onOff(form.enabled),
    },
    pinned &&
      form.widget.trim() !== status.widget && {
        key: "widget",
        label: "Widget version",
        target: "assets-widget",
        from: status.widget,
        to: form.widget.trim() || "Empty",
      },
    pinned &&
      form.wasm.trim() !== status.wasm && {
        key: "wasm",
        label: "WebAssembly version",
        target: "assets-wasm",
        from: status.wasm,
        to: form.wasm.trim() || "Empty",
      },
  ].filter(Boolean),
);

const draft = () => form;
const restore = (kept) => {
  form = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  form = {
    enabled: status.enabled,
    autoUpdate: status.autoUpdate,
    widget: status.widget,
    wasm: status.wasm,
  };
  return () => restore(kept);
};

const save = async () => {
  error = "";
  const widget = form.widget.trim();
  const wasm = form.wasm.trim();
  if (pinned && (!VERSION.test(widget) || !VERSION.test(wasm))) {
    error = "Use version numbers such as 0.1.58.";
    document
      .getElementById(VERSION.test(widget) ? "assets-wasm" : "assets-widget")
      ?.focus();
    return false;
  }
  const r = await api("PUT", "/settings/assets", {
    enabled: form.enabled,
    autoUpdate: form.autoUpdate,
    ...(pinned && { widget, wasm }),
  });
  if (!r?.success) {
    error = r?.error || "Couldn't save widget file settings";
    return false;
  }
  if (r.status) apply(r.status);
  refreshNotice();
  if (form.enabled) setTimeout(load, 3000);
};

const RISKS = [
  [
    "shield",
    "Security fixes won't reach your site",
    "If a flaw lets bots through the widget, your visitors keep loading the version that has it.",
  ],
  [
    "bot",
    "Bots keep getting smarter",
    "Some of Cap's bot checks run inside the widget, and they only improve when it updates.",
  ],
  [
    "alert",
    "Your captcha can stop working",
    "If a new browser breaks an old widget, visitors get stuck until someone updates it by hand.",
  ],
];

const askToStop = async () => {
  sure = false;
  stopping = true;
  const r = await api("GET", "/settings/update-check?impact=1");
  if (r?.impact) impact = r.impact;
};

const refreshNotice = async () => {
  const r = await api("GET", "/settings/updates");
  if (r && "advisories" in r) app.updates = r;
};

const setAuto = async (autoUpdate) => {
  stopping = false;
  form.autoUpdate = autoUpdate;
  switching = true;
  const r = await api("PUT", "/settings/assets", { autoUpdate });
  switching = false;
  if (!r?.success) {
    form.autoUpdate = status.autoUpdate;
    toast(r?.error || "Couldn't save the setting", "error");
    return;
  }
  apply(remember("/settings/assets", r.status));
  refreshNotice();
};

$effect(() => {
  if (!app.updates || app.updates.widget) return;
  untrack(() => {
    if (ready && status.enabled && !status.autoUpdate) load();
  });
});

const download = async () => {
  downloading = true;
  const r = await api("POST", "/settings/assets/refresh");
  downloading = false;
  if (r?.status) apply(r.status);
  if (!r?.success) toast(r?.error || "Couldn't download the files", "error");
};

const check = async () => {
  checking = true;
  const r = await api("GET", "/settings/assets/latest");
  checking = false;
  if (!r?.success) {
    toast(r?.error || "Couldn't check for new versions", "error");
    return;
  }
  latest = { widget: r.widget, wasm: r.wasm };
  if (!newer) toast("These are the newest versions");
};
</script>

{#snippet version(key, label, id)}
  <Row inline {label} for={pinned ? id : undefined}>
    {#if pinned}
      <div class="ms-3 w-48"><Input {id} mono bind:value={form[key]} invalid={!!error && !VERSION.test(form[key].trim())} /></div>
    {:else}
      <div class="flex flex-wrap items-center justify-end gap-x-3 text-sm tabular-nums">
        {#if status.waiting && status.waiting[key] !== status[key]}
          <span class="text-muted-foreground" title={fullFmt.format(status.waiting.due)}>{status.waiting[key]} installs in {until(status.waiting.due)}</span>
        {/if}
        <span>{status.cached?.[key] ?? status[key]}</span>
      </div>
    {/if}
    {#snippet below()}
      {#if key === "wasm" && live && status.cached && !status.cached.hashwx}
        <p class="text-sm text-pretty text-muted-foreground @2xl/row:text-end">This version has no HashWX file, so HashWX keys load it from jsDelivr.</p>
      {/if}
    {/snippet}
  </Row>
{/snippet}

<Ready form loading={!ready && !loadError} error={loadError}>
  {#snippet errorMessage()}
    <LoadError what="widget file settings" message={loadError} onretry={load} />
  {/snippet}
  <div class="flex flex-col divide-y divide-border">
    <Row
      label="Serve widget files from this server"
      for="assets-enabled"
    >
      <Switch id="assets-enabled" bind:checked={form.enabled} />
    </Row>

    <Unfold open={pinned}>
      <Row inline={roomy.current} label="Automatic updates">
        <div class="flex w-full items-center justify-between gap-4 @2xl/row:w-auto">
          <span class="flex items-center gap-2 text-sm font-medium whitespace-nowrap text-destructive tabular-nums"><Icon name="alert" size={16} />Off{offFor(status.manualSince)}</span>
          <Button variant="primary" class="px-6" disabled={switching} onclick={() => setAuto(true)}>Turn on</Button>
        </div>
      </Row>
    </Unfold>

    <Unfold open={live}>
      <Row inline label="Downloaded files">
        <div class="flex items-center justify-end gap-2">
          <Health tone={files[0]}>{files[1]}</Health>
          <Menu width="w-52">
            {#snippet trigger(props)}
              <Button {...props} variant="ghost" size="sm" icon class="-me-1.5" loading={downloading} aria-label="More for widget files">
                <Icon name="more" size={16} stroke={3} />
              </Button>
            {/snippet}
            <MenuItem icon="refresh" onselect={download}>Download again</MenuItem>
            {#if pinned && !builtIn}
              <MenuItem
                icon="undo"
                onselect={() => {
                  form.widget = status.builtWith.widget;
                  form.wasm = status.builtWith.wasm;
                }}
              >
                Reset to default versions
              </MenuItem>
            {/if}
            {#if !pinned}
              <MenuSeparator />
              <MenuItem icon="package" onselect={askToStop}>Pick versions yourself</MenuItem>
            {/if}
          </Menu>
        </div>
        {#snippet below()}
          <Unfold open={!!status.error}>
            <p class="text-sm text-destructive @2xl/row:text-end" role="alert">{status.error}</p>
          </Unfold>
        {/snippet}
      </Row>
    </Unfold>

    <Unfold open={live || pinned} class="divide-y divide-border">
      {@render version("widget", "Widget", "assets-widget")}
      {@render version("wasm", "WebAssembly", "assets-wasm")}
    </Unfold>

    <Unfold open={pinned}>
      <Row inline={roomy.current} label="Newest on npm">
        <div class="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm @2xl/row:justify-end">
          {#if newer}
            <span class="text-muted-foreground tabular-nums">Widget {latest.widget}, WebAssembly {latest.wasm}</span>
            <Button
              size="sm"
              onclick={() => {
                form.widget = latest.widget;
                form.wasm = latest.wasm;
              }}
            >
              Use these
            </Button>
          {:else}
            <Button size="sm" loading={checking} onclick={check}>Check for newer versions</Button>
          {/if}
        </div>
      </Row>
    </Unfold>

    <Unfold open={live}>
      <Disclosure id="assets-usage" label="Usage">
        <CodeBlock class="min-w-0" filename="index.html" language="html" download={false} code={usage} html={highlight(usage)} />
      </Disclosure>
    </Unfold>

    <SaveBar section="widget" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
  </div>
</Ready>

<Dialog bind:open={stopping} title={sure ? "What you'd be giving up" : "Stop updating your captcha?"} step={sure ? 1 : 0} dim>
  {#snippet action()}
    {#if !sure}
      <Button size="sm" onclick={() => (sure = true)}>Next</Button>
    {/if}
  {/snippet}
  {#if sure}
    <StopRisks risks={RISKS} />
  {:else}
    <p class="text-sm text-pretty text-muted-foreground">{reliance(impact)} Updates already wait a day and skip versions that could break your site.</p>
    <StopStats
      label="Every visitor would be stuck on"
      value="Widget {status.widget}"
      rows={[...(status.cached ? [["Last updated", ago(status.cached.at).replace(/^j/, "J")]] : []), ...lastMonth(impact)]}
    />
  {/if}
  {#snippet footer()}
    <div class="flex w-full flex-col gap-2.5">
      <Button variant="primary" class="w-full" onclick={() => (stopping = false)}>Keep updates on</Button>
      {#if sure}
        <SlideOff label="Slide to turn off updates" hint="Slide to the end to turn off widget updates" onoff={() => setAuto(false)} />
      {/if}
    </div>
  {/snippet}
</Dialog>
