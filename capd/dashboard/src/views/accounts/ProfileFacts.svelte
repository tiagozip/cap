<script>
import { ScoreRing } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { ago, compact } from "../../lib/format.js";
import { countryName, flagUrl } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import NetworkLogo from "../events/NetworkLogo.svelte";
import BlockStatus from "./BlockStatus.svelte";
import { byText, isKeyList } from "./blocking.svelte.js";
import ListMembership from "./ListMembership.svelte";
import { keep, recall } from "./place.js";
import {
  deviceName,
  fullDate,
  joinWords,
  plural,
  profilePath,
  shortWhen,
  spanText,
  userName,
} from "./profile.js";

let {
  kind,
  id,
  data,
  name,
  siteKey,
  range,
  block = null,
  note = null,
  onblock,
  onchange,
  onnetwork,
  children,
} = $props();

const SHORT_KINDS = {
  datacenter: "Datacenter or hosting",
  vpn: "VPN",
  tor: "Tor exit node",
  proxy: "Proxy",
};
const LIST_KINDS = { user: "account", device: "visitor", ip: "ip" };
const LINK =
  "-my-1 inline-block cursor-pointer rounded-sm py-1 text-start underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground";
const WORD = { suspect: "suspicious", fraud: "fraud", legit: "safe" };

const t = $derived(data.takeover ?? null);
const totals = $derived(data.totals);
const lists = $derived(
  (data.lists ?? []).filter((l) => !isKeyList(siteKey, l.id)),
);
const clusterPath = $derived(profilePath("cluster", id));
let cluster = $state.raw();

$effect(() => {
  if (kind !== "user") return;
  const asked = range;
  const key = `${clusterPath}|${asked}`;
  cluster = recall(key) ?? undefined;
  api("GET", `${clusterPath}${qs({ range: asked })}`).then((r) => {
    if (asked !== range) return;
    cluster = r?.id ? r : null;
    keep(key, cluster);
  });
});

$effect(() => {
  if (kind === "device" && data.accounts?.length)
    wantLabels(
      siteKey,
      data.accounts.map((a) => a.account),
    );
});

const linkTo = (to, value, text) => ({
  text,
  href: pageHref(profilePath(to, value)),
});
const placeOf = (countries) => {
  if (!countries?.length) return null;
  if (countries.length > 1)
    return plural(countries.length, "country", "countries");
  const [c] = countries;
  return [c.city, countryName(c.v) || c.v].filter(Boolean).join(", ");
};
const markLine = (h) =>
  [
    h.undo
      ? `Removed the ${WORD[h.undo] ?? h.undo} mark`
      : `Marked ${WORD[h.verdict] ?? h.verdict}`,
    ago(h.at),
    byText(h.by) && `by ${byText(h.by)}`,
    h.note && `– ${h.note}`,
  ]
    .filter(Boolean)
    .join(" ");
const userFacts = () => {
  const { lastLogin } = data.traits;
  const others = (cluster?.size ?? 1) - 1;
  return [
    {
      label: "Last seen",
      parts: [totals.last ? ago(totals.last) : "Never"],
    },
    t && {
      label: "Suspicious",
      parts: [spanText(t.first.ts, t.last.ts)],
    },
    t?.succeeded && {
      label: "Allowed",
      parts: [
        `${shortWhen.format(t.lastSuccess.ts)}, ${t.proved ? `code confirmed ${plural(t.proved, "time")} after` : "no code confirmed after"}`,
      ],
    },
    {
      label: "Last good login",
      parts: [lastLogin ? fullDate(lastLogin) : "Never seen"],
    },
    {
      label: "Linked to",
      parts: [
        others > 0
          ? linkTo("cluster", cluster.id, plural(others, "other user"))
          : cluster === undefined
            ? "\u00a0"
            : "Nobody",
      ],
    },
    data.reviewHistory?.length && {
      label: "Reviewed",
      lines: data.reviewHistory.slice(0, 6).map(markLine),
    },
    note && { label: "Note", parts: [note] },
  ].filter(Boolean);
};

const deviceFacts = () => {
  const out = [
    {
      label: "Browser",
      parts: [
        [deviceName(data.device), data.device?.platform]
          .filter(Boolean)
          .join(" / "),
      ],
    },
    { label: "Active", parts: [spanText(totals.first, totals.last)] },
  ];
  const got = data.accounts.filter(
    (a) => t?.succeeded && a.succeeded && (a.scores?.ato ?? 0) >= t.threshold,
  );
  if (got.length)
    out.push({
      label: "Logged in to",
      parts: [
        ...got
          .slice(0, 3)
          .flatMap((a, i) => [
            i ? ", " : "",
            linkTo(
              "user",
              a.account,
              userName(a.label ?? accountLabels[a.account], a.account, a.name),
            ),
          ]),
        got.length > 3 ? ` and ${plural(got.length - 3, "other")}` : "",
        `, latest ${shortWhen.format(t.lastSuccess.ts)}`,
      ],
      act: {
        label: `Ask ${got.length === 1 ? "them" : `all ${got.length}`} for a code`,
        title:
          "Their next login has to pass an email code, wherever it comes from.",
        run: () =>
          onblock(
            "challenge",
            got.map((a) => ({ kind: "user", value: a.account })),
            plural(got.length, "user"),
          ),
      },
    });
  if (data.trustedBy.length)
    out.push({
      label: "Trusted by",
      parts: [plural(data.trustedBy.length, "user")],
    });
  return out;
};

const ipFacts = () => {
  const { network, intel } = data;
  const as = network.asn && `AS${network.asn}`;
  return [
    (as || network.org) && {
      label: "Network",
      asn: network.asn,
      parts: [
        {
          text: [network.org, as].filter(Boolean).join(", "),
          run: as && onnetwork,
        },
      ],
    },
    network.country && {
      label: "Location",
      flag: flagUrl(network.country),
      parts: [placeOf([{ v: network.country, city: network.city }])],
    },
    {
      label: "Type",
      parts: [
        intel.kinds.length
          ? joinWords(intel.kinds.map((k) => SHORT_KINDS[k]))
          : network.org || network.asn
            ? "No VPN, Tor, proxy or datacenter"
            : "Unknown, add an IP database in Settings",
      ],
    },
    network.lists?.length && {
      label: "Network lists",
      parts: [joinWords(network.lists.map((l) => l.name))],
    },
    { label: "Active", parts: [spanText(totals.first, totals.last)] },
  ].filter(Boolean);
};

const clusterFacts = () =>
  [
    { label: "Risk", score: data.score, parts: [] },
    {
      label: "High risk",
      parts: [data.risky ? plural(data.risky, "user") : "Nobody"],
    },
    data.fresh && { label: "New", parts: [plural(data.fresh, "user")] },
    data.infra && { label: "Flagged", parts: [plural(data.infra, "IP")] },
    data.burst >= 3 && {
      label: "Signup burst",
      parts: [`${compact(data.burst)} in an hour`],
    },
    data.ring && { label: "Pattern", alert: true, parts: ["Likely ring"] },
    data.formed && {
      label: "Active",
      parts: [spanText(data.formed, data.last ?? data.formed)],
    },
  ].filter(Boolean);

const facts = $derived(
  {
    user: userFacts,
    device: deviceFacts,
    ip: ipFacts,
    cluster: clusterFacts,
  }[kind](),
);
</script>

{#if block}<BlockStatus {block} />{/if}
<dl class="grid grid-cols-[fit-content(7rem)_minmax(0,1fr)] gap-x-5 gap-y-1.5 text-[13px]/5">
  {#each facts as f, i (i)}
    <dt class="truncate text-muted-foreground">{f.label}</dt>
    <dd class="flex min-w-0 items-start gap-1.5 tabular-nums">
      {#if f.score != null}<ScoreRing value={f.score} label="Risk" size="xs" class="-my-0.5" />{/if}
      {#if f.alert}<Icon name="alert" size={14} class="mt-[3px] shrink-0 text-destructive" />{/if}
      {#if f.flag}<img src={f.flag} alt="" width="16" height="12" class="mt-1 h-3 w-4 shrink-0 rounded-[2px]" />{/if}
      {#if f.asn}<NetworkLogo asn={f.asn} />{/if}
      {#if f.lines}
        <span class="flex min-w-0 flex-col">{#each f.lines as line, j (j)}<span class="text-pretty">{line}</span>{/each}</span>
      {:else}
        <span class="min-w-0 wrap-anywhere {f.alert ? 'text-destructive' : ''}">{#each f.parts as part, j (j)}{#if typeof part === "string"}{part}{:else if part.href}<a href={part.href} class={LINK}>{part.text}</a>{:else if part.run}<button type="button" class={LINK} onclick={part.run}>{part.text}</button>{:else}{part.text}{/if}{/each}{#if f.act}<button type="button" class="{LINK} block font-medium" title={f.act.title} onclick={f.act.run}>{f.act.label}</button>{/if}</span>
      {/if}
    </dd>
  {/each}
  {#if lists.length}<dt class="py-0.5 text-muted-foreground">Lists</dt><dd><ListMembership {lists} kind={LIST_KINDS[kind]} value={id} {name} {onchange} /></dd>{/if}
  {@render children?.()}
</dl>
