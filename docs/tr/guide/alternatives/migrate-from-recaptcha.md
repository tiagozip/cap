---
title: reCAPTCHA'dan Cap'e geçiş
description: "Google, reCAPTCHA'yı Google Cloud'a taşıyor ve Classic anahtarları da otomatik olarak oraya aktarıyor. Bunun yerine Cap'e geçin: reCAPTCHA uyumlu siteverify API'si ve Turnstile düzeyinde bot tespiti sunan, daha hızlı, gizliliğe saygılı, kendi sunucunuzda barındırdığınız açık kaynak bir CAPTCHA."
---

# reCAPTCHA'dan Cap'e geçiş

Google, reCAPTCHA'yı Google Cloud'a taşıyor ve Classic anahtarları otomatik olarak faturalandırılan projelere aktarıyor. Yani entegrasyonunuza her durumda elinizi sürmeniz gerekecek. İyi haber şu: Google'ın izlemeye dayalı CAPTCHA'sını bırakıp daha hızlı, gizliliğe saygılı ve ücretsiz bir çözüme geçmek için bundan iyi bir bahane olamaz.

Cap, asıl önemli olan kısımda reCAPTCHA'nın yerine doğrudan takılır; geri kalan hemen her konuda ise ondan daha iyisidir.

## Ekipler neden Cap'e geçiyor {#why-teams-switch-to-cap}

- **Turnstile düzeyinde tespit, üçüncü taraf olmadan.** Cap, iş kanıtını instrumentation sınamalarıyla birleştirir. Bu, YouTube'un ve Twitter/X'in devasa ölçekte kullandığı tarayıcı doğrulama tekniğinin aynısıdır. Cap, tamamen kendi sunucunuzda çalışırken Cloudflare Turnstile ile aynı tespit düzeyinde yer alır.
- **Büyük ölçekte kendini kanıtladı.** JSDelivr verilerine göre **yalnızca 2026'nın ilk çeyreğinde yaklaşık 1 milyar sınama çözüldü**. **AdGuard** ve **Bunny.net** gibi ekipler de Cap'e canlı ortamda güveniyor. Bu bir deney değil.
- **Çok daha hafif ve görünmez.** Cap'in widget'ı gzip'li hâliyle yaklaşık 21 KB, reCAPTCHA istemcisi ise 200 ila 600 KB. Bu, çoğu zaman 10 kat ya da daha fazla küçülme demektir. Varsayılan sınamalar arka planda 2 ila 3 saniyede çözülür; trafik lambası bulmacası da kullanıcının tıklaması gereken bir şey de yoktur.
- **Gerçekten ücretsiz, kullanıma göre ücret yok.** Google Cloud projesi, faturalandırma hesabı ya da değerlendirme başına ücret yok. Çoğu iş yükü, 5 dolarlık bir VPS'te tek bir Docker container'ı ve bir Valkey kurulumuyla çalışır.
- **Varsayılan olarak gizliliğe saygılı.** reCAPTCHA, script'lerini `google.com` üzerinden yükler ve kullanıcı sinyallerini Google'a gönderir. Cap hiçbir yere veri göndermez. Sayfanıza hiçbir üçüncü taraf dokunmaz.
- **Kontrol sizde.** VPN, Tor ve gizlilik odaklı tarayıcı kullananları reCAPTCHA v3 sessizce ve itiraz şansı tanımadan cezalandırır. Cap'te zorluğu siz belirlersiniz ve her gerçek kullanıcının önünde her zaman geçebileceği bir yol vardır.
- **Her zaman açık kaynak.** Apache 2.0 lisanslı. İnceleyin, fork'layın, yayına alın. Hiçbir sağlayıcı koşulları sizin aleyhinize değiştiremez.

Ayrıntılı karşılaştırma için [Cap ve reCAPTCHA karşılaştırması](./recaptcha.md) sayfasına bakın.

## reCAPTCHA'da neler değişiyor {#what-s-changing-with-recaptcha}

Geçiş e-postalarının neden şimdi gelmeye başladığını merak ediyorsanız arka plan şöyle:

- Eski reCAPTCHA yönetim konsolunda artık yeni anahtar oluşturulamıyor.
- Mevcut reCAPTCHA Classic anahtarları otomatik olarak Google Cloud projelerine taşınıyor. Google bu süreci 2025'in sonlarından 2026'ya uzanan dönemde yürüttü.
- Taşınan bir anahtarın API erişimi bir Google Cloud projesine bağlanır. Aylık 10.000 değerlendirmelik ücretsiz kotayı aştığınızda o projede faturalandırmayı etkinleştirmeniz gerekir.

Artık reCAPTCHA'da kalmak bir Google Cloud projesi, tanımlı bir faturalandırma hesabı ve kullanıma göre ücretlendirilen değerlendirmeler anlamına geliyor. Cap'e geçtiğinizde ise bunların hiçbiri yok ve geçişin zamanlamasını siz belirliyorsunuz.

## Geçiş nasıl yapılır {#how-the-migration-works}

Cap'in `/siteverify` endpoint'i bilinçli olarak reCAPTCHA'nın istek yapısını taklit eder; bu yüzden sunucu tarafında Cap neredeyse doğrudan reCAPTCHA'nın yerine geçer. Widget tarafında da etiketleri bire bir değiştirmeniz yeterli. Toplam üç adım var ve geçiş sırasında ikisini paralel çalıştırabilirsiniz.

### 1. Cap kurulumunuzu ayağa kaldırın {#_1-stand-up-a-cap-instance}

[Hızlı başlangıç](../index.md) adımlarını izleyerek capd'yi Docker ile çalıştırın. Panoda bir site anahtarı oluşturun ve hem **site anahtarını** hem de **gizli anahtarını** not edin. En güçlü bot koruması için [instrumentation sınamalarını](../instrumentation.md) açık bırakın (varsayılan ayar budur).

### 2. İstemci widget'ını değiştirin {#_2-swap-the-client-widget}

Sayfanızdaki reCAPTCHA script'ini ve öğesini Cap'in widget'ıyla değiştirin.

Öncesi:

```html
<script src="https://www.google.com/recaptcha/api.js" async defer></script>
<div class="g-recaptcha" data-sitekey="<your-recaptcha-site-key>"></div>
```

Sonrası:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget"></script>
<cap-widget data-cap-api-endpoint="https://<your-instance>/<site-key>/"></cap-widget>
```

reCAPTCHA widget'ınız bir `<form>` içindeyse token'ın işlenmesi aynı kalır: reCAPTCHA forma otomatik olarak bir `g-recaptcha-response` alanı ekliyordu, Cap de form gönderilirken otomatik olarak bir `cap-token` alanı ekler. Form dışında kullanıyorsanız `solve` olayını dinleyin:

```js
document.querySelector("cap-widget").addEventListener("solve", (e) => {
  const token = e.detail.token;
});
```

### 3. Sunucu tarafı doğrulamayı değiştirin {#_3-swap-the-server-verification}

Doğrulama için reCAPTCHA, `secret` ve `response` değerlerini sabit bir Google URL'sine POST eder. Cap de aynı iki parametreyi alır; tek fark, bunların sizin kendi kurulumunuza gönderilmesidir:

Öncesi:

```js
const { success } = await (
  await fetch("https://www.google.com/recaptcha/api/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret: RECAPTCHA_SECRET, response: token }),
  })
).json();
```

Sonrası:

```js
const { success } = await (
  await fetch("https://<your-instance>/<site-key>/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret: CAP_SECRET, response: token }),
  })
).json();
```

Sunucunuzun okuduğu token'ın adı da değişir: Gönderilen formdan `g-recaptcha-response` yerine `cap-token` değerini (ya da `solve` olayından yakaladığınız değeri) alın.

## Neler uyumlu, neler değil {#what-s-compatible-and-what-isn-t}

Geçişi her şeyi bilerek yapmanızı, canlı ortamda sürprizle karşılaşmanıza tercih ederiz. Uyumluluk gerçek, ama byte byte aynı değil:

| | reCAPTCHA | Cap |
| --- | --- | --- |
| İstek parametreleri | `secret`, `response`, isteğe bağlı `remoteip` | `secret`, `response` (`remoteip` yok sayılır) |
| Endpoint | sabit `google.com` URL'si | kendi `/<site-key>/siteverify` adresiniz |
| Başarı alanı | `success` (boolean) | `success` (boolean) |
| Hata bildirimi | `error-codes` (dizi) | `error` (metin) |
| Ek alanlar | `challenge_ts`, `hostname`, `score` (v3) | yok |

Uygulamada:

- Yalnızca `response.success` değerini kontrol eden kod, URL ve gizli anahtar değiştirildikten sonra çalışır. En yaygın durum budur ve tek satırlık bir değişiklik gerektirir.
- Kodunuz `error-codes`, `challenge_ts`, `hostname` ya da v3'teki `score` alanlarına bakıyorsa onu güncellemeniz gerekir. Cap bir davranışsal risk puanı değil, bir doğrulama sistemidir; bu yüzden bu alanlar yoktur.
- Backend tarafında Google'ın doğrulama URL'sini koda sabit yazan bir SDK kullanıyorsanız onu endpoint'i ayarlamanıza izin veren bir SDK ile değiştirin ya da `/siteverify` adresini doğrudan çağırın. Alt tarafı iki parametre.

## Kesintisiz geçiş {#migrate-with-zero-downtime}

Tek hamlede geçip dua etmek zorunda değilsiniz. Cap'i ayrı bir öğeye yerleştirin ve geçiş süresince backend'inizin geçerli bir `cap-token` ya da geçerli bir `g-recaptcha-response` değerini kabul etmesini sağlayın. Log'larınızda Cap'in doğrulama oranını izleyin; her şey yolunda görünüyorsa reCAPTCHA script'ini, öğesini ve sunucu çağrısını silin. Çoğu ekip geçişi bir öğleden sonrada tamamlıyor.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): bir Cap sınamasını kendiniz çözün, sonra süresini reCAPTCHA ile karşılaştırın
- [Cap ve reCAPTCHA](./recaptcha.md): ayrıntılı karşılaştırma
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation modeli
- [Hızlı başlangıç](../index.md): Cap'i beş dakikada sıfırdan kurun
