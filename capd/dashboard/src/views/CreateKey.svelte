<script module>
let draft = {};
</script>

<script>
import { tick } from "svelte";
import { cubicOut } from "svelte/easing";
import {
  Button,
  Dialog,
  Field,
  Input,
} from "../components/cap/index.js";
import Splash from "../components/cap/Splash.svelte";
import SuccessMark from "../components/cap/SuccessMark.svelte";
import { writeClipboard } from "../components/ui/copy-check/clipboard.js";
import { CopyCheck, createReceipt } from "../components/ui/index.js";
import { api } from "../lib/api.js";
import { app, loadKeys, navigate, projectOf } from "../lib/state.svelte.js";
import { secret } from "./config/secret.svelte.js";
import KeyFields from "./KeyFields.svelte";

let fields = $state(null);
const kept = draft;
let error = $state("");
let submitting = $state(false);
let created = $state(null);
let mainButton = $state(null);
let steps = $state(null);
let open = $state(true);
const newProject = app.createProject;
const project = newProject
  ? null
  : (app.createKeyProject ??
    (app.route.view === "project"
      ? app.route.id
      : projectOf(app.key?.siteKey)?.id) ??
    null);
app.createKeyProject = null;
app.createProject = false;
let projectName = $state(draft.projectName ?? "");
let projectInvalid = $state(false);

const LAND = 320;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const step = (node, { from, duration }) => {
  const x = calm.matches ? 0 : from;
  return {
    duration,
    easing: cubicOut,
    css: (t, u) =>
      `opacity:${t};transform:translateX(${u * x}px)${from < 0 ? ";position:absolute;inset:0 0 auto" : ""}`,
  };
};
const receipts = {
  site: createReceipt(),
  secret: createReceipt(),
  env: createReceipt(),
};
const copy = async (text, ...marks) => {
  try {
    await writeClipboard(text);
  } catch {
    return;
  }
  for (const id of marks) receipts[id].mark();
};
const copyEnv = () =>
  copy(
    `CAP_SITE_KEY=${created.siteKey}\nCAP_SECRET=${created.secretKey}\n`,
    "env",
    "site",
    "secret",
  );

const close = () => {
  draft = created
    ? {}
    : { ...draft, ...fields?.snapshot(), projectName };
  app.createKeyOpen = false;
  if (created) navigate({ view: "key", siteKey: created.siteKey });
};

const cancel = () => {
  close();
  draft = {};
};

const setUp = () => {
  if (performance.now() - created.at < 400) return;
  close();
};

const arrive = async (result) => {
  const height = steps?.offsetHeight;
  const width = mainButton?.offsetWidth;
  created = result;
  await tick();
  mainButton?.focus();
  if (calm.matches || !height) return;
  const easing = getComputedStyle(steps).getPropertyValue("--ease-out");
  steps.style.overflowY = "clip";
  const settling = steps.animate(
    [{ height: `${height}px` }, { height: `${steps.offsetHeight}px` }],
    { duration: 180, easing },
  );
  settling.onfinish = () => steps?.style.removeProperty("overflow-y");
  const grown = mainButton.offsetWidth - width;
  if (grown > 0)
    mainButton.animate(
      [
        { clipPath: `inset(0 0 0 ${grown}px round 8px)` },
        { clipPath: "inset(0 0 0 0 round 8px)" },
      ],
      { duration: 180, easing },
    );
};

const settle = async ({ siteKey, secretKey }) => {
  secret.entry = {
    siteKey,
    value: secretKey,
    error: "",
    revealed: false,
    busy: false,
  };
  await loadKeys();
};

if (app.createdKey) {
  created = { ...app.createdKey, at: performance.now() };
  app.createdKey = null;
  draft = {};
  settle(created);
  tick().then(() => mainButton?.focus());
}

async function submit() {
  error = "";
  projectInvalid = false;
  const title = projectName.trim();
  if (newProject && !title) {
    error = "Give the project a name.";
    projectInvalid = true;
    document.getElementById("newProjectName")?.focus();
    return;
  }
  if (newProject) {
    submitting = true;
    const made = await api("POST", "/projects", { name: title });
    if (!made?.project?.id) {
      submitting = false;
      error = made?.error || "Couldn't create the project. Try again.";
      return;
    }
    await loadKeys();
    submitting = false;
    draft = {};
    app.createKeyOpen = false;
    navigate({ view: "project", id: made.project.id });
    return;
  }
  const key = fields.read();
  if (!key) return;
  submitting = true;
  const res = await api("POST", "/keys", {
    ...key.body,
    ...(project && { project }),
  });
  if (!res?.siteKey || !res?.secretKey) {
    submitting = false;
    fields.fail(res?.error || "Couldn't create the key. Try again.");
    return;
  }
  submitting = false;
  draft = {};
  await arrive({
    ...res,
    at: performance.now(),
    name: key.name,
    summary: key.summary,
  });
  await settle(res);
  if (app.route.view === "project")
    navigate({ view: "key", siteKey: res.siteKey, tab: "activity" });
}
</script>

{#snippet trace()}<Splash land={LAND} origin={created?.at} />{/snippet}

<Dialog
  bind:open
  title={created ? "Your site key is ready!" : newProject ? "Create project" : "Create site key"}
  description={newProject && !created ? "Next, you create its first site key." : undefined}
  bare
  guard={!!created}
  overlay={created ? trace : undefined}
  onclose={close}
>
  <div bind:this={steps} class="relative grid">
  {#if created}
  <div class="col-start-1 row-start-1 min-w-0" in:step={{ from: 24, duration: 180 }}>
    <div class="flex flex-col items-center text-center">
      <SuccessMark class="-mx-7 w-[calc(100%+3.5rem)]!" height={176} delay={LAND} origin={created.at} />
      <h2 class="ck-in -mt-2 text-lg font-semibold text-balance" style:--d="120ms">Your site key is ready!</h2>
      <p class="ck-in mt-1 max-w-full truncate text-sm text-muted-foreground" style:--d="160ms" title="{created.name}, {created.summary}">
        <span class="font-medium text-foreground">{created.name}</span>, {created.summary.charAt(0).toLowerCase()}{created.summary.slice(1)}
      </p>
    </div>
    <dl class="ck-in mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border" style:--d="200ms">
      {#each [["site", "Site key", created.siteKey, created.siteKey], ["secret", "Secret key", created.secretKey, `${created.secretKey.slice(0, 9)}${"•".repeat(8)}`]] as [id, label, value, shown], i (id)}
        <div class="key relative flex h-11 min-w-0 items-center gap-3 ps-3.5 pe-3.5">
          <dt class="w-20 shrink-0 text-sm text-muted-foreground">{label}</dt>
          <dd class="flex min-w-0 flex-1 items-center gap-3">
            <code class="ck-write min-w-0 flex-1 truncate font-mono text-[13px]" style:--d="{260 + i * 80}ms" aria-label={shown === value ? undefined : `${label}, hidden`}>{shown}</code>
            <button
              type="button"
              class="shrink-0 cursor-pointer text-muted-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
              aria-label="Copy {label.toLowerCase()}"
              onclick={() => copy(value, id)}
            >
              <CopyCheck copied={receipts[id].copied} size={16} />
              <span class="sr-only" role="status">{receipts[id].copied ? "Copied" : ""}</span>
            </button>
          </dd>
        </div>
      {/each}
    </dl>
  </div>
  {:else}
    <form
      id="createKeyForm"
      class="col-start-1 row-start-1 flex min-w-0 flex-col gap-4"
      out:step={{ from: -24, duration: 140 }}
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div class="flex flex-col gap-1 pe-8" aria-hidden="true">
        <p class="text-[1.0625rem] leading-6 font-semibold text-balance">{newProject ? "Create project" : "Create site key"}</p>
        {#if newProject}<p class="text-sm text-pretty text-muted-foreground">Next, you create its first site key.</p>{/if}
      </div>
      {#if newProject}
        <Field label="Project name" for="newProjectName" error={projectInvalid ? error : ""}>
          <Input
            id="newProjectName"
            type="text"
            maxlength="80"
            autocomplete="off"
            placeholder="My shop"
            invalid={projectInvalid}
            aria-describedby={projectInvalid ? "newProjectName-error" : undefined}
            bind:value={projectName}
            oninput={() => {
              projectInvalid = false;
              error = "";
            }}
          />
        </Field>
      {/if}

      {#if newProject}
        {#if error && !projectInvalid}
          <p class="text-sm text-destructive" role="alert">{error}</p>
        {/if}
      {:else}
        <KeyFields bind:this={fields} id="newKey" draft={kept} />
      {/if}
    </form>
  {/if}
  </div>
  {#snippet footer()}
    <div class="flex flex-wrap-reverse justify-end gap-2 max-sm:*:flex-[1_1_8rem] sm:col-span-2">
      {#if created}
        <Button class="ck-in sm:flex-1" style="--d: 240ms" onclick={copyEnv}>
          <CopyCheck copied={receipts.env.copied} size={15} />
          Copy as .env
          <span class="sr-only" role="status">{receipts.env.copied ? "Copied" : ""}</span>
        </Button>
      {:else}
        <Button variant="ghost" onclick={cancel}>Cancel</Button>
      {/if}
      <Button
        variant="primary"
        class={created ? "sm:flex-1" : ""}
        bind:ref={mainButton}
        type={created ? "button" : "submit"}
        form={created ? undefined : "createKeyForm"}
        loading={submitting}
        onclick={created ? setUp : undefined}
      >
        {#key !!created}
          <span class:ck-in={created}>{created ? "Set up the widget" : newProject ? "Create project" : "Create site key"}</span>
        {/key}
      </Button>
    </div>
  {/snippet}
</Dialog>

<style>
  @media (prefers-reduced-motion: no-preference) {
    :global(.ck-in) {
      animation: ck-in 180ms var(--ease-out) var(--d, 0ms) both;
    }

    .ck-write {
      animation: ck-write 180ms var(--ease-out) var(--d) both;
    }
  }

  .key:active {
    background-color: var(--nav-active);
  }

  @media (hover: hover) {
    .key:hover:not(:active) {
      background-color: var(--nav-hover);
    }
  }

  @keyframes ck-in {
    from {
      opacity: 0;
      translate: 0 4px;
    }
  }

  @keyframes ck-write {
    from {
      clip-path: inset(0 100% 0 0);
    }
    to {
      clip-path: inset(0);
    }
  }
</style>
