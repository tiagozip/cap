<script>
import { Input, Row, Select } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { app, refreshSettings } from "../../lib/state.svelte.js";
import SaveBar from "../../polish/instance-settings/SaveBar.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import IpDatabase from "./IpDatabase.svelte";

const presets = [
  [
    "cloudflare",
    "Cloudflare",
    {
      ipHeader: "CF-Connecting-IP",
      countryHeader: "CF-IPCountry",
      asnHeader: "CF-IPOrg",
    },
  ],
  [
    "vercel",
    "Vercel",
    {
      ipHeader: "X-Forwarded-For",
      countryHeader: "X-Vercel-IP-Country",
      asnHeader: "",
    },
  ],
  [
    "nginx",
    "Nginx",
    {
      ipHeader: "X-Real-IP",
      countryHeader: "X-GeoIP2-Country",
      asnHeader: "X-GeoIP2-Org",
    },
  ],
  ["none", "No proxy", { ipHeader: "", countryHeader: "", asnHeader: "" }],
];

const initial = {
  ipHeader: app.settings.headers?.ipHeader || "",
  countryHeader: app.settings.headers?.countryHeader || "",
  asnHeader: app.settings.headers?.asnHeader || "",
};
let saved = $state(initial);
let form = $state({ ...initial });
let error = $state("");
let editing = $state(false);

const clean = $derived({
  ipHeader: form.ipHeader.trim(),
  countryHeader: form.countryHeader.trim(),
  asnHeader: form.asnHeader.trim(),
});
const dirty = $derived(Object.keys(clean).some((k) => clean[k] !== saved[k]));
const preset = $derived(
  presets.find(([, , p]) =>
    Object.keys(p).every((k) => p[k] === clean[k]),
  )?.[0],
);
const custom = $derived(editing || !preset);

const HEADER_NAMES = {
  ipHeader: ["Visitor IP header", "ip-header"],
  countryHeader: ["Country code header", "country-header"],
  asnHeader: ["Network header", "asn-header"],
};
const changes = $derived(
  Object.entries(HEADER_NAMES)
    .filter(([k]) => clean[k] !== saved[k])
    .map(([key, [label, target]]) => ({
      key,
      label,
      target: custom ? target : "proxy-preset",
      from: saved[key] || "None",
      to: clean[key] || "None",
    })),
);

const draft = () => [form, editing];
const restore = (kept) => {
  [form, editing] = kept;
};

const discard = () => {
  const kept = draft();
  error = "";
  form = { ...saved };
  editing = false;
  return () => restore(kept);
};

const save = async () => {
  error = "";
  if (Object.values(clean).some((name) => /[^!#$%&'*+.^_`|~\w-]/.test(name))) {
    error = "Header names can't contain spaces or colons.";
    editing = true;
    return false;
  }
  const sent = { ...clean };
  const res = await api("PUT", "/settings/headers", sent);
  if (!res?.success) {
    error = res?.error || "Couldn't save proxy settings";
    return false;
  }
  saved = sent;
  await refreshSettings();
};
</script>

<div class="flex flex-col divide-y divide-border">
  <Row inline label="Your proxy or CDN" for="proxy-preset">
    <Select
      id="proxy-preset"
      class="ms-3 shrink-0"
      options={[...presets.map(([id, label]) => [id, label]), ["custom", "Custom headers"]]}
      bind:value={
        () => (custom ? "custom" : preset),
        (v) => {
          editing = v === "custom";
          if (!editing) form = { ...presets.find(([id]) => id === v)[2] };
        }
      }
    />
  </Row>
  <Unfold nested open={custom}>
    <Row inline label="Visitor IP header" for="ip-header">
      <div class="ms-3 w-48"><Input id="ip-header" mono placeholder="CF-Connecting-IP" bind:value={form.ipHeader} /></div>
    </Row>
    <Row inline label="Country code header" for="country-header">
      <div class="ms-3 w-48"><Input id="country-header" mono placeholder="CF-IPCountry" bind:value={form.countryHeader} /></div>
    </Row>
    <Row inline label="Network header" for="asn-header" hint="The network number or name">
      <div class="ms-3 w-48"><Input id="asn-header" mono placeholder="CF-IPOrg" bind:value={form.asnHeader} /></div>
    </Row>
  </Unfold>

  <IpDatabase />
  <SaveBar section="ipdata" {dirty} {changes} {error} onsave={save} ondiscard={discard} {draft} onrestore={restore} />
</div>
