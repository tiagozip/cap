<script>
import { tick, untrack } from "svelte";
import {
  Button,
  Checkbox,
  Dialog,
  Field,
  Input,
  Segmented,
  Switch,
  Tag,
} from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import { CopyCheck } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { app } from "../../lib/state.svelte.js";
import Swap from "../../polish/settings-c/Swap.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { open = $bindable(false), oncreated } = $props();

let name = $state("");
let access = $state("all");
let projects = $state([]);
let readonly = $state(false);
let error = $state("");
let invalid = $state("");
let problem = $state("");
let busy = $state(false);
let created = $state(null);
let copied = $state(false);
let copyButton = $state(null);
let warned = $state(false);

$effect(() => {
  if (!open) {
    if (untrack(() => created)) oncreated();
    return;
  }
  name = "";
  access = "all";
  projects = [];
  readonly = false;
  error = "";
  invalid = "";
  created = null;
  copied = false;
  warned = false;
});

const setOpen = (next) => {
  if (!next && created && !copied) {
    warned = true;
    copyButton?.focus();
    return;
  }
  open = next;
};

const copyOrClose = async () => {
  if (copied) {
    open = false;
    return;
  }
  try {
    await writeClipboard(created);
    copied = true;
  } catch {
    const node = document.getElementById("apikey-value");
    if (node) getSelection()?.selectAllChildren(node);
  }
};

const submit = async (e) => {
  e.preventDefault();
  error = "";
  invalid = "";
  if (!name.trim()) {
    problem = "Give this API key a name so you can recognize it later.";
    invalid = "name";
    document.getElementById("apikey-name")?.focus();
    return;
  }
  if (access === "scoped" && !projects.length) {
    problem = "Pick at least one project, or allow all projects.";
    invalid = "scope";
    return;
  }
  busy = true;
  const res = await api("POST", "/settings/apikeys", {
    name: name.trim(),
    projects: access === "scoped" ? projects : undefined,
    readonly: readonly || undefined,
  });
  busy = false;
  if (!res?.apiKey) {
    error = res?.error || "Couldn't create the API key. Try again.";
    return;
  }
  created = res.apiKey;
  await tick();
  copyButton?.focus();
};
</script>

<Dialog
  bind:open={() => open, setOpen}
  title={created ? "API key created" : "Create API key"}
  guard={!!created}
  description={created ? "Copy it now. Cap won't show this key again." : undefined}
>
  <Swap key={!!created}>
  {#if created}
    <div class="flex flex-col gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <span class="min-w-0 truncate text-sm font-medium" title={name.trim()}>{name.trim()}</span>
        <Tag tone={readonly ? "neutral" : "warning"}>{readonly ? "Read-only" : "Full access"}</Tag>
        <Tag>{access === "scoped" ? `${projects.length} project${projects.length === 1 ? "" : "s"}` : "All projects"}</Tag>
      </div>
      <code
        id="apikey-value"
        oncopy={() => (copied = true)}
        class="block rounded-lg bg-muted px-3 py-2.5 font-mono text-sm leading-relaxed break-all select-all"
      >{created}</code>
      <span class="sr-only" role="status">{copied ? "API key copied" : ""}</span>
    </div>
  {:else}
    <form id="apikey-form" class="flex flex-col gap-5 pb-2" onsubmit={submit} novalidate>
      <Field label="Name" for="apikey-name" error={invalid === "name" ? problem : ""}>
        <Input
          id="apikey-name"
          placeholder="Deploy script"
          bind:value={name}
          invalid={invalid === "name"}
          oninput={() => invalid === "name" && (invalid = "")}
          aria-describedby={invalid === "name" ? "apikey-name-error" : undefined}
        />
      </Field>
      <div class="flex flex-col gap-2" role="group" aria-labelledby="apikey-scope-label">
        <span id="apikey-scope-label" class="text-sm font-medium">Projects it can use</span>
        <Segmented
          label="Projects it can use"
          class="self-start"
          bind:value={access}
          options={[
            ["all", "All projects"],
            ["scoped", "Only some"],
          ]}
        />
        <Swap key={access}>
        {#if access === "all"}
          <p class="text-sm text-muted-foreground">Includes projects you create later.</p>
        {:else}
          <div
            class="flex max-h-48 flex-col gap-0.5 overflow-y-auto"
            role="group"
            aria-label="Projects"
            aria-describedby={invalid === "scope" ? "apikey-scope-error" : undefined}
          >
            {#each app.projects.filter((p) => p.keys.length) as p (p.id)}
              <div class="flex h-9 items-center gap-2.5">
                <Checkbox
                  id="scope-{p.id}"
                  checked={projects.includes(p.id)}
                  onchange={(on) => {
                    projects = on ? [...projects, p.id] : projects.filter((x) => x !== p.id);
                  }}
                />
                <label for="scope-{p.id}" class="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-sm">
                  <span class="truncate">{p.name}</span>
                  <span class="ms-auto shrink-0 text-xs text-muted-foreground tabular-nums">{p.keys.length} key{p.keys.length === 1 ? "" : "s"}</span>
                </label>
              </div>
            {:else}
              <p class="text-sm text-muted-foreground">You don't have any projects yet.</p>
            {/each}
          </div>
          <Unfold open={invalid === "scope" && !projects.length}>
            <p id="apikey-scope-error" class="pt-2 text-sm text-destructive" role="alert">{problem}</p>
          </Unfold>
        {/if}
        </Swap>
      </div>
      <div class="flex items-start justify-between gap-4">
        <label for="apikey-readonly" class="text-sm font-medium">Read-only</label>
        <Switch id="apikey-readonly" bind:checked={readonly} />
      </div>
      <Unfold open={!!error}>
        <p class="text-sm text-destructive" role="alert">{error}</p>
      </Unfold>
    </form>
  {/if}
  </Swap>
  {#snippet footer()}
    {#if created}
      {#if warned && !copied}
        <Button variant="ghost" onclick={() => (open = false)}>Close without copying</Button>
      {/if}
      <Button variant="primary" class="min-w-34 ps-3.5" bind:ref={copyButton} onclick={copyOrClose}>
        <CopyCheck {copied} />
        {copied ? "Done" : "Copy API key"}
      </Button>
    {:else}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" variant="primary" form="apikey-form" loading={busy}>Create API key</Button>
    {/if}
  {/snippet}
</Dialog>
