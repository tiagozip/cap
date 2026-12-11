<script>
import {
  Button,
  Checkbox,
  Icon,
  Input,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, refreshSettings } from "../../lib/state.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";

const HEADERS = [
  "accept-encoding",
  "accept-language",
  "cache-control",
  "referer",
  "sec-ch-ua",
  "sec-ch-ua-mobile",
  "sec-ch-ua-platform",
];

const normalizeOrigin = (raw) => {
  const val = (raw || "").trim();
  if (!val) return "";
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(val) && !/^https?:\/\//i.test(val))
    return "";
  const isLocal =
    /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)(:|\/|$)/i.test(val);
  const withScheme = /^https?:\/\//i.test(val)
    ? val
    : `${isLocal ? "http" : "https"}://${val}`;
  try {
    const parsed = new URL(withScheme);
    return ["http:", "https:"].includes(parsed.protocol) &&
      !parsed.username &&
      !parsed.password
      ? parsed.origin
      : "";
  } catch {
    return "";
  }
};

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
let nextId = 0;
const row = (value = "") => ({ id: nextId++, value, invalid: false });
let rows = $state([...initial.origins.map((o) => row(o)), row()]);
let blockUA = $state(initial.blockUA);
let headersOn = $state(initial.headers.length > 0);
let headers = $state([...initial.headers]);
let saving = $state(false);
let error = $state("");

const duration = $derived(Math.round((Number(seconds) || 0) * 1000));
const origins = $derived(
  corsOn ? rows.map((r) => normalizeOrigin(r.value)).filter(Boolean) : [],
);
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
const invalidOrigin = $derived(
  corsOn && rows.some((r) => r.value.trim() && !normalizeOrigin(r.value)),
);
const anyDirty = $derived(
  dirty.ratelimit || dirty.cors || dirty.filtering || invalidOrigin,
);

const ensureEmptyRow = () => {
  const empties = rows.filter((r) => !r.value.trim());
  if (!empties.length) {
    rows.push(row());
    return;
  }
  const extra = new Set(empties.slice(1).map((r) => r.id));
  if (extra.size) rows = rows.filter((r) => !extra.has(r.id));
};

const discard = () => {
  error = "";
  max = saved.max;
  seconds = saved.duration / 1000;
  corsOn = saved.origins.length > 0;
  rows = [...saved.origins.map((o) => row(o)), row()];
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
  if (corsOn) {
    rows = rows.map((r) => ({
      ...r,
      invalid: !!r.value.trim() && !normalizeOrigin(r.value),
    }));
    const invalid = rows.find((r) => r.invalid);
    if (invalid) {
      error = "Enter a website address, for example https://example.com.";
      document.getElementById(`origin-${invalid.id}`)?.focus();
      return false;
    }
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
  rows = [...origins.map((o) => row(o)), row()];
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
    <Switch
      id="cors-on"
      bind:checked={corsOn}
      onchange={(on) => {
        if (on) ensureEmptyRow();
      }}
    />
    {#snippet below()}
      {#if corsOn}
        <div class="flex w-full flex-col gap-2 md:max-w-xs" role="group" aria-label="Allowed websites">
          {#each rows as r (r.id)}
            <div>
            <Input
              id="origin-{r.id}"
              type="text"
              inputmode="url"
              aria-label="Allowed website"
              placeholder="example.com"
              invalid={r.invalid}
              bind:value={r.value}
              oninput={() => {
                r.invalid = false;
                ensureEmptyRow();
              }}
              onblur={() => {
                const n = normalizeOrigin(r.value);
                r.invalid = !!r.value.trim() && !n;
                if (n) r.value = n;
              }}
            >
              {#snippet suffix()}
                {#if r.value}
                  <Button
                    variant="ghost"
                    icon
                    size="sm"
                    class="size-7"
                    aria-label="Remove {r.value}"
                    onclick={() => {
                      rows = rows.filter((x) => x.id !== r.id);
                      ensureEmptyRow();
                    }}
                  >
                    <Icon name="x" size={14} />
                  </Button>
                {/if}
              {/snippet}
            </Input>
            </div>
          {/each}
        </div>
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
