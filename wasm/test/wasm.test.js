import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { generateChallenge } from "../../core/src/index.js";
import { prng } from "../../core/src/prng.js";
import wasmPkg from "../src/node/cap_wasm.js";

const { solve_pow } = wasmPkg;

function sha256Hex(s) {
  return createHash("sha256").update(s).digest("hex");
}

const FIXTURES = [
  ["e455cea65e98bc3c36287f43769da211", "dceb"],
  ["fb8d25f6abac5aa9b6360051f37e010b", "93f1"],
  ["91ef47db578fbeb2565d3f9c82bb7960", "3698"],
  ["b7ad7667486a691cda8ef297098f64a7", "d72a"],
  ["1aca3fb7cef7a2be0dee563ed4136758", "3b58"],
  ["d9ec39af92b430e5a329274d8aa58fa8", "e1d3"],
  ["781a3cc9217d73c908a321d3fdabd62f", "22c6"],
  ["e37a0752c9ac2f3d2517747fde373ac9", "f6f1"],
  ["bba070197569f322beda5b240f639a95", "4751"],
  ["89297515aeac646bee9653ba405e0beb", "a7de"],
  ["444571a0d5039c15be6141d6cd8434f9", "a783"],
  ["ba75f2bf8e9b92cc32caa17237a52d14", "7e30"],
  ["22bfc18ba8e3ecee080c5d1ef64ed6e9", "5fcf"],
  ["885fb78ff76b4eddd2f5bc04ac5ee673", "93e5"],
  ["308758072931bb3b254a7b1ed351d04a", "3e49"],
  ["724f89bb167db4b881e1dc7b0949ac8f", "b82e"],
  ["8b79506e4630de15be225c18623eff65", "f0e5"],
  ["0c21ade6e63a4e37b13cb8b087f31863", "65c9"],
];

describe("solve_pow", () => {
  test.each(FIXTURES)(
    "solves salt=%s target=%s with valid nonce",
    (salt, target) => {
      const nonce = solve_pow(salt, target);
      const hash = sha256Hex(`${salt}${nonce}`);
      expect(hash.startsWith(target)).toBe(true);
    },
  );

  test("returns a BigInt", () => {
    const nonce = solve_pow("abc", "f");
    expect(typeof nonce).toBe("bigint");
  });

  test("solves single-hex-char (4-bit) targets", () => {
    for (const target of "0123456789abcdef") {
      const nonce = solve_pow("singlechartest", target);
      const hash = sha256Hex(`singlechartest${nonce}`);
      expect(hash[0]).toBe(target);
    }
  });

  test("regression: odd-length difficulty (3 hex chars = 12 bits)", () => {
    const challenges = [
      ["02679e6558", "eeffc"],
      ["abc", "fff"],
      ["xyz", "111"],
      ["test", "abc"],
    ];
    for (const [salt, target] of challenges) {
      const nonce = solve_pow(salt, target);
      const hash = sha256Hex(`${salt}${nonce}`);
      expect(hash.startsWith(target)).toBe(true);
    }
  }, 30_000);

  test("handles 5-char (20-bit) target", () => {
    const nonce = solve_pow("salt5char", "abcde");
    const hash = sha256Hex(`salt5char${nonce}`);
    expect(hash.startsWith("abcde")).toBe(true);
  }, 30_000);

  test("solves with empty salt", () => {
    const nonce = solve_pow("", "ab");
    const hash = sha256Hex(`${nonce}`);
    expect(hash.startsWith("ab")).toBe(true);
  });

  test("solves with very long salt (≤ 50 bytes)", () => {
    const salt = "a".repeat(50);
    const nonce = solve_pow(salt, "ab");
    const hash = sha256Hex(`${salt}${nonce}`);
    expect(hash.startsWith("ab")).toBe(true);
  });

  test.each([55, 64, 256])(
    "solves salts whose input spans multiple SHA-256 blocks (%d bytes)",
    (length) => {
      const salt = "a".repeat(length);
      const nonce = solve_pow(salt, "ab");
      const hash = sha256Hex(`${salt}${nonce}`);
      expect(hash.startsWith("ab")).toBe(true);
    },
    30_000,
  );

  test("multiple invocations with same input give consistent valid output", () => {
    const salt = "consistencycheck";
    const target = "ab";
    const a = solve_pow(salt, target);
    const b = solve_pow(salt, target);
    expect(sha256Hex(`${salt}${a}`).startsWith(target)).toBe(true);
    expect(sha256Hex(`${salt}${b}`).startsWith(target)).toBe(true);
  });
});

describe("solve_pow integration with capjs-core format 2", () => {
  test("solves a default sha256-pow challenge", async () => {
    const pub = await generateChallenge(
      "cap-test-secret-with-at-least-32-characters",
      {
        format: 2,
        protocols: ["sha256-pow"],
        challengeCount: 1,
        challengeDifficulty: 2,
      },
    );
    const { salt, target } = pub.challenges[0].payload;
    expect(salt).toHaveLength(32);
    const nonce = solve_pow(salt, target);
    const hash = sha256Hex(`${salt}${nonce}`);
    expect(hash.startsWith(target)).toBe(true);
  });
});

describe("solve_pow integration with capjs-core's prng", () => {
  test("produces nonces compatible with capjs-core's challenge format", async () => {
    const token = "abc123def456";
    const c = 5;
    const s = 16;
    const d = 2;
    for (let i = 1; i <= c; i++) {
      const salt = prng(`${token}${i}`, s);
      const target = prng(`${token}${i}d`, d);
      const nonce = solve_pow(salt, target);
      const hash = sha256Hex(`${salt}${nonce}`);
      expect(hash.startsWith(target)).toBe(true);
    }
  }, 30_000);
});
