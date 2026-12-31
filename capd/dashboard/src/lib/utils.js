import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs) => twMerge(clsx(inputs));

export const scrollToTop = (el) => el?.scrollIntoView({ block: "start" });

export const showSection = (el, first = false, smooth = false) => {
  const behavior =
    smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "smooth"
      : "instant";
  if (first) document.getElementById("main")?.scrollTo({ top: 0, behavior });
  else el.scrollIntoView({ block: "start", behavior });
};

export const isEventId = (text) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text.trim());
