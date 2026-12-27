<script>
import {
  Button,
  CodeBlock,
  Input,
  LoadError,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { fullFmt, until } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { samples } from "../../lib/samples.js";
import { toast } from "../../lib/ui.svelte.js";
import { onOff } from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Health from "../../polish/settings-c/Health.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { setWidgetFiles, widgetScript } from "../integration/embed.svelte.js";
import Disclosure from "./Disclosure.svelte";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.]{1,32})?$/;

import Ready from "../../polish/settings-c/Ready.svelte";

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

const automatic = $derived(form.enabled && form.autoUpdate);
const dirty = $derived(
  !!form &&
    !!status &&
    (form.enabled !== status.enabled ||
      form.autoUpdate !== status.autoUpdate ||
      (!automatic &&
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
    form.autoUpdate !== status.autoUpdate && {
      key: "autoUpdate",
      label: "Update automatically",
      target: "assets-auto",
      from: onOff(status.autoUpdate),
      to: onOff(form.autoUpdate),
    },
    !automatic &&
      form.widget.trim() !== status.widget && {
        key: "widget",
        label: "Widget version",
        target: "assets-widget",
        from: status.widget,
        to: form.widget.trim() || "Empty",
      },
    !automatic &&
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
  if (!automatic && (!VERSION.test(widget) || !VERSION.test(wasm))) {
    error = "Use version numbers such as 0.1.58.";
    document
      .getElementById(VERSION.test(widget) ? "assets-wasm" : "assets-widget")
      ?.focus();
    return false;
  }
  const r = await api("PUT", "/settings/assets", {
    enabled: form.enabled,
    autoUpdate: form.autoUpdate,
    ...(automatic ? {} : { widget, wasm }),
  });
  if (!r?.success) {
    error = r?.error || "Couldn't save widget file settings";
    return false;
  }
  if (r.status) apply(r.status);
  if (form.enabled) setTimeout(load, 3000);
};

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

<Ready form loading={!ready && !loadError} error={loadError}>
  {#snippet errorMessage()}
    <LoadError message={loadError} onretry={load} />
  {/snippet}
  <div class="flex flex-col divide-y divide-border">
    <Row
      label="Serve widget files from this server"
      for="assets-enabled"
    >
      <Switch id="assets-enabled" bind:checked={form.enabled} />
    </Row>

    <Unfold open={form.enabled} class="divide-y divide-border">
      <Row label="Update automatically" help="Waits until a release is a day old." for="assets-auto">
        <Switch id="assets-auto" bind:checked={form.autoUpdate} />
      </Row>
    </Unfold>

    <Unfold open={!automatic} class="py-3">
      <Row
        label="Versions"
        help={builtIn ? "" : `Built with widget ${status.builtWith.widget} and WebAssembly ${status.builtWith.wasm}.`}
      >
        <div class="flex w-full flex-col gap-3 @2xl/row:max-w-xs">
          <div class="grid grid-cols-[7rem_1fr] items-center gap-x-3 gap-y-2">
            <label for="assets-widget" class="text-sm text-muted-foreground">Widget</label>
            <Input id="assets-widget" mono bind:value={form.widget} invalid={!!error} />
            <label for="assets-wasm" class="text-sm text-muted-foreground">WebAssembly</label>
            <Input id="assets-wasm" mono bind:value={form.wasm} invalid={!!error} />
          </div>
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2 @2xl/row:justify-end">
            {#if !builtIn}
              <Button
                variant="ghost"
                size="sm"
                onclick={() => {
                  form.widget = status.builtWith.widget;
                  form.wasm = status.builtWith.wasm;
                }}
              >
                Use built-in versions
              </Button>
            {/if}
            <Button size="sm" loading={checking} onclick={check}>
              Check for newer versions
            </Button>
          </div>
          <Unfold open={!!newer}>
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm @2xl/row:justify-end">
                <span class="text-muted-foreground tabular-nums">Newest on npm: widget {latest?.widget}, WebAssembly {latest?.wasm}</span>
                <Button
                  variant="link"
                  class="px-0"
                  onclick={() => {
                    form.widget = latest.widget;
                    form.wasm = latest.wasm;
                  }}
                >
                  Use these
                </Button>
              </div>
          </Unfold>
        </div>
      </Row>
    </Unfold>

    <Unfold open={status.enabled} class="divide-y divide-border">
      <Row
        label="Downloaded files"
      >
        <div class="flex flex-col gap-2 @2xl/row:items-end">
          {#if status.cached}
            <Health tone={status.error ? "bad" : status.cached.widget === status.widget && status.cached.wasm === status.wasm ? "ok" : "warn"} class="tabular-nums">
              Widget {status.cached.widget}, WebAssembly {status.cached.wasm}
            </Health>
            {#if status.waiting}
              <p class="text-sm text-muted-foreground tabular-nums @2xl/row:text-end" title={fullFmt.format(status.waiting.due)}>{[status.waiting.widget !== status.widget && `Widget ${status.waiting.widget}`, status.waiting.wasm !== status.wasm && `WebAssembly ${status.waiting.wasm}`].filter(Boolean).join(", ")} installs in {until(status.waiting.due)}</p>
            {/if}
            {#if !status.cached.hashwx}
              <p class="text-sm text-pretty text-muted-foreground @2xl/row:text-end">This WebAssembly version has no HashWX file, so HashWX keys load it from jsDelivr.</p>
            {/if}
          {:else}
            <Health tone={status.error ? "bad" : status.updating ? "warn" : "off"}>{status.updating ? "Downloading" : "Nothing downloaded yet"}</Health>
          {/if}
          <Unfold open={!!status.error}>
            <p class="text-sm text-destructive @2xl/row:text-end" role="alert">The last download failed: {status.error}</p>
          </Unfold>
          <Button size="sm" loading={downloading} onclick={download}>Download again</Button>
        </div>
      </Row>

      <Disclosure id="assets-usage" label="Usage">
            <CodeBlock class="min-w-0" filename="index.html" language="html" download={false} code={usage} html={highlight(usage)} />
      </Disclosure>
    </Unfold>

    <SaveBar section="widget" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
  </div>
</Ready>
