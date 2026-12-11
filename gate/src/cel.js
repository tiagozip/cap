export const goRegex = (source) => {
  let flags = "";
  let text = String(source).trim();
  if (/\(\?[a-z]*i[a-z]*[:)]/.test(text)) flags = "i";
  text = text
    .replace(/\(\?[a-z]+\)/g, "")
    .replace(/\(\?[a-z]+:/g, "(?:")
    .replace(/\(\?P</g, "(?<")
    .replace(/\\A/g, "^")
    .replace(/\\z/g, "$");
  return new RegExp(text, flags);
};

const tokenize = (src) => {
  const tokens = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (["&&", "||", "==", "!=", "<=", ">="].includes(two)) {
      tokens.push({ t: "op", v: two });
      i += 2;
      continue;
    }
    if ("!<>()[].,".includes(c)) {
      tokens.push({ t: "op", v: c });
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let out = "";
      i++;
      while (i < src.length && src[i] !== c) {
        if (src[i] === "\\") {
          const n = src[++i];
          out += n === "n" ? "\n" : n === "t" ? "\t" : n;
        } else out += src[i];
        i++;
      }
      if (src[i] !== c) throw new Error("unterminated string");
      tokens.push({ t: "str", v: out });
      i++;
      continue;
    }
    const num = /^-?\d+(?:\.\d+)?/.exec(src.slice(i));
    if (num) {
      tokens.push({ t: "num", v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (id) {
      tokens.push({ t: "id", v: id[0] });
      i += id[0].length;
      continue;
    }
    throw new Error(`unexpected "${c}"`);
  }
  return tokens;
};

const methods = {
  contains: (s, x) => String(s).includes(x),
  startsWith: (s, x) => String(s).startsWith(x),
  endsWith: (s, x) => String(s).endsWith(x),
  matches: (s, re) => goRegex(re).test(String(s)),
  size: (s) => s?.size ?? s?.length ?? 0,
  lowerAscii: (s) => String(s).toLowerCase(),
};

const lookup = (container, key) =>
  typeof container?.get === "function"
    ? (container.get(key) ?? "")
    : (container?.[key] ?? "");

const has = (container, key) =>
  typeof container?.has === "function"
    ? container.has(key)
    : Object.hasOwn(container ?? {}, key);

export const compileCel = (src) => {
  const tokens = tokenize(src);
  let p = 0;
  const peek = (v) => tokens[p]?.t === "op" && tokens[p].v === v;
  const take = (v) => {
    if (!peek(v)) throw new Error(`expected "${v}" in ${src}`);
    p++;
  };

  const primary = () => {
    const tok = tokens[p++];
    if (!tok) throw new Error(`unexpected end of ${src}`);
    if (tok.t === "str" || tok.t === "num") return () => tok.v;
    if (tok.t === "id") {
      if (tok.v === "true") return () => true;
      if (tok.v === "false") return () => false;
      if (peek("(")) {
        p++;
        const arg = or();
        const args = [arg];
        while (peek(",")) {
          p++;
          args.push(or());
        }
        take(")");
        const name = tok.v;
        return async (env) => {
          const fn = env.functions?.[name] ?? methods[name];
          if (!fn) throw new Error(`unsupported function ${name}`);
          return fn(...(await Promise.all(args.map((a) => a(env)))));
        };
      }
      return (env) => {
        if (!(tok.v in env)) throw new Error(`unsupported variable ${tok.v}`);
        return env[tok.v];
      };
    }
    if (tok.v === "(") {
      const inner = or();
      take(")");
      return inner;
    }
    throw new Error(`unexpected "${tok.v}" in ${src}`);
  };

  const postfix = () => {
    let node = primary();
    for (;;) {
      if (peek(".")) {
        p++;
        const name = tokens[p++]?.v;
        const fn = methods[name];
        if (!fn) throw new Error(`unsupported method ${name}`);
        take("(");
        const args = [];
        while (!peek(")")) {
          args.push(or());
          if (peek(",")) p++;
        }
        take(")");
        const target = node;
        node = async (env) =>
          fn(
            await target(env),
            ...(await Promise.all(args.map((a) => a(env)))),
          );
      } else if (peek("[")) {
        p++;
        const key = or();
        take("]");
        const target = node;
        node = async (env) => lookup(await target(env), await key(env));
      } else return node;
    }
  };

  const unary = () => {
    if (peek("!")) {
      p++;
      const inner = unary();
      return async (env) => !(await inner(env));
    }
    const left = postfix();
    const tok = tokens[p];
    const op =
      tok?.t === "op" && ["==", "!=", "<", "<=", ">", ">="].includes(tok.v)
        ? tok.v
        : tok?.t === "id" && tok.v === "in"
          ? "in"
          : null;
    if (!op) return left;
    p++;
    const right = postfix();
    const ops = {
      "==": (a, b) => a === b,
      "!=": (a, b) => a !== b,
      "<": (a, b) => a < b,
      "<=": (a, b) => a <= b,
      ">": (a, b) => a > b,
      ">=": (a, b) => a >= b,
      in: (a, b) => (Array.isArray(b) ? b.includes(a) : has(b, a)),
    };
    return async (env) => ops[op](await left(env), await right(env));
  };

  const and = () => {
    let node = unary();
    while (peek("&&")) {
      p++;
      const l = node;
      const r = unary();
      node = async (env) => (await l(env)) && r(env);
    }
    return node;
  };

  const or = () => {
    let node = and();
    while (peek("||")) {
      p++;
      const l = node;
      const r = and();
      node = async (env) => (await l(env)) || r(env);
    }
    return node;
  };

  const root = or();
  if (p !== tokens.length)
    throw new Error(`unexpected "${tokens[p].v}" in ${src}`);
  return async (env) => Boolean(await root(env));
};

export const compileExpression = (expr) => {
  if (typeof expr === "string") return compileCel(expr);
  if (expr?.all) {
    const parts = expr.all.map(compileExpression);
    return async (env) => {
      for (const f of parts) if (!(await f(env))) return false;
      return true;
    };
  }
  if (expr?.any) {
    const parts = expr.any.map(compileExpression);
    return async (env) => {
      for (const f of parts) if (await f(env)) return true;
      return false;
    };
  }
  throw new Error("expression must be a string or an all/any list");
};
