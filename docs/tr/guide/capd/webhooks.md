---
description: "Olayları, özetleri ve güncelleme bildirimlerini capd'den imzalı bir webhook'a ya da Discord, Slack, Telegram, ntfy ve 17 başka servise gönderin."
---

# Webhook'lar

capd'de iki tür webhook vardır:

- **Anahtar webhook'ları** tek bir site anahtarının trafiğiyle ilgili mesaj gönderir. Bunları anahtarın **Configuration** sekmesindeki **Webhooks** bölümünden ekleyin.
- **Sunucu webhook'ları** sunucunun kendisiyle ilgili mesaj gönderir: girişler, değişiklikler ve güncellemeler. Bunları **Instance settings > Webhooks** altından ekleyin.

Ekleme penceresi, seçtiğiniz servise ve koşullara göre mesajın canlı önizlemesini gösterir.

## Anahtar webhook'u koşulları {#key-webhook-conditions}

**Send when** alanına istediğiniz kadar koşul ekleyebilirsiniz. Bir olay bu koşullardan en az biriyle eşleştiğinde webhook mesaj gönderir.

| Koşul | Ne zaman gönderir |
| --- | --- |
| Every event | Herhangi bir sınama, çözüm ya da token kontrolü olduğunda |
| Every challenge | Bir ziyaretçinin tarayıcısı bulmaca istediğinde |
| Every passed solve | Bir ziyaretçi bulmacayı çözüp token aldığında |
| Every token check | Backend'iniz siteverify'ı çağırdığında |
| Blocked requests | Kurallar, listeler ya da tespit mekanizması bir isteği engellediğinde |
| Failed solves | Yanlış bir yanıt geldiğinde ya da süresi dolmuş veya daha önce kullanılmış bir sınama gönderildiğinde |
| Rate-limited requests | Bir ziyaretçi hız sınırını aştığında |
| Failed token checks | Backend'iniz doğrulanamayan bir token gönderdiğinde |
| Solves with risk flags | Çözüm kabul edildiği halde bir tespit sinyali tetiklendiğinde |
| Risk score over a value | Davranış puanlaması çözüme belirlediğiniz puan ya da daha yüksek bir puan verdiğinde |
| AI agents | Bilinen bir yapay zeka agent'ı ya da tarayıcısı sınamayı çözdüğünde |
| Specific reasons | Bir engelleme ya da başarısız deneme, seçtiğiniz nedenlerden birine dayandığında |
| Rule matches | Herhangi bir kural ya da yalnızca seçtiğiniz kurallar eşleştiğinde |

Bazı koşullar daha da daraltılabilir. **Solves with risk flags** ve **AI agents** koşullarına bir işaret ya da agent listesi verebilirsiniz; listeyi boş bırakırsanız hepsiyle eşleşir. **Risk score over a value** ise 0,05 ile 1 arasında bir puan alır.

**From** ayarı tüm koşulları, belirli ülkelerden gelen ya da gelmeyen ziyaretçilerle sınırlar.

## Sunucu webhook'u koşulları {#server-webhook-conditions}

| Koşul | Ne zaman gönderir |
| --- | --- |
| Dashboard sign-ins | Biri yönetici anahtarıyla ya da giriş proxy'si üzerinden giriş yaptığında |
| Failed sign-in attempts | Biri yanlış bir yönetici anahtarı denediğinde |
| API keys, MCP apps and share links | Bunlardan biri oluşturulduğunda, iptal edildiğinde ya da sıfırlandığında |
| Site key, rule and list changes | Anahtarlar oluşturulduğunda, silindiğinde ya da yeniden yapılandırıldığında veya kurallar, listeler ve engellemeler değiştiğinde |
| Server setting changes | Hız sınırları, CORS, IP veritabanı, analiz ve diğer kurulum ayarları değiştiğinde |
| Anything MCP apps or API keys change | Yukarıdaki değişikliklerden birini bir MCP uygulaması ya da API anahtarı yaptığında |
| New capd versions | Yeni bir sürüm çıktığında |
| Security advisories | Yayımlanan bir güvenlik bülteni, çalıştırdığınız capd sürümünü etkilediğinde |

Her mesaj, değişikliği kimin yaptığını belirtir: pano, API anahtarının adı ya da MCP uygulamasının istemci adı. Kendi tıklamalarınızla ilgili bildirim almadan agent'ların ne yaptığını izlemek için MCP koşulunu kullanın.

Son iki koşul [güncelleme denetiminden](./update-checks.md) beslendiği için güncelleme denetiminin açık olması gerekir. **Instance settings > About > Manage** penceresi sizi sunucu webhook'larına götürür; hiç sunucu webhook'unuz yoksa iki koşulu da işaretli yeni bir webhook ekler.

## Servisler {#services}

**Service** menüsünde normal bir imzalı webhook'un yanı sıra, capd'nin mesajları doğrudan kendi biçimlerinde hazırladığı şu servisler bulunur:

Discord, Slack, Microsoft Teams, Google Chat, Telegram, ntfy, Pushover, Gotify, Matrix, Mattermost, Rocket.Chat, Zulip, Lark, Pushbullet, Bark, Join, IFTTT, Opsgenie, PagerDuty, Twilio ve Notifiarr.

Bu liste, Shoutrrr'ın desteklediği HTTP servislerini kapsar. E-posta, MQTT ve XMPP listede yok.

Her servis kendine özgü alanlar ister; örneğin Telegram için bir bot token'ı ve sohbet kimlikleri. capd, kaydettiğinizde değerleri kontrol eder ve servisi ekler eklemez bir test mesajı gönderir. Token'lar ve anahtarlar kaydedildikten sonra gizlenir; pano yalnızca son 4 karakterlerini gösterir. Düzenleme sırasında kayıtlı değeri korumak istediğiniz secret alanlarını boş bırakın.

## Normal webhook'lar {#normal-webhooks}

Normal bir webhook'a şu header'larla bir JSON `POST` isteği gelir:

| Header | Değer |
| --- | --- |
| `cap-webhook-id` | Webhook'un kimliği |
| `cap-signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256>` |

İmza, `<t>.<raw body>` değerinin webhook'un secret'ıyla hesaplanan HMAC-SHA256 değeridir. capd secret'ı yalnızca bir kez, webhook'u oluşturduğunuzda gösterir. **Rotate secret** yeni bir secret üretir ve onu da bir kez gösterir.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(secret, header, body) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

Özel header'lar da ekleyebilirsiniz; örneğin endpoint'inizin önündeki bir gateway için `Authorization` header'ı. capd bunların değerlerini de servis secret'larını gizlediği gibi gizler. `Host`, `Content-Type` ve yukarıdaki iki header gibi kendi belirlediği header'ları ise kabul etmez.

Gövdedeki `type` alanı mesajın neyi taşıdığını belirtir: `cap.event`, `cap.digest`, `cap.test`, `cap.update`, `cap.security` ya da `cap.instance`.

Bir `cap.instance` gövdesi şöyle görünür:

```json
{
  "type": "cap.instance",
  "at": 1795810155027,
  "trigger": "keys",
  "summary": "Changed the rules of \"Account login\"",
  "actor": { "type": "mcp", "name": "Claude" },
  "siteKey": "c4f1a9e27b",
  "keyName": "Account login"
}
```

`actor.type` değeri `dashboard`, `api` ya da `mcp` olur. Giriş mesajlarında site anahtarı yerine `ip`, `ua` ve `country` alanları bulunur.

## Özetler {#summaries}

Anahtar webhook'larında **How often** ayarı varsayılan olarak eşleşen her olayı ayrı bir mesajla gönderir. 1, 5, 15 ya da 60 dakika seçerseniz capd olayları her aralık için tek bir `cap.digest` mesajında toplar. Bu mesajda olay sayısı, en çok olay gelen ülkeler ve en fazla 50 olay yer alır. Böylece yoğun bir anahtar sohbet kanalını mesaja boğmaz.

**Send the summary** ayarı, seçtiğiniz sayıdan az olay içeren aralıkları atlar; böylece sakin bir saatte 2 olaylık bir özet gönderilmez.

Sunucu webhook'ları her mesajı her zaman ayrı ayrı gönderir.

## API

Anahtar webhook'ları `/server/keys/:siteKey/webhooks`, sunucu webhook'ları ise `/server/settings/webhooks` altında yer alır. İkisi de aynı gövdeyi kabul eder. Sunucu webhook'ları `digest` ve `filters` alanlarını yok sayar. API başvuru belgelerinin tamamı sunucunuzun `/swagger` adresindedir.

## Yeniden denemeler ve duraklatma {#retries-and-pausing}

capd yanıt için 5 saniye bekler. İstek zaman aşımına uğrarsa, bağlantı kurulamazsa ya da `429` veya `5xx` yanıtı gelirse capd 1, 5 ve 30 saniye sonra yeniden dener. [Workers](./workers.md) üzerinde 30 saniyelik deneme genellikle çalışmaz.

Mesajlar art arda 20 kez teslim edilemezse capd webhook'u duraklatır ve bunu panoda belirtir. Webhook'u yeniden açtığınızda sayaç sıfırlanır.

Her webhook'un altındaki gönderim günlüğü son denemeleri durumlarıyla birlikte listeler. Teslim edilemeyen olayların yanında bir **Resend** düğmesi bulunur.

## Özel adresler {#private-addresses}

capd özel ağ ve loopback adreslerine istek göndermez; böylece bir webhook ağınızın içindeki servislere ulaşamaz. Yerel ağınızdaki bir n8n kurulumu gibi bir hedefe istek göndermek için `WEBHOOK_ALLOW_PRIVATE=true` ayarını yapın. Ayrıntılar için [yapılandırma](./options.md) sayfasına bakın.
