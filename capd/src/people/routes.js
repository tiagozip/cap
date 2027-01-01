import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { Elysia, t } from "elysia";
import { db, incrWithTtl } from "#db";
import {
  describeProject,
  isEmptyProject,
  projectExists,
} from "../account/projects.js";
import { adminOperation, agentAllowed } from "../agent-access.js";
import { authBeforeHandle, clientOf } from "../auth.js";
import { scopeGuard } from "../guards.js";
import {
  cleanMail,
  mailReady,
  publicMail,
  saveMail,
  sendMail,
} from "../mail/index.js";
import { publicOrigin } from "../oauth.js";
import { proxyAuthSettings, signsPeopleIn } from "../proxy-auth.js";
import valkeyRateLimit from "../ratelimit.js";
import { sameHex, tokenId } from "../secret-hash.js";
import { AREAS, accessOf, cleanAccess, cleanGrant, ROLES } from "./access.js";
import { rememberBrowsers } from "./alerts.js";
import {
  claimPasskey,
  dropPasskey,
  publicPasskey,
  registerPasskey,
} from "./passkeys.js";
import {
  checkPassword,
  hashPassword,
  PASSWORD_MAX,
  PASSWORD_MIN,
} from "./password.js";
import {
  discover,
  linkedProviders,
  startProvider,
  unlinkPersonProvider,
  unlinkProvider,
} from "./providers.js";
import {
  invitePath,
  keepState,
  mailLink,
  mailSecondStep,
  originOf,
  passkeyBody,
  passwordProblem,
  registrationOptions,
  signInOptions,
  tooManyEmails,
} from "./sign-in-routes.js";
import {
  cleanOrigin,
  hasUserMethods,
  isLoopback,
  KEY_USES,
  PROVIDER_TYPES,
  providerSecret,
  publicProvider,
  saveSignInSettings,
  sealProviderSecret,
  signInSettings,
} from "./sign-in-settings.js";
import {
  apiKeysOf,
  appsOf,
  cancelLinks,
  canSignIn,
  cleanEmail,
  createPerson,
  deletePerson,
  endSessions,
  getPerson,
  listPeople,
  makeLink,
  managesAllOf,
  managesAny,
  managesEverything,
  managesProject,
  otherAdmins,
  personByEmail,
  seenTimes,
  updatePerson,
} from "./store.js";
import {
  ADMIN_KEY_ID,
  checkTwoFactor,
  codeError,
  dropSecondStep,
  dropTwoFactor,
  finishEmailCodes,
  finishTwoFactor,
  hasAppCodes,
  hasEmailCodes,
  hasTwoFactor,
  newRecoveryCodes,
  startTwoFactor,
  twoFactorState,
} from "./two-factor.js";

const FRESH_MS = 15 * 60_000;

const fail = (set, status, error, extra) => {
  set.status = status;
  return { success: false, error, ...extra };
};

const dashboardAccess = async (ctx) => {
  const { actor, scope, route, request, set } = ctx;
  if (actor?.type === "dashboard") return;
  if (
    !adminOperation(route) ||
    !agentAllowed(
      actor,
      scope,
      process.env.MCP_ADMIN_IDS,
      request.method !== "GET",
    )
  )
    return fail(
      set,
      403,
      "Use a dashboard session or an explicitly authorized admin connection.",
    );
  if (actor.person) {
    ctx.person = await getPerson(actor.person);
    if (!ctx.person?.admin || ctx.person.disabled)
      return fail(set, 403, "Only instance admins can do this.");
  }
  if (
    (request.method === "POST" &&
      (route === "/server/people" || route.endsWith("/link"))) ||
    (request.method === "PUT" && route === "/server/settings/email")
  ) {
    if (!(await signInSettings()).url)
      return fail(
        set,
        409,
        "Set the public dashboard URL in sign-in settings first.",
      );
  }
};

const adminOnly = ({ person, set }) => {
  if (person && !person.admin)
    return fail(set, 403, "Only instance admins can do this.", {
      code: "NO_ACCESS",
    });
};

const managerOf = (person) => (person && !person.admin ? person : null);

const managersOnly = ({ person, set }) => {
  if (!managesAny(managerOf(person)))
    return fail(set, 403, "Only admins can manage people.", {
      code: "NO_ACCESS",
    });
};

const sessionOf = async ({ actor }) =>
  JSON.parse((await db.get(`session:${actor.session}`)) ?? "{}");

const grantSchema = t.Object({
  role: t.Union(ROLES.map((r) => t.Literal(r))),
  areas: t.Optional(
    t.Object({
      ...Object.fromEntries(
        AREAS.map((a) => [
          a,
          t.Optional(t.Integer({ minimum: 0, maximum: 2 })),
        ]),
      ),
      personal: t.Optional(t.Boolean()),
      secrets: t.Optional(t.Boolean()),
    }),
  ),
  keys: t.Optional(t.Array(t.String({ maxLength: 64 }), { maxItems: 500 })),
});

const accessSchema = t.Object({
  all: t.Optional(t.Nullable(grantSchema)),
  projects: t.Optional(t.Record(t.String({ maxLength: 64 }), grantSchema)),
});

const projectThere = async (pid) =>
  (await projectExists(pid)) || (await isEmptyProject(pid));

const unknownProject = async (access) => {
  for (const pid of Object.keys(access.projects))
    if (!(await projectThere(pid))) return pid;
};

const mineOnly = (manager, access) => {
  if (!manager) return true;
  if (access.all && !managesEverything(manager)) return false;
  return Object.keys(access.projects).every((pid) =>
    managesProject(manager, pid),
  );
};

const describePerson = (person, manager, names) => {
  const visible = Object.entries(person.access.projects).filter(([pid]) =>
    managesProject(manager, pid),
  );
  return {
    id: person.id,
    name: person.name,
    email: person.email,
    admin: person.admin,
    disabled: person.disabled,
    created: person.created,
    joined: person.joined,
    invitedBy: names.get(person.invitedBy) ?? null,
    access: {
      all: person.access.all ?? null,
      projects: Object.fromEntries(visible),
    },
    editable: managesAllOf(manager, person),
  };
};

const seesPerson = (manager, person) =>
  !manager ||
  person.admin ||
  !!person.access.all ||
  Object.keys(person.access.projects).some((pid) =>
    managesProject(manager, pid),
  );

const keepsAnAdmin = async (person, set) => {
  if (!hasUserMethods(await signInSettings())) return;
  if (!person.admin || !canSignIn(person)) return;
  if ((await otherAdmins(person.id)).length) return;
  return fail(
    set,
    409,
    "This is the only instance admin who can sign in. Make someone else an instance admin first.",
  );
};

const inviteFor = async (person, ctx, kind) => {
  const origin = await originOf(ctx.request);
  const { url } = await signInSettings();
  const manager = managerOf(ctx.person);
  if (url && (await mailReady())) {
    try {
      await mailLink(
        person,
        kind,
        origin,
        kind === "invite" && (ctx.person?.name || ctx.person?.email),
      );
      return { sent: true };
    } catch (e) {
      if (manager)
        return {
          sent: false,
          problem: `Couldn't send the email: ${e.message}`,
        };
      return {
        sent: false,
        problem: `Couldn't send the email: ${e.message}`,
        link: `${origin}${invitePath(await makeLink(person, kind))}`,
      };
    }
  }
  return {
    sent: false,
    link: `${origin}${invitePath(await makeLink(person, kind))}`,
  };
};

const digest = (value) => createHash("sha256").update(value).digest();

const proveIt = async (ctx, password) => {
  const { person, set } = ctx;
  const session = await sessionOf(ctx);
  if (
    Date.now() - session.created < FRESH_MS &&
    (person || session.method === "Admin key")
  )
    return;
  if (!person) {
    if (timingSafeEqual(digest(password ?? ""), digest(process.env.ADMIN_KEY)))
      return;
    return fail(set, 403, "That isn't your admin key.", {
      code: "PASSWORD_NEEDED",
    });
  }
  if (!person.password)
    return fail(
      set,
      403,
      "Sign out and in again first, so Cap knows it's you.",
      { code: "SIGN_IN_AGAIN" },
    );
  if (!(await checkPassword(password ?? "", person.password)))
    return fail(set, 403, "That isn't your current password.", {
      code: "PASSWORD_NEEDED",
    });
};

const ownAccount = ({ person, set }) => {
  if (!person) return fail(set, 404, "You're signed in with the admin key.");
};

const visibleAccess = async (person, scope) => {
  if (!scope?.keyAccess) return null;
  return {
    keys: Object.fromEntries(scope.keyAccess),
    projects: Object.fromEntries(
      Object.entries(person.access.projects).map(([pid, grant]) => [
        pid,
        { ...accessOf(grant), role: grant.role },
      ]),
    ),
    all: person.access.all
      ? { ...accessOf(person.access.all), role: person.access.all.role }
      : null,
  };
};

const providerSchema = t.Object({
  id: t.Optional(t.String({ maxLength: 40 })),
  type: t.Union(PROVIDER_TYPES.map((p) => t.Literal(p))),
  name: t.Optional(t.String({ maxLength: 40 })),
  issuer: t.Optional(t.String({ maxLength: 300 })),
  clientId: t.String({ minLength: 1, maxLength: 300 }),
  clientSecret: t.Optional(t.String({ maxLength: 500 })),
  trustEmails: t.Optional(t.Boolean()),
  off: t.Optional(t.Boolean()),
  domains: t.Optional(
    t.Array(
      t.Object({ domain: t.String({ maxLength: 253 }), access: accessSchema }),
      { maxItems: 50 },
    ),
  ),
});

const publicSettings = async () => {
  const { providers, ...rest } = await signInSettings();
  return {
    ...rest,
    providers: providers.map(({ sealed, ...p }) => ({
      ...p,
      ready: providerSecret({ sealed }) !== null,
    })),
    emailReady: await mailReady(),
    admins: (await listPeople()).filter((p) => p.admin && canSignIn(p)).length,
  };
};

const NAMES = { google: "Google", github: "GitHub" };

async function cleanProvider(input, current) {
  const before = current.find((p) => p.id === input.id);
  const id =
    before?.id ??
    (current.some((p) => p.id === input.type) || input.type === "oidc"
      ? `${input.type}-${crypto.randomUUID().slice(0, 8)}`
      : input.type);
  const name = NAMES[input.type] ?? input.name?.trim();
  if (!name) return { error: "Give this provider a name." };
  const issuer = input.issuer?.trim().replace(/\/+$/, "");
  if (input.type === "oidc") {
    const origin = issuer && cleanOrigin(issuer);
    if (!origin || (origin.startsWith("http:") && !isLoopback(origin)))
      return { error: "Enter an issuer address that starts with https://" };
  }
  const moved =
    before &&
    (before.type !== input.type || (before.issuer ?? "") !== (issuer ?? ""));
  if (!input.clientSecret && (!before || moved))
    return { error: "Enter the client secret." };
  const domains = [];
  for (const { domain, access } of input.domains ?? []) {
    const clean = domain.trim().toLowerCase().replace(/^@/, "");
    if (!cleanEmail(`a@${clean}`))
      return { error: `${domain} isn't a domain.` };
    const granted = cleanAccess(access);
    if (!granted.all && !Object.keys(granted.projects).length)
      return { error: `Pick what people from ${clean} can open.` };
    domains.push({ domain: clean, access: granted });
  }
  const provider = {
    id,
    type: input.type,
    name,
    clientId: input.clientId.trim(),
    ...(input.type === "oidc" && { issuer }),
    ...(input.type === "oidc" && input.trustEmails && { trustEmails: true }),
    ...(input.off && { off: true }),
    domains,
    sealed: input.clientSecret
      ? sealProviderSecret(input.clientSecret.trim())
      : before.sealed,
  };
  if (input.type === "oidc" && (!before || moved)) {
    try {
      await discover(provider);
    } catch (e) {
      return { error: `Couldn't use ${issuer}. It ${e.message}.` };
    }
  }
  return { provider, moved };
}

const stillWorks = (settings, method, proxySignsIn) =>
  ({
    Password: settings.password,
    Passkey: settings.passkeys,
    "Email link": settings.magicLinks,
    "Email code": settings.magicLinks,
    "Sign-in proxy": proxySignsIn,
  })[method] ?? settings.providers.some((p) => p.name === method && !p.off);

const people = new Elysia({ prefix: "/people" })
  .onBeforeHandle(managersOnly)
  .get("", async ({ person, request }) => {
    const manager = managerOf(person);
    const all = await listPeople();
    const names = new Map(all.map((p) => [p.id, p.name || p.email]));
    const seen = await seenTimes(all.map((p) => p.id));
    return {
      people: await Promise.all(
        all
          .filter((p) => seesPerson(manager, p))
          .map(async (p) => ({
            ...describePerson(p, manager, names),
            picture: await pictureOf(p),
            twoFactor: await hasTwoFactor(p.id),
            passkey: p.passkeys.length > 0,
            seen: seen.get(p.id),
          })),
      ),
      emailReady: !!(await signInSettings()).url && (await mailReady()),
      signInOff: !(await signInOptions(request)).userMethods,
    };
  })
  .post(
    "",
    async (ctx) => {
      const { body, set, person } = ctx;
      const manager = managerOf(person);
      const email = cleanEmail(body.email);
      if (!email) return fail(set, 400, "Enter an email address.");
      const access = cleanAccess(body.access);
      if ((body.admin && manager) || !mineOnly(manager, access))
        return fail(
          set,
          403,
          "You can only invite people to projects you're an admin of.",
        );
      if (!body.admin && !access.all && !Object.keys(access.projects).length)
        return fail(set, 400, "Pick at least one project.");
      const missing = await unknownProject(access);
      if (missing) return fail(set, 404, `Unknown project: ${missing}`);
      const made = await createPerson({
        email,
        name: body.name?.trim() ?? "",
        admin: !!body.admin,
        access,
        invitedBy: person?.id,
      });
      if (made)
        return {
          success: true,
          id: made.id,
          ...(await inviteFor(made, ctx, "invite")),
        };
      const known = await personByEmail(email);
      if (!manager || !known || known.id === manager.id)
        return fail(set, 409, "Someone with this email already has access.");
      if (known.admin || known.access.all)
        return fail(
          set,
          409,
          "This person already has access to every project.",
        );
      const added = await updatePerson(known, {
        access: {
          ...known.access,
          projects: { ...known.access.projects, ...access.projects },
        },
      });
      added.gen = Number(await cancelLinks(added));
      return {
        success: true,
        id: added.id,
        added: true,
        sent: false,
        ...(!added.joined &&
          !added.disabled &&
          managesAllOf(manager, added) &&
          (await inviteFor(added, ctx, "invite"))),
      };
    },
    {
      body: t.Object({
        email: t.String({ maxLength: 254 }),
        name: t.Optional(t.String({ maxLength: 80 })),
        admin: t.Optional(t.Boolean()),
        access: t.Optional(accessSchema),
      }),
    },
  )
  .get("/:id", async ({ params, set, person }) => {
    if (managerOf(person))
      return fail(set, 403, "Only instance admins can do this.");
    const who = await getPerson(params.id);
    if (!who) return fail(set, 404, "Person not found");
    const inviter = who.invitedBy && (await getPerson(who.invitedBy));
    const names = new Map(
      inviter ? [[inviter.id, inviter.name || inviter.email]] : [],
    );
    const [picture, twoFactor, seen, { providers }, keys, apps] =
      await Promise.all([
        pictureOf(who),
        twoFactorState(who.id),
        seenTimes([who.id]),
        signInSettings(),
        apiKeysOf(who.id),
        appsOf(who.id),
      ]);
    return {
      ...describePerson(who, null, names),
      picture,
      twoFactor,
      seen: seen.get(who.id),
      hasPassword: !!who.password,
      passkeys: who.passkeys.map(publicPasskey),
      providers: await linkedProviders(who.id, providers),
      apiKeys: await Promise.all(
        keys.map(async (id) => {
          const [[name, created, readonly], used] = await Promise.all([
            db.hmget(`apikey:${id}`, ["name", "created", "readonly"]),
            db.hget("apikeys:used", id),
          ]);
          return {
            id,
            name,
            created: Number(created),
            used: Number(used) || null,
            readonly: readonly === "true",
          };
        }),
      ),
      apps: (
        await Promise.all(
          apps.map(async (id) =>
            JSON.parse((await db.get(`oauth:grant:${id}`)) ?? "null"),
          ),
        )
      )
        .filter(Boolean)
        .map(({ id, clientName, created, lastUsed, access }) => ({
          id,
          name: clientName,
          created,
          used: lastUsed ?? null,
          readonly: access === "read",
        })),
    };
  })
  .put(
    "/:id",
    async ({ params, body, set, person }) => {
      const manager = managerOf(person);
      const who = await getPerson(params.id);
      if (!who || !seesPerson(manager, who))
        return fail(set, 404, "Person not found");
      if (!managesAllOf(manager, who) || (manager && who.id === manager.id))
        return fail(set, 403, "You can't change this person.");
      if (manager && (body.admin !== undefined || body.email !== undefined))
        return fail(set, 403, "Only instance admins can do this.");
      const patch = {};
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.email !== undefined) {
        if (who.id === person?.id && cleanEmail(body.email) !== who.email)
          return fail(set, 403, "Use Your account to change your email.");
        patch.email = cleanEmail(body.email);
        if (!patch.email) return fail(set, 400, "Enter an email address.");
      }
      if (body.admin !== undefined) patch.admin = body.admin;
      if (body.disabled !== undefined) patch.disabled = body.disabled;
      if (body.access) {
        patch.access = cleanAccess(body.access);
        if (!mineOnly(manager, patch.access))
          return fail(
            set,
            403,
            "You can only give access to projects you're an admin of.",
          );
        const missing = await unknownProject(patch.access);
        if (missing) return fail(set, 404, `Unknown project: ${missing}`);
      }
      if (patch.admin === false || patch.disabled) {
        const refused = await keepsAnAdmin(who, set);
        if (refused) return refused;
      }
      const saved = await updatePerson(who, patch);
      if (!saved)
        return fail(set, 409, "Someone with this email already has access.");
      if (patch.email && patch.email !== who.email) {
        for (const login of await db.smembers(`person-logins:${who.id}`))
          await db.del(login);
        await db.del(`person-logins:${who.id}`);
      }
      const raised =
        patch.access ||
        patch.admin !== undefined ||
        patch.email ||
        patch.disabled;
      if (raised && (!patch.email || patch.email === who.email))
        await cancelLinks(who);
      if (patch.disabled) await endSessions(who.id);
      return { success: true };
    },
    {
      body: t.Object({
        name: t.Optional(t.String({ maxLength: 80 })),
        email: t.Optional(t.String({ maxLength: 254 })),
        admin: t.Optional(t.Boolean()),
        disabled: t.Optional(t.Boolean()),
        access: t.Optional(accessSchema),
      }),
    },
  )
  .put(
    "/:id/projects/:pid",
    async ({ params, body, set, person }) => {
      const manager = managerOf(person);
      const who = await getPerson(params.id);
      if (!managesProject(manager, params.pid))
        return fail(set, 403, "You aren't an admin of this project.");
      if (!who || !seesPerson(manager, who))
        return fail(set, 404, "Person not found");
      if (who.id === person?.id)
        return fail(set, 403, "You can't change your own access.");
      if (manager && (who.admin || who.access.all))
        return fail(
          set,
          403,
          "This person has access to every project, so only an instance admin can change it.",
        );
      if (!(await projectThere(params.pid)))
        return fail(set, 404, "Project not found");
      const { [params.pid]: _, ...projects } = who.access.projects;
      const grant = cleanGrant(body.grant);
      if (grant) projects[params.pid] = grant;
      const empty =
        !who.admin && !who.access.all && !Object.keys(projects).length;
      if (empty) await deletePerson(who);
      else {
        await updatePerson(who, { access: { ...who.access, projects } });
        await cancelLinks(who);
      }
      return { success: true, ...(empty && { removed: true }) };
    },
    { body: t.Object({ grant: t.Nullable(grantSchema) }) },
  )
  .post("/:id/link", async (ctx) => {
    const { params, set, person } = ctx;
    const manager = managerOf(person);
    const who = await getPerson(params.id);
    if (!who || !seesPerson(manager, who))
      return fail(set, 404, "Person not found");
    if (!managesAllOf(manager, who) || who.disabled)
      return fail(set, 403, "You can't make a link for this person.");
    if ((manager || ctx.actor.type !== "dashboard") && who.joined)
      return fail(
        set,
        403,
        "Reset sign-in from an instance admin session in the dashboard.",
      );
    who.gen = Number(await cancelLinks(who));
    return {
      success: true,
      ...(await inviteFor(who, ctx, who.joined ? "reset" : "invite")),
    };
  })
  .post("/:id/sign-out", async ({ params, set, person }) => {
    const who = await getPerson(params.id);
    const manager = managerOf(person);
    if (!who || !seesPerson(manager, who))
      return fail(set, 404, "Person not found");
    if (!managesAllOf(manager, who))
      return fail(set, 403, "You can't sign this person out.");
    await endSessions(who.id);
    await cancelLinks(who);
    return { success: true };
  })
  .delete("/:id/two-factor", async ({ params, set, person, actor }) => {
    if (managerOf(person) || actor.type !== "dashboard")
      return fail(
        set,
        403,
        "Only instance admins can do this, in the dashboard.",
      );
    const who = await getPerson(params.id);
    if (!who) return fail(set, 404, "Person not found");
    if (who.id === person?.id)
      return fail(set, 403, "Use Your account to turn off your own codes.");
    await dropTwoFactor(who.id);
    return { success: true };
  })
  .delete("/:id", async ({ params, set, person }) => {
    const who = await getPerson(params.id);
    const manager = managerOf(person);
    if (!who || !seesPerson(manager, who))
      return fail(set, 404, "Person not found");
    if (!managesAllOf(manager, who) || (manager && who.id === manager.id))
      return fail(set, 403, "You can't remove this person.");
    const refused = await keepsAnAdmin(who, set);
    if (refused) return refused;
    await deletePerson(who);
    return { success: true, person: { name: who.name || who.email } };
  });

const pictureOf = (person) => db.hget(`person:${person.id}`, "picture");

const factorOf = (person) => person?.id ?? ADMIN_KEY_ID;

const codeBody = { body: t.Object({ code: t.String({ maxLength: 40 }) }) };

const mailScope = (actor, what = "check") => `${what}:${actor.session}`;

const needsCode = async ({ person, body, set, actor }) => {
  const id = factorOf(person);
  const answer = await checkTwoFactor(
    id,
    body.code,
    (await hasEmailCodes(id)) && mailScope(actor),
  );
  if (!answer.ok) return fail(set, ...codeError(answer));
};

const me = new Elysia({ prefix: "/me" })
  .get("", async (ctx) => {
    const { person, scope } = ctx;
    const settings = await signInSettings();
    const { password, passkeys, requireTwoFactor } = settings;
    const mode = hasUserMethods(settings) ? "people" : "key";
    const twoFactor = await twoFactorState(factorOf(person));
    if (!person)
      return { admin: true, manages: true, mode, person: null, twoFactor };
    const linked = await linkedProviders(person.id, settings.providers);
    const names = await Promise.all(
      Object.keys(person.access.projects).map(async (pid) => [
        pid,
        (await projectThere(pid)) ? (await describeProject(pid)).name : pid,
      ]),
    );
    return {
      mode,
      twoFactor,
      requireTwoFactor,
      needsTwoFactor: !!ctx.needsTwoFactor,
      admin: person.admin,
      manages: managesAny(managerOf(person)),
      access: await visibleAccess(person, scope),
      projectNames: Object.fromEntries(names),
      person: {
        id: person.id,
        name: person.name,
        email: person.email,
        picture: await pictureOf(person),
        canChangeEmail: await mailReady(),
        alerts: person.alerts,
        codeAlways: person.codeAlways,
        passwordEnabled: password,
        passkeysEnabled: passkeys,
        hasPassword: !!person.password,
        passkeys: person.passkeys.map(publicPasskey),
        providers: linked,
        otherProviders: settings.providers
          .filter((p) => !p.off && !linked.some(({ id }) => id === p.id))
          .map(publicProvider),
        passwordMin: PASSWORD_MIN,
      },
    };
  })
  .post(
    "/two-factor/setup",
    async (ctx) => {
      const { person, body, set } = ctx;
      if (await hasAppCodes(factorOf(person)))
        return fail(set, 409, "Two-factor codes are already on.");
      const refused = await proveIt(ctx, body?.current);
      if (refused) return refused;
      return {
        success: true,
        ...(await startTwoFactor(
          factorOf(person),
          person?.email ?? "Admin key",
        )),
      };
    },
    {
      body: t.Optional(
        t.Object({
          current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        }),
      ),
    },
  )
  .post(
    "/two-factor",
    async ({ person, body, set }) => {
      if (await hasAppCodes(factorOf(person)))
        return fail(set, 409, "Two-factor codes are already on.");
      const made = await finishTwoFactor(factorOf(person), body.code);
      if (!made.codes) return fail(set, ...codeError(made));
      return { success: true, codes: made.codes };
    },
    codeBody,
  )
  .post(
    "/two-factor/codes",
    async (ctx) => {
      const refused = await needsCode(ctx);
      if (refused) return refused;
      return {
        success: true,
        codes: await newRecoveryCodes(factorOf(ctx.person)),
      };
    },
    codeBody,
  )
  .post(
    "/two-factor/off",
    async (ctx) => {
      const { email } = ctx.body;
      if (!email && ctx.person && (await signInSettings()).requireTwoFactor)
        return fail(
          ctx.set,
          409,
          "This server requires two-factor codes, so you can't turn them off.",
        );
      const refused = await needsCode(ctx);
      if (refused) return refused;
      await dropSecondStep(factorOf(ctx.person), email ? "email" : "app");
      return { success: true };
    },
    {
      body: t.Object({
        code: t.String({ maxLength: 40 }),
        email: t.Optional(t.Boolean()),
      }),
    },
  )
  .onBeforeHandle(ownAccount)
  .post("/two-factor/code", async ({ person, set, actor }) =>
    (await hasEmailCodes(person.id))
      ? mailSecondStep(set, person, mailScope(actor))
      : fail(set, 409, "Codes by email are off."),
  )
  .post(
    "/two-factor/email",
    async (ctx) => {
      const { person, body, set, actor } = ctx;
      if (await hasEmailCodes(person.id))
        return fail(set, 409, "Codes by email are already on.");
      const scope = mailScope(actor, "setup");
      if (body?.code === undefined) {
        if (!(await mailReady()))
          return fail(
            set,
            409,
            "An instance admin needs to set up email first.",
          );
        const refused = await proveIt(ctx, body?.current);
        return refused ?? mailSecondStep(set, person, scope);
      }
      const made = await finishEmailCodes(person.id, scope, body.code);
      if (!made.on) return fail(set, ...codeError(made));
      return { success: true, ...(made.codes && { codes: made.codes }) };
    },
    {
      body: t.Optional(
        t.Object({
          code: t.Optional(t.String({ maxLength: 40 })),
          current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        }),
      ),
    },
  )
  .put(
    "/security",
    async (ctx) => {
      const { person, body, set } = ctx;
      const { alerts, codeAlways } = body;
      const weaker =
        (alerts === false && person.alerts) ||
        (codeAlways === false && person.codeAlways);
      const refused = weaker && (await proveIt(ctx, body.current));
      if (refused) return refused;
      if (alerts && !person.alerts) {
        if (!(await mailReady()))
          return fail(
            set,
            409,
            "An instance admin needs to set up email first.",
          );
        await rememberBrowsers(person.id);
      }
      await updatePerson(person, { alerts, codeAlways });
      return { success: true };
    },
    {
      body: t.Object({
        alerts: t.Optional(t.Boolean()),
        codeAlways: t.Optional(t.Boolean()),
        current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
      }),
    },
  )
  .post(
    "/providers/:id/connect",
    async (ctx) => {
      const { person, params, body, set, cookie, actor, request } = ctx;
      const { providers } = await signInSettings();
      const provider = providers.find((p) => p.id === params.id && !p.off);
      if (!provider)
        return fail(set, 404, "This way of signing in is turned off.");
      const refused = await proveIt(ctx, body?.current);
      if (refused) return refused;
      try {
        const origin = await originOf(request);
        const { url, state } = await startProvider(provider, origin, {
          person: person.id,
          gen: person.gen,
          session: actor.session,
        });
        keepState(cookie, state, origin);
        return { success: true, url };
      } catch (e) {
        return fail(set, 502, `${provider.name} ${e.message}.`);
      }
    },
    {
      body: t.Optional(
        t.Object({
          current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        }),
      ),
    },
  )
  .put(
    "",
    async (ctx) => {
      const { person, body, set } = ctx;
      const { picture } = body;
      if (picture) {
        const bytes = Buffer.from(picture, "base64");
        if (
          bytes.length < 45 ||
          bytes.toString("base64") !== picture ||
          bytes.toString("hex", 0, 16) !== "89504e470d0a1a0a0000000d49484452" ||
          bytes.readUInt32BE(16) !== 96 ||
          bytes.readUInt32BE(20) !== 96 ||
          bytes.toString("hex", bytes.length - 12) !==
            "0000000049454e44ae426082"
        )
          return fail(set, 400, "Choose a 96 by 96 PNG picture.");
      }
      let nextEmail;
      if (body.email !== undefined) {
        const cleaned = cleanEmail(body.email);
        if (!cleaned) return fail(set, 400, "Enter a valid email address.");
        if (cleaned !== person.email) {
          const refused = await proveIt(ctx, body.current);
          if (refused) return refused;
          if (await personByEmail(cleaned))
            return fail(set, 409, "Someone else already uses that email.");
          if (!(await mailReady()))
            return fail(
              set,
              409,
              "An instance admin needs to set up email first.",
            );
          const key = `email-change:${ctx.actor.session}`;
          const digest = (code) =>
            tokenId(
              JSON.stringify([
                person.id,
                person.gen,
                cleaned,
                ctx.actor.session,
                code,
              ]),
            );
          if (body.emailCode === undefined) {
            if (
              (await tooManyEmails(
                cleaned,
                clientOf(ctx.request, ctx.server).client,
              )) ||
              (await incrWithTtl(`email-change-sends:${person.id}`, 3600)) > 5
            )
              return fail(
                set,
                429,
                "Too many codes requested. Try again in an hour.",
              );
            const code = String(randomInt(10000000, 100000000));
            await db.send("SET", [key, digest(code), "EX", "600"]);
            try {
              await sendMail({
                to: cleaned,
                subject: "Confirm your new email for Cap",
                lines: [
                  `Your confirmation code is ${code}.`,
                  "Enter it in the browser where you requested the change.",
                ],
                footer:
                  "The code expires in 10 minutes. If you didn't request this change, ignore this email.",
              });
            } catch {
              return fail(
                set,
                502,
                "Couldn't send a code. Check the address and try again.",
              );
            }
            return { verificationRequired: true };
          }
          if (
            (await incrWithTtl(`email-change-attempts:${person.id}`, 600)) > 10
          )
            return fail(
              set,
              429,
              "Too many attempts. Try again in 10 minutes.",
            );
          const expected = await db.get(key);
          if (
            !expected ||
            !sameHex(expected, digest(body.emailCode)) ||
            !(await db.del(key))
          )
            return fail(set, 400, "That code is incorrect or expired.");
          nextEmail = cleaned;
        }
      }
      const saved = await updatePerson(person, {
        name: body.name.trim(),
        picture,
        ...(nextEmail && { email: nextEmail }),
      });
      if (!saved)
        return fail(set, 409, "Someone else already uses that email.");
      return { success: true, email: saved.email };
    },
    {
      body: t.Object({
        name: t.String({ maxLength: 80 }),
        email: t.Optional(t.String({ maxLength: 254 })),
        emailCode: t.Optional(t.String({ pattern: "^[0-9]{8}$" })),
        current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        picture: t.Optional(t.String({ maxLength: 53248 })),
      }),
    },
  )
  .put(
    "/password",
    async (ctx) => {
      const { person, body, set, actor } = ctx;
      if (!(await signInSettings()).password)
        return fail(set, 403, "Passwords are turned off.");
      const problem = passwordProblem(body.password);
      if (problem) return fail(set, 400, problem);
      const refused = await proveIt(ctx, body.current);
      if (refused) return refused;
      await updatePerson(person, {
        password: await hashPassword(body.password),
      });
      await cancelLinks(person);
      await endSessions(person.id, actor.session);
      return { success: true };
    },
    {
      body: t.Object({
        password: t.String({ maxLength: PASSWORD_MAX }),
        current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
      }),
    },
  )
  .post(
    "/passkeys/options",
    async (ctx) => {
      const { person, body, set, request } = ctx;
      if (!(await signInSettings()).passkeys)
        return fail(set, 403, "Passkeys are turned off.");
      const refused = await proveIt(ctx, body?.current);
      if (refused) return refused;
      return registrationOptions(
        person,
        await originOf(request),
        `add:${person.id}`,
      );
    },
    {
      body: t.Optional(
        t.Object({
          current: t.Optional(t.String({ maxLength: PASSWORD_MAX })),
        }),
      ),
    },
  )
  .post(
    "/passkeys",
    async ({ person, body, set, request }) => {
      if (!(await signInSettings()).passkeys)
        return fail(set, 403, "Passkeys are turned off.");
      const made = await registerPasskey(body, {
        purpose: `add:${person.id}`,
        origin: await originOf(request),
      });
      if (made.error) return fail(set, 400, made.error);
      if (!(await claimPasskey(made.passkey.id, person.id)))
        return fail(set, 409, "This passkey is already in use.");
      await updatePerson(person, {
        passkeys: [...person.passkeys, made.passkey],
      });
      return { success: true, passkey: publicPasskey(made.passkey) };
    },
    { body: passkeyBody },
  )
  .patch(
    "/passkeys/:id",
    async ({ person, params, body, set }) => {
      const nextName = body.name.trim();
      if (!nextName) return fail(set, 400, "Enter a passkey name.");
      const idx = person.passkeys.findIndex((p) => p.id === params.id);
      if (idx < 0) return fail(set, 404, "Passkey not found");
      const updated = person.passkeys.map((p, i) =>
        i === idx ? { ...p, name: nextName } : p,
      );
      await updatePerson(person, { passkeys: updated });
      return { success: true, passkey: publicPasskey(updated[idx]) };
    },
    { body: t.Object({ name: t.String({ maxLength: 60 }) }) },
  )
  .delete("/passkeys/:id", async ({ person, params, set }) => {
    const left = person.passkeys.filter((p) => p.id !== params.id);
    if (left.length === person.passkeys.length)
      return fail(set, 404, "Passkey not found");
    if (
      !left.length &&
      (!person.password || !(await signInSettings()).password)
    )
      return fail(
        set,
        409,
        "Keep at least one passkey until you have a working password.",
      );
    await updatePerson(person, { passkeys: left });
    await dropPasskey(params.id);
    return { success: true };
  })
  .delete("/providers/:id", async ({ person, params, set }) => {
    const settings = await signInSettings();
    const linked = await linkedProviders(person.id, settings.providers);
    if (!linked.some((p) => p.id === params.id))
      return fail(set, 404, "Connected account not found.");
    const hasOtherProvider = linked.length > 1;
    const hasPw = !!person.password && settings.password;
    const hasPk = person.passkeys.length > 0 && settings.passkeys;
    if (!hasOtherProvider && !hasPw && !hasPk)
      return fail(
        set,
        409,
        "Add a password or passkey before disconnecting your only sign-in provider.",
      );
    await unlinkPersonProvider(person.id, params.id);
    return { success: true };
  });

const signIn = new Elysia({ prefix: "/settings" })
  .onBeforeHandle(adminOnly)
  .get("/sign-in", publicSettings)
  .post("/sign-in/sign-out-all", async () => {
    for (const { id } of await listPeople()) await endSessions(id);
    return { success: true };
  })
  .put(
    "/sign-in",
    async (ctx) => {
      const { body, set, person } = ctx;
      const now = await signInSettings();
      const patch = {};
      const changed = [];
      for (const key of [
        "adminKey",
        "password",
        "passkeys",
        "magicLinks",
        "requireTwoFactor",
        "sessionDays",
      ])
        if (body[key] !== undefined) patch[key] = body[key];
      if (body.url !== undefined) {
        const url = cleanOrigin(body.url);
        if (!url || (url.startsWith("http:") && !isLoopback(url)))
          return fail(set, 400, "Enter an address that starts with https://", {
            field: "url",
          });
        patch.url = url;
      }
      if (body.providers) {
        patch.providers = [];
        for (const input of body.providers) {
          const { provider, error, moved } = await cleanProvider(input, [
            ...now.providers,
            ...patch.providers,
          ]);
          if (error) return fail(set, 400, error, { field: "providers" });
          if (patch.providers.some((p) => p.id === provider.id))
            return fail(set, 400, "This provider is listed twice.");
          patch.providers.push(provider);
          if (moved) changed.push(provider.id);
        }
      }
      if (
        patch.requireTwoFactor &&
        !now.requireTwoFactor &&
        person &&
        !(await hasAppCodes(person.id)) &&
        (ctx.actor.type !== "dashboard" ||
          (await sessionOf(ctx)).method !== "Passkey")
      )
        return fail(
          set,
          409,
          "Set up your own two-factor codes first, under Account.",
        );
      const next = { ...now, ...patch };
      const proxySignsIn = signsPeopleIn((await proxyAuthSettings()).mode);
      if (!now.url && !patch.url && hasUserMethods(next)) {
        if (ctx.actor.type !== "dashboard")
          return fail(
            set,
            409,
            "Include the public dashboard URL when enabling sign-in.",
          );
        patch.url = publicOrigin(ctx.request);
        next.url = patch.url;
      }
      if (
        patch.magicLinks &&
        !now.magicLinks &&
        (!next.url || !(await mailReady()))
      )
        return fail(set, 409, "Set up email before turning on email sign-in.");
      if (
        next.adminKey === "off" &&
        !next.password &&
        !next.passkeys &&
        !next.magicLinks &&
        !next.providers.some((p) => !p.off) &&
        !proxySignsIn
      )
        return fail(set, 409, "Keep at least one sign-in method turned on.");
      if (next.adminKey === "off") {
        if (ctx.actor.type !== "dashboard")
          return fail(
            set,
            409,
            "Use the dashboard to edit sign-in while the admin key is off.",
          );
        const { method } = await sessionOf(ctx);
        if (!person && !(proxySignsIn && method === "Sign-in proxy"))
          return fail(
            set,
            409,
            "Sign in with your own account before turning the admin key off.",
          );
        if (!stillWorks(next, method, proxySignsIn))
          return fail(
            set,
            409,
            "This would lock you out. Sign in another way first, or keep the admin key for recovery.",
          );
      }
      await saveSignInSettings(patch);
      for (const id of changed) await unlinkProvider(id);
      return { success: true, ...(await publicSettings()) };
    },
    {
      body: t.Object({
        adminKey: t.Optional(t.Union(KEY_USES.map((u) => t.Literal(u)))),
        url: t.Optional(t.String({ maxLength: 300 })),
        password: t.Optional(t.Boolean()),
        passkeys: t.Optional(t.Boolean()),
        magicLinks: t.Optional(t.Boolean()),
        requireTwoFactor: t.Optional(t.Boolean()),
        sessionDays: t.Optional(t.Integer({ minimum: 1, maximum: 365 })),
        providers: t.Optional(t.Array(providerSchema, { maxItems: 20 })),
      }),
    },
  )
  .get("/email", publicMail)
  .put(
    "/email",
    async ({ body, set, request }) => {
      const { mail, error, field, signingSecret } = await cleanMail(body);
      if (error) return fail(set, 400, error, { field });
      await saveMail(mail);
      if (!(await signInSettings()).url)
        await saveSignInSettings({ url: publicOrigin(request) });
      return { success: true, ...(signingSecret && { signingSecret }) };
    },
    {
      body: t.Object({
        service: t.String({ maxLength: 40 }),
        from: t.String({ maxLength: 320 }),
        config: t.Record(t.String(), t.String({ maxLength: 500 })),
      }),
    },
  )
  .delete("/email", async () => {
    await saveMail(null);
    await saveSignInSettings({ magicLinks: false });
    return { success: true };
  })
  .post(
    "/email/test",
    async ({ body, set }) => {
      const to = cleanEmail(body.to);
      if (!to) return fail(set, 400, "Enter an email address.");
      try {
        await sendMail({
          to,
          subject: "Test email from Cap",
          lines: ["Your Cap server can send email."],
        });
        return { success: true };
      } catch (e) {
        return fail(set, 502, e.message);
      }
    },
    { body: t.Object({ to: t.String({ maxLength: 254 }) }) },
  );

export const peopleRoutes = new Elysia({
  prefix: "/server",
  detail: { hide: true },
})
  .use(valkeyRateLimit({ max: 240, duration: 60_000 }))
  .onBeforeHandle(authBeforeHandle)
  .onBeforeHandle(scopeGuard)
  .onBeforeHandle(dashboardAccess)
  .onBeforeHandle(({ set }) => {
    set.headers["cache-control"] = "no-store";
  })
  .use(me)
  .use(people)
  .use(signIn);
