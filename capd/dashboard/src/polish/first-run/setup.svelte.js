import { untrack } from "svelte";
import { onNewer } from "../../lib/ahead.js";
import { api, qs } from "../../lib/api.js";
import { undoable } from "../../lib/ui.svelte.js";

export const setup = $state({});

const storeKey = (sk) => `cap_onboarded:${sk}`;

const remembered = (sk) => {
  try {
    return localStorage.getItem(storeKey(sk)) === "1";
  } catch {
    return false;
  }
};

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

const verifiedOnce = `events${qs({ range: "90d", limit: 1, f: ["type:siteverify", "outcome:pass"] })}`;

async function check(sk) {
  const s = setup[sk];
  const w = watchers[sk];
  if (!s || !w || s.busy || document.hidden || s.hidden) return;
  if (s.startedDone || s.counts?.verified > 0) {
    w.stop();
    w.stop = () => {};
    return;
  }
  const wait = Math.max(w.fast ? 4500 : 20_000, w.took * 20);
  if (Date.now() - w.last < wait) return;
  s.busy = true;
  w.last = Date.now();
  try {
    if (s.startedDone === null) {
      const first = await api("GET", `/keys/${sk}/${verifiedOnce}`);
      s.lost = !!first?.error;
      if (first?.error) return;
      if (first?.events?.length) {
        s.startedDone = true;
        remember(sk);
        return;
      }
    }
    const res = await api(
      "GET",
      `/keys/${sk}/analytics${qs({ range: "90d" })}`,
    );
    s.lost = !!res?.error;
    if (res?.error || res?.storage === "off") return;
    s.counts = res.summary;
    s.startedDone ??= res.summary.verified > 0;
    if (s.startedDone) remember(sk);
  } finally {
    w.took = Date.now() - w.last;
    s.busy = false;
  }
}

export function watchSetup(sk, fast = false) {
  if (!sk) return () => {};
  return untrack(() => {
    setup[sk] ??= {
      counts: null,
      lost: false,
      told: false,
      startedDone: null,
      hidden: remembered(sk),
    };
    if (remembered(sk)) return () => {};
    let w = watchers[sk];
    if (!w) {
      w = watchers[sk] = { count: 0, fast: 0, last: 0, took: 0 };
      const tick = () => check(sk);
      const timer = setInterval(tick, 5000);
      const quit = onNewer(() => {
        w.last = 0;
        check(sk);
      });
      w.stop = () => {
        clearInterval(timer);
        quit();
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
