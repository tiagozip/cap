<script>
import { onMount, tick } from "svelte";
import Button from "../../components/cap/Button.svelte";
import Progress from "../../components/cap/Progress.svelte";
import ProviderIcon from "../../components/cap/ProviderIcon.svelte";
import { Input } from "../../components/ui/input/index.js";
import { PasswordInput } from "../../components/ui/password-input/index.js";
import { url } from "../../lib/api.js";
import {
  createPasskey,
  passkeyError,
  passkeysWork,
  usePasskey,
} from "../../lib/passkey.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let {
  switchMethod,
  keep,
  fail,
  storageBlocked,
  leaving,
  error = $bindable(),
  busy = $bindable(),
  typed = $bindable(),
} = $props();

const options = window.CAP_PAGE.signIn;
const passkeys = options.passkeys && passkeysWork();
const page = /\/(link|join)$/.exec(location.pathname)?.[1];
const token = page ? location.hash.slice(1) : "";

let step = $state(page ? "loading" : "sign-in");
let email = $state("");
let password = $state("");
let name = $state("");
let code = $state("");
let link = $state(null);
let waiting = $state("");
let caps = $state(false);
let emailField = $state(null);
let passwordField = $state(null);
let heading = $state(null);

$effect(() => {
  typed = email + password;
});

const capsCheck = (e) => {
  caps = e.getModifierState?.("CapsLock") ?? false;
};

const send = async (path, body) => {
  let res;
  try {
    res = await fetch(url(`auth/${path}`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  } catch {
    return {
      error: "Couldn't reach the server. Check your connection and try again.",
    };
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  return {
    status: res.status,
    error:
      data.error ??
      (res.status === 429
        ? "You've tried too many times. Wait a few seconds, then try again."
        : "The server isn't answering. Check that it's running, then try again."),
  };
};

const show = async (next) => {
  if (next !== "sign-in") password = "";
  step = next;
  error = "";
  busy = false;
  waiting = "";
  caps = false;
  await tick();
  (
    heading?.parentElement.querySelector("input:not([readonly])") ?? heading
  )?.focus();
};

const run = async (what, work, field) => {
  if (busy || leaving) return;
  error = "";
  busy = true;
  waiting = what;
  const data = await work().catch((e) => ({ error: passkeyError(e) }));
  if (!data?.success) waiting = "";
  if (!data) {
    busy = false;
    return;
  }
  if (data.error) return fail(data.error, field?.());
  if ((data.session_token || data.step) && !keep(data)) {
    waiting = "";
    return fail(storageBlocked);
  }
  return data;
};

const withPasskey = () =>
  run("passkey", async () => {
    const asked = await send("passkey/options");
    if (asked.error) return asked;
    return send("passkey", await usePasskey(asked));
  });

const needEmail = () => {
  if (/^\S+@\S+$/.test(email.trim())) return false;
  fail("Enter your email address.", emailField);
  return true;
};

const mailMe = async (reset) => {
  if (busy || needEmail()) return;
  const done = await run(
    "email",
    async () => ({
      ...(await send("email", { email, ...(reset && { reset }) })),
      email: email.trim(),
    }),
    () => emailField,
  );
  if (done && reset) show("sent");
};

const submit = (e) => {
  e.preventDefault();
  if (!options.password) return options.magicLinks && mailMe();
  if (busy || needEmail()) return;
  if (!password) return fail("Enter your password.", passwordField);
  run(
    "password",
    () => send("password", { email, password }),
    () => passwordField,
  );
};

const join = (e) => {
  e.preventDefault();
  if (busy) return;
  if (password.length < link.passwordMin)
    return fail(`Use at least ${link.passwordMin} characters.`, passwordField);
  run(
    "password",
    () => send("link", { token, name, password, ...(code && { code }) }),
    () => passwordField,
  );
};

const joinWithPasskey = () =>
  run("passkey", async () => {
    const fresh = await send("link/read", { token });
    if (fresh.error) return fresh;
    const passkey = await createPasskey(fresh.passkey);
    return send("link", { token, name, passkey, ...(code && { code }) });
  });

onMount(async () => {
  if (!page) return show("sign-in");
  if (location.search === "?signed-in") {
    const data = await send("link", { token, once: true });
    if ((data.session_token || data.step) && keep(data)) return;
    link = { error: data.error ?? storageBlocked };
    return show("expired");
  }
  link = token
    ? await send("link/read", { token })
    : { error: "This link is missing its last part. Copy the whole link." };
  if (link.name) name = link.name;
  show(link.error ? "expired" : link.kind === "magic" ? "magic" : "join");
});

const action = (method, progress = "Signing in") => ({
  progress,
  loading: waiting === method,
  complete: leaving && waiting === method,
  disabled: busy && waiting !== method,
});

const canType = options.password || options.magicLinks;
const adminKey = options.adminKey === "recovery";
const hasAlts = adminKey || passkeys || options.providers.length > 0;
const providerGrid =
  options.providers.length === 2 ? "grid-cols-2" : "grid-cols-1";
const joinProgress = $derived(
  link?.passwordMin
    ? Math.min(1, password.length / Math.max(1, link.passwordMin))
    : 0,
);
const joinReady = $derived(
  link?.passwordMin ? password.length >= link.passwordMin : false,
);
</script>

{#snippet title(text)}
  <h1 bind:this={heading} tabindex="-1" class="text-center text-xl font-semibold tracking-tight text-balance text-foreground outline-none">{text}</h1>
{/snippet}

{#snippet problem()}
  <Unfold open={!!error}>
    <p id="sign-in-error" class="rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-pretty text-destructive" role="alert">{error}</p>
  </Unfold>
{/snippet}

{#snippet divider()}
  <div class="flex items-center gap-3 py-0.5" aria-hidden="true">
    <span class="h-px flex-1 bg-border"></span>
    <span class="text-xs font-medium text-muted-foreground">or</span>
    <span class="h-px flex-1 bg-border"></span>
  </div>
{/snippet}

{#snippet emailInput(props = {})}
  <div bind:this={emailField}>
    <label for="email" class="block pb-1.5 text-sm font-medium text-foreground">Email</label>
    <Input
      id="email"
      name="email"
      type="email"
      autocomplete="username webauthn"
      autocapitalize="off"
      spellcheck="false"
      class="h-10"
      bind:value={email}
      oninput={() => (error = "")}
      aria-invalid={error ? "true" : undefined}
      aria-describedby={error ? "sign-in-error" : undefined}
      {...props}
    />
  </div>
{/snippet}

{#snippet passwordInput(autocomplete, label)}
  <div bind:this={passwordField} role="presentation" onkeydown={capsCheck} onkeyup={capsCheck} onfocusout={() => (caps = false)}>
    <div class="flex items-baseline justify-between pb-1.5">
      <label for="password" class="text-sm font-medium text-foreground">{label}</label>
      {#if options.resets && step === "sign-in"}
        <button
          type="button"
          class="cursor-pointer rounded-sm text-xs font-medium text-muted-foreground underline-offset-4 outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground [@media(hover:hover)]:hover:underline"
          disabled={busy}
          onclick={() => show("reset")}
        >
          Forgot password?
        </button>
      {/if}
    </div>
    <PasswordInput
      id="password"
      name="password"
      {autocomplete}
      class="h-10"
      bind:value={password}
      oninput={() => (error = "")}
      aria-invalid={error ? "true" : undefined}
      aria-describedby={error ? "sign-in-error" : undefined}
    />
    <Unfold open={caps && !error}>
      <p class="flex items-center gap-1.5 pt-1.5 text-xs text-muted-foreground" aria-live="polite">
        <svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3.5L4 11.5H8.5V16H15.5V11.5H20Z" /><path d="M8.5 20H15.5" /></svg>
        Caps Lock is on
      </p>
    </Unfold>
  </div>
{/snippet}

{#if step === "loading"}
  <div class="flex flex-col items-center gap-3 py-8 text-brand" role="status">
    <Progress />
    <span class="sr-only">{location.search === "?signed-in" ? "Signing in" : "Opening your link"}</span>
  </div>
{:else if step === "expired"}
  <div class="flex flex-col gap-4">
    {@render title("This link doesn't work")}
    <p class="text-center text-sm text-pretty text-muted-foreground">{link.error}</p>
    <Button href={url("")} variant="primary" class="h-10 w-full">Go to sign in</Button>
  </div>
{:else if step === "magic"}
  <div class="flex flex-col gap-4">
    {@render title("Sign in to Cap")}
    <p class="text-center text-sm text-muted-foreground [overflow-wrap:anywhere]">{link.email}</p>
    {@render problem()}
    <Button variant="primary" class="h-10 w-full" {...action("link")} onclick={() => run("link", () => send("link", { token }))}>Sign in</Button>
  </div>
{:else if step === "join"}
  <form class="flex flex-col gap-4" novalidate onsubmit={join}>
    {@render title(link.kind === "reset" ? "Set a new password" : "Join this dashboard")}
    {#if link.closed}
      <p class="text-center text-sm text-pretty text-muted-foreground">Nobody can sign in with an account here yet. Ask whoever sent you this link to turn on a way to sign in, then open this link again.</p>
      <Button variant="primary" class="h-10 w-full" onclick={() => location.reload()}>Try again</Button>
    {:else if !link.password && !(link.passkeys && passkeysWork())}
      <p class="text-center text-sm text-pretty text-muted-foreground">{link.passkeys ? "Open this link in a browser that supports passkeys over HTTPS." : "This dashboard uses another sign-in method. Sign in with the email below."}</p>
      <p class="text-center text-sm break-all">{link.email}</p>
      <Button href={url("")} variant="primary" class="h-10 w-full">Go to sign in</Button>
    {:else}
      {#if link.kind === "invite"}
        <div>
          <label for="name" class="block pb-1.5 text-sm font-medium text-foreground">Your name</label>
          <Input id="name" name="name" autocomplete="name" maxlength="80" class="h-10" bind:value={name} />
        </div>
      {/if}
      {#if link.password}
        <div>
          <label for="email" class="block pb-1.5 text-sm font-medium text-foreground">Email</label>
          <Input id="email" name="email" autocomplete="username" readonly class="h-10 text-muted-foreground" value={link.email} />
        </div>
        <div class="flex flex-col gap-2">
          {@render passwordInput("new-password", "New password")}
          {#if password.length > 0}
            <div class="flex items-center gap-2.5">
              <div class="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                <div
                  class="h-full rounded-full transition-[width,background-color] duration-200 ease-out {joinReady ? 'bg-success' : 'bg-warning'}"
                  style:width="{Math.round(joinProgress * 100)}%"
                ></div>
              </div>
              <span class="text-xs tabular-nums {joinReady ? 'text-success' : 'text-muted-foreground'}">
                {password.length}/{link.passwordMin}
              </span>
            </div>
          {/if}
          <p class="text-xs text-muted-foreground">Use at least {link.passwordMin} characters.</p>
        </div>
      {:else}
        <p class="text-center text-sm text-muted-foreground [overflow-wrap:anywhere]">{link.email}</p>
      {/if}
      {#if link.code}
        <div>
          <label for="code" class="block pb-1.5 text-sm font-medium text-foreground">Two-factor or recovery code</label>
          <Input id="code" name="code" autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="40" class="h-10" bind:value={code} oninput={() => (error = "")} />
        </div>
      {/if}
      {@render problem()}
      <div class="flex flex-col gap-2">
        {#if link.password}
          <Button type="submit" variant="primary" class="h-10 w-full" {...action("password")}>{link.kind === "reset" ? "Save and sign in" : "Join"}</Button>
        {/if}
        {#if link.passkeys && passkeysWork()}
          <Button type="button" variant={link.password ? "secondary" : "primary"} class="h-10 w-full" {...action("passkey", "Waiting for your passkey")} onclick={joinWithPasskey}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3" /></svg>
            {link.password ? "Use a passkey instead" : "Set up a passkey"}
          </Button>
        {/if}
      </div>
    {/if}
  </form>
{:else if step === "sent"}
  <div class="flex flex-col gap-4">
    {@render title("Check your email")}
    <p class="text-center text-sm text-pretty text-muted-foreground">
      If someone here uses <span class="font-medium text-foreground [overflow-wrap:anywhere]">{email.trim()}</span>, we sent a link to set a new password.
    </p>
    <Button class="h-10 w-full" onclick={() => show("sign-in")}>Back to sign in</Button>
  </div>
{:else if step === "reset"}
  <form class="flex flex-col gap-4" novalidate onsubmit={(e) => { e.preventDefault(); mailMe(true); }}>
    {@render title("Set a new password")}
    {@render emailInput()}
    {@render problem()}
    <div class="flex flex-col gap-2">
      <Button type="submit" variant="primary" class="h-10 w-full" {...action("email", "Sending email")}>Email me a link</Button>
      <Button type="button" variant="ghost" class="h-10 w-full" disabled={busy} onclick={() => show("sign-in")}>Back to sign in</Button>
    </div>
  </form>
{:else}
  <form class="flex flex-col gap-4" novalidate onsubmit={submit}>
    {@render title("Sign in to Cap")}
    {#if !canType && !hasAlts}
      <p class="text-center text-sm text-pretty text-muted-foreground">{options.passkeys ? "Open this dashboard over HTTPS in a browser that supports passkeys." : "Ask an instance admin to turn on a sign-in method."}</p>
    {/if}

    {#if canType}
      <div class="flex flex-col gap-3.5">
        {@render emailInput()}
        {#if options.password}{@render passwordInput("current-password", "Password")}{/if}
      </div>
    {/if}

    {@render problem()}

    {#if canType}
      <div class="flex flex-col gap-2">
        {#if options.password}
          <Button type="submit" variant="primary" class="h-10 w-full" {...action("password")}>Sign in</Button>
          {#if options.magicLinks}
            <Button type="button" variant="ghost" class="h-9 w-full text-muted-foreground [@media(hover:hover)]:hover:text-foreground" {...action("email", "Sending email")} onclick={() => mailMe()}>
              Email me a code instead
            </Button>
          {/if}
        {:else if options.magicLinks}
          <Button type="submit" variant="primary" class="h-10 w-full" {...action("email", "Sending email")}>Email me a code</Button>
        {/if}
      </div>
    {/if}

    {#if hasAlts}
      {#if canType}
        {@render divider()}
      {/if}
      <div class="flex flex-col gap-2">
        {#if options.providers.length}
          <div class="grid gap-2 {providerGrid}">
            {#each options.providers as p (p.id)}
              <Button
                href={url(`auth/provider/${p.id}`)}
                class="h-10 w-full justify-center"
                title={`Sign in with ${p.name}`}
              >
                <ProviderIcon type={p.type} />
                <span class="truncate">{options.providers.length === 2 ? p.name : `Sign in with ${p.name}`}</span>
              </Button>
            {/each}
          </div>
        {/if}
        {#if passkeys}
          <Button type="button" class="h-10 w-full" {...action("passkey", "Waiting for your passkey")} onclick={withPasskey}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l3 3" /></svg>
            <span>Sign in with a passkey</span>
          </Button>
        {/if}
        {#if adminKey}
          <Button class="h-10 w-full" disabled={busy || leaving} onclick={switchMethod}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3 8 8 11 5-3 8-6 8-11V5Z"/><circle cx="12" cy="10" r="1.5"/><path d="M12 12v2"/></svg>
            <span>Log in with admin key</span>
          </Button>
        {/if}
      </div>
    {/if}
  </form>
{/if}