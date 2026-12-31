import { Elysia, t } from "elysia";
import { db } from "#db";
import { defer } from "#platform";
import {
  ACTS,
  EVERY_MAX,
  getReviewAgent,
  getReviewRun,
  getReviewRunUser,
  INSTRUCTIONS_MAX,
  KEEP_MAX,
  LIMIT_MAX,
  PROVIDERS,
  runReviewAgent,
  saveReviewAgent,
  stopReviewAgent,
} from "./account/review-agent.js";
import { EFFORTS } from "./account/review-model.js";
import {
  answerJob,
  connectWorker,
  disconnectWorker,
  nextJob,
  TEXT_MAX,
  THINKING_MAX,
  workerProject,
} from "./account/review-worker.js";
import { accountsGate, scopeOf } from "./account/scope.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import valkeyRateLimit from "./ratelimit.js";

const fail = (set, status, error) => {
  set.status = status;
  return { success: false, error };
};

const params = t.Object({ siteKey: t.String() });
const runParams = t.Object({
  siteKey: t.String(),
  run: t.String({ maxLength: 24 }),
});
const oneOf = (values) => t.Union(values.map((v) => t.Literal(v)));

const agentBody = t.Object({
  enabled: t.Optional(t.Boolean()),
  provider: t.Optional(oneOf(PROVIDERS)),
  url: t.Optional(t.String({ maxLength: 2_048 })),
  model: t.Optional(t.String({ maxLength: 200 })),
  key: t.Optional(t.Union([t.String({ maxLength: 500 }), t.Null()])),
  effort: t.Optional(oneOf(EFFORTS)),
  every: t.Optional(t.Integer({ minimum: 1, maximum: EVERY_MAX })),
  limit: t.Optional(t.Integer({ minimum: 1, maximum: LIMIT_MAX })),
  instructions: t.Optional(t.String({ maxLength: INSTRUCTIONS_MAX })),
  acts: t.Optional(t.Array(oneOf(ACTS), { maxItems: ACTS.length })),
  keep: t.Optional(t.Integer({ minimum: 0, maximum: KEEP_MAX })),
  names: t.Optional(t.Boolean()),
  panels: t.Optional(t.Boolean()),
});

export const reviewAgentRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }], tags: ["Accounts"] },
})
  .use(valkeyRateLimit({ max: 120, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(accountsGate)
  .onBeforeHandle(async ({ params, set }) => {
    if (params?.siteKey && !(await db.exists(`key:${params.siteKey}`)))
      return fail(set, 404, "Key not found");
  })
  .get(
    "/keys/:siteKey/review/agent",
    async ({ params }) => getReviewAgent(await scopeOf(params.siteKey)),
    {
      params,
      detail: {
        summary: "Read the review agent",
        description:
          "Settings of the project's review agent, whether it is running, when it runs next, whether a computer with Claude Code or Codex is connected, and its last 50 runs with how many users it looked at, what it suggested, the tokens it used and the error that stopped it, if any. The API key is never returned, only hasKey.",
      },
    },
  )
  .put(
    "/keys/:siteKey/review/agent",
    async ({ params, body, set }) => {
      const saved = await saveReviewAgent(await scopeOf(params.siteKey), body);
      return saved.error
        ? fail(set, 400, saved.error)
        : { success: true, ...saved };
    },
    {
      params,
      body: agentBody,
      detail: {
        summary: "Change the review agent",
        description:
          "The review agent asks a language model about users waiting in review and saves its suggestions. Linked users go in one request of up to 20, and the rest get one each. provider is claude for the Claude API, claude-code or codex for the CLI on a connected computer, or compatible for a server with an OpenAI-style chat completions API at url. effort is how long the model thinks, and compatible ignores it. key is the provider's API key, and null removes it. Changing provider or url removes the saved key. every is the hours between runs, and limit is the most users per run. acts lists the decisions it makes by itself, and an empty list means it only suggests. keep is how many days those decisions last, and 0 keeps them until someone undoes them. names sends usernames and emails to the model, and panels sends the text of the project's review panels. Fields you leave out stay as they are.",
      },
    },
  )
  .post(
    "/keys/:siteKey/review/agent/run",
    async ({ params, set }) => {
      const run = await runReviewAgent(await scopeOf(params.siteKey), "manual");
      if (run.error) return fail(set, run.busy ? 409 : 400, run.error);
      defer(run.done);
      run.done.catch(() => {});
      return { success: true };
    },
    {
      params,
      detail: {
        summary: "Run the review agent now",
        description:
          "Starts a run and answers right away. Users it already judged are skipped until they do something new or the agent's model or instructions change. Read the review agent to see when it finished.",
      },
    },
  )
  .post(
    "/keys/:siteKey/review/agent/stop",
    async ({ params, set }) => {
      const res = await stopReviewAgent(await scopeOf(params.siteKey));
      return res.error ? fail(set, 409, res.error) : res;
    },
    {
      params,
      detail: {
        summary: "Stop the review agent",
        description:
          "Stops the run that is going. Users the model is looking at right now are left undecided, and what it already decided stays.",
      },
    },
  )
  .get(
    "/keys/:siteKey/review/agent/runs/:run",
    async ({ params, set }) =>
      (await getReviewRun(await scopeOf(params.siteKey), params.run)) ??
      fail(set, 404, "Run not found"),
    {
      params: runParams,
      detail: {
        summary: "Read a run of the review agent",
        description:
          "One run with the system prompt it used and every user it asked about: the decision, the reason, how long the model took and any error. Linked users are judged together in one request, so users with the same ask were in the same request, and group is how many accounts are linked in total. Tokens are counted for the whole run. Logs are kept for 30 days.",
      },
    },
  )
  .get(
    "/keys/:siteKey/review/agent/runs/:run/users/:account",
    async ({ params, set }) =>
      (await getReviewRunUser(
        await scopeOf(params.siteKey),
        params.run,
        params.account,
      )) ?? fail(set, 404, "This user isn't in the run's log"),
    {
      params: t.Object({
        ...runParams.properties,
        account: t.String({ maxLength: 16 }),
      }),
      detail: {
        summary: "Read what the review agent said about a user",
        description:
          "Everything about one user in a run. facts is what Cap sent to the model, and tries has each answer as the model wrote it, with its tokens and its thinking when the model shares it. Linked users share one request, so both can cover up to 20 accounts, labelled A1, A2 and so on. facts and tries are missing once a user from the same request was erased.",
      },
    },
  )
  .post(
    "/keys/:siteKey/review/agent/worker",
    async ({ params, actor, set }) => {
      if (actor?.type !== "dashboard")
        return fail(set, 403, "Connect a computer from the dashboard");
      return {
        success: true,
        token: await connectWorker(await scopeOf(params.siteKey)),
      };
    },
    {
      params,
      detail: {
        summary: "Connect a computer to the review agent",
        description:
          "Returns a token for review-worker.mjs, which runs the review agent through Claude Code or Codex on that computer. The token is shown once and replaces the earlier one. It can only read and answer review jobs of this project.",
      },
    },
  )
  .delete(
    "/keys/:siteKey/review/agent/worker",
    async ({ params }) => {
      await disconnectWorker(await scopeOf(params.siteKey));
      return { success: true };
    },
    {
      params,
      detail: {
        summary: "Disconnect the review agent's computer",
        description: "Ends the token, so the computer gets no more jobs.",
      },
    },
  );

const version = t.Optional(t.String({ maxLength: 60 }));
const count = t.Optional(t.Number({ minimum: 0 }));
const short = t.Optional(t.Union([t.String({ maxLength: 200 }), t.Null()]));

export const reviewWorkerRoutes = new Elysia({
  prefix: "/review-worker",
  detail: { hide: true },
})
  .use(valkeyRateLimit({ max: 300, duration: 60_000 }))
  .resolve(async ({ headers }) => ({
    project: await workerProject(
      /^Bearer (\S+)$/.exec(headers.authorization ?? "")?.[1],
    ),
  }))
  .onBeforeHandle(({ project, set }) => {
    if (!project) return fail(set, 401, "Unauthorized");
  })
  .post(
    "/next",
    async ({ project, body: { take, ...worker }, request }) => ({
      job: await nextJob(project, worker, take, request.signal),
    }),
    {
      body: t.Object({
        host: t.String({ maxLength: 80 }),
        clis: t.Object({ claude: version, codex: version }),
        take: t.Boolean(),
      }),
    },
  )
  .post(
    "/answer",
    async ({ project, body: { id, ...result }, set }) =>
      (await answerJob(project, id, result))
        ? { success: true }
        : fail(set, 410, "Nobody waits for this answer anymore"),
    {
      body: t.Object({
        id: t.String({ pattern: "^[0-9a-f]{24}$" }),
        ms: count,
        error: t.Optional(t.String({ maxLength: 300 })),
        text: t.Optional(t.String({ maxLength: TEXT_MAX })),
        thinking: t.Optional(t.String({ maxLength: THINKING_MAX })),
        model: short,
        stop: short,
        input: count,
        cached: count,
        output: count,
      }),
    },
  );
