const BRANDS = [
  ["claude", "claude"],
  ["codex", "codex"],
  ["chatgpt", "openai"],
  ["openai", "openai"],
  ["cursor", "cursor"],
  ["gemini", "gemini"],
  ["antigravity", "antigravity"],
  ["kimi", "kimi"],
  ["grok", "grok"],
  ["perplexity", "perplexity"],
  ["manus", "manus"],
  ["v0", "vercel"],
];

const HOSTS = {
  claude: ["claude.ai", "claude.com", "anthropic.com"],
  codex: ["openai.com", "chatgpt.com"],
  openai: ["openai.com", "chatgpt.com"],
  cursor: ["cursor.com", "cursor.sh"],
  gemini: ["google.com"],
  antigravity: ["google.com"],
  kimi: ["kimi.com", "moonshot.cn"],
  grok: ["x.ai", "grok.com"],
  perplexity: ["perplexity.ai"],
  manus: ["manus.im"],
  vercel: ["v0.dev", "v0.app", "vercel.com"],
};

export const knownAgent = (name, host, local) => {
  const id = agentIconId(name);
  const bare = String(host ?? "").replace(/:\d+$/, "");
  return local || HOSTS[id]?.some((h) => bare === h || bare.endsWith(`.${h}`))
    ? id
    : "unknown";
};

export const agentIconId = (name = "") => {
  const n = name.toLowerCase();
  return BRANDS.find(([k]) => n.includes(k))?.[1] ?? "unknown";
};
