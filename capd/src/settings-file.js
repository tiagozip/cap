import { readFileSync } from "node:fs";
import { getSchemaValidator } from "elysia";
import { db } from "#db";
import { loadAssetSettings, saveAssetSettings } from "./assets.js";
import { updateSettings } from "./events/index.js";
import { isFlag } from "./flags.js";
import {
  proxyAuthSettings,
  saveProxyAuth,
  validProxyHeader,
} from "./proxy-auth.js";
import { saveServerSettings } from "./server-settings.js";
import {
  loadLoginBackground,
  saveLoginBackground,
  setCorsDefault,
  setFiltering,
  setHeaders,
  setRatelimit,
} from "./settings-cache.js";
import { settingsSchemas } from "./settings-schemas.js";
import { setUpdateCheck } from "./update-check.js";

const stored = async (key, fallback) => {
  const raw = await db.get(key);
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};

const saveCached = (key, set, defaults) => async (patch) => {
  const next = { ...(await stored(key, defaults)), ...patch };
  await db.set(key, JSON.stringify(next));
  set(next);
};

const appliers = {
  ratelimit: saveCached("settings:ratelimit", setRatelimit, {
    max: 30,
    duration: 5000,
  }),
  cors: async ({ origins }) => {
    const next = { origins: origins?.length ? origins : null };
    await db.set("settings:cors", JSON.stringify(next));
    setCorsDefault(next);
  },
  filtering: saveCached("settings:filtering", setFiltering, {
    blockNonBrowserUA: false,
    requiredHeaders: [],
  }),
  headers: saveCached("settings:headers", setHeaders, {
    ipHeader: "",
    countryHeader: "",
    asnHeader: "",
  }),
  analytics: updateSettings,
  assets: async (patch) => {
    await loadAssetSettings();
    const r = await saveAssetSettings(patch);
    if (r.error) throw new Error(`assets: ${r.error}`);
  },
  updateCheck: (patch) => setUpdateCheck(patch),
  server: saveServerSettings,
  proxyAuth: async (patch) => {
    const { mode, header, secretHash } = await proxyAuthSettings();
    const next = { mode, header, ...patch };
    if (!validProxyHeader(next.header))
      throw new Error(
        `proxyAuth: ${next.header} is a standard header, so use one such as X-Cap-Proxy-Secret`,
      );
    if (next.emailHeader && !validProxyHeader(next.emailHeader))
      throw new Error(
        `proxyAuth: ${next.emailHeader} is a standard header, so use one such as Remote-Email`,
      );
    if (next.mode !== "off" && !secretHash) {
      console.warn(
        "[cap] The settings file turns proxy sign-in on, but this server has no proxy secret yet, so it stays off. Generate one under Instance settings > Users and sign-in.",
      );
      next.mode = "off";
    }
    await saveProxyAuth(next);
  },
  loginBackground: async ({ mode, color, flag }) => {
    const current = await loadLoginBackground();
    const next = {
      ...current,
      mode: mode ?? current.mode,
      color: color?.toLowerCase() || current.color,
      flag: flag || current.flag,
    };
    if (next.mode === "color" && !next.color)
      throw new Error("loginBackground: color needs a value such as #1d3b5a");
    if (flag && !isFlag(flag))
      throw new Error(`loginBackground: Cap has no pride flag called ${flag}`);
    if (next.mode === "flag" && !next.flag)
      throw new Error("loginBackground: flag needs a value such as rainbow");
    await saveLoginBackground(next);
  },
};

export function readSettingsFile(path) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    throw new Error(
      `CAP_SETTINGS_FILE points at ${path}, which Cap can't read as JSON: ${e.message}`,
    );
  }
  if (parsed?.cap !== "settings" || typeof parsed.settings !== "object")
    throw new Error(
      `${path} isn't a Cap settings file. Export one from Instance settings > Updates and backup to see the format.`,
    );
  const problems = [];
  for (const [group, value] of Object.entries(parsed.settings)) {
    const schema = settingsSchemas[group];
    if (!schema) {
      problems.push(`unknown section "${group}"`);
      continue;
    }
    const check = getSchemaValidator(schema);
    if (!check.Check(value))
      for (const err of check.Errors(value))
        problems.push(
          `${group}${err.path.replaceAll("/", ".")}: ${err.message}`,
        );
  }
  if (problems.length)
    throw new Error(
      `${path} has invalid settings:\n  ${problems.join("\n  ")}`,
    );
  return parsed.settings;
}

export async function applySettingsFile(path = process.env.CAP_SETTINGS_FILE) {
  if (!path) return [];
  const settings = readSettingsFile(path);
  for (const [group, value] of Object.entries(settings))
    await appliers[group](value);
  const groups = Object.keys(settings);
  console.log(
    `[cap] Applied ${path} (${groups.join(", ") || "no sections"}). Changes made in the dashboard to these settings go back to the file's values on restart.`,
  );
  return groups;
}
