import { tv } from "../../../lib/variants.js";

export const toggleVariants = tv({
  base: "group/toggle inline-flex items-center justify-center gap-1 rounded-lg bg-transparent text-sm font-medium whitespace-nowrap transition-ring outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [--toggle-on:color-mix(in_srgb,var(--foreground)_8%,transparent)] aria-pressed:bg-(--toggle-on) aria-pressed:hover:bg-(--toggle-on) data-[state=on]:bg-(--toggle-on) data-[state=on]:hover:bg-(--toggle-on) dark:[--toggle-on:color-mix(in_srgb,var(--foreground)_12%,transparent)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  variants: {
    size: {
      default: "h-8 min-w-8 px-2",
      lg: "h-9 min-w-9 px-2.5",
    },
  },
  defaultVariants: { size: "default" },
});
