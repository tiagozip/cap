<script>
import { untrack } from "svelte";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  Checkbox,
  Icon,
  Segmented,
} from "../../components/cap/index.js";
import { knownAgent } from "../../lib/agents.js";
import { api } from "../../lib/api.js";
import { app, loadProjects } from "../../lib/state.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import LoginBackdrop from "../login/LoginBackdrop.svelte";

let { id } = $props();

let request = $state(null);
let brand = $state("unknown");
let error = $state("");
let problem = $state("");
let access = $state("full");
let reach = $state("all");
let projects = $state([]);
let busy = $state(false);
let done = $state(null);
let invalid = $state(false);

loadProjects();

api("GET", `/oauth/requests/${untrack(() => id)}`).then((r) => {
  if (!r?.clientName) {
    error = r?.error || "This sign-in request expired.";
    return;
  }
  request = r;
  brand = knownAgent(r.clientName, r.redirectTo, r.local);
  access = r.readOnly || brand === "unknown" ? "read" : "full";
  if (r.project) {
    reach = "some";
    projects = [r.project];
  }
});

const answer = async (allow) => {
  if (allow && reach === "some" && !projects.length) {
    invalid = true;
    return;
  }
  busy = true;
  problem = "";
  const r = await api("POST", `/oauth/requests/${id}`, {
    allow,
    access,
    projects: reach === "some" ? projects : undefined,
  });
  if (!r?.redirect) {
    busy = false;
    problem = r?.error || "Couldn't finish the sign-in.";
    return;
  }
  done = allow ? "allowed" : "denied";
  location.href = r.redirect;
};

const phase = $derived(
  done === "allowed"
    ? "allowed"
    : error || done === "denied"
      ? "denied"
      : "pending",
);
</script>

<main class="relative isolate grid min-h-dvh place-items-center bg-sidebar px-4 py-12">
  <LoginBackdrop />
  <div class="relative flex w-full max-w-sm flex-col gap-6 rounded-3xl bg-background px-6 pt-8 pb-6 ring-1 ring-border">
    <div class="flex items-center justify-center gap-2" aria-hidden="true">
      <span class="grid size-14 place-items-center rounded-2xl bg-muted ring-1 ring-foreground/10">
        {#if request || error}<AgentIcon id={brand} size={28} />{/if}
      </span>
      <span class="flex items-center gap-2 {phase === 'allowed' ? 'text-success-ink' : 'text-faint-foreground'}">
        <span class="w-4 border-t border-current {phase === 'allowed' ? '' : 'border-dashed'}"></span>
        <span class="grid size-6 place-items-center">
            <span class="col-start-1 row-start-1 grid place-items-center {phase === 'denied' ? 'text-destructive' : phase === 'pending' ? 'text-muted-foreground' : ''}">
              <Icon name={phase === "allowed" ? "check" : phase === "denied" ? "x" : "link"} size={20} />
            </span>
        </span>
        <span class="w-4 border-t border-current {phase === 'allowed' ? '' : 'border-dashed'}"></span>
      </span>
      <span class="grid size-14 place-items-center rounded-2xl bg-muted ring-1 ring-foreground/10">
        <img src="./public/logo-small.webp" alt="" width="30" height="30" />
      </span>
    </div>

    {#if error}
      <div class="flex flex-col gap-1 text-center">
        <h1 class="text-lg font-semibold text-balance">Couldn't connect</h1>
        <p class="text-sm text-pretty text-muted-foreground">{error}</p>
      </div>
    {:else if request}
      {#if done}
        <div class="flex flex-col gap-1 text-center" role="status">
          <h1 class="text-lg font-semibold text-balance">{done === "allowed" ? `${request.clientName} is connected` : "Access denied"}</h1>
        </div>
      {:else}
        <div class="flex flex-col gap-1 text-center">
          <h1 class="text-lg font-semibold text-balance">Connect {request.clientName} to Cap</h1>
          <p class="text-[13px] [overflow-wrap:anywhere] text-pretty text-muted-foreground" title={request.redirectTo}>{#if request.local}Returns to <span class="font-medium text-foreground">{request.redirectTo}</span>{:else}Gives access to whoever runs <span class="font-medium text-foreground">{request.redirectTo}</span>{/if}</p>
        </div>
      {/if}

      {#if !done}
      <div class="-mt-6 flex flex-col gap-6 pt-6">
      <div class="flex flex-col rounded-2xl bg-muted/50 ring-1 ring-foreground/5">
        <div class="flex items-center justify-between gap-3 px-4 py-3">
          <span id="consent-access" class="text-sm font-medium">Access</span>
          <Segmented
            size="sm"
            label="Access"
            bind:value={access}
            options={[
              ["full", "Full"],
              ["read", "Read-only"],
            ]}
          />
        </div>
        <div class="flex flex-col gap-2 border-t border-border px-4 py-3">
          <div class="flex items-center justify-between gap-3">
            <span id="consent-keys" class="text-sm font-medium">Projects</span>
            <Segmented
              size="sm"
              label="Projects"
              bind:value={reach}
              options={[
                ["all", "All"],
                ["some", "Some"],
              ]}
            />
          </div>
          <Unfold open={reach === "some"}>
            <div class="flex max-h-44 flex-col overflow-y-auto" role="group" aria-labelledby="consent-keys" aria-describedby={invalid ? "consent-keys-error" : undefined}>
              {#each app.projects.filter((p) => p.keys.length) as p (p.id)}
                <div class="flex h-9 items-center gap-2.5">
                  <Checkbox
                    id="consent-{p.id}"
                    checked={projects.includes(p.id)}
                    onchange={(on) => {
                      invalid = false;
                      projects = on ? [...projects, p.id] : projects.filter((x) => x !== p.id);
                    }}
                  />
                  <label for="consent-{p.id}" class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                    <span class="truncate">{p.name}</span>
                    <span class="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">{app.projects.filter((o) => o.name === p.name).length > 1 ? p.keys.map((k) => k.siteKey).join(", ") : `${p.keys.length} ${p.keys.length === 1 ? "key" : "keys"}`}</span>
                  </label>
                </div>
              {:else}
                <p class="py-1 text-sm text-muted-foreground">No projects yet.</p>
              {/each}
            </div>
            <Unfold open={invalid}>
              <p id="consent-keys-error" class="pt-2 text-sm text-destructive" role="alert">Pick at least one.</p>
            </Unfold>
          </Unfold>
        </div>
      </div>

      <div class="flex flex-col gap-3">
      <Unfold open={!!problem}><p class="text-center text-sm text-pretty text-destructive" role="alert">{problem}</p></Unfold>
      <div class="grid grid-cols-2 gap-2">
        <Button disabled={busy} onclick={() => answer(false)}>Deny</Button>
        <Button variant="primary" loading={busy} onclick={() => answer(true)}>
          Allow
        </Button>
      </div>
      </div>
      </div>
      {/if}
    {:else}
      <div class="h-64" aria-busy="true"></div>
    {/if}
  </div>
</main>
