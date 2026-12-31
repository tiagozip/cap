import { RedisClient } from "bun";
import {
  sentinelTarget,
  valkeyOptions,
  valkeySentinels,
  valkeyUrl,
} from "./config.js";

const redisUrl = valkeyUrl();
const sentinels = valkeySentinels();
const clientOptions = {
  ...valkeyOptions(),
  autoReconnect: false,
  enableOfflineQueue: false,
};
const prefix = process.env.REDIS_PREFIX || "";
const hidden = (url) => url.replace(/\/\/[^@/]*@/, "//");

const sentinelUrl = ({ host, port }) => {
  const url = new URL(redisUrl);
  url.username = encodeURIComponent(sentinels.username);
  url.password = encodeURIComponent(sentinels.password);
  url.pathname = "";
  return sentinelTarget(url, host.replace(/^\[|\]$/g, ""), port);
};

async function masterUrl() {
  if (!sentinels) return redisUrl;
  for (const sentinel of sentinels.hosts) {
    const probe = new RedisClient(sentinelUrl(sentinel), {
      ...clientOptions,
      connectionTimeout: 2000,
      autoReconnect: false,
    });
    try {
      await probe.connect();
      const addr = await probe.send("SENTINEL", [
        "GET-MASTER-ADDR-BY-NAME",
        sentinels.master,
      ]);
      if (Array.isArray(addr) && addr.length === 2)
        return sentinelTarget(redisUrl, String(addr[0]), Number(addr[1]));
    } catch {
    } finally {
      probe.close();
    }
  }
  throw new Error(
    `None of the sentinels in VALKEY_SENTINELS know a master named ${sentinels.master}.`,
  );
}

async function connect(options = clientOptions) {
  const url = await masterUrl();
  const next = new RedisClient(url, options);
  try {
    await next.connect();
    await next.send("PING", []);
    if (sentinels) {
      const [role] = await next.send("ROLE", []);
      if (role !== "master")
        throw new Error(`${hidden(url)} answered as ${role}, not master`);
    }
  } catch (e) {
    next.close();
    e.capUrl = url;
    throw e;
  }
  return next;
}

let client;
let reconnecting = null;

try {
  client = await connect();
} catch (e) {
  console.error(
    sentinels
      ? `[cap] Couldn't reach the Valkey master through VALKEY_SENTINELS (${e.message}). Check the sentinel addresses and VALKEY_SENTINEL_MASTER.`
      : `[cap] Couldn't reach Valkey at ${hidden(redisUrl)}. Set VALKEY_URL to your Valkey server, for example redis://valkey:6379.`,
  );
  throw e;
}

const CONNECTION_ERRORS = new Set([
  "ERR_REDIS_CONNECTION_CLOSED",
  "ERR_REDIS_CONNECTION_TIMEOUT",
]);

const lostConnection = (error) =>
  CONNECTION_ERRORS.has(error?.code) ||
  (!!sentinels && /^READONLY\b/.test(error?.message ?? ""));

const reconnect = () => {
  reconnecting ??= (async () => {
    console.error("[cap] Valkey connection lost, reconnecting");
    for (let delay = 500; ; delay = Math.min(delay * 2, 15000)) {
      let next;
      try {
        next = await connect({ ...clientOptions, connectionTimeout: 3000 });
      } catch {
        await Bun.sleep(delay);
        continue;
      }
      try {
        client.close();
      } catch {}
      client = next;
      console.error("[cap] Valkey reconnected");
      return;
    }
  })().finally(() => {
    reconnecting = null;
  });
  return reconnecting;
};

async function withReconnect(run) {
  try {
    return await run();
  } catch (error) {
    if (!lostConnection(error)) throw error;
    await Promise.race([reconnect(), Bun.sleep(4000)]);
    try {
      return await run();
    } catch (retryError) {
      if (lostConnection(retryError)) reconnect();
      throw retryError;
    }
  }
}

const addPrefix = (k) => (typeof k === "string" && k.length ? prefix + k : k);
const stripPrefix = (k) =>
  typeof k === "string" && k.startsWith(prefix) ? k.slice(prefix.length) : k;

const KEY_FIRST = new Set([
  "get",
  "getBuffer",
  "getdel",
  "set",
  "incr",
  "decr",
  "expire",
  "ttl",
  "sadd",
  "srem",
  "smembers",
  "scard",
  "sismember",
  "hget",
  "hset",
  "hmset",
  "hmget",
  "hgetall",
  "hincrby",
  "hdel",
  "getset",
  "append",
]);

const KEY_ALL = new Set(["del", "unlink", "exists", "mget"]);

const MULTI_KEY_CMDS = new Set(["DEL", "UNLINK", "MGET", "EXISTS", "PFCOUNT"]);

function rawSend(cmd, args = []) {
  return withReconnect(() => client.send(cmd, args));
}

function prefixedSend(cmd, args = []) {
  const upper = cmd.toUpperCase();
  if (upper === "PING" || !args.length) return rawSend(cmd, args);
  if (upper === "KEYS") {
    return rawSend(cmd, [addPrefix(args[0]), ...args.slice(1)]).then((res) =>
      Array.isArray(res) ? res.map(stripPrefix) : res,
    );
  }
  if (upper === "SCAN") {
    const i = args.findIndex((a) => String(a).toUpperCase() === "MATCH");
    const next = i < 0 ? args : args.with(i + 1, addPrefix(args[i + 1]));
    return rawSend(cmd, next).then(([cursor, keys]) => [
      cursor,
      keys.map(stripPrefix),
    ]);
  }
  if (MULTI_KEY_CMDS.has(upper)) {
    return rawSend(cmd, args.map(addPrefix));
  }
  if (upper === "EVAL" || upper === "EVALSHA") {
    const count = Number(args[1]) || 0;
    return rawSend(cmd, [
      args[0],
      args[1],
      ...args.slice(2, 2 + count).map(addPrefix),
      ...args.slice(2 + count),
    ]);
  }
  return rawSend(cmd, [addPrefix(args[0]), ...args.slice(1)]);
}

const db = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop === "send") return prefix ? prefixedSend : rawSend;
      const value = client[prop];
      if (typeof value !== "function") return value;
      if (prefix && KEY_FIRST.has(prop)) {
        return (...args) => {
          if (args.length) args[0] = addPrefix(args[0]);
          return withReconnect(() => client[prop](...args));
        };
      }
      if (prefix && KEY_ALL.has(prop)) {
        return (...args) =>
          withReconnect(() => client[prop](...args.map(addPrefix)));
      }
      return (...args) => withReconnect(() => client[prop](...args));
    },
  },
);

export async function hgetall(key) {
  const data = await db.send("HGETALL", [key]);
  if (!data) return {};
  if (typeof data === "object" && !Array.isArray(data)) return data;
  const obj = {};
  for (let i = 0; i < data.length; i += 2) {
    obj[data[i]] = data[i + 1];
  }
  return obj;
}

export { db };

export async function changeEmail(id, previous, next, oldKey, newKey) {
  return (
    Number(
      await db.send("EVAL", [
        `if redis.call("HGET", KEYS[1], "email") ~= ARGV[2] or redis.call("GET", KEYS[2]) ~= ARGV[1] or redis.call("EXISTS", KEYS[3]) == 1 then return 0 end
    redis.call("HINCRBY", KEYS[1], "gen", 1)
    redis.call("RENAME", KEYS[2], KEYS[3])
    redis.call("HSET", KEYS[1], "email", ARGV[3])
    return 1`,
        "3",
        `person:${id}`,
        oldKey,
        newKey,
        id,
        previous,
        next,
      ]),
    ) === 1
  );
}

const SWAP = `
for i, key in ipairs(KEYS) do
  local value = redis.call("GET", key)
  local expected = ARGV[i * 3 - 2] == "1" and ARGV[i * 3 - 1]
  if value ~= expected then return 0 end
end
for i, key in ipairs(KEYS) do redis.call("SET", key, ARGV[i * 3]) end
return 1`;

export const swapValues = async (changes) =>
  Number(
    await db.send("EVAL", [
      SWAP,
      String(changes.length),
      ...changes.map(([key]) => key),
      ...changes.flatMap(([, from, to]) => [
        from == null ? "0" : "1",
        from ?? "",
        to,
      ]),
    ]),
  ) === 1;

export async function incrWithTtl(key, seconds) {
  const [count] = await Promise.all([
    db.incr(key),
    db.send("EXPIRE", [key, String(seconds), "NX"]),
  ]);
  return count;
}

export const sweep = async () => {};
