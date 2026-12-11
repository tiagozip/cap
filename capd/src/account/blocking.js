import { db } from "#db";
import {
  addItems,
  ensureKeyAllowList,
  ensureKeyBlocklist,
  ensureKeyChallengeList,
  getList,
  keyAllowListId,
  keyBlocklistId,
  keyChallengeListId,
  normalizeEntry,
  parseMeta,
  removeItems,
  splitEntry,
} from "../policy/lists.js";
import { ensureAccountListRule, ensureBlocklistRule } from "../policy/rules.js";
import { notifyEntities } from "../policy/webhooks.js";
import { normalizeIdentifier, resolveIdentity } from "./identity.js";
import { labels } from "./profiles.js";
import { keysOf } from "./scope.js";

export const BLOCK_ACTIONS = ["block", "challenge", "allow", "unblock"];
export const SYNC_ACTIONS = [...BLOCK_ACTIONS, "unallow"];
export const TARGET_KINDS = ["user", "email", "device", "ip", "cidr"];
export const ENTITY_KIND = {
  account: "user",
  visitor: "device",
  ip: "ip",
  cidr: "cidr",
};

export const addedBy = (actor) =>
  actor?.type === "api"
    ? `api:${actor.id}`
    : actor?.type === "mcp"
      ? "mcp"
      : "dashboard";

const HASH = /^[0-9a-f]{16}(?:[0-9a-f]{16})?$/;
const DEVICE = /^[0-9a-f]{16}$/;
const LABEL_CHUNK = 500;
const SAME_EXPIRY_MS = 60_000;
const PAGE_SIZE = 50;
const CHANGED_CAP = 10_000;
const ensuring = new Map();
const LIST_OF = {
  block: keyBlocklistId,
  challenge: keyChallengeListId,
  allow: keyAllowListId,
};

export async function blockState(siteKey, entries, { allow = false } = {}) {
  const wanted = [...new Set(entries.filter(Boolean))];
  if (!wanted.length) return {};
  const actions = allow
    ? ["block", "challenge", "allow"]
    : ["block", "challenge"];
  const found = await Promise.all(
    actions.map((a) =>
      db.send("HMGET", [`list:${LIST_OF[a](siteKey)}:items`, ...wanted]),
    ),
  );
  const now = Date.now();
  const out = {};
  wanted.forEach((entry, i) => {
    for (const [action, raw] of actions.map((a, j) => [a, found[j]?.[i]])) {
      if (raw == null || out[entry]) continue;
      const m = parseMeta(raw);
      if (m.e && m.e <= now) continue;
      out[entry] = {
        action,
        expiresAt: m.e || null,
        note: m.n || "",
        by: m.b || null,
        addedAt: m.a || null,
      };
    }
  });
  return out;
}

export async function applyBlocks(
  siteKey,
  {
    action,
    targets = [],
    expires = null,
    note = "",
    by = "dashboard",
    owner = null,
    keepExisting = false,
  },
) {
  if (!SYNC_ACTIONS.includes(action))
    return { applied: 0, changed: [], skipped: [], error: "Unknown action" };
  const source = String(by || "dashboard").slice(0, 80);
  const baseNote = String(note ?? "")
    .trim()
    .slice(0, 200);
  const skipped = [];
  const resolved = new Map();
  const identities = [];
  for (let i = 0; i < targets.length; i += 200)
    identities.push(
      ...(await Promise.all(
        targets.slice(i, i + 200).map((target) => {
          const raw = String(target?.value ?? "").trim();
          if (!raw || raw.length > 512) return null;
          if (target?.kind === "email") {
            const email = normalizeIdentifier(raw);
            return email?.includes("@")
              ? resolveIdentity(siteKey, { identifier: email })
              : null;
          }
          return target?.kind === "user" &&
            (target.siteId || !HASH.test(raw.toLowerCase()))
            ? resolveIdentity(siteKey, { id: raw })
            : null;
        }),
      )),
    );
  for (const [index, target] of targets.entries()) {
    const raw = String(target?.value ?? "").trim();
    const kind = target?.kind;
    const keep = (entry, label) => {
      if (!resolved.has(entry))
        resolved.set(entry, {
          entry,
          value: raw,
          label: label ?? null,
          note: String(target.note ?? baseNote)
            .trim()
            .slice(0, 200),
        });
    };
    if (!TARGET_KINDS.includes(kind)) {
      skipped.push({ value: raw, reason: "unknown_kind" });
      continue;
    }
    if (!raw || raw.length > 512) {
      skipped.push({ value: raw, reason: "invalid" });
      continue;
    }
    if (kind === "user") {
      const lower = raw.toLowerCase();
      const short =
        !target.siteId && HASH.test(lower)
          ? lower.slice(0, 16)
          : identities[index]?.account?.slice(0, 16);
      if (short) keep(`account:${short}`);
      else skipped.push({ value: raw, reason: "invalid" });
      continue;
    }
    if (kind === "email") {
      const email = normalizeIdentifier(raw);
      if (!email?.includes("@")) {
        skipped.push({ value: raw, reason: "invalid" });
        continue;
      }
      const identity = identities[index];
      if (identity?.account)
        keep(`account:${identity.account.slice(0, 16)}`, raw);
      else skipped.push({ value: raw, reason: "invalid" });
      continue;
    }
    if (kind === "device") {
      const lower = raw.toLowerCase();
      const fp = DEVICE.test(lower) ? lower : null;
      if (fp) keep(`visitor:${fp}`);
      else skipped.push({ value: raw, reason: "invalid" });
      continue;
    }
    const entry = normalizeEntry(kind, raw);
    if (entry) keep(entry);
    else skipped.push({ value: raw, reason: "invalid" });
  }
  const rows = [...resolved.values()];
  if (!rows.length) return { applied: 0, changed: [], skipped };
  const state = await blockState(
    siteKey,
    rows.map((r) => r.entry),
    { allow: true },
  );
  const now = Date.now();
  const expiresAt = expires ? now + expires * 1000 : null;
  const held = (r) => owner && state[r.entry] && state[r.entry].by !== owner;
  for (const r of rows)
    if (held(r)) skipped.push({ value: r.value, reason: "held" });
  const removing = action === "unblock" || action === "unallow";
  const fresh = removing
    ? rows.filter(
        (r) =>
          state[r.entry] &&
          !held(r) &&
          (action === "unblock" || state[r.entry].action === "allow"),
      )
    : rows.filter((r) => {
        const s = state[r.entry];
        return (
          !held(r) &&
          !(
            s?.action === action &&
            s.by === source &&
            (keepExisting ||
              (s.note === r.note &&
                (s.expiresAt && expiresAt
                  ? Math.abs(s.expiresAt - expiresAt) < SAME_EXPIRY_MS
                  : s.expiresAt === expiresAt)))
          )
        );
      });
  if (!removing) {
    if (!ensuring.has(siteKey))
      ensuring.set(
        siteKey,
        (async () => {
          const [blk, chl] = await Promise.all([
            ensureKeyBlocklist(siteKey),
            ensureKeyChallengeList(siteKey),
          ]);
          for (const key of await keysOf(siteKey))
            await ensureBlocklistRule(key, blk);
          await ensureAccountListRule(siteKey, {
            id: "blocklist-account",
            name: "Block users and devices on the block list",
            listId: blk,
            action: "block",
          });
          await ensureAccountListRule(siteKey, {
            id: "challengelist",
            name: "Ask for a code from the challenge list",
            listId: chl,
            action: "challenge",
          });
        })().finally(() => ensuring.delete(siteKey)),
      );
    await ensuring.get(siteKey);
    if (action === "allow")
      await ensureAccountListRule(siteKey, {
        id: "allowlist-account",
        name: "Allow accounts marked safe",
        listId: await ensureKeyAllowList(siteKey),
        action: "allow",
      });
  }
  const items = (list) => list.map((r) => splitEntry(r.entry));
  const removeFrom = async (keep) => {
    for (const a of Object.keys(LIST_OF)) {
      const inList = fresh.filter(
        (r) => state[r.entry]?.action === a && a !== keep,
      );
      if (inList.length) await removeItems(LIST_OF[a](siteKey), items(inList));
    }
  };
  if (removing) await removeFrom(null);
  else if (fresh.length) {
    const target = LIST_OF[action](siteKey);
    const byNote = new Map();
    for (const r of fresh)
      byNote.set(r.note, [...(byNote.get(r.note) ?? []), r]);
    for (const [n, group] of byNote) {
      const res = await addItems(
        target,
        items(group).map((i) => ({ ...i, ttl: expires || 0, note: n })),
        source,
      );
      if (!res.success)
        return {
          applied: 0,
          changed: [],
          skipped,
          error: res.error,
        };
    }
    await removeFrom(action);
  }
  const shorts = fresh
    .map((r) => splitEntry(r.entry))
    .filter((e) => e.kind === "account")
    .map((e) => e.value);
  const names = {};
  for (let i = 0; i < shorts.length; i += LABEL_CHUNK)
    Object.assign(
      names,
      await labels(siteKey, shorts.slice(i, i + LABEL_CHUNK)),
    );
  const changes = fresh.map((r) => {
    const { kind, value } = splitEntry(r.entry);
    return {
      action,
      kind: ENTITY_KIND[kind] ?? kind,
      value,
      label: r.label ?? names[value] ?? null,
      expiresAt: removing ? null : expiresAt,
      note: removing ? state[r.entry].note : r.note,
      by: source,
    };
  });
  await notifyEntities(siteKey, changes).catch(() => {});
  return {
    applied: rows.length,
    changed: fresh.slice(0, CHANGED_CAP).map((r) => {
      const { kind, value } = splitEntry(r.entry);
      const before = state[r.entry];
      return {
        kind: ENTITY_KIND[kind] ?? kind,
        value,
        previous: before
          ? {
              action: before.action,
              expiresAt: before.expiresAt,
              note: before.note,
            }
          : null,
      };
    }),
    skipped,
  };
}

export async function blockedEntries(
  siteKey,
  { action, kind, search, page = 1 } = {},
) {
  const shown = action === "allow" ? ["allow"] : ["block", "challenge"];
  const found = await Promise.all(
    shown.map((a) => getList(LIST_OF[a](siteKey))),
  );
  const all = found
    .flatMap((l, i) =>
      (l?.items ?? []).map((x) => ({ ...x, action: shown[i] })),
    )
    .map((i) => ({ ...i, kind: ENTITY_KIND[i.kind] ?? i.kind }))
    .filter(
      (i) => (!action || i.action === action) && (!kind || i.kind === kind),
    );
  const needle = search?.trim().toLowerCase();
  const names = {};
  const lookup = async (list) => {
    const wanted = list
      .filter((i) => i.kind === "user" && !(i.value in names))
      .map((i) => i.value);
    for (let i = 0; i < wanted.length; i += LABEL_CHUNK)
      Object.assign(
        names,
        await labels(siteKey, wanted.slice(i, i + LABEL_CHUNK)),
      );
  };
  if (needle) await lookup(all);
  const matched = needle
    ? all.filter(
        (i) =>
          i.value.toLowerCase().includes(needle) ||
          names[i.value]?.toLowerCase().includes(needle) ||
          i.note.toLowerCase().includes(needle),
      )
    : all;
  const current = Math.max(Number(page) || 1, 1);
  const rows = matched.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  if (!needle) await lookup(rows);
  return {
    total: matched.length,
    page: current,
    limit: PAGE_SIZE,
    rows: rows.map((i) => ({
      kind: i.kind,
      value: i.value,
      label: names[i.value] ?? null,
      action: i.action,
      expiresAt: i.expires,
      note: i.note,
      by: i.by ?? null,
      addedAt: i.added,
    })),
  };
}
