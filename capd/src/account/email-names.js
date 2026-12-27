export const FREE_PROVIDERS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.jp",
  "ymail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.co.uk",
  "hotmail.fr",
  "live.com",
  "msn.com",
  "aol.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "proton.me",
  "protonmail.com",
  "gmx.com",
  "gmx.de",
  "gmx.net",
  "web.de",
  "mail.com",
  "mail.ru",
  "yandex.ru",
  "yandex.com",
  "qq.com",
  "163.com",
  "126.com",
  "zoho.com",
  "naver.com",
  "orange.fr",
  "free.fr",
  "libero.it",
]);

export const RELAY_DOMAINS = [
  "privaterelay.appleid.com",
  "duck.com",
  "mozmail.com",
  "simplelogin.com",
  "simplelogin.fr",
  "simplelogin.co",
  "aleeas.com",
  "slmail.me",
  "silomails.com",
  "slmails.com",
  "8alias.com",
  "8shield.net",
  "dralias.com",
  "anonaddy.com",
  "anonaddy.me",
  "addy.io",
  "addymail.com",
  "passmail.net",
  "passmail.com",
  "passinbox.com",
  "passfwd.com",
  "33mail.com",
  "opayq.com",
];

export const under = (host, suffixes) =>
  suffixes.some((s) => host === s || host.endsWith(`.${s}`));

export const relayDomain = (domain) => !!domain && under(domain, RELAY_DOMAINS);

const SECOND_LEVEL = new Set([
  "ac",
  "co",
  "com",
  "edu",
  "go",
  "gob",
  "gov",
  "ltd",
  "mil",
  "ne",
  "net",
  "nic",
  "or",
  "org",
  "plc",
  "sch",
]);

export const publicSuffix = (domain) => {
  const parts = domain.split(".");
  return (
    parts.length < 2 ||
    (parts.length === 2 && parts[1].length === 2 && SECOND_LEVEL.has(parts[0]))
  );
};

const EMAIL = /^[^\s@]+@((?:[\p{L}\p{N}-]+\.)+(?!\d+$)[\p{L}\p{N}-]{2,})$/u;

export const emailDomain = (label) =>
  EMAIL.exec(label?.trim().toLowerCase() ?? "")?.[1] ?? null;

export const domainEnding = (domain) => {
  const parts = domain.split(".");
  const pair = parts.slice(-2).join(".");
  return publicSuffix(pair) ? pair : parts.at(-1);
};

export const matchesLabel = (label, needle) => {
  const text = label?.toLowerCase() ?? "";
  return /^(\.|@.+\.)/.test(needle)
    ? text.endsWith(needle)
    : text.includes(needle);
};
