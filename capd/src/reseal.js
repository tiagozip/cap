import { db, hgetall } from "#db";
import { opensWithCurrentKey, resealSecret, sealSecret } from "./secret-box.js";

const resealItems = async (key, scope) => {
  let items;
  try {
    items = JSON.parse((await db.get(key)) || "[]");
  } catch {
    return 0;
  }
  if (!Array.isArray(items)) return 0;
  let changed = 0;
  const next = items.map((item) => {
    const sealed = resealSecret(scope, item?.sealed);
    if (!sealed) return item;
    changed++;
    return { ...item, sealed };
  });
  if (changed) await db.set(key, JSON.stringify(next));
  return changed;
};

export async function endSessionsOnKeyChange() {
  const mark = await db.get("auth:keymark");
  if (opensWithCurrentKey("@keymark", mark)) return;
  const fresh = sealSecret("@keymark", "1");
  if (!fresh) return;
  await db.set("auth:keymark", fresh);
  if (!mark) return;
  const sessions = await db.smembers("sessions");
  for (const hash of sessions) await db.del(`session:${hash}`);
  await db.del("sessions");
  const [apiKeys, grants] = await Promise.all([
    db.smembers("apikeys"),
    db.smembers("oauth:grants"),
  ]);
  console.log(
    `[cap] ADMIN_KEY changed, so Cap signed out ${sessions.length} dashboard ${sessions.length === 1 ? "session" : "sessions"}. ${apiKeys.length} API keys and ${grants.length} connected apps still work, so delete any you don't trust.`,
  );
}

export async function resealStored() {
  if (!process.env.ADMIN_KEY_PREVIOUS) return;
  let changed = 0;
  for (const scope of ["@instance", ...(await db.smembers("keys"))]) {
    const secret = resealSecret(
      scope,
      await db.hget(`key:${scope}`, "secretEnc"),
    );
    if (secret) {
      await db.send("HSET", [`key:${scope}`, "secretEnc", secret]);
      changed++;
    }
    changed += await resealItems(`webhooks:${scope}`, scope);
    changed += await resealItems(`feeds:${scope}`, scope);
    for (const [id, raw] of Object.entries(
      (await hgetall(`conn:${scope}`)) ?? {},
    )) {
      let connector;
      try {
        connector = JSON.parse(raw);
      } catch {
        continue;
      }
      const sealed = resealSecret(scope, connector?.secret);
      if (!sealed) continue;
      await db.send("HSET", [
        `conn:${scope}`,
        id,
        JSON.stringify({ ...connector, secret: sealed }),
      ]);
      changed++;
    }
  }
  console.log(
    changed
      ? `[cap] re-encrypted ${changed} stored ${changed === 1 ? "secret" : "secrets"} with the new ADMIN_KEY. You can remove ADMIN_KEY_PREVIOUS now.`
      : "[cap] every stored secret already uses the current ADMIN_KEY. You can remove ADMIN_KEY_PREVIOUS.",
  );
}
