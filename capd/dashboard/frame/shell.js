import { render } from "svelte/server";
import App from "../src/App.svelte";
import { pull } from "../src/lib/pages.svelte.js";
import { app } from "../src/lib/state.svelte.js";

export const draw = async () => {
  await pull("activity");
  const key = { siteKey: "first", name: "", accounts: true, solvesLast24h: 1 };
  Object.assign(app, {
    ready: true,
    keys: [key],
    key,
    route: { view: "key", siteKey: "first", tab: "activity" },
  });
  return render(App).body;
};
