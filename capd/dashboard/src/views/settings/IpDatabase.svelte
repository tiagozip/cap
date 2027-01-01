<script>
import { tick } from "svelte";
import { MediaQuery } from "svelte/reactivity";
import {
  Button,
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

const roomy = new MediaQuery("min-width: 40rem");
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
const missing = $derived(
  [
    data?.country?.exists &&
      !data.loaded?.country &&
      (data.country.city ? "Cities not loaded" : "Countries not loaded"),
    data?.asn?.exists && !data.loaded?.asn && "Networks not loaded",
  ].filter(Boolean),
);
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

const openUpdate = async () => {
  updateOpen = true;
  await tick();
  document
    .getElementById(
      data.mode === "ipinfo"
        ? "ipinfo-token"
        : accountId
          ? "mm-key"
          : "mm-account",
    )
    ?.focus({ preventScroll: true });
};

const closeUpdate = async () => {
  updateOpen = false;
  actionError = "";
  invalid = "";
  cities = !!data.cities;
  await tick();
  document.getElementById("ipdb-update")?.focus({ preventScroll: true });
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
    <Row label="MaxMind account ID" for="mm-account">
      <Input id="mm-account" class="@2xl/row:max-w-80" inputmode="numeric" autocomplete="off" invalid={invalid === "mm-account"} aria-describedby={invalid === "mm-account" ? "ipdb-error" : undefined} bind:value={accountId} />
    </Row>
    <Row label="License key" for="mm-key">
      <Input id="mm-key" class="@2xl/row:max-w-80" type="password" autocomplete="off" invalid={invalid === "mm-key"} aria-describedby={invalid === "mm-key" ? "ipdb-error" : undefined} bind:value={licenseKey} />
    </Row>
  {:else if m === "ipinfo"}
    <Row label="IPInfo token" for="ipinfo-token">
      <Input id="ipinfo-token" class="@2xl/row:max-w-80" type="password" autocomplete="off" invalid={invalid === "ipinfo-token"} aria-describedby={invalid === "ipinfo-token" ? "ipdb-error" : undefined} bind:value={token} />
    </Row>
  {/if}
{/snippet}

{#snippet cityRow()}
  <Row inline label="Look up cities" for="ipdb-cities">
    <div class="flex items-center gap-3">
      <span class="text-sm text-muted-foreground">127 MB of disk and memory</span>
      <Switch
        id="ipdb-cities"
        bind:checked={cities}
        disabled={!!progress || starting}
        onchange={() => {
          if (!active) return;
          if (data.mode === "dbip") start();
          else openUpdate();
        }}
      />
    </div>
  </Row>
{/snippet}

{#snippet problem()}
  <Unfold open={!!(actionError || serverError || loadError)}>
    <p id="ipdb-error" class="text-sm text-destructive" role="alert">{actionError || serverError || loadError}</p>
  </Unfold>
{/snippet}

{#snippet downloading()}
  <Unfold open={!!progress}>
    <div class="flex w-full flex-col gap-1.5">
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
    <LoadError what="the location database status" message={loadError} onretry={load} />
  {/snippet}
  <Swap key={active} class="divide-y divide-border">
  {#if data && active}
    <Row inline={roomy.current} label="Location database">
      <div class="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 @2xl/row:justify-end">
        <span class="text-sm text-muted-foreground">{PROVIDERS[data.mode] ?? data.mode}{data.lastUpdated ? `, updated ${ago(Date.parse(data.lastUpdated))}` : ""}</span>
        {#if !updateOpen}
          <div class="flex items-center gap-2">
            <Button
              id="ipdb-update"
              size="sm"
              loading={!!progress || starting}
              onclick={() => (data.mode === "dbip" ? start() : openUpdate())}
            >
              Update
            </Button>
            <Menu width="w-44">
              {#snippet trigger(props)}
                <Button {...props} variant="ghost" size="sm" icon class="-me-1.5" disabled={!!progress || starting} aria-label="More for the location database">
                  <Icon name="more" size={16} stroke={3} />
                </Button>
              {/snippet}
              <MenuItem icon="trash" danger onselect={remove}>Delete database</MenuItem>
            </Menu>
          </div>
        {/if}
      </div>
      {#snippet below()}
        <Unfold open={missing.length > 0 && !progress}>
          <p class="text-sm text-warning-ink @2xl/row:text-end">{missing.join(", ")}</p>
        </Unfold><Unfold open={!updateOpen && !!(actionError || serverError)}>
          <p class="text-sm text-destructive @2xl/row:text-end" role="alert">{actionError || serverError}</p>
        </Unfold>{#if progress}<div class="w-full @2xl/row:max-w-80">{@render downloading()}</div>{/if}
      {/snippet}
    </Row>
    {#if data.mode !== "ipinfo"}{@render cityRow()}{/if}
    <Unfold open={updateOpen} class="divide-y divide-border">
      {@render credentials(data.mode)}
      <div class="flex flex-wrap items-center justify-end gap-2 py-2">
        <div class="min-w-0 flex-1">{@render problem()}</div>
        <Button variant="ghost" onclick={closeUpdate}>Cancel</Button>
        <Button variant="primary" loading={starting} onclick={start}>Download update</Button>
      </div>
    </Unfold>
  {:else}
    <Row inline label="Location database" for="ipdb-provider">
      <Select
        id="ipdb-provider"
        class="ms-3 shrink-0"
        bind:value={provider}
        onchange={() => {
          actionError = "";
          invalid = "";
        }}
        options={Object.entries(PROVIDERS)}
      />
    </Row>
    <Unfold nested open={provider !== "dbip"}>{@render credentials(provider)}</Unfold>
    <Unfold open={provider !== "ipinfo"}>{@render cityRow()}</Unfold>
    <div class="flex flex-wrap items-center justify-end gap-x-6 gap-y-3 py-2">
      <div class="min-w-0 flex-1">{@render problem()}{@render downloading()}</div>
      <Button variant="primary" loading={!!progress || starting} onclick={start}>
        {provider === "ipinfo" ? "Connect IPInfo" : `Download ${PROVIDERS[provider]}`}
      </Button>
    </div>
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
