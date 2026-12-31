<script>
import {
  Input,
  LoadError,
  Row,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { bytes, compact } from "../../lib/format.js";
import { samples } from "../../lib/samples.js";
import { confirm } from "../../lib/ui.svelte.js";
import { onOff } from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import { serverSettings } from "../../polish/instance-settings/server.js";
import Health from "../../polish/settings-c/Health.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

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
const ENGINES = {
  duckdb: "DuckDB on this server",
  clickhouse: "ClickHouse database",
  redis: "Totals in Valkey",
  off: "Analytics are off",
};

import Ready from "../../polish/settings-c/Ready.svelte";

let status = $state(structuredClone(samples.storage.status));
let loadError = $state("");
let form = $state(structuredClone(samples.storage.form));
let stored = $state(structuredClone(samples.storage.form));
let ready = $state(false);
let customIp = $state(false);
let customRetention = $state(false);
let duck = $state({ duckdbMemoryLimit: "256MB", duckdbThreads: 2 });
let duckStored = $state({ duckdbMemoryLimit: "256MB", duckdbThreads: 2 });
let error = $state("");
let invalid = $state("");

const counters = $derived(status.backend === "redis");
const off = $derived(status.backend === "off");
const events = $derived(status.info?.events ?? 0);
const health = $derived(
  off ? "off" : status.healthy && !status.lastError ? "ok" : "warn",
);

const load = async (sent = JSON.stringify([form, duck])) => {
  const [r, server] = await Promise.all([
    api("GET", "/settings/analytics"),
    serverSettings(),
  ]);
  if (!r?.settings) {
    loadError = r?.error || "Couldn't load storage settings";
    return;
  }
  remember("/settings/analytics", r);
  if (server && !server.error) remember("/settings/server", server);
  show(r, server, sent);
};
const show = (r, server, sent = JSON.stringify([form, duck])) => {
  loadError = "";
  status = r.status;
  const s = r.settings;
  const fresh = JSON.stringify([form, duck]) === sent;
  stored = {
    retentionDays: s.retentionDays,
    anonymizeDays: s.anonymizeDays ?? 60,
    ipMode: s.ipMode,
    logChallenges: !!s.logChallenges,
  };
  if (fresh) form = { ...stored };
  if (server?.duckdbMemoryLimit) {
    duckStored = {
      duckdbMemoryLimit: server.duckdbMemoryLimit,
      duckdbThreads: server.duckdbThreads,
    };
    if (fresh) duck = { ...duckStored };
  }
  if (fresh) {
    customRetention = !RETENTION.includes(s.retentionDays);
    customIp = ownIp(s);
  }
  ready = true;
};

const ownIp = ({ ipMode, anonymizeDays }) =>
  ipMode === "full" && !!anonymizeDays && !ANONYMIZE.includes(anonymizeDays);

if (recall("/settings/analytics"))
  show(recall("/settings/analytics"), recall("/settings/server"));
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
    Number(form.anonymizeDays) !== stored.anonymizeDays ||
    form.ipMode !== stored.ipMode ||
    form.logChallenges !== stored.logChallenges ||
    duck.duckdbMemoryLimit.trim() !== duckStored.duckdbMemoryLimit ||
    Number(duck.duckdbThreads) !== duckStored.duckdbThreads,
);

const deletes = $derived(
  Number(form.retentionDays) >= 1 &&
    (!stored.retentionDays ||
      Number(form.retentionDays) < stored.retentionDays),
);

const ipChoice = ({ ipMode, anonymizeDays }) =>
  ipMode === "full" && anonymizeDays ? String(anonymizeDays) : ipMode;
const ipName = (choice) =>
  ({
    full: "Keep in full",
    truncate: "Shorten right away",
    none: "Don't keep",
  })[choice] ?? `Shorten after ${days(Number(choice))}`;
const ipOptions = $derived(
  ["full", ...ANONYMIZE.map(String).reverse(), "truncate", "none"]
    .map((choice) => [choice, ipName(choice)])
    .toSpliced(ANONYMIZE.length + 1, 0, ["custom", "Shorten after..."]),
);
const pickIp = (choice) => {
  customIp = choice === "custom";
  if (customIp) {
    form.ipMode = "full";
    form.anonymizeDays ||= 60;
    return;
  }
  const full = !["truncate", "none"].includes(choice);
  form.ipMode = full ? "full" : choice;
  form.anonymizeDays = full ? Number(choice) || 0 : stored.anonymizeDays;
};
const changes = $derived(
  [
    Number(form.retentionDays) !== stored.retentionDays && {
      key: "retention",
      label: "Keep events for",
      target: "retention",
      from: days(stored.retentionDays),
      to:
        customRetention && !Number(form.retentionDays)
          ? "Empty"
          : days(Number(form.retentionDays)),
    },
    ipChoice(form) !== ipChoice(stored) && {
      key: "ip",
      label: "Visitor IP addresses",
      target: "ip-mode",
      from: ipName(ipChoice(stored)),
      to: ipName(ipChoice(form)),
    },
    form.logChallenges !== stored.logChallenges && {
      key: "log",
      label: "Record every challenge",
      target: "log-challenges",
      from: onOff(stored.logChallenges),
      to: onOff(form.logChallenges),
    },
    duck.duckdbMemoryLimit.trim() !== duckStored.duckdbMemoryLimit && {
      key: "memory",
      label: "DuckDB memory",
      target: "duckdb-memory",
      from: duckStored.duckdbMemoryLimit,
      to: duck.duckdbMemoryLimit.trim() || "Empty",
    },
    Number(duck.duckdbThreads) !== duckStored.duckdbThreads && {
      key: "threads",
      label: "DuckDB threads",
      target: "duckdb-threads",
      from: String(duckStored.duckdbThreads),
      to: String(duck.duckdbThreads ?? "Empty"),
    },
  ].filter(Boolean),
);

const draft = () => [form, duck, customRetention, customIp];
const restore = (kept) => {
  [form, duck, customRetention, customIp] = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  invalid = "";
  form = { ...stored };
  duck = { ...duckStored };
  customRetention = !RETENTION.includes(stored.retentionDays);
  customIp = ownIp(stored);
  return () => restore(kept);
};

const save = async () => {
  error = "";
  invalid = "";
  const sent = JSON.stringify([form, duck]);
  const keep = Number(form.retentionDays);
  if (
    !Number.isInteger(keep) ||
    keep < (customRetention ? 1 : 0) ||
    keep > 3650
  ) {
    error = "Keep events for between 1 and 3,650 days.";
    invalid = "retention-custom";
    document.getElementById(invalid)?.focus();
    return false;
  }
  const shorten = Number(form.anonymizeDays);
  if (
    customIp &&
    !(Number.isInteger(shorten) && shorten >= 1 && shorten <= 3650)
  ) {
    error = "Shorten IP addresses after between 1 and 3,650 days.";
    invalid = "ip-custom";
    document.getElementById(invalid)?.focus();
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
      invalid = "duckdb-memory";
      document.getElementById(invalid)?.focus();
      return false;
    }
    if (!Number.isInteger(threads) || threads < 1 || threads > 64) {
      error = "Use between 1 and 64 threads.";
      invalid = "duckdb-threads";
      document.getElementById(invalid)?.focus();
      return false;
    }
  }
  if (deletes) {
    const ok = await confirm({
      title: `Delete events older than ${days(keep)}?`,
      message: "You can't get them back.",
      confirmText: "Delete and save",
      danger: true,
    });
    if (!ok) return null;
  }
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
      error = r?.error || "Couldn't save the DuckDB limits";
      return false;
    }
  }
  const res = await api("PUT", "/settings/analytics", {
    retentionDays: keep,
    anonymizeDays: shorten,
    ipMode: form.ipMode,
    logChallenges: form.logChallenges,
  });
  if (!res?.success) {
    error = res?.error || "Couldn't save storage settings";
    return false;
  }
  await load(sent);
};
</script>

<Ready form loading={!ready && !loadError} error={loadError}>
  {#snippet errorMessage()}
    <LoadError message={loadError} onretry={() => load()} />
  {/snippet}
  <div class="@container/row flex flex-col divide-y divide-border">
    <div class="grid items-start gap-3 py-5 @2xl/row:grid-cols-[minmax(0,1fr)_auto] @2xl/row:gap-x-12">
      <div class="flex min-w-0 flex-col gap-1">
        <p class="text-sm font-medium">{ENGINES[status.backend] ?? status.backend}</p>
        {#if off}
          <p class="text-sm text-pretty text-muted-foreground">Cap doesn't store any events.</p>
        {:else}
          <p class="text-sm text-pretty text-muted-foreground tabular-nums">
            <span class="text-foreground">{compact(events)}</span> events{counters ? " counted" : ""}{#if !counters}, <span class="text-foreground">{bytes(status.info?.bytes ?? 0)}</span> on disk{/if}{#if status.buffered}, <span class="text-foreground">{compact(status.buffered)}</span> waiting to be written{/if}{#if status.dropped}, <span class="text-destructive">{compact(status.dropped)} dropped</span>{/if}
          </p>
        {/if}
      </div>
      <div class="flex min-w-0 flex-col gap-3 @2xl/row:items-end">
        <Health tone={health}>{off ? "Off" : health === "ok" ? "Working" : "Having trouble"}</Health>
        <Unfold open={status.configured === "clickhouse" && status.backend !== "clickhouse"}>
          <p class="text-sm text-destructive @2xl/row:text-end" role="alert">Couldn't reach ClickHouse, so Cap is storing events in DuckDB for now.</p>
        </Unfold>
        <Unfold open={!!status.lastError}>
          <p class="text-sm text-destructive @2xl/row:text-end" role="alert">{status.lastError}</p>
        </Unfold>
      </div>
      {#if counters || off}
        <p class="text-sm text-pretty text-muted-foreground @2xl/row:col-span-2">
          {#if counters}
            Only storing hourly totals. Set <code class="text-[0.9em]">ANALYTICS=duckdb</code> or <code class="text-[0.9em]">CLICKHOUSE_URL</code> to record them.
          {:else}
            Analytics disabled.
          {/if}
        </p>
      {/if}
    </div>

    {#if !off}
      <Row inline label="Keep events for" for="retention">
        <div class="flex items-center justify-end gap-2 max-sm:flex-wrap">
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
              invalid={invalid === "retention-custom"}
            />
            <span class="text-sm text-muted-foreground">days</span>
          {/if}
          <Select
            id="retention"
            options={[...RETENTION.map((d) => [String(d), days(d)]), ["other", "Custom"]]}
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
          <Unfold open={deletes}>
            <p class="text-sm text-pretty text-warning-ink @2xl/row:text-end" role="status">Saving deletes events older than {days(Number(form.retentionDays))}.</p>
          </Unfold>
        {/snippet}
      </Row>

      {#if !counters}
        <Row inline label="Visitor IP addresses" for="ip-mode">
          <div class="flex items-center justify-end gap-2 max-sm:flex-wrap">
            {#if customIp}
              <label for="ip-custom" class="sr-only">Days until IP addresses are shortened</label>
              <Input id="ip-custom" class="max-w-24" type="number" inputmode="numeric" min="1" max="3650" bind:value={form.anonymizeDays} invalid={invalid === "ip-custom"} />
              <span class="text-sm text-muted-foreground">days</span>
            {/if}
            <Select id="ip-mode" options={ipOptions} bind:value={() => (customIp ? "custom" : ipChoice(form)), pickIp} />
          </div>
        </Row>
      {/if}

      <Row label="Record every challenge shown" for="log-challenges">
        <Switch id="log-challenges" bind:checked={form.logChallenges} />
      </Row>

      {#if status.backend === "duckdb"}
        <Row label="DuckDB memory and threads" for="duckdb-memory" help="Applies the next time Cap starts.">
          <div class="flex items-center gap-2">
            <Input id="duckdb-memory" class="max-w-28" bind:value={duck.duckdbMemoryLimit} invalid={invalid === "duckdb-memory"} />
            <label for="duckdb-threads" class="sr-only">DuckDB threads</label>
            <Input id="duckdb-threads" class="max-w-20" type="number" inputmode="numeric" min="1" max="64" bind:value={duck.duckdbThreads} invalid={invalid === "duckdb-threads"} />
            <span class="text-sm text-muted-foreground">threads</span>
          </div>
        </Row>
      {/if}

      <SaveBar section="analytics" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
    {/if}
  </div>
</Ready>
