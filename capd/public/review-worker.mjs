import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";

const server = process.argv[2]?.replace(/\/+$/, "");
const token = process.env.CAP_WORKER_TOKEN;
if (!server || !token) {
  console.error(
    "Usage: CAP_WORKER_TOKEN=<token> node review-worker.mjs <your Cap URL>",
  );
  process.exit(1);
}

const AT_ONCE = 3;
const TIME_LIMIT = 220_000;
const OUTPUT_MAX = 8_000_000;
const EFFORTS = ["low", "medium", "high"];
const OFF = [
  "shell_tool",
  "unified_exec",
  "apps",
  "plugins",
  "browser_use",
  "in_app_browser",
  "image_generation",
  "view_image",
  "multi_agent",
];
const home = mkdtempSync(join(tmpdir(), "cap-review-"));
const windows = process.platform === "win32";
const running = new Set();

const log = (text) =>
  console.log(`${new Date().toLocaleTimeString()}  ${text}`);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const run = (command, args, input = "", limit = TIME_LIMIT) =>
  new Promise((done) => {
    const { CAP_WORKER_TOKEN, ...env } = process.env;
    const child = spawn(command, args, { cwd: home, env, windowsHide: true });
    let out = "";
    let err = "";
    let late = false;
    running.add(child);
    const timer = setTimeout(() => {
      late = true;
      child.kill("SIGKILL");
    }, limit);
    const end = (code) => {
      clearTimeout(timer);
      running.delete(child);
      done({ code, out, err, late });
    };
    child.stdout.on("data", (d) => {
      if (out.length < OUTPUT_MAX) out += d;
    });
    child.stderr.on("data", (d) => {
      if (err.length < 20_000) err += d;
    });
    child.stdin.on("error", () => {});
    child.on("error", (e) => {
      err += e.message;
      end(-1);
    });
    child.on("close", end);
    child.stdin.end(input);
  });

const linesOf = (out) =>
  out.split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  });

const failure = ({ late, err, code }) => ({
  error: late
    ? "It took too long to answer"
    : err.trim().split("\n").at(-1)?.slice(0, 300) || `It exited with ${code}`,
});

let showsThinking = true;

async function askClaude({ model, effort, system, prompt, schema }) {
  const args = [
    "-p",
    "--output-format",
    "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--setting-sources",
    "",
    "--tools",
    "",
    "--system-prompt",
    system,
    "--json-schema",
    JSON.stringify(schema),
    "--effort",
    effort,
    ...(model ? ["--model", model] : []),
  ];
  const res = await run(
    "claude",
    showsThinking ? [...args, "--thinking-display", "summarized"] : args,
    prompt,
  );
  if (showsThinking && res.err.includes("--thinking-display")) {
    showsThinking = false;
    return askClaude({ model, effort, system, prompt, schema });
  }
  const lines = linesOf(res.out);
  const result = lines.findLast((l) => l.type === "result");
  if (!result) return failure(res);
  if (result.is_error)
    return { error: String(result.result || result.subtype).slice(0, 300) };
  const usage = result.usage ?? {};
  const cached = usage.cache_read_input_tokens ?? 0;
  return {
    text: result.structured_output
      ? JSON.stringify(result.structured_output)
      : String(result.result ?? ""),
    thinking: lines
      .filter((l) => l.type === "assistant")
      .flatMap((l) => l.message?.content ?? [])
      .filter((b) => b.type === "thinking" && b.thinking)
      .map((b) => b.thinking)
      .join("\n\n"),
    model: Object.keys(result.modelUsage ?? {})[0] ?? model,
    stop: result.stop_reason ?? null,
    input:
      (usage.input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0) +
      cached,
    cached,
    output: usage.output_tokens ?? 0,
  };
}

async function askCodex({ id, model, effort, system, prompt, schema }) {
  const file = join(home, `${id.replace(/\W/g, "")}.json`);
  writeFileSync(file, JSON.stringify(schema));
  const set = (key, value) => ["-c", `${key}=${JSON.stringify(value)}`];
  const res = await run(
    "codex",
    [
      "exec",
      "--json",
      "--ephemeral",
      "--skip-git-repo-check",
      "--ignore-user-config",
      "--ignore-rules",
      "--sandbox",
      "read-only",
      ...set("approval_policy", "never"),
      ...set("web_search", "disabled"),
      ...set("model_reasoning_summary", "detailed"),
      ...set("model_reasoning_effort", effort),
      ...set("developer_instructions", system),
      ...OFF.flatMap((name) => ["--disable", name]),
      "--output-schema",
      file,
      ...(model ? ["--model", model] : []),
      "-",
    ],
    prompt,
  );
  rmSync(file, { force: true });
  const lines = linesOf(res.out);
  const items = lines
    .filter((l) => l.type === "item.completed")
    .map((l) => l.item);
  const done = lines.findLast((l) => l.type === "turn.completed");
  if (!done) {
    const failed = lines.findLast((l) => l.type === "turn.failed");
    return failed
      ? { error: String(failed.error?.message ?? "").slice(0, 300) }
      : failure(res);
  }
  return {
    text: items.findLast((i) => i.type === "agent_message")?.text ?? "",
    thinking: items
      .filter((i) => i.type === "reasoning" && i.text)
      .map((i) => i.text)
      .join("\n\n"),
    model: model || null,
    stop: null,
    input: done.usage?.input_tokens ?? 0,
    cached: done.usage?.cached_input_tokens ?? 0,
    output: done.usage?.output_tokens ?? 0,
  };
}

const ASK = { claude: askClaude, codex: askCodex };

async function call(path, body, limit = 40_000) {
  const res = await fetch(`${server}/review-worker/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(limit),
  });
  if (res.status === 401) {
    console.error(
      "Cap refused the token. Connect again from Review > Agent in the dashboard.",
    );
    quit(1);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const quit = (code) => {
  for (const child of running) child.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
  process.exit(code);
};
process.on("SIGINT", () => quit(0));
process.on("SIGTERM", () => quit(0));

const clis = {};
for (const name of Object.keys(ASK)) {
  const { code, out } = await run(name, ["--version"], "", 20_000);
  if (code === 0) clis[name] = out.trim().slice(0, 60);
}
if (!Object.keys(clis).length) {
  console.error(
    `Neither claude nor codex runs here. Install one and sign in to it first.${windows ? " On Windows, run this inside WSL." : ""}`,
  );
  quit(1);
}
log(`Found ${Object.values(clis).join(" and ")}`);

const me = { host: hostname().slice(0, 80), clis };
let busy = 0;

async function work(job) {
  busy++;
  const start = Date.now();
  try {
    const valid =
      Object.hasOwn(clis, job.cli) &&
      EFFORTS.includes(job.effort) &&
      /^(?!-)[\w.:/[\]-]{0,200}$/.test(job.model ?? "");
    const answer = valid
      ? await ASK[job.cli](job).catch((e) => ({
          error: String(e.message).slice(0, 300),
        }))
      : { error: "This job isn't valid" };
    const ms = Date.now() - start;
    log(
      answer.error
        ? `${job.cli}: ${answer.error}`
        : `${job.cli} answered in ${(ms / 1000).toFixed(1)} s`,
    );
    for (let left = 3; left; left--)
      try {
        await call("answer", { id: job.id, ms, ...answer });
        break;
      } catch {
        await wait(1_000);
      }
  } finally {
    busy--;
  }
}

let up = null;
while (true) {
  try {
    const { job } = await call("next", { ...me, take: busy < AT_ONCE });
    if (up !== true) log(`Connected to ${server}. Keep this running.`);
    up = true;
    if (job) work(job).catch((e) => log(e.message));
    else if (busy >= AT_ONCE) await wait(2_000);
  } catch (e) {
    if (up !== false) log(`Can't reach ${server}, retrying. ${e.message}`);
    up = false;
    await wait(5_000);
  }
}
