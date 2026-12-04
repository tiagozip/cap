import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { HASHWX_WASM_SHA256 } from "../src/hashwx-wasm.js";
import {
  generateChallenge,
  hashwxHash,
  hashwxReady,
  hashwxSeed,
  hashwxTarget,
  validateChallenge,
} from "../src/index.js";
import { TEST_SECRET } from "./helpers.js";

const wasmBytes = readFileSync(new URL("../src/hashwx.wasm", import.meta.url));

describe("hashwx module loading", () => {
  test("shipped hashwx.wasm matches the embedded bytes", () => {
    expect(createHash("sha256").update(wasmBytes).digest("hex")).toBe(
      HASHWX_WASM_SHA256,
    );
  });

  test("setHashwxModule uses the supplied module instead of compiling", async () => {
    const hashwx = await import("../src/hashwx.js?supplied");
    const mod = new WebAssembly.Module(wasmBytes);
    const compile = WebAssembly.compile;
    WebAssembly.compile = () => {
      throw new Error("Wasm code generation disallowed by embedder");
    };
    try {
      hashwx.setHashwxModule(mod);
      const state = await hashwx.hashwxReady();
      const seed = hashwx.hashwxSeed(new Uint8Array(32), 0);
      expect(typeof hashwx.hashwxHash(state, seed, 0n)).toBe("bigint");
    } finally {
      WebAssembly.compile = compile;
    }
    expect(() => hashwx.setHashwxModule(mod)).toThrow(
      /before HashWX initializes/,
    );
  });

  test("setHashwxModule rejects non-modules", async () => {
    const hashwx = await import("../src/hashwx.js?invalid");
    expect(() => hashwx.setHashwxModule(wasmBytes)).toThrow(TypeError);
  });

  test("supplied and embedded modules hash identically", async () => {
    const supplied = await import("../src/hashwx.js?compare");
    const embedded = await import("../src/hashwx.js?embedded");
    supplied.setHashwxModule(new WebAssembly.Module(wasmBytes));
    const a = await supplied.hashwxReady();
    const b = await embedded.hashwxReady();
    const seed = supplied.hashwxSeed(new Uint8Array(32).fill(7), 3);
    expect(supplied.hashwxHash(a, seed, 196611n)).toBe(
      embedded.hashwxHash(b, seed, 196611n),
    );
  });
});

async function solveHashwx(payload) {
  const state = await hashwxReady();
  const challenge = Uint8Array.from(Buffer.from(payload.c, "hex"));
  const target = hashwxTarget(payload.d);
  const per = BigInt(payload.n);
  for (let nonce = 0n; nonce < 1_000_000n; nonce++) {
    const seed = hashwxSeed(challenge, nonce / per);
    if (hashwxHash(state, seed, nonce) <= target)
      return { nonce: nonce.toString() };
  }
  throw new Error("hashwx solver gave up");
}

describe("hashwx verification", () => {
  test("generate -> solve -> validate round trip", async () => {
    const requestBinding = {
      ip: "2001:db8::7",
      userAgentHash: "fedcba98",
      asn: 64501,
    };
    const pub = await generateChallenge(TEST_SECRET, {
      format: 2,
      protocols: ["hashwx"],
      hashwxDifficulty: 64,
      hashwxNoncesPerHash: 16,
      requestBinding,
    });
    const claims = JSON.parse(
      Buffer.from(pub.token.split(".")[1], "base64url").toString(),
    );
    expect(typeof claims.ev).toBe("string");
    expect(JSON.stringify(claims)).not.toContain(requestBinding.ip);
    expect(JSON.stringify(claims)).not.toContain(requestBinding.userAgentHash);
    const solutions = [];
    for (const c of pub.challenges)
      solutions.push(await solveHashwx(c.payload));

    const ok = await validateChallenge(TEST_SECRET, {
      token: pub.token,
      solutions,
    });
    expect(ok.success).toBe(true);
    expect(ok.work).toEqual([{ protocol: "hashwx", difficulty: 64 }]);
    expect(ok.requestBinding).toEqual(requestBinding);

    const tampered = await validateChallenge(TEST_SECRET, {
      token: pub.token,
      solutions: solutions.map(() => ({ nonce: "18446744073709551615" })),
    });
    expect(tampered.success).toBe(false);
  });
});

describe("format 2 instrumentation blocked marker", () => {
  for (const blockAutomatedBrowsers of [false, true]) {
    test(`blocked marker is rejected with blockAutomatedBrowsers=${blockAutomatedBrowsers}`, async () => {
      const pub = await generateChallenge(TEST_SECRET, {
        format: 2,
        protocols: ["hashwx", "instrumentation"],
        hashwxDifficulty: 1,
        hashwxChallengeCount: 1,
        instrumentation: { blockAutomatedBrowsers, obfuscationLevel: 1 },
      });
      const r = await validateChallenge(TEST_SECRET, {
        token: pub.token,
        solutions: [{ nonce: 0 }, { blocked: true }],
      });
      expect(r.success).toBe(false);
      expect(r.reason).toBe(
        blockAutomatedBrowsers ? "instr_automated_browser" : "instr_failed",
      );
      expect(r.instr_error).toBe(true);
    }, 30_000);
  }
});
