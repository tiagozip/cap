<script>
import AccessEditor from "../../components/cap/AccessEditor.svelte";
import {
  Button,
  CopyText,
  Dialog,
  Field,
  Icon,
  Input,
  Menu,
  MenuItem,
  Select,
  Switch,
} from "../../components/cap/index.js";
import ProviderIcon from "../../components/cap/ProviderIcon.svelte";
import { PasswordInput, TagInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import Way from "./Way.svelte";

let { settings, on, onsaved } = $props();

const TYPES = [
  ["google", "Google"],
  ["github", "GitHub"],
  ["oidc", "OpenID Connect"],
];
const CONSOLES = {
  google: "https://console.cloud.google.com/apis/credentials",
  github: "https://github.com/settings/applications/new",
};
const blank = () => ({
  type: "google",
  name: "",
  issuer: "",
  clientId: "",
  clientSecret: "",
  trustEmails: false,
});

let wanted = $state({});
let open = $state(false);
let form = $state(blank());
let domains = $state([]);
let access = $state({ all: null, projects: {} });
let error = $state("");
let busy = $state(false);

const guessId = $derived(
  form.id ??
    (form.type === "oidc" || settings.providers.some((p) => p.id === form.type)
      ? null
      : form.type),
);
const callback = $derived(
  guessId && `${settings.url}/auth/provider/${guessId}/callback`,
);

const start = (type) => {
  form = { ...blank(), type };
  domains = [];
  access = { all: { role: "viewer" }, projects: {} };
  error = "";
  open = true;
};
const change = (p) => {
  form = { ...blank(), ...p, clientSecret: "" };
  domains = (p.domains ?? []).map((d) => d.domain);
  access = $state.snapshot(p.domains?.[0]?.access) ?? {
    all: { role: "viewer" },
    projects: {},
  };
  error = "";
  open = true;
};

const rest = (id) =>
  settings.providers.filter((p) => p.id !== id).map(({ ready, ...p }) => p);

const put = (providers) => api("PUT", "/settings/sign-in", { providers });

const save = async (e) => {
  e.preventDefault();
  error = "";
  busy = true;
  const { ready, ...given } = $state.snapshot(form);
  const { type, clientSecret, name, issuer, trustEmails } = given;
  const provider = {
    ...(given.id && { id: given.id }),
    type,
    clientId: given.clientId,
    ...(clientSecret && { clientSecret }),
    ...(type === "oidc" && { name, issuer, trustEmails }),
    ...(given.off && { off: true }),
    domains: domains.map((domain) => ({ domain, access })),
  };
  const existing = settings.providers.map(({ ready, ...p }) => p);
  const r = await put(
    given.id
      ? existing.map((p) => (p.id === given.id ? provider : p))
      : [...existing, provider],
  );
  busy = false;
  if (!r?.success) {
    error = r?.error || "Couldn't save. Try again.";
    return;
  }
  const isNew = !form.id;
  wanted[form.type] = false;
  onsaved(r);
  if (isNew && form.type === "oidc") {
    change(r.providers.at(-1));
    return;
  }
  open = false;
  toast("Provider saved");
};

const remove = async (p) => {
  const ok = await confirm({
    title: `Remove ${p.name}?`,
    message: "Anyone who only signs in this way needs a password or passkey.",
    confirmText: "Remove",
    danger: true,
  });
  if (!ok) return;
  const r = await put(rest(p.id));
  if (!r?.success) toast(r?.error || "Couldn't remove it", "error");
  else onsaved(r);
};

const domainOf = (v) => {
  const d = v.trim().toLowerCase().replace(/^.*@/, "");
  return /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(d) ? d : "";
};
</script>

{#each TYPES as [type, label] (type)}
  {#each settings.providers.filter((p) => p.type === type) as p (p.id)}
    <Way label={p.name} for="provider-on-{p.id}">
      {#snippet mark()}<ProviderIcon {type} />{/snippet}
      {#snippet detail()}
        {#if p.ready}
          {(p.domains ?? []).length ? `Anyone at ${p.domains.map((d) => d.domain).join(", ")}` : "Invited users"}
        {:else}
          <span class="text-destructive">Needs client secret</span>
        {/if}
      {/snippet}
      <Button size="sm" variant="ghost" onclick={() => change(p)}>Configure</Button>
      {#if type === "oidc"}
        <Menu width="w-40">
          {#snippet trigger(props)}<Button {...props} variant="ghost" size="sm" icon aria-label="More for {p.name}"><Icon name="more" size={16} stroke={3} /></Button>{/snippet}
          <MenuItem icon="trash" danger onselect={() => remove(p)}>Remove</MenuItem>
        </Menu>
      {/if}
      <Switch id="provider-on-{p.id}" bind:checked={() => on[p.id] ?? !p.off, (v) => (on[p.id] = v)} />
    </Way>
  {/each}
  {#if type !== "oidc" && !settings.providers.some((p) => p.type === type)}
    <Way {label} for="provider-want-{type}">
      {#snippet mark()}<ProviderIcon {type} />{/snippet}
      {#if wanted[type]}<Button size="sm" aria-label="Set up {label}" onclick={() => start(type)}>Set up</Button>{/if}
      <Switch id="provider-want-{type}" bind:checked={() => !!wanted[type], (v) => (wanted[type] = v)} />
    </Way>
  {/if}
{/each}

{#if settings.providers.length >= 20}
  <p class="py-3 text-sm text-muted-foreground">Remove a provider to add another. Cap supports up to 20.</p>
{:else}
  <div class="flex min-h-13 items-center">
    <Button size="sm" variant="ghost" class="-ms-2 gap-3 px-2" onclick={() => start("oidc")}><Icon name="plus" size={16} />Add with OpenID Connect</Button>
  </div>
{/if}

<Dialog bind:open size="md" title={form.id ? form.name : `Add ${TYPES.find(([id]) => id === form.type)[1]}`}>
  <form id="provider-form" class="flex flex-col gap-4 pb-2" novalidate onsubmit={save}>
    {#if CONSOLES[form.type] && !form.id}
      <p class="text-sm text-pretty text-muted-foreground"><a class="text-foreground underline decoration-border underline-offset-4" href={CONSOLES[form.type]} target="_blank" rel="noopener">Create an OAuth app</a> with this callback URL.</p>
    {/if}
    {#if callback}
      <div class="flex flex-col gap-1.5"><span class="text-sm font-medium">Callback URL</span><CopyText value={callback} label="Copy callback URL" /></div>
    {/if}
    {#if form.type === "oidc"}
      <Field label="Name" for="provider-name"><Input id="provider-name" placeholder="Okta" bind:value={form.name} /></Field>
      <Field label="Issuer" for="provider-issuer"><Input id="provider-issuer" type="url" placeholder="https://id.example.com" bind:value={form.issuer} /></Field>
    {/if}
    <Field label="Client ID" for="provider-client"><Input id="provider-client" autocomplete="off" bind:value={form.clientId} /></Field>
    <Field label="Client secret" for="provider-secret"><PasswordInput id="provider-secret" autocomplete="off" placeholder={form.ready ? "Saved" : ""} bind:value={form.clientSecret} /></Field>
    {#if form.type === "oidc"}
      <div class="flex items-center justify-between gap-4">
        <label for="provider-trust" class="text-sm font-medium">Trust emails it doesn't mark as verified</label>
        <Switch id="provider-trust" bind:checked={form.trustEmails} />
      </div>
    {/if}
    <Field label="Let in everyone from" for="provider-domains" optional help={domains.length ? undefined : "Without a domain, only invited users can sign in."}>
      <TagInput id="provider-domains" placeholder="example.com" aria-label="Let in everyone from" separators={[",", " "]} normalize={domainOf} invalidMessage="Enter a domain like example.com." duplicateMessage="That domain is already on the list." bind:value={domains} />
    </Field>
    <Unfold open={domains.length > 0}><AccessEditor bind:access instance={false} /></Unfold>
    <Unfold open={!!error}><p class="text-sm text-pretty text-destructive" role="alert">{error}</p></Unfold>
  </form>
  {#snippet footer()}
    <Button onclick={() => (open = false)}>{form.id ? "Close" : "Cancel"}</Button>
    <Button type="submit" variant="primary" form="provider-form" progress="Saving provider" loading={busy}>Save</Button>
  {/snippet}
</Dialog>
