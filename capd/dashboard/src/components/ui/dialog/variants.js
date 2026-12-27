import { cn } from "../../../lib/utils.js";

export const dialogContentVariants = ({ class: className }) =>
  cn(
    "fixed top-1/2 left-1/2 z-[91] grid w-full max-w-[calc(100%-1rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-3xl bg-popover px-7 py-6 max-sm:top-auto max-sm:bottom-[calc(0.5rem+var(--keyboard,0px))] max-sm:translate-y-0 max-sm:px-5 max-sm:pb-5 text-sm text-popover-foreground outline-none",
    className,
  );
