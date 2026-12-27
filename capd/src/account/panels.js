import { randomBytes } from "node:crypto";
import { db, hgetall } from "#db";
import { pinnedFetch, sign } from "../policy/webhooks.js";
import { openSecret, sealSecret } from "../secret-box.js";
import { resolveIdentity } from "./identity.js";
import {
  linkUsers,
  MAX_BYTES,
  readAnswer,
  readPanel,
  webUrl,
} from "./panel-tree.js";

const MAX_PANELS = 10;
const MAX_LINKS = 200;
const CACHE_TTL = 5_000;
const VIEW_TIMEOUT = 5_000;
const ACTION_TIMEOUT = 10_000;
export const PLACES = ["profile", "review"];

const storeKey = (scope) => `panels:${scope}`;
const cache = new Map();

export async function listPanels(scope) {
  const hit = cache.get(scope);
  if (hit && Date.now() - hit.ts < CACHE_TTL) return hit.panels;
  const panels = Object.values((await hgetall(storeKey(scope))) ?? {})
    .flatMap((raw) => {
      try {
        return [JSON.parse(raw)];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.created - b.created);
  if (cache.size > 5_000) cache.clear();
  cache.set(scope, { panels, ts: Date.now() });
  return panels;
}

export const publicPanel = ({ id, name, url, places, enabled }) => ({
  id,
  name,
  url,
  places,
  enabled,
});

const newSecret = () => `cpsec_${randomBytes(24).toString("base64url")}`;

const store = async (scope, panel) => {
  await db.send("HSET", [storeKey(scope), panel.id, JSON.stringify(panel)]);
  cache.delete(scope);
};

export async function savePanel(scope, input, current) {
  const name = String(input.name ?? current?.name ?? "").trim();
  if (!name || name.length > 60)
    return { error: "Give the panel a name of up to 60 characters" };
  const url = webUrl(input.url ?? current?.url);
  if (!url) return { error: "The URL has to start with https://" };
  const places = PLACES.filter((p) =>
    (input.places ?? current?.places ?? PLACES).includes(p),
  );
  if (!places.length) return { error: "Pick at least one place to show it" };
  if (!current && (await listPanels(scope)).length >= MAX_PANELS)
    return { error: `A project can have up to ${MAX_PANELS} panels` };
  const secret = current && !input.newSecret ? null : newSecret();
  const sealed = secret ? sealSecret(scope, secret) : current.sealed;
  if (!sealed)
    return { error: "Set ADMIN_KEY so Cap can encrypt the panel's secret" };
  const panel = {
    id: current?.id ?? `pn_${randomBytes(8).toString("hex")}`,
    created: current?.created ?? Date.now(),
    name,
    url,
    places,
    enabled: input.enabled ?? current?.enabled ?? true,
    sealed,
  };
  await store(scope, panel);
  return { panel: publicPanel(panel), ...(secret && { secret }) };
}

export async function deletePanel(scope, id) {
  const gone = Number(await db.send("HDEL", [storeKey(scope), id])) > 0;
  cache.delete(scope);
  return gone;
}

export async function keepUserId(scope, account, id) {
  if (typeof id !== "string" || !id) return;
  if (!(await listPanels(scope)).some((p) => p.enabled)) return;
  const sealed = sealSecret(scope, id);
  if (sealed)
    await db.send("HSET", [`acct:${scope}:${account}`, "uid", sealed]);
}

export async function panelUser(scope, short) {
  const account = await db.get(`ach:${scope}:${short}`);
  if (!account) return null;
  const [uid, label, name] = await db.send("HMGET", [
    `acct:${scope}:${account}`,
    "uid",
    "lb",
    "nm",
  ]);
  return {
    id: openSecret(scope, uid),
    account: short,
    label: label || null,
    name: name || null,
  };
}

async function readBody(res) {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BYTES) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}

const TIMED_OUT = new Set(["TimeoutError", "AbortError"]);

async function call(scope, panel, payload, timeout) {
  const secret = openSecret(scope, panel.sealed);
  if (!secret)
    return {
      error: "Cap can't read this panel's secret, so make a new one",
    };
  const body = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000);
  try {
    const res = await pinnedFetch(panel.url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(timeout),
      body,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": "Cap-Panels/1",
        "cap-panel-id": panel.id,
        "cap-signature": `t=${t},v1=${sign(secret, t, body)}`,
      },
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return { error: `Your server answered with HTTP ${res.status}` };
    }
    const raw = await readBody(res);
    if (raw === null)
      return { error: `The answer is over ${MAX_BYTES / 1024} KB` };
    try {
      return { json: JSON.parse(raw) };
    } catch {
      return { error: "Your server didn't answer with JSON" };
    }
  } catch (e) {
    return {
      error: TIMED_OUT.has(e?.name)
        ? `Your server took over ${timeout / 1000} seconds`
        : e?.message === "blocked"
          ? "That URL points to a private address"
          : "Couldn't reach your server",
    };
  }
}

async function withLinks(scope, answer) {
  const wanted = new Set();
  const parts = [answer, answer.update, answer.modal].filter((p) => p?.body);
  for (const part of parts) linkUsers(part.body, (user) => wanted.add(user));
  if (!wanted.size) return answer;
  const found = new Map(
    await Promise.all(
      [...wanted].slice(0, MAX_LINKS).map(async (id) => {
        const { account } = (await resolveIdentity(scope, { id })) ?? {};
        const known = account && (await db.exists(`acct:${scope}:${account}`));
        return [id, known ? account.slice(0, 16) : null];
      }),
    ),
  );
  for (const part of parts)
    part.body = linkUsers(part.body, (user) => found.get(user) ?? null);
  return answer;
}

export async function viewPanel(scope, panel, context) {
  const { json, error } = await call(
    scope,
    panel,
    { type: "panel.view", panel: panel.id, ...context },
    VIEW_TIMEOUT,
  );
  return error ? { error } : withLinks(scope, readPanel(json));
}

export async function actOnPanel(scope, panel, context) {
  const { json, error } = await call(
    scope,
    panel,
    { type: "panel.action", panel: panel.id, ...context },
    ACTION_TIMEOUT,
  );
  return error ? { error } : withLinks(scope, readAnswer(json));
}
