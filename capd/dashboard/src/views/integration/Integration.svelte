<script>
import { onDestroy, untrack } from "svelte";
import {
  Button,
  CodeBlock,
  CopyButton,
  CopyText,
  Group,
  Icon,
  Row,
  Segmented,
} from "../../components/cap/index.js";
import { writeClipboard } from "../../components/ui/copy-check/clipboard.js";
import {
  CopyCheck,
  createReceipt,
  PasswordEye,
} from "../../components/ui/index.js";
import { ago } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { can } from "../../lib/me.svelte.js";
import { app, openEvents } from "../../lib/state.svelte.js";
import { provideCommands, toast } from "../../lib/ui.svelte.js";
import { readUnchecked } from "../../polish/config-general/install-state.js";
import { remembered } from "../../polish/config-general/remembered.js";
import { promptText, setupPrompt } from "../../polish/first-run/prompt.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import {
  currentSecret,
  loadSecret,
  toggleSecret,
} from "../config/secret.svelte.js";
import {
  endpointOf,
  loadWidgetFiles,
  widgetFiles,
  widgetScript,
} from "./embed.svelte.js";
import { watchProgress } from "./progress.svelte.js";
import { STACKS, stackCode } from "./stacks.js";

let { first, onreset } = $props();

const sk = app.key.siteKey;
const origin = location.origin;
const endpoint = endpointOf(sk);

loadWidgetFiles();

const widget = $derived(`${widgetScript()}

<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="${endpoint}"></cap-widget>
  <button type="submit">Submit</button>
</form>`);

const remember = (key, list, fallback) => {
  try {
    const saved = localStorage.getItem(key);
    return list.some(([id]) => id === saved) ? saved : fallback;
  } catch {
    return fallback;
  }
};
const FRAMEWORKS = [
  ["html", "HTML"],
  ["react", "React"],
  ["vue", "Vue"],
  ["svelte", "Svelte"],
];
const FRAMEWORK_KEY = "cap_embed_framework";
let framework = $state(remember(FRAMEWORK_KEY, FRAMEWORKS, "html"));
const pickFramework = (id) => {
  try {
    localStorage.setItem(FRAMEWORK_KEY, id);
  } catch {}
};

const install = $derived(`npm i cap-widget@${widgetFiles.widget}`);
const selfHostedLines = (indent) => {
  if (!widgetFiles.selfHosted) return "";
  const base = `${origin}/assets`;
  return `\n\n${indent}window.CAP_CUSTOM_WASM_URL = "${base}/cap_wasm_bg.wasm";\n${indent}window.CAP_CUSTOM_HASHWX_URL = "${base}/hashwx.wasm";\n${indent}window.CAP_PAKO_URL = "${base}/pako_inflate.min.js";`;
};
const component = $derived(
  {
    react: {
      filename: "Form.jsx",
      language: "jsx",
      code: `import "cap-widget";${selfHostedLines("")}

export default function Form() {
  return (
    <form action="/submit" method="POST">
      <cap-widget required data-cap-api-endpoint="${endpoint}" />
      <button type="submit">Submit</button>
    </form>
  );
}`,
    },
    vue: {
      filename: "Form.vue",
      language: "vue",
      code: `<script setup>
import "cap-widget";${selfHostedLines("")}
</${"script"}>

<template>
  <form action="/submit" method="POST">
    <cap-widget required data-cap-api-endpoint="${endpoint}" />
    <button type="submit">Submit</button>
  </form>
</template>`,
    },
    svelte: {
      filename: "Form.svelte",
      language: "svelte",
      code: `<script>
  import "cap-widget";${selfHostedLines("  ")}
</${"script"}>

<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="${endpoint}"></cap-widget>
  <button type="submit">Submit</button>
</form>`,
    },
  }[framework],
);

const entry = $derived(currentSecret());
const shown = $derived(!!(entry.value && entry.revealed));
const envText = (value) => `CAP_SITE_KEY=${sk}\nCAP_SECRET=${value}\n`;
const envHtml = $derived(
  `<span class="text-muted-foreground">CAP_SITE_KEY=</span>${sk}\n<span class="text-muted-foreground">CAP_SECRET=</span><span class="${shown ? "" : "blur-[5px] select-none"} transition-[filter] duration-200">${shown ? entry.value : "sk-q9Xv2LmT8rWz4KcN7bHd1sYf"}</span>`,
);

const STACK_KEY = "cap_server_stack";
let stack = $state(remember(STACK_KEY, STACKS, "node"));
let widgetCode = $state(false);
let serverCode = $state(false);
const pickStack = (id) => {
  try {
    localStorage.setItem(STACK_KEY, id);
  } catch {}
};
const server = $derived(stackCode(stack, `${endpoint}siteverify`));

const aiPromptText = async () => {
  const secret = await loadSecret();
  return secret
    ? promptText(
        setupPrompt({ siteKey: sk, origin: location.origin, endpoint, secret }),
      )
    : null;
};

const progress = watchProgress(
  sk,
  untrack(() => first?.progress),
);
onDestroy(progress.stop);
const live = progress.state;
let settled = $state(false);
$effect(() => {
  if (!live.loaded || settled) return;
  const t = setTimeout(() => {
    settled = true;
  }, 0);
  return () => clearTimeout(t);
});
const since = (ts) => live.now && ago(ts);
const FAILURES = {
  token_not_found: "the token was already used or never issued",
  token_expired: "the token expired",
  action_mismatch: "the token was solved for another action",
  secret_missing: "your server sent no secret key",
  secret_wrong: "your server sent the wrong secret key",
  secret_is_site_key: "your server sent the site key as the secret",
  secret_not_a_secret: "your server sent something that isn't a secret key",
  secret_outdated: "the secret key needs a reset",
  token_missing: "your server sent no token",
  token_other_key: "the token came from another site key",
};
const solveStatus = $derived.by(() => {
  if (!live.loaded) return null;
  const s = live.solve;
  if (!s) return { tone: "waiting", text: "Waiting for the first solve" };
  return {
    tone: "done",
    text: `Last solve ${since(s.ts)}${s.origin ? ` on ${s.origin}` : ""}`,
    events: ["type:redeem", `-origin:${location.host}`, "range:30d"],
  };
});
const verifyStatus = $derived.by(() => {
  if (!live.loaded) return null;
  const v = live.verify;
  if (!v)
    return live.solve
      ? {
          tone: "warn",
          text: "Your server isn't checking tokens yet, so bots can skip the widget",
        }
      : { tone: "waiting", text: "Waiting for your server" };
  if (v.outcome === "pass")
    return {
      tone: "done",
      text: `Last check passed ${since(v.ts)}`,
      events: ["type:siteverify", "range:30d"],
    };
  return {
    tone: "fail",
    events: ["type:siteverify", "outcome:fail", "range:30d"],
    text: `Last check failed ${since(v.ts)}, ${FAILURES[v.reason] ?? "the token was rejected"}`,
  };
});

let unchecked = $state(remembered.get(`unchecked:${sk}`) ?? null);
untrack(() => first?.unchecked ?? readUnchecked(sk)).then((sites) => {
  unchecked = sites;
});

let stepsOpen = $state(false);
const working = $derived(
  live.loaded &&
    solveStatus?.tone === "done" &&
    verifyStatus?.tone === "done" &&
    !unchecked?.length,
);

const prompt = createReceipt(2000);

const copy = async (text, done) => {
  try {
    const value = typeof text === "function" ? await text() : text;
    if (!value) return;
    await writeClipboard(value);
    toast(done);
  } catch {
    toast("Couldn't copy", "error");
  }
};
$effect(() =>
  untrack(() =>
    provideCommands(() => [
      {
        id: "copy-secret",
        label: "Copy secret key",
        icon: "key",
        run: () => copy(loadSecret, "Secret key copied"),
      },
      {
        id: "copy-server-snippet",
        label: `Copy ${STACKS.find(([id]) => id === stack)?.[1]} verification code`,
        icon: "code",
        run: () => copy(server.code, "Code copied"),
      },
      {
        id: "copy-ai-prompt",
        label: "Copy prompt for an AI assistant",
        icon: "copy",
        run: () => copy(aiPromptText, "Prompt copied"),
      },
    ]),
  ),
);
</script>

{#snippet codeToggle(shown, id, toggle)}
  <button
    type="button"
    class="flex h-7 max-lg:h-11 cursor-pointer items-center gap-1 self-start rounded-md ps-2 pe-1.5 -ms-2 text-[13px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-foreground/6 [@media(hover:hover)]:hover:text-foreground"
    aria-expanded={shown}
    aria-controls={id}
    onclick={toggle}
  >
    {shown ? "Hide code" : "Show code"}
    <Icon name="down" size={14} class="chevron {shown ? 'rotate-180' : ''}" />
  </button>
{/snippet}

{#snippet status(st)}
  <p class="flex min-h-6 items-start pt-1 text-[13px] leading-5 text-pretty {st?.tone === 'warn' ? 'text-warning-ink' : st?.tone === 'fail' ? 'text-destructive' : st?.tone === 'done' ? 'text-foreground/85' : 'text-muted-foreground'}">
    {#if st}
      <span class="min-w-0">
        {st.text}
        {#if st.events}
          <button type="button" class="ms-1.5 cursor-pointer rounded-[4px] whitespace-nowrap text-foreground underline decoration-muted-foreground/50 underline-offset-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground" onclick={() => openEvents(st.events)}>View events</button>
        {/if}
      </span>
    {/if}
  </p>
{/snippet}

<Group
  id="cfgSetup"
  title="Add Cap to your site"
>
  {#snippet action()}
    <Button view
      size="sm"
      onclick={async () => {
        try {
          const text = await aiPromptText();
          if (!text) return;
          await writeClipboard(text);
        } catch {
          return;
        }
        prompt.mark();
      }}
    >
      <CopyCheck copied={prompt.copied} size={15} />
      <span class="max-sm:hidden">Copy prompt for an AI assistant</span><span class="sm:hidden">Copy AI prompt</span>
      <span class="sr-only" role="status">{prompt.copied ? "Copied" : ""}</span>
    </Button>
  {/snippet}
  <Row label="Site key">
    <div class="w-full @2xl/row:max-w-sm"><CopyText value={sk} label="Copy site key" /></div>
  </Row>
  {#if can("secrets", 1, sk)}
  <Row label="Secret key">
    {#if app.key?.secretOutdated || entry.error}
      <div class="flex w-full flex-col gap-2 @2xl/row:max-w-sm">
        <p class="text-sm text-pretty {app.key?.secretOutdated ? 'text-destructive' : 'text-muted-foreground'}" role="status">
          {app.key?.secretOutdated
            ? "This secret is from an older Cap release and /siteverify rejects it. Reset it, then update your server."
            : entry.error}
        </p>
        <Button size="sm" class="self-start" onclick={() => onreset?.()}>Go to reset</Button>
      </div>
    {:else}
      <div class="flex h-9 w-full min-w-0 items-center gap-1 rounded-lg bg-muted pr-1 pl-3 @2xl/row:max-w-sm">
        <code class="grid min-w-0 flex-1 font-mono text-sm" title={shown ? entry.value : undefined}>
          <span class="secret-face" data-off={shown || undefined} aria-hidden={shown}>{`sk-${"•".repeat(20)}`}</span>
          <span class="secret-face" data-off={!shown || undefined} aria-live="polite">{shown ? entry.value : ""}</span>
        </code>
        <Button
          variant="ghost"
          size="sm"
          icon
          class="size-7 rounded-[calc(var(--radius)-4px)]"
          aria-label={shown ? "Hide secret" : "Reveal secret"}
          aria-pressed={shown}
          disabled={entry.busy}
          onclick={() => {
            toggleSecret();
          }}
        >
          <PasswordEye revealed={shown} />
        </Button>
        <CopyButton text={loadSecret} label="Copy secret key" class="rounded-[calc(var(--radius)-4px)]" />
      </div>
    {/if}
  </Row>
  {/if}
  {#if !live.lost && (!live.loaded || !unchecked)}
    <div aria-busy="true"></div>
  {/if}
  {#if working}
    <button
      type="button"
      class="flex min-h-13 w-full cursor-pointer items-center gap-2.5 rounded-sm py-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      aria-expanded={stepsOpen}
      aria-controls="install-steps"
      onclick={() => (stepsOpen = !stepsOpen)}
    >
      <Icon name="check" size={16} class="shrink-0 text-success-ink" />
      <span class="font-medium">Installed</span>
      <span class="min-w-0 flex-1 truncate text-end text-muted-foreground tabular-nums">Last check passed {since(live.verify.ts)}</span>
      <Icon name="down" size={16} class="shrink-0 text-muted-foreground chevron {stepsOpen ? 'rotate-180' : ''}" />
    </button>
  {/if}
  <Unfold open={!working || stepsOpen} id="install-steps">
  <ol class="flex flex-col" class:settled>
    <li class="step" data-done={solveStatus?.tone === "done"}>
      <span class="step-marker" data-done={solveStatus?.tone === "done"} aria-hidden="true">
        {#key solveStatus?.tone === "done"}
          <span class="step-glyph {settled ? 'glyph-swap' : ''}">{#if solveStatus?.tone === "done"}<Icon name="check" size={12} />{:else}1{/if}</span>
        {/key}
      </span>
      <div class="flex min-w-0 flex-col gap-3">
          <div class="flex min-w-0 flex-col gap-1">
            <h3 class="text-sm font-medium">Add the widget to your form</h3>
            <p class="text-sm text-pretty text-muted-foreground">
              {framework === "html" ? "Paste this into your page." : "Install the widget, then add it to your form."}
              <a
                class="text-foreground underline decoration-muted-foreground/50 underline-offset-[3px] [@media(hover:hover)]:hover:decoration-foreground"
                href="https://trycap.dev/guide/widget.html#usage"
                target="_blank"
                rel="noreferrer">Widget guide</a>
            </p>
            {@render status(solveStatus)}
          </div>
        {@render codeToggle(widgetCode, "widget-code", () => (widgetCode = !widgetCode))}
        <Unfold open={widgetCode} id="widget-code" class="flex min-w-0 flex-col gap-3">
          <Segmented label="Framework" size="sm" class="self-start" options={FRAMEWORKS} bind:value={framework} onchange={pickFramework} />
            <div class="flex min-w-0 flex-col gap-3">
              {#if framework === "html"}
                <CodeBlock class="min-w-0" filename="index.html" language="html" download={false} code={widget} />
              {:else}
                <CodeBlock class="min-w-0" filename="Terminal" language="sh" download={false} lineNumbers={false} code={install} />
                <CodeBlock class="min-w-0" filename={component.filename} language={component.language} download={false} code={component.code} />
              {/if}
            </div>
        </Unfold>
      </div>
    </li>
    <li class="step">
      <span class="step-marker" data-done={verifyStatus?.tone === "done"} aria-hidden="true">
        {#key verifyStatus?.tone === "done"}
          <span class="step-glyph {settled ? 'glyph-swap' : ''}">{#if verifyStatus?.tone === "done"}<Icon name="check" size={12} />{:else}2{/if}</span>
        {/key}
      </span>
      <div class="flex min-w-0 flex-col gap-3">
        <div class="flex flex-col gap-1">
          <h3 class="text-sm font-medium">Check the token on your server</h3>
          <p class="text-sm text-pretty text-muted-foreground">
            Send the <code class="font-mono text-[0.9em] text-foreground">cap-token</code> field to <code class="font-mono text-[0.9em] text-foreground">/siteverify</code> with your secret and only accept the form when
            <code class="font-mono text-[0.9em] text-foreground">success</code> is true.
          </p>
          {@render status(verifyStatus)}
          {#if live.verify}
            {#each unchecked ?? [] as s (s.origin)}
              {@render status({
                tone: "warn",
                text: `${s.origin} had ${s.solved.toLocaleString(locale)} solves in a day and your server checked none of them, so bots can skip the widget there.`,
                events: ["type:redeem", `origin:${s.origin}`, "range:7d"],
              })}
            {/each}
          {/if}
        </div>
        {@render codeToggle(serverCode, "server-code", () => (serverCode = !serverCode))}
        <Unfold open={serverCode} id="server-code">
          <div class="flex min-w-0 flex-col gap-3">
          {#if !entry.error}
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
                  onclick={() => {
                    toggleSecret();
                  }}
                >
                  <PasswordEye revealed={shown} />
                </button>
              {/snippet}
            </CodeBlock>
          {/if}
          <div class="flex min-w-0 flex-col gap-3">
            <div class="-mx-1 -my-1 overflow-x-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <Segmented label="Server language" size="sm" class="w-max" options={STACKS} bind:value={stack} onchange={pickStack} />
            </div>
                <CodeBlock class="min-w-0" filename={server.filename} language={server.language} download={false} lineNumbers={stack !== "curl"} code={server.code} />
          </div>
          </div>
        </Unfold>
      </div>
    </li>
  </ol>
  </Unfold>
</Group>

<style>
  .step {
    position: relative;
    display: grid;
    grid-template-columns: 1.5rem minmax(0, 1fr);
    column-gap: 1rem;
    padding-block: 1.25rem;
  }

  .step:not(:last-child)::before {
    content: "";
    position: absolute;
    top: calc(1.25rem + 1.5rem + 0.125rem);
    bottom: -0.875rem;
    left: calc(0.75rem - 0.5px);
    width: 1px;
    background: var(--color-border);
    pointer-events: none;
  }

  .step:not(:last-child)::after {
    content: "";
    position: absolute;
    top: calc(1.25rem + 1.5rem + 0.125rem);
    bottom: -0.875rem;
    left: calc(0.75rem - 0.5px);
    width: 1px;
    background: var(--color-success);
    transform: scaleY(0);
    transform-origin: top;
    pointer-events: none;
  }

  .step[data-done="true"]:not(:last-child)::after {
    transform: none;
  }

  .step-marker {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 1.5rem;
    height: 1.5rem;
    margin-top: -0.125rem;
    border-radius: 9999px;
    corner-shape: round;
    box-shadow: inset 0 0 0 1px var(--color-border);
    background: var(--color-muted);
    color: var(--color-muted-foreground);
    font-size: 0.75rem;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }

  .step-marker[data-done="true"] {
    background: var(--color-success);
    box-shadow: inset 0 0 0 1px var(--color-success);
    color: var(--color-background);
  }

  .step-glyph {
    display: grid;
    place-items: center;
  }


  .secret-face {
    grid-area: 1 / 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .secret-face[data-off] {
    opacity: 0;
    filter: blur(4px);
    pointer-events: none;
    user-select: none;
  }

  @media (max-width: 40rem) {
    .step {
      grid-template-columns: minmax(0, 1fr);
    }

    .step::before,
    .step::after,
    .step-marker {
      display: none;
    }

    .step + .step {
      border-top: 1px solid var(--color-border);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .secret-face {
      transition:
        opacity 180ms var(--ease-out),
        filter 180ms var(--ease-out);
    }

    .settled .step::after {
      transition: transform 180ms var(--ease-out);
    }

    .settled .step-marker {
      transition-property: background-color, color, box-shadow;
      transition-duration: 180ms;
      transition-timing-function: var(--ease-out);
    }

    .glyph-swap {
      animation: glyph-in 180ms var(--ease-out);
    }
  }

  @keyframes glyph-in {
    from {
      opacity: 0;
      transform: scale(0.4);
    }
  }
</style>
