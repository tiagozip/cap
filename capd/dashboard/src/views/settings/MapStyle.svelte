<script>
import { Input, LoadError, Row, toast } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { serverSettings } from "../../polish/instance-settings/server.js";
import { recall, remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { needsReload, useEventMap } from "../events/event-map.svelte.js";
import { mapStyle } from "../events/map-styles.js";
import MapStyleMenu from "./MapStyleMenu.svelte";

const ADDRESS =
  /^https?:\/\/([a-z0-9.-]+|\[[0-9a-f:.]+\])(:\d{1,5})?(\/\S*)?$/i;

let stored = null;
let shown = $state(true);
let url = $state("");
let own = $state(false);
let ready = $state(false);
let invalid = $state(false);
let loadError = $state("");

const apply = (settings) => {
  stored = {
    eventMap: settings.eventMap !== false,
    eventMapUrl: settings.eventMapUrl ?? "",
  };
  shown = stored.eventMap;
  url = stored.eventMapUrl;
  own = !mapStyle(url);
  invalid = false;
  ready = true;
};

const load = async () => {
  loadError = "";
  const settings = await serverSettings();
  if (settings && !settings.error)
    apply(remember("/settings/server", settings));
  else if (!ready) loadError = settings?.error || "Couldn't load the map style";
};
if (recall("/settings/server")) apply(recall("/settings/server"));
load();

const put = async (next) => {
  const res = await api("PUT", "/settings/server", next);
  if (!res?.success) {
    toast.error(res?.error || "Couldn't save the map style");
    apply(stored);
    return;
  }
  const before = stored;
  const kept = recall("/settings/server");
  if (kept) remember("/settings/server", { ...kept, ...next });
  apply(next);
  if (next.eventMap && needsReload(next.eventMapUrl)) {
    toast.success("Reload the page to use the new map", {
      lifetime: 12_000,
      action: { label: "Reload page", run: () => location.reload() },
    });
    return;
  }
  useEventMap(next.eventMap, next.eventMapUrl);
  toast.success("Map style updated", {
    action: { label: "Undo", run: () => put(before) },
  });
};

const save = () => {
  const address = url.trim();
  invalid = false;
  if (shown && own && !ADDRESS.test(address)) {
    invalid = !!address;
    return;
  }
  const next = {
    eventMap: shown,
    eventMapUrl: shown ? address : stored.eventMapUrl,
  };
  if (
    next.eventMap === stored.eventMap &&
    next.eventMapUrl === stored.eventMapUrl
  )
    return;
  put(next);
};
</script>

<Row label="Map style" for="event-map" inline>
  {#if loadError}
    <LoadError what="the map style" message={loadError} onretry={load} />
  {:else}
    <MapStyleMenu id="event-map" disabled={!ready} bind:shown bind:url bind:own onpick={save} />
  {/if}
</Row>
<Unfold nested open={ready && shown && own}>
  <Row label="Map style address" for="event-map-url" help="A MapLibre style.">
    <Input id="event-map-url" class="@2xl/row:max-w-80" type="url" inputmode="url" placeholder="https://maps.example.com/style.json" aria-invalid={invalid || undefined} bind:value={url} oninput={() => (invalid = false)} onchange={save} onkeydown={(e) => e.key === "Enter" && save()} aria-describedby={invalid ? "event-map-url-error" : undefined} />
    {#snippet below()}
      <Unfold open={invalid}><p id="event-map-url-error" class="pt-1.5 text-sm text-destructive">Enter a web address like https://maps.example.com/style.json.</p></Unfold>
    {/snippet}
  </Row>
</Unfold>
