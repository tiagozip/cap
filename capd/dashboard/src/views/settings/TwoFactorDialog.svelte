<script>
import {
  Button,
  CopyButton,
  CopyText,
  Dialog,
  Field,
  Input,
} from "../../components/cap/index.js";
import { PasswordInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import { loadMe, me } from "../../lib/me.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let { waiting = $bindable(""), onfinished } = $props();

let open = $state(false);
let task = $state("setup");
let setup = $state(null);
let shape = $state(null);
let codes = $state(null);
let proof = $state(false);
let current = $state("");
let code = $state("");
let error = $state("");
let busy = $state(false);
let run = 0;

let sent = $state("");
let sending = $state(false);

const draw = async (uri) => {
  const { encode } = await import("uqr");
  const { data, size } = encode(uri, { border: 0 });
  return {
    size,
    path: data
      .flatMap((row, y) =>
        row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : "")),
      )
      .join(""),
  };
};

const BEGIN = {
  setup: "/me/two-factor/setup",
  email: "/me/two-factor/email",
};

const begin = async () => {
  const mine = ++run;
  error = "";
  busy = true;
  const r = await api("POST", BEGIN[task], { ...(current && { current }) });
  if (mine !== run) return;
  if (!r?.success) {
    busy = false;
    if (r?.code === "PASSWORD_NEEDED" && !proof) proof = true;
    else error = r?.error || "Couldn't start. Try again.";
    return;
  }
  if (task === "setup") {
    const drawn = await draw(r.uri);
    if (mine !== run) return;
    shape = drawn;
  }
  sent = r.email ?? "";
  setup = r;
  busy = false;
};

const mail = async () => {
  if (sending) return;
  sending = true;
  error = "";
  const r = await api("POST", "/me/two-factor/code");
  sending = false;
  if (r?.success) sent = r.email;
  else error = r?.error || "Couldn't send the code. Try again.";
  document.getElementById("two-factor-code")?.focus();
};

export const start = async (next) => {
  task = next;
  setup = shape = codes = null;
  proof = sending = false;
  current = code = error = sent = "";
  busy = false;
  const work = BEGIN[next]
    ? begin
    : me.twoFactor?.app || !me.twoFactor?.email
      ? null
      : mail;
  if (work) {
    const slow = setTimeout(() => (waiting = next), 200);
    await work().catch(() => {
      busy = false;
      error = "Couldn't start. Try again.";
    });
    clearTimeout(slow);
    waiting = "";
  }
  open = true;
};

$effect(() => {
  if (open) return () => run++;
});

$effect(() => {
  if (open && codes) return () => onfinished?.();
});

const focusField = (e) => {
  const field = document.querySelector(
    "#two-factor-form input:not([readonly])",
  );
  if (!field) return;
  e.preventDefault();
  field.focus({ preventScroll: true });
};

const PATHS = {
  setup: "/me/two-factor",
  email: "/me/two-factor/email",
  codes: "/me/two-factor/codes",
  off: "/me/two-factor/off",
  "email-off": "/me/two-factor/off",
};

const submit = async (e) => {
  e.preventDefault();
  if (busy) return;
  if (BEGIN[task] && !setup) return begin();
  if (!code.trim()) {
    error = "Enter the code.";
    document.getElementById("two-factor-code")?.focus();
    return;
  }
  error = "";
  busy = true;
  const r = await api("POST", PATHS[task], {
    code,
    ...(task === "email-off" && { email: true }),
  });
  busy = false;
  if (!r?.success) {
    error = r?.error || "Couldn't check the code. Try again.";
    document.getElementById("two-factor-code")?.select();
    return;
  }
  if (r.codes) codes = r.codes;
  else open = false;
  loadMe();
};

const download = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([`${codes.join("\n")}\n`], { type: "text/plain" }),
  );
  link.download = "cap-recovery-codes.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

const title = $derived(
  codes
    ? "Save your recovery codes"
    : {
        setup: "Set up an authenticator app",
        email: "Turn on two-factor codes by email",
        codes: "Make new recovery codes",
        off: "Turn off the authenticator app",
        "email-off": "Turn off two-factor codes by email",
      }[task],
);
const started = $derived(!BEGIN[task] || !!setup);
const both = $derived(me.twoFactor?.app && me.twoFactor?.email);
const from = $derived(
  task === "setup"
    ? "Code from your app"
    : task === "email"
      ? "Code from the email"
      : sent
        ? "Code from the email, or a recovery code"
        : "Code from your app, or a recovery code",
);
const description = $derived(
  codes
    ? "Each one signs you in once if you can't get a two-factor code. Cap won't show them again."
    : task === "codes"
      ? "Your old recovery codes stop working."
      : undefined,
);
</script>

<Dialog bind:open step={codes ? 2 : started ? 1 : 0} {title} {description} onOpenAutoFocus={focusField} guard={!!codes}>
  {#if codes}
    <div class="relative rounded-lg bg-muted p-4">
      <ul class="grid grid-cols-2 gap-x-4 gap-y-2 pe-8 font-mono text-sm max-sm:grid-cols-1" aria-label="Recovery codes">
        {#each codes as c (c)}<li>{c}</li>{/each}
      </ul>
      <CopyButton text={codes.join("\n")} label="Copy recovery codes" class="absolute end-2 top-2" />
    </div>
  {:else}
    <form id="two-factor-form" class="flex flex-col gap-4 pb-2" novalidate onsubmit={submit}>
      {#if shape}
        <div class="flex flex-col items-center gap-4">
          <svg class="qr" viewBox="0 0 {shape.size} {shape.size}" shape-rendering="crispEdges" role="img" aria-label="QR code for your authenticator app"><path d={shape.path} /></svg>
        </div>
        <Field label="Setup key, if you can't scan the code">
          <CopyText value={setup.secret} label="Copy setup key" secret />
        </Field>
      {:else if proof}
        <Field label={me.person ? "Current password" : "Admin key"} for="two-factor-current">
          <PasswordInput id="two-factor-current" autocomplete="current-password" bind:value={current} oninput={() => (error = "")} />
        </Field>
      {/if}
      {#if started}
        <Field label={from} for="two-factor-code" help={sent ? `We sent it to ${sent}.` : undefined}>
          <Input id="two-factor-code" inputmode={setup ? "numeric" : "text"} autocomplete="one-time-code" autocapitalize="off" spellcheck="false" maxlength="40" class="tabular-nums" bind:value={code} invalid={!!error} oninput={() => (error = "")} />
        </Field>
        {#if sent || both}
          <Button type="button" variant="ghost" size="sm" class="-ms-2.5 self-start text-muted-foreground" loading={sending} progress="Sending" onclick={task === "email" ? begin : mail}>{sent ? "Send another code" : "Email me a code"}</Button>
        {/if}
      {/if}
      <Unfold open={!!error}><p class="text-sm text-pretty text-destructive" role="alert">{error}</p></Unfold>
    </form>
  {/if}
  {#snippet footer()}
    {#if codes}
      <Button onclick={download}>Download</Button>
      <Button variant="primary" onclick={() => (open = false)}>Done</Button>
    {:else}
      <Button onclick={() => (open = false)}>Cancel</Button>
      <Button type="submit" form="two-factor-form" variant={task.endsWith("off") ? "danger" : "primary"} loading={busy} progress="Checking">{task.endsWith("off") ? "Turn off" : task === "codes" ? "Make new codes" : setup ? "Turn on" : "Continue"}</Button>
    {/if}
  {/snippet}
</Dialog>

<style>
  .qr {
    width: 11.5rem;
    padding: 0.875rem;
    border-radius: var(--radius-lg);
    background: #fff;
    fill: #000;
  }
</style>
