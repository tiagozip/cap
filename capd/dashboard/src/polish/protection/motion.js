import { quintOut } from "svelte/easing";

export const calm = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const lift = (_, { y, duration = 140 }) => ({
  duration: calm() ? 120 : duration,
  easing: quintOut,
  css: (t, u) => `opacity:${t};translate:0 ${calm() ? 0 : u * y}px`,
});
