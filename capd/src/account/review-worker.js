import { createHash, randomBytes } from "node:crypto";
import { db } from "#db";
import { sleep } from "#platform";

export const WORKERS = { "claude-code": "claude", codex: "codex" };
export const WORKER_NAMES = { "claude-code": "Claude Code", codex: "Codex" };
export const JOB_SECONDS = 240;
export const TEXT_MAX = 20_000;
export const THINKING_MAX = 60_000;

const SEEN_SECONDS = 50;
const HOLD = 20_000;
const LOOK_EVERY = 500;
const TOKEN = /^capw_[0-9a-f]{48}$/;

const tokenKey = (hash) => `ragentworker:${hash}`;
const ownerKey = (sk) => `ragentworkerof:${sk}`;
const jobsKey = (sk) => `ragentjobs:${sk}`;
const seenKey = (sk) => `ragentseen:${sk}`;
const waitKey = (id) => `ragentwait:${id}`;
const answerKey = (id) => `ragentres:${id}`;

const hashOf = (token) => createHash("sha256").update(token).digest("hex");

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export async function disconnectWorker(sk) {
  const hash = await db.get(ownerKey(sk));
  await Promise.all([
    hash && db.del(tokenKey(hash)),
    db.del(ownerKey(sk)),
    db.del(seenKey(sk)),
    db.del(jobsKey(sk)),
  ]);
}

export async function connectWorker(sk) {
  await disconnectWorker(sk);
  const token = `capw_${randomBytes(24).toString("hex")}`;
  const hash = hashOf(token);
  await db.set(tokenKey(hash), sk);
  await db.set(ownerKey(sk), hash);
  return token;
}

export const workerProject = async (token) =>
  TOKEN.test(token ?? "") ? db.get(tokenKey(hashOf(token))) : null;

export async function workerState(sk) {
  const [hash, seen] = await Promise.all([
    db.get(ownerKey(sk)),
    db.get(seenKey(sk)),
  ]);
  const now = parse(seen);
  return {
    linked: !!hash,
    online: !!now,
    host: now?.host ?? null,
    clis: now?.clis ?? {},
  };
}

export const workerReady = async (sk, provider) =>
  !!(await workerState(sk)).clis[WORKERS[provider]];

const markSeen = (sk, worker) =>
  db.send("SET", [
    seenKey(sk),
    JSON.stringify(worker),
    "EX",
    String(SEEN_SECONDS),
  ]);

export async function nextJob(sk, worker, take, signal) {
  await markSeen(sk, worker);
  if (!take) return null;
  const until = Date.now() + HOLD;
  while (Date.now() < until && !signal?.aborted) {
    const job = parse(await db.send("LPOP", [jobsKey(sk)]));
    if (job && worker.clis[job.cli] && (await db.exists(waitKey(job.id))))
      return job;
    if (!job) await sleep(LOOK_EVERY);
    if (!(await db.exists(ownerKey(sk)))) return null;
  }
  return null;
}

export async function answerJob(sk, id, result) {
  if ((await db.get(waitKey(id))) !== sk) return false;
  await db.send("SET", [
    answerKey(id),
    JSON.stringify(result),
    "EX",
    String(JOB_SECONDS),
  ]);
  return true;
}

export async function askWorker(sk, job, signal) {
  const id = randomBytes(12).toString("hex");
  await db.send("SET", [waitKey(id), sk, "EX", String(JOB_SECONDS)]);
  await db.send("RPUSH", [jobsKey(sk), JSON.stringify({ id, ...job })]);
  await db.send("EXPIRE", [jobsKey(sk), String(JOB_SECONDS)]);
  const until = Date.now() + JOB_SECONDS * 1_000;
  try {
    while (Date.now() < until && !signal.aborted) {
      const answer = parse(await db.get(answerKey(id)));
      if (answer) return answer;
      if (!(await db.exists(seenKey(sk)))) return { gone: true };
      await sleep(LOOK_EVERY);
    }
    return { late: true };
  } finally {
    await Promise.all([db.del(waitKey(id)), db.del(answerKey(id))]);
  }
}
