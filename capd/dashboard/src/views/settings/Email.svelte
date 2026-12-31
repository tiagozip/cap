<script>
import {
  Button,
  CopyText,
  Dialog,
  Field,
  Icon,
  Input,
  LoadError,
  Menu,
  MenuItem,
  Row,
  Select,
} from "../../components/cap/index.js";
import { PasswordInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { me } from "../../lib/me.svelte.js";
import { confirm, toast } from "../../lib/ui.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import { signIn } from "../../polish/instance-settings/sign-in.svelte.js";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let mail = $state(recall("/settings/email") ?? null);
let loadError = $state("");
let open = $state(false);
let testing = $state(false);
let service = $state("smtp");
let from = $state("");
let config = $state({});
let error = $state({});
let busy = $state(false);
let signingSecret = $state("");
let to = $state("");

const load = async () => {
  const r = await api("GET", "/settings/email");
  if (!r?.services) {
    loadError = r?.error || "Couldn't load email settings";
    return;
  }
  loadError = "";
  mail = remember("/settings/email", r);
  signIn.emailReady = r.ready;
  if (me.person) me.person.canChangeEmail = r.ready;
};
load();

let address = $state("");
let savedAddress = $state(null);
let addressError = $state("");
const loadAddress = async () => {
  const r = await api("GET", "/settings/sign-in");
  if (!r || r.error) return;
  savedAddress = r.url ?? "";
  address = savedAddress;
};
loadAddress();
const addressDirty = $derived(
  savedAddress !== null && address.trim() !== savedAddress,
);
const saveAddress = async () => {
  addressError = "";
  const r = await api("PUT", "/settings/sign-in", { url: address.trim() });
  if (!r?.success) {
    addressError = r?.error || "Couldn't save the dashboard address";
    return false;
  }
  savedAddress = r.url ?? "";
  address = savedAddress;
  signIn.emailReady = r.emailReady;
};
const discardAddress = () => {
  const kept = address;
  address = savedAddress;
  addressError = "";
  return () => (address = kept);
};

const chosen = $derived(mail?.services.find((s) => s.id === service));
const held = (key) => mail.service === service && mail.held.includes(key);

const setUp = () => {
  service = mail.service ?? "smtp";
  from = mail.from;
  config = { ...mail.config };
  error = {};
  signingSecret = "";
  open = true;
};

const save = async (e) => {
  e.preventDefault();
  error = {};
  busy = true;
  const r = await api("PUT", "/settings/email", {
    service,
    from,
    config: Object.fromEntries(
      chosen.fields.map((f) => [f.key, String(config[f.key] ?? "")]),
    ),
  });
  busy = false;
  if (!r?.success) {
    error = { [r?.field ?? "all"]: r?.error || "Couldn't save. Try again." };
    document.getElementById(`mail-${r?.field}`)?.focus();
    return;
  }
  await load();
  if (r.signingSecret) signingSecret = r.signingSecret;
  else open = false;
  toast("Email saved");
};

const test = async (e) => {
  e.preventDefault();
  error = {};
  busy = true;
  const r = await api("POST", "/settings/email/test", { to });
  busy = false;
  if (!r?.success) {
    error = { to: r?.error || "Couldn't send it. Try again." };
    return;
  }
  testing = false;
  toast(`Test email sent to ${to}`);
};

const remove = async () => {
  const ok = await confirm({
    title: "Turn off email?",
    message:
      "Email links and password resets stop working. You copy invite links yourself.",
    confirmText: "Turn off email",
    danger: true,
  });
  if (!ok) return;
  const r = await api("DELETE", "/settings/email");
  if (!r?.success) toast(r?.error || "Couldn't turn off email", "error");
  load();
};

const openTest = () => {
  to = me.person?.email ?? "";
  error = {};
  testing = true;
};
</script>

{#if loadError && !mail}
  <LoadError message={loadError} onretry={load} />
{:else}
  <Row label="Email" help={mail?.service && !mail.ready ? "Cap can't read the saved password any more. Set it up again." : undefined}>
    <div class="flex items-center gap-3">
      {#if mail?.service}
        <span class="min-w-0 truncate text-sm text-muted-foreground">{mail.services.find((s) => s.id === mail.service)?.name}, {mail.from}</span>
        <Menu width="w-44">
          {#snippet trigger(props)}
            <Button {...props} variant="ghost" size="sm" icon class="-me-1.5 shrink-0" aria-label="More for email"><Icon name="more" size={16} stroke={3} /></Button>
          {/snippet}
          <MenuItem icon="edit" onselect={setUp}>Change</MenuItem>
          {#if mail.ready}<MenuItem icon="send" onselect={openTest}>Send test email</MenuItem>{/if}
          <MenuItem icon="trash" danger onselect={remove}>Turn off email</MenuItem>
        </Menu>
      {:else}
        <Button class={mail ? "" : "invisible"} onclick={setUp}>Set up email</Button>
      {/if}
    </div>
  </Row>
{/if}

{#if savedAddress !== null}
  <div class="border-t border-border">
    <Row label="Dashboard address in links" for="dashboard-address">
      <Input id="dashboard-address" type="url" class="@2xl/row:max-w-80" placeholder={location.origin} bind:value={address} />
    </Row>
  </div>
  <SaveBar section="email" dirty={addressDirty} changes={addressDirty ? [{ key: "url", label: "Dashboard address in links", target: "dashboard-address", from: savedAddress || "Not set", to: address.trim() || "Not set" }] : []} error={addressError} onsave={saveAddress} ondiscard={discardAddress} draft={() => address} onrestore={(kept) => (address = kept)} />
{/if}

{#if mail}
<Dialog bind:open title={signingSecret ? "Check the signature" : "Email"} guard={!!signingSecret} description={signingSecret ? "Copy this secret now. Your webhook uses it to check that a request came from Cap." : undefined}>
  <Swap key={!!signingSecret}>
    {#if signingSecret}
      <CopyText value={signingSecret} label="Copy signing secret" secret />
    {:else}
      <form id="mail-form" class="flex flex-col gap-4 pb-2" novalidate onsubmit={save}>
        <Field label="Send with" for="mail-service">
          <Select id="mail-service" class="w-full" aria-label="Send with" options={mail.services.map((s) => [s.id, s.name])} bind:value={service} onchange={() => { config = {}; error = {}; }} />
        </Field>
        <Swap key={service}>
          <div class="flex flex-col gap-4">
            {#if service === "webhook"}<p class="text-sm text-pretty text-warning-ink">Whoever gets these requests can sign in as anyone here, because sign-in links are inside.</p>{/if}
            {#each chosen.fields as f (f.key)}
              <Field label={f.label} for="mail-{f.key}" optional={f.optional} error={error[f.key]}>
                {#if f.kind === "secret"}
                  <PasswordInput id="mail-{f.key}" autocomplete="off" placeholder={held(f.key) ? "Saved" : f.placeholder} bind:value={() => config[f.key] ?? "", (v) => (config[f.key] = v)} aria-invalid={error[f.key] ? "true" : undefined} />
                {:else}
                  <Input id="mail-{f.key}" autocomplete="off" placeholder={f.placeholder} bind:value={() => config[f.key] ?? "", (v) => (config[f.key] = v)} invalid={!!error[f.key]} />
                {/if}
              </Field>
            {/each}
          </div>
        </Swap>
        <Field label="From" for="mail-from" error={error.from}>
          <Input id="mail-from" autocomplete="off" placeholder="Cap <cap@example.com>" bind:value={from} invalid={!!error.from} />
        </Field>
        <Unfold open={!!(error.all || error.service)}><p class="text-sm text-destructive" role="alert">{error.all || error.service}</p></Unfold>
      </form>
    {/if}
  </Swap>
  {#snippet footer()}
    {#if signingSecret}
      <Button variant="primary" onclick={() => (open = false)}>Done</Button>
    {:else}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" variant="primary" form="mail-form" progress="Saving email settings" loading={busy}>Save</Button>
    {/if}
  {/snippet}
</Dialog>

<Dialog bind:open={testing} title="Send test email">
  <form id="mail-test" class="pb-2" novalidate onsubmit={test}>
    <Field label="Send it to" for="mail-to" error={error.to}>
      <Input id="mail-to" type="email" bind:value={to} invalid={!!error.to} />
    </Field>
  </form>
  {#snippet footer()}
    <Button onclick={() => (testing = false)}>Cancel</Button>
    <Button type="submit" variant="primary" form="mail-test" progress="Sending test email" loading={busy}>Send test email</Button>
  {/snippet}
</Dialog>
{/if}
