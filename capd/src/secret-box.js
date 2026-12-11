import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const VERSION = "v1";
const SALT = "cap-secret-v1";

const keyFor = (siteKey, adminKey = process.env.ADMIN_KEY) =>
  Buffer.from(hkdfSync("sha256", adminKey, SALT, siteKey, 32));

const previousKeys = () =>
  (process.env.ADMIN_KEY_PREVIOUS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);

export function sealSecret(siteKey, secret) {
  if (!process.env.ADMIN_KEY) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(siteKey), iv);
  const ciphertext = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [VERSION, iv, ciphertext, cipher.getAuthTag()]
    .map((part) =>
      typeof part === "string" ? part : part.toString("base64url"),
    )
    .join(":");
}

function openWith(siteKey, sealed, adminKey) {
  const [version, iv, ciphertext, tag] = sealed.split(":");
  if (version !== VERSION || !iv || !ciphertext || !tag) return null;
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyFor(siteKey, adminKey),
      Buffer.from(iv, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertext, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}

export function openSecret(siteKey, sealed) {
  if (!process.env.ADMIN_KEY || typeof sealed !== "string") return null;
  for (const adminKey of [process.env.ADMIN_KEY, ...previousKeys()]) {
    const opened = openWith(siteKey, sealed, adminKey);
    if (opened !== null) return opened;
  }
  return null;
}

export const opensWithCurrentKey = (siteKey, sealed) =>
  !!process.env.ADMIN_KEY &&
  typeof sealed === "string" &&
  openWith(siteKey, sealed, process.env.ADMIN_KEY) !== null;

export function resealSecret(siteKey, sealed) {
  if (!process.env.ADMIN_KEY || typeof sealed !== "string") return null;
  if (openWith(siteKey, sealed, process.env.ADMIN_KEY) !== null) return null;
  const opened = openSecret(siteKey, sealed);
  return opened === null ? null : sealSecret(siteKey, opened);
}

export function sealFields(scope, item, fields) {
  if (item.unreadable && item.sealed) {
    return {
      ...Object.fromEntries(
        Object.entries(item).filter(
          ([k]) =>
            !fields.includes(k) && k !== "unreadable" && k !== "enabledBefore",
        ),
      ),
      ...(item.enabledBefore !== undefined && { enabled: item.enabledBefore }),
    };
  }
  const held = Object.fromEntries(
    fields.filter((f) => item[f] !== undefined).map((f) => [f, item[f]]),
  );
  const sealed = sealSecret(scope, JSON.stringify(held));
  if (!sealed) return item;
  return {
    ...Object.fromEntries(
      Object.entries(item).filter(([k]) => !fields.includes(k)),
    ),
    sealed,
  };
}

export function openFields(scope, item) {
  if (!item?.sealed) return item;
  const { sealed, ...rest } = item;
  const opened = openSecret(scope, sealed);
  if (opened === null)
    return {
      ...rest,
      sealed,
      enabled: false,
      unreadable: true,
      ...(rest.enabled !== undefined && { enabledBefore: rest.enabled }),
    };
  return { ...rest, ...JSON.parse(opened) };
}
