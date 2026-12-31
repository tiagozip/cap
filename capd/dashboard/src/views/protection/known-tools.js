const CHROME = "https://chromewebstore.google.com/detail/";
const FIREFOX = "https://addons.mozilla.org/firefox/addon/";
const GITHUB = "https://github.com/";

const TOOLS = {
  Puppeteer: [
    "Google",
    "A library that controls Chrome and Firefox from JavaScript.",
    "https://pptr.dev",
  ],
  Selenium: [
    "Selenium project",
    "Controls every major browser from code, mostly for testing websites.",
    "https://www.selenium.dev",
  ],
  Camoufox: [
    "daijro",
    "A version of Firefox made to hide automation. It's now called Camoucat.",
    "https://camoubrowser.com",
  ],
  "Stealth plugins": [
    "",
    "Add-ons for Puppeteer and Playwright that remove signs of automation.",
    `${GITHUB}berstend/puppeteer-extra/tree/master/packages/puppeteer-extra-plugin-stealth`,
  ],
  GeoSpoof: [
    "GeoSpoof",
    "Fakes the location and timezone, and can match them to a VPN.",
    `${CHROME}geospoof/dgdbdodafgaeifgajaajohkjjgobcgje`,
  ],
  "Spoof Timezone": [
    "Joue",
    "Changes the timezone to a random one or one you pick.",
    `${CHROME}spoof-timezone/kcabmhnajflfolhelachlflngdbfhboe`,
  ],
  "Location Guard": [
    "Kostas Chatzikokolakis and Marco Stronati",
    "Gives websites a location that's a bit off from the real one.",
    `${FIREFOX}location-guard/`,
  ],
  "User-Agent Switcher": [
    "Ray",
    "Makes the browser say it's a different browser or system.",
    `${CHROME}user-agent-switcher-and-m/bhchdcejhohfmigjafbampogmaanbfkg`,
  ],
  "Random User-Agent": [
    "Paramtamtam",
    "Changes the browser's name and version to a random one every so often.",
    `${CHROME}random-user-agent-switche/einpaelgookohagofgnnkcfjbkkgepnp`,
  ],
  CanvasBlocker: [
    "kkapsner",
    "Changes canvas images and other values that websites use to recognize somebody.",
    `${FIREFOX}canvasblocker/`,
  ],
  "Canvas Fingerprint Defender": [
    "Yubi",
    "Adds noise to canvas images, and new noise when a page reloads.",
    `${CHROME}canvas-fingerprint-defend/lanfdkkpgfjfdikkncbnojekcppdebfp`,
  ],
  "AudioContext Fingerprint Defender": [
    "Yubi",
    "Adds noise to the sound samples that websites read back.",
    `${CHROME}audiocontext-fingerprint/pcbjiidheaempljdefbdplebgdgpjcbe`,
  ],
  "Font Fingerprint Defender": [
    "Keller",
    "Changes the text sizes that websites measure to guess which fonts are installed.",
    `${CHROME}font-fingerprint-defender/fhkphphbadjkepgfljndicmgdlndmoke`,
  ],
  "WebGL Fingerprint Defender": [
    "Keller",
    "Gives websites random details about the graphics card.",
    `${CHROME}webgl-fingerprint-defende/olnbjpaejebpnokblkepbphhembdicik`,
  ],
  "Tor Browser": [
    "Tor Project",
    "A version of Firefox that sends traffic through the Tor network.",
    "https://www.torproject.org",
  ],
  Brave: [
    "Brave Software",
    "A Chromium browser that blocks ads and trackers.",
    "https://brave.com",
  ],
  LibreWolf: [
    "LibreWolf project",
    "A version of Firefox with stricter privacy settings.",
    "https://librewolf.net",
  ],
  DuckDuckGo: [
    "DuckDuckGo",
    "A browser that blocks trackers and hides details about the device.",
    "https://duckduckgo.com/app",
  ],
  "Proton VPN": [
    "Proton",
    "Sends traffic through a server in another place.",
    "https://protonvpn.com",
  ],
  NordVPN: [
    "Nord Security",
    "Sends traffic through a server in another place.",
    "https://nordvpn.com",
  ],
};

const AGENTS = {
  "claude-in-chrome": [
    "Anthropic",
    "An extension that lets Claude click, type and fill in forms in your own browser.",
    "https://claude.com/claude-in-chrome",
  ],
  "claude-agent": [
    "Anthropic",
    "Claude using a browser that runs on Anthropic's servers.",
    "https://claude.ai",
  ],
  "claude-desktop": [
    "Anthropic",
    "The browser inside the Claude desktop app.",
    "https://claude.com/download",
  ],
  "chatgpt-agent": [
    "OpenAI",
    "ChatGPT using a browser that runs on OpenAI's servers.",
    "https://chatgpt.com",
  ],
  codex: [
    "OpenAI",
    "OpenAI's coding agent, using a browser.",
    "https://openai.com/codex/",
  ],
  zcode: ["Z.ai", "Z.ai's coding app, using its own browser.", "https://z.ai"],
  "chrome-mcp": [
    "hangwin",
    "An open source extension that lets AI assistants control your Chrome.",
    `${GITHUB}hangwin/mcp-chrome`,
  ],
  "chatgpt-user": [
    "OpenAI",
    "ChatGPT opening a page because somebody asked about it.",
    "https://chatgpt.com",
  ],
  "google-agent": ["Google", "Google's AI agents browsing for a person."],
  "google-antigravity": [
    "Google",
    "Google's app for building with AI agents, using a browser.",
    "https://antigravity.google",
  ],
  "perplexity-comet": [
    "Perplexity",
    "A browser with an assistant that can do tasks on websites.",
    "https://www.perplexity.ai/comet",
  ],
  "grok-bot": ["", "Grok browsing for a person.", "https://grok.com"],
  "gemini-in-chrome": [
    "Google",
    "The Gemini assistant built into Chrome.",
    "https://gemini.google/overview/gemini-in-chrome/",
  ],
  "brave-leo": [
    "Brave Software",
    "The assistant built into Brave.",
    "https://brave.com/leo/",
  ],
  cursor: [
    "Cursor",
    "A code editor with AI agents that can use a browser.",
    "https://cursor.com",
  ],
  manus: [
    "Manus",
    "An agent that does whole tasks by itself, websites included.",
    "https://manus.im",
  ],
  "nova-act": [
    "Amazon",
    "Amazon's model for building agents that use a browser.",
    "https://nova.amazon.com/act",
  ],
  monica: [
    "Monica",
    "An assistant for chatting, writing and research that runs as an extension.",
    "https://monica.im",
  ],
  sider: [
    "Sider",
    "An AI assistant in the browser's sidebar.",
    "https://sider.ai",
  ],
  harpa: [
    "HARPA AI",
    "An extension that chats about pages and automates work on them.",
    "https://harpa.ai",
  ],
  maxai: [
    "MaxAI",
    "An extension that helps with reading, writing and searching.",
    "https://www.maxai.co",
  ],
  rtrvr: [
    "Retriever AI",
    "An agent that works on the websites you're signed in to.",
    "https://www.rtrvr.ai",
  ],
  kimi: [
    "Moonshot AI",
    "An extension that lets AI agents open pages, click and fill in forms.",
    "https://www.kimi.com/products/kimi-browser-extension",
  ],
  "do-browser": [
    "Do Browser",
    "An agent that controls Chrome from written instructions.",
    "https://www.dobrowser.io",
  ],
  nanobrowser: [
    "Nanobrowser",
    "An open source agent that works in your own browser.",
    "https://nanobrowser.ai",
  ],
  dassi: [
    "dassi",
    "Does repetitive work on the websites you're signed in to.",
    "https://dassi.ai",
  ],
  browserbase: [
    "Browserbase",
    "Cloud browsers for AI agents.",
    "https://www.browserbase.com",
  ],
  hyperbrowser: [
    "Hyperbrowser",
    "Cloud browsers for AI agents.",
    "https://www.hyperbrowser.ai",
  ],
  hyperagent: [
    "Hyperbrowser",
    "An open source library for automating a browser with AI.",
    `${GITHUB}hyperbrowserai/HyperAgent`,
  ],
  kernel: [
    "Kernel",
    "Cloud browsers for AI agents and automation.",
    "https://www.kernel.sh",
  ],
  "anchor-browser": [
    "Anchor",
    "Cloud browsers for AI agents, made to avoid bot detection.",
    "https://anchorbrowser.io",
  ],
  "cloudflare-browser-run": [
    "Cloudflare",
    "Headless browsers that run on Cloudflare Workers.",
    "https://developers.cloudflare.com/browser-run/",
  ],
  "aws-agentcore": [
    "Amazon Web Services",
    "Cloud browsers for agents built on Amazon Bedrock.",
    "https://aws.amazon.com/bedrock/agentcore/",
  ],
  "agi-agent": [
    "AGI, Inc.",
    "An agent that uses apps and websites for a person.",
    "https://theagi.company",
  ],
  twin: [
    "Twin",
    "A personal assistant that does everyday tasks.",
    "https://twin.so",
  ],
  "agent-browser": [
    "Vercel",
    "A command line tool that lets AI agents use a browser.",
    `${GITHUB}vercel-labs/agent-browser`,
  ],
  agentql: [
    "AgentQL",
    "Finds and reads parts of a page from written questions.",
    "https://www.agentql.com",
  ],
  magnitude: ["Magnitude", "A framework for agents that use a browser."],
  lavague: [
    "LaVague",
    "An open source framework for building web agents.",
    `${GITHUB}lavague-ai/LaVague`,
  ],
  genspark: [
    "Genspark",
    "A browser with a built-in AI agent.",
    "https://www.genspark.ai",
  ],
  fellou: ["Fellou", "A browser with an AI agent that does tasks by itself."],
  sigma: [
    "Sigma",
    "A browser with a built-in AI agent.",
    "https://www.sigmabrowser.com",
  ],
  "browser-use": [
    "Browser Use",
    "A framework that lets AI models use a browser.",
    "https://browser-use.com",
  ],
  stagehand: [
    "Browserbase",
    "A library for building agents that use a browser.",
    "https://www.stagehand.dev",
  ],
  skyvern: [
    "Skyvern",
    "Fills in forms, signs in and collects data on websites with AI.",
    "https://www.skyvern.com",
  ],
  browserflow: [
    "Browserflow",
    "An extension for scraping and automating websites.",
    "https://browserflow.app",
  ],
  thunderbit: [
    "Thunderbit",
    "An extension that turns websites into spreadsheets.",
    "https://thunderbit.com",
  ],
  "2captcha-solver": [
    "2Captcha",
    "An extension that sends captchas to a paid solving service.",
    "https://2captcha.com",
  ],
  "claude-user": [
    "Anthropic",
    "Claude opening a page because somebody asked about it.",
    "https://claude.ai",
  ],
  "claude-code": [
    "Anthropic",
    "Anthropic's coding agent, opening a page.",
    "https://claude.com/product/claude-code",
  ],
  "perplexity-user": [
    "Perplexity",
    "Perplexity opening a page because somebody asked about it.",
    "https://www.perplexity.ai",
  ],
  "mistral-user": [
    "Mistral",
    "Mistral's assistant opening a page because somebody asked about it.",
    "https://mistral.ai",
  ],
  "meta-externalfetcher": [
    "Meta",
    "Meta's AI products opening a page because somebody asked about it.",
    "https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers",
  ],
  harkbot: ["Hark", "Hark's assistant opening pages.", "https://hark.com"],
  "cdp-automation": [
    "",
    "Clicks the way Playwright's and Puppeteer's click() does, with no mouse travel and no time between press and release.",
    "https://playwright.dev",
  ],
};

const STORES = {
  "chromewebstore.google.com": "Open in Chrome Web Store",
  "addons.mozilla.org": "Open in Firefox Add-ons",
  "github.com": "Open on GitHub",
};

const entry = (found) => {
  if (!found) return null;
  const [maker, about, url] = found;
  const host = url && new URL(url).host.replace(/^www\./, "");
  return { maker, about, url, link: url && (STORES[host] ?? `Open ${host}`) };
};

export const toolInfo = (name) => entry(TOOLS[name]);
export const agentInfo = (id) => entry(AGENTS[id]);
