import { gunzipSync, gzipSync } from "node:zlib";
import { db, hgetall } from "#db";

export const RUNS_KEPT = 50;
export const LOG_DAYS = 30;

const LOG_SECONDS = LOG_DAYS * 86_400;
const PROMPT = "prompt";
const ASK = "ask:";
const RUN_ID = /^[a-z0-9]{8,24}$/;
const ACCOUNT = /^[0-9a-f]{16}$/;

const runsKey = (sk) => `ragentruns:${sk}`;
const logKey = (sk, run) => `ragentlog:${sk}:${run}`;

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const pack = (value) =>
  gzipSync(JSON.stringify(value), { level: 6 }).toString("base64");

const unpack = (raw) => {
  try {
    return JSON.parse(gunzipSync(Buffer.from(raw, "base64")).toString());
  } catch {
    return null;
  }
};

export const readRuns = async (sk) => parse(await db.get(runsKey(sk))) ?? [];

export const writeRuns = (sk, runs) =>
  db.set(runsKey(sk), JSON.stringify(runs.slice(0, RUNS_KEPT)));

export const dropRuns = (sk, runs) =>
  Promise.all(runs.map(({ id }) => db.del(logKey(sk, id))));

export async function deleteRuns(sk) {
  await dropRuns(sk, await readRuns(sk));
  await db.del(runsKey(sk));
}

const write = async (sk, run, fields) => {
  await db.send("HSET", [logKey(sk, run), ...Object.entries(fields).flat()]);
  await db.send("EXPIRE", [logKey(sk, run), String(LOG_SECONDS)]);
};

export const logPrompt = (sk, run, prompt) =>
  write(sk, run, { [PROMPT]: pack(prompt) });

export const logUsers = (sk, run, users, asked) =>
  write(sk, run, {
    ...Object.fromEntries(users.map((u) => [u.account, JSON.stringify(u)])),
    [`${ASK}${users[0].ask}`]: pack(asked),
  });

export async function readLog(sk, run) {
  if (!RUN_ID.test(run)) return null;
  const { [PROMPT]: prompt, ...users } = (await hgetall(logKey(sk, run))) ?? {};
  return {
    prompt: prompt ? unpack(prompt) : null,
    users: Object.entries(users)
      .filter(([field]) => !field.startsWith(ASK))
      .map(([, raw]) => parse(raw))
      .filter(Boolean)
      .sort((a, b) => a.at - b.at),
  };
}

export async function readLogUser(sk, run, account) {
  if (!RUN_ID.test(run) || !ACCOUNT.test(account)) return null;
  const user = parse(await db.send("HGET", [logKey(sk, run), account]));
  if (!user) return null;
  const asked = await db.send("HGET", [logKey(sk, run), `${ASK}${user.ask}`]);
  return { ...user, ...(asked && unpack(asked)) };
}

export async function forgetLogUser(sk, account) {
  const runs = await readRuns(sk);
  await Promise.all(
    runs.map(async ({ id }) => {
      const user = parse(await db.send("HGET", [logKey(sk, id), account]));
      if (user)
        await db.send("HDEL", [logKey(sk, id), account, `${ASK}${user.ask}`]);
    }),
  );
}
