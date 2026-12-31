import { describe, expect, test } from "bun:test";
import { configFromEnv } from "../src/config.js";
import { req, testGate } from "./helpers.js";

const endpoint = "https://cap.test/dashboard";
const sites = {
  "a.test": { siteKey: "key-a", secret: "first-secret" },
  "B.test": { siteKey: "key-b", secret: "second-secret" },
};
const env = { CAP_ENDPOINT: endpoint, CAP_SITES: JSON.stringify(sites) };

describe("one gate with several capd keys", () => {
  test("keeps pages, verifications, cookies and reports separate", async () => {
    const { gate: config } = configFromEnv(env);
    const verified = [];
    const reports = [];
    const gate = await testGate({
      ...config,
      feed: false,
      capd: {
        ...config.capd,
        fetch: async (url, init) => {
          const body = JSON.parse(init.body);
          if (url.endsWith("/gate/events")) {
            reports.push({ url, ...body });
            return new Response();
          }
          verified.push([url, body]);
          return Response.json({
            success: body.response === body.secret.slice(0, 3),
          });
        },
      },
    });
    const pass = (host, token) =>
      gate.handle(
        req(`https://${host}/.cap/pass`, {
          method: "POST",
          body: JSON.stringify({ token }),
        }),
      );
    const [a, b] = await Promise.all(
      ["a.test", "b.test"].map(async (host) =>
        (await gate.handle(req(`https://${host}/docs`))).text(),
      ),
    );
    expect(a).toContain(`data-cap-api-endpoint="${endpoint}/key-a/"`);
    expect(b).toContain(`data-cap-api-endpoint="${endpoint}/key-b/"`);
    for (const html of [a, b]) {
      expect(html).not.toContain("first-secret");
      expect(html).not.toContain("second-secret");
    }
    const good = await pass("a.test", "fir");
    expect(good.status).toBe(200);
    expect((await pass("b.test", "fir")).status).toBe(403);
    expect(verified).toEqual([
      [
        `${endpoint}/key-a/siteverify`,
        { secret: "first-secret", response: "fir" },
      ],
      [
        `${endpoint}/key-b/siteverify`,
        { secret: "second-secret", response: "fir" },
      ],
    ]);
    const cookie = good.headers.get("set-cookie").split(";")[0];
    expect(good.headers.get("set-cookie")).not.toContain("Domain=");
    expect(
      await gate.handle(req("https://a.test/docs", { headers: { cookie } })),
    ).toBeNull();
    expect(
      (await gate.check(req("https://b.test/docs", { headers: { cookie } })))
        .status,
    ).toBe(401);
    await gate.report.flush();
    for (const [name, site] of Object.entries(sites)) {
      const sent = reports.filter((r) => r.secret === site.secret);
      expect(sent.flatMap((r) => r.events.map((e) => e.host))).toEqual(
        name === "a.test" ? ["a.test"] : ["b.test", "b.test"],
      );
      expect(
        sent.every((r) => r.url === `${endpoint}/${site.siteKey}/gate/events`),
      ).toBe(true);
      expect(sent.reduce((sum, r) => sum + (r.counts.allow ?? 0), 0)).toBe(
        name === "a.test" ? 1 : 0,
      );
    }
  });

  test("accepts forwarded hosts only from trusted peers and redirects to the same host", async () => {
    const gate = await testGate({
      capd: { endpoint, sites, events: false },
      publicUrl: "auto",
      trustedProxies: ["10.0.0.0/8"],
    });
    const headers = {
      "x-forwarded-host": "B.Test:8443",
      "x-forwarded-proto": "https",
      "x-forwarded-uri": "/private?a=1",
    };
    const check = req("http://gate.internal/.cap/check", { headers });
    const trusted = { ip: "10.1.1.1" };
    const res = await gate.handle(check, trusted);
    expect(res.status).toBe(307);
    const url = new URL(res.headers.get("location"));
    expect(url.origin).toBe("https://b.test:8443");
    expect(url.searchParams.get("redir")).toBe(
      "https://B.Test:8443/private?a=1",
    );
    expect(await (await gate.handle(req(url.href))).text()).toContain(
      `${endpoint}/key-b/`,
    );
    expect((await gate.handle(check, { ip: "192.0.2.1" })).status).toBe(421);
    expect(
      (
        await gate.handle(
          req("https://a.test/", {
            headers: { "x-forwarded-host": "bad/path" },
          }),
          trusted,
        )
      ).status,
    ).toBe(421);
    expect(
      await (
        await gate.handle(req("https://a.test/", { headers }), {
          ip: "192.0.2.1",
        })
      ).text(),
    ).toContain(`${endpoint}/key-a/`);
    expect(gate.report).toBeNull();
  });

  test("rejects unlisted hosts and keeps health checks available", async () => {
    const gate = await testGate({ capd: { endpoint, sites, events: false } });
    for (const path of ["/", "/.cap/pass", "/.cap/preview", "/.cap/check"]) {
      expect((await gate.handle(req(path))).status).toBe(421);
    }
    expect((await gate.check(req("/"))).status).toBe(421);
    expect((await gate.handle(req("/.cap/healthz"))).status).toBe(200);
  });

  test("capd mode never issues local challenges or accepts local redemptions", async () => {
    for (const capd of [
      { endpoint, sites },
      { endpoint: `${endpoint}/key-a/`, secret: "first-secret" },
    ]) {
      const gate = await testGate({ capd: { ...capd, events: false } });
      for (const path of ["challenge", "redeem"]) {
        expect(
          (
            await gate.handle(
              req(`https://a.test/.cap/api/${path}`, { method: "POST" }),
            )
          ).status,
        ).toBe(404);
      }
    }
  });

  test("bad configuration fails before serving requests or displaying secrets", async () => {
    expect(() => configFromEnv({ ...env, CAP_SITES: "first-secret" })).toThrow(
      /^CAP_SITES must contain valid JSON$/,
    );
    expect(() => configFromEnv({ ...env, CAP_SITES_FILE: "unused" })).toThrow(
      "only one",
    );
    for (const overrides of [
      { CAP_ENDPOINT: "" },
      { CAP_ENDPOINT: "file:///tmp" },
      { CAP_SECRET: "mixed" },
      { COOKIE_DOMAIN: "auto" },
      { PUBLIC_URL: "https://a.test" },
    ]) {
      await expect(
        testGate(configFromEnv({ ...env, ...overrides }).gate),
      ).rejects.toThrow("CAP_SITES");
    }
    for (const invalid of [
      null,
      [],
      {},
      { "*.test": sites["a.test"] },
      { "a.test": {} },
      { "a.test": { siteKey: "../bad", secret: "x" } },
      { ...sites, "A.TEST.": sites["a.test"] },
    ]) {
      await expect(
        testGate({ capd: { endpoint, sites: invalid } }),
      ).rejects.toThrow("CAP_SITES");
    }
  });
});
