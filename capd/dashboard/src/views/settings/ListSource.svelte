<script>
import {
  Button,
  Dialog,
  Input,
  Row,
  Select,
} from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { durationText } from "../../lib/duration.js";
import { remember } from "../../polish/settings-c/seen.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import Cadence from "./Cadence.svelte";

let { kind, settings = $bindable() } = $props();

const KINDS = {
  ip: {
    title: "VPN, datacenter and Tor IPs",
    hours: "ipListHours",
    usual: 24,
    example: "https://example.com/ips.txt",
    help: "A text file with one IP address or range per line.",
    lists: [
      ["vpnListUrl", "VPN IPs", "X4BNet"],
      ["datacenterListUrl", "Datacenter IPs", "X4BNet"],
      ["torListUrl", "Tor exits", "Tor Project"],
    ],
  },
  emails: {
    title: "Temporary email domains",
    hours: "disposableHours",
    usual: 168,
    example: "https://example.com/domains.txt",
    help: "A text file with one domain per line.",
    lists: [["disposableUrl", "List", "disposable-email-domains"]],
  },
};
const COMMON = { 24: "Every day", 168: "Every week", 720: "Every month" };
const every = (hours) =>
  COMMON[hours] ??
  (hours === 1 ? "Every hour" : `Every ${durationText(hours * 3600)}`);

const source = $derived(KINDS[kind]);
const hours = $derived(settings[source.hours] ?? source.usual);

let open = $state(false);
let picked = $state(0);
let own = $state({});
let urls = $state({});
let error = $state("");
let invalid = $state("");
let busy = $state(false);

const start = () => {
  picked = hours;
  urls = Object.fromEntries(
    source.lists.map(([field]) => [field, settings[field] ?? ""]),
  );
  own = Object.fromEntries(
    source.lists.map(([field]) => [field, settings[field] ? "own" : ""]),
  );
  error = invalid = "";
  open = true;
};

const point = (field, message) => {
  error = message;
  invalid = field;
  document.getElementById(`source-${field}`)?.focus();
};

const save = async (e) => {
  e.preventDefault();
  if (busy) return;
  error = invalid = "";
  const body = { [source.hours]: picked };
  for (const [field] of source.lists) {
    body[field] = own[field] ? urls[field].trim() : "";
    if (own[field] && !/^https?:\/\/[^\s@]+$/.test(body[field]))
      return point(field, `Enter a web address like ${source.example}.`);
  }
  busy = true;
  const r = await api("PUT", "/settings/server", body);
  busy = false;
  if (!r?.success)
    return point(r?.field, r?.error || "Couldn't save. Try again.");
  settings = remember("/settings/server", r.settings);
  open = false;
};
</script>

<span class="text-sm whitespace-nowrap text-muted-foreground max-sm:hidden">{every(hours)}</span>
<Button size="sm" aria-label="Edit {source.title}" onclick={start}>Edit</Button>

<Dialog bind:open title={source.title}>
  <form id="source-{kind}" class="flex flex-col divide-y divide-border" novalidate onsubmit={save}>
    <Cadence id="source-cadence" bind:hours={picked} />
    {#each source.lists as [field, label, builtIn] (field)}
      <div>
        <Row inline {label} for="source-from-{field}">
          <Select id="source-from-{field}" class="ms-3 shrink-0" options={[["", builtIn], ["own", "Your own list"]]} bind:value={own[field]} onchange={() => (error = invalid = "")} />
        </Row>
        <Unfold open={!!own[field]} class="pb-4">
          <Input id="source-{field}" type="url" inputmode="url" aria-label="Address of your own list, {label}" aria-describedby="source-help-{field}" placeholder={source.example} invalid={invalid === field} bind:value={urls[field]} oninput={() => (error = invalid = "")} />
          <p id="source-help-{field}" class="pt-1.5 text-xs text-muted-foreground">{source.help}</p>
        </Unfold>
      </div>
    {/each}
  </form>
  <Unfold open={!!error}><p class="pt-2 text-sm text-pretty text-destructive" role="alert">{error}</p></Unfold>
  {#snippet footer()}
    <Button onclick={() => (open = false)}>Cancel</Button>
    <Button type="submit" form="source-{kind}" variant="primary" loading={busy} progress="Checking the list">Save</Button>
  {/snippet}
</Dialog>
