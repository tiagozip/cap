import { defaultPolicy, rules } from "./bundled.js";

export { defaultPolicy };

export const expandPolicy = async (
  doc,
  { read, from, warn = () => {} } = {},
) => {
  const override = (list, { action, rate_limit, only, except }) => {
    const keep = only && new Set([only].flat());
    const drop = new Set([except ?? []].flat());
    return list
      .filter((rule) => (!keep || keep.has(rule.name)) && !drop.has(rule.name))
      .map((rule) => ({
        ...rule,
        ...(action && { action }),
        ...(rate_limit && { rate_limit }),
      }));
  };
  const walk = async (entries, dir, seen) => {
    const out = [];
    for (const entry of entries ?? []) {
      if (!entry?.import) {
        out.push(entry);
        continue;
      }
      if (entry.import.startsWith("(cap)/")) {
        const name = entry.import.slice(6);
        if (seen.has(entry.import)) continue;
        if (!rules[name]) {
          warn(`skipping import ${entry.import}, which doesn't exist`);
          continue;
        }
        out.push(
          ...override(
            await walk(rules[name], dir, new Set([...seen, entry.import])),
            entry,
          ),
        );
        continue;
      }
      if (!read) {
        warn(`skipping import ${entry.import}, since files can't be read here`);
        continue;
      }
      const loaded = await read(entry.import, dir);
      if (!loaded) {
        warn(`skipping import ${entry.import}, which doesn't exist`);
        continue;
      }
      if (seen.has(loaded.path))
        throw new Error(`import cycle at ${entry.import}`);
      const list = Array.isArray(loaded.doc)
        ? loaded.doc
        : (loaded.doc?.bots ?? []);
      out.push(
        ...override(
          await walk(list, loaded.dir, new Set([...seen, loaded.path])),
          entry,
        ),
      );
    }
    return out;
  };
  return { ...doc, bots: await walk(doc.bots, from, new Set()) };
};
