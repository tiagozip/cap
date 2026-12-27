import { tv } from "../../../lib/variants.js";

export const buttonVariants = tv({
  base: "group/button relative isolate inline-flex shrink-0 items-center justify-center rounded-lg bg-clip-padding text-sm font-medium whitespace-nowrap transition-[box-shadow,outline-color,scale] duration-(--ring-duration) ease-(--ease-out) outline-none motion-reduce:transition-none select-none before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:border before:border-transparent before:transition-[scale] before:duration-150 before:ease-out motion-reduce:before:transition-none motion-safe:active:not-aria-[haspopup]:not-aria-busy:scale-[0.97] [&.w-full]:motion-safe:active:not-aria-[haspopup]:not-aria-busy:scale-[0.99] disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  variants: {
    variant: {
      default: "t-raise t-raise-primary text-brand-foreground",
      outline: "t-raise t-raise-outline text-foreground",
      secondary: "t-raise t-raise-secondary text-secondary-foreground",
      ghost:
        "text-foreground hover:before:bg-foreground/7 aria-expanded:before:bg-foreground/7 active:not-aria-[haspopup]:before:bg-foreground/12",
      destructive: "t-raise t-raise-destructive text-destructive-foreground",
      link: "text-primary underline-offset-4 hover:underline",
    },
    size: {
      default:
        "h-8 gap-1.5 px-2.5 has-[>svg:first-child]:ps-2 has-[>svg:last-child]:pe-2",
      sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 [&_svg:not([class*='size-'])]:size-3.5",
      lg: "h-9 gap-1.5 px-3.5 has-[>svg:first-child]:ps-3 has-[>svg:last-child]:pe-3",
      icon: "size-8",
      "icon-xs":
        "size-6 rounded-[min(var(--radius-md),10px)] [&_svg:not([class*='size-'])]:size-3",
      "icon-sm": "size-7 rounded-[min(var(--radius-md),12px)]",
      "icon-lg": "size-9",
    },
  },
  compoundVariants: [
    {
      variant: "link",
      class: "px-0",
    },
  ],
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});
