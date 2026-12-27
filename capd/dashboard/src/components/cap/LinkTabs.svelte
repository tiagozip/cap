<script module>
const left = new Map();
</script>

<script>
import { untrack } from "svelte";

let { items, label } = $props();

let nav = $state(null);
let face = $state(null);
let placed = $state(false);
let spot = null;

const place = (from) => {
  const link = nav?.querySelector("[aria-current]");
  if (!link?.offsetWidth) return;
  const to = {
    translate: `${link.offsetLeft + 8}px 0`,
    width: `${link.offsetWidth - 16}px`,
  };
  spot = to;
  placed = true;
  Object.assign(face.style, to);
  if (
    !from ||
    (from.translate === to.translate && from.width === to.width) ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const style = getComputedStyle(face);
  const grown = Number.parseFloat(from.width) / Number.parseFloat(to.width);
  face.animate(
    [
      { translate: from.translate, scale: `${grown} 1` },
      { translate: to.translate, scale: "1 1" },
    ],
    {
      duration: 200,
      easing: style.getPropertyValue("--ease-out").trim() || "ease-out",
    },
  );
};

$effect(() => {
  items.find((t) => t.current)?.href;
  untrack(() => {
    const before = left.get(label);
    left.delete(label);
    place(
      spot ??
        (before && performance.now() - before.at < 500 ? before.spot : null),
    );
  });
});

$effect(() => {
  const watch = new ResizeObserver(() => {
    if (!face.getAnimations().length) place();
  });
  watch.observe(nav);
  return () => {
    watch.disconnect();
    if (spot) left.set(untrack(() => label), { spot, at: performance.now() });
  };
});
</script>

<nav bind:this={nav} class="relative flex gap-1 px-2 md:px-3" aria-label={label}>
  {#each items as t (t.href)}
    <a
      href={t.href}
      aria-current={t.current ? "page" : undefined}
      class="group relative flex h-12 items-center rounded-md text-sm font-medium whitespace-nowrap outline-none after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset {t.current && !placed ? 'after:bg-foreground' : ''}"
      onclick={t.onclick}
    ><span class="trail rounded-md px-2 py-1 {t.current ? 'text-foreground' : 'text-muted-foreground [@media(hover:hover)]:group-hover:bg-nav-hover [@media(hover:hover)]:group-hover:text-foreground'}">{t.label}</span></a>
  {/each}
  <span bind:this={face} aria-hidden="true" class="pointer-events-none absolute bottom-0 left-0 h-0.5 origin-left rounded-full bg-foreground forced-colors:bg-[Highlight] {placed ? '' : 'hidden'}"></span>
</nav>
