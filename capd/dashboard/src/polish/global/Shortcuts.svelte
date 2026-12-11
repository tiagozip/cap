<script>
import { Dialog } from "bits-ui";
import DialogOverlay from "../../components/ui/dialog/DialogOverlay.svelte";
import Icon from "../../components/ui/icon/Icon.svelte";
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
    ],
  },
  {
    name: "Go to",
    chord: true,
    items: [
      ["Overview", ["G", "O"]],
      ["Events", ["G", "E"]],
      ["Explore", ["G", "X"]],
      ["Insights", ["G", "N"]],
      ["Users", ["G", "U"]],
      ["Protection", ["G", "P"]],
      ["Key settings", ["G", "S"]],
      ["Instance settings", ["G", "I"]],
      ["API and MCP", ["G", "A"]],
      ["Switch site key", ["G", "K"]],
    ],
  },
  {
    name: "Overview",
    items: [
      ["Chart metric", ["1", "6"], "to"],
      ["Previous or next range", ["[", "]"], "or"],
    ],
  },
  {
    name: "Events",
    items: [
      ["Next or previous event", ["J", "K"], "or"],
      ["Expand or collapse a group", ["L", "H"], "or"],
    ],
  },
  {
    name: "Review",
    items: [
      ["Block", ["B"]],
      ["Ask for a code", ["C"]],
      ["Mark safe", ["S"]],
      ["Skip", ["J"]],
      ["Open the user", ["O"]],
      ["Write a note", ["N"]],
      ["Undo", ["U"]],
    ],
  },
  {
    name: "Users, devices and IPs",
    items: [
      ["Next or previous row", ["J", "K"], "or"],
      ["Select the row", ["X"]],
      ["Extend the selection", ["Shift", "J"]],
      ["Block", ["B"]],
      ["Mark safe", ["S"]],
      ["Open the row", ["O"]],
    ],
  },
];

const ACCOUNT_ITEMS = ["Explore", "Insights", "Users"];
const ACCOUNT_GROUPS = ["Review", "Users, devices and IPs"];

const GROUPS = $derived(
  accountsOn(app.key?.siteKey)
    ? ALL
    : ALL.filter((g) => !ACCOUNT_GROUPS.includes(g.name)).map((g) => ({
        ...g,
        items: g.items.filter(([label]) => !ACCOUNT_ITEMS.includes(label)),
      })),
);
</script>

<Dialog.Root bind:open={palette.shortcuts}>
  <Dialog.Portal>
    <DialogOverlay />
    <Dialog.Content
      data-slot="dialog-content"
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        e.currentTarget?.focus?.();
      }}
      class="fixed top-1/2 left-1/2 z-[91] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[30rem] sm:max-w-[46rem] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl bg-popover text-popover-foreground outline-none"
    >
      <div class="flex shrink-0 items-center justify-between px-6 pt-6 pb-2">
        <Dialog.Title class="text-[17px] font-semibold">Keyboard shortcuts</Dialog.Title>
        <Dialog.Close aria-label="Close keyboard shortcuts" class="-me-1 inline-flex size-8 cursor-pointer items-center justify-center rounded-full bg-foreground/5 text-muted-foreground transition-[background-color,color,scale] duration-150 ease-out [@media(hover:hover)]:hover:bg-foreground/10 [@media(hover:hover)]:hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:scale-[0.96] motion-reduce:transition-none motion-reduce:active:scale-100"><Icon name="x" class="size-4" /></Dialog.Close>
      </div>
      <div class="flex flex-col overflow-y-auto px-6 pb-6 sm:grid sm:grid-cols-2 sm:items-start sm:gap-x-10">
        {#each [0, 1] as col}
        <div class="max-sm:contents">
        {#each GROUPS.filter((_, i) => i % 2 === col) as g}
          <section class={GROUPS.indexOf(g) === 0 ? "mt-2" : `mt-4 ${GROUPS.indexOf(g) === 1 ? "sm:mt-2" : ""}`} style:order={GROUPS.indexOf(g)}>
            <h3 class="mb-1 text-[13px] font-medium text-muted-foreground">{g.name}</h3>
            <dl>
              {#each g.items as [label, keys, joiner]}
                <div class="flex h-10 items-center justify-between gap-4 border-b border-border/60 last:border-b-0">
                  <dt class="text-[14px]">{label}</dt>
                  <dd class="flex items-center gap-1 text-[12px] text-muted-foreground">
                    {#each keys as k, i}
                      {#if i && (g.chord || joiner)}<span class="px-0.5 text-faint-foreground">{joiner ?? "then"}</span>{/if}
                      <kbd class="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border bg-muted/50 px-1.5 font-sans text-[12px] text-foreground">{k}</kbd>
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
