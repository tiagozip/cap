import { pawName } from "./pawname.js";
import { partsOf } from "./split-signals.js";

export const BOT_MARKS = [
  "webdriver_true",
  "webdriver_stripped",
  "headless_token",
  "chrome_object_missing",
  "cdp_console_trap",
  "automation_globals",
  "html_automation_attr",
  "signals_bot",
  "juggler_package",
  "document_intercepted",
  "devtools_globals",
  "injected_globals",
  "stealth_patches",
  "stealth_descriptors",
  "native_tamper",
  "navigator_order",
  "attach_shadow_patched",
  "viewport_override",
  "geometry_quantized",
  "gecko_contradiction",
];

const TELLING = new Set([
  "webdriver_true",
  "webdriver_stripped",
  "headless_token",
  "chrome_object_missing",
  "automation_globals",
  "html_automation_attr",
  "signals_bot",
  "juggler_package",
  "document_intercepted",
  "stealth_patches",
  "stealth_descriptors",
  "geometry_quantized",
]);

const SOFT = new Set(["stealth_descriptors", "geometry_quantized"]);
export const MIN_SOFT_SOLVES = 10;

const LIMIT = 2 ** BOT_MARKS.length;

export const tellingMask = BOT_MARKS.reduce(
  (mask, mark, i) => (TELLING.has(mark) ? mask | (1 << i) : mask),
  0,
);

export const botMask = (id) => {
  if (!/^[0-9a-f]{1,5}$/.test(id ?? "")) return 0;
  const mask = Number.parseInt(id, 16);
  return mask < LIMIT && mask & tellingMask ? mask : 0;
};

export const botId = (flags) => {
  const mask = BOT_MARKS.reduce(
    (sum, mark, i) =>
      partsOf(mark).some((id) => flags?.includes(id)) ? sum | (1 << i) : sum,
    0,
  );
  return mask & tellingMask ? mask.toString(16) : null;
};

export const isSoftBot = (id) => {
  const telling = botMarks(id).filter((mark) => TELLING.has(mark));
  return telling.length === 1 && SOFT.has(telling[0]);
};

export const namedBotId = (flags, outcome) => {
  const id = botId(flags);
  return id && (outcome === "block" || !isSoftBot(id)) ? id : null;
};

export const botMarks = (id) => {
  const mask = botMask(id);
  return BOT_MARKS.filter((_, i) => mask & (1 << i));
};

export const botName = (id) => {
  let x = Math.imul(botMask(id) + 1, 0x9e3779b1);
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return pawName(((x ^ (x >>> 16)) >>> 0).toString(16).padStart(8, "0"));
};

const catches = (rule, marks) => {
  const hits = (c) => {
    if (c.field !== "flag" || c.op !== "has") return false;
    const value = String(c.value);
    return value.endsWith("*")
      ? marks.some((mark) => mark.startsWith(value.slice(0, -1)))
      : marks.includes(value);
  };
  if (!rule.conditions?.length) return false;
  return rule.match === "any"
    ? rule.conditions.some(hits)
    : rule.conditions.every(hits);
};

export const blockedBy = (rules, marks) => {
  const live = rules.filter(
    (r) =>
      r.enabled !== false &&
      !r.unless?.some((exception) => catches(exception, marks)),
  );
  const at = live.findIndex(
    (r) => ["allow", "block"].includes(r.action) && catches(r, marks),
  );
  if (live[at]?.action !== "block") return null;
  const { id, name, expires } = live[at];
  const allow = live.slice(0, at).find((r) => r.action === "allow");
  return { id, name, unless: allow?.name ?? null, ...(expires && { expires }) };
};

export async function blockedSince(revisions, blocks) {
  const out = new Map(blocks.map(({ id }) => [id, null]));
  const open = new Map(
    blocks.map(({ id, rule, marks }) => [id, { rule, marks, since: null }]),
  );
  let oldest = null;
  for await (const revision of revisions) {
    if (revision.truncated) return out;
    oldest = revision;
    for (const [id, block] of open) {
      if (blockedBy(revision.rules ?? [], block.marks)?.id === block.rule) {
        block.since = revision.by ? revision.at : null;
        continue;
      }
      out.set(id, block.since);
      open.delete(id);
    }
    if (!open.size) return out;
  }
  if (oldest?.n === 1) for (const [id, { since }] of open) out.set(id, since);
  return out;
}

const DAY = 86_400_000;
const COMPARE_DAYS = 30;
const RUN_UP = 14 * DAY;
const RETURNS_WITHIN = 30 * DAY;
const MIN_ATTEMPTS = 3;
const MIN_SHARED = 3;

export const blockWindow = (since, floor, now) => {
  if (since == null || since < floor)
    return { from: floor, since: null, days: 0 };
  const room = Math.min(now - since, since - floor);
  return {
    from: since,
    since,
    days: Math.max(0, Math.min(COMPARE_DAYS, Math.floor(room / DAY))),
  };
};

const bits = (mask) => mask.toString(2).replaceAll("0", "").length;

export const sharedMarks = (a, b) => {
  const one = botMask(a);
  const two = botMask(b);
  if (one === two || !(one & two & tellingMask)) return 0;
  const shared = bits(one & two);
  return shared >= MIN_SHARED && shared * 3 >= bits(one | two) * 2 ? shared : 0;
};

export const disguisesOf = (id, since, floor, seen) =>
  since == null || since - floor < RUN_UP
    ? []
    : seen
        .filter(
          (bot) =>
            bot.first > since &&
            bot.first - since <= RETURNS_WITHIN &&
            bot.n >= MIN_ATTEMPTS &&
            sharedMarks(id, bot.id),
        )
        .map((bot) => ({ ...bot, shared: sharedMarks(id, bot.id) }))
        .sort((a, b) => b.shared - a.shared || b.n - a.n);
