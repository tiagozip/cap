<script>
import { tick, untrack } from "svelte";
import LoadBar from "../../components/cap/LoadBar.svelte";
import Icon from "../../components/Icon.svelte";
import {
  Badge,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "../../components/ui/index.js";
import { accountLabels, wantLabels } from "../../lib/account-labels.svelte.js";
import { EVENT_TYPES, ruleNames } from "../../lib/catalog.svelte.js";
import { compact } from "../../lib/format.js";
import { hasGeoSource } from "../../lib/state.svelte.js";
import { popdown } from "../../polish/overlays/popup.js";
import "../../polish/overlays/motion.css";
import { valueLabel } from "../explore/fields.js";
import { FILTER_LABELS, filterValueLabel, splitFilter } from "./labels.js";

let {
  filters,
  query = "",
  onadd,
  onremove,
  ontoggle,
  onquery,
  suggest,
  onreplace,
  onclear,
  storeKey = "",
  searching = false,
  advanced,
  onadvanced,
  onwarm,
  findUsers,
  lead,
  offered,
  choices = {},
  placeholder,
  recentAs = "events",
} = $props();

const FIELDS = untrack(() => offered) ?? [
  ...(untrack(() => findUsers)
    ? [
        ["account", "Name or email"],
        ["action", "What the user did, like login"],
      ]
    : []),
  ["type", "challenge, redeem or siteverify"],
  ["outcome", "pass, flagged, block, fail, limit or challenge"],
  ["ip", "203.0.113.7"],
  ["country", "Two-letter code, like US"],
  ["city", "City name, like Lisbon"],
  ["asn_org", "Network name, like Hetzner"],
  ["asn", "ASN, like 24940"],
  ["browser", "Chrome, Safari, Firefox"],
  ["os", "Windows, macOS, Android"],
  ["platform", "Desktop, Phone or Tablet"],
  ["origin", "Website the widget ran on"],
  ["flag", "A risk signal id"],
  ["agent", "An AI agent id"],
  ["verdict", "ok, suspicious, automated or agent"],
  ["reason", "Why a solve failed"],
  ["rule", "A rule id"],
  ["fp", "Hashed IP, browser and language"],
  ["token_id", "Token id"],
  ["lang", "Language, like en-US"],
  ["protocol", "hashwx or sha256-pow"],
];
const ALIASES = {
  user: "account",
  email: "account",
  event: untrack(() => findUsers) ? "action" : "type",
  source: "type",
  network: "asn_org",
  website: "origin",
  visitor: "fp",
  signal: "flag",
  device: "fp",
  device_type: "platform",
  system: "os",
  token: "token_id",
  language: "lang",
};
const VALUES = {
  type: Object.keys(EVENT_TYPES),
  outcome: ["pass", "flagged", "block", "fail", "limit", "challenge"],
  platform: ["Desktop", "Phone", "Tablet"],
  verdict: ["ok", "suspicious", "automated", "agent", "no_interaction"],
  protocol: ["hashwx", "sha256-pow"],
};
const SHOWN = {
  account: "user",
  action: "event",
  type: "source",
  asn_org: "network",
  flag: "signal",
  fp: "device",
  platform: "device_type",
  token_id: "token",
};
const EMAIL = /^\S+@\S+$/;
const LABELS = { ...FILTER_LABELS, is: "Is", list: "List" };
const nameOf = (f, v) =>
  choices[f]?.find((c) => c.value === v)?.label ??
  (f === "account" || f === "rule"
    ? valueLabel(f, v, f === "rule" ? ruleNames.names : accountLabels)
    : filterValueLabel(f, v));
const TOKEN = /(-?)([a-z_]+):("([^"]*)"|[^\s"]\S*)(?=\s|$)/gi;

let text = $state(untrack(() => query));
let focused = $state(false);
let active = $state(0);
let moved = $state(false);
let input = $state(null);
let timer;
let sent = untrack(() => query);
let dyn = $state.raw(null);
const recentKey = untrack(() => `cap_${recentAs}_recent:${storeKey}`);
let recent = $state.raw(
  (() => {
    try {
      const list = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
      return Array.isArray(list) ? list.slice(0, 5) : [];
    } catch {
      return [];
    }
  })(),
);
const sameSearch = (a, b) =>
  a.q === b.q &&
  a.filters.length === b.filters.length &&
  a.filters.every((f) => b.filters.includes(f));

$effect(() => {
  const now = { filters: [...filters], q: query };
  if (!now.filters.length && !now.q) return;
  const t = setTimeout(() => {
    recent = [now, ...recent.filter((r) => !sameSearch(r, now))].slice(0, 5);
    try {
      localStorage.setItem(recentKey, JSON.stringify(recent));
    } catch {}
  }, 1500);
  return () => clearTimeout(t);
});

const describe = (r) =>
  [
    ...r.filters.map((f) => {
      const c = splitFilter(f);
      return `${LABELS[c.field] ?? c.field}${c.neg ? " is not" : ""} ${nameOf(c.field, c.value)}`;
    }),
    ...(r.q ? [`"${r.q}"`] : []),
  ].join(", ");
let asked = 0;

const fetchValues = async () => {
  const my = ++asked;
  const res = await suggest?.();
  if (my === asked && res) dyn = res;
};

let nearing;
const near = () => {
  if (!focused) nearing = setTimeout(fetchValues, 60);
};

$effect(() => {
  filters.length;
  untrack(() => {
    if (focused) fetchValues();
  });
});

let users = $state.raw({ q: "", rows: [] });

const seek = async (q) => {
  if (users.q === q) return users.rows;
  const rows = (await findUsers(q)) ?? [];
  if (soughtUser === q) users = { q, rows };
  return rows;
};

$effect(() => {
  if (!findUsers) return;
  const hashes = [
    ...filters,
    ...(focused ? recent.flatMap((r) => r.filters) : []),
  ]
    .map(splitFilter)
    .filter((c) => c.field === "account")
    .map((c) => c.value);
  if (hashes.length) untrack(() => wantLabels(storeKey, hashes));
});

let blurring;
let quiet = false;

const drop = (ev, f) => {
  ev.stopPropagation();
  onremove(f);
  if (ev.detail) return;
  quiet = true;
  input.focus();
  quiet = false;
};
const chipKey = (f) => {
  const bare = f.replace(/^-/, "");
  return f !== bare && filters.includes(bare) ? f : bare;
};

$effect(() => {
  const v = query;
  untrack(() => {
    if (v !== sent) text = sent = v;
  });
});

const field = (name) => {
  const k = name.toLowerCase();
  const f = ALIASES[k] ?? (LABELS[k] ? k : null);
  return !offered || FIELDS.some(([id]) => id === f) ? f : null;
};
const clean = (f, v) =>
  f === "country" ? v.toUpperCase() : f === "asn" ? v.replace(/^as/i, "") : v;

const known = (f) => {
  if (choices[f]) return choices[f];
  const live = (dyn?.[f] ?? []).filter(
    (r) => r.value !== "" && r.value != null,
  );
  return live.length ? live : (VALUES[f] ?? []).map((value) => ({ value }));
};
const same = (f, v) =>
  known(f).find((r) =>
    [String(r.value), choices[f] && r.label].some(
      (x) => x && x.toLowerCase() === v.toLowerCase(),
    ),
  );
const held = $derived.by(() => {
  const m = text.match(/(?:^|\s)(-?([a-z_]+):([^\s":][^":]*\s[^":]*))$/i);
  const f = m && field(m[2]);
  if (!f || same(f, m[3].trim())) return "";
  const want = m[3].toLowerCase();
  return known(f).some((r) => String(r.value).toLowerCase().startsWith(want))
    ? m[1]
    : "";
});
const word = $derived(held || text.match(/-?[a-z_]+:"[^"]*"?$|\S*$/i)[0]);
const soughtUser = $derived.by(() => {
  if (!findUsers) return "";
  const m = word.match(/^-?([a-z_]+):(.*)$/i);
  const q = (m ? m[2] : word.replace(/^-/, "")).replace(/^"|"$/g, "").trim();
  if (m) return field(m[1]) === "account" ? q : "";
  return q.length > 1 ? q : "";
});
$effect(() => {
  const q = soughtUser;
  if (!q || !focused) return;
  const t = setTimeout(seek, 150, q);
  return () => clearTimeout(t);
});
const people = $derived(
  users.rows.filter(
    (r) =>
      users.q === soughtUser ||
      nameOf("account", r.value)
        .toLowerCase()
        .includes(soughtUser.toLowerCase()),
  ),
);
const valueRow = (f, v, n, neg) => ({
  kind: "value",
  f,
  v,
  n,
  neg,
  label: nameOf(f, v),
});
const pool = $derived(
  Object.entries({
    ...dyn,
    ...(!offered && { outcome: known("outcome") }),
    ...choices,
  })
    .filter(
      ([f, list]) =>
        f !== "account" &&
        Array.isArray(list) &&
        (!offered || FIELDS.some(([id]) => id === f)),
    )
    .flatMap(([f, list]) =>
      list
        .filter((r) => r.value !== "" && r.value != null)
        .map((r) => {
          const row = valueRow(f, String(r.value), r.n, "");
          return {
            ...row,
            any: true,
            starts: [
              row.v.toLowerCase(),
              ...row.label.toLowerCase().split(/[\s.,()-]+/),
            ],
          };
        }),
    )
    .sort((a, b) => (b.n ?? 0) - (a.n ?? 0)),
);
const suggestions = $derived.by(() => {
  const m = word.match(/^(-?)([a-z_]+):(.*)$/i);
  if (m) {
    const f = field(m[2]);
    if (!f) return [];
    const want = m[3].replace(/^"|"$/g, "").toLowerCase();
    if (f === "account")
      return (want ? people : known(f))
        .map((r) => valueRow(f, r.value, r.n, m[1]))
        .slice(0, 8);
    return known(f)
      .map((r) => valueRow(f, String(r.value), r.n, m[1]))
      .filter(
        (o) =>
          o.v.toLowerCase().startsWith(want) ||
          (want && o.label.toLowerCase().includes(want)),
      )
      .slice(0, 8);
  }
  const w = word.replace(/^-/, "").toLowerCase();
  const neg = word.startsWith("-") ? "-" : "";
  const geo = w || hasGeoSource();
  const fields = FIELDS.filter(
    ([k]) =>
      (geo || !["country", "city", "asn_org", "asn"].includes(k)) &&
      (k.startsWith(w) ||
        (SHOWN[k] ?? k).startsWith(w) ||
        LABELS[k].toLowerCase().startsWith(w)),
  ).map(([k, hint]) => ({
    kind: "field",
    f: k,
    neg,
    label: LABELS[k],
    hint,
  }));
  if (!text && onreplace) {
    const now = { filters, q: query };
    const past = recent
      .filter((r) => !sameSearch(r, now))
      .slice(0, 4)
      .map((r, i) => ({
        kind: "recent",
        any: true,
        f: "recent",
        v: String(i),
        r,
        label: describe(r),
      }));
    return [
      ...past,
      ...fields,
      ...(onadvanced && !advanced
        ? [{ kind: "more", f: "more", label: "Advanced filter" }]
        : []),
    ];
  }
  if (w.length < 2) return fields;
  const named = soughtUser
    ? people.slice(0, 4).map((r) => ({
        ...valueRow("account", r.value, r.n, neg),
        any: !EMAIL.test(w),
      }))
    : [];
  const hits = pool
    .filter((o) => o.starts.some((x) => x.startsWith(w)))
    .slice(0, 6)
    .map((o) => ({ ...o, neg }));
  const found = [...named, ...hits];
  return [...fields.slice(0, found.length ? 3 : fields.length), ...found];
});
const open = $derived(
  focused && suggestions.length > 0 && (word.length > 0 || !text),
);

const commit = (final = false) => {
  if (final && /[a-z_]:"[^"]+$/i.test(text)) text += '"';
  let rest = text;
  for (const m of [...text.matchAll(TOKEN)]) {
    if (
      !final &&
      (m.index + m[0].length === text.length ||
        (held && m.index === text.length - held.length))
    )
      continue;
    const f = field(m[2]);
    if (!f) continue;
    const v = clean(f, m[4] ?? m[3]);
    onadd(`${choices[f] ? "" : m[1]}${f}:${same(f, v)?.value ?? v}`);
    rest = rest.replace(m[0], "");
  }
  rest = rest.replace(/\s+/g, " ").trimStart();
  if (rest !== text) text = final ? rest.trim() : rest;
  const typing =
    !final &&
    (held ||
      (findUsers && word.includes("@")) ||
      suggestions.some((x) => x.kind === "field"))
      ? word
      : "";
  const q = text
    .slice(0, text.length - typing.length)
    .replace(/-?[a-z_]+:("[^"]*"?|\S*)/gi, (m) =>
      field(m.replace(/^-/, "").split(":")[0]) ? "" : m,
    )
    .replace(/\s+/g, " ")
    .trim();
  clearTimeout(timer);
  const send = () => {
    sent = q;
    onquery(q);
  };
  if (final) send();
  else timer = setTimeout(send, 150);
};

const pick = (s) => {
  if (s.kind === "more") {
    focused = false;
    onadvanced();
    return;
  }
  const head = text.slice(0, text.length - word.length);
  if (s.kind === "recent") {
    text = "";
    onreplace(s.r.filters, s.r.q);
  } else if (s.kind === "field") {
    text = `${head}${s.neg}${SHOWN[s.f] ?? s.f}:`;
  } else {
    text = head;
    commit(true);
    tick().then(() => onadd(`${choices[s.f] ? "" : s.neg}${s.f}:${s.v}`));
  }
  active = 0;
  moved = false;
  input?.focus();
  if (s.kind !== "field") focused = false;
};

const reopen = () => {
  if (focused) return;
  focused = true;
  fetchValues();
};

const enterEmail = async () => {
  const [q, head] = [word, text];
  const [hit] = await seek(q);
  if (text !== head) return;
  if (hit) pick(valueRow("account", hit.value, hit.n, ""));
  else commit(true);
};

const keydown = (e) => {
  if (e.key === "ArrowDown" && !focused) {
    e.preventDefault();
    reopen();
    return;
  }
  if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    const n = suggestions.length;
    active = moved
      ? (active + (e.key === "ArrowDown" ? 1 : n - 1)) % n
      : e.key === "ArrowDown"
        ? suggestions[0]?.any
          ? 0
          : Math.min(1, n - 1)
        : n - 1;
    moved = true;
    if (suggestions[active].kind === "more") onwarm?.();
    tick().then(() =>
      document
        .getElementById(`evSearchOpt${active}`)
        ?.scrollIntoView({ block: "nearest" }),
    );
    return;
  }
  if (
    open &&
    (word || moved) &&
    (e.key === "Tab" ||
      (e.key === "Enter" && (moved || !suggestions[active]?.any)))
  ) {
    e.preventDefault();
    pick(suggestions[active]);
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (findUsers && EMAIL.test(word)) {
      enterEmail();
      return;
    }
    commit(true);
    return;
  }
  if (e.key === "Escape") {
    focused = false;
    return;
  }
  if (e.key === "Backspace" && !text && filters.length)
    onremove(filters.at(-1));
};
</script>

<div
  class="relative w-full"
  role="presentation"
  onpointerenter={near}
  onpointerleave={() => clearTimeout(nearing)}
>
  <InputGroup
    class="h-auto min-h-9 cursor-text items-start gap-1 bg-card py-[3px] pe-1"
    onclick={() => input?.focus()}
  >
    {#if lead}
      <span class="flex shrink-0 ps-[3px]" role="presentation" onclick={(ev) => ev.stopPropagation()}>{@render lead()}</span>
    {:else}
      <InputGroupAddon class="h-7 py-0 ps-3 pe-1">
        <Icon name="search" size={15} />
      </InputGroupAddon>
    {/if}
    <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1">
    {#each filters as f (chipKey(f))}
      {@const c = splitFilter(f)}
      <span class="flex max-w-full">
      <Badge variant="secondary" class="h-7 max-w-full gap-0 rounded-md p-0 font-normal">
        <button
          type="button"
          class="flex h-full min-w-0 cursor-pointer items-center gap-1 rounded-s-md disabled:cursor-default ps-2 pe-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          disabled={!!choices[c.field]}
          title={choices[c.field] ? undefined : c.neg ? "Show only these instead" : "Hide these instead"}
          onclick={(ev) => {
            ev.stopPropagation();
            ontoggle(f);
          }}
        >
          <span class="shrink-0 text-muted-foreground">{LABELS[c.field] ?? c.field}{c.neg ? " is not" : ""}</span>
          <span class="truncate font-medium">{nameOf(c.field, c.value)}</span>
        </button>
        <button
          type="button"
          class="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-e-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground"
          aria-label="Remove {LABELS[c.field] ?? c.field} filter"
          onclick={(ev) => drop(ev, f)}
        >
          <Icon name="x" size={12} />
        </button>
      </Badge>
      </span>
    {/each}
    {#if advanced}
      <span class="flex max-w-full min-w-0" role="presentation" onclick={(ev) => ev.stopPropagation()}>{@render advanced()}</span>
    {/if}
    <InputGroupInput
      bind:ref={input}
      bind:value={text}
      id="evSearch"
      autocomplete="off"
      spellcheck="false"
      role="combobox"
      aria-expanded={open}
      aria-controls="evSearchList"
      aria-autocomplete="list"
      aria-activedescendant={open && (moved || !suggestions[active]?.any) ? `evSearchOpt${active}` : undefined}
      class="h-7 min-w-24 px-1"
      placeholder={placeholder ?? (filters.length ? "Add a filter" : hasGeoSource() ? "Search, or filter with country:US" : "Search, or filter with outcome:block")}
      oninput={() => {
        focused = true;
        active = 0;
        moved = false;
        commit();
      }}
      onkeydown={keydown}
      onclick={reopen}
      onfocus={() => {
        clearTimeout(blurring);
        if (quiet) return;
        focused = true;
        fetchValues();
      }}
      onblur={() => {
        blurring = setTimeout(() => (focused = false), 120);
      }}
    />
    </div>
    {#if filters.length || text || advanced}
      <InputGroupAddon align="inline-end" class="h-7 py-0">
        <InputGroupButton
          size="icon-xs"
          aria-label="Clear search and filters"
          onclick={(e) => {
            e.stopPropagation();
            text = sent = "";
            onclear();
          }}
        >
          <Icon name="x" size={14} />
        </InputGroupButton>
      </InputGroupAddon>
    {/if}
  </InputGroup>
  <LoadBar on={searching} />
  {#if open}
    <ul
      data-popup
      out:popdown
      id="evSearchList"
      role="listbox"
      class="absolute inset-x-0 top-full z-30 mt-1.5 max-h-80 origin-top scroll-slim overflow-y-auto rounded-xl bg-popover p-1.5 scroll-end-1.5 text-sm text-popover-foreground"
    >
      {#each suggestions as s, i (`${s.f}:${s.v ?? ""}`)}
        <li
          id="evSearchOpt{i}"
          role="option"
          aria-selected={i === active && (moved || !s.any)}
          class="flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-1.5 {i === active && (moved || !s.any) ? 'bg-muted' : ''} {s.kind === 'more' ? 'sticky -bottom-1.5 -ms-1.5 -mb-1.5 mt-1 rounded-none border-t border-border px-4 py-2.5 font-medium' : ''} {s.kind === 'more' && i !== active ? 'bg-popover' : ''}"
          onpointerdown={(e) => {
            e.preventDefault();
            pick(s);
          }}
          onpointermove={() => {
            active = i;
            moved = true;
            if (s.kind === "more") onwarm?.();
          }}
        >
          {#if s.kind === "recent"}
            <Icon name="clock" size={14} class="shrink-0 text-muted-foreground" />
            <span class="truncate">{s.label}</span>
          {:else if s.kind === "more"}
            <Icon name="sliders" size={15} class="shrink-0 text-muted-foreground" />
            {s.label}
          {:else if s.kind === "field"}
            <span class="w-20 shrink-0 font-mono text-[0.9em]">{SHOWN[s.f] ?? s.f}:</span>
            <span class="truncate text-muted-foreground">{s.hint}</span>
          {:else if s.any}
            <span class="w-20 shrink-0 truncate text-muted-foreground">{LABELS[s.f] ?? s.f}</span>
            <span class="truncate">{s.label}</span>
            {#if s.n != null}<span class="ms-auto ps-2 text-xs text-muted-foreground tabular-nums">{compact(s.n)}</span>{/if}
          {:else}
            <span class="truncate font-mono text-[0.9em]"><span class="text-muted-foreground">{SHOWN[s.f] ?? s.f}:</span>{s.v}</span>
            {#if s.label !== s.v}<span class="truncate text-muted-foreground">{s.label}</span>{/if}
            {#if s.n != null}<span class="ms-auto ps-2 text-xs text-muted-foreground tabular-nums">{compact(s.n)}</span>{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>

