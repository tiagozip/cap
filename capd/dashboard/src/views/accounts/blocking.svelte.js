import { toast } from "../../components/ui/toast.svelte.js";
import { api } from "../../lib/api.js";
import { ago } from "../../lib/format.js";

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
  blocker.request = request;
};

export const keyLists = (sk) => ({
  block: `blk_${sk}`,
  challenge: `chl_${sk}`,
});

export const isKeyList = (sk, id) =>
  id === `blk_${sk}` || id === `chl_${sk}` || id === `alw_${sk}`;

export const blockOf = (sk, item) => {
  if (item?.block !== undefined) return item.block;
  const ids = new Set((item?.lists ?? []).map((l) => l.id));
  if (ids.has(`blk_${sk}`)) return { action: "block" };
  if (ids.has(`chl_${sk}`)) return { action: "challenge" };
  return null;
};

const untilFmt = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

const ms = (ts) => (ts && ts < 1e12 ? ts * 1000 : ts);

export const expiresText = (block) => {
  const at = ms(block?.expiresAt);
  if (!at) return "until you unblock";
  return `until ${untilFmt.format(at)}`;
};

export const byText = (by) => {
  if (!by || by === "dashboard") return "";
  if (by === "mcp") return "an MCP client";
  if (by === "sync") return "your site's sync";
  if (by.startsWith("api:")) return `the API key ${by.slice(4)}`;
  if (by.startsWith("feed:")) return `the feed ${by.slice(5)}`;
  return by;
};

export const blockSummary = (block) => {
  if (!block) return "";
  const parts = [ACTION_TEXT[block.action] ?? "Blocked", expiresText(block)];
  const by = byText(block.by);
  if (by) parts.push(`added by ${by}`);
  if (block.note) parts.push(block.note);
  return parts.join(", ");
};

export const reviewSummary = (review) => {
  if (!review) return "";
  const parts = [
    `Marked ${review.verdict === "suspect" ? "suspicious" : review.verdict} ${ago(review.at)}${byText(review.by) ? ` by ${byText(review.by)}` : ""}`,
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

const nf = new Intl.NumberFormat();

const DONE = {
  block: (n) => `Blocked ${n}`,
  challenge: (n) => `Cap now asks ${n} for a code`,
  allow: (n) => `Marked ${n} safe`,
  unblock: (n) => `Unblocked ${n}`,
};

const restoreBodies = (restore) => {
  const groups = new Map();
  for (const { target, block } of restore) {
    if (!block?.action) continue;
    const expires = ms(block.expiresAt)
      ? Math.max(Math.round((ms(block.expiresAt) - Date.now()) / 1000), 60)
      : null;
    const id = `${block.action}|${expires}|${block.note ?? ""}`;
    const g = groups.get(id) ?? {
      action: block.action,
      expires,
      note: block.note || undefined,
      targets: [],
    };
    g.targets.push(target);
    groups.set(id, g);
  }
  return [...groups.values()];
};

export async function applyBlocks(
  siteKey,
  body,
  { name, onapplied, restore } = {},
) {
  const r = await api("POST", `/keys/${siteKey}/blocks`, body);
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
        description: "Use a full email, user id, pawprint, IP or IP range.",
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
  const undoBodies = restore?.length
    ? restoreBodies(restore)
    : Array.isArray(r.changed)
      ? [
          ...(fresh.length
            ? [
                {
                  action: "unblock",
                  targets: fresh.map(({ kind, value }) => ({ kind, value })),
                },
              ]
            : []),
          ...restoreBodies(
            r.changed
              .filter((c) => c.previous)
              .map(({ kind, value, previous }) => ({
                target: { kind, value },
                block: previous,
              })),
          ),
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
    for (const b of undoBodies) {
      const res = await api("POST", `/keys/${siteKey}/blocks`, b);
      if (res?.error) {
        toast.error(res.error);
        break;
      }
    }
    onapplied?.();
  };
  toast.success(DONE[body.action](label), {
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
  onapplied?.();
  return r;
}

export const STATUS_TEXT = {
  block: "Blocked",
  challenge: "Asks for a code",
  allow: "Safe",
};

export const statusOf = (sk, item) =>
  blockOf(sk, item) ??
  ((item?.lists ?? []).some((l) => l.id === `alw_${sk}`)
    ? { action: "allow" }
    : null);
