import { SvelteMap } from "svelte/reactivity";
import { toast } from "../../components/ui/toast.svelte.js";
import { api } from "../../lib/api.js";
import { ago } from "../../lib/format.js";
import { locale, nf } from "../../lib/locale.js";
import { can } from "../../lib/me.svelte.js";
import { projectOf } from "../../lib/state.svelte.js";
import { forgetAnswers } from "./answers.js";

export const DURATIONS = [
  ["3600", "1 hour"],
  ["86400", "1 day"],
  ["604800", "7 days"],
  ["2592000", "30 days"],
  ["forever", "Forever"],
];

export const ACTION_TEXT = {
  block: "Blocked",
  challenge: "Asked for a code",
  allow: "Marked safe",
};

export const TARGET_KINDS = {
  user: "User",
  email: "Email",
  device: "Device",
  ip: "IP",
  cidr: "IP range",
};

export const TARGET_NOUNS = {
  user: ["user", "users"],
  email: ["email", "emails"],
  device: ["device", "devices"],
  ip: ["IP", "IPs"],
  cidr: ["IP range", "IP ranges"],
};

export const ENTITY_KINDS = { user: "user", device: "device", ip: "ip" };

export const blocker = $state({ request: null });

export const openBlock = (request) => {
  if (!can("accounts", 2, request.siteKey)) return;
  blocker.request = request;
};

const ACTION_PREFIXES = { block: "blk_", challenge: "chl_", allow: "alw_" };

const actionOf = (sk, id) => {
  const scope = projectOf(sk)?.id ?? sk;
  return Object.keys(ACTION_PREFIXES).find(
    (action) => id === ACTION_PREFIXES[action] + scope,
  );
};

export const isKeyList = (sk, id) => !!actionOf(sk, id);

const upcoming = new SvelteMap();
const spot = (sk, { kind, value }) => `${sk}|${kind}:${value}`;

const expect = (sk, { action, targets, expires, note }) => {
  const nextOf = ({ expires: own = expires }) => ({
    block:
      action === "unblock"
        ? null
        : {
            action,
            note,
            by: "dashboard",
            expiresAt: own ? Date.now() + own * 1000 : null,
          },
  });
  const spots = (targets ?? []).map((t) => [spot(sk, t), nextOf(t)]);
  for (const [at, next] of spots) upcoming.set(at, next);
  return () => {
    for (const [at, next] of spots)
      if (upcoming.get(at) === next) upcoming.delete(at);
  };
};

export const blockOf = (sk, item, target) => {
  const next = target && upcoming.get(spot(sk, target));
  if (next) return next.block;
  if (item?.block) return item.block;
  const held = new Set((item?.lists ?? []).map((l) => actionOf(sk, l.id)));
  const action = Object.keys(ACTION_PREFIXES).find((a) => held.has(a));
  return action ? { action } : null;
};

const untilFmt = new Intl.DateTimeFormat(locale, {
  dateStyle: "medium",
  timeStyle: "short",
});

const ms = (ts) => (ts && ts < 1e12 ? ts * 1000 : ts);

export const secondsLeft = (block) =>
  block?.expiresAt
    ? Math.max(Math.round((ms(block.expiresAt) - Date.now()) / 1000), 60)
    : null;

export const expiresText = (block) => {
  if (block?.expiresAt === undefined) return "";
  const at = ms(block.expiresAt);
  if (!at)
    return block.action === "block"
      ? "until you unblock"
      : "until you remove it";
  return `until ${untilFmt.format(at)}`;
};

export const byText = (by) => {
  if (!by || by === "dashboard") return "";
  if (by === "mcp") return "an MCP client";
  if (by === "agent") return "the review agent";
  if (by === "sync") return "your site's sync";
  if (by.startsWith("api:")) return `the API key ${by.slice(4)}`;
  if (by.startsWith("feed:")) return `the feed ${by.slice(5)}`;
  return by;
};

export const blockSummary = (block) => {
  if (!block) return "";
  const parts = [ACTION_TEXT[block.action] ?? "Blocked"];
  const until = expiresText(block);
  if (until) parts.push(until);
  const by = byText(block.by);
  if (by) parts.push(`added by ${by}`);
  if (block.note) parts.push(block.note);
  return parts.join(", ");
};

export const reviewSummary = (review) => {
  if (!review) return "";
  const parts = [
    `Marked ${({ suspect: "suspicious", legit: "safe" })[review.verdict] ?? review.verdict} ${ago(review.at)}${byText(review.by) ? ` by ${byText(review.by)}` : ""}`,
  ];
  if (review.expiresAt) parts.push(expiresText(review));
  return `${parts.join(", ")}${review.note ? `. ${review.note}` : ""}`;
};

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const isIp = (v) =>
  IPV4.test(v) || (v.includes(":") && /^[0-9a-f:.]+$/i.test(v));

export const parseTarget = (raw, fallback = "user") => {
  const value = raw.trim().replace(/^["']|["']$/g, "");
  if (!value) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    return { kind: "email", value: value.toLowerCase() };
  if (value.includes("/")) {
    const [ip, bits] = value.split("/");
    const max = ip.includes(":") ? 128 : 32;
    const n = Number(bits);
    if (isIp(ip) && /^\d+$/.test(bits) && n <= max)
      return { kind: "cidr", value: value.toLowerCase() };
    return { kind: null, value };
  }
  if (isIp(value)) return { kind: "ip", value: value.toLowerCase() };
  if (/\s/.test(value) || value.length > 256) return { kind: null, value };
  return { kind: fallback, value };
};

export const parseTargets = (text, fallback) => {
  const seen = new Set();
  const out = [];
  for (const piece of text.split(/[\n,;]+/)) {
    const t = parseTarget(piece, fallback);
    if (!t || seen.has(`${t.kind}:${t.value}`)) continue;
    seen.add(`${t.kind}:${t.value}`);
    out.push(t);
  }
  return out;
};

const DONE = {
  block: (n) => `Blocked ${n}`,
  challenge: (n) => `Cap now asks ${n} for a code`,
  allow: (n) => `Marked ${n} safe`,
  unblock: (n) => `Unblocked ${n}`,
  unallow: (n) => `Removed the safe mark from ${n}`,
};

const restoreBodies = (changed) => {
  const groups = new Map();
  for (const { kind, value, previous } of changed) {
    const expires = secondsLeft(previous);
    const id = `${previous.action}|${expires}|${previous.note ?? ""}`;
    const g = groups.get(id) ?? {
      action: previous.action,
      expires,
      note: previous.note || undefined,
      targets: [],
    };
    g.targets.push({ kind, value });
    groups.set(id, g);
  }
  return [...groups.values()];
};

const seenEvents = () =>
  import("../../polish/event-detail/known.js").catch(() => null);

export async function applyBlocks(siteKey, body, { name, onapplied } = {}) {
  const settled = expect(siteKey, body);
  const seen = seenEvents();
  const r = await api("POST", `/keys/${siteKey}/blocks`, body);
  forgetAnswers();
  (await seen)?.forgetEvents();
  if (!r || r.error || r.skipped?.length) settled();
  if (!r || r.error) {
    toast.error(r?.error || "Couldn't save that, try again");
    return null;
  }
  const applied = typeof r.applied === "number" ? r.applied : null;
  if (applied === 0 && r.skipped?.length) {
    const shown = r.skipped.slice(0, 3).map((s) => s.value);
    toast.error(
      `Cap couldn't find ${shown.join(", ")}${r.skipped.length > 3 ? ` and ${nf.format(r.skipped.length - 3)} more` : ""}`,
      {
        description: "Use a full email, user ID, device ID, IP or IP range.",
      },
    );
    return null;
  }
  const label =
    (applied != null && r.skipped?.length ? null : name) ??
    (applied == null
      ? "them"
      : `${nf.format(applied)} ${applied === 1 ? "entry" : "entries"}`);
  const skipped = r.skipped?.length ?? 0;
  const fresh = (r.changed ?? []).filter((c) => !c.previous);
  const unsafe =
    body.action === "unblock" &&
    r.changed?.length > 0 &&
    r.changed.every((c) => c.previous?.action === "allow");
  const undoBodies = Array.isArray(r.changed)
    ? [
        ...(fresh.length
          ? [
              {
                action: "unblock",
                targets: fresh.map(({ kind, value }) => ({ kind, value })),
              },
            ]
          : []),
        ...restoreBodies(r.changed.filter((c) => c.previous)),
      ]
    : body.action === "unblock"
      ? []
      : [
          r.targets?.length || body.targets
            ? { action: "unblock", targets: r.targets ?? body.targets }
            : {
                action: "unblock",
                filter: body.filter,
                entity: body.entity,
                range: body.range,
              },
        ];
  const undo = async () => {
    const hopes = undoBodies.map((b) => expect(siteKey, b));
    for (const b of undoBodies) {
      const res = await api("POST", `/keys/${siteKey}/blocks`, b);
      forgetAnswers();
      (await seen)?.forgetEvents();
      if (res?.error) {
        for (const drop of hopes) drop();
        toast.error(res.error);
        break;
      }
    }
    await onapplied?.();
    for (const drop of hopes) drop();
  };
  toast.success(DONE[unsafe ? "unallow" : body.action](label), {
    ...(skipped && {
      description: `Skipped ${r.skipped
        .slice(0, 3)
        .map((s) => (s.reason ? `${s.value}, ${s.reason}` : s.value))
        .join(
          "; ",
        )}${skipped > 3 ? ` and ${nf.format(skipped - 3)} more` : ""}`,
    }),
    ...(undoBodies.length && { action: { label: "Undo", run: undo } }),
  });
  Promise.resolve(onapplied?.()).finally(settled);
  return r;
}

export const STATUS_TEXT = {
  block: "Blocked",
  challenge: "Asks for a code",
  allow: "Safe",
};
