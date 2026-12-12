<script>
import AgentIcon from "../../components/cap/AgentIcon.svelte";
import Icon from "../../components/Icon.svelte";
import { compact } from "../../lib/format.js";

let { now, before, limit = 60, totals = [0, 0], href } = $props();

const SHOWN = 6;
const KIND = {
  flags: "Risk flag",
  agents: "AI agent",
  reasons: "Failure reason",
  countries: "Country",
  networks: "Network",
  browsers: "Browser",
  os: "Operating system",
  devices: "Device",
  origins: "Website",
  languages: "Language",
};

const GLYPH = {
  flags: "flag",
  reasons: "ban",
  networks: "server",
  browsers: "globe",
  devices: "monitor",
  origins: "link",
  languages: "globe",
  countries: "globe",
  os: "monitor",
};

const RISKY = new Set(["flags", "agents", "reasons"]);

const moved = $derived.by(() => {
  if (!now || !before) return null;
  const [nowTotal, prevTotal] = totals;
  const floor = Math.max(10, (nowTotal + prevTotal) * 0.002);
  const scale = prevTotal ? nowTotal / prevTotal : 1;
  const prevOf = new Map(
    before.map((t) => [
      t.id,
      {
        full: (t.rows?.length ?? 0) >= limit,
        rows: new Map((t.rows ?? []).map((r) => [r.value, r.n])),
      },
    ]),
  );
  const up = [];
  const down = [];
  for (const tab of now) {
    const prev = prevOf.get(tab.id);
    if (!prev || !tab.rows) continue;
    const seen = new Set();
    const consider = (r, cur, was) => {
      if (Math.max(cur, was) < floor) return;
      const expected = was * scale;
      const score = Math.abs(cur - expected) / Math.sqrt(cur + expected);
      if (score < 3) return;
      if (cur >= was * 2) up.push({ tab, r, cur, was, score });
      else if (cur * 2 <= was) down.push({ tab, r, cur, was, score });
    };
    for (const r of tab.rows) {
      seen.add(r.value);
      const was = prev.rows.get(r.value);
      if (was == null && prev.full) continue;
      consider(r, r.n, was ?? 0);
    }
    if (tab.rows.length < limit)
      for (const [value, was] of prev.rows)
        if (!seen.has(value)) consider({ value, n: 0 }, 0, was);
  }
  const named = new Set();
  const pick = (list, n) =>
    list
      .sort((a, b) => b.score - a.score)
      .filter((m) => {
        const name = m.tab.name(m.r).replace(/^AI agent: /, "");
        if (named.has(name)) return false;
        named.add(name);
        return true;
      })
      .slice(0, n);
  return { up: pick(up, SHOWN), down: pick(down, 3) };
});

const ratio = (m) => {
  if (!m.was) return "New";
  const x = m.cur / m.was;
  if (x < 1) return `−${Math.round((1 - x) * 100)}%`;
  return `${x >= 100 ? ">99" : x >= 10 ? Math.round(x) : x.toFixed(1)}×`;
};
</script>

{#snippet icon(m)}
  <span class="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
    {#if m.tab.id === "agents"}<AgentIcon id={m.r.value} />
    {:else if m.tab.icon}{@render m.tab.icon(m.r)}
    {:else}<Icon name={GLYPH[m.tab.id] ?? "activity"} size={15} />{/if}
  </span>
{/snippet}

{#snippet row(m, up)}
  {@const name = m.tab.name(m.r)}
  <li>
    <a
      href={href([`${m.tab.field}:${m.r.value}`])}
      class="-mx-2 grid grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-2 outline-none transition-[background-color] duration-150 focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"
      title={name}
    >
      {@render icon(m)}
      <span class="flex min-w-0 flex-col">
        <span class="line-clamp-2 text-sm text-pretty">{name}</span>
        <span class="text-xs text-muted-foreground tabular-nums">{KIND[m.tab.id] ?? m.tab.column}, {m.was ? `${up ? "up" : "down"} from ${compact(m.was)}` : "new this week"}</span>
      </span>
      <span class="text-sm font-medium tabular-nums {up && RISKY.has(m.tab.id) ? 'text-destructive' : up ? 'text-foreground' : 'text-muted-foreground'}">{ratio(m)}</span>
    </a>
  </li>
{/snippet}

{#if moved}
  {#if moved.up.length || moved.down.length}
    <div class="flex flex-col gap-4">
      {#if moved.up.length}
        <div class="flex flex-col gap-1">
          <p class="text-xs text-muted-foreground">Doubled or more</p>
          <ul class="flex flex-col">
            {#each moved.up as m (`${m.tab.id}:${m.r.value}`)}{@render row(m, true)}{/each}
          </ul>
        </div>
      {/if}
      {#if moved.down.length}
        <div class="flex flex-col gap-1">
          <p class="text-xs text-muted-foreground">Halved or more</p>
          <ul class="flex flex-col">
            {#each moved.down as m (`${m.tab.id}:${m.r.value}`)}{@render row(m, false)}{/each}
          </ul>
        </div>
      {/if}
    </div>
  {:else}
    <p class="text-sm text-muted-foreground">Nothing doubled or halved since last week.</p>
  {/if}
{/if}
