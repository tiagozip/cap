import { Database } from "bun:sqlite";
import { expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

if (!process.env.CAP_WORKERD_CHILD) {
  test("rules and lists on D1", async () => {
    const child = Bun.spawn(
      [process.execPath, "test", "--conditions=workerd", import.meta.path],
      {
        cwd: `${import.meta.dir}/..`,
        env: { ...process.env, CAP_WORKERD_CHILD: "1" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [code, out, err] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    if (code !== 0) console.error(out, err);
    expect(code).toBe(0);
  });
} else {
  const sqlite = new Database(":memory:");
  sqlite.exec(
    readFileSync(
      join(import.meta.dir, "../../workers/migrations/0001_init.sql"),
      "utf8",
    ),
  );
  const exec = (sql, args) => {
    const query = sqlite.query(sql);
    if (/^\s*(SELECT|WITH)\b/i.test(sql) || /RETURNING/i.test(sql))
      return { results: query.all(...args), meta: { changes: 0 } };
    return { results: [], meta: { changes: query.run(...args).changes } };
  };
  const prepare = (sql, args = []) => ({
    bind: (...next) => prepare(sql, next),
    all: async () => exec(sql, args),
    run: async () => exec(sql, args),
    first: async () => exec(sql, args).results[0] ?? null,
    exec: () => exec(sql, args),
  });
  mock.module("cloudflare:workers", () => ({
    env: {
      DB: {
        prepare,
        batch: async (statements) =>
          sqlite.transaction(() => statements.map((s) => s.exec()))(),
      },
    },
    waitUntil: () => {},
  }));
  const { db } = await import("#db");
  const { editRules, rawRules, saveKeyRules } = await import(
    "../src/policy/rules.js"
  );
  const { migrateSharedLists } = await import(
    "../src/policy/list-migration.js"
  );
  const { addItems, copyIdOf, createList, getList } = await import(
    "../src/policy/lists.js"
  );

  test("rules saved at the same moment on D1 don't overwrite each other", async () => {
    const country = (value) => ({
      id: "a",
      name: "A",
      enabled: true,
      match: "all",
      conditions: [{ field: "country", op: "eq", value }],
      action: "flag",
    });
    await editRules("k1", () => [country("PT")]);
    const base = await rawRules("k1");
    const done = await Promise.all(
      ["ES", "FR", "IT"].map((v) =>
        saveKeyRules("k1", [country(v)], null, { base }),
      ),
    );
    expect(done.filter((d) => d.conflict === "key")).toHaveLength(2);
    const won = done.find((d) => !d.conflict);
    expect(await rawRules("k1")).toEqual(won.rules);
  });

  test("shared lists move to their projects on D1", async () => {
    await db.sadd("keys", "k1", "k2");
    await db.hmset("key:k1", ["created", "1"]);
    await db.hmset("key:k2", ["created", "2"]);
    const id = await createList({ name: "Bad IPs" });
    await addItems(id, [
      { kind: "ip", value: "192.0.2.1", note: "Scraper", ttl: 60 },
      { kind: "ip", value: "192.0.2.2" },
    ]);
    const onList = {
      id: "l",
      name: "L",
      enabled: true,
      match: "all",
      conditions: [{ field: "list", op: "in_list", value: id }],
      action: "flag",
    };
    for (const sk of ["k1", "k2"])
      await db.set(`rules:${sk}`, JSON.stringify([onList]));
    await migrateSharedLists();
    await migrateSharedLists();
    const copy = copyIdOf(id, "k2");
    expect((await getList(id)).project).toBe("k1");
    expect(await getList(copy)).toMatchObject({
      name: "Bad IPs",
      project: "k2",
    });
    expect(await db.send("HGETALL", [`list:${copy}:items`])).toEqual(
      await db.send("HGETALL", [`list:${id}:items`]),
    );
    expect((await rawRules("k1"))[0].conditions[0].value).toBe(id);
    expect((await rawRules("k2"))[0].conditions[0].value).toBe(copy);
  });
}
