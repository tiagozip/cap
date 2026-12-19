---
description: "Cap'in görünmez modu: Açık kaynak CAPTCHA'yı new Cap() ve solve() çağrılarıyla kendi JavaScript kodunuzdan, iş kanıtıyla ve görünür bir widget olmadan çalıştırın."
---

# Görünmez mod

Görünmez mod, sayfada hiçbir şey göstermeden sınamayı doğrudan kendi kodunuzdan çözer. Beğen düğmesi ya da arka planda gönderilen bir istek gibi form kullanılmayan işlemler için uygundur.

```js
import Cap from "cap-widget";

const cap = new Cap({ apiEndpoint: "https://cap.example.com/<site-key>/" });
const { token } = await cap.solve();
```

CDN script'iyle yüklendiğinde `Cap` global olarak tanımlıdır; içe aktarmanız gerekmez.

## API

### `new Cap(config, element?)`

`config.apiEndpoint` zorunludur; yalnızca [`CAP_CUSTOM_FETCH`](./widget.md#options) ayarladıysanız vermeyebilirsiniz. Yapılandırma nesnesindeki diğer anahtarlar widget'a nitelik olarak aktarılır, yani [widget nitelikleri](./widget.md#attributes) burada da çalışır:

```js
const cap = new Cap({
  apiEndpoint: "https://cap.example.com/<site-key>/",
  "data-cap-worker-count": "4",
});
```

Cap, `element` verilmediğinde titreşimi kapalı, gizli bir `<cap-widget>` oluşturur. Gizli widget önceden sınama almaz ve çözmez; bu yüzden bütün iş `solve()` çağrıldığında yapılır. Var olan bir widget'ı bu şekilde yönetmek için onu ikinci parametre olarak verin.

### `cap.solve()`

Bir sınama alır ve çözer. Dönen promise'in sonucu `{ success, token }` olur.

Bir hata olursa `error` olayı tetiklenir ve promise bir `Error` ile reddedilir. Bu hatanın `code` alanı [hata kodlarından](./error-codes.md) biridir; ör. [engellenen bir iframe](./widget.md#content-security-policy) için `instr_csp_blocked`:

```js
try {
  const { token } = await cap.solve();
} catch (err) {
  console.error(err.code, err.message);
}
```

Bir çözüm sürerken yapılan çağrının sonucu `undefined` olur.

### `cap.token`

Son çözümden elde edilen token; yoksa `null`.

### `cap.reset()`

Token'ı temizler.

### `cap.addEventListener(type, listener)`

Widget'ın [olaylarını](./widget.md#events) dinler:

```js
cap.addEventListener("progress", (e) => {
  console.log(`${e.detail.progress}%`);
});
```

## Davranış puanlaması yapan anahtarlar {#keys-with-behavior-scoring}

Görünmez modda çözümler widget'a tıklanmadan yapılır. [Davranış puanlaması yapan](./instrumentation.md#behavior-scoring) anahtarlarda bu çözümlerin kararı `no_interaction` olur. Bu yüzden engelleme açık olan ve etkileşim isteyen anahtarlarda reddedilirler. Çekirdek kütüphanede bu route'lar için `behavior` politikasında `requireInteraction: false` ayarlayın.
