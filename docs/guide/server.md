---
search: false
head:
  - - meta
    - name: robots
      content: noindex, follow
---

# @cap.js/server

::: warning Legacy library
`@cap.js/server` is superseded by [`capjs-core`](./capjs-core.md). New projects should use `capjs-core`, which keeps no state of its own, runs on Cloudflare Workers and Lambda, and is what [capd](./capd/index.md) is built on. `@cap.js/server` only issues SHA-256 challenges, without HashWX or instrumentation. See [migrating from `@cap.js/server`](./capjs-core.md#how-it-differs-from-cap-js-server).
:::

`@cap.js/server` is Cap's older server-side library for creating and validating challenges. Install it from npm:

```bash
npm i @cap.js/server
```

## Setup

The library needs a database for challenges and tokens. This setup stores both in Postgres through Bun's SQL module:

```js
import Cap from "@cap.js/server";
import { SQL } from "bun";

const db = new SQL(`postgres://user:password@localhost:5432/dbname`);

await db`
  CREATE TABLE IF NOT EXISTS challenges (
    token TEXT PRIMARY KEY,
    data JSONB NOT NULL,
    expires BIGINT NOT NULL
  );
`;

await db`
  CREATE TABLE IF NOT EXISTS tokens (
    key TEXT PRIMARY KEY,
    expires BIGINT NOT NULL
  );
`;

const cap = new Cap({
  storage: {
    challenges: {
      store: async (token, challengeData) => {
        await db`
          INSERT INTO challenges (token, data, expires)
          VALUES (${token}, ${challengeData}, ${challengeData.expires})
          ON CONFLICT (token)
          DO UPDATE SET
            data = EXCLUDED.data,
            expires = EXCLUDED.expires
        `;
      },

      read: async (token) => {
        const [row] = await db`
          SELECT data, expires
          FROM challenges
          WHERE token = ${token}
            AND expires > ${Date.now()}
          LIMIT 1
        `;

        return row ? { challenge: row.data, expires: Number(row.expires) } : null;
      },

      delete: async (token) => {
        await db`
          DELETE FROM challenges
          WHERE token = ${token}
        `;
      },

      deleteExpired: async () => {
        await db`
          DELETE FROM challenges
          WHERE expires <= ${Date.now()}
        `;
      },
    },

    tokens: {
      store: async (tokenKey, expires) => {
        await db`
          INSERT INTO tokens (key, expires)
          VALUES (${tokenKey}, ${expires})
          ON CONFLICT (key)
          DO UPDATE SET
            expires = EXCLUDED.expires
        `;
      },

      get: async (tokenKey) => {
        const [row] = await db`
          SELECT expires
          FROM tokens
          WHERE key = ${tokenKey}
            AND expires > ${Date.now()}
          LIMIT 1
        `;

        return row ? Number(row.expires) : null;
      },

      delete: async (tokenKey) => {
        await db`
          DELETE FROM tokens
          WHERE key = ${tokenKey}
        `;
      },

      deleteExpired: async () => {
        await db`
          DELETE FROM tokens
          WHERE expires <= ${Date.now()}
        `;
      },
    },
  },
});

export default cap;
```

Then expose the two routes the widget calls:

::: code-group

```js [Elysia]
import { Elysia } from "elysia";
import cap from "./cap.js";

new Elysia()
  .post("/cap/challenge", async () => {
    return await cap.createChallenge();
  })
  .post("/cap/redeem", async ({ body, set }) => {
    const { token, solutions } = body;
    if (!token || !solutions) {
      set.status = 400;
      return { success: false };
    }
    return await cap.redeemChallenge({ token, solutions });
  })
  .listen(3000);
```

```js [Express]
import express from "express";
import cap from "./cap.js";

const app = express();
app.use(express.json());

app.post("/cap/challenge", async (req, res) => {
  res.json(await cap.createChallenge());
});

app.post("/cap/redeem", async (req, res) => {
  const { token, solutions } = req.body;
  if (!token || !solutions) {
    return res.status(400).json({ success: false });
  }
  res.json(await cap.redeemChallenge({ token, solutions }));
});

app.listen(3000);
```

```js [Fastify]
import Fastify from "fastify";
import cap from "../cap.js";

const fastify = Fastify();

fastify.post("/cap/challenge", async (req, res) => {
  res.send(await cap.createChallenge());
});

fastify.post("/cap/redeem", async (req, res) => {
  const { token, solutions } = req.body;
  if (!token || !solutions) {
    return res.code(400).send({ success: false });
  }
  res.send(await cap.redeemChallenge({ token, solutions }));
});

fastify.listen({ port: 3000 });
```

:::

With these routes, set the widget's [`data-cap-api-endpoint`](./widget.md#usage) to `/cap/`.

When a form arrives with a token, validate it before you act on the submission:

```js
const { success } = await cap.validateToken("...");

if (!success) throw new Error("invalid cap token");
```

## API reference

| Method | Arguments | Returns |
| --- | --- | --- |
| `new Cap(options)` | See the next table | A `Cap` instance. You can read or change its options on `cap.config`. |
| `await cap.createChallenge(options?)` | `challengeCount` 50, `challengeSize` 32, `challengeDifficulty` 4, `expiresMs` 600000 | `{ challenge, token, expires }` |
| `await cap.redeemChallenge({ token, solutions })` | The widget's redeem body | `{ success, token, expires }`, or `{ success: false, message }` |
| `await cap.validateToken(token, options?)` | `keepToken`, `false` by default | `{ success }` |
| `await cap.cleanup()` | None | Deletes all expired challenges and tokens. |

The constructor takes these options:

| Option | Description |
| --- | --- |
| `storage.challenges` | `store(token, challengeData)`, `read(token)`, `delete(token)` and `deleteExpired()` |
| `storage.tokens` | `store(tokenKey, expires)`, `get(tokenKey)`, `delete(tokenKey)` and `deleteExpired()` |
| `state` | In-memory `challengesList` and `tokensList` |
| `disableAutoCleanup` | Turns off automatic cleanup. By default the library cleans up when the process exits, and at most once every 5 minutes during `createChallenge`, `redeemChallenge` and `validateToken`. |
| `tokens_store_path` | Deprecated. The JSON file for tokens without a `storage` config, `.data/tokensList.json` by default. |
| `noFSState` | Deprecated. `true` turns off all filesystem operations, and was usually set together with `state`. |
