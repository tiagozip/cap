<script>
import { onDestroy, tick, untrack } from "svelte";
import { cubicOut } from "svelte/easing";
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import {
  Button,
  CodeBlock,
  Icon,
  Segmented,
} from "../../components/cap/index.js";
import { Card, PasswordEye, SlidingTabs } from "../../components/ui/index.js";
import { api, qs, url } from "../../lib/api.js";
import { reasonLabel } from "../../lib/catalog.svelte.js";
import { latency } from "../../lib/format.js";
import { highlight } from "../../lib/highlight.js";
import { app, navigate, openEvents } from "../../lib/state.svelte.js";
import {
  currentSecret,
  loadSecret,
  toggleSecret,
} from "../../views/config/secret.svelte.js";
import {
  endpointOf,
  loadWidgetFiles,
  widgetFiles,
  widgetScript,
} from "../../views/integration/embed.svelte.js";
import {
  FRAMEWORKS,
  frameworkComponent,
  installCommand,
  savedFramework,
  saveFramework,
} from "./embeds.js";
import Handoff from "./Handoff.svelte";
import { mcpSetupPrompt, setupPrompt } from "./prompt.js";
import SetupCap from "./SetupCap.svelte";
import {
  closeSetup,
  setup,
  skipSetup,
  stepsDone,
  watchSetup,
} from "./setup.svelte.js";
import { LANGS, verifySnippet } from "./verify.js";

let { plain = false, onnavigate } = $props();

const siteKey = app.key.siteKey;

$effect(() => watchSetup(siteKey, true));

const progress = $derived(setup[siteKey]);
const counts = $derived(progress?.counts ?? null);
const hidden = $derived(!!progress?.hidden);
const startedDone = $derived(progress?.startedDone ?? null);
let seenDone = $state(null);

loadWidgetFiles();

const widget = $derived(`${widgetScript()}

<cap-widget data-cap-api-endpoint="${endpointOf(siteKey)}"></cap-widget>`);

const TABS = [
  { id: "agent", label: "Agent", icon: agentStack },
  { id: "manual", label: "Manual", icon: manualIcon },
  { id: "api", label: "API", icon: apiIcon },
  { id: "mcp", label: "MCP", icon: mcpIcon },
];
const TAB_KEY = "cap_setup_tab";
let tab = $state(
  (() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      return TABS.some((t) => t.id === saved) ? saved : "agent";
    } catch {
      return "agent";
    }
  })(),
);
const pickTab = (id) => {
  try {
    localStorage.setItem(TAB_KEY, id);
  } catch {}
};
const agentPrompt = setupPrompt({
  siteKey,
  origin: location.origin,
  endpoint: endpointOf(siteKey),
  secret: "",
});
const mcpPrompt = mcpSetupPrompt({ siteKey, mcpUrl: url("mcp") });
const verifyCurl = (value) => `curl -X POST ${endpointOf(siteKey)}siteverify \\
  -H "content-type: application/json" \\
  -d '{"secret": "${value}", "response": "<cap-token>"}'`;

let framework = $state(savedFramework());
const component = $derived(
  framework === "html"
    ? null
    : frameworkComponent(
        framework,
        endpointOf(siteKey),
        widgetFiles,
        location.origin,
      ),
);

const LANG_KEY = "cap_verify_lang";
let lang = $state(
  (() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      return LANGS.some(([id]) => id === saved) ? saved : "node";
    } catch {
      return "node";
    }
  })(),
);
const server = $derived(verifySnippet(lang, location.origin));
const pickLang = (value) => {
  try {
    localStorage.setItem(LANG_KEY, value);
  } catch {}
};

const entry = $derived(currentSecret());
const shown = $derived(!!(entry.value && entry.revealed));
const envText = (value) => `CAP_SECRET=${value}\n`;
const envHtml = $derived(
  `<span class="text-muted-foreground">CAP_SECRET=</span><span class="${shown ? "" : "blur-[5px] select-none"} transition-[filter] duration-200">${shown ? entry.value : "sk-q9Xv2LmT8rWz4KcN7bHd1sYf"}</span>`,
);

const STEPS = [
  "Add the widget to your page",
  "Solve it once",
  "Check the token on your server",
];

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const reached = $derived(stepsDone(counts).filter(Boolean).length);
const done = $derived(STEPS.map((_, i) => i < reached));
const current = $derived(done.indexOf(false));
const finished = $derived(!!counts && current === -1);

const STATUS = [
  "Waiting for the first challenge…",
  "Challenge issued, waiting for a solve…",
  "Solved, waiting for your server to check the token…",
  "Your server checked the token",
];

const shrink = (node) => {
  const h = node.offsetHeight;
  return calm.matches
    ? { duration: 0 }
    : {
        duration: 180,
        easing: cubicOut,
        css: (t) => `height:${t * h}px;opacity:${t * t};overflow:hidden`,
      };
};
const announce = $derived(
  finished
    ? "Setup complete. Your server verified its first token."
    : current > 0
      ? `${STEPS[current - 1]}: done.`
      : "",
);

const TYPES = ["challenge", "redeem", "siteverify"];
const RECENT = 30 * 60_000;
let receipts = $state([null, null, null]);
let problem = $state(null);
let problemAt = 0;

const newest = async (filters) =>
  (
    await api(
      "GET",
      `/keys/${siteKey}/events${qs({ range: "90d", f: filters, limit: 1 })}`,
    )
  )?.events?.[0] ?? null;

const hostOf = (origin) => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

const client = (e) =>
  e.browser && e.os ? `${e.browser} on ${e.os}` : e.browser || e.os || "";

const receiptText = (i, e) => {
  if (!e) return "";
  if (i === 0) {
    const where = e.origin ? `From ${hostOf(e.origin)}` : "";
    const who = client(e);
    return where && who ? `${where} in ${who}` : where || who;
  }
  if (i === 1) {
    const who = client(e);
    if (!e.solve_ms) return who;
    return `Solved in ${latency(e.solve_ms)}${who ? ` by ${who}` : ""}`;
  }
  return "";
};

const HINTS = {
  token_not_found: "Each token can only be checked once.",
  token_expired: "Tokens expire 2 hours after solving.",
  secret_missing: "Send it as secret.",
  secret_wrong: "Copy the secret above into your server again.",
  secret_is_site_key: "The secret starts with sk-.",
  secret_not_a_secret:
    "Secrets start with sk-. Check that it isn't the admin key or an API key.",
  token_missing: "Send the form's cap-token field as response.",
  token_other_key: "The form and your server use different site keys.",
};

const lowerFirst = (t) =>
  /^[A-Z][a-z]/.test(t) ? `${t[0].toLowerCase()}${t.slice(1)}` : t;

const problemText = $derived(
  !problem || problem.step !== current
    ? ""
    : problem.step === 1
      ? `Cap rejected a solve: ${lowerFirst(reasonLabel(problem.event.reason))}.`
      : `Your server reached Cap, but the check failed: ${lowerFirst(reasonLabel(problem.event.reason))}.${HINTS[problem.event.reason] ? ` ${HINTS[problem.event.reason]}` : ""}`,
);

async function inspect() {
  for (const i of [0, 1]) {
    if (reached > i && receipts[i] === null)
      receipts[i] =
        (await newest([`type:${TYPES[i]}`, "outcome:pass"])) ?? false;
  }
  if (reached !== 1 && reached !== 2) {
    problem = null;
    return;
  }
  if (Date.now() - problemAt < 5000) return;
  problemAt = Date.now();
  const e = await newest([`type:${TYPES[reached]}`, "-outcome:pass"]);
  problem =
    e?.reason && Date.now() - e.ts < RECENT
      ? { step: reached, event: e }
      : null;
}

let inspecting = false;
$effect(() => {
  if (!counts) return;
  untrack(() => {
    seenDone ??= stepsDone(counts);
    if (startedDone !== false || inspecting) return;
    inspecting = true;
    inspect().finally(() => {
      inspecting = false;
    });
  });
});

const go = (route) => {
  onnavigate?.();
  navigate(route);
};

const dismiss = () => closeSetup(siteKey);

onDestroy(() => {
  if (finished) dismiss();
});

const review = () => {
  dismiss();
  go({ view: "key", siteKey, tab: "protection" });
};

let closeButton = $state(null);
$effect(() => {
  if (!finished) return;
  tick().then(() => {
    const lost =
      document.activeElement === document.body ||
      !document.activeElement?.isConnected;
    if (lost) closeButton?.focus({ preventScroll: true });
  });
});

const skip = () => skipSetup(siteKey);

let stalled = $state(false);
$effect(() => {
  if (!watching || current !== 0) return;
  const timer = setTimeout(() => {
    stalled = true;
  }, 90_000);
  return () => clearTimeout(timer);
});

const watching = $derived(!hidden && startedDone !== true && !finished);
</script>

{#snippet agentStack()}
  <span class="flex items-center gap-1">
    {#each ["codex", "claude", "cursor"] as id}
      <AgentIcon {id} size={14} class="grayscale" />
    {/each}
  </span>
{/snippet}
{#snippet manualIcon()}<Icon name="code" size={16} class="max-sm:-me-1.5 max-sm:w-0 max-sm:opacity-0" />{/snippet}
{#snippet apiIcon()}<Icon name="key" size={16} class="max-sm:-me-1.5 max-sm:w-0 max-sm:opacity-0" />{/snippet}
{#snippet mcpIcon()}<AgentIcon id="mcp" size={16} class="opacity-80 max-sm:-me-1.5 max-sm:w-0! max-sm:opacity-0" />{/snippet}

{#if !hidden && startedDone === false}
  {#snippet tick(size, draw)}
    <svg class="tick" class:draw width={size} height={size} viewBox="0 0 256 256" fill="none" aria-hidden="true">
      <path d="M44 140l52 52L212 76" pathLength="1" stroke="currentColor" stroke-width="30" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  {/snippet}
  {#snippet body()}
    <p class="sr-only" role="status">{announce}</p>
    {#if finished}
      <div class="flex flex-col items-center px-6 py-12 text-center">
        <div style:--cap="5rem"><SetupCap fill={1} reveal /></div>
        <h2 id="onboardTitle" class="mt-5 text-xl font-semibold text-balance">Your first token is verified</h2>
        <div class="mt-6 flex flex-wrap justify-center gap-2">
          <Button variant="primary" bind:ref={closeButton} onclick={dismiss}>Close setup</Button>
          <Button onclick={review}>Review protection</Button>
        </div>
      </div>
    {:else}
      <div>
      <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 {plain ? 'px-4 pt-4 sm:px-5' : 'px-3 pt-2.5 pb-3.5 sm:px-4'}">
        <h2 id="onboardTitle" class="text-lg font-semibold">Set up this key</h2>
        <div class="flex gap-1 max-sm:-ms-2.5">
          <Button variant="ghost" size="sm" onclick={skip}>Skip setup</Button>
          <Button variant="ghost" size="sm" href="https://trycap.dev/guide/capd/" target="_blank" rel="noreferrer"><Icon name="book" size={15} />Read docs</Button>
        </div>
      </div>
      <div class={plain ? "" : "rounded-lg bg-background lg:grid lg:grid-cols-[minmax(0,1fr)_14rem] xl:grid-cols-[minmax(0,1fr)_17rem]"}>
      <div class="min-w-0 {plain ? '' : 'pb-3'}">
      <div class="px-4 pt-4 sm:px-5">
        <SlidingTabs
          label="Setup"
          tabs={TABS}
          bind:value={
            () => tab,
            (v) => {
              if (!v || v === tab) return;
              tab = v;
              pickTab(v);
            }
          }
          class="inline-flex max-w-full rounded-lg bg-track p-0.5"
          pillClass="rounded-md"
          tabClass="flex h-8 items-center rounded-md px-3 text-sm font-medium"
        />
      </div>
      <div class="mt-4 overflow-hidden">
      <div class="overflow-hidden">
      <div class="pb-1">
      {#key tab}
      <div>
      {#if tab === "agent"}
        <div class="px-4 sm:px-5"><Handoff prompt={agentPrompt} secret /></div>
      {:else if tab === "mcp"}
        <div class="px-4 sm:px-5">
          <Handoff prompt={mcpPrompt}>
            <Button variant="link" class="text-muted-foreground {plain ? 'w-full justify-start' : 'max-sm:w-full max-sm:justify-start sm:ms-auto'} [@media(hover:hover)]:hover:text-foreground" onclick={() => go({ view: "settings", section: "api" })}>Open API and MCP</Button>
          </Handoff>
        </div>
      {:else if tab === "api"}
        <div class="flex flex-col gap-3 px-4 sm:px-5">
          <CodeBlock
            class="min-w-0"
            filename="Terminal"
            language="sh"
            download={false}
            lineNumbers={false}
            code={verifyCurl(shown ? entry.value : "sk-••••••••")}
            copyText={async () => {
              const value = await loadSecret();
              return value ? verifyCurl(value) : null;
            }}
          />
          <div class="flex flex-wrap gap-2">
            <div class="flex h-9 min-w-0 flex-1 basis-64 items-center gap-2 rounded-lg border border-border ps-3 pe-1">
              <span class="shrink-0 text-sm text-muted-foreground">Secret key</span>
              <span class="min-w-0 flex-1 truncate font-mono text-[13px]">{shown ? entry.value : "sk-••••••••••••••••••••••••••••••••"}</span>
              <button
                type="button"
                class="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none duration-150 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [@media(hover:hover)]:hover:bg-foreground/8 [@media(hover:hover)]:hover:text-foreground"
                aria-label={shown ? "Hide secret" : "Reveal secret"}
                aria-pressed={shown}
                disabled={entry.busy}
                onclick={toggleSecret}
              >
                <PasswordEye revealed={shown} />
              </button>
            </div>
            <Button size="md" onclick={() => go({ view: "key", siteKey, tab: "configuration" })}>Manage key</Button>
          </div>
        </div>
      {:else}
      <ol class="flex flex-col px-4 sm:px-5">
        {#each STEPS as step, i}
          {@const isDone = done[i]}
          {@const active = i === current}
          <li class="step relative flex gap-3 {i === STEPS.length - 1 ? 'pb-1' : 'pb-4'}" class:last={i === STEPS.length - 1} class:filled={isDone}>
            <span
              class="mark relative z-10 grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium tabular-nums
                {isDone ? 'bg-success text-background' : active ? 'text-foreground' : 'border-2 border-foreground/10 text-muted-foreground'}"
              class:landed={isDone && !seenDone?.[i]}
              aria-hidden="true"
            >
              {#if active}
                <span class="absolute inset-0 rounded-full border-2 border-foreground"></span>
              {/if}
              {#if isDone}
                {@render tick(14, !seenDone?.[i])}
              {:else}
                {i + 1}
              {/if}
            </span>
            <div class="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
              <h3 class="text-sm font-medium transition-colors duration-200 {isDone ? 'text-muted-foreground' : active ? 'text-foreground' : 'text-muted-foreground'}">
                {step}<span class="sr-only">{isDone ? ", done" : active ? ", waiting for this" : ""}</span>
              </h3>
              {#if isDone && receiptText(i, receipts[i])}
                <p class="-mt-1.5 truncate text-[13px] text-muted-foreground">{receiptText(i, receipts[i])}</p>
              {/if}
              {#if active && problemText}
                <div class="problem flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-sm text-pretty text-foreground" role="status">
                  <Icon name="info" size={15} class="mt-0.5 shrink-0 text-warning-ink" />
                  <span class="min-w-0 flex-1">{problemText} <button type="button" class="rounded-sm font-medium underline underline-offset-2 duration-150 [@media(hover:hover)]:hover:text-warning-ink" onclick={() => {
                    onnavigate?.();
                    openEvents([`type:${problem.event.type}`, `outcome:${problem.event.outcome}`]);
                  }}>See events</button></span>
                </div>
              {/if}
              {#if active}
                <div class="body flex min-w-0 flex-col gap-2">
                {#if i === 0}
                  <p class="text-sm text-pretty text-muted-foreground">
                    {framework === "html" ? "Paste this into your page, with the widget inside your form." : "Install the widget, then add it to your form."}
                  </p>
                  <Segmented
                    label="Framework"
                    size="sm"
                    class="self-start"
                    options={FRAMEWORKS}
                    bind:value={framework}
                    onchange={(id) => {
                      saveFramework(id);
                    }}
                  />
                  {#key framework}
                    <div class="flex min-w-0 flex-col gap-2">
                      {#if component}
                        <CodeBlock class="min-w-0" filename="Terminal" language="sh" download={false} lineNumbers={false} code={installCommand(widgetFiles)} />
                        <CodeBlock class="min-w-0" filename={component.filename} language={component.language} download={false} code={component.code} html={highlight(component.code)} />
                      {:else}
                        <CodeBlock class="min-w-0" filename="index.html" language="html" download={false} code={widget} html={highlight(widget)} />
                      {/if}
                    </div>
                  {/key}
                  {#if stalled}
                    <p class="stalled text-sm text-pretty text-muted-foreground">
                      Still nothing? Check your page's browser console. If the page sets a Content Security Policy, it needs
                      <a class="text-foreground underline underline-offset-2 duration-150 [@media(hover:hover)]:hover:text-primary" href="https://trycap.dev/guide/widget.html#content-security-policy" target="_blank" rel="noreferrer">a few additions</a> for the widget.
                    </p>
                  {/if}
                {:else if i === 1}
                  <p class="text-sm text-pretty text-muted-foreground">
                    Open your page and complete the check.
                    {#if counts?.challenges}
                      Cap has issued <span class="text-foreground tabular-nums">{counts.challenges}</span> {counts.challenges === 1 ? "challenge" : "challenges"} so far.
                    {/if}
                  </p>
                {:else}
                  <p class="text-sm text-pretty text-muted-foreground">
                    Send the token to /siteverify with your secret key, and only accept the form when <code class="font-mono text-[0.9em] text-foreground">success</code> is true.
                    {#if app.key?.config && !app.key.config.blockAutomatedBrowsers}
                      This key lets {app.key.config.obviousBots === "block" ? "disguised bots" : "bots"} in, and lists what gave them away in <code class="font-mono text-[0.9em] text-foreground">riskFlags</code>.
                    {/if}
                    {#if counts?.solved}
                      <span class="text-foreground tabular-nums">{counts.solved}</span> {counts.solved === 1 ? "token is" : "tokens are"} waiting for your server.
                    {/if}
                  </p>
                  {#if app.key?.secretOutdated || entry.error}
                    <Button size="sm" class="self-start" onclick={() => go({ view: "key", siteKey, tab: "configuration" })}>Get the secret key</Button>
                  {:else}
                    <CodeBlock
                      class="min-w-0"
                      filename=".env"
                      language="env"
                      download={false}
                      lineNumbers={false}
                      code={envText(shown ? entry.value : "")}
                      html={envHtml}
                      copyText={async () => {
                        const value = await loadSecret();
                        return value ? envText(value) : null;
                      }}
                    >
                      {#snippet actions(action)}
                        <button
                          type="button"
                          class={action}
                          aria-label={shown ? "Hide secret" : "Reveal secret"}
                          aria-pressed={shown}
                          disabled={entry.busy}
                          onclick={toggleSecret}
                        >
                          <PasswordEye revealed={shown} />
                        </button>
                      {/snippet}
                    </CodeBlock>
                  {/if}
                  <Segmented label="Server language" size="sm" class="self-start" options={LANGS} bind:value={lang} onchange={pickLang} />
                  {#key lang}
                    <div class="grid min-w-0">
                      <CodeBlock class="min-w-0" filename={server.filename} language={server.language} download={false} code={server.code} html={highlight(server.code)} />
                    </div>
                  {/key}
                {/if}
                </div>
              {/if}
            </div>
          </li>
        {/each}
      </ol>
      {/if}
      </div>
      {/key}
      </div>
      </div>
      </div>
      </div>
      <aside
        class="flex items-center gap-3 border-t border-border px-4 py-3 text-sm sm:px-5 {plain ? 'mt-3' : 'lg:flex-col lg:justify-center lg:gap-5 lg:border-s lg:border-t-0 lg:px-6 lg:py-8 lg:text-center'}"
        role="status"
      >
        <div class="shrink-0 [--cap:2.5rem] {plain ? '' : 'lg:[--cap:4.5rem]'}"><SetupCap fill={reached / STEPS.length} /></div>
        <div class="flex min-w-0 flex-1 flex-col gap-0.5 {plain ? '' : 'lg:flex-none'}">
          {#if problemText && tab !== "manual"}
            <p class="flex items-start gap-1.5 text-pretty text-start"><Icon name="info" size={15} class="mt-0.5 shrink-0 text-warning-ink" />{problemText}</p>
          {:else}
            <p class="font-medium text-pretty">{progress?.lost ? "Can't check for solves, trying again…" : STATUS[current < 0 ? STEPS.length : current]}</p>
            {#if receiptText(current - 1, receipts[current - 1])}
              <p class="text-pretty text-muted-foreground tabular-nums">{receiptText(current - 1, receipts[current - 1])}</p>
            {/if}
          {/if}
        </div>
      </aside>
      </div>
      </div>
    {/if}
  {/snippet}
  <div out:shrink>
    {#if plain}
      <div role="region" aria-labelledby="onboardTitle">{@render body()}</div>
    {:else}
      <Card variant="layered" role="region" aria-labelledby="onboardTitle" class="overflow-hidden">
        {@render body()}
      </Card>
    {/if}
  </div>
{/if}

<style>
  .tick {
    display: block;
    overflow: visible;
  }

  .step:not(.last)::before,
  .step:not(.last)::after {
    content: "";
    position: absolute;
    top: 1.75rem;
    bottom: 0.25rem;
    left: calc(0.75rem - 1px);
    width: 2px;
    border-radius: 1px;
    background: var(--border);
  }

  .step:not(.last)::after {
    background: color-mix(in oklab, var(--success) 55%, transparent);
    transform: scaleY(0);
    transform-origin: top;
  }

  .step.filled::after {
    transform: scaleY(1);
  }

  @media (prefers-reduced-motion: no-preference) {
    .step:not(.last)::after {
      transition: transform 180ms var(--ease-out) 80ms;
    }

    .landed {
      animation: settle 250ms var(--spring);
    }

    .tick.draw path {
      stroke-dasharray: 1;
      animation: draw 180ms var(--ease-out) 60ms both;
    }
  }

  @keyframes settle {
    from {
      scale: 0.6;
    }
  }

  @keyframes draw {
    from {
      stroke-dashoffset: 1;
    }
  }
</style>
