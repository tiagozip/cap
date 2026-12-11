export const DISPOSABLE_LIST = "l_disposable";
export const VIP_LIST_NAME = "VIP accounts";

export const ACCOUNT_TEMPLATES = [
  {
    id: "disposable-signups",
    title: "Ask for a code on throwaway signups",
    description:
      "Signups with an email from a disposable provider confirm the mailbox first.",
    needs: "disposable",
    rule: {
      name: "Ask for a code on disposable email signups",
      action: "challenge",
      match: "all",
      conditions: [
        { field: "account_event", op: "eq", value: "signup" },
        { field: "account_list", op: "in_list", value: DISPOSABLE_LIST },
      ],
    },
  },
  {
    id: "vip-allow",
    title: "Always allow VIP accounts",
    description:
      "Accounts on your VIP list skip every account rule below this one.",
    needs: "vip",
    first: true,
    rule: {
      name: "Always allow VIP accounts",
      action: "allow",
      match: "all",
      conditions: [{ field: "account_list", op: "in_list", value: "" }],
    },
  },
  {
    id: "new-country-failures",
    title: "Ask for a code from a new country after failures",
    description:
      "A login from a country the account hasn't used, after 3 failed logins today.",
    rule: {
      name: "Ask for a code from a new country after failures",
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
    title: "Ask for a code on a new browser after failures",
    description:
      "A login from an unknown browser on an account with 5 failed logins this hour.",
    rule: {
      name: "Ask for a code on a new browser after failures",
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
    title: "Ask for a code when one IP tries many accounts",
    description:
      "Logins from an IP that tried 10 or more accounts in the last hour.",
    rule: {
      name: "Ask for a code when one IP tries many accounts",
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
    title: "Harder puzzles for fast repeat visitors",
    description:
      "IPs asking for more than 20 puzzles a minute get puzzles 4 times harder.",
    rule: {
      name: "Harder puzzles for fast repeat visitors",
      action: "harder",
      factor: 4,
      match: "all",
      conditions: [{ field: "ip_velocity", op: "gt", value: 20 }],
    },
  },
  {
    id: "headless",
    title: "Block headless browsers",
    description: "Stops browsers that announce themselves as headless.",
    rule: {
      name: "Block headless browsers",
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
    title: "Flag suspicious interaction",
    description: "Marks solves whose behavior score is 0.4 or higher.",
    rule: {
      name: "Flag suspicious interaction",
      action: "flag",
      match: "all",
      conditions: [{ field: "score", op: "gte", value: 0.4 }],
    },
  },
  {
    id: "unverified-agents",
    title: "Block unverified AI agents",
    description: "Rejects AI agents that don't carry a verified signature.",
    rule: {
      name: "Block unverified AI agents",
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
    title: "Block requests without a browser fetch header",
    description: "Real browsers send sec-fetch-site, most scripts don't.",
    rule: {
      name: "Block requests without a browser fetch header",
      action: "block",
      match: "all",
      conditions: [
        { field: "header", header: "sec-fetch-site", op: "not_exists" },
      ],
    },
  },
];
