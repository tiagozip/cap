import { Elysia, t } from "elysia";
import {
  countAccounts,
  createEmptyProject,
  createProject,
  describeProject,
  discard,
  dropEmptyProject,
  isEmptyProject,
  listProjects,
  moveKey,
  projectExists,
  removeKey,
  renameProject,
  setProjectAccount,
} from "./account/projects.js";
import { authBeforeHandle } from "./auth.js";
import { scopeGuard } from "./guards.js";
import valkeyRateLimit from "./ratelimit.js";
import { accountSchema, deleteKey } from "./server.js";

const answer = (set, res) => {
  if (!res.error) return { success: true, ...res };
  set.status = res.status;
  return { success: false, error: res.error };
};

const pidParams = t.Object({ pid: t.String({ maxLength: 64 }) });

export const projectRoutes = new Elysia({
  prefix: "/server",
  detail: { security: [{ apiKey: [] }], tags: ["Projects"] },
})
  .use(valkeyRateLimit({ max: 60, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .get(
    "/projects",
    async ({ scope }) => listProjects(scope?.siteKeys, scope?.projectAccess),
    {
      detail: {
        summary: "List projects",
        description:
          "Every project with its keys. Keys in a project share one set of accounts. A key that isn't in a named project is its own project, named after the key.",
      },
    },
  )
  .post(
    "/projects",
    async ({ body, set }) =>
      answer(
        set,
        body.siteKey
          ? await createProject(body.siteKey, body.name)
          : await createEmptyProject(body.name),
      ),
    {
      body: t.Object({
        name: t.String({ minLength: 1, maxLength: 80 }),
        siteKey: t.Optional(t.String({ maxLength: 64 })),
      }),
      detail: {
        summary: "Create a project",
        description:
          "Without a siteKey, creates an empty project, and its first key from POST /keys with project becomes its ID. With a siteKey, turns that key into a named project that keeps its accounts.",
      },
    },
  )
  .get(
    "/projects/:pid",
    async ({ params, set }) => {
      if (await isEmptyProject(params.pid))
        return answer(set, {
          project: await describeProject(params.pid),
          accounts: 0,
        });
      if (!(await projectExists(params.pid)))
        return answer(set, { status: 404, error: "Project not found" });
      const [project, accounts] = await Promise.all([
        describeProject(params.pid),
        countAccounts(params.pid),
      ]);
      return answer(set, { project, accounts });
    },
    {
      params: pidParams,
      detail: {
        summary: "Get a project",
        description: "A project's keys and how many accounts it holds.",
      },
    },
  )
  .delete(
    "/projects/:pid",
    async ({ params, set }) => {
      if (await isEmptyProject(params.pid)) {
        const project = await describeProject(params.pid);
        await dropEmptyProject(params.pid);
        return answer(set, { project, accounts: 0 });
      }
      if (!(await projectExists(params.pid)))
        return answer(set, { status: 404, error: "Project not found" });
      const project = await describeProject(params.pid);
      const accounts = await countAccounts(params.pid);
      await discard(params.pid);
      for (const { siteKey } of project.keys.toReversed()) {
        const refused = await deleteKey(siteKey);
        if (refused) return answer(set, refused);
      }
      return answer(set, { project, accounts });
    },
    {
      params: pidParams,
      detail: {
        summary: "Delete a project",
        description:
          "Deletes every key in the project with its stats, rules, lists, webhooks and share links, and all of the project's accounts. Sites using these keys stop working. This can't be undone.",
      },
    },
  )
  .patch(
    "/projects/:pid",
    async ({ params, body, set }) => {
      const empty = await isEmptyProject(params.pid);
      if (!empty && !(await projectExists(params.pid)))
        return answer(set, { status: 404, error: "Project not found" });
      if (empty && body.account)
        return answer(set, {
          status: 409,
          error:
            "Create a key in this project before changing its account settings",
        });
      if (body.name) await renameProject(params.pid, body.name);
      if (body.account) await setProjectAccount(params.pid, body.account);
      return answer(set, { project: await describeProject(params.pid) });
    },
    {
      params: pidParams,
      body: t.Object({
        name: t.Optional(t.String({ minLength: 1, maxLength: 80 })),
        account: t.Optional(accountSchema),
      }),
      detail: {
        summary: "Update a project",
        description:
          "Renames a project or changes its account settings, which apply to every key in it.",
      },
    },
  )
  .post(
    "/projects/:pid/keys",
    async ({ params, body, set }) =>
      answer(
        set,
        await moveKey(params.pid, body.siteKey, { discard: body.discard }),
      ),
    {
      params: pidParams,
      body: t.Object({
        siteKey: t.String({ maxLength: 64 }),
        discard: t.Optional(t.Boolean()),
      }),
      detail: {
        summary: "Move a key into a project",
        description:
          "The key starts sharing the project's accounts, account rules and lists. Its own account data is deleted, so a key that has any needs discard: true and gets a 409 without it. When the key leaves other keys behind, their project keeps its accounts.",
      },
    },
  )
  .delete(
    "/projects/:pid/keys/:sk",
    async ({ params, set }) =>
      answer(set, await removeKey(params.pid, params.sk)),
    {
      params: t.Object({
        pid: t.String({ maxLength: 64 }),
        sk: t.String({ maxLength: 64 }),
      }),
      detail: {
        summary: "Move a key out of a project",
        description:
          "The key gets a project of its own, with no accounts. The project it leaves keeps its accounts, account rules, lists and ID, even when the ID is this key's site key. A project's only key can't move out.",
      },
    },
  );
