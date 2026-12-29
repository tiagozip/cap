<script>
import {
  Button,
  CopyText,
  Field,
  Input,
  LoadError,
  Row,
  Segmented,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { toast } from "../../lib/ui.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Ready from "../../polish/settings-c/Ready.svelte";
import Swap from "../../polish/settings-c/Swap.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

let loaded = $state(null);
let loadError = $state("");
let mode = $state("off");
let header = $state("X-Cap-Proxy-Secret");
let secret = $state("");
let error = $state("");
let rotating = $state(false);
let confirming = $state(false);
let confirmTimer;

const load = async () => {
  const res = await api("GET", "/settings/proxy-auth");
  if (!res || res.error || !["off", "allow", "require"].includes(res.mode)) {
    loadError = res?.error || "Couldn't load proxy sign-in settings";
    return;
  }
  loadError = "";
  show(remember("/settings/proxy-auth", res));
};
const show = (res) => {
  const keep = dirty;
  loaded = res;
  if (keep) return;
  mode = res.mode;
  header = res.header;
};

const cleanHeader = $derived(header.trim() || "X-Cap-Proxy-Secret");
const dirty = $derived(
  !!loaded && (mode !== loaded.mode || cleanHeader !== loaded.header),
);

if (recall("/settings/proxy-auth")) show(recall("/settings/proxy-auth"));
load();

const MODES = [
  ["off", "Off"],
  ["allow", "Proxy or admin key"],
  ["require", "Proxy only"],
];
const modeName = (id) => MODES.find(([m]) => m === id)?.[1];

const changes = $derived(
  loaded
    ? [
        mode !== loaded.mode && {
          key: "mode",
          label: "Sign in through a proxy",
          target: "settings-proxy",
          from: modeName(loaded.mode),
          to: modeName(mode),
        },
        cleanHeader !== loaded.header && {
          key: "header",
          label: "Header name",
          target: "proxy-header",
          from: loaded.header,
          to: cleanHeader,
        },
      ].filter(Boolean)
    : [],
);

const draft = () => [mode, header];
const restore = (kept) => {
  [mode, header] = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  mode = loaded.mode;
  header = loaded.header;
  return () => restore(kept);
};

const save = async () => {
  error = "";
  const res = await api("PUT", "/settings/proxy-auth", {
    mode,
    header: cleanHeader,
  });
  if (!res?.success) {
    error = res?.error || "Couldn't save proxy sign-in";
    return false;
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

<Ready form loading={!loaded && !loadError} error={loaded ? "" : loadError}>
{#snippet errorMessage()}
  <LoadError message={loadError} onretry={load} />
{/snippet}
<div class="proxy-settings flex min-w-0 flex-col divide-y divide-border">
  <Row label="Sign in through a proxy">
    <Segmented
      class="self-start @2xl/row:self-auto"
      label="Proxy sign-in"
      bind:value={mode}
      options={MODES}
    />
    {#snippet below()}
      <Unfold open={mode === "require"}>
        <p class="text-sm text-pretty text-muted-foreground @2xl/row:text-end">The admin key stops working on the sign-in page, and every dashboard request needs the header. API keys keep working.</p>
      </Unfold>
    {/snippet}
  </Row>

  <Unfold nested open={mode !== "off"}>
  <Row label="Header and secret">
    <div class="flex w-full flex-col @2xl/row:max-w-sm">
      <Field label="Header name" for="proxy-header">
        <Input id="proxy-header" mono placeholder="X-Cap-Proxy-Secret" bind:value={header} />
      </Field>
      <Unfold open={!!secret}>
        <Swap key={secret} class="pt-4">
          <div class="flex flex-col gap-4">
            <Field label="Secret" for="proxy-secret" help="Copy it now. Cap only keeps a hash, so you can't see it again.">
              <CopyText value={secret} label="Copy secret" secret />
            </Field>
            <div class="flex flex-col gap-1.5">
              <p class="text-sm font-medium">Caddy example</p>
              <CopyText value={`header_up ${cleanHeader} ${secret}`} label="Copy Caddy line" secret />
            </div>
          </div>
        </Swap>
      </Unfold>
      <div class="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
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
    </div>
  </Row>
  </Unfold>
  <SaveBar section="proxy" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
</div>
</Ready>
