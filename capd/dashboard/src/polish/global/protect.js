import { api } from "../../lib/api.js";
import { durationText, unitsFrom } from "../../lib/duration.js";
import { minuteFmt, until } from "../../lib/format.js";
import { locale } from "../../lib/locale.js";
import {
  app,
  navigate,
  openEvents,
  projectOf,
} from "../../lib/state.svelte.js";
import { askDuration, toast, undoable } from "../../lib/ui.svelte.js";
import { targetId } from "./phrase.js";
import { forgetPool, warmPool } from "./pool.js";

const DURATIONS = [
  [3600, "for 1 hour"],
  [86_400, "for 1 day"],
  [604_800, "for 7 days"],
  [2_592_000, "for 30 days"],
  [0, "until you remove it"],
];

const and = new Intl.ListFormat("en", { type: "conjunction" });

const changed = (siteKey) => {
  forgetPool();
  warmPool(siteKey);
  dispatchEvent(
    new CustomEvent("cap:protection-changed", { detail: { siteKey } }),
  );
};

const scopeLine = (siteKey) => {
  const keys = projectOf(siteKey)?.keys ?? [];
  if (keys.length < 2) return null;
  return keys.length > 3
    ? `This covers all ${keys.length} keys in ${projectOf(siteKey).name}.`
    : `This covers ${and.format(keys.map((k) => k.name))}.`;
};

const send = (siteKey, action, target, duration) =>
  api("POST", `/keys/${siteKey}/${action}`, {
    type: target.type,
    value: target.value,
    ...(duration !== undefined && { duration }),
  });

const block = async (siteKey, target, seconds, words) => {
  const res = await send(siteKey, "block-ip", target, seconds);
  if (!res?.success)
    return toast(res?.error || `Couldn't block ${target.name}`, "error");
  changed(siteKey);
  undoable({
    message: `Blocked ${target.name} ${words}`,
    commit: () => null,
    undo: async () => {
      const undone = await send(siteKey, "unblock-ip", target);
      if (!undone?.success)
        return toast(`Couldn't unblock ${target.name}`, "error");
      changed(siteKey);
      toast(`Unblocked ${target.name}`);
    },
  });
};

const unblock = async (siteKey, target, entry) => {
  const res = await send(siteKey, "unblock-ip", target);
  if (!res?.success)
    return toast(res?.error || `Couldn't unblock ${target.name}`, "error");
  changed(siteKey);
  undoable({
    message: `Unblocked ${target.name}`,
    commit: () => null,
    undo: async () => {
      const left = entry.expires
        ? Math.max(60, Math.round((entry.expires - Date.now()) / 1000))
        : 0;
      const undone = await send(siteKey, "block-ip", target, left);
      if (!undone?.success)
        return toast(`Couldn't block ${target.name} again`, "error");
      changed(siteKey);
      toast(`${target.name} is blocked again`);
    },
  });
};

const lookFirst = (siteKey, target, measure) =>
  target.filter
    ? {
        id: `look:${targetId(target)}`,
        group: "Protection",
        label: `See events from ${target.name}`,
        icon: "activity",
        dynamic: true,
        measure,
        run: () => openEvents([target.filter], siteKey),
      }
    : {
        id: `look:${targetId(target)}`,
        group: "Protection",
        label: "See your lists",
        icon: "list",
        dynamic: true,
        run: () => navigate({ view: "key", siteKey, tab: "lists" }),
      };

export const blockCommand = (siteKey, target, blocked, measure) => {
  const entry = blocked?.find(
    (b) => targetId({ type: b.type, value: b.ip }) === targetId(target),
  );
  if (entry)
    return {
      id: `unblock:${targetId(target)}`,
      group: "Protection",
      label: `Unblock ${target.name}`,
      hint: entry.expires ? `Ends in ${until(entry.expires)}` : "Blocked",
      icon: "ban",
      dynamic: true,
      note: scopeLine(siteKey),
      children: [
        lookFirst(siteKey, target, measure),
        {
          id: `do:unblock:${targetId(target)}`,
          group: "Protection",
          label: `Unblock ${target.name} now`,
          icon: "ban",
          verb: "Unblock",
          dynamic: true,
          run: () => unblock(siteKey, target, entry),
        },
      ],
    };
  return {
    id: `block:${targetId(target)}`,
    group: "Protection",
    label: `Block ${target.name}`,
    hint: target.detail,
    icon: "ban",
    dynamic: true,
    note: scopeLine(siteKey),
    children: [
      lookFirst(siteKey, target, measure),
      ...DURATIONS.map(([seconds, words]) => ({
        id: `do:block:${targetId(target)}:${seconds}`,
        group: "Protection",
        label: `Block ${target.name} ${words}`,
        icon: "ban",
        verb: "Block",
        dynamic: true,
        run: () => block(siteKey, target, seconds, words),
      })),
      {
        id: `do:block:${targetId(target)}:custom`,
        group: "Protection",
        label: `Block ${target.name} for a custom time`,
        icon: "ban",
        verb: "Choose",
        dynamic: true,
        run: async () => {
          const seconds = await askDuration({
            title: `Block ${target.name} for`,
            verb: "Block",
            danger: true,
          });
          if (seconds)
            block(siteKey, target, seconds, `for ${durationText(seconds)}`);
        },
      },
    ],
  };
};

const endsAt = (ts) => {
  const at = new Date(ts);
  const time = minuteFmt.format(at);
  return at.toDateString() === new Date().toDateString()
    ? time
    : `${at.toLocaleDateString(locale, { weekday: "long" })} ${time}`;
};

const setStrict = async (key, hours) => {
  const res = await api(
    hours ? "PUT" : "DELETE",
    `/keys/${key.siteKey}/strict`,
    hours ? { hours } : undefined,
  );
  if (!res?.success)
    return toast(
      res?.error || `Couldn't ${hours ? "turn on" : "end"} Strict`,
      "error",
    );
  if (app.key?.siteKey === key.siteKey)
    app.key.strictUntil = res.strictUntil ?? null;
  changed(key.siteKey);
  if (!hours) return toast(`${key.name} is back to its saved settings`);
  undoable({
    message: `Strict until ${endsAt(res.strictUntil)}`,
    commit: () => null,
    undo: () => setStrict(key, 0),
  });
};

export const strictCommand = (key) => {
  const active = key.strictUntil > Date.now() ? key.strictUntil : null;
  const look = {
    id: "strict:look",
    group: "Protection",
    label: "See protection settings",
    icon: "shield",
    run: () =>
      navigate({ view: "key", siteKey: key.siteKey, tab: "protection" }),
  };
  return {
    id: "action:strict",
    group: "Actions",
    label: active ? "End Strict" : "Use Strict for a while",
    hint: active ? `On until ${endsAt(active)}` : undefined,
    icon: "shield",
    keywords:
      "under attack, make it harder, harder, attack, panic, lockdown, stop bots, too many bots, spam, emergency, strict mode, raise difficulty",
    deep: true,
    note: active
      ? null
      : `${key.name} gets a longer wait and blocks automation it detects. Your saved settings come back when the time is up.`,
    children: active
      ? [
          look,
          {
            id: "strict:end",
            group: "Protection",
            label: "End Strict now",
            icon: "shield",
            verb: "End Strict",
            run: () => setStrict(key, 0),
          },
        ]
      : [
          look,
          ...[1, 8, 24].map((h) => ({
            id: `strict:${h}`,
            group: "Protection",
            label: `Use Strict for ${h} ${h === 1 ? "hour" : "hours"}`,
            icon: "shield",
            verb: "Use Strict",
            run: () => setStrict(key, h),
          })),
          {
            id: "strict:custom",
            group: "Protection",
            label: "Use Strict for a custom time",
            icon: "shield",
            verb: "Choose",
            run: async () => {
              const seconds = await askDuration({
                title: "Use Strict for",
                verb: "Use Strict",
                units: unitsFrom(3600),
              });
              if (seconds) setStrict(key, seconds / 3600);
            },
          },
        ],
  };
};
