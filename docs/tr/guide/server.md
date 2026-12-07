---
search: false
head:
  - - meta
    - name: robots
      content: noindex, follow
---

# @cap.js/server

::: warning Eski kütüphane
`@cap.js/server` kütüphanesinin yerini [`capjs-core`](./capjs-core.md) aldı. Yeni projelerde `capjs-core` kullanın: kendi içinde durum tutmaz, Cloudflare Workers ve Lambda'da çalışır, [capd](./capd/index.md) de bunun üzerine kuruludur. `@cap.js/server` yalnızca SHA-256 sınamaları üretir; HashWX ve instrumentation desteği yoktur. [`@cap.js/server` kütüphanesinden geçiş](./capjs-core.md#how-it-differs-from-cap-js-server) bölümüne bakın.
:::

`@cap.js/server`, Cap'in sınamaları oluşturup doğrulayan sunucu tarafı kütüphanesidir. Tercih ettiğiniz paket yöneticisiyle kurabilirsiniz:

::: code-group

```bash [bun]
bun add @cap.js/server
```

```bash [npm]
npm i @cap.js/server
```

```bash [pnpm]
pnpm i @cap.js/server
```

:::

## Başlarken {#getting-started}

Sınamaları ve token'ları saklamak için bir veritabanına ihtiyacınız olacak. Aşağıdaki örnekte Bun'ın SQL modülü ve bir Postgres veritabanı kullanılıyor:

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

Ardından bunu backend'inize bağlayarak widget'ın ihtiyaç duyduğu route'ları dışarıya açabilirsiniz:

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

Bu örnekte Cap API'si `/cap/` altında bulunuyor. [Widget belgelerinde](./widget.md) anlatıldığı gibi bu yolu widget'ın `data-cap-api-endpoint` değeri olarak ayarlayın.

Biri CAPTCHA'yı tamamlayıp token'ı backend'inize gönderdiğinde, token'ı doğrulayıp kendi iş mantığınızla devam edebilirsiniz.

```js
const { success } = await cap.validateToken("...");

if (!success) throw new Error("invalid cap token");

// ...your logic
```

## Metotlar ve argümanlar {#methods-and-arguments}

#### `new Cap({ ... })`

**Argümanlar**

```json
{
  "disableAutoCleanup": false,

  "storage": {
    "challenges": {
      "store": "async (token, challengeData) => {}",
      "read": "async (token) => {}",
      "delete": "async (token) => {}",
      "deleteExpired": "async () => {}"
    },
    "tokens": {
      "store": "async (tokenKey, expires) => {}",
      "get": "async (tokenKey) => {}",
      "delete": "async (tokenKey) => {}",
      "deleteExpired": "async () => {}"
    }
  },

  "state": {
    "challengesList": {},
    "tokensList": {}
  }

  // deprecated:

  // used for json keyval storage
  // "tokens_store_path": ".data/tokensList.json",

  // disables all filesystem operations, usually used alongside editing the state
  // "noFSState": false,
}
```

`Cap` sınıfının seçeneklerini her zaman `cap.config` nesnesi üzerinden okuyabilir ya da değiştirebilirsiniz.

#### `await cap.createChallenge({ ... })`

**Argümanlar**

```json
{
  "challengeCount": 50,
  "challengeSize": 32,
  "challengeDifficulty": 4,
  "expiresMs": 600000
}
```

**Yanıt:** `{ challenge, token, expires }`

#### `cap.redeemChallenge({ ... })`

```json
{
  token,
  solutions
}
```

**Yanıt:** başarılıysa `{ success, token, expires }`, başarısızsa `{ success: false, message }`

#### `await cap.validateToken("...", { ... })`

**Argümanlar:**

```json
{
  "keepToken": false
}
```

**Yanıt:** `{ success }`

#### `await cap.cleanup()`

Süresi dolmuş tüm sınamaları ve token'ları temizler. Bu temizlik varsayılan olarak genellikle kendiliğinden yapılır.
