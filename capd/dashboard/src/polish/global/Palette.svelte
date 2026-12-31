<script>
import { Dialog } from "bits-ui";
import { tick, untrack } from "svelte";
import Icon from "../../components/Icon.svelte";
import Kbd from "../../components/ui/kbd/Kbd.svelte";
import { prepare } from "../../lib/ahead.js";
import { dismissMenus, onDismiss } from "../../lib/dismiss.js";
import { warm } from "../../lib/pages.svelte.js";
import { app, keyPath, pageHref } from "../../lib/state.svelte.js";
import { palette } from "../../lib/ui.svelte.js";
import { warm as warmProfile } from "../../views/accounts/place.js";
import { aboveKeyboard } from "../overlays/keyboard.js";
import {
  buildCommands,
  canLookUp,
  currentKey,
  fallbackCommands,
  labelHits,
  poolCommands,
  pushRecent,
  queryCommands,
  rank,
  readRecent,
  remoteCommands,
} from "./commands.js";
import { peekPool, warmPool } from "./pool.js";
import { readUsage, recordUse } from "./usage.js";

const GROUP_ORDER = ["Go to", "This page", "Site keys", "Events", "Actions"];

const KINDS = {
  "This page": "On this page",
  "Go to": "Page",
  "Site keys": "Site key",
  Events: "Events",
  "AI agents": "AI agent",
  "Instance settings": "Setting",
  Actions: "Action",
  Docs: "Docs",
  Protection: "Action",
  "Signal clusters": "Signal cluster",
  Rules: "Rule",
};

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

let query = $state("");
let picked = $state(null);
let input = $state(null);
let list = $state(null);
let dialog = $state(null);
let recent = $state(readRecent());
let levels = $state([]);
let remote = $state.raw({ q: "", items: [] });
let ran = false;
let pointer = null;
let seq = 0;
let usage = $state.raw(readUsage());
let pool = $state.raw(peekPool(null));
let settled = $state.raw({
  pool: peekPool(null),
  remote: { q: "", items: [] },
});
const answers = new Map();
let opener = null;
let built = [];
const counts = $state({});
const asked = new Set();

const all = $derived.by(() => {
  if (palette.open) built = buildCommands();
  return built;
});
const byId = $derived(new Map(all.map((c) => [c.id, c])));
const level = $derived(levels.at(-1));
const typed = $derived(query.trim());

$effect.pre(() => {
  if (!palette.open) return;
  untrack(() => {
    ran = false;
    pointer = null;
    levels = [];
    recent = readRecent();
    query = palette.early;
    palette.early = "";
    picked = null;
    remote = { q: "", items: [] };
    usage = readUsage();
    const siteKey = currentKey()?.siteKey;
    pool = peekPool(siteKey);
    settled = { pool, remote };
    if (siteKey)
      warmPool(siteKey).then((next) => {
        if (palette.open && currentKey()?.siteKey === siteKey) pool = next;
      });
    palette.used = true;
    asked.clear();
    for (const id in counts) delete counts[id];
  });
});

$effect(() => {
  if (!palette.open) return;
  dismissMenus();
  untrack(() => input)?.focus({ preventScroll: true });
  return onDismiss((e) => {
    if (e.type === "popstate") palette.open = false;
  });
});

$effect(() => {
  if (dialog) return aboveKeyboard(dialog);
});

$effect(() => {
  const q = typed;
  if (!palette.open || levels.length || !canLookUp(q)) {
    seq++;
    return;
  }
  const my = ++seq;
  const t = setTimeout(async () => {
    const found = answers.get(answerId(q));
    const items =
      found && Date.now() - found.at < 30_000
        ? found.items
        : await remoteCommands(q);
    if (items !== found?.items)
      answers.set(answerId(q), { at: Date.now(), items });
    if (my !== seq) return;
    remote = { q, items };
  }, 120);
  return () => clearTimeout(t);
});

const looking = $derived(!level && remote.q !== typed && canLookUp(typed));

const answerId = (q) => `${currentKey()?.siteKey}:${q}`;

const answered = ({ q, items }) => {
  if (!items.length || !typed) return [];
  if (!typed.startsWith(q) && !q.startsWith(typed)) return [];
  const wanted = typed.toLowerCase();
  return items
    .filter(
      (c) =>
        q === typed ||
        c.label.toLowerCase().includes(wanted) ||
        c.keywords?.toLowerCase().includes(wanted),
    )
    .map((c) => ({
      ...c,
      score: c.label.toLowerCase().startsWith(wanted) ? 92 : 58,
      hits: labelHits(typed, c.label),
    }));
};

const matches = (from) => {
  const boost = usage.booster(typed);
  const seen = new Set();
  return [
    ...queryCommands(typed, from.pool),
    ...rank(typed, [...all, ...poolCommands(from.pool)], boost),
    ...answered(from.remote),
  ]
    .sort((a, b) => b.score - a.score)
    .filter((c) => !seen.has(c.id) && seen.add(c.id));
};

const browse = () => {
  const recents = recent
    .map((id) => byId.get(id))
    .filter((c) => c && !c.current)
    .slice(0, 4);
  const seen = new Set(recents.map((c) => c.id));
  const out = recents.length ? [{ name: "Recent", items: recents }] : [];
  for (const name of GROUP_ORDER) {
    const items = all
      .filter(
        (c) => c.group === name && !c.deep && !c.current && !seen.has(c.id),
      )
      .slice(0, name === "Site keys" ? 6 : 12);
    if (items.length) out.push({ name, items });
  }
  return out;
};

const SHOWN = 9;

const search = () => {
  const ready = matches(settled);
  const shown = ready
    .filter((c) => c.score > ready[0].score * 0.4)
    .slice(0, SHOWN);
  const out = ready.length
    ? [{ name: "Results", bare: true, items: shown }]
    : [
        {
          name: looking ? `Search for “${typed}”` : `No results for “${typed}”`,
          items: fallbackCommands(typed),
        },
      ];
  if (pool === settled.pool && remote === settled.remote) return out;
  const known = new Set(ready.map((c) => c.id));
  const late = matches({ pool, remote })
    .filter((c) => !known.has(c.id))
    .slice(0, 4);
  if (late.length) out.push({ name: "Late results", bare: true, items: late });
  return out;
};

const levelItems = () => {
  const { children } = level.command;
  if (typeof children !== "function")
    return typed ? rank(typed, children) : children;
  const items = children(typed, pool);
  return typed && !level.command.answers ? rank(typed, items) : items;
};

const groups = $derived.by(() => {
  if (!level) return typed ? search() : browse();
  const items = levelItems();
  if (items.length) return [{ name: level.label, bare: true, items }];
  return [
    {
      name: typed ? `No results for “${typed}”` : "Nothing here",
      items: [
        {
          id: "fallback:everywhere",
          label: "Search everywhere",
          icon: "search",
          choose: () => {
            levels = [];
            picked = null;
          },
        },
      ],
    },
  ];
});

const flat = $derived(groups.flatMap((g) => g.items));
const positions = $derived(new Map(flat.map((c, i) => [c.id, i])));
const active = $derived.by(() => {
  if (positions.has(picked)) return positions.get(picked);
  if (typed) return 0;
  const first = flat.findIndex((c) =>
    c.choose ? c.current : !c.current || c.children?.length,
  );
  return Math.max(0, first);
});
const current = $derived(flat[active]);

const measureOnce = (c) => {
  if (asked.has(c.id)) return;
  asked.add(c.id);
  c.measure().then(
    (text) => {
      if (text) counts[c.id] = text;
    },
    () => {},
  );
};

$effect(() => {
  const wanted = flat.slice(0, 12).filter((c) => c.measure && !asked.has(c.id));
  if (!wanted.length) return;
  const t = setTimeout(() => wanted.slice(0, 5).forEach(measureOnce), 150);
  return () => clearTimeout(t);
});

const fetchAhead = (to) => {
  const { view, siteKey, tab, id } = to;
  warm(to);
  if (id)
    warmProfile(
      new URL(
        pageHref(`/keys/${siteKey}/${tab}/${encodeURIComponent(id)}`),
        document.baseURI,
      ),
    );
  if (navigator.connection?.saveData) return;
  prepare(
    to,
    view === "key" && siteKey !== app.key?.siteKey ? [keyPath(siteKey)] : [],
  );
};

$effect(() => {
  const to = palette.open && (picked || typed) && current?.to;
  if (!to) return;
  const t = setTimeout(fetchAhead, 100, to);
  return () => clearTimeout(t);
});

const note = $derived(level?.command.note);

const optionId = (c) => `cmdk-${c.id.replace(/[^a-z0-9]/gi, "-")}`;

const reveal = async () => {
  await tick();
  if (!list) return;
  if (active === 0) {
    list.scrollTop = 0;
    return;
  }
  list
    .querySelector('[aria-selected="true"]')
    ?.scrollIntoView({ block: "nearest" });
};

const pick = (i) => {
  picked = flat[Math.max(0, Math.min(flat.length - 1, i))]?.id ?? null;
  reveal();
};

const move = (delta, held) => {
  const next = active + delta;
  if (next >= 0 && next < flat.length) return pick(next);
  if (!held) pick(next < 0 ? flat.length - 1 : 0);
};

const oninput = () => {
  picked = null;
  settled = { pool, remote };
  if (list) list.scrollTop = 0;
};

const enter = async (c) => {
  levels = [
    ...levels,
    {
      id: c.id,
      label: c.crumb ?? c.label,
      command: c,
      from: { query, picked: c.id },
    },
  ];
  query = "";
  picked = null;
  input?.focus({ preventScroll: true });
  await tick();
  reveal();
};

const back = async (depth = levels.length - 1) => {
  const { from } = levels[depth];
  levels = levels.slice(0, depth);
  query = from.query;
  picked = from.picked;
  input?.focus({ preventScroll: true });
  await tick();
  reveal();
};

const run = async (c) => {
  if (!c) return;
  if (c.choose && (level || !c.run)) {
    picked = c.id;
    c.choose();
    input?.focus({ preventScroll: true });
    return;
  }
  if (!c.run) return enter(c);
  if (!c.dynamic && !c.verb) {
    if (byId.has(c.id)) pushRecent(c.id);
    recordUse(c.id, level ? "" : typed);
  }
  ran = true;
  const { route } = app;
  palette.open = false;
  await tick();
  c.run();
  if (app.route === route && !app.createKeyOpen)
    opener?.focus?.({ preventScroll: true });
};

const opens = (c) => typeof c?.children === "function" || !!c?.children?.length;

const verbOf = (c) => {
  if (c?.verb) return c.verb;
  if (c?.choose && (level || !c.run)) return "Choose";
  return c && !c.run ? "Continue" : "Open";
};

const keydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "?" && !query) {
    e.preventDefault();
    palette.open = false;
    palette.shortcuts = true;
    return;
  }
  if (e.key === "Backspace" && !query && levels.length) {
    e.preventDefault();
    if (!e.repeat) back();
    return;
  }
  const deeper =
    e.key === "Tab" ||
    (e.key === "ArrowRight" && e.currentTarget.selectionStart === query.length);
  if (deeper && !e.shiftKey && opens(current)) {
    e.preventDefault();
    enter(current);
    return;
  }
  const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;
  if (e.key === "ArrowDown" || (ctrl && e.key === "n")) {
    e.preventDefault();
    move(1, e.repeat);
  } else if (e.key === "ArrowUp" || (ctrl && e.key === "p")) {
    e.preventDefault();
    move(-1, e.repeat);
  } else if (e.key === "PageDown") {
    e.preventDefault();
    pick(active + 5);
  } else if (e.key === "PageUp") {
    e.preventDefault();
    pick(active - 5);
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (e.repeat) return;
    run(current);
  }
};

const hover = (e, c) => {
  if (e.pointerType === "touch") return;
  const at = `${e.clientX},${e.clientY}`;
  const moved = pointer !== null && pointer !== at;
  pointer = at;
  if (moved) picked = c.id;
};

const segments = (label, hits) => {
  if (!hits?.length) return [{ text: label, hit: false }];
  const set = new Set(hits);
  const out = [];
  for (let i = 0; i < label.length; i++) {
    const hit = set.has(i);
    const last = out.at(-1);
    if (last?.hit === hit) last.text += label[i];
    else out.push({ text: label[i], hit });
  }
  return out;
};

const aside = (c) =>
  c.current
    ? "Current"
    : (counts[c.id] ??
      c.hint ??
      (typed && !level ? KINDS[c.group] : undefined));
</script>

<Dialog.Root bind:open={palette.open}>
  <Dialog.Portal>
    <Dialog.Overlay data-slot="palette-overlay" class="fixed inset-0 z-[90] bg-black/20 dark:bg-black/45" />
    <Dialog.Content
      bind:ref={dialog}
      data-slot="palette"
      preventScroll={false}
      onEscapeKeydown={(e) => {
        if (!levels.length) return;
        e.preventDefault();
        back();
      }}
      class="fixed start-1/2 top-(--palette-top) z-[91] flex w-[calc(100%-1.5rem)] max-w-[40rem] -translate-x-1/2 flex-col overflow-hidden rounded-3xl bg-popover text-popover-foreground outline-none rtl:translate-x-1/2"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        if (!dialog?.contains(document.activeElement)) opener = document.activeElement;
        input?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={(e) => {
        if (ran) e.preventDefault();
      }}
    >
      <Dialog.Title class="sr-only">Command menu</Dialog.Title>
      <Dialog.Description class="sr-only">Search for keys, pages, settings, actions, users, devices, IPs, events and docs. Use the arrow keys to move and Enter to open.</Dialog.Description>
      <div class="flex h-13 shrink-0 items-center gap-3 border-b border-border ps-5 pe-4">
        <Icon name="search" size={18} class="shrink-0 text-muted-foreground" />
        {#if levels.length}
          <nav aria-label="Command levels" class="flex min-w-0 shrink items-center gap-1 text-[13px] text-muted-foreground">
            {#each levels as l, i (l.id)}
              {#if i === levels.length - 1}
                <span class="cmdk-crumb truncate rounded-md bg-muted px-2 py-0.5 text-foreground">{l.label}</span>
              {:else}
                <button type="button" class="cmdk-crumb shrink-0 cursor-pointer truncate rounded-md bg-muted px-2 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:text-foreground" onclick={() => back(i + 1)}>{l.label}</button>
                <Icon name="right" size={12} class="shrink-0 text-faint-foreground" />
              {/if}
            {/each}
          </nav>
        {/if}
        <input
          bind:this={input}
          bind:value={query}
          {oninput}
          onkeydown={keydown}
          class="h-full min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-faint-foreground sm:text-[15px]"
          placeholder={level ? (level.command.placeholder ?? "Search") : "Search or type a command"}
          type="text"
          aria-label="Search"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmdk-list"
          aria-autocomplete="list"
          aria-describedby={note ? "cmdk-note" : undefined}
          aria-activedescendant={current ? optionId(current) : undefined}
          autocomplete="off"
          autocapitalize="off"
          enterkeyhint="go"
          spellcheck="false"
        />
        <Kbd class="max-sm:hidden shrink-0 px-1.5">Esc</Kbd>
        <Dialog.Close aria-label="Close command menu" class="touch -me-1 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"><Icon name="x" size={18} /></Dialog.Close>
      </div>

      <div bind:this={list} id="cmdk-list" role="listbox" aria-label="Results" class="cmdk-list min-h-0 overflow-y-auto overscroll-contain">
        <div class="p-2.5">
          {#if note}
            <p id="cmdk-note" class="px-2.5 pt-2 pb-2.5 text-[13px] leading-5 text-pretty text-muted-foreground">{note}</p>
          {/if}
          {#each groups as g (g.name)}
            <div role="group" aria-label={g.name} class="cmdk-group">
              {#if !g.bare}
                <div class="truncate px-2.5 pt-2.5 pb-1 text-[12px] font-medium text-muted-foreground" aria-hidden="true">{g.name}</div>
              {/if}
              {#each g.items as c (c.id)}
                {@const on = c === current}
                {@const side = aside(c)}
                <div
                  id={optionId(c)}
                  role="option"
                  tabindex="-1"
                  aria-selected={on}
                  data-active={on || undefined}
                  class="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-sm text-foreground select-none active:bg-accent data-active:bg-accent pointer-coarse:h-11"
                  onpointermove={(e) => hover(e, c)}
                  onclick={() => run(c)}
                  onkeydown={() => {}}
                >
                  <Icon name={c.icon} size={16} class="shrink-0 text-muted-foreground" />
                  <span class="min-w-0 truncate">
                    {#each segments(c.label, c.hits) as s}{#if s.hit}<mark class="cmdk-hit">{s.text}</mark>{:else}{s.text}{/if}{/each}
                  </span>
                  {#if c.external}<Icon name="external" size={13} class="shrink-0 text-faint-foreground" />{/if}
                  <span class="ms-auto flex min-w-0 shrink items-center gap-2 ps-2">
                    {#if side}
                      <span class="truncate text-[13px] text-muted-foreground tabular-nums">{side}</span>
                    {/if}
                    {#if c.current && c.choose}
                      <Icon name="check" size={16} class="shrink-0 text-foreground" />
                    {/if}
                    {#if c.shortcut}
                      <span class="flex shrink-0 gap-1 max-sm:hidden">{#each c.shortcut as k}<Kbd>{k}</Kbd>{/each}</span>
                    {/if}
                    {#if opens(c)}
                      <span
                        role="presentation"
                        class="-me-1.5 grid size-7 shrink-0 place-items-center rounded-md text-faint-foreground pointer-coarse:size-11 pointer-coarse:justify-items-end pointer-coarse:pe-1.5 {c.run ? '[@media(hover:hover)]:hover:bg-foreground/7 [@media(hover:hover)]:hover:text-foreground' : ''}"
                        onclick={(e) => {
                          e.stopPropagation();
                          enter(c);
                        }}
                      ><Icon name="right" size={14} /></span>
                    {/if}
                  </span>
                </div>
              {/each}
            </div>
          {/each}
        </div>
      </div>
      <div class="sr-only" role="status">{typed && !looking ? `${flat.length} ${flat.length === 1 ? "result" : "results"}` : ""}</div>

      <div class="hidden h-10 shrink-0 items-center gap-4 border-t border-border px-5 text-[12px] text-muted-foreground sm:flex" aria-hidden="true">
        <span class="flex items-center gap-1.5"><Kbd>↑</Kbd><Kbd>↓</Kbd> Move</span>
        <span class="flex items-center gap-1.5"><Kbd>↵</Kbd> {verbOf(current)}</span>
        {#if opens(current) && current.run}
          <span class="flex items-center gap-1.5"><Kbd>→</Kbd> More</span>
        {/if}
        {#if levels.length}
          <span class="flex items-center gap-1.5"><Kbd>⌫</Kbd> Back</span>
        {/if}
        <span class="ms-auto flex items-center gap-1.5"><Kbd>?</Kbd> Shortcuts</span>
        <span class="flex items-center gap-1.5"><Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd><Kbd>K</Kbd> Close</span>
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  :global([data-slot="palette"]) {
    --palette-top: 0.75rem;
    max-height: min(
      34rem,
      calc(100dvh - var(--keyboard, 0px) - var(--palette-top) - 0.75rem)
    );
    box-shadow: 0 0 0 1px var(--overlay-edge, var(--border)), var(--overlay-depth-lg, none);
    transition: opacity 90ms var(--ease-out);
  }

  @media (min-width: 40rem) {
    :global([data-slot="palette"]) {
      --palette-top: 12vh;
    }
  }

  :global([data-slot="palette-overlay"]) {
    transition: opacity 90ms var(--ease-out);
  }

  :global([data-slot="palette"][data-ending-style]),
  :global([data-slot="palette-overlay"][data-ending-style]) {
    opacity: 0;
    pointer-events: none;
  }

  .cmdk-list {
    scroll-padding-block: 0.375rem;
    scrollbar-width: none;
  }

  .cmdk-crumb {
    max-width: 12rem;
  }

  .cmdk-group + .cmdk-group {
    margin-top: 0.25rem;
  }

  .cmdk-hit {
    border-radius: 3px;
    background-color: color-mix(in oklab, var(--foreground) 11%, transparent);
    color: inherit;
  }
</style>
