import { tv } from "../../../lib/variants.js";

export const badgeVariants = tv({
  base: "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 py-0.5 font-medium whitespace-nowrap transition-ring outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:pointer-events-none [&>svg]:size-3!",
  variants: {
    variant: {
      secondary: "bg-foreground/7 text-secondary-foreground",
      destructive:
        "bg-destructive/10 text-(--badge-red-fg) dark:bg-destructive/15",
      outline: "border border-border text-foreground",
      blue: "bg-(--badge-blue-bg) text-(--badge-blue-fg)",
      green: "bg-(--badge-green-bg) text-(--badge-green-fg)",
      amber:
        "bg-[oklch(82%_0.15_82/0.24)] text-(--badge-amber-fg) dark:bg-(--badge-amber-bg)",
      neutral:
        "bg-foreground/7 text-muted-foreground [a,button]:hover:bg-foreground/12",
    },
    size: {
      default: "h-6 rounded-[6px] px-2 text-sm",
      sm: "h-5 rounded-[5px] px-1.5 text-xs",
    },
  },
});
