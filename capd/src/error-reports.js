import { createHash } from "node:crypto";
import { db, hgetall } from "#db";
import { runtime } from "#platform";
import pkg from "../package.json";

const REPORTS = "errors:pending";
const COUNTS = "errors:count";
const LOCK = "errors:lock";
const MAX_KINDS = 25;
const MAX_FRAMES = 8;
const FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/;
const SRC = /^.*\/src\/((?:[\w-]+\/)*[\w.-]+\.js)$/;
const PKG = /node_modules\/((?:@[\w.-]+\/)?[\w.-]+)\//;

const falsy = (v) => /^(0|false|off|no)$/i.test(String(v ?? "").trim());
export const errorReportsEnvDisabled = () =>
  falsy(process.env.CAP_UPDATE_CHECK) || falsy(process.env.CAP_ERROR_REPORTS);

export const redact = (message) =>
  String(message ?? "")
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\S+@\S+\.\S+/g, "<email>")
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "<str>")
    .replace(/\b[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}\b/gi, "<ip>")
    .replace(/(?:\/[\w.-]+){2,}/g, "<path>")
    .replace(/\b[\w-]*\d[\w-]{11,}\b|\b[A-Za-z0-9_-]{24,}\b/g, "<id>")
    .replace(/\d+(?:\.\d+)*/g, "<n>")
    .slice(0, 160);

export function describe(error) {
  if (!(error instanceof Error)) return null;
  const frames = [];
  for (const line of String(error.stack ?? "").split("\n")) {
    const m = FRAME.exec(line);
    if (!m) continue;
    const pkgName = PKG.exec(m[2])?.[1];
    const file = pkgName ? null : SRC.exec(m[2])?.[1];
    if (!file && !pkgName) continue;
    frames.push({
      fn: (m[1] ?? "").replace(/^async /, "").slice(0, 60),
      file: file ?? pkgName,
      line: file ? Number(m[3]) : 0,
    });
    if (frames.length === MAX_FRAMES) break;
  }
  const name = /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : "Error";
  const code = /^[A-Z0-9_]{1,40}$/.test(error.code ?? "") ? error.code : null;
  const od = createHash("sha256")
    .update(
      [name, code, ...frames.map((f) => `${f.file}:${f.fn}:${f.line}`)].join(
        "|",
      ),
    )
    .digest("hex")
    .slice(0, 16);
  return { od, name, code, message: redact(error.message), frames };
}

let settings = null;
let settingsAt = 0;
const enabled = async () => {
  if (errorReportsEnvDisabled()) return false;
  if (!settings || Date.now() - settingsAt > 60_000) {
    settingsAt = Date.now();
    settings = db
      .get("settings:update-check")
      .then((raw) => JSON.parse(raw || "{}"))
      .catch(() => ({}));
  }
  const s = await settings;
  return (
    s.enabled !== false &&
    !(s.pausedUntil > Date.now()) &&
    s.errorReports !== false
  );
};
export const forgetErrorSettings = () => {
  settings = null;
};

export async function reportError(error, where) {
  try {
    if (!(await enabled())) return;
    const report = describe(error);
    if (!report) return;
    if (Number(await db.send("HINCRBY", [COUNTS, report.od, "1"])) !== 1)
      return;
    if ((await db.send("HLEN", [REPORTS])) >= MAX_KINDS) {
      await db.send("HDEL", [COUNTS, report.od]);
      return;
    }
    await db.send("HSETNX", [
      REPORTS,
      report.od,
      JSON.stringify({ ...report, where: where ?? null, first: Date.now() }),
    ]);
  } catch {}
}

export async function pendingErrors() {
  const [reports, counts] = await Promise.all([
    hgetall(REPORTS).catch(() => ({})),
    hgetall(COUNTS).catch(() => ({})),
  ]);
  return Object.entries(reports ?? {})
    .map(([od, raw]) => {
      try {
        return { ...JSON.parse(raw), count: Number(counts?.[od]) || 1 };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.count - a.count);
}

export async function sendErrorReports(id) {
  if (!(await enabled())) return 0;
  const errors = await pendingErrors();
  if (!errors.length) return 0;
  const locked = await db.send("SET", [LOCK, "1", "NX", "EX", "3600"]);
  if (!locked) return 0;
  try {
    const r = await fetch(
      process.env.CAP_ERROR_REPORTS_URL ||
        "https://updates.trycap.dev/v1/errors",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id,
          version: pkg.version,
          runtime,
          errors: errors.map(({ first, ...e }) => e),
        }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!r.ok)
      throw new Error(`error report endpoint responded with ${r.status}`);
    await db.send("DEL", [REPORTS, COUNTS]);
    return errors.reduce((sum, e) => sum + e.count, 0);
  } catch {
    await db.send("DEL", [LOCK]).catch(() => {});
    return 0;
  }
}
