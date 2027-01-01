<script>
import { Dialog } from "bits-ui";
import DialogOverlay from "../../components/ui/dialog/DialogOverlay.svelte";
import { dialogContentVariants } from "../../components/ui/dialog/variants.js";
import Icon from "../../components/ui/icon/Icon.svelte";
import Kbd from "../../components/ui/kbd/Kbd.svelte";
import { app } from "../../lib/state.svelte.js";
import { palette } from "../../lib/ui.svelte.js";
import { accountsOn } from "../../views/keyTabs.js";

const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";

const ALL = [
  {
    name: "General",
    items: [
      ["Open command menu", [mod, "K"]],
      ["Show keyboard shortcuts", ["?"]],
      ["Focus search", ["/"]],
      ["Toggle sidebar", [mod, "B"]],
      ["Undo last change", [mod, "Z"]],
      ["Create site key", ["C"]],
      ["Next or previous site key", ["Alt", "↓", "↑"]],
    ],
  },
  {
    name: "Go to",
    chord: true,
    items: [
      ["Overview", ["G", "O"]],
      ["Events", ["G", "E"]],
      ["Signal clusters", ["G", "B"]],
      ["Protection", ["G", "P"]],
      ["Key settings", ["G", "S"]],
      ["Insights", ["G", "N"]],
      ["Data", ["G", "D"]],
      ["Review", ["G", "R"]],
      ["Account protection", ["G", "C"]],
      ["Lists", ["G", "L"]],
      ["Instance settings", ["G", "I"]],
      ["API", ["G", "A"]],
      ["Switch site key", ["G", "K"]],
    ],
  },
  {
    tabs: ["activity"],
    items: [
      ["Chart metric", ["1", "6"], "to"],
      ["Previous or next range", ["[", "]"], "or"],
    ],
  },
  {
    tabs: ["events"],
    items: [
      ["Next or previous event", ["J", "K"], "or"],
      ["Block", ["B"]],
      ["Flag", ["Shift", "F"]],
      ["Allow", ["Shift", "A"]],
      ["Expand or collapse a group", ["L", "H"], "or"],
    ],
  },
  {
    tabs: ["review"],
    items: [
      ["Block", ["B"]],
      ["Ask for a code", ["C"]],
      ["Mark safe", ["S"]],
      ["Flag or remove flag", ["F"]],
      ["Skip", ["J"]],
      ["Open the user", ["O"]],
      ["Write a note", ["N"]],
      ["Undo", ["U"]],
    ],
  },
  {
    tabs: ["users", "devices", "ips"],
    items: [
      ["Next or previous row", ["J", "K"], "or"],
      ["Preview the row", ["P"]],
      ["Select the row", ["X"]],
      ["Extend the selection", ["Shift", "J"]],
      ["Block", ["B"]],
      ["Mark safe", ["S"]],
      ["Flag or remove flag", ["F"]],
      ["Open the row", ["O"]],
    ],
  },
];

const ACCOUNT_ITEMS = ["Insights", "Data", "Account protection"];

const page = $derived(
  app.route.view === "key" &&
    !app.route.id &&
    ALL.find((g) => g.tabs?.includes(app.route.tab)),
);
const GROUPS = $derived.by(() => {
  const [general, places] = ALL;
  const taken = new Set(
    page
      ? page.items.filter(([, k]) => k.length === 1).map(([, k]) => k[0])
      : [],
  );
  return [
    ...(page ? [{ ...page, name: "On this page" }] : []),
    {
      ...general,
      items: general.items.filter(([, k]) => k.length > 1 || !taken.has(k[0])),
    },
    accountsOn(app.key?.siteKey)
      ? places
      : {
          ...places,
          items: places.items.filter(
            ([label]) => !ACCOUNT_ITEMS.includes(label),
          ),
        },
  ];
});

let panel = $state(null);
let armed = $state(null);
let lit = $state({});
let body = $state(null);
let armTimer;
const litTimers = new Map();

const light = (id, caps) => {
  clearTimeout(litTimers.get(id));
  lit[id] = caps;
  litTimers.set(
    id,
    setTimeout(() => delete lit[id], 900),
  );
};

const capsFor = ([, keys, joiner], group, e) => {
  const key = e.key.toUpperCase();
  const command = e.metaKey || e.ctrlKey;
  if (e.altKey) return null;
  if (group.chord)
    return armed === keys[0] && !command && key === keys[1] ? [0, 1] : null;
  if (keys[0] === mod) return command && key === keys[1] ? [0, 1] : null;
  if (command) return null;
  if (joiner === "to")
    return key.length === 1 && key >= keys[0] && key <= keys[1] ? [0, 1] : null;
  if (keys[0] === "Shift") return e.shiftKey && key === keys[1] ? [0, 1] : null;
  if (e.shiftKey && /^[A-Z]$/.test(key)) return null;
  const at = keys.indexOf(key);
  return at === -1 ? null : [at];
};

const press = (e) => {
  if (e.isComposing || e.repeat || !palette.shortcuts) return;
  const command = e.metaKey || e.ctrlKey;
  let first = null;
  for (const group of armed ? GROUPS.filter((g) => g.chord) : GROUPS)
    for (const item of group.items) {
      const caps = capsFor(item, group, e);
      if (!caps) continue;
      const id = `${group.name}/${item[0]}`;
      light(id, caps);
      first ??= id;
    }
  if (["Shift", "Meta", "Control", "Alt"].includes(e.key)) return;
  clearTimeout(armTimer);
  armed =
    !armed && !command && !e.altKey && e.key.toUpperCase() === "G" ? "G" : null;
  if (armed)
    armTimer = setTimeout(() => {
      armed = null;
    }, 1200);
  if (!first) return;
  if (!(command && e.key.toLowerCase() === "k")) {
    e.preventDefault();
    e.stopPropagation();
  }
  body
    ?.querySelector(`[data-shortcut="${CSS.escape(first)}"]`)
    ?.scrollIntoView({ block: "nearest" });
};

$effect(() => {
  if (!palette.shortcuts) return;
  addEventListener("keydown", press, true);
  return () => {
    removeEventListener("keydown", press, true);
    clearTimeout(armTimer);
    for (const t of litTimers.values()) clearTimeout(t);
    litTimers.clear();
    armed = null;
    lit = {};
  };
});
</script>

<Dialog.Root bind:open={palette.shortcuts}>
  <Dialog.Portal>
    <DialogOverlay />
    <Dialog.Content
      bind:ref={panel}
      data-slot="dialog-content"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        panel?.focus();
      }}
      class={dialogContentVariants({ class: "flex max-h-[calc(100dvh-1rem)] flex-col gap-0 overflow-hidden p-0 max-sm:p-0 sm:max-h-[calc(100dvh-2rem)] sm:max-w-[46rem]" })}
    >
      <div class="flex shrink-0 items-center justify-between ps-7 pe-6 pt-5 pb-2">
        <Dialog.Title class="text-[17px] font-semibold">Keyboard shortcuts</Dialog.Title>
        <Dialog.Close aria-label="Close keyboard shortcuts" class="-me-1 inline-flex size-8 pointer-coarse:size-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-[scale] duration-150 ease-out [@media(hover:hover)]:hover:bg-foreground/7 [@media(hover:hover)]:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100"><Icon name="x" class="size-4" /></Dialog.Close>
      </div>
      <div bind:this={body} class="flex flex-col overflow-y-auto overscroll-contain ps-7 scroll-end-7 pb-6 sm:grid sm:grid-cols-2 sm:items-start sm:gap-x-10">
        {#each [0, 1] as col}
        <div class="max-sm:contents">
        {#each GROUPS.filter((g) => !!g.chord === !!col) as g, i}
          <section class={i ? "mt-4" : `mt-2 ${col ? "max-sm:mt-4" : ""}`}>
            <h3 class="mb-1 text-xs font-medium text-muted-foreground">{g.name}</h3>
            <dl>
              {#each g.items as [label, keys, joiner] (label)}
                {@const id = `${g.name}/${label}`}
                <div data-shortcut={id} data-lit={!!lit[id] || undefined} class="row relative flex h-9 items-center justify-between gap-4 pointer-coarse:h-10">
                  <dt class="text-sm">{label}</dt>
                  <dd class="flex items-center gap-1 text-xs text-muted-foreground">
                    {#each keys as k, i}
                      {#if i && (g.chord || joiner)}<span class="px-0.5 text-faint-foreground">{joiner ?? "then"}</span>{/if}
                      <Kbd size="lg" class="cap" data-lit={lit[id]?.includes(i) || (g.chord && !i && armed === k) || undefined}>{k}</Kbd>
                    {/each}
                  </dd>
                </div>
              {/each}
            </dl>
          </section>
        {/each}
        </div>
        {/each}
      </div>
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .row::before {
    content: "";
    position: absolute;
    inset: 0 -0.625rem;
    border-radius: 10px;
    background-color: var(--accent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 180ms var(--ease-out);
  }

  .row[data-lit]::before {
    opacity: 1;
    transition-duration: 0ms;
  }

  .row > * {
    position: relative;
  }

  .row :global(.cap) {
    transition:
      background-color 180ms var(--ease-out),
      border-color 180ms var(--ease-out),
      color 180ms var(--ease-out);
  }

  .row :global(.cap[data-lit]) {
    border-color: var(--foreground);
    background-color: var(--foreground);
    color: var(--background);
    transition-duration: 0ms;
  }

  @media (prefers-reduced-motion: no-preference) {
    .row :global(.cap) {
      transition:
        background-color 180ms var(--ease-out),
        border-color 180ms var(--ease-out),
        color 180ms var(--ease-out),
        scale 0.25s var(--spring);
    }

    .row :global(.cap[data-lit]) {
      scale: 0.92;
      transition-duration: 0ms, 0ms, 0ms, 70ms;
      transition-timing-function: var(--ease-out);
    }
  }
</style>
