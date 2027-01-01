<script module>
let draft = {};
</script>

<script>
import { tick } from "svelte";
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
import Cap from "./login/Cap.svelte";

let fields = $state(null);
const kept = draft;
let error = $state("");
let submitting = $state(false);
let created = $state(null);
let mainButton = $state(null);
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
let made = $state(null);
let naming = $state(newProject);
let keyDraft = $state.raw(kept);

const LAND = 320;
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

const close = async () => {
  draft = created ? {} : { ...keyDraft, ...fields?.snapshot(), projectName };
  app.createKeyOpen = false;
  if (created) {
    navigate({ view: "key", siteKey: created.siteKey });
    return;
  }
  if (!made) return;
  draft = {};
  await loadKeys();
  navigate({ view: "project", id: made.id });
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
  created = result;
  await tick();
  mainButton?.focus({ preventScroll: true });
};

const back = () => {
  error = "";
  keyDraft = fields.snapshot();
  naming = true;
};

const next = () => {
  error = "";
  if (!projectName.trim()) {
    error = "Give the project a name.";
    projectInvalid = true;
    document.getElementById("newProjectName")?.focus();
    return;
  }
  naming = false;
};

const makeProject = async () => {
  const name = projectName.trim();
  if (made?.name === name) return "";
  const res = made
    ? await api("PATCH", `/projects/${made.id}`, { name })
    : await api("POST", "/projects", { name });
  if (!res || res.error || (!made && !res.project?.id))
    return res?.error || "Couldn't create the project. Try again.";
  made = { id: made?.id ?? res.project.id, name };
  return "";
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
  if (submitting) return;
  if (naming) {
    next();
    return;
  }
  const key = fields.read();
  if (!key) return;
  submitting = true;
  const problem = newProject ? await makeProject() : "";
  if (problem) {
    submitting = false;
    fields.fail(problem);
    return;
  }
  const into = made?.id ?? project;
  const res = await api("POST", "/keys", {
    ...key.body,
    ...(into && { project: into }),
  });
  submitting = false;
  if (!res?.siteKey || !res?.secretKey) {
    fields.fail(res?.error || "Couldn't create the key. Try again.");
    return;
  }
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

const step = $derived(created ? 2 : naming ? 0 : 1);
const title = $derived(
  created
    ? "Your site key is ready!"
    : naming
      ? "Create a project"
      : newProject
        ? `Add a site key to ${projectName.trim()}`
        : "Create a site key",
);
</script>

{#snippet trace()}<Splash land={LAND} origin={created?.at} />{/snippet}

<Dialog
  bind:open
  {title}
  {step}
  bare
  guard={!!created}
  overlay={created ? trace : undefined}
  onclose={close}
>
  {#if created}
  <div class="min-w-0">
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
      class="flex min-w-0 flex-col pb-1"
      novalidate
      onsubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div data-hold class="mb-3 self-center" style:--cap="3.5rem"><Cap /></div>
      <h2 class="mb-5 line-clamp-2 px-6 text-center text-lg font-semibold text-balance wrap-anywhere" aria-hidden="true">{title}</h2>
      <div class="flex flex-col gap-4">
        {#if naming}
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
        {:else}
          <KeyFields bind:this={fields} id="newKey" draft={keyDraft} />
        {/if}
      </div>
    </form>
  {/if}
  {#snippet footer()}
    {#if created}
      <Button class="ck-in" style="--d: 240ms" onclick={copyEnv}>
        <CopyCheck copied={receipts.env.copied} size={15} />
        Copy as .env
        <span class="sr-only" role="status">{receipts.env.copied ? "Copied" : ""}</span>
      </Button>
      <Button variant="primary" bind:ref={mainButton} onclick={setUp}>Set up the widget</Button>
    {:else}
      {#if newProject && !naming}
        <Button disabled={submitting} onclick={back}>Back</Button>
      {:else}
        <Button onclick={cancel}>Cancel</Button>
      {/if}
      <Button variant="primary" type="submit" form="createKeyForm" loading={submitting}>{naming ? "Continue" : "Create site key"}</Button>
    {/if}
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
