<script>
import { MediaQuery } from "svelte/reactivity";
import { Checkbox, Input, Row, Switch } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, refreshSettings } from "../../lib/state.svelte.js";
import {
  listChange,
  onOff,
} from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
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
const roomy = new MediaQuery("min-width: 40rem");
let saved = $state(initial);

let max = $state(initial.max);
let seconds = $state(initial.duration / 1000);
let corsOn = $state(initial.origins.length > 0);
let originList = $state([...initial.origins]);
let blockUA = $state(initial.blockUA);
let headersOn = $state(initial.headers.length > 0);
let headers = $state([...initial.headers]);
let error = $state("");
let invalid = $state("");
let problem = $state("");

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

const changes = $derived(
  [
    Number(max) !== saved.max && {
      key: "max",
      label: "Challenges per visitor",
      target: "rl-max",
      from: String(saved.max),
      to: String(max ?? "Empty"),
    },
    duration !== saved.duration && {
      key: "window",
      label: "Challenge window",
      target: "rl-window",
      from: `${saved.duration / 1000} seconds`,
      to: `${duration / 1000} seconds`,
    },
    dirty.cors &&
      listChange(
        "origins",
        "Allowed websites",
        "cors-on",
        saved.origins,
        origins,
        "Any website",
      ),
    blockUA !== saved.blockUA && {
      key: "ua",
      label: "Block non-browsers",
      target: "block-ua",
      from: onOff(saved.blockUA),
      to: onOff(blockUA),
    },
    JSON.stringify(required) !== JSON.stringify(saved.headers) &&
      listChange(
        "headers",
        "Required headers",
        "req-headers",
        saved.headers,
        required,
        "None",
      ),
  ].filter(Boolean),
);

const draft = () => [
  max,
  seconds,
  corsOn,
  originList,
  blockUA,
  headersOn,
  headers,
];
const restore = (kept) => {
  [max, seconds, corsOn, originList, blockUA, headersOn, headers] = kept;
};

const discard = () => {
  invalid = "";
  const kept = draft();
  error = "";
  max = saved.max;
  seconds = saved.duration / 1000;
  corsOn = saved.origins.length > 0;
  originList = [...saved.origins];
  blockUA = saved.blockUA;
  headersOn = saved.headers.length > 0;
  headers = [...saved.headers];
  return () => restore(kept);
};

const save = async () => {
  error = "";
  invalid = "";
  const m = Number(max);
  if (dirty.ratelimit && (!Number.isInteger(m) || m < 1 || m > 10000)) {
    problem = "Allow between 1 and 10,000 challenges per window.";
    invalid = "rl-max";
    document.getElementById(invalid)?.focus();
    return false;
  }
  if (dirty.ratelimit && (duration < 1000 || duration > 3_600_000)) {
    problem = "Pick a window between 1 and 3,600 seconds.";
    invalid = "rl-window";
    document.getElementById(invalid)?.focus();
    return false;
  }
  const sent = {
    max: m,
    duration,
    origins: [...origins],
    blockUA,
    headers: [...required],
  };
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
  const failed = results.find((r) => !r?.success);
  if (failed) {
    error = failed.error || "Couldn't save every change. Try again.";
    return false;
  }
  saved = sent;
  await refreshSettings();
};
</script>

<div class="flex flex-col divide-y divide-border">
  <Row inline={roomy.current} label="Challenges per visitor">
    <div class="flex items-center gap-2 text-sm whitespace-nowrap">
      <label for="rl-max" class="sr-only">Challenges allowed</label>
      <div class="w-16 tabular-nums"><Input id="rl-max" type="number" inputmode="numeric" min="1" max="10000" invalid={invalid === "rl-max"} aria-describedby={invalid ? "rl-error" : undefined} oninput={() => (invalid = "")} bind:value={max} /></div>
      <label for="rl-window" class="text-muted-foreground">every</label>
      <div class="w-16 tabular-nums"><Input id="rl-window" type="number" inputmode="decimal" min="1" max="3600" step="any" invalid={invalid === "rl-window"} aria-describedby={invalid ? "rl-error" : undefined} oninput={() => (invalid = "")} bind:value={seconds} /></div>
      <span class="text-muted-foreground">seconds</span>
    </div>
    <Unfold open={!!invalid} class="flex flex-col @2xl/row:items-end"><p id="rl-error" class="text-sm text-destructive" role="alert">{problem}</p></Unfold>
  </Row>

  <Row label="Only allow my websites" for="cors-on">
    <Switch id="cors-on" bind:checked={corsOn} />
  </Row>
  <Unfold nested open={corsOn}>
    <Row label="Allowed websites" for="cors-origin-0">
      <div class="w-full @2xl/row:max-w-80"><OriginList id="cors-origin" bind:values={originList} /></div>
    </Row>
  </Unfold>

  <Row label="Block curl, scripts and other non-browsers" for="block-ua">
    <Switch id="block-ua" bind:checked={blockUA} />
  </Row>

  <Row label="Require browser headers" for="req-headers">
    <Switch
      id="req-headers"
      bind:checked={headersOn}
      onchange={(on) => {
        if (on && !headers.length) headers = ["accept-encoding", "accept-language"];
      }}
    />
  </Row>
  <Unfold nested open={headersOn}>
    <div class="headers grid gap-x-6 gap-y-2.5 py-2" role="group" aria-label="Required headers">
      {#each HEADERS as h (h)}
        <div class="flex items-center gap-2.5">
          <Checkbox
            id="hdr-{h}"
            checked={headers.includes(h)}
            onchange={(on) => {
              headers = on ? [...headers, h] : headers.filter((x) => x !== h);
            }}
          />
          <label for="hdr-{h}" class="cursor-pointer text-sm">{h}</label>
        </div>
      {/each}
    </div>
  </Unfold>

  <SaveBar section="security" dirty={anyDirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
</div>

<style>
  .headers {
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
  }
</style>
