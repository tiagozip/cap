<script>
import {
  Button,
  CopyText,
  Dialog,
  Group,
  Icon,
  Input,
  Row,
  Select,
} from "../../components/cap/index.js";
import { api, url } from "../../lib/api.js";
import {
  app,
  loadKeys,
  navigate,
  pageHref,
  projectOf,
} from "../../lib/state.svelte.js";
import { toast } from "../../lib/ui.svelte.js";

const project = $derived(
  projectOf(app.key.siteKey) ?? {
    id: app.key.siteKey,
    name: app.key.name,
    keys: [{ siteKey: app.key.siteKey, name: app.key.name }],
  },
);

let name = $state(projectOf(app.key.siteKey)?.name ?? app.key.name ?? "");
let renaming = $state(false);
let nameError = $state("");

let moving = $state(false);
let pick = $state("");
let busy = $state(false);

const outside = $derived(
  app.projects
    .filter((p) => p.id !== project.id)
    .flatMap((p) =>
      p.keys.filter((k) => p.keys.length === 1 || k.siteKey !== p.id),
    ),
);

const mcpUrl = $derived(
  `${url("mcp")}?project=${encodeURIComponent(project.id)}`,
);

const picked = $derived(outside.find((k) => k.siteKey === pick));

async function rename(e) {
  e.preventDefault();
  const next = name.trim();
  if (!next) {
    nameError = "Give this project a name.";
    document.getElementById("cfgProjectName")?.focus();
    return;
  }
  if (next === project.name || renaming) return;
  renaming = true;
  const res = await api("PATCH", `/projects/${project.id}`, { name: next });
  renaming = false;
  if (res?.error) {
    toast(res.error, "error");
    return;
  }
  await loadKeys();
  toast("Project renamed");
}

const openMove = () => {
  pick = outside[0]?.siteKey ?? "";
  moving = true;
};

async function move() {
  const key = picked;
  if (!key || busy) return;
  busy = true;
  const res = await api("POST", `/projects/${project.id}/keys`, {
    siteKey: key.siteKey,
    discard: true,
  });
  busy = false;
  if (!res || res.error) {
    toast(res?.error || "Couldn't move the key", "error");
    return;
  }
  moving = false;
  await loadKeys();
  toast(`Moved ${key.name || key.siteKey} here`);
}

const addKey = () => {
  app.createKeyProject = project.id;
  app.createKeyOpen = true;
};
</script>

<Group id="cfgProject" title="Project">
  <Row label="Project name" for="cfgProjectName" wide>
    <form class="flex w-full flex-col gap-1.5 @2xl/row:max-w-sm" novalidate onsubmit={rename}>
      <div class="flex gap-2">
        <Input
          id="cfgProjectName"
          type="text"
          maxlength="600"
          autocomplete="off"
          class="flex-1"
          invalid={!!nameError}
          aria-describedby={nameError ? "cfgProjectName-error" : undefined}
          bind:value={name}
          oninput={() => (nameError = "")}
        />
        {#if name.trim() !== project.name}
          <Button type="submit" disabled={renaming}>Rename</Button>
        {/if}
      </div>
      {#if nameError}<p id="cfgProjectName-error" class="text-sm text-destructive">{nameError}</p>{/if}
    </form>
  </Row>
  <Row label="Keys" help="Keys in a project share accounts." wide>
    <ul class="flex flex-col gap-px">
      {#each project.keys as k (k.siteKey)}
        <li>
          <a
            href={pageHref(`/keys/${k.siteKey}/configuration`)}
            class="trail flex h-9 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-muted"
            aria-current={k.siteKey === app.key.siteKey ? "page" : undefined}
            onclick={(e) => {
              e.preventDefault();
              navigate({ view: "key", siteKey: k.siteKey, tab: "configuration" });
            }}
          >
            <Icon name="key" size={16} class="shrink-0 text-faint-foreground" />
            <span class="min-w-0 flex-1 truncate" title={k.name}>{k.name || k.siteKey}</span>
            {#if k.siteKey === app.key.siteKey}<span class="shrink-0 text-xs text-muted-foreground">This key</span>{/if}
          </a>
        </li>
      {/each}
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button size="sm" onclick={addKey}>
        <Icon name="plus" size={14} />
        Add a key
      </Button>
      {#if outside.length}
        <Button size="sm" onclick={openMove}>Move a key here</Button>
      {/if}
    </div>
  </Row>
  <Row label="Connect an agent" help="Agents that connect here only see this project." wide>
    <div class="w-full @2xl/row:max-w-md">
      <CopyText value={mcpUrl} label="Copy MCP URL" />
    </div>
  </Row>
</Group>

<Dialog
  bind:open={moving}
  title="Move a key here?"
  description={picked ? `${picked.name || picked.siteKey} starts sharing this project's accounts. Its own account data is deleted for good.` : ""}
>
  <label class="flex flex-col gap-1.5 text-sm font-medium">
    Key
    <Select
      class="w-full"
      options={outside.map((k) => [k.siteKey, k.name || k.siteKey])}
      bind:value={pick}
    />
  </label>
  {#snippet footer()}
    <Button disabled={busy} onclick={() => (moving = false)}>Cancel</Button>
    <Button variant="danger" aria-busy={busy} disabled={busy || !picked} onclick={move}>Move and delete data</Button>
  {/snippet}
</Dialog>
