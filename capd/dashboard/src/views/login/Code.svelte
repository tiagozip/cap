<script>
import { onMount, tick } from "svelte";
import Button from "../../components/cap/Button.svelte";
import { Input } from "../../components/ui/input/index.js";
import { url } from "../../lib/api.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let {
  token,
  email,
  ways = ["app"],
  keep,
  back,
  leaving,
  storageBlocked,
} = $props();

let code = $state("");
let recovery = $state(false);
let sentTo = $state("");
let sending = $state(false);
const byMail = $derived(!!sentTo || !ways.includes("app"));
let error = $state("");
let busy = $state(false);
let input = $state(null);

$effect(() => input?.focus());

const mail = async () => {
  if (sending) return;
  sending = true;
  error = "";
  const data = await fetch(url("auth/code/email"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  })
    .then((r) => r.json())
    .catch(() => null);
  sending = false;
  if (data?.success) {
    sentTo = data.email;
    recovery = false;
  } else error = data?.error ?? "Couldn't send the code. Try again.";
  input?.focus();
};

onMount(() => {
  if (!email && !ways.includes("app")) mail();
});

const fail = (message) => {
  busy = false;
  error = message;
  input?.focus();
  input?.select();
};

const submit = async (e) => {
  e?.preventDefault();
  if (busy || leaving) return;
  if (!code.trim())
    return fail(recovery ? "Enter a recovery code." : "Enter the code.");
  error = "";
  busy = true;
  let data;
  try {
    const res = await fetch(url(email ? "auth/email/code" : "auth/code"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, code }),
    });
    data = await res.json();
  } catch {
    return fail(
      "Couldn't reach the server. Check your connection and try again.",
    );
  }
  if (!data.success)
    return fail(data.error ?? "Couldn't sign you in. Try again.");
  if (!keep(data)) fail(storageBlocked);
};

const leave = () => {
  if (/\/(link|join)$/.test(location.pathname)) location.replace(url(""));
  else back();
};

const typed = () => {
  error = "";
  if (!recovery && /^\d{6}$/.test(code.replace(/\s/g, ""))) submit();
};

const other = async () => {
  recovery = !recovery;
  code = error = "";
  await tick();
  input?.focus();
};
</script>

<form class="flex flex-col gap-4" novalidate onsubmit={submit}>
  <h1 class="text-center text-xl font-semibold tracking-tight text-balance">{email ? "Check your email" : recovery ? "Use a recovery code" : "Enter your two-factor code"}</h1>
  {#if email}
    <p class="text-center text-sm text-pretty text-muted-foreground">
      If someone here uses <span class="font-medium text-foreground [overflow-wrap:anywhere]">{email}</span>, we sent a code and a sign-in link.
    </p>
  {:else if byMail && !recovery}
    <p class="text-center text-sm text-pretty text-muted-foreground" role="status">{#if sentTo}We sent a code to <span class="font-medium text-foreground [overflow-wrap:anywhere]">{sentTo}</span>.{:else if sending}Sending you a code{/if}</p>
  {/if}
  <div>
    <label for="code" class="block pb-1.5 text-sm font-medium">{email || (byMail && !recovery) ? "Code from the email" : recovery ? "Recovery code" : "Code from your authenticator app"}</label>
    {#key recovery}
      <Input
        id="code"
        name="code"
        inputmode={recovery ? "text" : "numeric"}
        autocomplete={recovery ? "off" : "one-time-code"}
        autocapitalize="off"
        spellcheck="false"
        maxlength="40"
        class="h-10 tabular-nums"
        bind:ref={input}
        bind:value={code}
        oninput={typed}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? "code-error" : undefined}
      />
    {/key}
    <Unfold open={!!error}>
      <p id="code-error" class="pt-1.5 text-sm text-pretty text-destructive" role="alert">{error}</p>
    </Unfold>
  </div>
  <div class="flex flex-col gap-2">
    <Button type="submit" variant="primary" class="h-10 w-full" progress="Signing in" loading={busy} complete={leaving}>Sign in</Button>
    {#if !email}
      {#if ways.includes("email") && !recovery}
        <Button type="button" variant="ghost" class="h-10 w-full" disabled={busy || leaving} loading={sending} progress="Sending" onclick={mail}>{sentTo ? "Send another code" : "Email me a code"}</Button>
      {/if}
      <Button type="button" variant="ghost" class="h-10 w-full" disabled={busy || leaving} onclick={other}>{recovery ? "Use a two-factor code" : "Use a recovery code"}</Button>
    {/if}
    <Button type="button" variant="ghost" class="h-10 w-full" disabled={busy || leaving} onclick={leave}>Back to sign in</Button>
  </div>
</form>
