---
title: "Mobil formlar için bulmacasız CAPTCHA"
description: "Mobil formlarda botları resimli bulmaca kullanmadan durdurmanın yolu: Mobil dostu bir CAPTCHA'da neler olmalı ve Cap'in tek dokunuşla çalışan iş kanıtı modeli bu ihtiyaçları nasıl karşılıyor? Canlı demoyu deneyin."
faq:
  - q: Mobil formlar için en iyi CAPTCHA hangisi?
    a: "Hiçbir koşulda bulmaca göstermeyen ve kimseyi yanlış sınıflandırmayan bir CAPTCHA. Cap'in onay kutusu ve iş kanıtından oluşan modeli deterministiktir, ~20 KB boyutundadır ve dokunmatik ekranlar düşünülerek tasarlanmıştır."
  - q: Mobil formlarda spam'i nasıl durdurabilirim?
    a: "Soru sormak yerine maliyet yükleyin. İş kanıtı, büyük ölçekte çalışan botlar için her form gönderimini hesaplama açısından pahalı hâle getirirken insanlar için tek bir dokunuştan ibaret kalır."
  - q: Görünmez CAPTCHA mobilde daha mı iyi?
    a: "Yalnızca hata oranı düşük kalabiliyorsa; oysa parmak izi ve davranış sinyallerinin en zayıf olduğu yer tam da mobil. Deterministik mekanizmaların böyle bir zaafı yoktur."
  - q: Cap mobilde çalışır mı?
    a: "Evet: Mobil Safari, Chrome, Firefox ve uygulama içi webview'larda çalışır. Zorluk ayarlanabildiği için yavaş cihazlarda da çözüm süresi kısa kalır."
  - q: Kullanıcıyı en az yoran CAPTCHA hangisi?
    a: "Bulmaca içermeyen seçenekler: Cap, Turnstile, FriendlyCaptcha, ALTCHA, SilentShield. Cap bunlar içinde açık kaynak ve kendi sunucunuzda barındırılan, kullanıcıyı yormamasını bir sınıflandırıcının kararına değil, mekanizmanın tasarımına borçlu olan seçenektir."
---

# Mobil formlar için CAPTCHA: bulmacasız bot koruması

**Kısa cevap:** Mobil formlar için en iyi bot koruması resimli bulmacalardan tamamen uzak durur, küçük bir paketle gelir, webview'larda ve gizlilik odaklı tarayıcılarda çalışır ve parmak izi sinyalleri zayıf diye kullanıcıları asla cezalandırmaz. Cap tam da bu ilkeler üzerine kurulmuş, ücretsiz, açık kaynak ve kendi sunucunuzda barındırılan bir CAPTCHA alternatifidir: bulmaca ya da profil çıkarma yerine iş kanıtı ve [instrumentation sınamalarıyla](./instrumentation.md) desteklenen, tek dokunuşluk bir onay kutusu.

## CAPTCHA mobilde neden daha kötü? {#why-is-captcha-worse-on-mobile}

CAPTCHA'ların dönüşüme en çok zarar verdiği yer mobildir:

- **Resim ızgaraları ekrana sığmaz.** 6 inçlik bir ekranda "tüm trafik ışıklarını seçin" görevi; gözleri kısmak, yakınlaştırmak ve yanlış yerlere dokunmak demektir. Masaüstünde can sıkan yeniden deneme döngüleri mobilde insanı çileden çıkarır.
- **Klavye ve otomatik doldurma yarıda kesilir.** Formun ortasında beliren bir sınama klavyeyi kapatır, otomatik doldurma akışını bozar ve kullanıcının formda kaldığı yeri kaybetmesine yol açar.
- **"Görünmez" sistemler için daha zayıf sinyaller.** Parmak izi ve davranış tabanlı sistemler fare hareketlerine ve sabit bir ağ kimliğine dayanır. Mobilde fare yoktur, operatör düzeyinde yoğun NAT kullanılır (tek bir IP'nin arkasında binlerce kullanıcı) ve Safari'nin izleme önleme özelliği oldukça agresiftir. Sinyal azaldıkça yanlış tahmin artar; yanlış tahminler de bulmacaya ya da engellemeye dönüşür.
- **Webview'lar.** Mobil trafiğin çok büyük bir kısmı uygulama içi tarayıcılardan (Instagram, TikTok, Gmail) gelir ve bunlar parmak izine dayalı sistemlere "şüpheli" görünür.
- **Bant genişliği ve pil.** Orta segment bir telefonda mobil veri üzerinden yüklenen ve 500 KB'ı aşan bir CAPTCHA script'i, kullanıcı daha tek harf yazmadan gerçek bir maliyet çıkarır.

## Mobil dostu bot korumasında neler olmalı {#what-mobile-friendly-bot-protection-needs}

1. **Görsel bulmaca yok**, hiçbir yedek senaryoda bile. Sistem bir ızgara *gösterebiliyorsa*, mobil kullanıcılar er geç onunla karşılaşır.
2. **İnsanlar için deterministik geçiş.** NAT arkasındaki operatör IP'lerinde ya da webview'larda düşen risk puanları yok.
3. **Küçük paket.** Koruma, formun kendisinden daha pahalıya patlamamalı.
4. **Dokunmatik öncelikli kullanıcı deneyimi.** En fazla bir dokunuş, net bir ilerleme göstergesi ve klavyeyi kesintiye uğratmama.
5. **Ayarlanabilir maliyet.** Çözüm süresi sizin elinizdeki bir ayar olmalı; böylece düşük donanımlı cihazlar beklemede takılıp kalmaz.

## Cap mobil formlarda nasıl çalışır {#how-cap-works-on-mobile-forms}

- **Tek dokunuş, ardından ilerleme.** Kullanıcı onay kutusuna dokunur; iş kanıtı tarayıcıda çalışırken bir ilerleme yüzdesi dolar. Resim yok, yazı yazmak yok, klavye de kapanmaz. [Kayan](./floating.md) ya da [görünmez](./invisible.md) modda form gönderilene kadar ekranda hiçbir şey görünmez.
- **~20 KB'lık widget.** Tek bir web component; hiçbir framework'e bağımlı değil, mobil veride de yükü hafif. [Performans testi](./benchmark.md) sayfasına bakın.
- **Parmak izi cezası yok.** Ziyaretçinin operatör NAT'ının arkasında olması, bir Instagram webview'unun içinde bulunması ya da izleme önlemesi açık iOS Safari kullanması Cap'i ilgilendirmez. İş kanıtı herkes için aynı hesaplamadır.
- **Zorluğu siz ayarlarsınız.** Her site anahtarı için [capd](./capd/options.md) üzerinden ayrı ayrı belirleyin: orta segment Android telefonlardan gelen son kullanıcıların ödeme trafiği için daha hafif, kötüye kullanıma açık kayıt endpoint'leri için daha ağır.
- **Instrumentation da devrede.** [Instrumentation sınamaları](./instrumentation.md) gerçek bir tarayıcı ortamını doğrular; insanın profilini çıkarmadan, tek başına PoW'un yakalayamayacağı headless otomasyonu yakalar.

Dürüst olmak gerekirse bir bedeli var: İş kanıtı CPU zamanı harcar ve düşük donanımlı telefonlar sınamayı masaüstü bilgisayarlardan daha yavaş çözer. Cap bunu ayarlanabilir zorluk ve görünür ilerleme göstergesiyle hafifletir; üstelik bu iş her sayfa görüntülemesinde değil, form başına bir kez yapılır.

## Mobilde diğer seçeneklerle karşılaştırma {#how-the-field-compares-on-mobile}

- **reCAPTCHA v2 / hCaptcha:** Resim ızgaraları mobildeki en kötü deneyimdir ve ikisi de sonunda bu ızgaralara başvurur. reCAPTCHA'nın istemcisi de 500 KB'ı aşar. [Cap ve reCAPTCHA karşılaştırması →](./alternatives/recaptcha.md) · [Cap ve hCaptcha karşılaştırması →](./alternatives/hcaptcha.md)
- **reCAPTCHA v3:** Görünmezdir ama puana dayanır; mobilin zayıf sinyalleri (NAT, webview'lar) puanları aşağı çeker ve itiraz şansınız yoktur.
- **Turnstile:** Görünmez ve hafiftir ama parmak izine dayanır; mobil Safari'deki ve webview'lardaki gizlilik özellikleri bilinen hata kaynaklarıdır ve kararını geçersiz kılamazsınız. [Cap ve Turnstile karşılaştırması →](./alternatives/turnstile.md)
- **FriendlyCaptcha:** Cap gibi PoW kullandığı için mekanizma olarak mobilde sorun çıkarmaz, ancak barındırılan bir hizmettir, kotaya göre fiyatlandırılır ve yalnız PoW'a dayanır. [Cap ve FriendlyCaptcha karşılaştırması →](./alternatives/friendlycaptcha.md)
- **SilentShield:** Davranış analizi fare, klavye ve kaydırma örüntülerine dayanır; dokunmatik cihazlarda bu sinyaller hem daha zayıftır hem de farklı biçimdedir. Mobilde sınıflandırma kalitesini doğrulamak doğası gereği daha zordur; üstelik kapalı ve kotaya göre fiyatlandırılan bir hizmettir. [Cap ve SilentShield karşılaştırması →](./alternatives/silentshield.md)

## Entegrasyon notları {#implementation-notes}

- Widget'ı `<form>` öğenizin içine yerleştirin; Cap `cap-token` alanını otomatik olarak ekler, JavaScript yazmanıza gerek kalmaz. [Hızlı başlangıç →](./index.md)
- SPA'larda ve uygulama webview'larında akışın kontrolünü tamamen elinizde tutmak için `solve` olayını ya da [görünmez modu](./invisible.md) kullanın.
- Testi yalnızca Wi-Fi'a bağlı bir amiral gemisi telefonla değil, mobil veri kullanan gerçek bir orta segment Android cihazla yapın; çözüm süresi kitleniz için anlık hissettirene kadar zorluğu ayarlayın.
- Web formu yerine native bir uygulamanın API'sini mi koruyorsunuz? Cap'in sunucusu [capd](./capd/index.md), sınamayı bir webview'da çalıştırabilen her istemciden gelen token'ları doğrular.

## Sık sorulan sorular {#faq}

### Mobil formlar için en iyi CAPTCHA hangisi? {#what-is-the-best-captcha-for-mobile-forms}

Hiçbir koşulda bulmaca göstermeyen ve kimseyi yanlış sınıflandırmayan bir CAPTCHA. Cap'in onay kutusu ve iş kanıtından oluşan modeli deterministiktir, ~20 KB boyutundadır ve dokunmatik ekranlar düşünülerek tasarlanmıştır.

### Mobil formlarda spam'i nasıl durdurabilirim? {#how-do-i-stop-spam-on-mobile-forms}

Soru sormak yerine maliyet yükleyin. İş kanıtı, büyük ölçekte çalışan botlar için her form gönderimini hesaplama açısından pahalı hâle getirirken insanlar için tek bir dokunuştan ibaret kalır.

### Görünmez CAPTCHA mobilde daha mı iyi? {#is-invisible-captcha-better-on-mobile}

Yalnızca hata oranı düşük kalabiliyorsa; oysa parmak izi ve davranış sinyallerinin en zayıf olduğu yer tam da mobil. Deterministik mekanizmaların böyle bir zaafı yoktur.

### Cap mobilde çalışır mı? {#does-cap-work-on-mobile}

Evet: Mobil Safari, Chrome, Firefox ve uygulama içi webview'larda çalışır. Zorluk ayarlanabildiği için yavaş cihazlarda da çözüm süresi kısa kalır.

### Kullanıcıyı en az yoran CAPTCHA hangisi? {#what-captcha-has-the-least-user-friction}

Bulmaca içermeyen seçenekler: Cap, Turnstile, FriendlyCaptcha, ALTCHA, SilentShield. Cap bunlar içinde açık kaynak ve kendi sunucunuzda barındırılan, kullanıcıyı yormamasını bir sınıflandırıcının kararına değil, mekanizmanın tasarımına borçlu olan seçenektir.

## Ayrıca bakın {#see-also}

- [CAPTCHA ve dönüşüm oranı](./captcha-conversion-rate.md): masaüstünde ve mobilde dönüşüm hunisinin hesabı
- [2026'nın en iyi CAPTCHA alternatifleri](./best-captcha-alternatives.md): tüm seçenekler
- [Canlı demo](./demo.md): telefonunuzda deneyin
- [Etkinlik](./effectiveness.md): sınıflandırmak yerine maliyet yüklemek neden daha iyi
