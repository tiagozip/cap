import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs) => twMerge(clsx(inputs));

export const scrollToTop = (el) => el?.scrollIntoView({ block: "start" });

export const showSection = (el, first = false) => {
  if (first) document.getElementById("main")?.scrollTo({ top: 0 });
  else el.scrollIntoView({ block: "start" });
};

export const isEventId = (text) =>
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text.trim());
