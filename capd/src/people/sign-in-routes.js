import { randomBytes } from "node:crypto";
import { Elysia, t } from "elysia";
import { db, incrWithTtl } from "#db";
import { defer } from "#platform";
import { record, recordSignIn, resolveActor } from "../audit.js";
import {
  clientOf,
  createSession,
  holdSignIn,
  passFirstStep,
  proxyOnly,
  readStep,
  signInFailed,
  signInPassed,
  useStep,
} from "../auth.js";
import { sourceOf } from "../events/context.js";
import { mailReady, sendMail } from "../mail/index.js";
import { noticePage } from "../notice-page.js";
import { publicOrigin } from "../oauth.js";
import { missesProxy } from "../proxy-auth.js";
import valkeyRateLimit from "../ratelimit.js";
import { tokenId } from "../secret-hash.js";
import {
  checkPasskey,
  claimPasskey,
  newChallenge,
  registerPasskey,
} from "./passkeys.js";
import {
  checkPassword,
  hashPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
} from "./password.js";
import {
  connectProvider,
  finishProvider,
  personFor,
  startProvider,
  takeState,
} from "./providers.js";
import { publicProvider, signInSettings } from "./sign-in-settings.js";
import {
  cleanEmail,
  endSessions,
  getPerson,
  makeLink,
  makeMailCode,
  personByEmail,
  readLink,
  updatePerson,
  useLink,
  useMailCode,
} from "./store.js";
import {
  checkTwoFactor,
  codeError,
  hasAppCodes,
  newMailCode,
} from "./two-factor.js";

const EMAILS_PER_ADDRESS = 5;
const EMAILS_PER_CLIENT = 20;
const HOUR = 3600;

const fail = (set, status, error, extra) => {
  set.status = status;
  return { success: false, error, ...extra };
};

export const originOf = async (request) =>
  (await signInSettings()).url || publicOrigin(request);

export async function signInOptions(request) {
  const [settings, proxyOnly, email] = await Promise.all([
    signInSettings(),
    missesProxy(request),
    mailReady(),
  ]);
  const providers = settings.providers
    .filter((p) => !p.off)
    .map(publicProvider);
  const magicLinks = settings.magicLinks && email && !!settings.url;
  const userMethods =
    settings.password ||
    settings.passkeys ||
    magicLinks ||
    providers.length > 0;
  return {
    mode: userMethods ? "people" : "key",
    userMethods,
    adminKey: settings.adminKey,
    password: settings.password,
    passkeys: settings.passkeys,
    magicLinks,
    resets: settings.password && email && !!settings.url,
    providers,
    proxyOnly,
  };
}

const allowed = async (set, request, method) => {
  const refused = await proxyOnly(set, request);
  if (refused) return refused;
  const options = await signInOptions(request);
  if (method && !options[method])
    return fail(set, 403, "This way of signing in is turned off.");
};

const wrong = async (set, request, srv, attempt, error) => {
  await signInFailed(request, srv, attempt);
  return fail(set, 401, error);
};

const TURNED_OFF = "This user is turned off";
const DEAD_LINK = {
  summary: "opened a link that no longer works",
  reason: "The link expired or was already used",
};

const wrongCode = async (
  set,
  request,
  srv,
  { id, person, method, mailScope },
  code,
) => {
  const answer = await checkTwoFactor(id, code, mailScope);
  if (answer.ok) return;
  if (!answer.limited)
    await signInFailed(request, srv, {
      person,
      name: method,
      method,
      reason: "Wrong two-factor code",
    });
  return fail(set, ...codeError(answer));
};

export const passwordProblem = (password) =>
  password.length < PASSWORD_MIN
    ? `Use at least ${PASSWORD_MIN} characters.`
    : password.length > PASSWORD_MAX
      ? `Use at most ${PASSWORD_MAX} characters.`
      : null;

export const passkeyBody = t.Object({
  id: t.String({ maxLength: 1400 }),
  name: t.Optional(t.String({ maxLength: 60 })),
  response: t.Record(t.String(), t.Any()),
});

export const registrationOptions = async (person, origin, purpose) => ({
  challenge: await newChallenge(purpose),
  rp: { name: "Cap", id: new URL(origin).hostname },
  user: {
    id: Buffer.from(person.id).toString("base64url"),
    name: person.email,
    displayName: person.name || person.email,
  },
  pubKeyCredParams: [-7, -8, -257].map((alg) => ({ type: "public-key", alg })),
  excludeCredentials: person.passkeys.map(({ id }) => ({
    type: "public-key",
    id,
  })),
  authenticatorSelection: {
    residentKey: "required",
    requireResidentKey: true,
    userVerification: "required",
  },
  attestation: "none",
  timeout: 300_000,
});

export const invitePath = (token) => `/join#${token}`;

const LINK_MAIL = {
  magic: {
    path: (token) => `/link#${token}`,
    subject: "Sign in to Cap",
    lines: ["Use this link to sign in to your Cap dashboard."],
    label: "Sign in",
    footer:
      "It works once and expires in 15 minutes. If you didn't ask for it, you can ignore this email.",
  },
  reset: {
    path: invitePath,
    subject: "Set a new Cap password",
    lines: ["Use this link to set a new password for your Cap dashboard."],
    label: "Set a password",
    footer:
      "The link works once and expires in an hour. If you didn't ask for it, you can ignore this email.",
  },
  invite: {
    path: invitePath,
    subject: "You're invited to a Cap dashboard",
    lines: ["You've been invited to a Cap dashboard."],
    label: "Accept the invite",
    footer: "The link works once and expires in 7 days.",
  },
};

export async function mailLink(person, kind, origin, by) {
  const { path, subject, lines, label, footer } = LINK_MAIL[kind];
  const token = await makeLink(person, kind);
  await sendMail({
    to: person.email,
    subject,
    lines: by ? [`${by} invited you to a Cap dashboard.`] : lines,
    button: { label, url: `${origin}${path(token)}` },
    footer,
  });
}

async function mailSignIn(person, ticket, origin) {
  const { path, subject, label, footer } = LINK_MAIL.magic;
  const { token, code } = await makeMailCode(person, ticket);
  await sendMail({
    to: person.email,
    subject,
    lines: [
      `Your sign-in code is ${code}.`,
      "Enter it where you asked for it, or open this link instead.",
    ],
    button: { label, url: `${origin}${path(token)}` },
    footer,
  });
}

export async function mailSecondStep(set, person, scope) {
  if (!(await mailReady()))
    return fail(
      set,
      409,
      "This server can't send email right now. Use a recovery code.",
    );
  const code = await newMailCode(person.id, scope);
  if (!code)
    return fail(
      set,
      429,
      "Too many codes sent. Use the newest one or a recovery code.",
    );
  try {
    await sendMail({
      to: person.email,
      subject: "Your Cap security code",
      lines: [
        `Your security code is ${code}.`,
        "Enter it where you asked for it.",
      ],
      footer:
        "It works once and expires in 10 minutes. If you didn't ask for it, someone may know your password, so change it.",
    });
  } catch {
    return fail(set, 502, "Couldn't send the code. Try again.");
  }
  return { success: true, email: person.email };
}

export const tooManyEmails = async (email, client) => {
  const hour = Math.floor(Date.now() / (HOUR * 1000));
  const [address, sender] = await Promise.all([
    incrWithTtl(`auth:mails:${tokenId(email)}:${hour}`, HOUR + 1),
    client ? incrWithTtl(`auth:mails:ip:${client}:${hour}`, HOUR + 1) : 0,
  ]);
  return address > EMAILS_PER_ADDRESS || sender > EMAILS_PER_CLIENT;
};

const COOKIE = "cap_signin";

export const keepState = (cookie, state, origin) =>
  cookie[COOKIE].set({
    value: state,
    path: "/auth",
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https:"),
    maxAge: 600,
  });

export const signInRoutes = new Elysia({
  prefix: "/auth",
  detail: { hide: true },
})
  .use(valkeyRateLimit({ duration: 20_000, max: 60 }))
  .onBeforeHandle(({ set }) => {
    set.headers["cache-control"] = "no-store";
    set.headers["referrer-policy"] = "no-referrer";
  })
  .get("/options", ({ request }) => signInOptions(request))
  .post(
    "/password",
    async ({ body, set, cookie, request, server: srv }) => {
      const refused = await allowed(set, request, "password");
      if (refused) return refused;
      const email = cleanEmail(body.email);
      const key = tokenId(email ?? "");
      const { client } = clientOf(request, srv);
      const held = await holdSignIn(set, client, key);
      if (held) return held;
      const person = email && (await personByEmail(email));
      const right = await checkPassword(body.password, person?.password);
      if (!right || person.disabled)
        return wrong(
          set,
          request,
          srv,
          {
            key,
            person,
            name: email,
            method: "Password",
            reason: !person
              ? "No user has this email"
              : right
                ? TURNED_OFF
                : "Wrong password",
          },
          "That email and password don't match.",
        );
      await signInPassed(request, client, key);
      return passFirstStep(cookie, request, srv, {
        method: "Password",
        person,
      });
    },
    {
      body: t.Object({
        email: t.String({ maxLength: 254 }),
        password: t.String({ maxLength: PASSWORD_MAX }),
      }),
    },
  )
  .post(
    "/email",
    async ({ body, set, request, server: srv }) => {
      const refused = await allowed(
        set,
        request,
        body.reset ? "resets" : "magicLinks",
      );
      if (refused) return refused;
      const email = cleanEmail(body.email);
      if (!email) return fail(set, 400, "Enter your email address.");
      const { client } = clientOf(request, srv);
      if (await tooManyEmails(email, client)) {
        set.headers["retry-after"] = String(HOUR);
        return fail(set, 429, "Too many emails. Try again in an hour.");
      }
      const { url } = await signInSettings();
      const token = randomBytes(32).toString("base64url");
      const from = await sourceOf(request, srv);
      const send = async () => {
        const person = await personByEmail(email);
        const refusal = !person
          ? "No user has this email, so nothing was sent"
          : person.disabled && TURNED_OFF;
        await recordSignIn({
          summary: body.reset
            ? "asked for an email to reset their password"
            : "asked for a sign-in email",
          person,
          name: email,
          from,
          ...(refusal && { failed: true, detail: { reason: refusal } }),
        });
        if (refusal) return;
        if (body.reset) await mailLink(person, "reset", url);
        else await mailSignIn(person, token, url);
      };
      const sending = send().catch((e) =>
        console.warn("[cap] sending a sign-in email:", e.message),
      );
      defer(sending);
      return { success: true, ...(!body.reset && { step: "email", token }) };
    },
    {
      body: t.Object({
        email: t.String({ maxLength: 254 }),
        reset: t.Optional(t.Boolean()),
      }),
    },
  )
  .post(
    "/email/code",
    async ({ body, set, cookie, request, server: srv }) => {
      const refused = await allowed(set, request, "magicLinks");
      if (refused) return refused;
      const { client } = clientOf(request, srv);
      const held = await holdSignIn(set, client);
      if (held) return held;
      const { person, limited } = await useMailCode(body.token, body.code);
      if (limited)
        return fail(
          set,
          429,
          "Too many tries. Go back and ask for a new code.",
        );
      if (!person)
        return wrong(
          set,
          request,
          srv,
          { method: "Email code", reason: "Wrong or expired code" },
          "That code didn't work. Use the one from the newest email.",
        );
      await signInPassed(request, client);
      return passFirstStep(cookie, request, srv, {
        method: "Email code",
        person,
      });
    },
    {
      body: t.Object({
        token: t.String({ maxLength: 64 }),
        code: t.String({ maxLength: 40 }),
      }),
    },
  )
  .post(
    "/link/read",
    async ({ body, set, request, server: srv }) => {
      const refused = await allowed(set, request);
      if (refused) return refused;
      const held = await holdSignIn(set, clientOf(request, srv).client);
      if (held) return held;
      const link = await readLink(body.token);
      if (!link || link.kind === "once")
        return wrong(
          set,
          request,
          srv,
          DEAD_LINK,
          "This link expired or was already used.",
        );
      const { password, passkeys, userMethods } = await signInOptions(request);
      const { person, kind } = link;
      return {
        success: true,
        kind,
        email: person.email,
        name: person.name,
        password,
        passkeys,
        ...(!userMethods && { closed: true }),
        passwordMin: PASSWORD_MIN,
        ...(kind !== "magic" && { code: await hasAppCodes(person.id) }),
        ...(kind !== "magic" &&
          passkeys && {
            passkey: await registrationOptions(
              person,
              await originOf(request),
              `join:${person.id}`,
            ),
          }),
      };
    },
    { body: t.Object({ token: t.String({ maxLength: 64 }) }) },
  )
  .post(
    "/link",
    async ({ body, set, cookie, request, server: srv }) => {
      const refused = await allowed(set, request);
      if (refused) return refused;
      const { client } = clientOf(request, srv);
      const held = await holdSignIn(set, client);
      if (held) return held;
      const expired = () =>
        wrong(
          set,
          request,
          srv,
          DEAD_LINK,
          "This link expired or was already used.",
        );
      const link = await readLink(body.token);
      if (!link || !!body.once !== (link.kind === "once")) return expired();
      const options = await signInOptions(request);

      if (link.kind === "once") {
        const browser = cookie[COOKIE]?.value;
        if (!browser || link.browser !== tokenId(String(browser)))
          return expired();
        if (!(await useLink(body.token))) return expired();
        cookie[COOKIE].remove();
        await signInPassed(request, client);
        return passFirstStep(cookie, request, srv, {
          method: link.method,
          person: link.person,
        });
      }

      if (link.kind === "magic") {
        if (!options.magicLinks)
          return fail(set, 403, "This way of signing in is turned off.");
        if (!(await useLink(body.token))) return expired();
        await signInPassed(request, client);
        return passFirstStep(cookie, request, srv, {
          method: "Email link",
          person: link.person,
        });
      }

      const { person } = link;
      const patch = { ...(body.name?.trim() && { name: body.name.trim() }) };
      const asksCode = await hasAppCodes(person.id);
      let method;
      if (body.passkey) {
        if (!options.passkeys)
          return fail(set, 403, "Passkeys are turned off.");
        if (asksCode) {
          const bad = await wrongCode(
            set,
            request,
            srv,
            { id: person.id, person },
            body.code,
          );
          if (bad) return bad;
        }
        const made = await registerPasskey(body.passkey, {
          purpose: `join:${person.id}`,
          origin: await originOf(request),
        });
        if (made.error) return fail(set, 400, made.error);
        if (!(await useLink(body.token))) return expired();
        if (!(await claimPasskey(made.passkey.id, person.id)))
          return fail(set, 409, "This passkey is already in use.");
        patch.passkeys = [...person.passkeys, made.passkey];
        method = "Passkey";
      } else {
        if (!options.password)
          return fail(set, 403, "Passwords are turned off.");
        const problem = passwordProblem(body.password ?? "");
        if (problem) return fail(set, 400, problem);
        if (asksCode) {
          const bad = await wrongCode(
            set,
            request,
            srv,
            { id: person.id, person },
            body.code,
          );
          if (bad) return bad;
        }
        const password = await hashPassword(body.password);
        if (!(await useLink(body.token))) return expired();
        patch.password = password;
        method = "Password";
      }
      const saved = await updatePerson(person, patch);
      await db.send("HINCRBY", [`person:${person.id}`, "gen", "1"]);
      await endSessions(person.id);
      await signInPassed(request, client);
      return createSession(cookie, request, srv, {
        method,
        person: saved,
        joined: link.kind,
        checked: asksCode,
      });
    },
    {
      body: t.Object({
        token: t.String({ maxLength: 64 }),
        once: t.Optional(t.Boolean()),
        name: t.Optional(t.String({ maxLength: 80 })),
        code: t.Optional(t.String({ maxLength: 40 })),
        password: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        passkey: t.Optional(passkeyBody),
      }),
    },
  )
  .post(
    "/code",
    async ({ body, set, cookie, request, server: srv }) => {
      const refused = await allowed(set, request);
      if (refused) return refused;
      const { client } = clientOf(request, srv);
      const held = await holdSignIn(set, client);
      if (held) return held;
      const expired = () =>
        fail(set, 410, "This sign-in expired. Sign in again.");
      const step = await readStep(body.token);
      if (!step) return expired();
      const bad = await wrongCode(
        set,
        request,
        srv,
        {
          ...step,
          mailScope: step.ways?.includes("email") && body.token,
        },
        body.code,
      );
      if (bad) return bad;
      if (!(await useStep(body.token))) return expired();
      await signInPassed(request, client);
      return createSession(cookie, request, srv, {
        method: step.method,
        person: step.person,
        checked: true,
      });
    },
    {
      body: t.Object({
        token: t.String({ maxLength: 64 }),
        code: t.String({ maxLength: 40 }),
      }),
    },
  )
  .post(
    "/code/email",
    async ({ body, set, request, server: srv }) => {
      const refused = await allowed(set, request);
      if (refused) return refused;
      const held = await holdSignIn(set, clientOf(request, srv).client);
      if (held) return held;
      const step = await readStep(body.token);
      if (!step?.ways?.includes("email"))
        return fail(set, 410, "This sign-in expired. Sign in again.");
      return mailSecondStep(set, step.person, body.token);
    },
    { body: t.Object({ token: t.String({ maxLength: 64 }) }) },
  )
  .post("/passkey/options", async ({ set, request }) => {
    const refused = await allowed(set, request, "passkeys");
    if (refused) return refused;
    return {
      challenge: await newChallenge("sign-in"),
      rpId: new URL(await originOf(request)).hostname,
      userVerification: "required",
      timeout: 300_000,
    };
  })
  .post(
    "/passkey",
    async ({ body, set, cookie, request, server: srv }) => {
      const refused = await allowed(set, request, "passkeys");
      if (refused) return refused;
      const { client } = clientOf(request, srv);
      const held = await holdSignIn(set, client);
      if (held) return held;
      const found = await checkPasskey(body, {
        origin: await originOf(request),
        findPerson: getPerson,
      });
      if (!found || found.person.disabled)
        return wrong(
          set,
          request,
          srv,
          {
            person: found?.person,
            method: "Passkey",
            reason: found ? TURNED_OFF : "Cap doesn't know this passkey",
          },
          "This passkey can't sign in here.",
        );
      const person = await updatePerson(found.person, {
        passkeys: found.passkeys,
      });
      await signInPassed(request, client);
      const who = { method: "Passkey", person };
      return person.codeAlways
        ? passFirstStep(cookie, request, srv, who)
        : createSession(cookie, request, srv, who);
    },
    { body: passkeyBody },
  )
  .get("/provider/:id", async ({ params, set, cookie, request, path }) => {
    const { providers } = await signInSettings();
    const provider = providers.find((p) => p.id === params.id && !p.off);
    const refused = await allowed(set, request);
    if (refused || !provider)
      return noticePage(set, {
        title: "This way of signing in is turned off",
        text: refused?.error ?? "Go back and pick another one.",
        path,
        home: true,
      });
    try {
      const origin = await originOf(request);
      const { url, state } = await startProvider(provider, origin);
      keepState(cookie, state, origin);
      set.status = 302;
      set.headers.location = url;
      return "";
    } catch (e) {
      set.status = 502;
      return noticePage(set, {
        title: `Couldn't reach ${provider.name}`,
        text: `${provider.name} ${e.message}.`,
        path,
        home: true,
      });
    }
  })
  .get(
    "/provider/:id/callback",
    async ({ params, query, set, cookie, request, server: srv, path }) => {
      const refuse = (title, text, status = 403) => {
        set.status = status;
        return noticePage(set, { title, text, path, home: true });
      };
      const expired = () =>
        refuse("This sign-in expired", "Go back and sign in again.", 400);
      const refused = await allowed(set, request);
      if (refused)
        return refuse("This way of signing in is turned off", refused.error);
      if (!query.state || cookie[COOKIE]?.value !== query.state)
        return expired();
      const held = await takeState(query.state);
      const { providers } = await signInSettings();
      const provider = providers.find((p) => p.id === params.id && !p.off);
      if (!provider || held?.provider !== provider.id || !query.code)
        return expired();
      let who;
      try {
        who = await finishProvider(provider, query.code, held);
      } catch (e) {
        console.warn(`[cap] signing in with ${provider.name}: ${e.message}`);
        await recordSignIn({
          summary: `failed to sign in with ${provider.name}`,
          failed: true,
          from: await sourceOf(request, srv),
          detail: { reason: `${provider.name} ${e.message}` },
        });
        return refuse(
          `Signing in with ${provider.name} failed`,
          `${provider.name} ${e.message}.`,
          502,
        );
      }
      if (held.link) {
        cookie[COOKIE].remove();
        const { person: id, gen, session } = held.link;
        const [person, alive] = await Promise.all([
          getPerson(id),
          db.exists(`session:${session}`),
        ]);
        if (!alive || !person || person.disabled || person.gen !== gen)
          return expired();
        const problem = await connectProvider(provider, who, person);
        if (problem)
          return refuse(
            `Couldn't connect ${provider.name}`,
            problem === "taken"
              ? `Another user already signs in with this ${provider.name} account.`
              : `You already connected a different ${provider.name} account. Disconnect it first.`,
            409,
          );
        await record({
          kind: "access",
          summary: `connected ${provider.name} to their account`,
          actor: await resolveActor({
            type: "dashboard",
            person: id,
            session,
          }),
          from: await sourceOf(request, srv),
        });
        set.status = 302;
        set.headers.location = `${held.origin}/settings/profile`;
        return "";
      }
      const person = await personFor(provider, who);
      if (!person || person.disabled) {
        await signInFailed(request, srv, {
          person,
          name: who.email || who.name,
          method: provider.name,
          reason: person ? TURNED_OFF : "Nobody invited them",
        });
        return refuse(
          "You don't have access to this dashboard",
          "Ask the person who runs it to invite you, with the email address you signed in with.",
        );
      }
      const browser = randomBytes(24).toString("base64url");
      const token = await makeLink(person, "once", {
        browser: tokenId(browser),
        method: provider.name,
      });
      cookie[COOKIE].set({
        value: browser,
        path: "/auth",
        httpOnly: true,
        sameSite: "lax",
        secure: held.origin.startsWith("https:"),
        maxAge: 60,
      });
      set.status = 302;
      set.headers.location = `${held.origin}/link?signed-in#${token}`;
      return "";
    },
    {
      query: t.Object({
        state: t.Optional(t.String({ maxLength: 100 })),
        code: t.Optional(t.String({ maxLength: 4000 })),
      }),
    },
  );
