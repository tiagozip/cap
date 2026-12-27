const tokenize = (text, field) => {
  const split = (value) =>
    value
      .toLowerCase()
      .split(/[\n\r\p{Z}\p{P}\p{S}]+/u)
      .flatMap((word) =>
        /[\u0e00-\u0e7f\u3400-\u9fff]/.test(word) && typeof Intl.Segmenter === "function"
          ? [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(word)].map(({ segment }) => segment)
          : word,
      )
      .filter(Boolean);
  const joined = (text.toLowerCase().match(/[a-z0-9]+(?:[-_.][a-z0-9]+)+/g) ?? []).filter((word) => word.length < 48);
  const words = split(text);
  if (field) return [...words, ...joined];

  const skip = new Set(
    "a an and any are as at be but by can cap captcha capcha do does doesn doing for from get have how i if in into is it its just make me my not of on or our s set should so t that the their them then there this to use using want was way we what when where which who why will with without you your".split(
      " ",
    ),
  );
  const related = {
    "2fa": "totp factor",
    accessibility: "compliance",
    accessible: "compliance",
    ato: "takeover",
    auth: "authentication",
    backend: "server siteverify",
    ban: "block",
    broken: "error",
    cookie: "privacy",
    cors: "origin",
    csp: "content security policy",
    css: "styling",
    dark: "styling color",
    db: "database",
    deploy: "install",
    domain: "origin hostname",
    expiration: "expired valid",
    fail: "error",
    forgot: "rotation change",
    free: "cost",
    hipaa: "compliance",
    gdpr: "privacy compliance",
    googlebot: "bots crawler",
    healthcheck: "health",
    hidden: "invisible",
    i18n: "language",
    issue: "error",
    k8s: "kubernetes",
    hide: "invisible",
    laravel: "php",
    lost: "rotation change",
    mfa: "totp factor",
    password: "login",
    phone: "sms",
    popup: "floating",
    price: "cost free",
    problem: "error",
    redis: "valkey",
    robots: "crawler",
    scraper: "crawler",
    selfhost: "self hosting",
    setup: "install",
    stuck: "error",
    text: "labels",
    theme: "styling",
    tor: "ip",
    translation: "language",
    troubleshooting: "error",
    twilio: "sms",
    upgrade: "update",
    vpn: "ip",
  };
  const stem = (word) => {
    if (!/^[a-z]+$/.test(word)) return word;
    const root = word.replace(/(?:ications?|ations?|ating|ated|ates?|ions?|ying|ied|ies|ings?|ed|es|y|e|s)$/, "");
    return root.length > 3 ? root : word.length > 4 && !word.endsWith("ss") ? word.replace(/s$/, "") : word;
  };
  const failing = /\b(?:(?:not|n[o']?t|isnt|doesnt|dont|won'?t|stopped) (?:work|load|show|appear)|fail)/.test(text.toLowerCase());
  const useful = words.filter((word) => !skip.has(word) && (word.length > 1 || /[^a-z]/.test(word)));
  if (!useful.length) return words;
  return [
    ...new Set([
      ...useful,
      ...joined,
      ...(failing ? ["error"] : []),
      ...useful.map(stem),
      ...useful.flatMap((word) => (related[word] ?? related[Object.keys(related).find((key) => stem(key) === stem(word))])?.split(" ") ?? []),
    ]),
  ];
};

const boostDocument = (id) => {
  if (id.endsWith("widget.html#labels")) return 0.6;
  if (/\/(?:about|guide\/(?:alternatives|benchmark|hashwx))\.html/.test(id)) return 0.35;
  if (/\/guide\/(?:capjs-core|community)\.html|\/guide\/capd\/account-(?:api|settings)\.html/.test(id)) return 0.75;
  return /\/guide\/(?:#|$)|\/guide\/(?:widget|error-codes)\.html/.test(id) ? 1.2 : 1;
};

export const searchOptions = {
  options: { tokenize },
  searchOptions: {
    prefix: (term) => term.length > 2,
    fuzzy: (term) => (term.length > 7 ? 2 : term.length > 4 ? 1 : false),
    weights: { fuzzy: 0.3, prefix: 0.3 },
    boost: { title: 4, titles: 1.5, text: 1 },
    boostDocument,
  },
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', ZeroWidthSpace: "" };

const textOf = (html) =>
  html
    .replace(/<(svg|button|style|script)\b[\s\S]*?<\/\1>|<span class="lang">.*?<\/span>/g, "")
    .replace(/<Tabs labels="([^"]*)">/g, " $1 ")
    .replace(/<\/?(?:p|div|li|ul|ol|t[dhr]|table|thead|tbody|pre|br|label|section|details|summary)\b[^>]*>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(code))
    .replace(/&(\w+);/g, (entity, name) => ENTITIES[name] ?? entity)
    .replace(/\s+/g, " ")
    .trim();

export const splitSections = (html, group) => {
  const headings = [...html.matchAll(/<h([1-6])\b[^>]*\bid="([^"]*)"[^>]*>([\s\S]*?)<\/h\1>/g)];
  const path = [];
  return headings.flatMap((heading, i) => {
    const [whole, level, anchor, inner] = heading;
    const title = textOf(inner.replace(/<a class="header-anchor"[\s\S]*?<\/a>/, ""));
    path.length = Number(level) - 1;
    path[level - 1] = title;
    const text = textOf(html.slice(heading.index + whole.length, headings[i + 1]?.index));
    const titles = [group, ...path].filter((name, at, all) => name && name !== all[at - 1]);
    return title ? [{ anchor, titles, text }] : [];
  });
};
