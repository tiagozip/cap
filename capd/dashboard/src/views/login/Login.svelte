<script>
import { onMount } from "svelte";
import Button from "../../components/cap/Button.svelte";
import { PasswordInput } from "../../components/ui/password-input/index.js";
import { url } from "../../lib/api.js";
import { inkForColor } from "../../polish/login/ink.js";
import LoginAbout from "./LoginAbout.svelte";
import LoginBackdrop from "./LoginBackdrop.svelte";
import Outline from "./Outline.svelte";

let key = $state("");
let error = $state("");
let busy = $state(false);
let input = $state(null);
let field = $state(null);

const page = window.CAP_PAGE?.loginBackground;
const ink = page?.mode === "color" ? inkForColor(page.color) : null;

let proxyOnly = $state(false);
let custom = $state(["color", "image", "flag"].includes(page?.mode));
let photo = $state(false);
let leaving = $state(false);
let shownError = $state("");
let attempt = $state(0);
let caps = $state(false);
let shake = null;

const mood = $derived(busy || leaving ? "busy" : error ? "wrong" : null);
const sewn = $derived(mood ? 1 : Math.min(1, key.length / 24));

const capsCheck = (e) => {
  caps = e.getModifierState?.("CapsLock") ?? false;
};

const keep = (data) => {
  try {
    localStorage.setItem(
      "cap_auth",
      JSON.stringify({
        token: data.session_token,
        expires: data.expires,
        hash: data.hashed_token,
      }),
    );
  } catch {
    return false;
  }
  leaving = true;
  if (location.hash) location.reload();
  else location.replace(location.href);
  return true;
};

onMount(async () => {
  input?.focus();
  try {
    const res = await fetch(url("auth/proxy"), { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.session_token && (leaving || keep(data))) return;
    proxyOnly = data?.mode === "require";
  } catch {}
});

$effect(() => {
  const root = document.documentElement;
  root.dataset.login = "";
  return () => delete root.dataset.login;
});

const fail = (message) => {
  busy = false;
  error = message;
  shownError = message;
  attempt++;
  shake?.cancel();
  if (custom && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    shake = field?.animate(
      [
        { transform: "translateX(0)" },
        { transform: "translateX(-4px)" },
        { transform: "translateX(3px)" },
        { transform: "translateX(-2px)" },
        { transform: "translateX(1px)" },
        { transform: "translateX(0)" },
      ],
      { duration: 180 },
    );
  input?.focus();
  input?.select();
};

const submit = async (e) => {
  e.preventDefault();
  if (busy || leaving) return;
  if (!key) return fail("Enter your admin key to sign in.");

  busy = true;

  let res;
  let data;
  try {
    res = await fetch(url("auth/login"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ admin_key: key }),
    });
    data = await res.json().catch(() => ({}));
  } catch {
    return fail(
      "Couldn't reach the server. Check your connection and try again.",
    );
  }

  if (res.status >= 500)
    return fail(
      "The server isn't answering. Check that it's running, then try again.",
    );

  if (res.status === 429)
    return fail(
      "You've tried too many times. Wait a few seconds, then try again.",
    );

  if (!data?.success || !data.session_token)
    return fail("Wrong key. Use your server's ADMIN_KEY.");

  if (!keep(data))
    fail(
      "Your browser blocked storage for this site, so you can't stay signed in. Allow site data, then try again.",
    );
};
</script>

<main data-custom={custom ? "" : undefined} class="login-page relative isolate grid min-h-dvh justify-items-center overflow-clip bg-sidebar px-5">
  <LoginBackdrop {page} bind:custom bind:photo />

  <div class="login-card row-start-2">
    {#if custom}
      <img src="./public/logo-small.webp" alt="" width="36" height="36" class="mx-auto mb-3 size-9" />
    {:else}
      <Outline {sewn} {mood} parade />
    {/if}

    {#if proxyOnly}
      <div class="flex flex-col gap-2 text-center">
        <h1 class="text-xl font-semibold text-balance">Sign in through your proxy</h1>
        <p class="text-sm leading-relaxed text-pretty text-muted-foreground">This server only lets people in through its sign-in proxy. Open the dashboard from your proxy's address.</p>
      </div>
    {:else}
      <form class="flex flex-col" novalidate onsubmit={submit}>
        <h1 class="mb-4 text-center text-xl font-semibold text-balance">Sign in to Cap</h1>

        <label for="admin-key" class="pb-1.5 text-sm font-medium">Admin key</label>
        <div bind:this={field} role="presentation" onkeydown={capsCheck} onkeyup={capsCheck} onfocusout={() => (caps = false)}>
          <PasswordInput
            id="admin-key"
            name="password"
            autocomplete="current-password"
            autocapitalize="off"
            spellcheck="false"
            class="h-10"
            bind:ref={input}
            bind:value={key}
            oninput={() => (error = "")}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={error ? "admin-key-error" : undefined}
          />
        </div>
        <div class="error-slot grid" data-open={caps && !error ? "" : undefined}>
          <div class="min-h-0 overflow-hidden">
            <p class="flex items-center gap-1.5 pt-1.5 text-sm text-muted-foreground" aria-live="polite">
              {#if caps && !error}<svg class="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3.5L4 11.5H8.5V16H15.5V11.5H20Z" /><path d="M8.5 20H15.5" /></svg>Caps Lock is on{/if}
            </p>
          </div>
        </div>
        <div class="error-slot grid" data-open={error ? "" : undefined}>
          <div class="min-h-0 overflow-hidden">
            {#key attempt}
              <p id="admin-key-error" class="pt-1.5 text-sm text-pretty text-destructive" role={error ? "alert" : undefined} aria-hidden={error ? undefined : "true"}>{shownError}</p>
            {/key}
          </div>
        </div>

        <Button type="submit" variant="primary" class="mt-3 h-10 w-full" aria-busy={busy || undefined}>
          {#if leaving}
            <svg class="signed-in size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5L10 17.5L19 7" pathLength="1" /></svg>
            Signed in
          {:else}
            {busy ? "Signing in" : "Sign in"}
          {/if}
        </Button>
      </form>
    {/if}
  </div>

  <LoginAbout {ink} photo={photo || page?.mode === "flag"} />
</main>

<style>
  :global(html[data-login]) {
    background: var(--sidebar);
  }

  .login-page {
    --button: 10px;
    --pad: 24px;
    --inset: var(--pad);
    --field-ring: var(--brand);
    --round: 18px;
    --cap: 3rem;
    --card: 22.5rem;
    --top: max(1.25rem, calc((100svh - 20.5rem) * 0.5));
    grid-template-rows: var(--top) auto 1fr;
  }

  @media (max-height: 420px) {
    .login-page {
      --cap: 2.75rem;
      --top: 1.375rem;
    }
  }

  .login-page[data-custom] {
    --inset: 0px;
  }

  .login-page:not([data-custom]) :global([data-slot="input-group"]) {
    background: var(--background);
  }

  .login-page :global([data-slot="input-group"]),
  .login-page :global(button[type="submit"]),
  .login-page :global(button[type="submit"]::before),
  .login-page :global(button[type="submit"]::after) {
    border-radius: var(--button);
    corner-shape: round;
  }

  .login-card {
    view-transition-name: cap-panel;
    width: 100%;
    max-width: var(--card);
    padding: var(--pad);
    border-radius: var(--round);
    corner-shape: round;
    background: var(--background);
    box-shadow:
      0 0 0 1px rgb(0 0 0 / 0.06),
      0 1px 2px rgb(0 0 0 / 0.06),
      0 6px 16px -4px rgb(0 0 0 / 0.12),
      0 24px 56px -12px rgb(0 0 0 / 0.22);
  }

  .login-page:not([data-custom]) .login-card {
    position: relative;
    padding-top: 2.625rem;
    background: var(--sidebar);
    box-shadow: none;
  }

  .error-slot {
    grid-template-rows: 0fr;
  }

  .error-slot[data-open] {
    grid-template-rows: 1fr;
  }

  .error-slot:not([data-open]) p {
    opacity: 0;
  }

  @media (prefers-reduced-motion: no-preference) {
    .signed-in path {
      stroke-dasharray: 1;
      animation: draw-check 180ms var(--ease-out) both;
    }

    .error-slot {
      transition: grid-template-rows 180ms var(--ease-out);
    }

    .error-slot p {
      transition: opacity 160ms ease-out;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    @view-transition {
      navigation: auto;
    }
  }

  @keyframes draw-check {
    from {
      stroke-dashoffset: 1;
    }
  }
</style>
