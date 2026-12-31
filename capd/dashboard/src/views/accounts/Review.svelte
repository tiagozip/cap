<script>
import { onMount, tick, untrack } from "svelte";
import { MediaQuery, SvelteSet } from "svelte/reactivity";
import { pawName } from "../../../../src/policy/pawname.js";
import {
  Button,
  Checkbox,
  Dialog,
  Empty,
  Icon,
  Input,
  PageHeader,
  PaneHandle,
  ScoreRing,
  toast,
} from "../../components/cap/index.js";
import ScrollThumb from "../../components/cap/ScrollThumb.svelte";
import { api, qs } from "../../lib/api.js";
import { durationText } from "../../lib/duration.js";
import { ago, compact } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import { edits } from "../../lib/me.svelte.js";
import { app, go, linkRoute, pageHref } from "../../lib/state.svelte.js";
import { forgetEvents } from "../../polish/event-detail/known.js";
import { unfold } from "../../polish/settings-c/motion.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { loadPanels, panelsAhead } from "../panels/panels.svelte.js";
import Avatar from "./Avatar.svelte";
import { DECISIONS } from "./agent.js";
import { forgetAnswers, warm } from "./answers.js";
import DeviceIcon from "./DeviceIcon.svelte";
import { entityHover } from "./entity/hover.svelte.js";
import ProfileBody from "./ProfileBody.svelte";
import { ahead, early } from "./place.js";
import { KINDS, profilePath, topScore, userName } from "./profile.js";
import SelectionBar from "./SelectionBar.svelte";
import { loadWaiting, setWaiting, waitingFor } from "./waiting.svelte.js";

const sk = app.key.siteKey;
const WIDTH_KEY = "cap_review_width";
let queueWidth = $state(Number(localStorage.getItem(WIDTH_KEY)) || null);
const keepWidth = (px) => {
  if (px) localStorage.setItem(WIDTH_KEY, px);
  else localStorage.removeItem(WIDTH_KEY);
};
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const REFILL = 8;
const AUTO_LOAD = 100;
const LOAD_MAX = 50;
const SELECT_MAX = 500;
const BULK_MAX = 500;
const HURRY = 250;
const RATE_WAITS = [5000, 10_000, 20_000, 30_000];
let risky = $state(70);
const DONE = {
  block: "Blocked",
  challenge: "Cap now asks for a code from",
  allow: "Marked safe",
};
const range = "all";
$effect(() => {
  if (loaded && !failed) setWaiting(sk, left);
});
let rows = $state.raw([]);
let cur = $state(null);
let whole = $state(null);
let noting = $state(false);
let open = $state([]);
let asking = $state.raw(null);
let total = $state(0);
let gone = $state(0);
let loaded = $state(false);
let failed = $state(null);
let busy = $state(false);
let notes = $state({});
let noteEl = $state(null);
let rail = $state(null);
let pane = $state(null);
let scroller = $state(null);
let returned = $state(null);
let height = $state(0);
let safeFor = $state("forever");
let history = $state.raw([]);
let fetching = $state(false);
let gathering = $state(false);
let browsing = $state(false);
let trail = $state([]);
let hurried = $state(false);
let steppedAt = Number.NEGATIVE_INFINITY;
let undone = $state(0);
const picked = new SvelteSet();
let lastPick = null;
let ranged = false;
const pending = new Set();
const done = new Set();
const tails = new Map();
let seq = 0;
let entryId = 0;
let latest = 0;

const chain = (account, run) => {
  const next = (tails.get(account) ?? Promise.resolve()).then(run);
  tails.set(account, next);
  pending.add(account);
  next.finally(() => {
    if (tails.get(account) !== next) return;
    tails.delete(account);
    pending.delete(account);
  });
  return next;
};
const together = (list, run) => {
  const job = Promise.all(list.map((row) => tails.get(row.account))).then(
    async () => {
      const results = [];
      for (let i = 0; i < list.length; i += BULK_MAX)
        results.push(...(await run(list.slice(i, i + BULK_MAX))));
      return results;
    },
  );
  for (const row of list) chain(row.account, () => job);
  return job;
};
const patiently = async (run) => {
  forgetAnswers();
  let r = await run();
  for (const wait of RATE_WAITS) {
    if (r?.error !== "Rate limit exceeded") break;
    await new Promise((resolve) => setTimeout(resolve, wait));
    r = await run();
  }
  forgetAnswers();
  forgetEvents();
  return r;
};

const entries = $derived.by(() => {
  const users = new Map();
  for (const row of rows)
    for (const { fp } of row.devices)
      if (fp) users.get(fp)?.push(row) ?? users.set(fp, [row]);
  const home = new Map();
  for (const [fp, members] of [...users].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    const free = members.filter((row) => !home.has(row.account));
    if (free.length < 2) continue;
    const group = {
      fp,
      rows: free,
      device: free[0].devices.find((d) => d.fp === fp),
    };
    for (const row of free) home.set(row.account, group);
  }
  return [
    ...new Set(
      rows.map((row) => home.get(row.account) ?? { fp: null, rows: [row] }),
    ),
  ];
});
const flat = $derived(entries.flatMap((e) => e.rows));
const current = $derived(rows.find((row) => row.account === cur) ?? flat[0]);
const headed = $derived(
  whole ? (entries.find((e) => e.fp === whole) ?? null) : null,
);
const noteKey = $derived(headed?.fp ?? current?.account);
const note = $derived(notes[noteKey] ?? "");
const at = $derived(flat.indexOf(headed ? headed.rows[0] : current));
const group = $derived(
  entries.find((e) => e.fp && e.rows.includes(current)) ?? null,
);
const stops = $derived(
  entries.flatMap((e) => [
    ...(e.fp ? [{ row: e.rows[0], fp: e.fp }] : []),
    ...(!e.fp || open.includes(e.fp)
      ? e.rows.map((row) => ({ row, fp: null }))
      : []),
  ]),
);
const stop = $derived.by(() => {
  const own = stops.findIndex((s) =>
    headed ? s.fp === headed.fp : !s.fp && s.row === current,
  );
  return own < 0 ? stops.findIndex((s) => s.fp === group?.fp) : own;
});
const narrow = new MediaQuery("width < 56rem");
const listing = $derived(browsing && rows.length > 0);
const chosen = $derived(flat.filter((r) => picked.has(r.account)));
const left = $derived(Math.max(total - gone, rows.length));
const peaks = $derived(
  new Map(rows.map((r) => [r.account, topScore(r.scores)])),
);
const ringSpread = $derived.by(() => {
  const v = [...peaks.values()].map((p) => p[1]).filter((x) => x != null);
  return v.length ? Math.max(...v) - Math.min(...v) : 0;
});
const showRing = $derived(ringSpread >= 10);
const showThreat = $derived(
  new Set([...peaks.values()].map((p) => p[0])).size > 1,
);
const reviewed = $derived(history.reduce((n, h) => n + h.items.length, 0));
const stage = $derived.by(() => {
  if (failed && !rows.length) return "failed";
  if (!loaded || (!rows.length && fetching)) return "loading";
  if (rows.length) return "deciding";
  return reviewed ? "cleared" : "empty";
});
const showAgo = $derived(new Set(rows.map((r) => ago(r.last))).size > 1);

const runningLow = () =>
  entries.length - entries.findIndex((e) => e.rows.includes(current)) <
    REFILL && rows.length < left;

const fetchQueue = async (replace = false, limit = 20) => {
  if (fetching && !replace && limit === 20) return;
  const my = ++seq;
  fetching = true;
  const held = replace ? [] : rows.map((x) => x.account);
  const before = gone;
  const r = await api(
    "GET",
    `/keys/${sk}/review${qs({ range, limit, skip: [...pending, ...held].join(",") })}`,
  );
  if (my !== seq) return;
  fetching = false;
  loaded = true;
  if (!r || r.error) {
    failed = r?.error ?? "Couldn't load the review queue";
    if (replace) rows = [];
    return;
  }
  failed = null;
  total = r.total + held.length;
  if (typeof r.threshold === "number") risky = r.threshold;
  gone = replace ? 0 : gone - before;
  const have = new Set(replace ? [] : rows.map((x) => x.account));
  const fresh = r.rows.filter(
    (x) =>
      !have.has(x.account) && !pending.has(x.account) && !done.has(x.account),
  );
  rows = replace ? fresh : [...rows, ...fresh];
  if (replace) cur = null;
  if (cur == null) whole = entries[0]?.fp ?? null;
  cur ??= flat[0]?.account ?? null;
  if (fresh.length && rows.length < AUTO_LOAD && runningLow()) fetchQueue();
};

$effect(() => {
  untrack(() => {
    picked.clear();
    trail = [];
    fetchQueue(true, LOAD_MAX);
  });
});

const target = $derived.by(() => {
  if (trail.length) return trail.at(-1);
  if (headed) return { kind: "device", id: headed.fp, seed: headed };
  return current && { kind: "user", id: current.account, seed: current };
});
const targetKey = $derived(target && `${target.kind}/${target.id}`);
const reasons = $derived(
  trail.length || !current ? null : { note: noting ? null : note },
);

const select = async (row, fp = null, quick = false) => {
  if (!row) return;
  hurried = quick;
  cur = row.account;
  whole = fp;
  trail = [];
  if (runningLow()) fetchQueue();
  await tick();
  rail
    ?.querySelector(
      fp ? `[data-group="${fp}"]` : `[data-account="${row.account}"]`,
    )
    ?.scrollIntoView({ block: "nearest" });
};
const step = (by) => {
  const next = stops[stop + by];
  const now = performance.now();
  const quick = now - steppedAt < HURRY;
  steppedAt = now;
  select(next?.row, next?.fp, quick);
};
const land = (row) => {
  const fp = entries.find((e) => e.rows.includes(row))?.fp;
  return select(row, fp && !open.includes(fp) ? fp : null);
};
const folded = $derived(group && !open.includes(group.fp));

const setOpen = (fp, on) => {
  open = on ? [...new Set([...open, fp])] : open.filter((x) => x !== fp);
};
const arrive = (row, account) =>
  returned === account ? unfold(row) : { duration: 0 };
const toggleGroup = (e) => {
  const on = !open.includes(e.fp);
  setOpen(e.fp, on);
  if (!on && e === group && !headed) select(e.rows[0], e.fp);
};
const follow = (e) => {
  if (
    e.defaultPrevented ||
    e.button ||
    e.metaKey ||
    e.ctrlKey ||
    e.shiftKey ||
    e.altKey
  )
    return;
  const link = e.target.closest?.("a[href]");
  const route = link && linkRoute(link);
  const kind =
    route?.id && Object.keys(KINDS).find((k) => KINDS[k].tab === route.tab);
  const { id, siteKey } = route ?? {};
  if (!kind || siteKey !== sk || targetKey === `${kind}/${id}`) return;
  e.preventDefault();
  const row = kind === "user" && rows.find((r) => r.account === id);
  const shared = kind === "device" && entries.find((x) => x.fp === id);
  if (shared) return select(shared.rows[0], id);
  if (!row) {
    trail = [...trail, { kind, id }];
    return;
  }
  const home = entries.find((x) => x.rows.includes(row));
  if (home.fp) setOpen(home.fp, true);
  select(row);
};
const goBack = () => {
  trail = trail.slice(0, -1);
};
const startNote = async () => {
  noting = true;
  await tick();
  noteEl?.focus();
};

const pick = (list, on) => {
  for (const { account } of list)
    if (on) picked.add(account);
    else picked.delete(account);
};
const pickSpan = (list, on) => {
  const from = flat.findIndex((r) => r.account === lastPick);
  const start = flat.indexOf(list[0]);
  const end = flat.indexOf(list.at(-1));
  pick(
    ranged && from >= 0
      ? flat.slice(Math.min(from, start), Math.max(from, end) + 1)
      : list,
    on,
  );
  lastPick = list.at(-1).account;
};
const pickAll = async (on) => {
  if (!on) return picked.clear();
  gathering = true;
  while (rows.length < Math.min(left, SELECT_MAX)) {
    const before = rows.length;
    await fetchQueue(false, LOAD_MAX);
    if (rows.length === before) break;
  }
  gathering = false;
  pick(flat, true);
  if (failed)
    toast.error("Couldn't load the rest of the queue", {
      id: "review-rest",
      description: "Only the users shown are selected.",
    });
};

const nameOf = (row) => userName(row.label, row.account, row.name);
const people = (n) => `${n} ${n === 1 ? "user" : "users"}`;
const and = new Intl.ListFormat(locale, { type: "conjunction" });
const nameSome = (list) =>
  and.format(
    list.length > 3
      ? [...list.slice(0, 2).map(nameOf), `${list.length - 2} others`]
      : list.map(nameOf),
  );

const drop = (gonners) => {
  const next =
    flat.slice(at + 1).find((x) => !gonners.includes(x)) ??
    flat.slice(0, at).findLast((x) => !gonners.includes(x));
  const kept = gonners.includes(current) ? next : current;
  rows = rows.filter((x) => !gonners.includes(x));
  pick(gonners, false);
  gone += gonners.length;
  cur = kept?.account ?? null;
  if (kept) land(kept);
  else if (runningLow()) fetchQueue();
};
const putBack = (items) => {
  returned = items.length === 1 ? items[0].row.account : null;
  const back = new Set(items.map((i) => i.row.account));
  rows = rows.filter((x) => !back.has(x.account));
  for (const { row, index } of items.toSorted((a, b) => a.index - b.index))
    rows = rows.toSpliced(Math.min(index, rows.length), 0, row);
  for (const account of back) done.delete(account);
  gone -= items.length;
};
const send = (row, body) =>
  patiently(() => api("POST", `/keys/${sk}/review/${row.account}`, body));

const decide = (decision) => {
  const row = current;
  if (!row || busy || asking) return;
  const text = note.trim();
  const items = [{ row, index: rows.indexOf(row), note: text }];
  const expires = expiresFor(decision);
  const entry = { id: ++entryId, decision, items, failed: false };
  latest = entry.id;
  delete notes[row.account];
  done.add(row.account);
  history = [...history, entry];
  drop([row]);
  chain(row.account, async () => {
    const r = await send(row, { decision, note: text || undefined, expires });
    if (r?.success) {
      if (latest === entry.id)
        toast.success(doneText(decision, nameOf(row), expires), {
          id: "review",
          action: { label: "Undo", run: () => undoEntry(entry) },
        });
      return;
    }
    entry.failed = true;
    if (!history.some((h) => h.id === entry.id)) return;
    history = history.filter((h) => h.id !== entry.id);
    if (text) notes[row.account] ??= text;
    putBack(items);
    cur ??= row.account;
    toast.error(`${nameOf(row)} is back in the queue`, {
      id: `review-${entry.id}`,
      description: r?.error || "Couldn't save that decision, try again",
      lifetime: 12_000,
      action: { label: "Show", run: () => select(row) },
    });
  });
};

const safeText = $derived(safeFor === "forever" ? "" : durationText(safeFor));
const expiresFor = (decision) =>
  decision === "allow" && safeFor !== "forever" ? Number(safeFor) : null;

const doneText = (decision, who, expires) =>
  decision === "allow" && expires
    ? `Marked ${who} safe for ${durationText(expires)}`
    : `${DONE[decision]} ${who}`;

const GROUP = {
  block: {
    title: (n) => `Block ${n}?`,
    about: () =>
      "Cap denies every account event from these users until you unblock them. Their devices aren't blocked.",
    confirm: (n) => `Block ${n}`,
    doing: "Blocking",
  },
  challenge: {
    title: (n) => `Ask ${n} for a code?`,
    about: () =>
      "Cap tells your site to ask for a code on their next logins. Real owners pass it and carry on.",
    confirm: (n) => `Ask ${n} for a code`,
    doing: "Saving",
  },
  allow: {
    title: (n) => `Mark ${n} safe?`,
    about: (shared) =>
      `Cap lets these users through every account rule ${safeFor === "forever" ? "until you undo it" : `for ${safeText}`}.${shared ? " Do this when one household, office or test machine explains the shared device." : ""}`,
    confirm: (n) => `Mark ${n} safe`,
    doing: "Saving",
  },
};

const decideGroup = async () => {
  if (busy) return;
  const { members, decision, fp } = asking;
  const noteOf = (row) =>
    (notes[row.account]?.trim() || notes[fp]?.trim()) ?? "";
  const expires = expiresFor(decision);
  busy = true;
  const results = await together(members, async (part) => {
    const r = await patiently(() =>
      api("POST", `/keys/${sk}/review`, {
        decision,
        expires,
        accounts: part.map((row) => ({
          account: row.account,
          note: noteOf(row) || undefined,
        })),
      }),
    );
    return part.map(() => r);
  });
  const items = members
    .filter((_, i) => results[i]?.success)
    .map((row) => ({
      row,
      index: rows.indexOf(row),
      note: noteOf(row),
    }));
  const error =
    results.find((r) => !r?.success)?.error || "the server didn't answer";
  busy = false;
  asking = null;
  const entry = { id: ++entryId, decision, items, failed: false };
  if (items.length) {
    if (fp && items.length === members.length) delete notes[fp];
    for (const { row } of items) {
      done.add(row.account);
      delete notes[row.account];
    }
    latest = entry.id;
    history = [...history, entry];
    drop(items.map((i) => i.row));
  }
  if (items.length === members.length)
    return toast.success(doneText(decision, people(items.length), expires), {
      id: "review",
      action: { label: "Undo", run: () => undoEntry(entry) },
    });
  const missed = members.filter((row) => !items.some((i) => i.row === row));
  const why = error.replace(/\.+$/, "");
  toast.error(
    items.length
      ? `Saved ${items.length} of ${members.length} decisions. ${nameSome(missed)} ${missed.length === 1 ? "is" : "are"} still in the queue: ${why}.`
      : `Saved none of the ${members.length} decisions: ${why}.`,
    {
      id: "review",
      lifetime: 12_000,
      ...(items.length && {
        action: {
          label: `Undo ${items.length}`,
          run: () => undoEntry(entry),
        },
      }),
    },
  );
};

const takeBack = async (items, entry) => {
  const results = await together(
    items.map((i) => i.row),
    async (part) => {
      if (entry?.failed) return part.map(() => ({ success: true }));
      const r = await patiently(() =>
        api("POST", `/keys/${sk}/review/undo`, {
          accounts: part.map((row) => row.account),
        }),
      );
      if (!r?.success) return part.map(() => r);
      const failed = new Map(r.failed.map((f) => [f.account, f]));
      return part.map((row) => failed.get(row.account) ?? { success: true });
    },
  );
  undone += 1;
  const stuck = items.filter(
    ({ row }, i) =>
      !results[i]?.success &&
      results[i]?.error !== "Nothing to undo" &&
      !done.has(row.account),
  );
  if (!stuck.length) return;
  toast.error(
    `Couldn't undo ${stuck.length === 1 ? "the decision" : "the decisions"} on ${nameSome(stuck.map((i) => i.row))}`,
    {
      id: `review-undo-${stuck[0].row.account}`,
      description: `${stuck.length === 1 ? "It stands" : "They stand"} until you decide again.`,
      lifetime: 12_000,
      action: {
        label: "Try again",
        run: () => takeBack(stuck.filter(({ row }) => !done.has(row.account))),
      },
    },
  );
};

const undoEntry = (last) => {
  if (busy || asking || !history.some((h) => h.id === last?.id)) return;
  const { items } = last;
  latest = ++entryId;
  history = history.filter((h) => h.id !== last.id);
  for (const { row, note: text } of items)
    if (text) notes[row.account] ??= text;
  putBack(items);
  land(items[0].row);
  toast.success(
    `Put ${items.length === 1 ? nameOf(items[0].row) : people(items.length)} back in the queue`,
    { id: "review" },
  );
  takeBack(items, last);
};
const undo = () => undoEntry(history.at(-1));

$effect(() => {
  targetKey;
  if (scroller) scroller.scrollTop = 0;
});

const ready = (account, fp) => {
  const path = fp ? profilePath("device", fp) : profilePath("user", account);
  const key = `${path}|${range}`;
  ahead(key, `${path}${qs({ range })}`);
  if (!fp) panelsAhead(sk, account, "review");
  return early(key);
};
$effect(() => {
  loadPanels(sk);
});
$effect(() => {
  const near = [stops[stop + 1], stops[stop + 2], stops[stop - 1]];
  let left = false;
  const idle = setTimeout(async () => {
    for (const next of near) {
      if (left) return;
      if (next) await ready(next.row.account, next.fp);
    }
  }, 150);
  return () => {
    left = true;
    clearTimeout(idle);
  };
});
let pointing;
const rowAt = (e) => e.target.closest?.("[data-account], [data-group]");
const touch = (e) => {
  const row = rowAt(e);
  if (!row || e.button) return;
  clearTimeout(pointing);
  ready(row.dataset.account, row.dataset.group);
};
const point = (e) => {
  const row = rowAt(e);
  if (!row || e.pointerType === "touch") return;
  clearTimeout(pointing);
  pointing = setTimeout(
    () => ready(row.dataset.account, row.dataset.group),
    80,
  );
};

const press = (decision, length = "forever") => {
  if (busy || asking || !edits("accounts")) return;
  safeFor = length;
  if (chosen.length) return askGroup(decision, chosen);
  if (trail.length)
    return pane?.querySelector(`[data-decision="${decision}"]`)?.click();
  if (headed) return askGroup(decision, headed.rows, headed.fp);
  if (!still)
    document
      .querySelector(`[data-decision="${decision}"]`)
      ?.animate([{ scale: 0.95 }, { scale: 1 }], {
        duration: 200,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      });
  decide(decision);
};

onMount(() => {
  let chordAt = Number.NEGATIVE_INFINITY;
  const keys = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    ranged = false;
    if (e.repeat && "bcsu".includes(e.key.toLowerCase())) return;
    if (performance.now() - chordAt < 1200) {
      chordAt = Number.NEGATIVE_INFINITY;
      return;
    }
    if (["Escape", "Enter"].includes(e.key) && e.target === noteEl) {
      noteEl.blur();
      return;
    }
    if (
      e.target.closest?.(
        "input, textarea, select, [contenteditable]:not([contenteditable=false])",
      ) ||
      document.querySelector(
        "[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [data-slot=popover-content][data-state=open]",
      )
    )
      return;
    if (
      e.key.startsWith("Arrow") &&
      e.target.closest?.("[role=separator], [role=radiogroup], [role=slider]")
    )
      return;
    if (e.key.toLowerCase() === "g" && !e.shiftKey) {
      chordAt = performance.now();
      return;
    }
    const run = {
      b: () => press("block"),
      c: () => press("challenge"),
      s: () => press("allow"),
      j: () => step(1),
      arrowdown: () => step(1),
      k: () => step(-1),
      arrowup: () => step(-1),
      arrowright: () => group && setOpen(group.fp, true),
      arrowleft: () => group && !folded && toggleGroup(group),
      n: startNote,
      o: () => {
        if (target) go(profilePath(target.kind, target.id));
      },
      u: undo,
      x: () => {
        const list = headed?.rows ?? (current ? [current] : []);
        if (list.length)
          pickSpan(list, !list.every((r) => picked.has(r.account)));
      },
      ...(trail.length
        ? { escape: goBack }
        : picked.size && { escape: () => picked.clear() }),
    }[e.key.toLowerCase()];
    if (!run) return;
    e.preventDefault();
    e.stopPropagation();
    run();
  };
  window.addEventListener("keydown", keys, { capture: true });
  return () => {
    window.removeEventListener("keydown", keys, { capture: true });
    if (waitingFor(sk) == null) loadWaiting(sk, true);
  };
});

$effect(() => {
  const main = document.getElementById("main");
  if (!main || !pane) return;
  const fit = () => {
    height = Math.max(
      360,
      main.getBoundingClientRect().bottom - pane.getBoundingClientRect().top,
    );
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(main);
  return () => ro.disconnect();
});

const why = (row) => {
  if (row.outcomes.block) return `${compact(row.outcomes.block)} blocked`;
  if (row.failed) return `${compact(row.failed)} failed`;
  if (row.outcomes.challenge)
    return `${compact(row.outcomes.challenge)} asked for a code`;
  return `${compact(row.events)} ${row.events === 1 ? "event" : "events"}`;
};

const victim = (r) => {
  const [label, value] = topScore(r.scores);
  return label === "Takeover" && value >= risky;
};
const victims = $derived(
  asking?.decision === "block" ? asking.all.filter(victim).length : 0,
);
const spare = (on) => {
  asking = {
    ...asking,
    spared: on,
    members: on ? asking.all.filter((r) => !victim(r)) : asking.all,
  };
};
const askGroup = (decision, members, fp = null) => {
  if (busy || asking) return;
  asking = {
    decision,
    fp,
    shared: entries.some(
      (e) => e.fp && members.every((row) => e.rows.includes(row)),
    ),
    all: members,
    members,
    spared: false,
  };
  if (victims && victims < asking.all.length) spare(true);
};

const railRow = (on) =>
  `trail flex w-full cursor-pointer items-center gap-2.5 px-4 py-2 text-start outline-none focus-visible:bg-nav-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${on ? "bg-foreground/[0.07]" : "[@media(hover:hover)]:hover:bg-nav-hover"}`;
</script>

<PageHeader title="Review">
  {#snippet actions()}
    {#if narrow.current && loaded && rows.length}
      {#if history.length}<Button size="sm" variant="ghost" icon class="-me-2" aria-label="Undo the last decision" disabled={busy} onclick={undo}><Icon name="undo" size={15} /></Button>{/if}
      <div class="flex items-center" role="group" aria-label="Review queue position">
        <Button size="sm" variant="ghost" icon aria-label="Previous" disabled={stop <= 0} onclick={() => step(-1)}><Icon name="left" size={14} /></Button>
        <Button size="sm" variant="ghost" class="px-1.5 font-normal tabular-nums" aria-expanded={browsing} style="min-width: {2 * compact(left).length + 6}ch" title={browsing ? "Back to the profile" : "Show the queue"} onclick={() => (browsing = !browsing)}>{compact(at + 1)} of {compact(left)}</Button>
        <Button size="sm" variant="ghost" icon aria-label="Next" disabled={stop >= stops.length - 1} onclick={() => step(1)}><Icon name="right" size={14} /></Button>
      </div>
    {/if}
    <Button size="sm" variant="ghost" class="ps-2" href={pageHref(`/keys/${sk}/review/agent`)} onpointerenter={() => warm(`/keys/${sk}/review/agent`)}><Icon name="bot" size={15} />Agent</Button>
  {/snippet}
</PageHeader>

{#snippet selector(label, list, side, onchange)}
  {@const n = list.filter((r) => picked.has(r.account)).length}
  <span class="pick absolute top-1/2 z-1 grid size-6 -translate-y-1/2 place-items-center {side}" role="presentation" onclickcapture={(e) => (ranged = e.shiftKey)}>
    <Checkbox {label} checked={n > 0 && n === list.length} indeterminate={n > 0 && n < list.length} {onchange} />
  </span>
{/snippet}

{#snippet person(r, nested = false)}
  {@const [peakLabel, peakValue] = peaks.get(r.account) ?? ["", null]}
  {@const here = !headed && r === current}
  <li class="row relative" data-picking={picked.size ? "" : undefined} in:arrive={r.account} out:unfold>
    <button type="button" data-account={r.account} aria-current={here ? "true" : undefined} class="{railRow(here)} {nested ? 'ps-[3.125rem]' : ''}" onclick={() => { browsing = false; select(r); }}>
      <span class="face shrink-0"><Avatar text={r.label} account={r.account} src={r.avatar} /></span>
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-[13px] {here ? 'font-medium' : ''}" {@attach entityHover("user", r.account, { siteKey: sk, known: { label: r.label, name: r.name, avatar: r.avatar, scores: r.scores } })}>{nameOf(r)}</span>
        <span class="truncate text-xs text-muted-foreground tabular-nums">{showThreat && peakLabel ? `${peakLabel}, ` : ""}{why(r)}{showAgo ? `, ${ago(r.last)}` : ""}</span>
      </span>
      {#if r.agent && r.agent.decision !== "unsure"}
        {@const { name: text, icon } = DECISIONS[r.agent.decision]}
        <span class="grid size-5 shrink-0 place-items-center {r.agent.decision === 'block' ? 'text-destructive' : 'text-muted-foreground'}" role="img" aria-label="The agent suggests: {text}" title="The agent suggests: {text}"><Icon name={icon} size={14} /></span>
      {/if}
      {#if showRing}<ScoreRing value={peakValue} label={peakLabel} size="sm" />{/if}
    </button>
    {@render selector(`Select ${nameOf(r)}`, [r], nested ? "start-[3.125rem]" : "start-4", (on) => pickSpan([r], on))}
  </li>
{/snippet}

{#snippet undoButton()}
  <Button size="sm" variant="ghost" title="Undo the last decision" disabled={busy || !history.length} onclick={undo}>Undo{@render key("U")}</Button>
{/snippet}

{#snippet key(k)}
  <kbd aria-hidden="true" class="ms-1.5 rounded-[4px] border border-border px-1 text-[11px] leading-4 font-normal text-muted-foreground max-xl:hidden">{k}</kbd>
{/snippet}

{#snippet backButton()}
  <Button size="sm" variant="ghost" icon class="-ms-2" aria-label="Back" title="Back (Esc)" onclick={goBack}><Icon name="left" size={16} /></Button>
{/snippet}

{#snippet extras()}
  {#if noting}
    <div class="absolute inset-x-0 bottom-full border-t border-border bg-background px-4 py-3 md:px-5">
      <Input bind:ref={noteEl} class="h-8 w-full text-sm" maxlength={200} placeholder="Note" aria-label="Note" bind:value={() => note, (v) => (notes[noteKey] = v)} onblur={() => (noting = false)} autocomplete="off" />
    </div>
  {/if}
{/snippet}

<div bind:this={pane} style:--queue={queueWidth ? `${queueWidth}px` : null} class="relative flex [--queue:15rem] xl:[--queue:17rem] min-h-0 min-w-0 {listing ? 'max-[56rem]:flex-col' : ''}" style:height={height ? `${height}px` : undefined}>
  <span class="pointer-events-none absolute start-0 bottom-full hidden h-11 w-(--queue) max-w-1/2 border-e border-border min-[56rem]:block" aria-hidden="true"></span>
  <nav aria-label="Review queue" onpointerdown={touch} onpointerover={point} onpointerleave={() => clearTimeout(pointing)} class="relative {listing ? 'flex max-[56rem]:min-h-0 max-[56rem]:flex-1' : 'hidden min-[56rem]:flex'} flex-col border-border min-[56rem]:w-(--queue) min-[56rem]:max-w-1/2 min-[56rem]:shrink-0 min-[56rem]:border-e">
    <PaneHandle label="Resize the queue" min={200} max={440} bind:width={queueWidth} onsave={keepWidth} />
    <div class="relative flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border px-4 text-[13px]">
      <span class="flex items-center gap-2.5 font-medium">
        <span class="grid w-6 place-items-center"><Checkbox label="Select every user in the queue" checked={chosen.length > 0 && chosen.length === flat.length} indeterminate={chosen.length > 0 && chosen.length < flat.length} disabled={!flat.length || gathering || busy} onchange={pickAll} /></span>
        Queue
      </span>
      {#if loaded && (rows.length || !failed)}
        <span class="ms-auto text-muted-foreground tabular-nums" role="status">{compact(left)} left</span>
        {#if history.length}<span class="-me-2 max-[56rem]:hidden">{@render undoButton()}</span>{/if}
        <span class="progress absolute inset-x-0 -bottom-px h-px bg-foreground" style:scale="{reviewed / Math.max(1, reviewed + left)} 1" aria-hidden="true"></span>
      {/if}
    </div>
    <ul bind:this={rail} class="flex min-h-0 flex-1 scroll-pt-14 flex-col overflow-y-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
      {#each entries as e (e.fp ?? e.rows[0].account)}
        {#if e.fp}
          {@const shown = open.includes(e.fp)}
          {@const inside = headed ? e.fp === headed.fp : !shown && e.rows.includes(current)}
          <li>
            <div class="row relative {shown ? 'sticky top-0 z-2 bg-background' : ''}" data-picking={picked.size ? "" : undefined}>
            <button type="button" data-group={e.fp} aria-current={inside ? "true" : undefined} class="{railRow(inside)} pe-14" onclick={() => { browsing = false; select(e.rows[0], e.fp); }}>
              <span class="face grid size-6 shrink-0 place-items-center"><DeviceIcon device={e.device} /></span>
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="truncate text-[13px] tabular-nums {inside ? 'font-medium' : ''}">{e.rows.length} users, one device</span>
                <span class="truncate text-xs text-muted-foreground" {@attach entityHover("device", e.fp, { siteKey: sk, known: e.device })}>{pawName(e.fp)}</span>
              </span>
            </button>
            <Button size="sm" variant="ghost" icon class="absolute end-3 top-1/2 z-1 -translate-y-1/2" aria-expanded={shown} aria-label="Users on {pawName(e.fp)}" title={shown ? "Hide users" : "Show users"} onclick={() => toggleGroup(e)}><Icon name="right" size={14} class="shrink-0 text-muted-foreground chevron {shown ? 'rotate-90' : ''}" /></Button>
            {@render selector(`Select ${e.rows.length} users on ${pawName(e.fp)}`, e.rows, "start-4", (on) => pickSpan(e.rows, on))}
            </div>
            <Unfold open={shown}>
              <ul aria-label="Users on {pawName(e.fp)}">
                {#each e.rows as r (r.account)}{@render person(r, true)}{/each}
              </ul>
            </Unfold>
          </li>
        {:else}
          {@render person(e.rows[0])}
        {/if}
      {/each}
    </ul>
    <ScrollThumb of={rail} />
  </nav>

  <div class="relative flex min-w-0 flex-col {listing ? 'min-[56rem]:flex-1' : 'flex-1'}">
    {#if stage === "failed"}
      <div class="grid flex-1 place-items-center px-4">
        <Empty art="offline" title="Couldn't load the review queue">
          {failed}
          {#snippet action()}<Button size="sm" onclick={() => fetchQueue(true)}>Try again</Button>{/snippet}
        </Empty>
      </div>
    {:else if stage === "loading"}
      <div class="flex-1" aria-busy="true"></div>
    {:else if stage === "cleared"}
      <div class="grid flex-1 place-items-center px-4">
        <Empty art="inbox" title="Queue cleared">
          You reviewed {people(reviewed)}. New ones land here when a takeover or abuse score reaches {risky}.
          {#snippet action()}
            <div class="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="ghost" disabled={busy} onclick={undo}>Undo last decision{@render key("U")}</Button>
              <Button size="sm" href={pageHref(`/keys/${sk}/users`)}>Show all users</Button>
            </div>
          {/snippet}
        </Empty>
      </div>
    {:else if stage === "empty"}
      <div class="grid flex-1 place-items-center px-4">
        <Empty art="inbox" title="Nothing to review">
          Users land here when a takeover or abuse score reaches {risky}.
          {#snippet action()}
            <div class="flex flex-wrap justify-center gap-2">
              <Button size="sm" href={pageHref(`/keys/${sk}/users`)}>Show all users</Button>
            </div>
          {/snippet}
        </Empty>
      </div>
    {:else}
      <div bind:this={scroller} role="presentation" onclick={follow} class="min-h-0 flex-1 scroll-pt-4 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden {listing ? 'max-[56rem]:hidden' : ''}">
        {#key `${targetKey}/${undone}`}
          <ProfileBody kind={target.kind} id={target.id} {range} seed={target.seed} {reasons} decide={trail.length ? null : { press, busy, count: headed?.rows.length ?? 0, note, startNote, agent: headed ? null : current?.agent }} keys bar={!chosen.length} settle={hurried && !trail.length ? 120 : 0} onerased={trail.length ? goBack : () => drop([current])} back={trail.length ? backButton : undefined} lead={trail.length ? undefined : extras} />
        {/key}
      </div>
      <ScrollThumb of={scroller} />
    {/if}
  </div>
  {#if chosen.length}
    <SelectionBar label="{people(chosen.length)} selected" region="Selected users" onclear={() => picked.clear()}>
      {#each [["allow", "Mark safe"], ["challenge", "Ask for a code"], ["block", "Block"]] as [decision, text] (decision)}
        <Button needs="accounts" size="sm" variant="ghost" disabled={busy} onclick={() => press(decision)}>{text}</Button>
      {/each}
    </SelectionBar>
  {/if}
</div>

{#if asking}
  <Dialog
    bind:open={() => true, (v) => { if (!v && !busy) asking = null; }}
    title={GROUP[asking.decision].title(people(asking.members.length))}
    description={GROUP[asking.decision].about(asking.shared)}
  >
    {#if victims}
      <div class="flex flex-col gap-2 text-[13px]/5">
        {#if !asking.spared}<p class="flex gap-2 text-pretty text-warning-ink"><Icon name="alert" size={15} class="mt-0.5 shrink-0" />{victims === 1 ? "1 of them looks" : `${victims} of them look`} like a takeover, so a block also denies the real owner. Asking for a code lets them prove who they are.</p>{/if}
        {#if victims < asking.all.length}
          <div class="flex items-center gap-2.5">
            <Checkbox id="review-spare" checked={asking.spared} disabled={busy} onchange={spare} />
            <label for="review-spare" class="cursor-pointer">Leave out {victims === 1 ? "the user that looks" : `the ${victims} users that look`} like a takeover</label>
          </div>
        {/if}
      </div>
    {/if}
    <ul class="flex flex-col divide-y divide-border/60" aria-label="Users in this decision">
      {#each asking.members as r (r.account)}
        {@const [peakLabel, peakValue] = topScore(r.scores)}
        <li class="flex min-h-11 items-center gap-2.5 py-1.5">
          <Avatar text={r.label} account={r.account} src={r.avatar} />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-[13px]" {@attach entityHover("user", r.account, { siteKey: sk, known: { label: r.label, name: r.name, avatar: r.avatar, scores: r.scores } })}>{nameOf(r)}</span>
            <span class="truncate text-xs text-muted-foreground tabular-nums">{why(r)}</span>
          </span>
          {#if peakValue != null}<span class="shrink-0 text-xs text-muted-foreground tabular-nums">{peakLabel} {peakValue}</span>{/if}
        </li>
      {/each}
    </ul>
    {#snippet footer()}
      <Button variant="ghost" disabled={busy} onclick={() => (asking = null)}>Cancel</Button>
      <Button variant={asking.decision === "block" ? "danger" : "primary"} disabled={busy} onclick={decideGroup}>{busy ? GROUP[asking.decision].doing : GROUP[asking.decision].confirm(people(asking.members.length))}</Button>
    {/snippet}
  </Dialog>
{/if}

<style>
  li.row {
    content-visibility: auto;
    contain-intrinsic-block-size: auto 3.25rem;
  }

  .pick:not(:has(:focus-visible)) {
    opacity: 0;
  }

  .row[data-picking] .pick {
    opacity: 1;
  }

  .row:is([data-picking], :has(.pick :focus-visible)) .face {
    opacity: 0;
  }

  @media (hover: hover) {
    .row:hover .pick {
      opacity: 1;
    }

    .row:hover .face {
      opacity: 0;
    }
  }

  @media (hover: none) {
    .pick:not(:has(:focus-visible)) {
      opacity: 1;
    }

    .face {
      opacity: 0;
    }
  }

  .progress {
    transform-origin: left;
  }

  @media (prefers-reduced-motion: no-preference) {
    .progress {
      transition: scale 180ms var(--ease-out);
    }
  }
</style>
