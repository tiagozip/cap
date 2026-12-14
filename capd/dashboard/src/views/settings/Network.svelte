<script>
import { Row, Skeleton, Switch } from "../../components/cap/index.js";
import { TagInput } from "../../components/ui/index.js";
import { api } from "../../lib/api.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";

let stored = $state({ hosts: [], allowPrivate: false });
let form = $state({ hosts: [], allowPrivate: false });
let ready = $state(false);
let saving = $state(false);
let error = $state("");

const host = (v) => {
  const h = v
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  return /^[a-z0-9.-]+(:\d+)?$/.test(h) && h.includes(".") ? h : "";
};

const load = async () => {
  const s = await api("GET", "/settings/server");
  stored = {
    hosts: [...(s?.webBotAuthHosts ?? [])],
    allowPrivate: !!s?.webhookAllowPrivate,
  };
  form = { ...stored, hosts: [...stored.hosts] };
  ready = true;
};
load();

const dirty = $derived(
  form.hosts.join() !== stored.hosts.join() ||
    form.allowPrivate !== stored.allowPrivate,
);

const save = async () => {
  error = "";
  saving = true;
  const r = await api("PUT", "/settings/server", {
    webBotAuthHosts: form.hosts,
    webhookAllowPrivate: form.allowPrivate,
  });
  saving = false;
  if (!r?.success) {
    error = r?.error || "Couldn't save network settings";
    return false;
  }
  await load();
};
</script>

<Skeleton loading={!ready} label="Loading network settings">
  <div class="flex flex-col divide-y divide-border">
    <Row label="Hostnames for signed AI agents" for="bot-hosts" help="Cap also accepts any hostname you've signed in to the dashboard on.">
      <TagInput id="bot-hosts" class="@2xl/row:max-w-80" placeholder="cap.example.com" aria-label="Hostnames for signed AI agents" separators={[",", " "]} normalize={host} invalidMessage="Enter a hostname like cap.example.com." duplicateMessage="That hostname is already on the list." bind:value={form.hosts} />
    </Row>
    <Row label="Let webhooks and feeds reach private addresses" for="allow-private" help="For a service on your own network, such as n8n.">
      <Switch id="allow-private" bind:checked={form.allowPrivate} />
    </Row>
    <SaveBar {dirty} {saving} {error} label="Save network settings" onsave={save} ondiscard={() => (form = { ...stored, hosts: [...stored.hosts] })} />
  </div>
</Skeleton>
