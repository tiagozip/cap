export const setupPrompt = ({ siteKey, origin, endpoint, secret }) => ({
  lead: "Read https://trycap.dev/prompt.md and follow it to add Cap to this project without asking me anything.",
  task: "This Cap server and key already exist, so skip those steps and use the details below. Pick the forms to protect, keep the secret out of git and client code, then show me a passing siteverify response.",
  details: [
    ["Cap server", origin],
    ["Widget endpoint", endpoint],
    ["Verify URL", `${endpoint}siteverify`],
    ["Site key", siteKey],
    ["Secret key", secret],
  ],
});

export const mcpSetupPrompt = ({ siteKey, mcpUrl }) => ({
  lead: `Read https://trycap.dev/guide/capd/options.md#mcp-server and add my capd MCP server at ${mcpUrl} to this coding client.`,
  task: `It signs in with OAuth, so send me the approval link. Then list my site keys and tell me how many tokens ${siteKey} verified this week.`,
  details: [],
});

export const promptText = ({ lead, details, task }) =>
  [lead, task, details.map(([k, v]) => `- ${k}: ${v}`).join("\n")]
    .filter(Boolean)
    .join("\n\n");
