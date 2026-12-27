import { listPanels } from "./panels.js";
import { accountConfig } from "./policy.js";
import { integrationCounts, REFUSED } from "./store.js";

const share = (part, whole) => (whole ? part / whole : 0);

export async function integrationStatus(sk, keyConfig) {
  const [all, panels] = await Promise.all([
    integrationCounts(sk),
    listPanels(sk),
  ]);
  const refused = Object.entries(all)
    .filter(([k]) => k.startsWith(REFUSED))
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k.slice(REFUSED.length));
  const c = Object.fromEntries(
    Object.entries(all).filter(([k]) => !k.startsWith(REFUSED)),
  );
  const config = accountConfig(keyConfig);
  const sv = c.sv ?? 0;
  const reports = (c.rep_ok ?? 0) + (c.rep_fail ?? 0);
  const logins = c.ev_login ?? 0;
  const reportable = logins + (c.ev_signup ?? 0);
  const failed = c.rep_fail ?? 0;
  const checks = [];
  const add = (id, status, title, fix) =>
    checks.push({ id, status, title, ...(fix && status !== "ok" && { fix }) });

  add(
    "siteverify",
    sv ? "ok" : "missing",
    sv
      ? `siteverify received an account ${sv} times`
      : c.sv_refused
        ? "siteverify hasn't received an account it could check yet"
        : "siteverify hasn't received an account yet",
    'Add account: { identifier, event: "login" } to the siteverify body, with the identifier exactly as the person typed it.',
  );
  if (c.sv_refused)
    add(
      "refused",
      "warning",
      `siteverify refused the account ${c.sv_refused} ${c.sv_refused === 1 ? "time" : "times"}`,
      `Cap answered challenge without checking those. ${refused
        .slice(0, 3)
        .map((e) => `${e[0].toUpperCase()}${e.slice(1)}.`)
        .join(" ")}`,
    );
  add(
    "device",
    c.sv_site_device ? "ok" : sv ? "recommended" : "waiting",
    c.sv_site_device
      ? `siteverify got a device ID ${c.sv_site_device} times`
      : "siteverify hasn't got a device ID yet",
    "Send account.device with a secret ID your server already issues, such as a remember-this-device cookie. Without it, Cap recognizes a browser by its pawprint, which never makes a browser trusted, so sensitive changes can't be proven.",
  );
  add(
    "report",
    reports ? "ok" : sv ? "missing" : "waiting",
    reports
      ? `Reports arrived for ${reports} logins and signups`
      : "No login results were reported",
    "After checking the password, POST /<site key>/report with secret, response and status succeeded or failed. Without it, Cap only sees attempts.",
  );
  add(
    "report_coverage",
    !logins || share(reports, reportable) >= 0.8 ? "ok" : "warning",
    logins
      ? `${Math.min(100, Math.round(share(reports, reportable) * 100))}% of logins and signups were reported`
      : "No logins to compare yet",
    "Report every login, including failed ones, from the same code path that checks the password.",
  );
  add(
    "fail_reasons",
    !failed || (c.rep_fail_none ?? 0) < failed * 0.5 ? "ok" : "warning",
    failed
      ? `${failed - (c.rep_fail_none ?? 0)} of ${failed} failures had a reason`
      : "No failures reported yet",
    "Send reason: unknown_account when the account doesn't exist and bad_password when the password is wrong. The split is the clearest sign of credential stuffing.",
  );
  add(
    "unknown_accounts",
    !failed || c.rep_fail_unknown_account ? "ok" : "warning",
    c.rep_fail_unknown_account
      ? `${c.rep_fail_unknown_account} failures were for accounts that don't exist`
      : "No unknown_account failures were reported",
    "Report failed logins for accounts that don't exist too, with reason unknown_account. Most sites get some, so zero usually means they're being skipped.",
  );
  add(
    "context",
    (c.rep_no_context ?? 0) <= reports * 0.05 ? "ok" : "warning",
    c.rep_no_context
      ? `${c.rep_no_context} reports came more than 15 minutes after siteverify or for a token siteverify never saw with an account`
      : "Reports find their siteverify context",
    "Report within 15 minutes of siteverify and pass the same response token, or send account with the report.",
  );
  add(
    "last_active",
    c.sv_last_active ? "ok" : sv ? "recommended" : "waiting",
    c.sv_last_active
      ? `lastActive came with ${Math.round(share(c.sv_last_active, sv) * 100)}% of checks`
      : "Cap doesn't know when accounts were last active",
    "Send account.lastActive, the last time the user did anything while signed in, as a Unix time or ISO date. It lets Cap ask for a code when a long-dormant account signs in from somewhere new.",
  );
  add(
    "created",
    c.sv_created ? "ok" : sv ? "recommended" : "waiting",
    c.sv_created
      ? `createdAt came with ${Math.round(share(c.sv_created, sv) * 100)}% of checks`
      : "Cap doesn't know account ages",
    "Send account.createdAt for existing accounts so rules can treat new accounts differently.",
  );
  add(
    "factors",
    c.sv_factors || c.sync_factors
      ? "ok"
      : c.sv_mfa
        ? "warning"
        : sv
          ? "recommended"
          : "waiting",
    c.sv_factors || c.sync_factors
      ? "Cap knows which sign-in factors accounts have"
      : c.sv_mfa
        ? "Cap only knows whether accounts have two-factor, not which factors"
        : "Cap doesn't know which accounts have two-factor",
    "Send factors with each account, from passkey, security_key, totp, push, sms, email and recovery_codes, in siteverify or the profile sync. Cap then lists step-up methods the account can really use, strongest first, and only texts a code when SMS is all the account has.",
  );
  const methods = Object.keys(c).filter((k) => k.startsWith("sv_method_"));
  const passwordless = methods.some((k) => k !== "sv_method_password");
  add(
    "methods",
    passwordless || !sv ? "ok" : "info",
    methods.length
      ? `siteverify saw ${methods.map((k) => k.slice(10)).join(", ")}`
      : "No login method reported yet",
    "Send account.method for every login: password, passkey, oauth with provider, sso, magic_link, email_otp or sms_otp. A reported passkey success proves the owner, and so does an OAuth or SSO success whose amr shows a second factor.",
  );
  add(
    "sends",
    c.ev_magic_link_request || c.ev_otp_request || !passwordless
      ? "ok"
      : "recommended",
    c.ev_magic_link_request || c.ev_otp_request
      ? `${(c.ev_magic_link_request ?? 0) + (c.ev_otp_request ?? 0)} link or code requests were checked`
      : "Requests for sign-in links and codes aren't checked",
    'Before you email a sign-in link or send a login code, call siteverify with event "magic_link_request" or "otp_request". When the verdict is challenge, don\'t send another message.',
  );
  add(
    "sensitive",
    [
      "password_change",
      "email_change",
      "phone_change",
      "mfa_change",
      "recovery",
      "oauth_link",
    ].some((e) => c[`ev_${e}`])
      ? "ok"
      : sv
        ? "recommended"
        : "waiting",
    "Sensitive changes such as a new email or password",
    "Put the widget on the forms that change the password, email, phone or second factor, link a sign-in provider or recover the account, and call siteverify with that event and the signed-in user. Cap asks for proof when the browser hasn't proven itself for the account.",
  );
  add(
    "profiles",
    c.sync || c.sv_label || c.sv_mapped ? "ok" : sv ? "recommended" : "waiting",
    c.sync
      ? `Profiles were synced ${c.sync} times`
      : c.sv_label
        ? "Labels arrive with siteverify"
        : "Cap doesn't know which emails and usernames belong to which user",
    "POST /<site key>/accounts/sync with { secret, accounts: [{ id, emails, usernames, phones, label, name, avatar, lastActive, createdAt, factors }] } from a backfill script and whenever a user changes. The dashboard then shows each user's name, email and picture, and siteverify only needs the identifier.",
  );
  add(
    "panels",
    panels.length ? "ok" : "info",
    panels.length
      ? `Panels: ${panels.map((p) => p.name).join(", ")}`
      : "No panels yet",
    "Add a panel for what users make, send or buy on your site, such as posts, messages or orders, so reviewers see it next to the scores. Add it before you sync existing users.",
  );
  add(
    "network",
    !sv || (c.sv_no_network ?? 0) <= sv * 0.2 ? "ok" : "warning",
    c.sv_no_network
      ? `${c.sv_no_network} checks had no visitor network`
      : "Visitor networks are recorded",
    "Cap needs the visitor's ASN. Configure the IP and ASN headers in instance settings or add a GeoIP database.",
  );
  add(
    "stepup",
    c.stepup_issued
      ? c.stepup_ok
        ? "ok"
        : "warning"
      : config.mode === "enforce"
        ? "waiting"
        : "ok",
    c.stepup_issued
      ? `${c.stepup_ok ?? 0} of ${c.stepup_issued} codes were confirmed`
      : "No codes were sent yet",
    "When account.stepup is in a report or a sensitive change's siteverify answer, send stepup.code by email, or by SMS when stepup.channel is sms, with a link to your site carrying stepup.link for email, then check either with POST /<site key>/stepup/verify. A link also needs the stepup.id from the browser's pending session, so it only passes in the browser that asked for the code.",
  );
  add(
    "sms",
    c.stepup_sms_needs_visitor ? "warning" : "ok",
    c.stepup_sms_needs_visitor
      ? `${c.stepup_sms_needs_visitor} SMS codes were asked for without a response token`
      : c.stepup_sms
        ? `Cap made ${c.stepup_sms} SMS codes`
        : "No SMS codes requested",
    "Ask for SMS codes with the response token so Cap can check the visitor's IP and network for toll fraud.",
  );
  add(
    "trust",
    c.trust ? "ok" : "recommended",
    c.trust
      ? `Your server confirmed its own second factor ${c.trust} times`
      : "Your server hasn't confirmed a second factor yet",
    "After a user passes your own two-factor check, POST /<site key>/trust with the token so Cap trusts their network and browser. A correct password alone never does.",
  );
  add(
    "mode",
    config.mode === "enforce" ? "ok" : "info",
    config.mode === "enforce"
      ? "Account checks are enforced"
      : "Observing: Cap records verdicts and extra puzzle work but doesn't apply them",
    "In the dashboard, open Accounts > Protection and set the mode to Act once the recorded verdicts look right.",
  );

  const required = ["siteverify", "report"];
  return {
    ready: required.every(
      (id) => checks.find((x) => x.id === id).status === "ok",
    ),
    mode: config.mode,
    counts: c,
    checks,
  };
}
