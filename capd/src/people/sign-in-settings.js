import { db } from "#db";
import { openSecret, sealSecret } from "../secret-box.js";

const KEY = "settings:sign-in";
export const SIGN_IN_SCOPE = "@sign-in";
export const KEY_USES = ["recovery", "off"];
export const PROVIDER_TYPES = ["google", "github", "oidc"];

const defaults = () => ({
  adminKey: "recovery",
  url: "",
  password: false,
  passkeys: false,
  magicLinks: false,
  providers: [],
  requireTwoFactor: false,
  sessionDays: 30,
});

export const hasUserMethods = (s) =>
  !!(
    s?.password ||
    s?.passkeys ||
    s?.magicLinks ||
    s?.providers?.some((p) => !p.off)
  );

export async function signInSettings() {
  const raw = await db.get(KEY);
  return raw ? { ...defaults(), ...JSON.parse(raw) } : defaults();
}

export async function saveSignInSettings(patch) {
  const next = { ...(await signInSettings()), ...patch };
  await db.set(KEY, JSON.stringify(next));
  return next;
}

export const sealProviderSecret = (secret) => sealSecret(SIGN_IN_SCOPE, secret);

export const providerSecret = (provider) =>
  openSecret(SIGN_IN_SCOPE, provider.sealed);

export const publicProvider = ({ id, type, name }) => ({ id, type, name });

export function cleanOrigin(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export const isLoopback = (origin) =>
  /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(
    new URL(origin).hostname,
  );
