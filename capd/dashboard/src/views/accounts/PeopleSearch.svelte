<script>
import { pawName } from "../../../../src/policy/pawname.js";
import { Icon, Input } from "../../components/cap/index.js";
import { api } from "../../lib/api.js";
import { countryName, countryNames, flagUrl } from "../../lib/geo.js";
import { app, navigate, pageHref } from "../../lib/state.svelte.js";
import { openBlock, parseTarget } from "./blocking.svelte.js";
import { KIND_TABS } from "./lists.svelte.js";
import { deviceName, drill, openDevice, openIp, openUser } from "./profile.js";

let { kind, value = $bindable(""), onfilter, onexit } = $props();

const NOUNS = { user: "users", device: "devices", ip: "IPs" };
const PLACEHOLDER = {
  user: "Search users",
  device: "Search devices",
  ip: "Search IPs",
};
const sk = app.key.siteKey;
const uid = $props.id();

let open = $state(false);
let items = $state([]);
let active = $state(0);
let ref = $state(null);
let seq = 0;
let timer;

const prefixOf = (cidr) => {
  const [base, bits] = cidr.split("/");
  return !base.includes(":") && ["8", "16", "24"].includes(bits)
    ? `${base
        .split(".")
        .slice(0, Number(bits) / 8)
        .join(".")}.`
    : null;
};

const filterText = (q) => {
  const t = parseTarget(q, null);
  if (t?.kind === "email") return kind === "user" ? q : "";
  if (t?.kind === "cidr") return kind === "ip" ? (prefixOf(t.value) ?? "") : "";
  if (t?.kind === "ip") return kind === "ip" ? q : "";
  return q;
};

const lookup = async (email) => {
  const r = await api("POST", `/keys/${sk}/accounts/lookup`, {
    identifier: email,
  });
  if (r?.account) openUser(r.account);
};

const matches = async (k, q) => {
  const r = await api(
    "GET",
    `/keys/${sk}/entities/${k}?range=90d&limit=4&search=${encodeURIComponent(q)}`,
  );
  return (r?.rows ?? []).map((row) => {
    if (k === "user") {
      const label = r.labels?.[row.v];
      return {
        id: `user:${row.v}`,
        icon: "user",
        text: label ?? "Unknown user",
        detail: "User",
        run: () => openUser(row.v),
      };
    }
    if (k === "device")
      return {
        id: `device:${row.v}`,
        icon: "monitor",
        text: pawName(row.v),
        detail: deviceName(row.latest),
        run: () => openDevice(row.v),
      };
    return {
      id: `ip:${row.v}`,
      icon: "globe",
      text: row.v,
      detail: row.latest?.org || "IP",
      run: () => openIp(row.v),
    };
  });
};

const countries = (q) => {
  const lower = q.toLowerCase();
  return Object.entries(countryNames)
    .filter(
      ([code, name]) =>
        (q.length === 2 && code === q.toUpperCase()) ||
        (q.length > 2 && name.toLowerCase().startsWith(lower)),
    )
    .slice(0, 3)
    .map(([code]) => ({
      id: `country:${code}`,
      flag: code,
      text: countryName(code),
      detail: "Account events from here in Explore",
      run: () => drill(["type:account", `country:${code}`]),
    }));
};

async function suggest(q) {
  const my = ++seq;
  if (!q) {
    items = [];
    return;
  }
  const t = parseTarget(q, null);
  const hex = /^[0-9a-f]{4,64}$/i.test(q);
  const ipish = /^[0-9a-f:.]+$/i.test(q) && /[.:]/.test(q);
  const jumps = [];
  if (t?.kind === "email")
    jumps.push({
      id: "email",
      icon: "user",
      text: q,
      detail: "Open this user",
      run: () => lookup(q),
    });
  if (t?.kind === "ip")
    jumps.push({
      id: "ip",
      icon: "globe",
      text: q,
      detail: "Open this IP",
      run: () => openIp(t.value),
    });
  if (t?.kind === "cidr") {
    const prefix = prefixOf(t.value);
    if (prefix && kind !== "ip")
      jumps.push({
        id: "range",
        icon: "search",
        text: `IPs in ${t.value}`,
        detail: "Show the IPs in this range",
        run: () => {
          navigate({ view: "key", siteKey: sk, tab: KIND_TABS.ip });
          history.replaceState(
            null,
            "",
            pageHref(`/keys/${sk}/ips?q=${encodeURIComponent(prefix)}`),
          );
        },
      });
    jumps.push({
      id: "block",
      icon: "ban",
      text: `Block ${t.value}`,
      detail: "Block every IP in this range",
      run: () =>
        openBlock({
          siteKey: sk,
          action: "block",
          targets: [{ kind: "cidr", value: t.value }],
          name: t.value,
        }),
    });
  }
  items = jumps;
  active = jumps.length ? 0 : -1;
  const found = await Promise.all([
    kind !== "user" && (!ipish || t?.kind === "email")
      ? matches("user", q)
      : [],
    kind !== "device" && hex ? matches("device", q) : [],
    kind !== "ip" && ipish && t?.kind !== "cidr" ? matches("ip", q) : [],
  ]);
  if (my !== seq) return;
  items = [
    ...jumps,
    ...found
      .flat()
      .filter(
        (i) =>
          !(t?.kind === "ip" && i.id === `ip:${q}`) &&
          !(t?.kind === "email" && i.text.toLowerCase() === t.value),
      ),
    ...(hex || ipish || t?.kind === "email" ? [] : countries(q)),
  ];
}

const pick = (item) => {
  open = false;
  item.run();
};

const onkeydown = (e) => {
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!items.length) {
      if (e.key === "ArrowDown") onexit?.();
      return;
    }
    if (!open) {
      open = true;
      return;
    }
    active =
      e.key === "ArrowDown"
        ? (active + 1) % items.length
        : (Math.max(active, 0) - 1 + items.length) % items.length;
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    if (open && items[active]) pick(items[active]);
    else {
      open = false;
      onexit?.();
    }
    return;
  }
  if (e.key === "Escape") {
    if (open && items.length) {
      e.preventDefault();
      open = false;
      return;
    }
    ref?.blur();
  }
};
</script>

<div class="relative min-w-0">
  <label for="{uid}-input" class="sr-only">Search {NOUNS[kind] ?? "people"}</label>
  <Input
    id="{uid}-input"
    bind:ref
    type="search"
    size="sm"
    icon="search"
    class="text-sm"
    placeholder={PLACEHOLDER[kind] ?? "Email, IP, device or country"}
    autocomplete="off"
    spellcheck="false"
    role="combobox"
    aria-autocomplete="list"
    aria-expanded={open && items.length > 0}
    aria-controls="{uid}-list"
    aria-activedescendant={open && items[active] ? `${uid}-${active}` : undefined}
    aria-keyshortcuts="/"
    data-page-search
    {value}
    oninput={(e) => {
      value = e.currentTarget.value;
      open = true;
      clearTimeout(timer);
      const q = value.trim();
      timer = setTimeout(() => {
        onfilter(filterText(q));
        suggest(q);
      }, 200);
    }}
    onfocus={() => (open = true)}
    onblur={() => (open = false)}
    {onkeydown}
  />
  {#if open && items.length}
    <ul
      id="{uid}-list"
      role="listbox"
      aria-label="Suggestions"
      class="absolute top-full right-0 left-0 z-50 mt-1 flex max-h-80 min-w-72 flex-col overflow-y-auto rounded-lg border border-border bg-popover p-1 text-[13px] text-popover-foreground"
    >
      {#each items as item, i (item.id)}
        <li
          id="{uid}-{i}"
          role="option"
          aria-selected={i === active}
          class="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 {i === active ? 'bg-accent' : ''}"
          onpointermove={() => (active = i)}
          onpointerdown={(e) => {
            e.preventDefault();
            pick(item);
          }}
        >
          {#if item.flag && flagUrl(item.flag)}
            <img src={flagUrl(item.flag)} alt="" width="16" height="12" class="h-3 w-4 shrink-0 rounded-[2px] object-cover" />
          {:else}
            <Icon name={item.icon} size={14} class="shrink-0 text-muted-foreground" />
          {/if}
          <span class="min-w-0 flex-1 truncate">{item.text}</span>
          {#if item.detail}<span class="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{item.detail}</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</div>
