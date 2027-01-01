import { app } from "../../lib/state.svelte.js";

export const keyName = (siteKey) =>
  app.keys.find((k) => k.siteKey === siteKey)?.name ?? siteKey;

const projectName = (id) => app.projects.find((p) => p.id === id)?.name ?? id;

export const reachNames = ({ projects, siteKeys }) =>
  projects?.map(projectName) ?? siteKeys?.map(keyName) ?? [];

export const reach = (grant) => {
  const names = reachNames(grant);
  if (names.length === 1) return names[0];
  if (grant.projects) return `${names.length} projects`;
  return grant.siteKeys ? `${names.length} site keys` : "All projects";
};
