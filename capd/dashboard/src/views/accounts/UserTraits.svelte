<script>
import { Button, Menu, MenuItem } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { ago } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { app } from "../../lib/state.svelte.js";
import { factorLabel } from "./labels.js";
import { fullDate } from "./profile.js";
import Section from "./Section.svelte";

let { profile, facts } = $props();

const { siteKey } = app.key;
const TRAIT_KEY = `cap_profile_traits_${siteKey}`;
const DEFAULT_TRAITS = [
  "firstSeen",
  "countries",
  "emailDomain",
  "registeredAt",
  "mfa",
  "emailVerified",
];

const yesNo = (v) => (v == null ? "Unknown" : v ? "Yes" : "No");
const TRAITS = {
  countries: [
    "Countries",
    (p) =>
      p.countries.length
        ? p.countries
            .slice(0, 3)
            .map((c) => countryName(c.v) || c.v)
            .join(", ") +
          (p.countries.length > 3 ? ` and ${p.countries.length - 3} more` : "")
        : "None seen",
  ],
  emailDomain: ["Email domain", (p) => p.traits.emailDomain ?? "Not synced"],
  name: ["Name", (p) => p.traits.name ?? "Not synced"],
  registeredAt: [
    "Registered",
    (p) =>
      p.traits.registeredAt ? fullDate(p.traits.registeredAt) : "Not synced",
  ],
  firstSeen: ["First seen", (p) => fullDate(p.traits.firstSeen)],
  lastLogin: [
    "Last login",
    (p) => (p.traits.lastLogin ? ago(p.traits.lastLogin) : "Never seen"),
  ],
  lastActive: [
    "Last active",
    (p) => (p.traits.lastActive ? ago(p.traits.lastActive) : "Not synced"),
  ],
  mfa: ["Two-factor", (p) => yesNo(p.traits.mfa)],
  factors: [
    "Factors",
    (p) =>
      p.traits.factors.length
        ? p.traits.factors.map(factorLabel).join(", ")
        : "None synced",
  ],
  emailVerified: ["Email verified", (p) => yesNo(p.traits.emailVerified)],
  aliases: [
    "Emails and usernames",
    (p) => (p.traits.aliases ? `${p.traits.aliases} synced` : "Not synced"),
  ],
};

const readTraits = () => {
  try {
    const saved = JSON.parse(localStorage.getItem(TRAIT_KEY) ?? "null");
    if (Array.isArray(saved))
      return saved.filter((t) => TRAITS[t] || t.startsWith("custom:"));
  } catch {}
  return DEFAULT_TRAITS;
};

const traitOf = (t) => {
  if (TRAITS[t]) return TRAITS[t];
  const key = t.slice(7);
  return [
    key.replaceAll(/[_.-]/g, " ").replace(/^./, (c) => c.toUpperCase()),
    (p) => {
      const v = p.traits.custom?.[key];
      return v == null
        ? "Not synced"
        : typeof v === "boolean"
          ? yesNo(v)
          : String(v);
    },
  ];
};

let traits = $state(readTraits());
const saveTraits = (next) => {
  traits = next;
  try {
    localStorage.setItem(TRAIT_KEY, JSON.stringify(next));
  } catch {}
};

const known = $derived([
  ...Object.keys(TRAITS),
  ...Object.keys(profile.traits.custom ?? {}).map((k) => `custom:${k}`),
]);
</script>

<Section title="Profile">
  {#snippet aside()}
    <Menu width="w-52">
      {#snippet trigger(props)}
        <Button {...props} size="sm" variant="ghost" class="-me-2 pe-2">Fields<Icon name="down" size={13} /></Button>
      {/snippet}
      {#each known as t (t)}
        {@const on = traits.includes(t)}
        <MenuItem icon={on ? "check" : undefined} inset={!on} onselect={() => saveTraits(on ? traits.filter((x) => x !== t) : [...traits, t])}>{traitOf(t)[0]}</MenuItem>
      {/each}
    </Menu>
  {/snippet}
  {#snippet rows()}
    {#each traits as t (t)}
      {@const [label, value] = traitOf(t)}
      <dt class="truncate text-muted-foreground">{label}</dt>
      <dd class="truncate tabular-nums" title={value(profile)}>
        {#if t === "countries" && profile.countries.length}
          {#each profile.countries.slice(0, 3) as c, i (c.v)}{i ? ", " : ""}{#if flagUrl(c.v)}<img src={flagUrl(c.v)} alt="" width="16" height="12" class="-mt-0.5 me-1.5 inline h-3 w-4 rounded-[2px]" />{/if}{countryName(c.v) || c.v}{/each}{profile.countries.length > 3 ? ` and ${profile.countries.length - 3} more` : ""}
        {:else}{value(profile)}{/if}
      </dd>
    {/each}
  {/snippet}
  {@render facts(rows)}
</Section>
