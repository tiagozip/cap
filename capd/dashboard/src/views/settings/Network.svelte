<script>
import { Input, LoadError, Row, Switch } from "../../components/cap/index.js";
import { TagInput } from "../../components/ui/index.js";
import { toast } from "../../components/ui/toast.svelte.js";
import { api } from "../../lib/api.js";
import {
  listChange,
  onOff,
} from "../../polish/instance-settings/dirty.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import { serverSettings } from "../../polish/instance-settings/server.js";
import Ready from "../../polish/settings-c/Ready.svelte";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";

const LIST_URL =
  "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf";

let stored = $state({
  hosts: [],
  allowPrivate: false,
  updates: true,
  url: "",
  map: true,
  mapUrl: "",
});
let form = $state({
  hosts: [],
  allowPrivate: false,
  updates: true,
  url: "",
  map: true,
  mapUrl: "",
});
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
    loadError = s?.error || "Couldn't load network settings";
    return;
  }
  loadError = "";
  stored = {
    hosts: [...(s.webBotAuthHosts ?? [])],
    allowPrivate: !!s.webhookAllowPrivate,
    updates: s.disposableUpdates !== false,
    url: s.disposableUrl ?? "",
    map: s.eventMap !== false,
    mapUrl: s.eventMapUrl ?? "",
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
    form.url.trim() !== stored.url ||
    form.map !== stored.map ||
    form.mapUrl.trim() !== stored.mapUrl,
);

const changes = $derived(
  [
    form.hosts.join() !== stored.hosts.join() &&
      listChange(
        "hosts",
        "Hostnames for signed AI agents",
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
      label: "Update the temporary email list",
      target: "list-updates",
      from: onOff(stored.updates),
      to: onOff(form.updates),
    },
    form.url.trim() !== stored.url && {
      key: "url",
      label: "Temporary email list address",
      target: "list-url",
      from: stored.url || "Built in",
      to: form.url.trim() || "Built in",
    },
    form.map !== stored.map && {
      key: "map",
      label: "Show a map on events",
      target: "event-map",
      from: onOff(stored.map),
      to: onOff(form.map),
    },
    form.mapUrl.trim() !== stored.mapUrl && {
      key: "map-url",
      label: "Map style address",
      target: "event-map-url",
      from: stored.mapUrl || "OpenFreeMap",
      to: form.mapUrl.trim() || "OpenFreeMap",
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
  const url = form.url.trim();
  if (url && !/^https?:\/\/[^\s@]+$/.test(url)) {
    error = "Enter a web address like https://example.com/domains.txt.";
    form.updates = true;
    document.getElementById("list-url")?.focus();
    return false;
  }
  const mapUrl = form.mapUrl.trim();
  if (
    mapUrl &&
    !/^https?:\/\/([a-z0-9.-]+|\[[0-9a-f:.]+\])(:\d{1,5})?(\/\S*)?$/i.test(
      mapUrl,
    )
  ) {
    error = "Enter a web address like https://maps.example.com/style.json.";
    form.map = true;
    document.getElementById("event-map-url")?.focus();
    return false;
  }
  form.url = url;
  form.mapUrl = mapUrl;
  const mapHidden = !form.map;
  const mapMoved = form.map && (!stored.map || mapUrl !== stored.mapUrl);
  const sent = JSON.stringify(form);
  const r = await api("PUT", "/settings/server", {
    webBotAuthHosts: form.hosts,
    webhookAllowPrivate: form.allowPrivate,
    disposableUpdates: form.updates,
    disposableUrl: url,
    eventMap: form.map,
    eventMapUrl: mapUrl,
  });
  if (!r?.success) {
    error = r?.error || "Couldn't save network settings";
    return false;
  }
  if (mapHidden) window.CAP_PAGE = { ...window.CAP_PAGE, eventMap: false };
  if (mapMoved)
    toast.success("Reload the page to use the new map", {
      lifetime: 12_000,
      action: { label: "Reload page", run: () => location.reload() },
    });
  await load(sent);
};
</script>

<Ready form loading={!ready && !loadError} error={ready ? "" : loadError}>
  {#snippet errorMessage()}
    <LoadError message={loadError} onretry={() => load()} />
  {/snippet}
  <div class="flex flex-col divide-y divide-border">
    <Row label="Hostnames for signed AI agents" for="bot-hosts" help="Cap also accepts any hostname you've signed in to the dashboard on.">
      <TagInput id="bot-hosts" class="@2xl/row:max-w-80" placeholder="cap.example.com" aria-label="Hostnames for signed AI agents" separators={[",", " "]} normalize={host} invalidMessage="Enter a hostname like cap.example.com." duplicateMessage="That hostname is already on the list." bind:value={form.hosts} />
    </Row>
    <Row label="Let webhooks and feeds reach private addresses" for="allow-private">
      <Switch id="allow-private" bind:checked={form.allowPrivate} />
    </Row>
    <Row label="Update the temporary email list every week" for="list-updates">
      <Switch id="list-updates" bind:checked={form.updates} />
    </Row>
    <Unfold nested open={form.updates}>
      <Row label="Download the list from" for="list-url" help="A text file with one domain per line.">
        <Input id="list-url" class="@2xl/row:max-w-80" type="url" inputmode="url" placeholder={LIST_URL} bind:value={form.url} />
      </Row>
    </Unfold>
    <Row label="Show a map on events" for="event-map" help={form.mapUrl.trim() ? undefined : "Your browser loads the visitor's area from OpenFreeMap."}>
      <Switch id="event-map" bind:checked={form.map} />
    </Row>
    <Unfold nested open={form.map}>
      <Row label="Map style address" for="event-map-url">
        <Input id="event-map-url" class="@2xl/row:max-w-80" type="url" inputmode="url" placeholder="https://tiles.openfreemap.org/styles/positron" bind:value={form.mapUrl} />
      </Row>
    </Unfold>
    <SaveBar section="network" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
  </div>
</Ready>
