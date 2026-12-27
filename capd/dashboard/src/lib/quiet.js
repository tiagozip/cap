import { busy } from "./loading.svelte.js";

export const quiet = () =>
  new Promise((resolve) => {
    const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
    const look = () => {
      if (busy()) setTimeout(look, 200);
      else idle(resolve);
    };
    setTimeout(look, 500);
  });
