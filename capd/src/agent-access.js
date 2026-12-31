export const agentId = (actor) => {
  if (actor?.type === "api" && actor.id) return `api:${actor.id}`;
  if (actor?.type === "mcp" && actor.grant) return `mcp:${actor.grant}`;
  return null;
};

export function agentAllowed(actor, scope, ids, write = false) {
  if (
    !ids ||
    !scope ||
    scope.siteKeys ||
    scope.keyAccess ||
    scope.projects ||
    (write && scope.readonly)
  )
    return false;
  const id = agentId(actor);
  return !!id && ids.split(",").some((entry) => entry.trim() === id);
}

export const adminOperation = (path) =>
  /^\/server\/(logout|people|settings\/(sign-in|email)|oauth\/grants)(\/|$)/.test(
    path,
  );
