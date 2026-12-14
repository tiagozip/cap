<script>
import {
  Button,
  Input,
  Row,
  Segmented,
  Select,
  Skeleton,
  Switch,
} from "../../components/cap/index.js";
import Odometer from "../../components/cap/Odometer.svelte";
import { api } from "../../lib/api.js";
import { bytes, compact } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Health from "../../polish/settings-c/Health.svelte";

const RETENTION = [0, 1, 7, 14, 30, 90, 180, 365, 730];
const ANONYMIZE = [7, 30, 60, 90, 180, 365];
const days = (d) =>
  d === 0
    ? "Forever"
    : d === 1
      ? "1 day"
      : d === 365
        ? "1 year"
        : d === 730
          ? "2 years"
          : `${d} days`;
const IP_MODES = {
  full: "Exact addresses, so you can block and look up visitors.",
  truncate: "Drops the last part. Still enough for country and network.",
  none: "No addresses stored.",
};
const ENGINES = {
  duckdb: "DuckDB on this server",
  clickhouse: "ClickHouse database",
  redis: "Totals in Valkey",
  off: "Analytics are off",
};

let status = $state(structuredClone(samples.storage.status));
let loadError = $state("");
let form = $state(structuredClone(samples.storage.form));
let stored = $state(structuredClone(samples.storage.form));
let ready = $state(false);
let customRetention = $state(false);
let saving = $state(false);
let duck = $state({ duckdbMemoryLimit: "256MB", duckdbThreads: 2 });
let duckStored = $state({ duckdbMemoryLimit: "256MB", duckdbThreads: 2 });
let error = $state("");

const counters = $derived(status.backend === "redis");
const off = $derived(status.backend === "off");
const events = $derived(status.info?.events ?? 0);
const size = $derived.by(() => {
  const [num, unit = ""] = bytes(status.info?.bytes ?? 0).split(" ");
  const decimals = num.split(".")[1]?.length ?? 0;
  return [Number(num), unit, decimals];
});
const health = $derived(
  off ? "off" : status.healthy && !status.lastError ? "ok" : "warn",
);

const load = async () => {
  const r = await api("GET", "/settings/analytics");
  if (!r?.settings) {
    loadError = r?.error || "Couldn't load storage settings";
    return;
  }
  loadError = "";
  status = r.status;
  const s = r.settings;
  form = {
    retentionDays: s.retentionDays,
    anonymizeDays: s.anonymizeDays ?? 60,
    ipMode: s.ipMode,
    logChallenges: !!s.logChallenges,
  };
  stored = { ...form };
  const server = await api("GET", "/settings/server");
  if (server?.duckdbMemoryLimit) {
    duckStored = {
      duckdbMemoryLimit: server.duckdbMemoryLimit,
      duckdbThreads: server.duckdbThreads,
    };
    duck = { ...duckStored };
  }
  customRetention = !RETENTION.includes(s.retentionDays);
  ready = true;
};

load();

$effect(() => {
  if (!ready || off) return;
  const timer = setInterval(async () => {
    if (document.hidden) return;
    const r = await api("GET", "/settings/analytics");
    if (r?.status) status = r.status;
  }, 20_000);
  return () => clearInterval(timer);
});

const dirty = $derived(
  Number(form.retentionDays) !== stored.retentionDays ||
    form.anonymizeDays !== stored.anonymizeDays ||
    form.ipMode !== stored.ipMode ||
    form.logChallenges !== stored.logChallenges ||
    duck.duckdbMemoryLimit.trim() !== duckStored.duckdbMemoryLimit ||
    Number(duck.duckdbThreads) !== duckStored.duckdbThreads,
);

const discard = () => {
  error = "";
  form = { ...stored };
  duck = { ...duckStored };
  customRetention = !RETENTION.includes(stored.retentionDays);
};

const save = async () => {
  error = "";
  const keep = Number(form.retentionDays);
  if (
    !Number.isInteger(keep) ||
    keep < (customRetention ? 1 : 0) ||
    keep > 3650
  ) {
    error = "Keep events for between 1 and 3,650 days.";
    document.getElementById("retention-custom")?.focus();
    return false;
  }
  const memory = duck.duckdbMemoryLimit
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
  const threads = Number(duck.duckdbThreads);
  if (status.backend === "duckdb") {
    if (!/^\d+(\.\d+)?(KB|MB|GB|TB)$/.test(memory)) {
      error = "Write the memory limit like 256MB or 2GB.";
      document.getElementById("duckdb-memory")?.focus();
      return false;
    }
    if (!Number.isInteger(threads) || threads < 1 || threads > 64) {
      error = "Use between 1 and 64 threads.";
      document.getElementById("duckdb-threads")?.focus();
      return false;
    }
  }
  saving = true;
  if (
    status.backend === "duckdb" &&
    (memory !== duckStored.duckdbMemoryLimit ||
      threads !== duckStored.duckdbThreads)
  ) {
    const r = await api("PUT", "/settings/server", {
      duckdbMemoryLimit: memory,
      duckdbThreads: threads,
    });
    if (!r?.success) {
      saving = false;
      error = r?.error || "Couldn't save the DuckDB limits";
      return false;
    }
  }
  const res = await api("PUT", "/settings/analytics", {
    retentionDays: keep,
    anonymizeDays: form.anonymizeDays,
    ipMode: form.ipMode,
    logChallenges: form.logChallenges,
  });
  saving = false;
  if (!res?.success) {
    error = res?.error || "Couldn't save storage settings";
    return false;
  }
  await load();
};
</script>

<Skeleton loading={!ready && !loadError} error={loadError} label="Loading storage settings">
  {#snippet errorMessage()}
    <p class="py-5 text-sm text-destructive" role="alert">{loadError}</p>
  {/snippet}
  <div class="@container/row flex flex-col divide-y divide-border">
    <div class="grid items-start gap-3 py-5 @2xl/row:grid-cols-[minmax(0,1fr)_auto] @2xl/row:gap-x-12">
      <div class="flex min-w-0 flex-col gap-1">
        <p class="text-sm font-medium">{ENGINES[status.backend] ?? status.backend}</p>
        {#if off}
          <p class="text-sm text-pretty text-muted-foreground">Cap doesn't store any events.</p>
        {:else}
          <p class="text-sm text-pretty text-muted-foreground tabular-nums">
            <Odometer class="text-foreground" value={events} format={compact} /> events{counters ? " counted" : ""}{#if !counters}, <Odometer class="text-foreground" value={size[0]} format={(v) => v.toFixed(size[2])} /> {size[1]} on disk{/if}{#if status.buffered}, <Odometer class="text-foreground" value={status.buffered} format={compact} /> waiting to be written{/if}{#if status.dropped}, <span class="text-destructive"><Odometer value={status.dropped} format={compact} /> dropped</span>{/if}
          </p>
        {/if}
      </div>
      <div class="flex min-w-0 flex-col gap-3 @2xl/row:items-end">
        <Health tone={health} class="min-h-6">{off ? "Off" : health === "ok" ? "Working" : "Having trouble"}</Health>
        {#if status.configured === "clickhouse" && status.backend !== "clickhouse"}
          <p class="text-sm text-destructive @2xl/row:text-end" role="alert">Couldn't reach ClickHouse, so Cap is storing events in DuckDB for now.</p>
        {/if}
        {#if status.lastError}
          <p class="text-sm text-destructive @2xl/row:text-end" role="alert">{status.lastError}</p>
        {/if}
      </div>
      {#if status.backend === "duckdb" || counters || off}
        <p class="text-sm text-pretty text-muted-foreground @2xl/row:col-span-2">
          {#if status.backend === "duckdb"}
            Each container keeps its own history. Set <code class="text-[0.9em]">CLICKHOUSE_URL</code> to share one.
          {:else if counters}
            Hourly totals only, so events, locations and insights stay empty. Set <code class="text-[0.9em]">ANALYTICS=duckdb</code> or <code class="text-[0.9em]">CLICKHOUSE_URL</code> to record them.
          {:else}
            <code class="text-[0.9em]">ANALYTICS=off</code> is set. Verification, rules and webhooks still work.
          {/if}
        </p>
      {/if}
    </div>

    {#if !off}
      <Row label="Keep events for" for="retention">
        <div class="flex flex-wrap items-center gap-2 @2xl/row:justify-end">
          {#if customRetention}
            <label for="retention-custom" class="sr-only">Days to keep events</label>
            <Input
              id="retention-custom"
              class="max-w-24"
              type="number"
              inputmode="numeric"
              min="1"
              max="3650"
              bind:value={form.retentionDays}
              invalid={!!error}
            />
            <span class="text-sm text-muted-foreground">days</span>
          {/if}
          <Select
            id="retention"
            options={[...RETENTION.map((d) => [String(d), days(d)]), ["other", "Other"]]}
            bind:value={
              () => (customRetention ? "other" : String(form.retentionDays)),
              (v) => {
                customRetention = v === "other";
                if (!customRetention) form.retentionDays = Number(v);
              }
            }
          />
        </div>
        {#snippet below()}
          {#if Number(form.retentionDays) >= 1 && (!stored.retentionDays || Number(form.retentionDays) < stored.retentionDays)}
            <p class="text-sm text-pretty text-warning-ink @2xl/row:text-end" role="status">Saving deletes events older than {days(Number(form.retentionDays))}.</p>
          {/if}
        {/snippet}
      </Row>

      {#if !counters}
        <Row label="Visitor IP addresses" help={IP_MODES[form.ipMode]}>
          <Segmented
            class="self-start @2xl/row:self-auto"
            label="Visitor IP addresses"
            bind:value={form.ipMode}
            options={[
              ["full", "Full"],
              ["truncate", "Shortened"],
              ["none", "Don't keep"],
            ]}
          />
        </Row>

        {#if form.ipMode === "full"}
          <Row label="Anonymize IP addresses after" for="anonymize" help="Older events keep only the shortened address.">
            <Select
              id="anonymize"
              options={[
                ...[...new Set([...ANONYMIZE, stored.anonymizeDays])]
                  .filter(Boolean)
                  .sort((a, b) => a - b)
                  .map((d) => [String(d), days(d)]),
                ["0", "Never"],
              ]}
              bind:value={() => String(form.anonymizeDays), (v) => (form.anonymizeDays = Number(v))}
            />
          </Row>
        {/if}
      {/if}

      <Row label="Record every challenge shown" for="log-challenges" help="When off, only solves, blocks and rate limits are kept.">
        <Switch id="log-challenges" bind:checked={form.logChallenges} />
      </Row>

      {#if status.backend === "duckdb"}
        <Row label="DuckDB memory and threads" for="duckdb-memory" help="Applies the next time Cap starts.">
          <div class="flex items-center gap-2">
            <Input id="duckdb-memory" class="max-w-28" bind:value={duck.duckdbMemoryLimit} invalid={!!error} />
            <label for="duckdb-threads" class="sr-only">DuckDB threads</label>
            <Input id="duckdb-threads" class="max-w-20" type="number" inputmode="numeric" min="1" max="64" bind:value={duck.duckdbThreads} invalid={!!error} />
            <span class="text-sm text-muted-foreground">threads</span>
          </div>
        </Row>
      {/if}

      <SaveBar {dirty} {saving} {error} label="Save storage settings" onsave={save} ondiscard={discard} />
    {/if}
  </div>
</Skeleton>
