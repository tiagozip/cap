import { liveEvents } from "../../lib/api.js";
import { readProgress } from "../../polish/config-general/install-state.js";
import { remembered } from "../../polish/config-general/remembered.js";

const SETUP_GAP = 3000;
const WORKING_GAP = 15_000;

export const watchProgress = (siteKey, first) => {
  const known = remembered.get(`progress:${siteKey}`);
  const state = $state({
    loaded: !!known,
    lost: false,
    solve: known?.solve ?? null,
    verify: known?.verify ?? null,
    now: known ? Date.now() : 0,
  });
  let busy = false;
  let again = false;
  let last = 0;
  let wait = null;

  const load = async (asked = readProgress(siteKey)) => {
    busy = true;
    last = Date.now();
    const next = await asked;
    busy = false;
    state.lost = !next;
    if (next) {
      state.solve = next.solve;
      state.verify = next.verify;
      state.loaded = true;
    }
    state.now = Date.now();
    if (again) {
      again = false;
      queue();
    }
  };

  const queue = () => {
    if (wait) return;
    if (busy) {
      again = true;
      return;
    }
    const gap =
      state.solve && state.verify?.outcome === "pass" ? WORKING_GAP : SETUP_GAP;
    wait = setTimeout(
      () => {
        wait = null;
        load();
      },
      Math.max(0, last + gap - Date.now()),
    );
  };

  load(first);
  const stop = liveEvents(siteKey, queue);
  const tick = setInterval(() => {
    state.now = Date.now();
  }, 15_000);

  return {
    state,
    stop: () => {
      stop();
      clearInterval(tick);
      clearTimeout(wait);
    },
  };
};
