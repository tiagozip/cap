import { hidesPersonal } from "./access.js";

const HIDDEN = "[hidden]";
const IPV4 =
  /(?<![\w.])(?<![A-Za-z]\/)(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}(?:\/\d{1,2})?(?![\w.]*\d)/g;
const IPV6 =
  /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6}))(?:\/\d{1,3})?(?![\w:])/gi;
const EMAIL = /[^\s"'<>(),;:]+@[^\s"'<>(),;:]+\.[^\s"'<>(),;:]+/g;
const FIELDS = new Set([
  "ip",
  "ips",
  "email",
  "emails",
  "phone",
  "phones",
  "account_label",
  "username",
  "usernames",
  "avatar",
]);
const ACCOUNT = /^[0-9a-f]{16}$/;
const PLACES = new Set(["lat", "lon"]);
const PEOPLE =
  /^(accounts?|users?|profile|person|identity|identities|members|people|nodes)$/;
const PEOPLE_FIELDS = new Set(["name", "label", "note", "title"]);
const OF_PERSON = ["account", "email", "username"];

const clean = (text) =>
  text.replace(EMAIL, HIDDEN).replace(IPV6, HIDDEN).replace(IPV4, HIDDEN);

const hide = (value) => {
  if (typeof value === "string") return value ? HIDDEN : value;
  if (Array.isArray(value)) return value.map(hide);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [clean(k), hide(v)]),
    );
  return value;
};

export function withoutPersonal(value, inPerson = false) {
  if (typeof value === "string") return clean(value);
  if (Array.isArray(value))
    return value.map((item) => withoutPersonal(item, inPerson));
  if (!value || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  const personal =
    inPerson ||
    OF_PERSON.some((k) => value[k] != null) ||
    (value.kind != null && value.value != null);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (PLACES.has(key)) return [key, null];
      if (ACCOUNT.test(key) && typeof item === "string") return [key, HIDDEN];
      if (FIELDS.has(key) && typeof item !== "boolean")
        return [key, hide(item)];
      if (personal && PEOPLE_FIELDS.has(key)) return [key, hide(item)];
      return [clean(key), withoutPersonal(item, inPerson || PEOPLE.test(key))];
    }),
  );
}

const ASKS = new Set([
  "ip",
  "email",
  "phone",
  "username",
  "account_label",
  "label",
  "q",
  "search",
]);
const NAMES_A_FIELD = new Set(["field", "f", "dim", "column"]);
const PERSONAL_FIELD =
  /^-?(ip|cidr|network|email|phone|username|label|account_label)(?![A-Za-z0-9])/;

const parsed = (text) => {
  if (!/^\s*[[{]/.test(text)) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export function asksForPersonal(value, key) {
  if (typeof value === "string") {
    const inside = parsed(value);
    if (inside) return asksForPersonal(inside);
    if (key && ASKS.has(key) && value.trim()) return true;
    if (key && NAMES_A_FIELD.has(key) && PERSONAL_FIELD.test(value))
      return true;
    return clean(value) !== value;
  }
  if (Array.isArray(value))
    return value.some((item) => asksForPersonal(item, key));
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(
    ([name, item]) =>
      (ASKS.has(name) && item != null && item !== "") ||
      asksForPersonal(item, name),
  );
}

const holdsHidden = (value) =>
  typeof value === "string"
    ? value.includes(HIDDEN)
    : !!value &&
      typeof value === "object" &&
      Object.entries(value).some(([k, v]) => holdsHidden(k) || holdsHidden(v));

export function personalGuard(ctx, reads) {
  if (!ctx.access || !hidesPersonal(ctx)) return;
  const savesFilters = ctx.route?.endsWith("/explore/views");
  if (!reads && !(savesFilters && asksForPersonal(ctx.body))) {
    if (!holdsHidden(ctx.body)) return;
    ctx.set.status = 403;
    return {
      success: false,
      error:
        "This holds emails or IPs that are hidden from you, so you can't change it.",
      code: "NO_ACCESS",
    };
  }
  if (![ctx.query, ctx.params, ctx.body].some((v) => asksForPersonal(v)))
    return;
  ctx.set.status = 403;
  return {
    success: false,
    error:
      "You can't search or filter by visitors' names, emails or IPs, because they're hidden from you.",
    code: "NO_ACCESS",
  };
}

const OWN =
  /^\/server\/(me|people|settings|oauth|docs|api-docs|about|logout)(\/|$)/;

export function hidePersonal(ctx) {
  const { responseValue, route } = ctx;
  if (!hidesPersonal(ctx) || OWN.test(route ?? "")) return;
  if (responseValue === undefined || responseValue === null) return;
  if (
    responseValue instanceof Response ||
    responseValue instanceof ReadableStream ||
    typeof responseValue?.next === "function"
  ) {
    ctx.set.status = 403;
    return { success: false, error: "You can't export visitors' data." };
  }
  return withoutPersonal(responseValue);
}
