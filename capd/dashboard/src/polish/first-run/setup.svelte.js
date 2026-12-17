import { untrack } from "svelte";
import { api, liveEvents, qs } from "../../lib/api.js";
import { undoable } from "../../lib/ui.svelte.js";

export const setup = $state({});

const storeKey = (sk) => `cap_onboarded:${sk}`;

const remember = (sk) => {
  try {
    localStorage.setItem(storeKey(sk), "1");
  } catch {}
};

export const stepsDone = (counts) => [
  !!counts && counts.challenges + counts.solved + counts.verified > 0,
  !!counts && counts.solved + counts.verified > 0,
  !!counts && counts.verified > 0,
];

export const pendingSetup = (sk) => {
  const s = setup[sk];
  return !!s && !s.hidden && s.startedDone === false;
};

export const closeSetup = (sk) => {
  if (setup[sk]) setup[sk].hidden = true;
  remember(sk);
};

export const skipSetup = (sk) => {
  if (!setup[sk]) return;
  setup[sk].hidden = true;
  undoable({
    message: "Setup skipped for this key",
    commit: () => remember(sk),
    undo: () => {
      if (setup[sk]) setup[sk].hidden = false;
    },
  });
};

const watchers = {};

async function check(sk) {
  const s = setup[sk];
  const w = watchers[sk];
  if (!s || !w || s.busy || document.hidden || s.hidden) return;
  if (s.startedDone || s.counts?.verified > 0) {
    w.stop();
    w.stop = () => {};
    return;
  }
  if (!w.fast && Date.now() - w.last < 20_000) return;
  s.busy = true;
  w.last = Date.now();
  try {
    const res = await api(
      "GET",
      `/keys/${sk}/analytics${qs({ range: "90d" })}`,
    );
    if (res?.error || res?.storage === "off") return;
    s.counts = res.summary;
    s.startedDone ??= res.summary.verified > 0;
    if (s.startedDone) remember(sk);
  } finally {
    s.busy = false;
  }
}

export function watchSetup(sk, fast = false) {
  if (!sk) return () => {};
  return untrack(() => {
    setup[sk] ??= {
      counts: null,
      startedDone: null,
      hidden: (() => {
        try {
          return localStorage.getItem(storeKey(sk)) === "1";
        } catch {
          return false;
        }
      })(),
    };
    let w = watchers[sk];
    if (!w) {
      w = watchers[sk] = { count: 0, fast: 0, last: 0 };
      const tick = () => check(sk);
      const timer = setInterval(tick, 5000);
      const stop = setup[sk].hidden ? () => {} : liveEvents(sk, tick);
      w.stop = () => {
        clearInterval(timer);
        stop();
      };
    }
    w.count++;
    if (fast) w.fast++;
    w.last = 0;
    check(sk);
    return () => {
      w.count--;
      if (fast) w.fast--;
      if (w.count) return;
      w.stop();
      delete watchers[sk];
    };
  });
}
