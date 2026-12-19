---
outline: [2, 3]
description: "capjs-core, Cap'in iş kanıtı sınamalarını imzalı JWT'lerle üreten ve doğrulayan, durum tutmayan sunucu kütüphanesidir. Açık kaynak CAPTCHA'yı Workers'ta, Lambda'da ya da kendi backend'inizde çalıştırın."
---

# Çekirdek kütüphane

`capjs-core`, sınamaları kendi sunucunuzun içinde üretir ve doğrular. Durum tutmaz: her sınama imzalı bir JWT olduğundan veritabanına, dosya sistemine ya da bellek içi bir duruma ihtiyaç duymaz. Bu sayede Cloudflare Workers, Lambda ve diğer edge çalışma zamanlarında da çalışır. capd de bu kütüphanenin üzerine kuruludur.

Çoğu kişi için bunun yerine Cap'in sunucusu [capd](./capd/index.md) daha uygundur; kütüphanenin üzerine pano, istatistikler, hız sınırlama ve token depolama ekler. Kütüphaneyi, container çalıştıramadığınızda ya da sınamaları mevcut bir servisin içinde sunmak istediğinizde kullanın.

::: code-group

```sh [npm]
npm i capjs-core
```

```sh [pnpm]
pnpm add capjs-core
```

```sh [bun]
bun add capjs-core
```

:::

## Başlarken {#getting-started}

İki route gerekir: biri sınama oluşturur, diğeri çözümü kontrol eder. Widget'ın `data-cap-api-endpoint` değerini bu iki route'un ortak önekine ayarlayın; widget `<prefix>challenge` ve `<prefix>redeem` adreslerine istek gönderir.

```js
import { generateChallenge, validateChallenge } from "capjs-core";

const SECRET = process.env.CAP_SECRET;

app.post("/cap/challenge", async () => {
  return await generateChallenge(SECRET, { instrumentation: true });
});

app.post("/cap/redeem", async (req) => {
  return await validateChallenge(SECRET, req.body, { consumeNonce });
});
```

`SECRET` her sınamayı imzalar. En az 16 baytlık, uzun ve rastgele bir değer seçin ve tüm süreçlerde aynı değeri kullanın.

`consumeNonce`, çözülmüş bir sınamanın iki kez kullanılmasını engeller. Bu fonksiyonu kendi depolama katmanınız üzerinde siz yazarsınız. [Yeniden kullanımı önleme](#replay-prevention) bölümüne bakın.

## Token'ları doğrulama {#verifying-tokens}

`validateChallenge` başarılı olduğunda ziyaretçi için bir `token`, sizin için de bir `tokenKey` döndürür. Kütüphane ikisini de saklamaz; bu yüzden `tokenKey` değerini `expires` ile birlikte kendiniz kaydedin:

```js
const result = await validateChallenge(SECRET, req.body, { consumeNonce });
if (result.success) {
  await store.set(`cap-token:${result.tokenKey}`, result.expires);
}
return result;
```

Widget, `token` değerini formunuza aktarır. Form sunucunuza ulaştığında, gönderilen token'dan anahtarı türetip depoda arayın:

```js
import { createHash } from "node:crypto";

const [id, secret] = req.body["cap-token"].split(":");
const tokenKey = `${id}:${createHash("sha256").update(secret).digest("hex")}`;
const expires = await store.get(`cap-token:${tokenKey}`);

if (!expires || Number(expires) < Date.now()) {
  return new Response("invalid captcha", { status: 403 });
}
await store.delete(`cap-token:${tokenKey}`);
```

Anahtar silindiği için her token yalnızca bir kez kullanılabilir.

## HashWX {#format-2-hashwx}

`generateChallenge` varsayılan olarak [HashWX](./hashwx.md) iş kanıtı üretir; capd'nin yeni anahtarlar için kullandığı format da budur. HashWX, GPU'lara karşı SHA-256'dan çok daha dayanıklıdır. `instrumentation: true` ve `behavior` seçenekleri bunun yanına bir instrumentation sınaması ekler.

Protokolleri kendiniz belirlemek için bunları `format: 2` ile birlikte verin:

```js
return await generateChallenge(SECRET, {
  format: 2,
  protocols: ["hashwx", "instrumentation"],
});
```

`format: 1` verildiğinde SHA-256 iş kanıtına geri dönülür; `format` belirtmeden `challengeCount`, `challengeSize` ya da `challengeDifficulty` vermek de aynı sonucu doğurur. Widget formatı kendisi algılar, `validateChallenge` ise her iki formatı da işler. HashWX için widget 0.1.58 ya da daha yeni bir sürüm gerekir; widget sürümünü sabitlediyseniz kütüphaneyi güncellemeden önce widget'ı güncelleyin.

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `hashwxDifficulty` | `1_000_000` | Tüm alt sınamalar genelinde, bir çözüm için beklenen hash sayısı. |
| `hashwxChallengeCount` | `4` | Zorluğun bölündüğü alt sınama sayısı. Sayı arttıkça çözüm süreleri daha az rastgele olur. [İstemci maliyeti](./hashwx.md#cost) bölümüne bakın. |
| `hashwxNoncesPerHash` | `65_536` | Üretilen her hash fonksiyonunun kapsadığı nonce sayısı. |

HashWX anahtar ya da kurulum gerektirmez. İlk doğrulama sırasında küçük bir WebAssembly modülü derlenir; bunu önceden yapmak için uygulama açılırken `await hashwxReady()` çağırabilirsiniz.

Bazı çalışma zamanları, WebAssembly'nin çalışma sırasında derlenmesine izin vermez. Cloudflare Workers'ta önceden derlenmiş modül kendiliğinden gelir. Diğer ortamlarda modülü platformunuzun desteklediği şekilde içe aktarın ve ilk doğrulamadan önce kütüphaneye verin:

```js
import { setHashwxModule } from "capjs-core";
import hashwxModule from "capjs-core/hashwx.wasm";

setHashwxModule(hashwxModule);
```

## Yeniden kullanımı önleme {#replay-prevention}

`validateChallenge`, iş kanıtı doğrulandıktan sonra ve instrumentation kontrolünden önce `consumeNonce(signature, ttlMs)` fonksiyonunu çağırır. İmza yeniyse kaydedin ve `true` döndürün; daha önce kullanılmışsa `false` döndürün. İş kanıtı hatalı olan bir istek bu aşamaya hiç ulaşmaz, dolayısıyla gerçek bir ziyaretçinin sınamasını tüketemez. İş kanıtı geçerli olduğu hâlde instrumentation kontrolünden geçemeyen bir istek ise sınamayı tüketir; böylece bir bot, aynı iş kanıtıyla instrumentation kontrolünü yeniden deneyemez.

::: code-group

```js [Redis]
const consumeNonce = async (sig, ttlMs) =>
  (await redis.set(`cap:${sig}`, "1", "NX", "PX", ttlMs)) === "OK";
```

```js [Workers KV]
const consumeNonce = async (sig, ttlMs) => {
  if (await env.NONCES.get(`cap:${sig}`)) return false;
  await env.NONCES.put(`cap:${sig}`, "1", { expirationTtl: Math.max(60, Math.ceil(ttlMs / 1000)) });
  return true;
};
```

```js [Postgres]
const consumeNonce = async (sig, ttlMs) => {
  try {
    await sql`INSERT INTO cap_nonces (sig, expires_at) VALUES (${sig}, ${new Date(Date.now() + ttlMs)})`;
    return true;
  } catch (e) {
    if (e.code === "23505") return false;
    throw e;
  }
};
```

:::

Workers KV atomik değildir; bu yüzden aynı anda gelen iki isteğin ikisi de geçebilir. Bu sizin için önemliyse Durable Object kullanın.

## Instrumentation

`instrumentation: true`, format 1 sınamalarına bir [instrumentation sınaması](./instrumentation.md) ekler. Format 2'de `"instrumentation"` değerini `protocols` dizisine ekleyin. İki durumda da `true` yerine bir nesne verebilirsiniz:

```js
instrumentation: {
  blockAutomatedBrowsers: true,
  obfuscationLevel: 3,
}
```

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `blockAutomatedBrowsers` | `false` | [Otomasyonlu tarayıcılardan](./instrumentation.md#automated-browser-detection) gelen çözümleri `instr_automated_browser` koduyla reddeder. |
| `detectAutomatedInteractions` | `false` | `riskFlags` listesine `interaction_synthetic_clicks` ve `interaction_synthetic_keydowns` ekler. [Etkileşim tespiti](./instrumentation.md#interaction-detection) bölümüne bakın. |
| `blockAutomatedInteractions` | `false` | Bu çözümleri `instr_automated_interaction` koduyla reddeder. Tespiti de açar. |
| `noWasm` | `false` | İstemci WebAssembly çalıştıramadığını bildirdiği için SHA-256 sınaması ürettiğinizde açın. WebAssembly, kontrolün çalıştığı iframe'de derlenebiliyorsa çözüm `instr_wasm_available` koduyla reddedilir; derlenemiyorsa çözüme `wasm_fallback` risk işareti eklenir. |
| `obfuscationLevel` | `5` | 1 ile 10 arasında bir değer. 1 ile 3 arasındaki düzeyler boşlukları temizler, 4 ile 7 arası ayrıca string'leri kodlar ve kodu küçültür, 8 ile 10 arası ise kuruluysa `javascript-obfuscator` çalıştırır. Düzey yükseldikçe üretim yavaşlar. |

8 ile 10 arasındaki düzeyler isteğe bağlı `javascript-obfuscator` paketini gerektirir ve her sınamada event loop'u onlarca milisaniye boyunca bloke eder. Bu yüzden bu düzeyleri trafiği düşük route'lara ayırın ya da script'leri `instrumentationGenerator` ile bir worker havuzunda üretin. Bu fonksiyon instrumentation seçeneklerini alır ve `generateInstrumentation` ile aynı yapıda bir sonuç döndürmelidir.

## Davranış ve agent'lar {#behavior-and-agents}

`behavior`, [davranış puanlamasını](./instrumentation.md#behavior-scoring) ve [agent engellemeyi](./instrumentation.md#ai-agent-detection) açar. Sınamada instrumentation yoksa bir instrumentation sınaması ekler. Politika sınama token'ına imzalanarak eklendiği için istemci bunu kapatamaz.

```js
await generateChallenge(SECRET, {
  format: 2,
  protocols: ["hashwx", "instrumentation"],
  behavior: { block: true, blockAgents: "identified" },
});
```

`behavior: true` yalnızca puanlar, engellemez. Nesne şu seçenekleri alır:

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `block` | `false` | Kararı `automated` olan çözümleri `behavior_automated`, `no_interaction` olanları `behavior_no_interaction` koduyla reddeder. |
| `threshold` | `0.75` | Kararı `automated` yapan puan eşiği, 0,1 ile 1 arasında bir değer. |
| `strict` | `false` | Yalnızca zayıf işaretlerden oluşan puanlara uygulanan 0,6 üst sınırını kaldırır. |
| `requireInteraction` | `true` | Görünmez ve kayan modda, `block` açıkken `no_interaction` kararlarının geçmesine izin vermek için `false` yapın. |
| `blockAgents` | `false` | `"identified"` yüksek güvenle tespit edilen agent'ları, `"all"` ise tespit edilen tüm agent'ları `behavior_agent` koduyla reddeder. |
| `allowVerifiedAgents` | `false` | Web Bot Auth imzası doğrulanan agent'ların `blockAgents` engeline takılmadan geçmesine izin verir. |

Davranış izi içermeyen bir çözüm, politika ne olursa olsun her zaman `behavior_missing` koduyla reddedilir.

İstek header'larını agent kanıtı olarak kullanmak için `/redeem` isteğini `validateChallenge` fonksiyonuna verin:

```js
const result = await validateChallenge(SECRET, body, {
  consumeNonce,
  request: { method: req.method, url: fullUrl, headers: req.headers },
  verifyWebBotAuth: true,
});
```

Web Bot Auth URL'yi de imzaladığı için `url` tam URL olmalıdır. `verifyWebBotAuth: true` olduğunda, `Signature-Agent` header'ı taşıyan bir istek agent'ın anahtar dizinine göre kontrol edilir; `validateChallenge` bu dizini HTTPS üzerinden indirir ve bir saat önbellekte tutar. Yalnızca Cap'in tanıdığı imzalayanlara ve `trustedSignatureAgents` içindeki origin'lere güvenir. Yeniden kullanılan imzaları reddetmek için `webBotAuthNonceCheck(nonce, ttlMs)` verin; bu fonksiyon `consumeNonce` gibi çalışır. İmzalanan `@authority`, `url` içindeki host ile eşleşmelidir. Bir proxy `url` değerini iç ağdaki bir adrese çeviriyorsa dışarıya açık host adınızı `webBotAuthAuthority` olarak verin.

`behaviorReplayCheck(digest, ttlMs)` aynı işi davranış izleri için yapar. Özet daha önce görüldüyse `true` döndürün; iz `bh_replayed` işaretini alır. Yalnızca 8 ya da daha fazla işaretçi hareketi ve tuş basışı içeren izlerin özeti çıkarılır.

Davranış puanlaması açıkken başarılı bir sonuç `behavior: { score, verdict, flags, signals, agent }` içerir. Kapalıyken kanıt bulunan her durumda `agent` en üst düzeyde döndürülür; bu nesne yalnızca sayfadaki izlerden ve header'lardan oluşturulur ve agent hiçbir zaman engellenmez. İki durumda da tespit edilen bir agent, `riskFlags` listesine `agent:<name>` ekler. `agent` şuna benzer:

```js
{
  detected: true,
  name: "claude-in-chrome",
  confidence: "high",
  verified: false,
  evidence: ["artifact:cic_active"],
}
```

## API

### `generateChallenge(secret, options?)`

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `challengeCount` | `50` | Sınama başına SHA-256 bulmacası sayısı. |
| `challengeSize` | `32` | Hex karakter cinsinden salt uzunluğu. |
| `challengeDifficulty` | `4` | Hex karakter cinsinden gereken hash öneki uzunluğu. |
| `expiresMs` | `600_000` | Ziyaretçinin sınamayı çözmesi için tanınan süre. |
| `scope` | yok | Sınamaya bağlanan bir metin değeri. Doğrulamada da aynı değer verilmelidir. |
| `extra` | yok | JWT'ye gömülen veri. Token'ı elinde bulunduran herkes bu veriyi okuyabilir. |
| `instrumentation` | `false` | [Instrumentation](#instrumentation) bölümüne bakın. |
| `instrumentationGenerator` | `generateInstrumentation` | Instrumentation script'ini üreten async fonksiyon. |
| `behavior` | `false` | [Davranış ve agent'lar](#behavior-and-agents) bölümüne bakın. |
| `format`, `protocols` | HashWX ile format 2 | [HashWX](#format-2-hashwx) bölümüne bakın. `protocols` olmadan `keypair` ya da `rsw` verilirse kullanımdan kaldırılmış RSW protokolü seçilir. |
| `hashwxDifficulty`, `hashwxChallengeCount`, `hashwxNoncesPerHash` | bkz. [HashWX](#format-2-hashwx) | Format 2 için HashWX ayarları. |
| `keypair`, `t`, `rsw` | yok | Kullanımdan kaldırılmış RSW protokolünün ayarları. |

Format 1 `{ challenge, token, expires, instrumentation? }`, format 2 ise `{ token, format: 2, challenges, expires }` döndürür. Davranış puanlaması açıksa ikisine de `behavior: true` eklenir. Nesnenin tamamını widget'a gönderin.

### `validateChallenge(secret, body, options?)`

`body`, widget'ın `/redeem` adresine gönderdiği gövdedir. Seçenekler şunlardır:

| Seçenek | Varsayılan | Açıklama |
| --- | --- | --- |
| `consumeNonce` | yok | [Yeniden kullanımı önleme](#replay-prevention) bölümüne bakın. |
| `scope` | yok | Sınamanın kapsamıyla eşleşmelidir. |
| `tokenTtlMs` | `1_200_000` | Ziyaretçiye verilen token'ın geçerlilik süresi. |
| `signToken` | `id:secret` | `{ scope, expires, iat }` nesnesini alıp kendi token'ınızı döndüren fonksiyon. Bu durumda sonuçta `tokenKey` yer almaz. |
| `request` | yok | `{ method, url, headers }` biçiminde `/redeem` isteği. [Davranış ve agent'lar](#behavior-and-agents) bölümüne bakın. |
| `verifyWebBotAuth` | `false` | `request` üzerindeki Web Bot Auth imzalarını doğrular. |
| `fetch` | global `fetch` | Web Bot Auth anahtar dizinlerini indirmek için kullanılır. |
| `trustedSignatureAgents` | yok | Güvenilecek ek imzalayan origin'ler, ör. `"https://agent.example.com"`. |
| `webBotAuthNonceCheck` | yok | Yeniden kullanılan Web Bot Auth imzalarını reddeder. |
| `webBotAuthAuthority` | `request.url` içindeki host | Web Bot Auth imzalarının kapsaması gereken host. |
| `behaviorReplayCheck` | yok | Yeniden kullanılan davranış izlerini işaretler. |

Doğrulama başarılı olursa `{ success: true, token, tokenKey, expires, scope, iat, riskFlags }` döndürür; [davranış ve agent'lar](#behavior-and-agents) bölümünde anlatıldığı gibi buna `behavior` ya da `agent` da eklenir. `riskFlags`, `native_tamper` veya `legacy_widget` gibi tek başına engellemeye yol açmayan sinyalleri listeler; böylece o ziyaretçi için zorluğu artırabilirsiniz. [Tarayıcı kontrolü işaretleri](./instrumentation.md#automated-browser-detection) ve [davranış işaretleri](./instrumentation.md#behavior-scoring) instrumentation sayfasında listelenir.

Hata durumunda `{ success: false, reason }` döndürür. Instrumentation hatalarında ayrıca `instr_error: true` bulunur; `instr_automated_browser` ve `instr_automated_interaction` hatalarında bir `blockedBy` listesi, davranış hatalarında ise `behavior` alanı yer alır. Tüm `reason` değerleri [hata kodları tablosunda](./error-codes.md) listelenir.

### Alt düzey export'lar {#lower-level-exports}

Bu export'ları capd ve testler kullanır; size yalnızca kendi pipeline'ınızı kurarken gerekir.

| Export | Açıklama |
| --- | --- |
| `generateInstrumentation(opts?)` | Bir instrumentation script'i ve onu kontrol etmek için gereken meta veriyi üretir. |
| `verifyInstrumentationResult(meta, payload, now?)` | Bir sonucu bu meta veriye göre kontrol eder. `{ valid, reason?, riskFlags?, blockedBy?, checks?, agent?, trace? }` döndürür. |
| `serializeBound(data)`, `canonicalize(value)` | Toplanan veriyi script'in yaptığı şekilde serileştirir. |
| `boundValues(binding, serialized)` | Bu veri için bir sonucun içermesi gereken sayıları verir. |
| `MAX_BOUND_DATA` | Kabul edilen en uzun serileştirilmiş veri: 65.536 karakter. |
| `detectAutomation(vector)` | Otomasyonlu tarayıcı kontrollerini kendi topladığınız tarayıcı bilgileri üzerinde çalıştırır. `{ pass, checks, blockedBy, riskFlags }` döndürür. |
| `analyzeBehavior(trace, ctx?)` | Bir davranış izini puanlar. `ctx`, `{ replayed, strict, threshold }` alır. `{ score, verdict, flags, signals, digest }` döndürür. |
| `BEHAVIOR_WEIGHTS`, `DEFAULT_BEHAVIOR_THRESHOLD`, `WEAK_CAP` | İşaret ağırlıkları, `0.75` ve `0.6`. |
| `agentFromHeaders(headers)` | `User-Agent`, `Signature-Agent` ve `Sec-CH-UA-Platform` header'larından agent kanıtı çıkarır. |
| `agentFromTrace(trace)` | Bir davranış izindeki tıklama ve yazma zamanlamasından agent kanıtı çıkarır. Yalnızca `analyzeBehavior` fonksiyonunun `bh_malformed` olarak işaretlemediği izleri verin. |
| `summarizeAgent(evidence, verification?)` | Kanıtları ve isteğe bağlı bir `verifyWebBotAuth` sonucunu birleştirerek `agent` nesnesini oluşturur; kanıt yoksa `null` döndürür. |
| `verifyWebBotAuth(req, opts?)` | Bir Web Bot Auth imzasını doğrular. Promise olarak `{ verified, agent?, origin?, keyid?, reason? }` döndürür. |
| `parseSignatureAgent(value)` | Bir `Signature-Agent` header'ını `{ label, url }` girdilerine ayrıştırır. |
| `hashwxReady()`, `setHashwxModule(module)` | HashWX modülünü önceden derler ya da hazır bir modül sağlar. [HashWX](#format-2-hashwx) bölümüne bakın. |
| `hashwxTarget(difficulty)`, `hashwxSeed(challenge, block)`, `hashwxHash(state, seed, nonce)` | HashWX'in temel yapı taşları. `state` değeri `hashwxReady()` çağrısından gelir. |
| `DEFAULT_HASHWX_DIFFICULTY`, `DEFAULT_HASHWX_CHALLENGE_COUNT`, `DEFAULT_HASHWX_NONCES_PER_HASH` | `1_000_000`, `4` ve `65_536`. |
| `generateRswKeypair(bits?)`, `serializeRswKeypair(kp)`, `deserializeRswKeypair(s)`, `buildRswMinter(args, opts?)` | Kullanımdan kaldırılmış RSW protokolü için anahtarlar ve minter'lar. |

## `@cap.js/server` kütüphanesinden geçiş {#how-it-differs-from-cap-js-server}

`@cap.js/server`, yerini bu kütüphaneye bırakan eski kütüphanedir. Sınamaları ve token'ları sizin yapılandırdığınız bir depolamada tutuyordu. `capjs-core` ise hiçbir şey saklamaz: sınamalar imzalı JWT'lerdir, yeniden kullanımı önleme `consumeNonce` üzerinden yapılır ve `tokenKey` değerini [token'ları doğrulama](#verifying-tokens) bölümünde gösterildiği gibi kendiniz saklarsınız. Dosya sistemine hiç dokunmadığı için Workers ve Lambda üzerinde de çalışır.
