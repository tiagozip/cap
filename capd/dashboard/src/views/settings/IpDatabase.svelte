<script>
import {
  Button,
  Field,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  Row,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { ago, bytes } from "../../lib/format.js";
import { refreshSettings } from "../../lib/state.svelte.js";
import { confirm } from "../../lib/ui.svelte.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

const PROVIDERS = {
  dbip: "DB-IP Lite",
  maxmind: "MaxMind GeoLite2",
  ipinfo: "IPInfo",
};

let data = $state(recall("/settings/ipdb") ?? null);
let loadError = $state("");
let actionError = $state("");
let invalid = $state("");
let progress = $state(null);
let starting = $state(false);
let updateOpen = $state(false);
let provider = $state("dbip");
let accountId = $state("");
let licenseKey = $state("");
let token = $state("");
let cities = $state(!!recall("/settings/ipdb")?.cities);
let timer = null;

const active = $derived(!!data?.mode);
const mode = $derived(updateOpen ? data.mode : provider);
const serverError = $derived(data?.error || data?.progress?.error || "");
const percent = $derived(
  progress?.total > 0
    ? Math.min(
        100,
        Math.max(0, Math.round((progress.downloaded / progress.total) * 100)),
      )
    : null,
);

const load = async () => {
  const r = await api("GET", "/settings/ipdb");
  if (r?.mode === undefined) {
    loadError = r?.error || "Couldn't load the location database status";
    return;
  }
  loadError = "";
  data = remember("/settings/ipdb", r);
  accountId = r.maxmindAccountId || accountId;
  cities = !!r.cities;
  if (r.progress?.active && !timer) watch();
};

const watch = () => {
  clearInterval(timer);
  progress = progress ?? { active: true, file: "", downloaded: 0, total: 0 };
  const tick = async () => {
    const p = await api("GET", "/settings/ipdb/progress");
    if (p?.active) {
      progress = p;
      return;
    }
    clearInterval(timer);
    timer = null;
    progress = null;
    await load();
    await refreshSettings();
  };
  tick();
  timer = setInterval(tick, 500);
};

$effect(() => () => clearInterval(timer));

load();

const start = async () => {
  if (starting || progress) return;
  actionError = "";
  invalid = "";
  const body = { mode, cities };
  if (mode === "maxmind") {
    body.maxmindAccountId = accountId.trim();
    body.maxmindKey = licenseKey.trim();
    if (!body.maxmindAccountId || !body.maxmindKey) {
      actionError = "Enter your MaxMind account ID and license key.";
      invalid = !body.maxmindAccountId ? "mm-account" : "mm-key";
      document.getElementById(invalid)?.focus();
      return;
    }
  }
  if (mode === "ipinfo") {
    body.ipinfoToken = token.trim();
    if (!body.ipinfoToken) {
      actionError = "Enter your IPInfo token.";
      invalid = "ipinfo-token";
      document.getElementById(invalid)?.focus();
      return;
    }
  }
  starting = true;
  const res = await api("POST", "/settings/ipdb/download", body);
  starting = false;
  if (!res?.success) {
    actionError = res?.error || "The download didn't start. Try again.";
    if (active && !updateOpen) cities = !!data.cities;
    return;
  }
  updateOpen = false;
  licenseKey = "";
  token = "";
  watch();
};

const remove = async () => {
  const ok = await confirm({
    title: "Delete the location database?",
    message:
      "Country and network lookups stop unless your proxy sends location headers.",
    confirmText: "Delete database",
    danger: true,
  });
  if (!ok) return;
  const res = await api("DELETE", "/settings/ipdb");
  if (!res?.success) actionError = res?.error || "Couldn't delete the database";
  await load();
  await refreshSettings();
};
</script>

{#snippet credentials(m)}
  {#if m === "maxmind"}
    <div class="flex w-full flex-col gap-4 @2xl/row:max-w-sm">
      <Field label="MaxMind account ID" for="mm-account">
        <Input id="mm-account" inputmode="numeric" autocomplete="off" invalid={invalid === "mm-account"} aria-describedby={invalid === "mm-account" ? "ipdb-error" : undefined} bind:value={accountId} />
      </Field>
      <Field label="License key" for="mm-key">
        <Input id="mm-key" type="password" autocomplete="off" invalid={invalid === "mm-key"} aria-describedby={invalid === "mm-key" ? "ipdb-error" : undefined} bind:value={licenseKey} />
      </Field>
    </div>
  {:else if m === "ipinfo"}
    <div class="flex w-full flex-col gap-4 @2xl/row:max-w-sm">
      <Field label="IPInfo token" for="ipinfo-token">
        <Input id="ipinfo-token" type="password" autocomplete="off" invalid={invalid === "ipinfo-token"} aria-describedby={invalid === "ipinfo-token" ? "ipdb-error" : undefined} bind:value={token} />
      </Field>
    </div>
  {/if}
{/snippet}

{#snippet cityRow(m)}
  {#if m !== "ipinfo"}
    <Row inline label="Look up cities" for="ipdb-cities" help="Uses 127 MB of disk and memory.">
      <Switch
        id="ipdb-cities"
        bind:checked={cities}
        disabled={!!progress || starting}
        onchange={() => {
          if (!active) return;
          if (data.mode === "dbip") start();
          else updateOpen = true;
        }}
      />
      {#snippet below()}{@render status()}{/snippet}
    </Row>
  {/if}
{/snippet}

{#snippet status()}
  <Unfold open={!!(actionError || serverError || loadError)}>
    <p id="ipdb-error" class="text-sm text-destructive @2xl/row:text-end" role="alert">{actionError || serverError || loadError}</p>
  </Unfold><Unfold open={!!progress}>
    <div class="flex w-full flex-col gap-1.5 @2xl/row:ms-auto @2xl/row:max-w-sm">
      <div class="flex items-center justify-between gap-3 text-sm">
        <span class="truncate">{progress.file ? `Downloading ${progress.file}` : "Starting download"}</span>
        <span class="text-muted-foreground tabular-nums">{#if percent === null}{bytes(progress.downloaded)}{:else}{percent}%{/if}</span>
      </div>
      <div class="relative h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Download progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent ?? undefined}>
        {#if percent === null}
          <div class="ipdb-wait absolute inset-y-0 left-0 w-2/5 rounded-full bg-brand"></div>
        {:else}
          {#key progress.file}
            <div class="ipdb-fill h-full origin-left rounded-full bg-brand" style="transform: scaleX({percent / 100})"></div>
          {/key}
        {/if}
      </div>
    </div>
  </Unfold>
{/snippet}

<Ready loading={!data && !loadError} error={loadError}>
  {#snippet errorMessage()}
    <LoadError message={loadError} onretry={load} />
  {/snippet}
  <Swap key={active} class="divide-y divide-border">
  {#if data && active}
    <Row
      label="Location database"
      inline
      help={[
        PROVIDERS[data.mode] ?? data.mode,
        data.lastUpdated && `updated ${ago(Date.parse(data.lastUpdated))}`,
        data.country?.exists && !data.loaded?.country && `${data.country.city ? "cities" : "countries"} not loaded`,
        data.asn?.exists && !data.loaded?.asn && "networks not loaded",
      ]
        .filter(Boolean)
        .join(", ")}
    >
      <div class="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          loading={!!progress || starting}
          onclick={() => {
            if (data.mode === "dbip" || updateOpen) start();
            else updateOpen = true;
          }}
        >
          {updateOpen ? "Download update" : "Update"}
        </Button>
        {#if updateOpen}
          <Button variant="ghost" size="sm" onclick={() => {
            updateOpen = false;
            actionError = "";
            invalid = "";
            cities = !!data.cities;
          }}>Cancel</Button>
        {:else}
          <Menu width="w-44">
            {#snippet trigger(props)}
              <Button {...props} variant="ghost" size="sm" icon class="-me-1.5" disabled={!!progress || starting} aria-label="More for the location database">
                <Icon name="more" size={16} stroke={3} />
              </Button>
            {/snippet}
            <MenuItem icon="trash" danger onselect={remove}>Delete database</MenuItem>
          </Menu>
        {/if}
      </div>
      {#snippet below()}
        <Unfold open={updateOpen} class="flex w-full flex-col gap-3 @2xl/row:items-end">
          {@render credentials(data.mode)}
        </Unfold>{#if data.mode === "ipinfo"}{@render status()}{/if}
      {/snippet}
    </Row>
    {@render cityRow(data.mode)}
  {:else}
    <Row label="Location database" for="ipdb-provider">
      <Select
        id="ipdb-provider"
        bind:value={provider}
        options={Object.entries(PROVIDERS)}
      />
      {#snippet below()}
        <Unfold open={provider !== "dbip"}>
          <Swap key={provider} class="flex flex-col @2xl/row:items-end">{@render credentials(provider)}</Swap>
        </Unfold>
        <div>
          <Button variant="primary" loading={!!progress || starting} onclick={start}>
            {provider === "ipinfo" ? "Connect IPInfo" : `Download ${PROVIDERS[provider]}`}
          </Button>
        </div>
        {#if provider === "ipinfo"}{@render status()}{/if}
      {/snippet}
    </Row>
    {@render cityRow(provider)}
  {/if}
  </Swap>
</Ready>

<style>
  .ipdb-wait {
    transform: translateX(75%);
    opacity: 0.5;
  }

  @media (prefers-reduced-motion: no-preference) {
    .ipdb-fill {
      transition: transform 200ms var(--ease-out);
    }

    .ipdb-wait {
      opacity: 1;
      animation: ipdb-wait 1.4s var(--ease-in-out) infinite;
    }
  }

  @keyframes ipdb-wait {
    from {
      transform: translateX(-100%);
    }
    to {
      transform: translateX(250%);
    }
  }
</style>
