import { afterAll, describe, expect, test } from "bun:test";
import { RedisClient } from "bun";
import { canonicalEmail, emailFeatures } from "../src/account/identity.js";
import {
  accountConfig,
  emailChecks,
  emailConfig,
  evaluateAccount,
} from "../src/account/policy.js";
import { castleSignals } from "../src/account/risk.js";

const quiet = {
  account_failures_24h: 0,
  account_networks_1h: 1,
  ip_accounts_1h: 1,
  asn_accounts_1h: 1,
  asn_accounts_ratio: 0.2,
  email_canonical_signups_24h: 0,
  email_domain_signups_1h: 0,
  email_alias_accounts_24h: 0,
  email_alias_accounts_7d: 0,
  email_alias_accounts_30d: 0,
  email_domain: "example.org",
};

const config = (email) => accountConfig({ account: { email } });

describe("canonical mailbox", () => {
  test("drops plus tags where the provider supports them", () => {
    expect(canonicalEmail("jane+shop@example.com")).toBe("jane@example.com");
    expect(canonicalEmail("jane+shop@outlook.com")).toBe("jane@outlook.com");
    expect(canonicalEmail("jane+shop@yahoo.com")).toBe("jane+shop@yahoo.com");
  });

  test("ignores dots only on Gmail", () => {
    expect(canonicalEmail("j.a.ne@gmail.com")).toBe("jane@gmail.com");
    expect(canonicalEmail("j.ane@outlook.com")).toBe("j.ane@outlook.com");
    expect(canonicalEmail("j.ane@proton.me")).toBe("j.ane@proton.me");
  });

  test("folds provider domains that share one mailbox", () => {
    expect(canonicalEmail("jane@googlemail.com")).toBe("jane@gmail.com");
    expect(canonicalEmail("jane@protonmail.com")).toBe("jane@proton.me");
    expect(canonicalEmail("jane@pm.me")).toBe("jane@proton.me");
    expect(canonicalEmail("jane@protonmail.ch")).toBe("jane@proton.me");
    expect(canonicalEmail("jane@me.com")).toBe("jane@icloud.com");
    expect(canonicalEmail("jane@hotmail.com")).toBe("jane@hotmail.com");
    expect(canonicalEmail("jane@live.com")).toBe("jane@live.com");
  });

  test("maps Fastmail subdomain addressing to the mailbox", () => {
    expect(canonicalEmail("shop@jane.fastmail.com")).toBe("jane@fastmail.com");
    expect(emailFeatures("shop@jane.fastmail.com").subaddress).toBe(true);
  });

  test("marks plus tags and Gmail dots as a subaddress", () => {
    expect(emailFeatures("jane+x@example.com").subaddress).toBe(true);
    expect(emailFeatures("j.ane@gmail.com").subaddress).toBe(true);
    expect(emailFeatures("j.ane@outlook.com").subaddress).toBe(false);
    expect(emailFeatures("jane@gmail.com").subaddress).toBe(false);
  });
});

describe("relay addresses", () => {
  test("known relay domains and their subdomains", () => {
    for (const email of [
      "x7k2m9q4@privaterelay.appleid.com",
      "quick.fox.42@duck.com",
      "abc123@mozmail.com",
      "shop@jane.anonaddy.com",
      "word.word123@passmail.net",
      "shop@jane.33mail.com",
    ])
      expect(emailFeatures(email).relay).toBe(true);
    expect(emailFeatures("jane@gmail.com").relay).toBe(false);
  });

  test("random relay local parts don't count as generated", () => {
    expect(emailFeatures("qxzvbnrtkp@privaterelay.appleid.com").generated).toBe(
      false,
    );
    expect(emailFeatures("qxzvbnrtkp@acme-shop.net").generated).toBe(true);
  });
});

describe("email config", () => {
  test("fills defaults and drops bad values", () => {
    const c = emailConfig({
      disposable: "block",
      relay: "nope",
      allowDomains: ["Acme.com", "@corp.acme.com", "not a domain", "acme.com"],
      aliasWindow: "1y",
    });
    expect(c.disposable).toBe("block");
    expect(c.relay).toBe("flag");
    expect(c.subaddress).toBe("off");
    expect(c.alias).toBe("challenge");
    expect(c.allowDomains).toEqual(["acme.com", "corp.acme.com"]);
    expect(c.aliasWindow).toBe("24h");
    expect(c.onLogin).toBe(false);
    for (const w of ["1h", "12h", "3d", "30d", "720h"])
      expect(emailConfig({ aliasWindow: w }).aliasWindow).toBe(w);
    for (const w of ["0h", "31d", "721h", "7", ""])
      expect(emailConfig({ aliasWindow: w }).aliasWindow).toBe("24h");
  });
});

describe("email checks", () => {
  test("defaults ask for a code on temporary signups and never block", () => {
    const r = evaluateAccount("signup", { ...quiet, email_disposable: true });
    expect(r).toEqual({ verdict: "challenge", reasons: ["email_disposable"] });
    const relay = evaluateAccount("signup", { ...quiet, email_relay: true });
    expect(relay.verdict).toBe("allow");
    for (const fact of [
      "email_invalid",
      "email_unreachable",
      "email_generated",
      "email_low_quality",
      "email_subaddress",
      "email_relay",
    ])
      expect(
        evaluateAccount("signup", { ...quiet, [fact]: true }).verdict,
      ).toBe("allow");
    expect(
      evaluateAccount("signup", { ...quiet, email_fraudulent: true }).reasons,
    ).toEqual(["email_fraudulent"]);
  });

  test("block only comes from the operator", () => {
    const r = evaluateAccount(
      "signup",
      { ...quiet, email_disposable: true },
      { config: config({ disposable: "block" }) },
    );
    expect(r).toEqual({ verdict: "deny", reasons: ["email_disposable"] });
  });

  test("actions apply to logins only when asked", () => {
    const s = { ...quiet, email_disposable: true };
    expect(evaluateAccount("login", s).verdict).toBe("allow");
    expect(
      evaluateAccount("login", s, { config: config({ onLogin: true }) })
        .reasons,
    ).toEqual(["email_disposable"]);
  });

  test("allowed domains skip every check, blocked domains count as temporary", () => {
    const own = {
      ...quiet,
      email_domain: "mail.acme.com",
      email_disposable: true,
      email_generated: true,
    };
    const c = config({ allowDomains: ["acme.com"] });
    expect(evaluateAccount("signup", own, { config: c }).verdict).toBe("allow");
    expect(emailChecks("signup", own, c.email).off).toContain(
      "generated_email",
    );
    const blocked = evaluateAccount(
      "signup",
      { ...quiet, email_domain: "rotating.example" },
      { config: config({ blockDomains: ["rotating.example"] }) },
    );
    expect(blocked.reasons).toEqual(["email_disposable"]);
  });

  test("alias reuse follows the configured window", () => {
    const s = {
      ...quiet,
      email_alias_accounts_24h: 0,
      email_alias_accounts_7d: 1,
    };
    expect(evaluateAccount("signup", s).reasons).toEqual([]);
    expect(
      evaluateAccount("signup", s, { config: config({ aliasWindow: "7d" }) })
        .reasons,
    ).toEqual(["email_alias_reuse"]);
    const flagged = emailChecks(
      "signup",
      s,
      emailConfig({ aliasWindow: "7d", alias: "flag" }),
    );
    expect(flagged.reasons).toEqual([]);
    expect(flagged.signals).toEqual(["multiple_aliases_per_email"]);
  });

  test("off drops the signal, flag keeps it", () => {
    const s = { ...quiet, email_relay: true, email_subaddress: true };
    const defaults = emailChecks("signup", s, emailConfig());
    expect(defaults.signals).toEqual(["relay_email"]);
    expect(defaults.off).toContain("subaddressed_email");
    const quietRelay = emailChecks("signup", s, emailConfig({ relay: "off" }));
    expect(quietRelay.off).toContain("relay_email");
    expect(castleSignals(s)).toContain("relay_email");
  });
});

const REDIS_URL = process.env.REDIS_URL || process.env.VALKEY_URL;
let redisAvailable = false;
try {
  if (REDIS_URL) {
    await new RedisClient(REDIS_URL).send("PING", []);
    redisAvailable = true;
  }
} catch {}

if (!redisAvailable) {
  test.skip("email store checks skipped (no redis)", () => {});
} else {
  const { db } = await import("../src/db.js");
  const { domainClass, fraudulentDomain, noteDomainOutcome } = await import(
    "../src/account/email.js"
  );
  const { resolveIdentity } = await import("../src/account/identity.js");
  const { accountSignals, recordAttempt } = await import(
    "../src/account/store.js"
  );
  const tag = Math.random().toString(16).slice(2, 10);
  const SK = `mail${tag}`;
  const dom = (name) => `${name}-${tag}.example.net`;
  const listKey = "list:l_disposable:items";
  const listed = [dom("a"), dom("b"), dom("c")];
  const hosts = [`mx.${tag}.rotating.example.org`];

  afterAll(async () => {
    const keys = [...((await db.send("KEYS", [`*${tag}*`])) ?? [])];
    if (keys.length) await db.send("DEL", keys);
    await db.send("HDEL", [listKey, ...listed.map((d) => `email_domain:${d}`)]);
  });

  describe("domain classes", () => {
    test("a domain on the list is disposable", async () => {
      await db.send("HSET", [listKey, `email_domain:${listed[0]}`, '{"e":0}']);
      expect(await domainClass(`in.${listed[0]}`)).toMatchObject({
        disposable: true,
        mx: false,
      });
    });

    test("a known temp-mail mail server makes a fresh domain disposable", async () => {
      await db.send("SET", [`emxh:${dom("fresh")}`, "mail.mailinator.com"]);
      expect(await domainClass(dom("fresh"))).toEqual({
        disposable: true,
        relay: false,
        mx: true,
      });
    });

    test("a mail server learns from three listed domains", async () => {
      await db.send("SET", [`emxh:${dom("new")}`, hosts[0]]);
      await db.send("SADD", [`emxd:${hosts[0]}`, listed[0], listed[1]]);
      expect((await domainClass(dom("new"))).disposable).toBe(false);
      await db.send("SADD", [`emxd:${hosts[0]}`, listed[2]]);
      expect((await domainClass(dom("new"))).disposable).toBe(true);
    });

    test("a learned mail server never marks the domain it belongs to", async () => {
      const own = dom("corp");
      const host = `mx.${own}`;
      await db.send("SADD", [`emxd:${host}`, ...listed]);
      await db.send("SET", [`emxh:${own}`, host]);
      await db.send("SET", [`emxh:${dom("guest")}`, host]);
      expect((await domainClass(own)).disposable).toBe(false);
      expect((await domainClass(dom("guest"))).disposable).toBe(true);
    });

    test("shared mail hosts never count, relay mail servers mark relays", async () => {
      const shared = "route1.mx.cloudflare.net";
      await db.send("SADD", [`emxd:${shared}`, ...listed]);
      await db.send("SET", [`emxh:${dom("cf")}`, shared]);
      expect((await domainClass(dom("cf"))).disposable).toBe(false);
      await db.send("DEL", [`emxd:${shared}`]);
      await db.send("SET", [`emxh:${dom("sl")}`, "mx1.simplelogin.co"]);
      expect(await domainClass(dom("sl"))).toMatchObject({
        relay: true,
        disposable: false,
      });
      expect((await domainClass("duck.com")).relay).toBe(true);
      expect((await domainClass("gmail.com")).disposable).toBe(false);
    });
  });

  describe("fraudulent domains", () => {
    const today = () => Math.floor(Date.now() / 86_400_000);
    const learn = async (sk, domain, n = 30) => {
      for (let i = 0; i < n; i++) {
        await db.send("DEL", [`emrepc:${sk}:${domain}`]);
        await noteDomainOutcome(sk, domain, true, Date.now(), {
          mailbox: `m${i}`,
          range: `10.0.${i}`,
        });
      }
    };

    test("a public suffix never gets listed and never matches", async () => {
      await learn("p_frd_a", "co.uk");
      expect(await db.send("EXISTS", [`emrep:p_frd_a:co.uk:${today()}`])).toBe(
        0,
      );
      await db.send("HSET", [
        "list:frd_p_frd_a:items",
        "email_domain:co.uk",
        '{"e":0}',
      ]);
      expect(await fraudulentDomain("p_frd_a", "bbc.co.uk")).toBe(false);
      await db.send("HSET", [
        "list:frd_p_frd_a:items",
        "email_domain:scam.co.uk",
        '{"e":0}',
      ]);
      expect(await fraudulentDomain("p_frd_a", "mail.scam.co.uk")).toBe(true);
    });

    test("one project's bad signups only list the domain for that project", async () => {
      await learn("p_frd_b", "spam-farm.example");
      expect(await fraudulentDomain("p_frd_b", "spam-farm.example")).toBe(true);
      expect(await fraudulentDomain("p_frd_c", "spam-farm.example")).toBe(
        false,
      );
      expect(await db.send("EXISTS", ["list:frd_p_frd_b"])).toBe(1);
      expect(await db.send("EXISTS", ["list:frd_p_frd_c"])).toBe(0);
    });
  });

  describe("mailbox reuse", () => {
    test("counts other addresses of one mailbox, not retries", async () => {
      const first = await resolveIdentity(SK, {
        identifier: `jane.doe${tag}+a@gmail.com`,
      });
      const again = await resolveIdentity(SK, {
        identifier: `jane.doe${tag}+a@gmail.com`,
      });
      const other = await resolveIdentity(SK, {
        identifier: `janedoe${tag}+b@googlemail.com`,
      });
      expect(other.canonical).toBe(first.canonical);
      await recordAttempt(SK, first, null, { event: "signup" });
      const retry = await accountSignals(SK, again, null);
      expect(retry.email_alias_accounts_24h).toBe(0);
      const reuse = await accountSignals(SK, other, null);
      expect(reuse.email_alias_accounts_24h).toBe(1);
      expect(reuse.email_alias_accounts_30d).toBe(1);
      const later = (at, window) =>
        accountSignals(SK, other, null, null, Date.now() + at, window);
      const HOUR = 3_600_000;
      expect((await later(2 * HOUR, "3h")).email_alias_accounts_3h).toBe(1);
      expect((await later(4 * HOUR, "3h")).email_alias_accounts_3h).toBe(0);
      expect(reuse.email_subaddress).toBe(true);
    });
  });
}
