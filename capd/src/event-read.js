import { readableKeys } from "./account/scope.js";
import { expandRange, parseFilters, resolveRange } from "./events/analytics.js";
import { getQueries, getStore } from "./events/index.js";
import { ExploreError } from "./events/queries.js";
import { checkBudget } from "./events/query-engine.js";
import { coversProject, usesList } from "./guards.js";
import { filterLists } from "./insight-routes.js";

const parseTree = (raw) => {
  try {
    const tree = JSON.parse(raw);
    if (tree && typeof tree === "object" && !Array.isArray(tree)) return tree;
  } catch {}
  throw new ExploreError("tree has to be a JSON filter tree");
};

export const readEvents = async (
  { params: { siteKey }, query, scope, set },
  run,
) => {
  const refuse = (status, error) => {
    set.status = status;
    return { success: false, error };
  };
  try {
    const tree = query.tree ? parseTree(query.tree) : null;
    if (
      scope?.siteKeys &&
      usesList(tree) &&
      !(await coversProject(scope, siteKey))
    )
      return refuse(
        403,
        "Forbidden. This API key is not scoped to every key in this project.",
      );
    const keys =
      query.keys === "all" ? await readableKeys(scope, siteKey) : siteKey;
    const opts = {
      ...(await expandRange(keys, query)),
      filters: parseFilters(query.f),
      q: query.q?.trim() || undefined,
    };
    if (tree) {
      if (!getQueries()?.explore)
        return refuse(409, "This server doesn't keep single events");
      opts.filters.push({ tree, lists: await filterLists(siteKey, tree) });
      const { from, to } = resolveRange(opts);
      await checkBudget(getStore(), { siteKey: keys, from, to });
    }
    return await run(keys, opts);
  } catch (e) {
    if (e instanceof ExploreError) return refuse(400, e.message);
    if (e?.status === 503) return refuse(503, e.message);
    throw e;
  }
};
