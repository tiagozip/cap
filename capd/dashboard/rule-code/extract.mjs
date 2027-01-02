import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst, runnerImport } from "vite";
import { ACCOUNT, agentAbout, BUILT_IN, SIGNALS } from "./about.mjs";
import { findAll, format, openSource, render } from "./source.mjs";

const require = createRequire(import.meta.url);
const capdDir = fileURLToPath(new URL("../../", import.meta.url));
const repoCore = fileURLToPath(new URL("../../../core/src", import.meta.url));
const REPO = "https://github.com/tiagozip/cap/blob";
const BROWSER_LINES = 48;
const WIDTH = 400;

const ENVIRONMENT = [
  "chromium",
  "gecko",
  "mobile",
  "claimsWindows",
  "claimsUnix",
  "brands",
];
const PLUMBING = [
  "S",
  "add",
  "ua",
  "isNum",
  "isPlainObject",
  "opts",
  "flags",
  "signals",
  "riskFlags",
  "challengeMeta",
  "entry",
  "sgv",
  "sg",
  "withoutDdg",
  "round",
  "data",
  "payload",
  "binding",
  "isPlain",
  "STRONG",
];

export const WITHOUT_CODE = {};

const lineCount = (code) => code.split("\n").length;

const linker = (coreVersion, capdVersion) => {
  const commit = /^[0-9a-f]{40}$/.test(process.env.CAPD_REVISION ?? "")
    ? process.env.CAPD_REVISION
    : null;
  const released = new Map();
  const matches = (tag, file, text) => {
    const at = `${tag}:${file}`;
    if (!released.has(at)) {
      try {
        const kept = execFileSync("git", ["show", at], {
          cwd: capdDir,
          encoding: "utf8",
          maxBuffer: 1 << 26,
          stdio: ["ignore", "pipe", "ignore"],
        });
        released.set(at, kept === text);
      } catch {
        released.set(at, false);
      }
    }
    return released.get(at);
  };
  return (file, text, line) => {
    const tag = file.startsWith("core/")
      ? `capjs-core@${coreVersion}`
      : `capd@${capdVersion}`;
    const ref = commit ?? (matches(tag, file, text) ? tag : null);
    return ref ? `${REPO}/${ref}/${file}#L${line}` : null;
  };
};

export async function extractRuleCode({
  core = existsSync(repoCore)
    ? repoCore
    : path.dirname(require.resolve("capjs-core")),
} = {}) {
  const coreVersion = JSON.parse(
    readFileSync(path.join(core, "../package.json"), "utf8"),
  ).version;
  const capdVersion = JSON.parse(
    readFileSync(path.join(capdDir, "package.json"), "utf8"),
  ).version;
  const linkTo = linker(coreVersion, capdVersion);
  const fromCore = (name) =>
    openSource(path.join(core, name), `core/src/${name}`);
  const fromCapd = (name) =>
    openSource(path.join(capdDir, "src", name), `capd/src/${name}`);

  const without = { ...WITHOUT_CODE };
  if (!existsSync(path.join(core, "cssvm.js")))
    for (const id of [
      "css_program_mismatch",
      "answers_missing",
      "many_answers_missing",
    ])
      without[id] = "This version of capjs-core doesn't have this check.";
  const detect = fromCore("detect.js");
  const instrumentation = fromCore("instrumentation.js");
  const behavior = fromCore("behavior.js");
  const agents = fromCore("agents.js");
  const verify = fromCore("index.js");
  const bundle = fromCore("signals.js");
  const risk = fromCapd("account/risk.js");
  const policy = fromCapd("account/policy.js");
  const store = fromCapd("account/store.js");
  const email = fromCapd("account/email.js");
  const emailNames = fromCapd("account/email-names.js");
  const accounts = fromCapd("account/routes.js");
  const judge = fromCapd("policy/decide.js");
  const timezone = fromCapd("policy/timezone.js");
  const handoff = fromCapd("policy/handoff.js");
  const loaded = await Promise.all(
    [
      "src/policy/signals.js",
      "src/account/risk.js",
      "src/account/connector-catalog.js",
    ].map((file) => runnerImport(path.join(capdDir, file), { root: capdDir })),
  );
  const [
    { SIGNAL_GROUPS, KNOWN_AGENTS },
    { SIGNAL_CHECKS, REASON_SIGNALS, SCORE_WEIGHTS },
    { CONNECTOR_SIGNALS },
  ] = loaded.map((l) => l.module);

  const snippets = {};
  const keep = (id, side, source, code, line) => {
    snippets[id] ??= {
      side,
      file: source.label,
      url: linkTo(source.label, source.text, line),
      code,
    };
    return id;
  };

  const statementOf = ({ node, parents }, types) => {
    const chain = [...parents, node];
    const at = chain.findLastIndex((n) => types.includes(n.type));
    return at < 0 ? null : { node: chain[at], parents: chain.slice(0, at) };
  };
  const STATEMENTS = [
    "IfStatement",
    "ExpressionStatement",
    "VariableDeclaration",
    "ReturnStatement",
  ];

  const probeBuilder = instrumentation.declaration("buildProbe");
  const inProbe = (name) =>
    findAll(
      probeBuilder,
      (n) => n.type === "VariableDeclarator" && n.id.name === name,
    )[0]?.node.init ?? instrumentation.fail(`${name} in buildProbe`);
  const probeFields = new Map(
    inProbe("fields").elements.map((element) => {
      const [{ expression }] = parseAst(render(element, instrumentation)).body;
      return [
        expression.arguments[0].value,
        {
          text: render(element, instrumentation),

          node: element,
        },
      ];
    }),
  );
  const startsNode = inProbe("starts");
  const lateText = `async function late(){${[
    ...startsNode.elements,
    ...inProbe("ends").elements,
    ...inProbe("placed").elements.filter((n) => n.type === "TemplateLiteral"),
  ]
    .map((node) => render(node, instrumentation))
    .join("\n")}}`;
  const lateBody = parseAst(lateText).body[0].body.body;
  const lateFields = new Map(
    lateBody.flatMap((statement) => {
      const { left, right } = statement.expression ?? {};
      const field = left?.property?.value;
      if (left?.object?.name !== "S" || typeof field !== "string") return [];
      const name = right.argument?.name;
      const made =
        name &&
        lateBody.find((s) => s.declarations?.some((d) => d.id.name === name));
      return [
        [
          field,
          [made, statement]
            .filter(Boolean)
            .map((s) => lateText.slice(s.start, s.end))
            .join("\n"),
        ],
      ];
    }),
  );
  const nativeHelper = findAll(
    parseAst(lateText),
    (n) => n.type === "FunctionDeclaration" && n.id.name === "nat",
  )[0]?.node;

  const collectorText =
    `(${["COLLECTOR_HEAD", "COLLECTOR_TRACE", "COLLECTOR_TAIL"].map((name) => render(instrumentation.initOf(name), instrumentation)).join("")})`.replace(
      /^#[[\]()]\n?/gm,
      "",
    );
  const collector = parseAst(collectorText).body[0].expression;
  const collectorPart = (node) => collectorText.slice(node.start, node.end);
  const reported = (name) =>
    findAll(
      collector,
      (n) =>
        n.type === "AssignmentExpression" &&
        n.left.object?.name === "$out" &&
        n.left.property.name === name,
    )[0]?.node.right ?? instrumentation.fail(`the page report's ${name}`);
  const collectorAt = instrumentation.lineOf(
    instrumentation.declaration("COLLECTOR_HEAD").start,
  );

  const bundled = `(${render(bundle.initOf("SIGNALS"), bundle)})`;
  const bundledAst = parseAst(bundled);
  const bundledNames = findAll(
    bundledAst,
    (n) =>
      n.type === "ObjectExpression" &&
      n.properties.some((p) => p.key?.name === "automationMarkers"),
  )[0]?.node;
  if (!bundledNames) bundle.fail("the list of browser signals");
  const bundledValue = (name) =>
    findAll(
      bundledAst,
      (n) => n.type === "VariableDeclarator" && n.id.name === name && n.init,
    )[0]?.node;

  const browserSignal = (name) => {
    const alias = bundledNames.properties.find((p) => p.key.name === name)
      ?.value.name;
    const made = alias && bundledValue(alias);
    if (!made) bundle.fail(name);
    const lists = [
      ...new Set(
        findAll(made.init, (n) => n.type === "Identifier").map(
          ({ node }) => node.name,
        ),
      ),
    ]
      .map(bundledValue)
      .filter((n) => n?.init.type === "ArrayExpression");
    const code = [
      ...lists.map((n) => `const ${bundled.slice(n.start, n.end)};`),
      `const ${name} = ${bundled.slice(made.init.start, made.init.end)};`,
    ].join("\n");
    return [`signal:${name}`, bundle, code, 1];
  };

  const hostField = (name) => {
    const body = reported("host").body.body;
    const own = body.find(
      (s) =>
        findAll(
          s,
          (n) =>
            n.type === "AssignmentExpression" &&
            n.left.object?.name === "$o" &&
            n.left.property.name === name,
        ).length,
    );
    if (!own) instrumentation.fail(`the page report's ${name}`);
    return [`page:${name}`, instrumentation, collectorPart(own), collectorAt];
  };
  const collectorStatement = (id, needle) => {
    const own = collector.body.body.find((s) =>
      collectorPart(s).includes(needle),
    );
    if (!own) instrumentation.fail(needle);
    return [`page:${id}`, instrumentation, collectorPart(own), collectorAt];
  };

  const scanParts = findAll(
    instrumentation.declaration("buildAgentScan"),
    (n) => n.type === "TemplateLiteral",
  ).map(({ node }) => ({ node, text: render(node, instrumentation) }));
  const scanPart = (code) => {
    const part = scanParts.find(
      ({ text }) =>
        text.includes("try{") &&
        text.includes(code === "automation" ? "auto=" : `add("${code}")`),
    );
    if (!part) instrumentation.fail(`the scan for ${code}`);
    return [
      `scan:${code}`,
      instrumentation,
      part.text,
      instrumentation.lineOf(part.node.start),
    ];
  };

  const probeField = (name) => {
    const field = probeFields.get(name);
    if (field) {
      const { text, node } = field;
      const helper =
        /\bnat\(/.test(text) && nativeHelper
          ? `${lateText.slice(nativeHelper.start, nativeHelper.end)}\n`
          : "";
      return [
        `probe:${name}`,
        instrumentation,
        `${helper}${text}`,
        instrumentation.lineOf(node.start),
      ];
    }
    const late = lateFields.get(name);
    return (
      late && [
        `probe:${name}`,
        instrumentation,
        late,
        instrumentation.lineOf(startsNode.start),
      ]
    );
  };

  const browserKeys = (parts) =>
    parts.flatMap((part) => {
      if (!part) return [];
      const [id, source, raw, line] = part;
      if (snippets[id]) return [id];
      const code = format(raw);
      return lineCount(code) <= BROWSER_LINES &&
        code.split("\n").every((line) => line.length <= WIDTH)
        ? [keep(id, "browser", source, code, line)]
        : [];
    });

  const gating = ["automation_stack"];
  const detected = (id) => {
    const call = findAll(
      detect.declaration("detectAutomation"),
      (n) =>
        n.type === "CallExpression" &&
        n.callee.name === "add" &&
        n.arguments[0]?.value === id,
    )[0];
    if (!call) return null;
    const target = statementOf(call, ["ExpressionStatement"]);
    const focus = call.node.arguments[1];
    const cut = detect.slice(target, { focus, skip: PLUMBING });
    const told = cut.nodes.filter(
      (n) => !n.declarations?.some((d) => ENVIRONMENT.includes(d.id.name)),
    );
    const read = (test) =>
      told.flatMap((n) => findAll(n, test).map((f) => f.node));
    const probe = new Set(
      read((n) => n.type === "MemberExpression" && n.object.name === "S").map(
        (n) => n.property.name,
      ),
    );
    const page = new Set(
      read(
        (n) =>
          n.type === "MemberExpression" &&
          (n.object.name === "host" ||
            (n.object.type === "MemberExpression" &&
              n.object.object.name === "S" &&
              n.object.property.name === "host")),
      ).map((n) => n.property.name),
    );
    const named = new Set(
      read((n) => n.type === "CallExpression" && n.callee.name === "sgv").map(
        (n) => n.arguments[0].value,
      ),
    );
    const parts = [
      ...[...probe]
        .filter((f) => !["ua", "host", "cdp", "sg", "workerNav"].includes(f))
        .map(probeField),
      ...[...page].filter((f) => f !== "au").map(hostField),
      ...[...named].filter(Boolean).map(browserSignal),
      ...(FROM_PAGE[id]?.() ?? []),
    ];
    return [
      ...browserKeys(parts),
      keep(`detect:${id}`, "server", detect, cut.code, cut.line),
    ];
  };

  const FROM_PAGE = {
    cdp_console_trap: () => [
      [
        "page:cdp",
        instrumentation,
        `const cdpProbe = ${render(instrumentation.initOf("CDP_PROBE"), instrumentation)}`,
        instrumentation.lineOf(instrumentation.declaration("CDP_PROBE").start),
      ],
    ],
    attach_shadow_patched: () => [scanPart("shadow_patched")],
    driver_flash: () => [collectorStatement("nodriver", "/show-pointer-ani/")],
    chromedriver_globals: () => [collectorStatement("cdc", "cdc_adoQ")],
  };

  const raised = (source, id, options) => {
    const hits = source.literal(id);
    const within = (type) =>
      hits.find(({ parents }) => parents.at(-1).type === type);
    const hit =
      within("CallExpression") ??
      hits.find(
        ({ parents }) =>
          parents.at(-1).type === "ArrayExpression" &&
          parents.at(-2).type !== "NewExpression",
      );
    if (!hit) return null;
    let target =
      statementOf(hit, ["IfStatement"]) ?? statementOf(hit, STATEMENTS);
    while (target.parents.at(-1)?.alternate === target.node)
      target = {
        node: target.parents.at(-1),
        parents: target.parents.slice(0, -1),
      };
    const flat =
      target.node.type === "IfStatement" &&
      source.lineOf(target.node.end) - source.lineOf(target.node.start) > 24
        ? statementOf(hit, STATEMENTS.slice(1))
        : target;
    const cut = source.slice(flat, { skip: PLUMBING, ...options });
    return keep(`${source.label}:${id}`, "server", source, cut.code, cut.line);
  };
  const named = (source, name, options = {}) => {
    const node = source.declaration(name);
    const cut = source.slice(
      { node, parents: [source.ast] },
      { lines: 60, ...options },
    );
    return keep(
      `${source.label}:${name}`,
      "server",
      source,
      cut.code,
      cut.line,
    );
  };

  const POINTER_PATH = {
    extra: ["approachPath", "polynomialRuns"],
    lines: 72,
    skip: [...PLUMBING, "runStats"],
  };
  const FOCUS = {
    bh_linear_path: POINTER_PATH,
    bh_polynomial_path: POINTER_PATH,
    bh_uniform_typing: {
      extra: ["typing", "nearMedian"],
      lines: 60,
      skip: [...PLUMBING, "cv"],
    },
    bh_superhuman_typing: {
      extra: ["typing", "median"],
      lines: 60,
      skip: [...PLUMBING, "cv", "nearMedian"],
    },
    bh_malformed: {
      extra: ["validateTrace"],
      skip: [...PLUMBING, "finish", "t"],
    },
  };
  const syntheticInput = () =>
    browserKeys([collectorStatement("synthetic", "$cfg.ia")]);

  const EXTRA = {
    interaction_synthetic_clicks: syntheticInput,
    interaction_synthetic_keydowns: syntheticInput,
    automation_globals: () => [
      ...browserKeys([scanPart("automation")]),
      keep(
        "marks:window",
        "browser",
        instrumentation,
        instrumentation.textOf(
          instrumentation.declaration("WINDOW_PROP_MARKERS"),
        ),
        instrumentation.lineOf(
          instrumentation.declaration("WINDOW_PROP_MARKERS").start,
        ),
      ),
    ],
    automation_stack: () => {
      const check = findAll(
        instrumentation.declaration("buildBlockChecks"),
        (n) =>
          n.type === "TemplateLiteral" &&
          instrumentation.textOf(n).includes("}automation_stack"),
      )[0];
      if (!check) instrumentation.fail("automation_stack");
      return [
        keep(
          "page:stack",
          "browser",
          instrumentation,
          format(render(check.node, instrumentation).replace("QUICK", "")),
          instrumentation.lineOf(check.node.start),
        ),
      ];
    },
    timezone_country_mismatch: () => [
      named(timezone, "zoneMismatch", { lines: 20 }),
    ],
    wasm_fallback: () =>
      browserKeys([
        [
          "page:wasm",
          instrumentation,
          `const wasm = ${render(instrumentation.initOf("WASM_PROBE"), instrumentation)}`,
          instrumentation.lineOf(
            instrumentation.declaration("WASM_PROBE").start,
          ),
        ],
      ]),
    bh_replayed: () => {
      const check = findAll(
        verify.declaration("evaluateBehavior"),
        (n) =>
          n.type === "IfStatement" &&
          verify.textOf(n).includes("behaviorReplayCheck"),
      )[0];
      if (!check) verify.fail("behaviorReplayCheck");
      return [
        keep(
          "core:replay",
          "server",
          verify,
          verify.textOf(check.node),
          verify.lineOf(check.node.start),
        ),
        named(behavior, "traceDigest", { lines: 1 }),
      ];
    },
  };

  const signals = {};
  const missing = [];
  const signalKeys = (id) => {
    const own =
      detected(id) ??
      [
        raised(behavior, id, FOCUS[id]) ??
          raised(instrumentation, id) ??
          raised(verify, id, { lines: 14 }) ??
          raised(judge, id, { lines: 14 }) ??
          raised(handoff, id, { lines: 14 }),
      ].filter(Boolean);
    return own.length || id === "automation_stack"
      ? [...(EXTRA[id]?.() ?? []), ...own]
      : [];
  };

  for (const { node } of findAll(
    detect.declaration("detectAutomation"),
    (n) => n.type === "CallExpression" && n.callee.name === "add",
  ))
    if (node.arguments[3]?.value !== false)
      gating.push(node.arguments[0].value);

  const flags = SIGNAL_GROUPS.flatMap((g) => g.signals.map(([id]) => id));
  for (const id of new Set([...flags, ...gating])) {
    const keys = signalKeys(id);
    if (keys.length) signals[id] = keys;
    else if (!without[id]) missing.push(id);
  }

  const entriesOf = (source, name, test) => {
    const list = source.initOf(name);
    return (list.elements ?? list.properties).filter(test);
  };
  const excerpt = (source, name, nodes, id, side) => {
    if (!nodes.length) return [];
    const [open, close] =
      source.initOf(name).type === "ArrayExpression" ? "[]" : "{}";
    const body = nodes
      .map((n) => source.textOf(n).replace(/^/gm, "  "))
      .join(",\n");
    return [
      keep(
        `${name}:${id}`,
        side,
        source,
        `const ${name} = ${open}\n${body},\n${close};`,
        source.lineOf(nodes[0].start),
      ),
    ];
  };

  const agentCode = {};
  for (const [id] of KNOWN_AGENTS) {
    const artifacts = entriesOf(agents, "AGENT_ARTIFACTS", (p) =>
      p.value.properties.some(
        (x) => x.key.name === "agent" && x.value.value === id,
      ),
    );
    const codes = artifacts.map((p) => p.key.name);
    const click = agents
      .literal(id, agents.declaration("agentFromTrace"))
      .map((hit) => statementOf(hit, ["IfStatement"]))[0];
    const branch =
      click &&
      `if (${agents.text.slice(click.node.test.start, click.node.test.end)}) {\n${agents.textOf(click.node.consequent.body[0])}\n}`;
    const keys = [
      ...excerpt(
        instrumentation,
        "AGENT_MARKS",
        entriesOf(instrumentation, "AGENT_MARKS", (e) =>
          codes.includes(e.elements[0].value),
        ),
        id,
        "browser",
      ),
      ...excerpt(agents, "AGENT_ARTIFACTS", artifacts, id, "server"),
      ...excerpt(
        agents,
        "UA_TOKENS",
        entriesOf(agents, "UA_TOKENS", (e) => e.elements[1].value === id),
        id,
        "server",
      ),
      ...excerpt(
        agents,
        "SIGNATURE_AGENTS",
        entriesOf(agents, "SIGNATURE_AGENTS", (p) => p.value.value === id),
        id,
        "server",
      ),
      ...excerpt(
        agents,
        "SIGNATURE_AGENT_SUFFIXES",
        entriesOf(
          agents,
          "SIGNATURE_AGENT_SUFFIXES",
          (e) => e.elements[1].value === id,
        ),
        id,
        "server",
      ),
      ...(branch
        ? [
            keep(
              `click:${id}`,
              "server",
              agents,
              format(branch),
              agents.lineOf(click.node.start),
            ),
          ]
        : []),
    ];
    if (!keys.length) {
      const hit = verify.literal(id)[0];
      const target = hit && statementOf(hit, ["VariableDeclaration"]);
      if (target)
        keys.push(
          keep(
            `core:${id}`,
            "server",
            verify,
            verify.textOf(target.node),
            verify.lineOf(target.node.start),
          ),
        );
    }
    if (keys.length) agentCode[id] = keys;
    else missing.push(`agent:${id}`);
  }

  const checkList = risk.initOf("SIGNAL_CHECKS");
  const FACT_CODE = {
    generated_email: () => [named(email, "emailQuality", { lines: 1 })],
    invalid_email: () => [named(email, "emailQuality", { lines: 1 })],
    low_quality_email: () => [
      named(email, "emailQuality", { lines: 1 }),
      named(email, "THROWAWAY", { lines: 1 }),
    ],
    disposable_email_domain: () => [
      named(email, "domainClass", { lines: 1 }),
      named(email, "tempMailHost", { lines: 1 }),
    ],
    relay_email: () => [
      named(emailNames, "relayDomain", { lines: 1 }),
      named(emailNames, "RELAY_DOMAINS", { lines: 1 }),
    ],
    unreachable_email: () => [named(email, "domainReachable", { lines: 1 })],
    fraudulent_email_domain: () => [
      named(email, "fraudulentDomain", { lines: 1 }),
    ],
    signup_surge: () => {
      const made = findAll(
        accounts.ast,
        (n) =>
          n.type === "ExpressionStatement" &&
          n.expression.left?.property?.name === "signup_surge",
      )[0];
      if (!made) accounts.fail("signup_surge");
      return [
        keep(
          "fact:signup_surge",
          "server",
          accounts,
          accounts.textOf(made.node),
          accounts.lineOf(made.node.start),
        ),
      ];
    },
  };
  const factOf = (name) =>
    findAll(
      store.ast,
      (n) => n.type === "Property" && n.key.name === name && !n.shorthand,
    )[0]?.node;
  const factKeys = (id, names) => {
    const told = names
      .map(factOf)
      .filter(
        (n) =>
          n &&
          !/^\w+: (!!|Number\()?[\w?.]+\)?( \|\| 0)?$/.test(store.textOf(n)),
      );
    return told.length
      ? [
          keep(
            `fact:${id}`,
            "server",
            store,
            `const facts = {\n${told.map((n) => store.textOf(n).replace(/^/gm, "  ")).join(",\n")},\n};`,
            store.lineOf(told[0].start),
          ),
        ]
      : [];
  };

  const covers = {};
  const checkKeys = (id) => {
    const own = checkList.properties.find((p) => p.key.name === id);
    if (!own) return [];
    const sets = [
      ...new Set(
        findAll(own.value, (n) => n.type === "Identifier").map(
          ({ node }) => node.name,
        ),
      ),
    ].filter((name) => /^[A-Z]/.test(name));
    const facts = [
      ...new Set(
        findAll(
          own.value,
          (n) =>
            n.type === "MemberExpression" &&
            n.object.name === "s" &&
            !["flags", "verdict", "browser", "ip_kinds"].includes(
              n.property.name,
            ),
        ).map(({ node }) => node.property.name),
      ),
    ];
    const covered = sets
      .flatMap((name) => findAll(risk.initOf(name), () => true))
      .map(({ node }) => node.value)
      .filter((value) => signals[value]);
    if (covered.length) covers[id] = covered;
    const lists = sets.map((name) => risk.textOf(risk.declaration(name)));
    const text = risk.textOf(own).replace(/^/gm, "  ");
    return [
      keep(
        `check:${id}`,
        "server",
        risk,
        [...lists, `const SIGNAL_CHECKS = {\n${text},\n};`].join("\n\n"),
        risk.lineOf(own.start),
      ),
      ...(FACT_CODE[id]?.() ?? factKeys(id, facts)),
    ];
  };
  const mailClass = (id) =>
    findAll(
      policy.initOf("EMAIL_REASONS"),
      (n) => n.type === "Property" && n.value.value === id,
    )[0]?.node.key.name;
  const reasonKeys = (id) => {
    const hit = [policy, accounts].flatMap((source) =>
      source
        .literal(id)
        .filter(
          ({ parents }) =>
            parents.at(-1).type === "CallExpression" &&
            (parents.at(-1).callee.name === "add" ||
              parents.at(-1).callee.property?.name === "push"),
        )
        .map((found) => ({ source, found })),
    );
    if (hit.length) {
      const [{ source, found }] = hit;
      const call = statementOf(found, ["ExpressionStatement"]);
      const target =
        source === accounts ? statementOf(found, ["IfStatement"]) : call;
      const cut = source.slice(target, {
        focus: source === accounts ? target.node.test : target.node,
        skip: ["s", "config", "event", "reasons", "add", "method", "signals"],
        lines: source === accounts ? 0 : 32,
      });
      return [keep(`reason:${id}`, "server", source, cut.code, cut.line)];
    }
    return mailClass(id) ? [named(policy, "emailChecks", { lines: 1 })] : [];
  };

  const account = {};
  const accountIds = new Set([
    ...Object.keys(SIGNAL_CHECKS),
    ...Object.keys(SCORE_WEIGHTS),
    ...Object.keys(REASON_SIGNALS),
    ...Object.values(REASON_SIGNALS),
    "high_takeover_risk",
    "high_abuse_risk",
  ]);
  for (const id of accountIds) {
    if (Object.hasOwn(CONNECTOR_SIGNALS, id)) continue;
    const causes = Object.keys(REASON_SIGNALS).filter(
      (r) => REASON_SIGNALS[r] === id && !mailClass(r),
    );
    const keys = [
      ...checkKeys(id),
      ...reasonKeys(id),
      ...(Object.hasOwn(SIGNAL_CHECKS, id) ? [] : causes.flatMap(reasonKeys)),
    ];
    if (id === "subaddressed_email")
      keys.push(named(policy, "emailChecks", { lines: 1 }));
    if (keys.length) account[id] = [...new Set(keys)];
    else missing.push(`account:${id}`);
  }

  const limits = Object.fromEntries(
    Object.entries(account).map(([id, keys]) => [
      id,
      [
        ...new Set(
          keys.flatMap((key) =>
            [...snippets[key].code.matchAll(/\b(?:c|config)\.(\w+)/g)].map(
              ([, name]) => name,
            ),
          ),
        ),
      ],
    ]),
  );
  const behaviorScore = [
    named(behavior, "finish", {
      lines: 80,
      skip: ["traceDigest", "trace", "ctx", "flags", "signals", "round"],
    }),
  ];

  if (missing.length)
    throw new Error(
      `Rule details: no code found for ${missing.join(", ")}. If one was renamed or moved, teach capd/dashboard/rule-code/extract.mjs where it went. If it has no code, add it to WITHOUT_CODE with a sentence.`,
    );

  return {
    core: coreVersion,
    capd: capdVersion,
    about: {
      builtIn: BUILT_IN,
      signals: SIGNALS,
      account: ACCOUNT,
      agents: Object.fromEntries(
        KNOWN_AGENTS.map(([id, name]) => [
          id,
          agentAbout(id, name, agentCode[id] ?? []),
        ]),
      ),
    },
    snippets,
    signals,
    agents: agentCode,
    account,
    gating,
    covers,
    limits,
    behaviorScore,
    without,
    files: [detect, instrumentation, behavior, agents, verify, bundle]
      .map((s) => path.join(core, s.label.slice(9)))
      .concat(
        [risk, policy, store, email, accounts, judge, timezone].map((s) =>
          path.join(capdDir, "src", s.label.slice(9)),
        ),
      )
      .concat(
        [
          "policy/signals.js",
          "policy/signal-list.js",
          "policy/split-signals.js",
        ].map((file) => path.join(capdDir, "src", file)),
      ),
  };
}
