const METHODS = {
  password: "Password",
  passkey: "Passkey",
  oauth: "OAuth",
  sso: "Single sign-on",
  magic_link: "Magic link",
  email_otp: "Email code",
  sms_otp: "SMS code",
};

const FACTORS = {
  passkey: "Passkey",
  security_key: "Security key",
  totp: "Authenticator app",
  push: "Push approval",
  sms: "SMS",
  email: "Email",
  email_link: "Email link",
  email_code: "Email code",
  sms_code: "SMS code",
};

export const methodLabel = (v) => METHODS[v] ?? v.replaceAll("_", " ");
export const factorLabel = (v) => FACTORS[v] ?? v.replaceAll("_", " ");
