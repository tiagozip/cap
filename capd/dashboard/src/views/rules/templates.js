export const VIP_LIST_NAME = "VIP accounts";

export const ACCOUNT_TEMPLATES = [
  {
    id: "disposable-signups",
    title: "Disposable email signups",
    rule: {
      name: "Disposable email signups",
      action: "challenge",
      match: "all",
      conditions: [
        { field: "account_event", op: "eq", value: "signup" },
        {
          field: "account_signal",
          op: "has",
          value: "disposable_email_domain",
        },
      ],
    },
  },
  {
    id: "vip-allow",
    title: "VIP accounts",
    needs: "vip",
    rule: {
      name: "VIP accounts",
      action: "allow",
      match: "all",
      conditions: [{ field: "account_list", op: "in_list", value: "" }],
    },
  },
  {
    id: "new-country-failures",
    title: "New country after failed logins",
    description: "3 or more failed logins in 24 hours",
    rule: {
      name: "New country after failed logins",
      action: "challenge",
      match: "all",
      conditions: [
        { field: "account_event", op: "eq", value: "login" },
        { field: "account_new_country", op: "is_true" },
        { field: "account_failures_24h", op: "gte", value: 3 },
      ],
    },
  },
  {
    id: "new-browser-failures",
    title: "New browser after failed logins",
    description: "5 or more failed logins in an hour",
    rule: {
      name: "New browser after failed logins",
      action: "challenge",
      match: "all",
      conditions: [
        { field: "account_event", op: "eq", value: "login" },
        { field: "account_new_device", op: "is_true" },
        { field: "account_failures_1h", op: "gte", value: 5 },
      ],
    },
  },
  {
    id: "ip-many-accounts",
    title: "One IP trying many accounts",
    description: "10 or more accounts in an hour",
    rule: {
      name: "One IP trying many accounts",
      action: "challenge",
      match: "all",
      conditions: [
        { field: "account_event", op: "eq", value: "login" },
        { field: "ip_accounts_1h", op: "gte", value: 10 },
      ],
    },
  },
];

export const REQUEST_TEMPLATES = [
  {
    id: "fast-repeat",
    title: "Fast repeat visitors",
    description: "More than 20 puzzles a minute from one IP",
    rule: {
      name: "Fast repeat visitors",
      action: "harder",
      factor: 4,
      match: "all",
      conditions: [{ field: "ip_velocity", op: "gt", value: 20 }],
    },
  },
  {
    id: "headless",
    section: "headless",
    title: "Browsers that say they're headless",
    rule: {
      name: "Browsers that say they're headless",
      action: "block",
      match: "any",
      conditions: [
        { field: "browser", op: "eq", value: "HeadlessChrome" },
        { field: "ua", op: "contains", value: "headless" },
      ],
    },
  },
  {
    id: "suspicious",
    section: "interaction",
    title: "Suspicious interaction",
    description: "Behavior score of 0.4 or higher",
    rule: {
      name: "Suspicious interaction",
      action: "flag",
      match: "all",
      conditions: [{ field: "score", op: "gte", value: 0.4 }],
    },
  },
  {
    id: "unverified-agents",
    section: "agents",
    title: "Unverified AI agents",
    rule: {
      name: "Unverified AI agents",
      action: "block",
      match: "all",
      conditions: [
        { field: "flag", op: "has", value: "agent:*" },
        { field: "agent_verified", op: "is_false" },
      ],
    },
  },
  {
    id: "no-fetch-header",
    section: "headless",
    title: "No browser fetch header",
    description: "Real browsers send sec-fetch-site, most scripts don't",
    rule: {
      name: "No browser fetch header",
      action: "block",
      match: "all",
      conditions: [
        { field: "header", header: "sec-fetch-site", op: "not_exists" },
      ],
    },
  },
];
