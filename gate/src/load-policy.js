import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, resolve } from "node:path";
import { parse } from "yaml";
import { defaultPolicy, expandPolicy } from "./expand.js";
import { buildPolicy } from "./policy.js";

const readDoc = async (path) => {
  const text = await readFile(path, "utf8");
  return path.endsWith(".json") ? JSON.parse(text) : parse(text);
};

const read = async (file, from) => {
  const path = isAbsolute(file) ? file : resolve(from, file);
  if (!(await stat(path).catch(() => null))) return null;
  return { path, dir: dirname(path), doc: await readDoc(path) };
};

export const loadPolicyDoc = async (file, { warn } = {}) => {
  if (!file) return expandPolicy(defaultPolicy, { warn });
  const path = resolve(file);
  return expandPolicy(await readDoc(path), { read, from: dirname(path), warn });
};

export const loadPolicy = async (file, options = {}) =>
  buildPolicy(await loadPolicyDoc(file, options), options);
