import {
  createHash,
  createPublicKey,
  randomBytes,
  verify as verifySignature,
} from "node:crypto";
import { db } from "#db";
import { tokenId } from "../secret-hash.js";

const CHALLENGE_TTL = 300;
const PRESENT = 1;
const VERIFIED = 4;
const ATTESTED = 64;
const ALGORITHMS = { "-7": "ec", "-257": "rsa", "-8": "ed25519" };

const bytes = (value) => Buffer.from(String(value ?? ""), "base64url");
const sha256 = (value) => createHash("sha256").update(value).digest();
const refuse = (error) => ({ error });

export async function newChallenge(purpose) {
  const challenge = randomBytes(32).toString("base64url");
  await db.send("SET", [
    `passkey-challenge:${tokenId(challenge)}`,
    purpose,
    "EX",
    String(CHALLENGE_TTL),
  ]);
  return challenge;
}

async function checkClient(response, type, purpose, origin) {
  const raw = bytes(response.clientDataJSON);
  let client;
  try {
    client = JSON.parse(raw.toString("utf8"));
  } catch {
    return null;
  }
  if (client?.type !== type || client.origin !== origin || client.crossOrigin)
    return null;
  const held = await db.getdel(
    `passkey-challenge:${tokenId(String(client.challenge))}`,
  );
  return held === purpose ? raw : null;
}

const readAuthenticator = (data, rpId) => {
  if (data.length < 37) return null;
  if (!data.subarray(0, 32).equals(sha256(rpId))) return null;
  const flags = data[32];
  if (!(flags & PRESENT) || !(flags & VERIFIED)) return null;
  return { flags, count: data.readUInt32BE(33) };
};

const readKey = (spki) =>
  createPublicKey({ key: spki, format: "der", type: "spki" });

export async function registerPasskey(body, { purpose, origin }) {
  const rpId = new URL(origin).hostname;
  const { response = {}, id, name } = body;
  if (!(await checkClient(response, "webauthn.create", purpose, origin)))
    return refuse("This passkey request expired. Try again.");
  const data = bytes(response.authenticatorData);
  const seen = readAuthenticator(data, rpId);
  if (!seen || !(seen.flags & ATTESTED) || data.length < 55)
    return refuse("Your device didn't confirm it was you. Try again.");
  const size = data.readUInt16BE(53);
  if (!size || !data.subarray(55, 55 + size).equals(bytes(id)))
    return refuse("Your device sent a passkey Cap can't read.");
  const alg = String(response.publicKeyAlgorithm);
  try {
    const key = readKey(bytes(response.publicKey));
    if (ALGORITHMS[alg] !== key.asymmetricKeyType) throw new Error("mismatch");
  } catch {
    return refuse("Your device made a kind of passkey Cap can't check.");
  }
  return {
    passkey: {
      id: bytes(id).toString("base64url"),
      key: bytes(response.publicKey).toString("base64url"),
      rpId,
      count: seen.count,
      name: String(name || "Passkey").slice(0, 60),
      created: Date.now(),
    },
  };
}

export async function checkPasskey(body, { origin, findPerson }) {
  const rpId = new URL(origin).hostname;
  const { response = {}, id } = body;
  const raw = await checkClient(response, "webauthn.get", "sign-in", origin);
  if (!raw) return null;
  const person = await findPerson(
    await db.get(`passkey:${tokenId(String(id))}`),
  );
  const passkey = person?.passkeys.find((p) => p.id === id && p.rpId === rpId);
  if (!passkey) return null;
  const data = bytes(response.authenticatorData);
  const seen = readAuthenticator(data, rpId);
  if (!seen) return null;
  if ((seen.count || passkey.count) && seen.count <= passkey.count) return null;
  let valid = false;
  try {
    const key = readKey(bytes(passkey.key));
    valid = verifySignature(
      key.asymmetricKeyType === "ed25519" ? null : "sha256",
      Buffer.concat([data, sha256(raw)]),
      key,
      bytes(response.signature),
    );
  } catch {}
  if (!valid) return null;
  return {
    person,
    passkeys: person.passkeys.map((p) =>
      p === passkey ? { ...p, count: seen.count, used: Date.now() } : p,
    ),
  };
}

export const claimPasskey = async (id, person) =>
  (await db.send("SET", [`passkey:${tokenId(id)}`, person, "NX"])) === "OK";

export const dropPasskey = (id) => db.del(`passkey:${tokenId(id)}`);

export const publicPasskey = ({ id, name, created, used }) => ({
  id,
  name,
  created,
  used: used ?? null,
});
