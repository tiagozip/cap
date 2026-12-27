<script>
import { tick, untrack } from "svelte";
import { flagImage, flagSide, flags } from "../../../../src/flags.js";
import { Button, Dialog, Icon } from "../../components/cap/index.js";

let {
  title,
  value,
  plain: plainToo = false,
  preview,
  onpick,
  onclose,
} = $props();

let open = $state(true);
let picked = $state(untrack(() => value ?? (plainToo ? "" : "rainbow")));
let query = $state("");
let search = $state(null);
let grid = $state(null);

const PLAIN = { id: "", name: "Default" };
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");
const found = $derived.by(() => {
  const words = query.split(/\s+/).map(plain).filter(Boolean);
  if (!words.length) return plainToo ? [PLAIN, ...flags] : flags;
  const starts = (f) => Number(plain(f.name).startsWith(words[0]));
  return flags
    .filter((f) =>
      words.every((w) => plain(`${f.name} ${f.words}`).includes(w)),
    )
    .sort((a, b) => starts(b) - starts(a));
});

const show = async () => {
  await tick();
  grid
    ?.querySelector(":checked")
    ?.parentElement.scrollIntoView({ block: "nearest" });
};

const close = () => {
  open = false;
  onclose();
};

const use = () => {
  onpick(picked || null);
  close();
};
</script>

<Dialog
  bind:open
  {title}
  size="md"
  {onclose}
  onOpenAutoFocus={(e) => {
    e.preventDefault();
    if (matchMedia("(hover: hover)").matches) search?.focus();
    show();
  }}
>
  <div class="pt-2">{@render preview(picked)}</div>
  <div class="relative">
    <span class="pointer-events-none absolute inset-y-0 start-3 flex items-center text-muted-foreground"><Icon name="search" size={16} /></span>
    <input
      bind:this={search}
      bind:value={query}
      type="search"
      aria-label="Search flags"
      placeholder="Search {flags.length} flags"
      autocomplete="off"
      spellcheck="false"
      class="h-9 w-full rounded-lg border border-input bg-transparent ps-9 pe-3 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      oninput={() => (query ? grid?.scrollTo({ top: 0 }) : show())}
      onkeydown={(e) => {
        if (e.key !== "Enter" || !found.length) return;
        e.preventDefault();
        if (query && !found.some((f) => f.id === picked)) picked = found[0].id;
        else use();
      }}
    />
  </div>
  <div bind:this={grid} role="radiogroup" aria-label="Flags" class="-m-1 grid h-[min(19rem,36dvh)] shrink-0 grid-cols-3 content-start gap-x-2 gap-y-3 overflow-y-auto overscroll-contain p-1 sm:grid-cols-5">
    {#each found as f (f.id)}
      <label class="tile flex min-w-0 cursor-pointer flex-col gap-1.5 text-center text-[13px] {picked === f.id ? 'font-medium text-foreground' : 'text-muted-foreground'}" title={f.name}>
        <input type="radio" name="flag" value={f.id} bind:group={picked} class="sr-only" />
        <span class="art aspect-[1.5] rounded-[10px] p-1" class:on={picked === f.id}><span class="block h-full rounded-[6px]" style:background={f.id ? `${flagImage(f.id)} ${flagSide(f.id)} / cover` : "var(--chart-plain)"}></span></span>
        <span class="truncate">{f.name}</span>
      </label>
    {:else}
      <p class="col-span-full py-10 text-center text-sm text-muted-foreground" role="status">No flag matches "{query}".</p>
    {/each}
  </div>
  {#snippet footer()}
    <Button onclick={close}>Cancel</Button>
    <Button variant="primary" onclick={use}>{picked ? "Use this flag" : "Use default colors"}</Button>
  {/snippet}
</Dialog>

<style>
  .art {
    box-shadow: inset 0 0 0 1px var(--border);
  }

  .art.on {
    box-shadow: inset 0 0 0 2px var(--foreground);
  }

  .tile:has(:focus-visible) .art {
    outline: 2px solid var(--ring);
    outline-offset: 2px;
  }

  @media (hover: hover) {
    .tile:hover {
      color: var(--foreground);
    }

    .tile:hover .art:not(.on) {
      box-shadow: inset 0 0 0 1px var(--control);
    }
  }
</style>
