<script>
import { pawName } from "../../../../src/policy/pawname.js";
import Icon from "../../components/Icon.svelte";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { api, qs } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { countryName } from "../../lib/geo.js";
import { pageHref } from "../../lib/state.svelte.js";
import { lowerLabel, signalName } from "../explore/fields.js";
import { blockOf } from "./blocking.svelte.js";
import EntityHeader from "./entity/EntityHeader.svelte";
import StatStrip from "./entity/StatStrip.svelte";
import Pawprint from "./Pawprint.svelte";
import {
  fullDate,
  joinWords,
  plural,
  SCORES,
  shortWhen,
  spanText,
  userName,
} from "./profile.js";

let {
  kind,
  data,
  name,
  title = name,
  id = null,
  idLabel = "ID",
  subtitle = null,
  avatar = undefined,
  avatarSrc = null,
  icon = null,
  copy = null,
  device = null,
  meta,
  status,
  toolbar,
  siteKey,
  range,
  rangeLong,
  block = null,
  trustCount = 0,
  cluster = null,
  onblock,
  onsafe,
  onrevoke,
  onjump,
  extra = [],
  suggested = $bindable([]),
} = $props();

const KINDS = {
  datacenter: "a datacenter or hosting network",
  vpn: "a VPN",
  tor: "a Tor exit node",
  proxy: "a proxy",
};

const SHORT_KINDS = {
  datacenter: "Datacenter or hosting",
  vpn: "VPN",
  tor: "Tor exit node",
  proxy: "Proxy",
};

const ipTail = (org) => {
  const tail = [org, placeOf(data.countries)].filter(Boolean).join(", ");
  return tail ? [`, ${tail}`] : [];
};
const score = (id) => data.scores?.[id]?.latest ?? null;
const ato = $derived(score("account_takeover"));
const abuse = $derived(score("account_abuse"));
const bot = $derived(score("bot"));
const top = $derived(Math.max(ato ?? 0, abuse ?? 0, bot ?? 0));
const t = $derived(data.takeover ?? null);
const totals = $derived(data.totals);
const outcomes = $derived(
  data.facets?.outcomes ?? {
    challenge: totals.challenged,
    block: totals.blocked,
  },
);

let reach = $state({});
$effect(() => {
  if (kind !== "user") return;
  const fps = (t?.devices ?? []).slice(0, 2).map((d) => d.v);
  const asked = range;
  for (const fp of fps)
    api("GET", `/keys/${siteKey}/devices/${fp}${qs({ range: asked })}`).then(
      (r) => {
        if (r?.fp && asked === range) reach = { ...reach, [fp]: r };
      },
    );
});

$effect(() => {
  if (kind === "device" && data.accounts?.length)
    wantLabels(
      siteKey,
      data.accounts.map((a) => a.account),
    );
});

const deviceHref = (fp) => pageHref(`/keys/${siteKey}/devices/${fp}`);
const userHref = (a) => pageHref(`/keys/${siteKey}/users/${a}`);
const ipHref = (ip) =>
  pageHref(`/keys/${siteKey}/ips/${encodeURIComponent(ip)}`);

const placeOf = (countries) => {
  if (!countries?.length) return null;
  if (countries.length === 1) {
    const c = countries[0];
    return [c.city, countryName(c.v) || c.v].filter(Boolean).join(", ");
  }
  return plural(countries.length, "country", "countries");
};

const verdict = $derived.by(() => {
  if (kind === "user") {
    if (t?.succeeded)
      return [
        "destructive",
        "alert",
        "Someone else may have signed in to this account",
      ];
    if (t)
      return [
        "warning",
        "alert",
        "Someone is trying to sign in to this account, and nobody got in",
      ];
    if ((abuse ?? 0) >= 70)
      return ["destructive", "alert", "This looks like a fake or bulk account"];
    if ((bot ?? 0) >= 70)
      return [
        "warning",
        "alert",
        "A script, not a person, is driving this account",
      ];
    if (cluster?.size > 1)
      return [
        "warning",
        "alert",
        `This account signs in like ${plural(cluster.size - 1, "other account")}`,
      ];
  }
  if (kind === "device") {
    if (t?.succeeded)
      return [
        "destructive",
        "alert",
        "This device got into accounts that aren't its own",
      ];
    if (t && totals.accounts > 1)
      return [
        "warning",
        "alert",
        `This device is trying ${plural(totals.accounts, "account")}, and none got in`,
      ];
    if (t)
      return [
        "warning",
        "alert",
        "Risky logins came from this device, and none got in",
      ];
    if ((abuse ?? 0) >= 70)
      return [
        "destructive",
        "alert",
        "This device is making fake or bulk accounts",
      ];
    if ((bot ?? 0) >= 70)
      return ["warning", "alert", "This device looks automated"];
    if (data.multipleAccounts)
      return [
        "muted",
        "info",
        top >= 40
          ? "Shared by several users, and some of their activity is unusual"
          : "Shared by several users, and nothing unusual",
      ];
  }
  if (kind === "ip") {
    const users = data.accounts.length;
    if (users >= 5 && totals.failed >= 10)
      return [
        "destructive",
        "alert",
        `${plural(users, "account")} were tried from this IP`,
      ];
    if (data.intel.kinds.length && top >= 40)
      return [
        "warning",
        "alert",
        `Risky logins came from ${KINDS[data.intel.kinds[0]]}`,
      ];
    if (data.sharedByUsers)
      return [
        "muted",
        "info",
        top >= 40
          ? "Shared by several users, and some of their activity is unusual"
          : "Shared by several users, and nothing unusual",
      ];
  }
  if (top >= 40)
    return [
      "warning",
      "info",
      "Some activity here is unusual, but nothing stands out",
    ];
  return ["success", "check", `Nothing unusual in ${rangeLong}`];
});

const TONE = {
  destructive: "text-destructive",
  warning: "text-warning-ink",
  success: "text-success-ink",
  muted: "text-muted-foreground",
};

const facts = $derived.by(() => {
  const out = [];
  if (kind === "user" && t) {
    out.push(["When", [spanText(t.first.ts, t.last.ts)]]);
    const where = [
      t.networks.length === 1
        ? t.networks[0].v
        : t.networks.length > 1 && plural(t.networks.length, "network"),
      placeOf(t.countries),
    ].filter(Boolean);
    if (t.devices.length === 1) {
      const d = t.devices[0];
      const seen = reach[d.v];
      const linked = cluster?.size > 1;
      out.push([
        "Device",
        [
          {
            device: { ...d, fp: d.v },
            href: deviceHref(d.v),
          },
          seen?.totals.accounts > 1
            ? linked
              ? ` with ${plural(seen.totals.failed, "failed login")} in total`
              : ` tried ${plural(seen.totals.accounts - 1, "other account")} with ${plural(seen.totals.failed, "failed login")}`
            : "",
        ],
      ]);
    } else if (t.devices.length > 1)
      out.push(["Devices", [plural(t.devices.length, "device")]]);
    if (where.length) out.push(["Network", [where.join(", ")]]);
    if (t.succeeded)
      out.push([
        "Got in",
        [
          `${shortWhen.format(t.lastSuccess.ts)}, ${t.proved ? `code confirmed ${plural(t.proved, "time")} after` : "no code confirmed after"}`,
        ],
      ]);
    else
      out.push([
        "Last good login",
        [
          data.traits.lastLogin
            ? `${fullDate(data.traits.lastLogin)}, ${data.traits.lastLogin > t.last.ts ? "after this" : "before this"}`
            : "None seen",
        ],
      ]);
  } else if (kind === "user") {
    const d =
      data.linked?.devices?.length === 1 ? data.linked.devices[0] : null;
    if (d)
      out.push([
        "Device",
        [
          {
            device: d,
            href: deviceHref(d.fp),
          },
        ],
      ]);
    else if (totals.devices)
      out.push(["Devices", [plural(totals.devices, "device")]]);
    const ip = data.linked?.ips?.length === 1 ? data.linked.ips[0] : null;
    if (ip)
      out.push([
        "Connected from",
        [{ text: ip.ip, href: ipHref(ip.ip) }, ...ipTail(ip.org)],
      ]);
    else if (totals.ips)
      out.push([
        "Connected from",
        [
          [plural(totals.ips, "IP"), placeOf(data.countries)]
            .filter(Boolean)
            .join(", "),
        ],
      ]);
    if (data.traits.lastLogin)
      out.push(["Last good login", [fullDate(data.traits.lastLogin)]]);
  }
  if (kind === "user" && cluster?.size > 1)
    out.push([
      "Linked to",
      [
        {
          text: plural(cluster.size - 1, "other account"),
          href: pageHref(`/keys/${siteKey}/clusters/${cluster.id}`),
        },
      ],
    ]);
  if (kind === "device") {
    out.push(["Active", [spanText(totals.first, totals.last)]]);
    const lone = data.ips?.length === 1 ? data.ips[0] : null;
    out.push([
      "Connected from",
      lone
        ? [{ text: lone.ip, href: ipHref(lone.ip) }, ...ipTail(lone.org)]
        : [
            [
              `${plural(totals.ips, "IP")} on ${plural(totals.networks, "network")}`,
              placeOf(data.countries),
            ]
              .filter(Boolean)
              .join(", "),
          ],
    ]);
    if (t?.succeeded) {
      const got = data.accounts.filter(
        (a) => a.succeeded && (a.scores?.ato ?? 0) >= t.threshold,
      );
      out.push([
        "Got into",
        [
          ...got.slice(0, 3).flatMap((a, i) => [
            i ? ", " : "",
            {
              text: userName(
                a.label ?? accountLabels[a.account],
                a.account,
                a.name,
              ),
              href: userHref(a.account),
            },
          ]),
          got.length > 3 ? ` and ${plural(got.length - 3, "other")}` : "",
          `, latest ${shortWhen.format(t.lastSuccess.ts)}`,
        ],
      ]);
    }
  } else if (kind === "ip") {
    const org =
      data.network.org || (data.network.asn ? `AS${data.network.asn}` : null);
    const kinds = data.intel.kinds;
    out.push([
      "Network",
      [
        kinds.length
          ? joinWords(kinds.map((k) => SHORT_KINDS[k]))
          : org
            ? `${org}, no datacenter, VPN, Tor or proxy flags`
            : "Unknown, add an IP database in Settings",
      ],
    ]);
    if (data.network.lists?.length)
      out.push([
        "Network lists",
        [joinWords(data.network.lists.map((l) => l.name))],
      ]);
    out.push(["Active", [spanText(totals.first, totals.last)]]);
    const only = data.devices.length === 1 ? data.devices[0] : null;
    if (only || totals.devices)
      out.push([
        "Devices",
        only
          ? [{ device: only, href: deviceHref(only.fp) }]
          : [plural(totals.devices, "device")],
      ]);
    if (!data.explain && data.signals?.length)
      out.push([
        "Top signals",
        [joinWords(data.signals.slice(0, 3).map((x) => lowerLabel(x.name)))],
      ]);
  }
  for (const [label, value] of extra) out.push([label, [value]]);
  return out;
});

const namesOf = (m) =>
  joinWords(
    (m?.factors ?? []).slice(0, 2).map((f) => lowerLabel(signalName(f.flag))),
  );
const upper = (x) => (x ? `${x[0].toUpperCase()}${x.slice(1)}` : x);

const rings = $derived({ ato, abuse, bot });
const ringKeys = {
  account_takeover: "ato",
  account_abuse: "abuse",
  bot: "bot",
};
const ringIds = { ato: "account_takeover", abuse: "account_abuse", bot: "bot" };

const stats = $derived(
  [
    { label: "Events", value: totals.events ?? 0 },
    { label: "Failed", value: totals.failed ?? 0, tone: "text-destructive" },
    {
      label: "Asked for a code",
      value: outcomes.challenge ?? 0,
      tone: "text-warning-ink",
    },
    { label: "Denied", value: outcomes.block ?? 0, tone: "text-destructive" },
    kind === "user"
      ? {
          label: "Devices",
          value: totals.devices ?? 0,
          onclick: () =>
            document
              .getElementById("userDevices")
              ?.scrollIntoView({ behavior: "smooth", block: "start" }),
        }
      : {
          label: "Users",
          value: totals.accounts ?? 0,
          onclick: totals.accounts
            ? () =>
                document
                  .getElementById(kind === "ip" ? "ipUsers" : "deviceUsers")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" })
            : undefined,
        },
    {
      label: "Last seen",
      value: totals.last ? ago(totals.last) : "Never",
      title: totals.last ? fullDate(totals.last) : undefined,
    },
  ].filter((s) => s.label !== "Devices" || s.value),
);

const reasons = $derived(
  SCORES.map(([id, label]) => {
    const v = score(id);
    const pair = data.explain?.[id];
    const now = namesOf(pair?.latest);
    const peak = pair?.peak;
    let why = "";
    if (v == null) why = `No score in ${rangeLong}.`;
    else if (!data.explain) why = "";
    else if (peak && peak.value >= 40 && peak.value > v + 10)
      why = `Low now. It was ${peak.value} on ${shortWhen.format(peak.ts)}${namesOf(peak) ? `, from ${namesOf(peak)}` : ""}.`;
    else if (now) why = `${upper(now)}.`;
    else if (id === "bot") why = "From the widget's own check of the browser.";
    else why = "Nothing raised it.";
    return { id, label, v, why };
  }),
);

const steps = $derived.by(() => {
  const out = [];
  if (block) return out;
  if (kind === "user") {
    for (const d of (t?.devices ?? []).slice(0, 2)) {
      const seen = reach[d.v];
      if (seen && blockOf(siteKey, seen)) continue;
      const others = (seen?.totals.accounts ?? 1) - 1;
      out.push({
        menu: `Block ${pawName(d.v)}`,
        title: `Block ${pawName(d.v)}`,
        sub:
          others > 0
            ? `The device that tried ${plural(others, "other account")}`
            : "The device behind these logins",
        body: `Cap denies every request from this pawprint${others > 0 ? `, here and on the ${plural(others, "other account")} it tried` : ""}. The owner's own devices keep working.`,
        label: "Block device",
        danger: true,
        run: () =>
          onblock("block", [{ kind: "device", value: d.v }], pawName(d.v)),
      });
    }
    if (t?.succeeded) {
      out.unshift({
        title: "Ask for a code on the next login",
        sub: "Locks out anyone who only has the password",
        body: "Their next login has to pass an email code, so someone who only has the password can't get back in.",
        label: "Ask for a code",
        run: () => onblock("challenge"),
      });
      if (trustCount)
        out.push({
          title: "Revoke trusted browsers and networks",
          sub: plural(trustCount, "trusted item"),
          body: `Cap forgets the ${plural(trustCount, "browser or network", "browsers and networks")} it trusts for this account, so they're checked again on their next login.`,
          label: "Revoke trust",
          run: onrevoke,
        });
    }
    if (!t && (abuse ?? 0) >= 70)
      out.push({
        title: "Block this user",
        sub: "For fake accounts, never for takeover victims",
        body: "Every account event for this user is denied until you unblock it. Use this for fake accounts, never for takeover victims.",
        label: "Block user",
        danger: true,
        run: () => onblock("block"),
      });
    if (!t && top >= 40 && data.review?.decision !== "allow")
      out.push({
        title: "Mark as the real owner",
        sub: "Skips account rules until you undo it",
        body: "Cap lets this account through every account rule. Do this once you've confirmed it's the owner, and undo it any time.",
        label: "Mark as safe",
        run: onsafe,
      });
  }
  if (kind === "device" && (t || (abuse ?? 0) >= 70 || (bot ?? 0) >= 70)) {
    out.push({
      title: "Block this pawprint",
      sub: t
        ? `Stops it on all ${plural(totals.accounts, "account")} it tried`
        : "Shared computers are blocked too",
      body: t
        ? `Cap denies every request from this pawprint, which stops it on all ${plural(totals.accounts, "account")} it tried without touching their owners.`
        : `Cap denies every request from this pawprint on all ${plural(totals.accounts, "account")}. People who share it, like a family computer, are blocked too.`,
      label: "Block device",
      danger: true,
      run: () => onblock("block"),
    });
    const got = data.accounts.filter(
      (a) => t?.succeeded && a.succeeded && (a.scores?.ato ?? 0) >= t.threshold,
    );
    if (got.length)
      out.unshift({
        menu: `Ask ${plural(got.length, "user")} it got into for a code`,
        title: `Ask the ${plural(got.length, "user")} it got into for a code`,
        sub: "Their next login needs an email code",
        body: "Their next login has to pass an email code, wherever it comes from.",
        label: "Ask for a code",
        run: () =>
          onblock(
            "challenge",
            got.map((a) => ({ kind: "user", value: a.account })),
            plural(got.length, "user"),
          ),
      });
  }
  if (kind === "ip" && top >= 40) {
    const only = data.devices.length === 1 ? data.devices[0] : null;
    if (only && data.accounts.length > 2 && !blockOf(siteKey, only))
      out.push({
        menu: `Block ${pawName(only.fp)}`,
        title: `Block ${pawName(only.fp)}`,
        sub: "The one device behind every account here",
        body: "Every account on this IP came from this one device. Blocking the pawprint follows it when it moves to another IP.",
        label: "Block device",
        danger: true,
        run: () =>
          onblock(
            "block",
            [{ kind: "device", value: only.fp }],
            pawName(only.fp),
          ),
      });
    out.push({
      title: "Block this IP",
      sub: data.intel.kinds.some((k) => k === "datacenter" || k === "tor")
        ? "Hosting or Tor, few real people"
        : "Check its users first, IPs are often shared",
      body: data.intel.kinds.some((k) => k === "datacenter" || k === "tor")
        ? "Every request from this IP is denied. Few real people sign in from a datacenter or Tor, so this rarely hurts anyone."
        : "Every request from this IP is denied. Offices, schools and mobile carriers put many people behind one IP, so check its users first.",
      label: "Block IP",
      danger: true,
      run: () => onblock("block"),
    });
    out.push({
      title: "Ask everyone on it for a code",
      sub: "Real people pass, password guessing doesn't",
      body: "Logins from this IP have to pass an email code, so real people get through and password guessing doesn't.",
      label: "Ask for a code",
      run: () => onblock("challenge"),
    });
  }
  return out;
});
$effect(() => {
  suggested = steps;
});
</script>

{#snippet headMeta()}
  {#if toolbar}{@render toolbar()}{/if}
  {#if status}{@render status()}{/if}
  {#if meta}{@render meta()}{/if}
{/snippet}

<div class="flex min-w-0 flex-col gap-4">
<EntityHeader {title} {id} {idLabel} {subtitle} {avatar} {avatarSrc} {icon} {copy} {device} scores={rings} reasons={Object.fromEntries(reasons.map((x) => [ringKeys[x.id], x.why]))} onring={(k) => onjump(ringIds[k])} meta={toolbar || status || meta ? headMeta : undefined} />
<StatStrip items={stats} />

<section class="grid min-w-0 rounded-xl border border-border bg-popover text-popover-foreground" aria-labelledby="profileVerdict">
  <div class="flex min-w-0 flex-col gap-3 px-4 py-3.5">
    <h2 id="profileVerdict" class="flex items-start gap-2 text-sm font-medium text-balance">
      <Icon name={verdict[1]} size={15} class="mt-0.5 shrink-0 {TONE[verdict[0]]}" />
      {verdict[2]}
    </h2>
    {#if facts.length}
      <dl class="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-[minmax(0,8rem)_minmax(0,1fr)] sm:ps-[23px]">
        {#each facts as [label, parts] (label)}
          <dt class="text-muted-foreground">{label}</dt>
          <dd class="min-w-0 tabular-nums">{#each parts as part, j (j)}{#if typeof part === "string"}{part}{:else if part.device}<Pawprint device={part.device} href={part.href} class="-my-1 align-middle" />{:else}<a href={part.href} class="-my-1 inline-block rounded-sm py-1 underline decoration-border underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:decoration-foreground">{part.text}</a>{/if}{/each}</dd>
        {/each}
      </dl>
    {/if}
  </div>

</section>
</div>
