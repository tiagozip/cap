<script>
import { onMount } from "svelte";
import {
  Button,
  Checkbox,
  Drawer,
  DurationPicker,
  Field,
  Icon,
  Input,
  LoadError,
  Select,
  Switch,
  Textarea,
} from "../../components/cap/index.js";
import { CodeBlock } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { toast } from "../../lib/ui.svelte.js";
import { CLIS, EFFORTS, MODELS, PROVIDERS, providerName } from "./agent.js";

let { siteKey, known = null, onclose, onsave } = $props();

const EVERY = [
  [1, "Every hour"],
  [6, "Every 6 hours"],
  [24, "Every day"],
];
const ACTS = [
  ["block", "Block"],
  ["challenge", "Ask for a code"],
  ["allow", "Mark safe"],
];
const KEEP = [
  [0, "Until undone"],
  [7, "7 days"],
  [30, "30 days"],
  [90, "90 days"],
];
const POLL = 2_000;

const path = `/keys/${siteKey}/review/agent`;
let open = $state(true);
let info = $state.raw(known);
let form = $state(null);
let saved = $state("");
let failed = $state("");
let error = $state("");
let field = $state("");
let saving = $state(false);
let token = $state("");
let linking = $state(false);

const claude = $derived(form?.provider === "claude");
const cli = $derived(CLIS[form?.provider]);
const worker = $derived(info?.worker);
const missing = $derived(!!cli && !!worker?.online && !worker.clis[cli]);
const command = $derived.by(() => {
  const base = new URL(".", document.baseURI).href;
  return `curl -fsSLo cap-review.mjs ${base}public/review-worker.mjs\nCAP_WORKER_TOKEN=${token} node cap-review.mjs ${base}`;
});
const moved = $derived(
  !!info &&
    (form.provider !== info.agent.provider || form.url !== info.agent.url),
);
const hasKey = $derived(!!info?.agent.hasKey && !moved);
const dirty = $derived(!!form && JSON.stringify(form) !== saved);

const formOf = ({ hasKey, ...agent }) => ({ ...agent, key: "" });
const take = (agent) => {
  form = formOf(agent);
  saved = JSON.stringify(form);
};

async function load() {
  const res = await api("GET", path);
  if (!res?.agent) {
    failed = res?.error || "Couldn't load the review agent";
    return;
  }
  failed = "";
  info = res;
  if (!dirty && JSON.stringify(formOf(res.agent)) !== saved) take(res.agent);
}
if (known) take(known.agent);
onMount(load);
$effect(() => {
  if (!cli) return;
  const timer = setInterval(() => document.hidden || load(), POLL);
  return () => clearInterval(timer);
});

const setProvider = (provider) => {
  form.provider = provider;
  form.model = provider === "claude" ? MODELS[0][0] : "";
  token = "";
  form.url = "";
  form.key = "";
  clear();
};
const setAct = (act, on) => {
  form.acts = ACTS.map(([id]) => id).filter((id) =>
    id === act ? on : form.acts.includes(id),
  );
};
const clear = () => {
  error = field = "";
};
const refuse = (id, text) => {
  field = id;
  error = text;
  document.getElementById(id)?.focus();
};

async function save(e) {
  e.preventDefault();
  const other = form.provider === "compatible";
  if (other && !form.url.trim())
    return refuse("agentUrl", "Enter the model's URL");
  if (other && !form.model.trim())
    return refuse("agentModel", "Enter the model's name");
  if (claude && !hasKey && !form.key.trim())
    return refuse("agentKey", "Enter an API key");
  const limit = Number(form.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200)
    return refuse("agentLimit", "Enter a number from 1 to 200");
  clear();
  saving = true;
  const sent = JSON.stringify(form);
  const { key, ...rest } = $state.snapshot(form);
  const res = await api("PUT", path, {
    ...rest,
    limit,
    ...(key.trim() && { key: key.trim() }),
  });
  saving = false;
  if (!res?.success) return refuse("", res?.error || "Couldn't save the agent");
  if (JSON.stringify(form) === sent) take(res.agent);
  else saved = JSON.stringify(formOf(res.agent));
  toast.success("Saved the review agent");
  onsave?.();
}

async function connect() {
  linking = true;
  const res = await api("POST", `${path}/worker`);
  linking = false;
  if (!res?.token) {
    toast(res?.error || "Couldn't connect a computer", "error");
    return;
  }
  token = res.token;
  load();
}
async function disconnect() {
  linking = true;
  const res = await api("DELETE", `${path}/worker`);
  linking = false;
  token = "";
  if (!res?.success) toast(res?.error || "Couldn't disconnect it", "error");
  load();
}
</script>

<Drawer bind:open title="Review agent" {onclose} {footer}>
  {#if failed && !form}
    <LoadError what="the review agent" message={failed} onretry={load} />
  {:else if !form}
    <div aria-busy="true"></div>
  {:else}
    <form id="agentForm" class="flex flex-col gap-6" novalidate onsubmit={save}>
      <div class="flex flex-col gap-4">
        <Field label="Provider" for="agentProvider" help={form.provider === "compatible" ? "Works with any chat completions API, such as Ollama." : undefined}>
          <Select id="agentProvider" class="w-full" options={PROVIDERS} bind:value={() => form.provider, setProvider} />
        </Field>
        {#if cli}
          <div class="flex flex-col gap-2.5">
            <div class="flex min-h-8 items-center justify-between gap-3 text-sm">
              {#if worker?.online}
                <span class="flex min-w-0 items-center gap-2" role="status"><Icon name="check" size={16} class="shrink-0 text-success-ink" /><span class="truncate" title={worker.clis[cli]}>Connected to {worker.host}</span></span>
                <Button size="sm" variant="ghost" loading={linking} onclick={disconnect}>Disconnect</Button>
              {:else}
                <span class="font-medium">{worker?.linked && !token ? "Your computer is offline" : "Computer"}</span>
                {#if !token}<Button size="sm" loading={linking} onclick={connect}>{worker?.linked ? "Connect again" : "Connect a computer"}</Button>{/if}
              {/if}
            </div>
            {#if missing}<p class="text-sm text-destructive" role="alert">{worker.host} doesn't have {cli} installed.</p>{/if}
            {#if token && !worker?.online}
              <CodeBlock filename="Run this where you're signed in to {providerName(form.provider)}" language="sh" code={command} wrap lineNumbers={false} download={false} />
              <p class="text-sm text-muted-foreground">Leave it running. Your login stays on that computer.</p>
            {/if}
          </div>
        {/if}
        {#if form.provider === "compatible"}
          <Field label="URL" for="agentUrl" error={field === "agentUrl" ? error : ""}>
            <Input id="agentUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://models.example.com/v1" invalid={field === "agentUrl"} oninput={clear} bind:value={form.url} />
          </Field>
        {/if}
        <Field label="Model" for="agentModel" error={field === "agentModel" ? error : ""}>
          {#if claude}
            <Select id="agentModel" class="w-full" options={MODELS} bind:value={form.model} />
          {:else if form.provider === "claude-code"}
            <Select id="agentModel" class="w-full" options={[["", "Default"], ...MODELS]} bind:value={form.model} />
          {:else}
            <Input id="agentModel" autocomplete="off" maxlength="200" placeholder={cli ? "Default" : "llama3.3"} invalid={field === "agentModel"} oninput={clear} bind:value={form.model} />
          {/if}
        </Field>
        {#if form.provider !== "compatible"}
          <Field label="Effort" for="agentEffort">
            <Select id="agentEffort" class="w-full" options={EFFORTS} bind:value={form.effort} />
          </Field>
        {/if}
        {#if !cli}
        <Field label="API key" for="agentKey" optional={!claude} error={field === "agentKey" ? error : ""}>
          <Input id="agentKey" type="password" autocomplete="off" placeholder={hasKey ? "Saved, type to replace it" : ""} invalid={field === "agentKey"} oninput={clear} bind:value={form.key} />
        </Field>
        {/if}
        <Field label="Instructions" for="agentInstructions" optional>
          <Textarea id="agentInstructions" maxlength="2000" placeholder="We're a small forum. New accounts that post links are usually spam." bind:value={form.instructions} />
        </Field>
      </div>

      <fieldset class="flex flex-col gap-2.5">
        <legend class="mb-2.5 text-sm font-medium">Also send</legend>
        <label class="flex w-fit cursor-pointer items-center gap-2 text-sm"><Checkbox label="Usernames and emails" bind:checked={form.names} />Usernames and emails</label>
        <label class="flex w-fit cursor-pointer items-center gap-2 text-sm"><Checkbox label="Text from your panels" bind:checked={form.panels} />Text from your panels</label>
      </fieldset>

      <fieldset class="flex flex-col gap-2.5">
        <legend class="mb-2.5 text-sm font-medium">Decide without asking you</legend>
        {#each ACTS as [id, label] (id)}
          <label class="flex w-fit cursor-pointer items-center gap-2 text-sm"><Checkbox {label} checked={form.acts.includes(id)} onchange={(on) => setAct(id, on)} />{label}</label>
        {/each}
      </fieldset>
      {#if form.acts.length}
        <Field label="Keep them" for="agentKeep">
          <DurationPicker id="agentKeep" class="w-full" scale={86_400} options={KEEP} bind:value={() => form.keep, (v) => (form.keep = Number(v))} />
        </Field>
      {/if}

      <div class="flex flex-col gap-4">
        <div class="flex min-h-9 items-center justify-between gap-3">
          <label for="agentEnabled" class="text-sm font-medium">Run on a schedule</label>
          <Switch id="agentEnabled" label="Run on a schedule" bind:checked={form.enabled} />
        </div>
        {#if form.enabled}
          <Field label="How often" for="agentEvery">
            <DurationPicker id="agentEvery" class="w-full" scale={3600} max={2_592_000} name={(text) => `Every ${text}`} options={EVERY} bind:value={() => form.every, (v) => (form.every = Number(v))} />
          </Field>
        {/if}
        <Field label="Most users per run" for="agentLimit" error={field === "agentLimit" ? error : ""}>
          <Input id="agentLimit" type="number" inputmode="numeric" min="1" max="200" invalid={field === "agentLimit"} oninput={clear} bind:value={form.limit} />
        </Field>
      </div>

      {#if error && !field}<p class="text-sm text-destructive" role="alert">{error}</p>{/if}
    </form>

  {/if}
</Drawer>

{#snippet footer()}
  {#if form}
    <div class="flex shrink-0 items-center justify-end gap-2 border-t border-border px-5 py-3">
      <Button type="submit" form="agentForm" variant="primary" disabled={!dirty} loading={saving}>Save</Button>
    </div>
  {/if}
{/snippet}
