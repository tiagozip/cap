import { api } from "../../lib/api.js";
import { durationText } from "../../lib/duration.js";
import { locale } from "../../lib/locale.js";
import { projectOf } from "../../lib/state.svelte.js";
import { toast, undoable } from "../../lib/ui.svelte.js";
import { applyBlocks } from "../../views/accounts/blocking.svelte.js";
import { forgetEvents } from "./known.js";

export const BLOCK_NOUNS = {
  user: "user",
  device: "device",
  ip: "IP",
  asn: "network",
  country: "country",
};

const markOf = (type, value) =>
  `${type === "account" ? "user" : type}:${type === "asn" ? String(value).replace(/^AS/i, "") : value}`;

const untilFmt = new Intl.DateTimeFormat(locale, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export const placeOf = (siteKey) =>
  projectOf(siteKey) ? "in this project" : "on this key";

export const createBlocks = (onsaved) => {
  let held = $state.raw(new Map());
  let saving = $state(false);
  let scope = null;
  let key = null;
  let writes = 0;

  const load = async () => {
    const asked = scope;
    const before = writes;
    const found = await api("GET", `/keys/${key}/blocked-ips`);
    if (asked !== scope || before !== writes || !Array.isArray(found)) return;
    held = new Map(
      found.map((x) => [markOf(x.type, x.ip), Number(x.expires) || 0]),
    );
  };

  const set = (mark, on, until) => {
    writes += 1;
    const next = new Map(held);
    if (on) next.set(mark, until);
    else next.delete(mark);
    held = next;
  };

  const send = async (siteKey, { type, value }, on, duration) => {
    const r = await api(
      "POST",
      `/keys/${siteKey}/${on ? "block-ip" : "unblock-ip"}`,
      { type, value, ...(on && duration ? { duration } : {}) },
    );
    if (r?.success) {
      forgetEvents();
      onsaved?.();
      return null;
    }
    return (
      r?.error ||
      `Couldn't ${on ? "block" : "unblock"} this ${BLOCK_NOUNS[type]}`
    );
  };

  const has = ({ type, value }) => held.has(markOf(type, value));

  const toggleUser = async (siteKey, target, span) => {
    const on = !has(target);
    await applyBlocks(
      siteKey,
      {
        action: on ? "block" : "unblock",
        targets: [{ kind: "user", value: target.value }],
        ...(on && span ? { expires: span } : {}),
      },
      {
        name: target.name,
        onapplied: () => {
          load();
          forgetEvents();
          onsaved?.();
        },
      },
    );
  };

  const toggleEntry = async (siteKey, target, span) => {
    const mark = markOf(target.type, target.value);
    const on = !held.has(mark);
    const until = on ? span && Date.now() + span * 1000 : held.get(mark);
    set(mark, on, until);
    const error = await send(siteKey, target, on, span);
    if (error) {
      set(mark, !on, until);
      toast(error, "error");
      return;
    }
    undoable({
      message: on
        ? `Blocked ${target.name} ${placeOf(siteKey)}${span ? ` for ${durationText(span)}` : ""}`
        : `Unblocked ${target.name}`,
      commit: () => null,
      undo: async () => {
        const left = until && Math.ceil((until - Date.now()) / 1000);
        if (until && left <= 0) return;
        set(mark, !on, until);
        const failed = await send(siteKey, target, !on, left);
        if (!failed) return;
        set(mark, on, until);
        toast(failed, "error");
      },
    });
  };

  return {
    get saving() {
      return saving;
    },
    has,
    until: ({ type, value }) => {
      const until = held.get(markOf(type, value));
      return until ? `Until ${untilFmt.format(until)}` : "";
    },
    follow: (siteKey, next) => {
      key = siteKey;
      if (scope !== next) held = new Map();
      scope = next;
      load();
    },
    toggle: async (siteKey, target, span = 0) => {
      if (saving) return;
      saving = true;
      await (target.type === "user" ? toggleUser : toggleEntry)(
        siteKey,
        target,
        span,
      );
      saving = false;
    },
  };
};
