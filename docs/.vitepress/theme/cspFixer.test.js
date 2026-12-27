import { describe, expect, test } from "bun:test";
import { fixCsp } from "./cspFixer.js";

const server = "https://cap.site.com";
const fix = (header, options) => fixCsp(header, { server, ...options });
const GOOD = "script-src 'nonce-abc' 'wasm-unsafe-eval'; worker-src blob:; style-src 'nonce-abc'; connect-src https://cap.site.com https://cdn.jsdelivr.net";

const directives = (policy) =>
  Object.fromEntries(
    policy
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources.join(" ")]),
  );

const settles = (header, options) => {
  const result = fix(header, options);
  expect(result.status).toBe("fixed");
  expect(fix(result.header, options)).toMatchObject({ status: "ok", header: result.header });
  return result;
};

describe("complete policies", () => {
  test("the page's table is enough", () => {
    expect(fix(GOOD)).toMatchObject({ status: "ok", header: GOOD, reasons: [], notes: [] });
  });

  test("the header in the docs only lacks the server address", () => {
    const docs = "Content-Security-Policy: script-src 'nonce-r4nd0m' 'wasm-unsafe-eval'; worker-src blob:; style-src 'nonce-r4nd0m'; connect-src 'self' https://cdn.jsdelivr.net";
    expect(fix(docs, { server: "/cap" }).status).toBe("ok");
    expect(fix(docs).reasons).toEqual([{ name: "connect-src", source: "https://cap.site.com", reason: "connect" }]);
  });

  test("a policy that restricts nothing Cap uses is left alone", () => {
    expect(fix("frame-ancestors 'none'; img-src 'self'").status).toBe("ok");
    expect(fix("upgrade-insecure-requests").status).toBe("ok");
  });

  test("a directive without a restriction is never created", () => {
    const { header } = settles("connect-src 'self'");
    expect(header).toBe("connect-src 'self' https://cap.site.com https://cdn.jsdelivr.net");
  });
});

describe("default-src fallback", () => {
  test("new directives keep the sources they replace", () => {
    const { header, notes } = settles("default-src 'self' https://a.com; img-src *");
    expect(directives(header)).toEqual({
      "default-src": "'self' https://a.com",
      "img-src": "*",
      "script-src": "'self' https://a.com 'nonce-r4nd0m' 'wasm-unsafe-eval'",
      "worker-src": "'self' https://a.com blob:",
      "connect-src": "'self' https://a.com https://cap.site.com https://cdn.jsdelivr.net",
      "style-src": "'self' https://a.com 'nonce-r4nd0m'",
    });
    expect(notes).toContainEqual({ type: "created", name: "worker-src", from: "default-src" });
  });

  test("inline keywords stay out of worker-src and connect-src", () => {
    const result = directives(settles("default-src 'self' 'unsafe-inline' 'unsafe-eval'").header);
    expect(result["worker-src"]).toBe("'self' blob:");
    expect(result["connect-src"]).toBe("'self' https://cap.site.com https://cdn.jsdelivr.net");
    expect(result["script-src"]).toBe("'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net");
    expect(result["style-src"]).toBeUndefined();
  });

  test("a trailing semicolon stays valid", () => {
    expect(settles("default-src 'self';").header).toMatch(/^default-src 'self'; script-src .*;$/);
  });
});

describe("worker-src fallback", () => {
  const rest = "style-src 'nonce-abc'; connect-src *";

  test("uses child-src before script-src", () => {
    const { header, notes } = settles(`script-src 'nonce-abc' 'wasm-unsafe-eval' blob:; child-src https://frames.com; ${rest}`);
    expect(directives(header)["worker-src"]).toBe("https://frames.com blob:");
    expect(directives(header)["child-src"]).toBe("https://frames.com");
    expect(notes).toEqual([{ type: "created", name: "worker-src", from: "child-src" }]);
  });

  test("child-src with blob: is enough", () => {
    expect(fix(`script-src 'nonce-abc' 'wasm-unsafe-eval'; child-src blob:; ${rest}`).status).toBe("ok");
  });

  test("falls back to script-src, without loosening it", () => {
    const { header } = settles(`script-src 'self' 'nonce-abc' 'wasm-unsafe-eval'; ${rest}`);
    expect(directives(header)["script-src"]).toBe("'self' 'nonce-abc' 'wasm-unsafe-eval'");
    expect(directives(header)["worker-src"]).toBe("'self' blob:");
  });

  test("script-src with blob: is enough", () => {
    expect(fix(`script-src 'nonce-abc' 'wasm-unsafe-eval' blob:; ${rest}`).status).toBe("ok");
  });

  test("falls back to default-src last", () => {
    expect(fix("default-src blob:; script-src 'nonce-abc' 'wasm-unsafe-eval' blob:; connect-src *; style-src 'nonce-abc'").status).toBe("ok");
    expect(directives(settles("default-src 'self'; style-src 'nonce-abc'").header)["worker-src"]).toBe("'self' blob:");
  });

  test("a wildcard doesn't cover blob:", () => {
    expect(settles(`script-src 'nonce-abc' 'wasm-unsafe-eval'; worker-src *; ${rest}`).header).toContain("worker-src * blob:");
  });
});

describe("'none'", () => {
  test("is replaced instead of kept next to sources", () => {
    const { header, notes } = settles("script-src 'none'; worker-src 'none'; connect-src 'NONE'; style-src 'none'");
    expect(header.toLowerCase()).not.toContain("'none'");
    expect(directives(header)["worker-src"]).toBe("blob:");
    expect(notes.filter(({ type }) => type === "none")).toHaveLength(4);
  });

  test("in default-src isn't copied and stays for the rest", () => {
    const result = directives(settles("default-src 'none'").header);
    expect(result["default-src"]).toBe("'none'");
    expect(result["script-src"]).toBe("'nonce-r4nd0m' 'wasm-unsafe-eval'");
    expect(result["worker-src"]).toBe("blob:");
  });

  test("an empty directive blocks everything too", () => {
    expect(directives(settles("worker-src").header)["worker-src"]).toBe("blob:");
  });
});

describe("nonces, hashes and 'strict-dynamic'", () => {
  test("an existing nonce is reused for the style tag", () => {
    const { header, reasons } = settles("script-src 'nonce-abc'; style-src 'self'");
    expect(directives(header)["style-src"]).toBe("'self' 'nonce-abc'");
    expect(reasons).toContainEqual({ name: "style-src", source: "'nonce-abc'", reason: "style" });
  });

  test("a hash doesn't cover the generated script", () => {
    expect(settles("script-src 'sha256-abc=' 'wasm-unsafe-eval'; worker-src blob:").header).toContain("'sha256-abc=' 'wasm-unsafe-eval' 'nonce-r4nd0m'");
  });

  test("a nonce is never added next to a working 'unsafe-inline'", () => {
    const { header } = settles("script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; worker-src blob:");
    expect(header).not.toContain("nonce-");
    expect(directives(header)["script-src"]).toBe("'self' 'unsafe-inline' https://cdn.jsdelivr.net 'wasm-unsafe-eval'");
  });

  test("a hash turns 'unsafe-inline' off", () => {
    expect(settles("script-src 'unsafe-inline' 'sha256-abc=' 'wasm-unsafe-eval'; worker-src blob:").header).toContain("'nonce-r4nd0m'");
    expect(settles("style-src 'unsafe-inline' 'sha256-abc='").header).toContain("'nonce-r4nd0m'");
  });

  test("'strict-dynamic' ignores hosts and 'unsafe-inline', so it needs a nonce", () => {
    const { header } = settles("script-src 'strict-dynamic' 'unsafe-inline' https: 'wasm-unsafe-eval'; worker-src blob:");
    expect(directives(header)["script-src"]).toBe("'strict-dynamic' 'unsafe-inline' https: 'wasm-unsafe-eval' 'nonce-r4nd0m'");
  });

  test("'strict-dynamic' with a nonce only needs its workers", () => {
    const { header } = settles("script-src 'strict-dynamic' 'nonce-abc' 'wasm-unsafe-eval'");
    expect(directives(header)).toEqual({ "script-src": "'strict-dynamic' 'nonce-abc' 'wasm-unsafe-eval'", "worker-src": "'self' blob:" });
  });

  test("a host alone doesn't cover the instrumentation frame", () => {
    expect(settles("script-src https://cdn.jsdelivr.net 'wasm-unsafe-eval'; worker-src blob:").header).toContain("'nonce-r4nd0m'");
  });

  test("'unsafe-eval' covers WebAssembly", () => {
    expect(fix("script-src 'nonce-abc' 'unsafe-eval'; worker-src blob:").status).toBe("ok");
  });

  test("script-src-elem and style-src-elem win for tags", () => {
    const { header } = settles("script-src 'nonce-abc' 'wasm-unsafe-eval'; script-src-elem 'self'; style-src 'nonce-abc'; style-src-elem 'self'; worker-src blob:");
    expect(directives(header)["script-src-elem"]).toBe("'self' 'nonce-abc'");
    expect(directives(header)["style-src-elem"]).toBe("'self' 'nonce-abc'");
    expect(directives(header)["script-src"]).toBe("'nonce-abc' 'wasm-unsafe-eval'");
  });

  test("server templates count as nonces", () => {
    expect(fix(GOOD.replaceAll("abc", "{{nonce}}")).status).toBe("ok");
    expect(fix(GOOD.replaceAll("abc", "$request_id")).status).toBe("ok");
  });
});

describe("connect-src matching", () => {
  const status = (sources, options) => fix(`connect-src ${sources}`, options).status;

  test("wildcards, schemes and ports", () => {
    expect(status("*")).toBe("ok");
    expect(status("https:")).toBe("ok");
    expect(status("*.site.com cdn.jsdelivr.net")).toBe("ok");
    expect(status("https://cap.site.com:443 https://*.jsdelivr.net")).toBe("ok");
    expect(status("https://cap.site.com:8443 cdn.jsdelivr.net")).toBe("fixed");
    expect(status("https://cap.site.com cdn.jsdelivr.net", { server: "https://cap.site.com:8443" })).toBe("fixed");
    expect(status("wss: cdn.jsdelivr.net")).toBe("fixed");
    expect(status("*.site.com cdn.jsdelivr.net", { server: "https://site.com" })).toBe("fixed");
    expect(status("https://evilsite.com cdn.jsdelivr.net", { server: "https://site.com" })).toBe("fixed");
  });

  test("a path only counts when it covers every request", () => {
    expect(status("https://cap.site.com/other/ cdn.jsdelivr.net")).toBe("fixed");
    expect(status("https://cap.site.com https://cdn.jsdelivr.net/npm/")).toBe("ok");
    expect(status("https://cap.site.com https://cdn.jsdelivr.net/npm/vue")).toBe("fixed");
  });

  test("an insecure source doesn't have to be https for a local server", () => {
    expect(status("http://localhost:3000 cdn.jsdelivr.net", { server: "http://localhost:3000" })).toBe("ok");
    expect(status("https: cdn.jsdelivr.net", { server: "http://localhost:3000" })).toBe("fixed");
  });

  test("self-hosted files don't ask for jsDelivr", () => {
    expect(settles("connect-src 'none'", { files: "server" }).header).toBe("connect-src https://cap.site.com");
    expect(settles("connect-src 'none'", { files: "self" }).header).toBe("connect-src https://cap.site.com 'self'");
    expect(settles("script-src 'unsafe-inline'", { files: "server" }).header).toContain("https://cap.site.com");
  });

  test("a missing address gives a placeholder and says so", () => {
    expect(fixCsp("connect-src 'self' cdn.jsdelivr.net").reasons).toEqual([
      { name: "connect-src", source: "https://cap.example.com", reason: "placeholder" },
    ]);
  });

  test("a broken address gives no answer", () => {
    expect(fix(GOOD, { server: "not a url" })).toEqual({ status: "server" });
    expect(fix(GOOD, { server: "javascript://x" })).toEqual({ status: "server" });
    expect(fix(GOOD, { server: "a.com; script-src *" })).toEqual({ status: "server" });
  });
});

describe("several policies", () => {
  test("each one in a header is fixed on its own", () => {
    const { header } = settles(`${GOOD}, worker-src 'self', img-src *`);
    expect(header).toBe(`${GOOD}, worker-src 'self' blob:, img-src *`);
  });

  test("they need the same nonce, since a tag has one", () => {
    const { header } = settles("script-src 'nonce-a' 'wasm-unsafe-eval' blob:, script-src 'nonce-b' 'wasm-unsafe-eval' blob:");
    expect(header).toBe("script-src 'nonce-a' 'wasm-unsafe-eval' blob:, script-src 'nonce-b' 'wasm-unsafe-eval' blob: 'nonce-a'");
  });

  test("a nonce every policy already has is preferred", () => {
    expect(fix("script-src 'nonce-a' 'nonce-b' 'wasm-unsafe-eval' blob:, script-src 'nonce-b' 'wasm-unsafe-eval' blob:").status).toBe("ok");
  });

  test("several header lines", () => {
    const { header } = settles("Content-Security-Policy: worker-src 'self'\nContent-Security-Policy: connect-src *; worker-src 'none'");
    expect(header).toBe("Content-Security-Policy: worker-src 'self' blob:\nContent-Security-Policy: connect-src *; worker-src blob:");
  });

  test("only the first copy of a directive counts", () => {
    expect(settles("worker-src 'self'; worker-src blob:").header).toBe("worker-src 'self' blob:; worker-src blob:");
  });
});

describe("input formats", () => {
  test("a pasted header name is kept", () => {
    expect(settles("content-security-policy:worker-src 'self'").header).toBe("content-security-policy:worker-src 'self' blob:");
  });

  test("other headers around it are left alone", () => {
    const dump = "HTTP/2 200\nserver: nginx\ncontent-security-policy: worker-src 'self'\nx-frame-options: DENY\n";
    expect(settles(dump).header).toBe(dump.replace("'self'", "'self' blob:"));
  });

  test("line breaks inside a policy", () => {
    expect(settles("Content-Security-Policy:\n  connect-src *;\n  worker-src\n    https: 'self';\n").header).toBe(
      "Content-Security-Policy:\n  connect-src *;\n  worker-src\n    https: 'self' blob:;\n",
    );
  });

  test("a quoted value", () => {
    expect(settles(`"worker-src 'self'"`).header).toBe(`"worker-src 'self' blob:"`);
  });

  test("a meta tag", () => {
    expect(settles(`<meta http-equiv="Content-Security-Policy" content="worker-src 'self'">`).header).toBe(
      `<meta http-equiv="Content-Security-Policy" content="worker-src 'self' blob:">`,
    );
    expect(settles(`<meta content='worker-src &#39;self&#39;' http-equiv=content-security-policy />`).header).toBe(
      `<meta content='worker-src &#39;self&#39; blob:' http-equiv=content-security-policy />`,
    );
  });

  test("report-only is fixed and flagged", () => {
    const { header, notes } = settles("Content-Security-Policy-Report-Only: worker-src 'self'");
    expect(header).toBe("Content-Security-Policy-Report-Only: worker-src 'self' blob:");
    expect(notes).toEqual([{ type: "reportOnly" }]);
  });

  test("Trusted Types are flagged", () => {
    expect(fix("require-trusted-types-for 'script'")).toMatchObject({ status: "ok", notes: [{ type: "trustedTypes" }] });
  });

  test("directive names and keywords ignore case", () => {
    expect(fix("SCRIPT-SRC 'NONCE-abc' 'WASM-UNSAFE-EVAL'; Worker-Src BLOB:").status).toBe("ok");
  });

  test("empty input", () => {
    for (const input of ["", "  \n "]) expect(fix(input)).toEqual({ status: "empty" });
  });

  test("garbage gets no answer", () => {
    for (const input of [";;,", "Content-Security-Policy:", "<div>hi</div>", "<meta charset=utf-8>", "script-src ‘self’", `<meta http-equiv="Content-Security-Policy-Report-Only" content="worker-src 'self'">`])
      expect(fix(input)).toEqual({ status: "invalid" });
    for (const input of ["hello world", "scirpt-src 'self'", `add_header Content-Security-Policy "default-src 'self'" always;`, "https://example.com", '{"csp": "x"}'])
      expect(fix(input).status).toBe("unknown");
  });

  test("only added text is highlighted", () => {
    const input = "default-src 'self'; script-src 'none'; img-src *";
    const { segments } = settles(input);
    expect(segments.filter(({ added }) => !added).map(({ text }) => text).join("").replace(/;\s*$/, "")).toBe("default-src 'self'; script-src ; img-src *");
  });
});
