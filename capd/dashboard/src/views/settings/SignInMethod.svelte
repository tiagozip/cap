<script>
import {
  Button,
  CopyText,
  Dialog,
  Field,
  Icon,
  Input,
  LoadError,
  Row,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { me } from "../../lib/me.svelte.js";
import { toast } from "../../lib/ui.svelte.js";
import { onOff } from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import { signIn } from "../../polish/instance-settings/sign-in.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import Providers from "./Providers.svelte";
import TwoFactor from "./TwoFactor.svelte";
import Way from "./Way.svelte";

const PROXY = {
  off: "Off",
  allow: "On",
  guard: "Before the login page",
  require: "Only the proxy",
};

let loaded = $state(null);
let loadError = $state("");
let mode = $state("off");
let users = $state(null);
let form = $state(null);
let header = $state("X-Cap-Proxy-Secret");
let emailHeader = $state("");
let secret = $state("");
let error = $state("");
let rotating = $state(false);
let confirming = $state(false);
let keyHelp = $state(false);
let confirmTimer;
let wantsEmail = $state(false);

$effect(() => {
  if (!signIn.emailReady || !wantsEmail) return;
  wantsEmail = false;
  form.magicLinks = true;
});

const load = async () => {
  const res = await api("GET", "/settings/proxy-auth");
  if (!res || res.error || !Object.hasOwn(PROXY, res.mode)) {
    loadError = res?.error || "Couldn't load proxy sign-in settings";
    return;
  }
  const next = await api("GET", "/settings/sign-in");
  if (!next || next.error || !Array.isArray(next.providers)) {
    loadError = next?.error || "Couldn't load sign-in settings";
    return;
  }
  loadError = "";
  showUsers(remember("/settings/sign-in", next));
  show(remember("/settings/proxy-auth", res));
};
const FIELDS = [
  "password",
  "passkeys",
  "magicLinks",
  "adminKey",
  "requireTwoFactor",
  "sessionDays",
];
const STAYS = [
  [1, "1 day"],
  [7, "7 days"],
  [30, "30 days"],
  [90, "90 days"],
  [365, "1 year"],
];
const stayText = (days) =>
  STAYS.find(([n]) => n === days)?.[1] ?? `${days} days`;
const stays = $derived(
  STAYS.some(([n]) => n === users?.sessionDays)
    ? STAYS
    : [[users?.sessionDays, stayText(users?.sessionDays)], ...STAYS],
);
const pick = (from) => ({
  ...Object.fromEntries(FIELDS.map((k) => [k, from[k]])),
  on: Object.fromEntries(from.providers.map((p) => [p.id, !p.off])),
});
const flipped = $derived(
  users?.providers.filter((p) => (form.on[p.id] ?? !p.off) === !!p.off) ?? [],
);
const usersDirty = $derived(
  !!users && (flipped.length > 0 || FIELDS.some((k) => form[k] !== users[k])),
);
const showUsers = (next) => {
  const keep = usersDirty;
  users = next;
  signIn.emailReady = next.emailReady;
  if (!keep) form = pick(next);
};
const show = (res) => {
  const keep = proxyDirty;
  loaded = res;
  if (keep) return;
  mode = res.mode;
  header = res.header;
  emailHeader = res.emailHeader ?? "";
};

const cleanHeader = $derived(header.trim() || "X-Cap-Proxy-Secret");
const proxyDirty = $derived(
  !!loaded &&
    (mode !== loaded.mode ||
      cleanHeader !== loaded.header ||
      emailHeader.trim() !== (loaded.emailHeader ?? "")),
);
const dirty = $derived(proxyDirty || usersDirty);
const hasUserMethods = $derived(
  !!form &&
    (form.password ||
      form.passkeys ||
      form.magicLinks ||
      (users?.providers.some((p) => form.on[p.id] !== false) ?? false)),
);

if (recall("/settings/sign-in") && recall("/settings/proxy-auth")) {
  showUsers(recall("/settings/sign-in"));
  show(recall("/settings/proxy-auth"));
}
load();

const LABELS = {
  password: "Password",
  passkeys: "Passkey",
  magicLinks: "Email link or code",
  adminKey: "Admin key",
  requireTwoFactor: "Require two-factor codes",
  sessionDays: "Stay signed in for",
};
const shownValue = (key, value) =>
  key === "sessionDays"
    ? stayText(value)
    : onOff(key === "adminKey" ? value !== "off" : value);
const lastKey = $derived(
  form?.adminKey !== "off" && (!me.person || !hasUserMethods),
);

const proxyWorks = $derived(
  mode === "allow" && loaded?.mode === "allow" && loaded.requestPasses,
);

const providersSaved = (r) => {
  users = r;
  form.on = {
    ...Object.fromEntries(r.providers.map((p) => [p.id, !p.off])),
    ...form.on,
  };
};

const changes = $derived(
  loaded
    ? [
        mode !== loaded.mode && {
          key: "mode",
          label: "Sign-in proxy",
          target: "proxy-mode",
          from: PROXY[loaded.mode],
          to: PROXY[mode],
        },
        emailHeader.trim() !== (loaded.emailHeader ?? "") && {
          key: "emailHeader",
          label: "Email header",
          target: "proxy-email-header",
          from: loaded.emailHeader || "Not set",
          to: emailHeader.trim() || "Not set",
        },
        cleanHeader !== loaded.header && {
          key: "header",
          label: "Secret header",
          target: "proxy-header",
          from: loaded.header,
          to: cleanHeader,
        },
        ...FIELDS.filter((k) => form[k] !== users[k]).map((k) => ({
          key: k,
          label: LABELS[k],
          target: `sign-in-${k}`,
          from: shownValue(k, users[k]),
          to: shownValue(k, form[k]),
        })),
        ...flipped.map((p) => ({
          key: p.id,
          label: p.name,
          target: `provider-on-${p.id}`,
          from: onOff(!p.off),
          to: onOff(p.off),
        })),
      ].filter(Boolean)
    : [],
);

const draft = () => [mode, header, form, emailHeader];
const restore = (kept) => {
  [mode, header, form, emailHeader] = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  mode = loaded.mode;
  header = loaded.header;
  emailHeader = loaded.emailHeader ?? "";
  form = pick(users);
  return () => restore(kept);
};

const save = async () => {
  error = "";
  if (usersDirty) {
    const res = await api("PUT", "/settings/sign-in", {
      ...Object.fromEntries(
        FIELDS.filter((k) => form[k] !== users[k]).map((k) => [k, form[k]]),
      ),
      ...(flipped.length && {
        providers: users.providers.map(({ ready, off, ...p }) => ({
          ...p,
          off: form.on[p.id] === false,
        })),
      }),
    });
    if (!res?.success) {
      error = res?.error || "Couldn't save sign-in settings";
      return false;
    }
    users = res;
    form = pick(res);
  }
  if (proxyDirty) {
    const res = await api("PUT", "/settings/proxy-auth", {
      mode,
      header: cleanHeader,
      emailHeader: emailHeader.trim(),
    });
    if (!res?.success) {
      error = res?.error || "Couldn't save proxy sign-in";
      return false;
    }
  }
  await load();
  if (loadError) {
    error = loadError;
    return false;
  }
};

const rotate = async () => {
  if (loaded?.hasSecret && !confirming) {
    confirming = true;
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(() => {
      confirming = false;
    }, 5000);
    return;
  }
  clearTimeout(confirmTimer);
  confirming = false;
  rotating = true;
  const res = await api("POST", "/settings/proxy-auth/secret");
  rotating = false;
  if (!res?.success) {
    toast(res?.error || "Couldn't generate a secret", "error");
    return;
  }
  secret = res.secret;
  await load();
};
</script>

{#snippet proxy()}
  <Row label="Secret header" for="proxy-header">
    <Input id="proxy-header" mono class="@2xl/row:max-w-80" placeholder="X-Cap-Proxy-Secret" bind:value={header} />
  </Row>
  <Unfold open={mode !== "guard"}>
    <Row label="Email header" for="proxy-email-header">
      <Input id="proxy-email-header" mono class="@2xl/row:max-w-80" placeholder="Remote-Email" bind:value={emailHeader} />
    </Row>
  </Unfold>
  <Row label="Secret">
    <div class="flex flex-wrap items-center @2xl/row:flex-row-reverse gap-x-3 gap-y-2">
      <Button
        class="min-w-32"
        variant={confirming ? "danger" : "secondary"}
        loading={rotating}
        onclick={rotate}
        onblur={() => (confirming = false)}
        onkeydown={(e) => {
          if (e.key !== "Escape" || !confirming) return;
          e.preventDefault();
          confirming = false;
        }}
      >
        {confirming ? "Replace now" : loaded?.hasSecret ? "Replace secret" : "Generate secret"}
      </Button>
      {#if confirming}
        <span class="text-sm text-pretty text-destructive" role="status">The old secret stops working right away.</span>
      {:else if loaded?.hasSecret}
        <span class="text-sm text-muted-foreground" role="status">
          {loaded.requestPasses ? "This page came through your proxy." : "This page didn't come with the header."}
        </span>
      {/if}
    </div>
    {#snippet below()}
      <div class="w-full @2xl/row:max-w-sm">
      <Unfold open={!!secret}>
        <Swap key={secret}>
          <div class="flex flex-col gap-4">
            <Field label="New secret" for="proxy-secret" help="Copy it now. Cap only keeps a hash, so you can't see it again.">
              <CopyText value={secret} label="Copy secret" secret />
            </Field>
            <div class="flex flex-col gap-1.5">
              <p class="text-sm font-medium">Caddy example</p>
              <CopyText value={`header_up ${cleanHeader} ${secret}`} label="Copy Caddy line" secret />
            </div>
          </div>
        </Swap>
      </Unfold>
      </div>
    {/snippet}
  </Row>
{/snippet}

<Ready form class="flex flex-col gap-6" loading={!loaded && !loadError} error={loaded ? "" : loadError}>
{#snippet errorMessage()}
  <Block><LoadError what="sign-in settings" message={loadError} onretry={load} /></Block>
{/snippet}
{#if form}
  <Block title="Ways to sign in">
    <Way icon="lock" label="Password" for="sign-in-password">
      <Switch id="sign-in-password" bind:checked={form.password} />
    </Way>
    <Way icon="fingerprint" label="Passkey" for="sign-in-passkeys">
      <Switch id="sign-in-passkeys" bind:checked={form.passkeys} />
    </Way>
    <Way icon="mail" label="Email link or code" for="sign-in-magicLinks">
      {#if !signIn.emailReady && form.magicLinks}
        <Button size="sm" variant="ghost" class="text-destructive" onclick={() => signIn.setUpEmail?.()}>Set up email again</Button>
      {:else if !signIn.emailReady && wantsEmail}
        <Button size="sm" aria-label="Set up email" disabled={!signIn.setUpEmail} onclick={() => signIn.setUpEmail?.()}>Set up</Button>
      {/if}
      <Switch
        id="sign-in-magicLinks"
        bind:checked={() => form.magicLinks || wantsEmail, (on) => {
          form.magicLinks = on && signIn.emailReady;
          wantsEmail = on && !signIn.emailReady;
        }}
      />
    </Way>
    <Providers settings={users} on={form.on} onsaved={providersSaved} />
    <Way icon="server" label="Sign-in proxy" for="proxy-mode">
      <Switch id="proxy-mode" bind:checked={() => mode !== "off", (on) => (mode = on ? "allow" : "off")} />
      {#snippet below()}
        <Unfold open={mode !== "off"}>
          <div class="mb-3 ms-7 flex flex-col">
            {@render proxy()}
            <Row label="Still ask people to sign in" for="proxy-guard" help="The proxy only guards the login page, and requests that skip it are blocked.">
              <Switch id="proxy-guard" bind:checked={() => mode === "guard", (on) => (mode = on ? "guard" : "allow")} />
            </Row>
          </div>
        </Unfold>
      {/snippet}
    </Way>
    <Way icon="key" label="Admin key" for="sign-in-adminKey">
      <Button size="sm" variant="ghost" onclick={() => (keyHelp = true)}>Rotate</Button>
      <Switch
        id="sign-in-adminKey"
        disabled={lastKey && mode !== "require" && !proxyWorks}
        bind:checked={() => form.adminKey !== "off" && mode !== "require", (on) => {
          if (mode === "require" && on) mode = "allow";
          form.adminKey = on ? "recovery" : "off";
        }}
      />
      {#snippet below()}
        <Unfold open={mode === "require"}>
          <p class="ms-7 pb-4 text-sm text-pretty text-muted-foreground">Every dashboard request has to come through your proxy. API keys keep working.</p>
        </Unfold>
        {#if !me.person}<TwoFactor />{/if}
      {/snippet}
    </Way>
  </Block>

  <Block title="Security">
    <Way icon="passcode" label="Require two-factor codes" for="sign-in-requireTwoFactor">
      <Switch id="sign-in-requireTwoFactor" bind:checked={form.requireTwoFactor} />
    </Way>
    <Way icon="clock" label="Stay signed in for" for="sign-in-sessionDays">
      <Select id="sign-in-sessionDays" size="sm" options={stays} bind:value={form.sessionDays} />
    </Way>
  </Block>
{/if}
  <SaveBar section="method" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
</Ready>

<Dialog
  bind:open={keyHelp}
  title="Change the admin key"
  description="The admin key comes from your server's ADMIN_KEY environment variable and also encrypts stored secrets."
>
  <div class="flex flex-col gap-3 pb-2 text-sm text-muted-foreground">
    <p class="text-pretty">Set ADMIN_KEY to the new key and <span class="font-medium text-foreground">ADMIN_KEY_PREVIOUS</span> to the old one. Restart Cap and check the logs. Remove ADMIN_KEY_PREVIOUS once Cap has re-encrypted your saved secrets.</p>
    <CopyText value="openssl rand -hex 24" label="Copy key generator command" />
  </div>
  {#snippet footer()}
    <Button variant="primary" onclick={() => (keyHelp = false)}>Done</Button>
  {/snippet}
</Dialog>