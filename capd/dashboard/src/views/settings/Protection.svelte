<script>
import { Checkbox, Input, Row, Switch } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, refreshSettings } from "../../lib/state.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import OriginList from "../config/OriginList.svelte";

const HEADERS = [
  "accept-encoding",
  "accept-language",
  "cache-control",
  "referer",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
];

const rl = app.settings.ratelimit ?? { max: 30, duration: 5000 };
const fl = app.settings.filtering ?? {
  blockNonBrowserUA: false,
  requiredHeaders: [],
};
const initial = {
  max: rl.max,
  duration: rl.duration,
  origins: app.settings.cors?.origins ?? [],
  blockUA: !!fl.blockNonBrowserUA,
  headers: HEADERS.filter((h) => fl.requiredHeaders?.includes(h)),
};
let saved = $state(initial);

let max = $state(initial.max);
let seconds = $state(initial.duration / 1000);
let corsOn = $state(initial.origins.length > 0);
let originList = $state([...initial.origins]);
let blockUA = $state(initial.blockUA);
let headersOn = $state(initial.headers.length > 0);
let headers = $state([...initial.headers]);
let saving = $state(false);
let error = $state("");

const duration = $derived(Math.round((Number(seconds) || 0) * 1000));
const origins = $derived(corsOn ? originList : []);
const required = $derived(
  headersOn ? HEADERS.filter((h) => headers.includes(h)) : [],
);
const dirty = $derived({
  ratelimit: Number(max) !== saved.max || duration !== saved.duration,
  cors: JSON.stringify(origins) !== JSON.stringify(saved.origins),
  filtering:
    blockUA !== saved.blockUA ||
    JSON.stringify(required) !== JSON.stringify(saved.headers),
});
const anyDirty = $derived(dirty.ratelimit || dirty.cors || dirty.filtering);

const discard = () => {
  error = "";
  max = saved.max;
  seconds = saved.duration / 1000;
  corsOn = saved.origins.length > 0;
  originList = [...saved.origins];
  blockUA = saved.blockUA;
  headersOn = saved.headers.length > 0;
  headers = [...saved.headers];
};

const save = async () => {
  error = "";
  const m = Number(max);
  if (dirty.ratelimit && (!Number.isInteger(m) || m < 1 || m > 10000)) {
    error = "Allow between 1 and 10,000 challenges per window.";
    document.getElementById("rl-max")?.focus();
    return false;
  }
  if (dirty.ratelimit && (duration < 1000 || duration > 3_600_000)) {
    error = "Pick a window between 1 and 3,600 seconds.";
    document.getElementById("rl-window")?.focus();
    return false;
  }
  saving = true;
  const jobs = [];
  if (dirty.ratelimit)
    jobs.push(api("PUT", "/settings/ratelimit", { max: m, duration }));
  if (dirty.cors)
    jobs.push(
      api("PUT", "/settings/cors", {
        origins: origins.length ? origins : null,
      }),
    );
  if (dirty.filtering)
    jobs.push(
      api("PUT", "/settings/filtering", {
        blockNonBrowserUA: blockUA,
        requiredHeaders: required,
      }),
    );
  const results = await Promise.all(jobs);
  saving = false;
  const failed = results.find((r) => !r?.success);
  if (failed) {
    error = failed.error || "Couldn't save every change. Try again.";
    return false;
  }
  saved = {
    max: m,
    duration,
    origins: [...origins],
    blockUA,
    headers: [...required],
  };
  await refreshSettings();
};
</script>

<div class="flex flex-col divide-y divide-border">
  <Row label="Challenges per visitor">
    <div class="flex items-center gap-2 text-sm whitespace-nowrap">
      <label for="rl-max" class="sr-only">Challenges allowed</label>
      <div class="w-16 tabular-nums"><Input id="rl-max" type="number" inputmode="numeric" min="1" max="10000" bind:value={max} /></div>
      <label for="rl-window" class="text-muted-foreground">every</label>
      <div class="w-16 tabular-nums"><Input id="rl-window" type="number" inputmode="decimal" min="1" max="3600" step="any" bind:value={seconds} /></div>
      <span class="text-muted-foreground">seconds</span>
    </div>
  </Row>

  <Row label="Only allow my websites" for="cors-on">
    <Switch id="cors-on" bind:checked={corsOn} />
    {#snippet below()}
      {#if corsOn}
        <div class="w-full @2xl/row:max-w-sm"><OriginList id="cors-origin" bind:values={originList} /></div>
      {/if}
    {/snippet}
  </Row>

  <Row label="Block curl, scripts and other non-browsers" for="block-ua">
    <Switch id="block-ua" bind:checked={blockUA} />
  </Row>

  <Row label="Block requests missing browser headers" for="req-headers">
    <Switch
      id="req-headers"
      bind:checked={headersOn}
      onchange={(on) => {
        if (on && !headers.length) headers = ["accept-encoding", "accept-language"];
      }}
    />
    {#snippet below()}
      {#if headersOn}
        <div class="grid gap-x-6 gap-y-2.5 sm:grid-cols-2" role="group" aria-label="Required headers">
          {#each HEADERS as h (h)}
            <div class="flex items-center gap-2.5">
              <Checkbox
                id="hdr-{h}"
                checked={headers.includes(h)}
                onchange={(on) => {
                  headers = on ? [...headers, h] : headers.filter((x) => x !== h);
                }}
              />
              <label for="hdr-{h}" class="cursor-pointer break-words text-sm">{h}</label>
            </div>
          {/each}
        </div>
      {/if}
    {/snippet}
  </Row>

  <SaveBar dirty={anyDirty} {saving} {error} onsave={save} ondiscard={discard} />
</div>
