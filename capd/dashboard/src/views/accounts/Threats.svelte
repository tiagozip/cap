<script>
import { untrack } from "svelte";
import { pawName } from "../../../../src/policy/pawname.js";
import { Button } from "../../components/cap/index.js";
import Icon from "../../components/Icon.svelte";
import { Card } from "../../components/ui/index.js";
import { ago, compact } from "../../lib/format.js";
import { pageHref } from "../../lib/state.svelte.js";
import { signalName } from "../explore/fields.js";
import {
  attackDevice,
  attemptsSince,
  isQuiet,
  signupCluster,
} from "./situation.js";

let {
  login,
  signup,
  risk,
  error,
  onretry,
  siteKey,
  range,
  rangeLong,
  eventsHref,
  waiting = null,
  children,
} = $props();

const STUFFING = [
  "signal:credential_stuffing",
  "account:site_under_attack",
  "account:site_stuffing",
];

const TAKEOVER = {
  "signal:impossible_travel": "impossible travel",
  "account:account_many_failures": "repeated wrong passwords",
  "account:new_network_after_failures": "new network after failures",
  "signal:new_country": "new country",
  "signal:new_device": "new device",
  "signal:new_isp": "new network",
};
const STRONG = [
  "signal:impossible_travel",
  "account:account_many_failures",
  "account:new_network_after_failures",
];
const FAKE = [
  "signal:account_ring",
  "signal:generated_email",
  "signal:disposable_email_domain",
  "signal:fraudulent_email_domain",
  "signal:multiple_aliases_per_email",
  "signal:multiple_accounts_per_device",
  "account:ip_many_signups",
  "signal:low_quality_email",
  "signal:invalid_email",
];

const plural = (n, one, many = `${one}s`) =>
  `${compact(n)} ${n === 1 ? one : many}`;
const pick = (signals, ids) => (signals ?? []).filter((s) => ids.includes(s.v));

const stuffing = $derived.by(() => {
  if (!login) return null;
  const hits = pick(login.signals, STUFFING);
  const attack = login.attack ?? {};
  const n = attack.n || Math.max(0, ...hits.map((s) => s.n));
  if (!n) return { n: 0 };
  return {
    n,
    now: attack.now ?? 0,
    users: Math.max(0, ...hits.map((s) => s.accounts ?? 0)),
  };
});

const takeover = $derived.by(() => {
  if (!login || !risk) return null;
  const threshold = risk.threshold ?? 70;
  const users = (risk.users ?? []).filter(
    (u) => (u.risk_ato ?? 0) >= threshold,
  );
  const strong = pick(login.signals, STRONG)
    .filter((s) => s.accounts)
    .sort((a, b) => b.accounts - a.accounts);
  const lead = strong[0];
  return { n: lead?.accounts ?? users.length, lead, strong, threshold };
});

const fake = $derived.by(() => {
  if (!signup) return null;
  const hits = pick(signup.signals, FAKE)
    .filter((s) => s.accounts)
    .sort((a, b) => b.accounts - a.accounts);
  return { n: hits[0]?.accounts ?? 0, hits };
});

const shared = $derived(
  (risk?.devices ?? [])
    .filter((d) => d.accounts > 2)
    .toSorted((a, b) => b.accounts - a.accounts)[0],
);

let source = $state(null);
let sinceDevice = $state(null);
let ring = $state(null);
let traced = $state(null);
let grouped = $state(null);
let listed = $state(null);
const flagged = $derived(!!stuffing?.n);
const signedUp = $derived(!!fake?.n);
const deviceBlock = $derived(
  shared?.block?.action === "block" ? shared.block : null,
);
const sharedFp = $derived(shared?.fp ?? null);
const blockedAt = $derived(deviceBlock?.addedAt ?? null);
$effect(() => {
  const asked = range;
  if (!flagged) {
    source = null;
    return;
  }
  attackDevice(siteKey, asked, STUFFING)
    .then((fp) => {
      if (asked === range) source = fp;
    })
    .finally(() => {
      if (asked === range) traced = asked;
    });
});

$effect(() => {
  const fp = sharedFp;
  const at = blockedAt;
  if (!fp || !at) return;
  attemptsSince(siteKey, [fp], at).then((r) => {
    if (fp === sharedFp && at === blockedAt)
      sinceDevice = { n: 0, last: null, ...r, known: !!r, fp, at };
  });
});

let ringSeq = 0;
$effect(() => {
  const asked = range;
  const mine = ++ringSeq;
  if (!signedUp) {
    ring = null;
    return;
  }
  if (untrack(() => ring?.range) !== asked) ring = null;
  signupCluster(siteKey, asked)
    .then((r) => {
      if (mine === ringSeq) ring = r && { ...r, range: asked };
    })
    .finally(() => {
      if (mine === ringSeq) grouped = asked;
    });
});

const counted = $derived(
  sinceDevice?.fp === sharedFp && sinceDevice?.at === blockedAt
    ? sinceDevice
    : null,
);
const outcomeSince = (block, since) =>
  [
    block.addedAt ? `blocked ${ago(block.addedAt)}` : "blocked",
    since?.n && `${plural(since.n, "attempt")} since`,
  ]
    .filter(Boolean)
    .join(", ");

const oneAttack = $derived(!!source && source === shared?.fp);

const signupsHref = () =>
  eventsHref([
    "type:account",
    "action:signup:attempt",
    `flag:${fake.hits[0].v}`,
  ]);

const deviceFinding = $derived.by(() => {
  if (
    !shared ||
    (deviceBlock && counted?.known && isQuiet(deviceBlock, counted))
  )
    return [];
  const name = pawName(shared.fp);
  return [
    {
      id: "device",
      text: deviceBlock
        ? `${name} ${outcomeSince(deviceBlock, counted)}`
        : `${plural(shared.accounts, "user")} on one device`,
      title: name,
      href: pageHref(`/keys/${siteKey}/devices/${shared.fp}`),
    },
  ];
});

const signupFinding = $derived.by(() => {
  if (!fake?.n) return [];
  const title = fake.hits
    .slice(0, 3)
    .map((s) => signalName(s.v))
    .join(", ");
  if (!ring)
    return [
      {
        id: "signups",
        text: plural(fake.n, "suspicious signup"),
        title,
        href: signupsHref(),
      },
    ];
  const { cluster, block, since } = ring;
  if (block && isQuiet(block, since)) return [];
  return [
    {
      id: "signups",
      text: block
        ? `${plural(cluster.signups, "signup")} ${outcomeSince(block, since)}`
        : plural(fake.n, "suspicious signup"),
      title,
      href: pageHref(`/keys/${siteKey}/clusters/${cluster.id}`),
    },
  ];
});

const findings = $derived([
  ...(stuffing?.n && !oneAttack
    ? [
        {
          id: "stuffing",
          text: stuffing.users
            ? `${plural(stuffing.users, "user")} targeted`
            : `${plural(stuffing.n, "login")} flagged`,
          href: eventsHref([
            "type:account",
            "action:login",
            `flag:${STUFFING.join(",")}`,
          ]),
        },
      ]
    : []),
  ...deviceFinding,
  ...(takeover?.n
    ? [
        {
          id: "takeover",
          text: `${plural(takeover.n, "possible takeover")}`,
          title: takeover.strong
            .slice(1)
            .map((s) => `${plural(s.accounts, "user")} with ${TAKEOVER[s.v]}`)
            .join(", "),
          href: takeover.lead
            ? eventsHref([
                "type:account",
                "action:login",
                `flag:${takeover.lead.v}`,
              ])
            : pageHref(`/keys/${siteKey}/users?preset=risky`),
        },
      ]
    : []),
  ...signupFinding,
  ...(waiting
    ? [
        {
          id: "review",
          text: `${plural(waiting, "user")} to review`,
          href: pageHref(`/keys/${siteKey}/review`),
        },
      ]
    : []),
]);

const ready = $derived(
  !!(stuffing && takeover && fake) &&
    waiting != null &&
    (!flagged || traced === range) &&
    (!signedUp || grouped === range) &&
    (!blockedAt || !!counted || listed === range),
);
$effect(() => {
  if (ready) listed = range;
});
const known = $derived(!!stuffing || !!error);
let settled = $state.raw(null);
$effect(() => {
  if (ready || (error && findings.length))
    settled = { list: findings, rangeLong };
  else if (error) settled = null;
});
</script>

{#snippet partial()}
  <div class="flex flex-col items-start gap-2 px-2 pt-2 text-[13px] text-muted-foreground" role="alert"><p>Some checks didn't load.</p><Button size="sm" variant="secondary" onclick={onretry}>Try again</Button></div>
{/snippet}

<Card variant="layered" class="min-w-0" role="region" aria-label="Current situation">
  {#if stuffing?.now}
    <h2 class="flex items-center gap-2 px-3 py-2.5 text-sm font-medium text-destructive tabular-nums" role="status"><Icon name="alert" size={16} class="shrink-0" />Credential stuffing right now, {plural(stuffing.now, "flagged login")} in 15 minutes</h2>
  {/if}

  <div class="grid gap-1 xl:grid-cols-[minmax(0,1fr)_22rem]">
    <div class="min-w-0 rounded-lg bg-background px-4 py-3.5">{@render children()}</div>
    <section class="flex min-w-0 flex-col rounded-lg bg-background px-2 py-3.5" aria-label="Needs attention">
      <h3 class="px-2 pb-2 text-sm font-medium">Needs attention</h3>
      {#if settled?.list.length}
        <ul class="grid grid-cols-[minmax(0,1fr)] md:max-xl:grid-cols-[repeat(2,minmax(0,1fr))]">
          {#each settled.list as f (f.id)}
            <li>
              <a href={f.href} class="trail flex min-h-11 w-full items-center gap-3 rounded-md px-2 py-1.5 text-start text-sm font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover" title={f.title || undefined}><span class="min-w-0 flex-1">{f.text}</span><Icon name="right" size={14} class="-me-1 shrink-0 text-faint-foreground" /></a>
            </li>
          {/each}
        </ul>
        {#if error}{@render partial()}{/if}
      {:else if settled && !error}
        <p class="px-2 text-[13px] text-pretty text-muted-foreground">No takeovers, suspicious signups or shared devices in {settled.rangeLong}.</p>
      {:else if known && error}
        {@render partial()}
      {:else}
        <div class="min-h-55" aria-busy="true"></div>
      {/if}
    </section>
  </div>
</Card>
