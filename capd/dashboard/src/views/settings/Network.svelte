<script>
import { LoadError, Row, Switch } from "../../components/cap/index.js";
import { TagInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import {
  listChange,
  onOff,
} from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import { serverSettings } from "../../polish/instance-settings/server.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import ListSource from "./ListSource.svelte";

let { part } = $props();

let stored = $state({
  hosts: [],
  allowPrivate: false,
  updates: true,
  ipLists: true,
});
let form = $state({
  hosts: [],
  allowPrivate: false,
  updates: true,
  ipLists: true,
});
let settings = $state.raw({});
let ready = $state(false);
let error = $state("");
let loadError = $state("");

const host = (v) => {
  const h = v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  return /^[a-z0-9.-]+(:\d+)?$/.test(h) && h.includes(".") ? h : "";
};

const load = async (sent = JSON.stringify(form)) => {
  const s = await serverSettings();
  if (s && !s.error) remember("/settings/server", s);
  show(s, sent);
};
const show = (s, sent = JSON.stringify(form)) => {
  if (!s || s.error) {
    loadError = s?.error || "Couldn't load these settings";
    return;
  }
  loadError = "";
  settings = s;
  stored = {
    hosts: [...(s.webBotAuthHosts ?? [])],
    allowPrivate: !!s.webhookAllowPrivate,
    updates: s.disposableUpdates !== false,
    ipLists: s.ipListUpdates !== false,
  };
  if (JSON.stringify(form) === sent)
    form = { ...stored, hosts: [...stored.hosts] };
  ready = true;
};
if (recall("/settings/server")) show(recall("/settings/server"));
load();

const dirty = $derived(
  form.hosts.join() !== stored.hosts.join() ||
    form.allowPrivate !== stored.allowPrivate ||
    form.updates !== stored.updates ||
    form.ipLists !== stored.ipLists,
);

const changes = $derived(
  [
    form.hosts.join() !== stored.hosts.join() &&
      listChange(
        "hosts",
        "Extra hostnames for signed AI agents",
        "bot-hosts",
        stored.hosts,
        form.hosts,
        "None",
      ),
    form.allowPrivate !== stored.allowPrivate && {
      key: "private",
      label: "Reach private addresses",
      target: "allow-private",
      from: onOff(stored.allowPrivate),
      to: onOff(form.allowPrivate),
    },
    form.updates !== stored.updates && {
      key: "updates",
      label: "Update temporary email domains",
      target: "list-updates",
      from: onOff(stored.updates),
      to: onOff(form.updates),
    },
    form.ipLists !== stored.ipLists && {
      key: "ipLists",
      label: "Update VPN, datacenter and Tor IPs",
      target: "ip-lists",
      from: onOff(stored.ipLists),
      to: onOff(form.ipLists),
    },
  ].filter(Boolean),
);

const draft = () => form;
const restore = (kept) => {
  form = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  form = { ...stored, hosts: [...stored.hosts] };
  return () => restore(kept);
};

const save = async () => {
  error = "";
  const sent = JSON.stringify(form);
  const r = await api(
    "PUT",
    "/settings/server",
    {
      agents: { webBotAuthHosts: form.hosts },
      addresses: { webhookAllowPrivate: form.allowPrivate },
      iplists: { ipListUpdates: form.ipLists },
      emails: { disposableUpdates: form.updates },
    }[part],
  );
  if (!r?.success) {
    error = r?.error || "Couldn't save these settings";
    return false;
  }
  await load(sent);
};
</script>

<Ready form loading={!ready && !loadError} error={ready ? "" : loadError}>
  {#snippet errorMessage()}
    <LoadError what="these settings" message={loadError} onretry={() => load()} />
  {/snippet}
  <div class="flex flex-col divide-y divide-border">
    {#if part === "agents"}
    <Row label="Extra hostnames for signed AI agents" for="bot-hosts" hint="Cap also accepts any hostname you've signed in to the dashboard on.">
      <TagInput id="bot-hosts" class="@2xl/row:max-w-80" placeholder="cap.example.com" aria-label="Extra hostnames for signed AI agents" separators={[",", " "]} normalize={host} invalidMessage="Enter a hostname like cap.example.com." duplicateMessage="That hostname is already on the list." bind:value={form.hosts} />
    </Row>
    {:else if part === "addresses"}
    <Row label="Let webhooks and feeds reach private addresses" for="allow-private">
      <Switch id="allow-private" bind:checked={form.allowPrivate} />
    </Row>
    {:else if part === "iplists"}
    <Row inline label="Update VPN, datacenter and Tor IPs" for="ip-lists">
      <div class="ms-3 flex items-center gap-3">
        {#if form.ipLists}<ListSource kind="ip" bind:settings />{/if}
        <Switch id="ip-lists" bind:checked={form.ipLists} />
      </div>
    </Row>
    {:else}
    <Row inline label="Update temporary email domains" for="list-updates">
      <div class="ms-3 flex items-center gap-3">
        {#if form.updates}<ListSource kind="emails" bind:settings />{/if}
        <Switch id="list-updates" bind:checked={form.updates} />
      </div>
    </Row>
    {/if}
    <SaveBar section={part} {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
  </div>
</Ready>
