import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 16_384;
const R = 8;
const P = 5;
const SIZE = 32;
const AT_ONCE = 4;
export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 200;

let running = 0;
const waiting = [];

const turn = async () => {
  if (running >= AT_ONCE) await new Promise((go) => waiting.push(go));
  else running++;
};

const done = () => {
  const next = waiting.shift();
  if (next) next();
  else running--;
};

const derive = async (password, salt, { n, r, p }) => {
  await turn();
  try {
    return await new Promise((resolve, reject) =>
      scrypt(
        password.normalize("NFKC"),
        salt,
        SIZE,
        { N: n, r, p, maxmem: 256 * n * r },
        (error, key) => (error ? reject(error) : resolve(key)),
      ),
    );
  } finally {
    done();
  }
};

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { n: N, r: R, p: P });
  return `scrypt:${N}:${R}:${P}:${salt.toString("base64url")}:${key.toString("base64url")}`;
}

const NOBODY = `scrypt:${N}:${R}:${P}:${"A".repeat(22)}:${"A".repeat(43)}`;

export async function checkPassword(password, stored) {
  if (typeof password !== "string" || password.length > PASSWORD_MAX)
    return false;
  const [kind, n, r, p, salt, key] = (stored || NOBODY).split(":");
  if (kind !== "scrypt") return false;
  const expected = Buffer.from(key, "base64url");
  const got = await derive(password, Buffer.from(salt, "base64url"), {
    n: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return (
    got.length === expected.length && timingSafeEqual(got, expected) && !!stored
  );
}
