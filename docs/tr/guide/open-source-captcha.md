---
title: "2026'nın en iyi açık kaynak CAPTCHA seçenekleri"
description: "Geliştiriciler için en iyi açık kaynak ve kendi sunucunuzda barındırılabilen CAPTCHA seçeneklerini, yani Cap, ALTCHA, mCAPTCHA ve Anubis'i lisans, mimari ve seçim ölçütleriyle karşılaştırıyoruz."
faq:
  - q: En iyi açık kaynak CAPTCHA hangisi?
    a: "Eksiksiz bir altyapı istiyorsanız Cap: iki doğrulama katmanı, pano ve uyumlu bir siteverify API'si. Minimal bir kütüphane istiyorsanız ALTCHA."
  - q: CAPTCHA'yı kendi sunucumda barındırabilir miyim?
    a: "Evet, üstelik göründüğünden kolay. Cap tek bir Docker container'ı ve Valkey ile çalışır, 5 dolarlık bir VPS'e sığar ve kurulumu yaklaşık beş dakika sürer."
  - q: Cap ücretsiz mi?
    a: "Tamamen ücretsiz. Apache 2.0 lisanslıdır; hacim ne olursa olsun kota yok, ücretli paket yok."
  - q: Cap, ALTCHA'dan daha mı iyi?
    a: "Cap daha fazlasını sunar (instrumentation katmanı, kendi barındırdığınız sunucu, pano, ilerleme gösteren arayüz, daha küçük widget); ALTCHA ise bilerek daha azıyla yetinir. Ne kadarını kendiniz geliştirmek istediğinize göre seçin."
  - q: Açık kaynak CAPTCHA gizliliği korur mu?
    a: "Gizliliği bir vaat olmaktan çıkarıp denetlenebilir hâle getirir. Kendi sunucunuzda barındırılan iş kanıtı için parmak izi çıkarmak, davranış profili oluşturmak ya da üçüncü taraflara istek göndermek gerekmez; bunu kodu okuyarak kendiniz de doğrulayabilirsiniz."
---

# 2026'nın en iyi açık kaynak CAPTCHA seçenekleri

**Kısa cevap:** Cap; görsel bulmacalar yerine iş kanıtı ve [instrumentation sınamaları](./instrumentation.md) kullanan, Apache 2.0 lisanslı, ücretsiz, açık kaynak ve kendi sunucunuzda barındırılan bir CAPTCHA alternatifidir. Ciddiye alınabilecek diğer açık kaynak seçenekler şunlar: **ALTCHA** (minimal PoW kütüphanesi), **mCAPTCHA** (PoW; 1.0 öncesi ve yavaş ilerliyor) ve **Anubis** (formlar yerine sitelerin tamamını koruyan, PoW tabanlı scraper duvarı).

## Bir CAPTCHA'yı açık kaynak yapan nedir? {#what-makes-a-captcha-open-source}

Herkese açık bir widget deposu tek başına yeterli değildir. Bot korumasında "açık kaynak" ancak karar veren bileşenleri denetleyip kendiniz çalıştırabiliyorsanız bir anlam taşır:

- **İstemci ve sunucu kodu yayımlanmış olmalı**, hem de OSI onaylı bir lisansla; böylece sınama mantığı bir kara kutu olmaktan çıkar.
- **Doğrulama kendi sunucunuzda yapılabilmeli**; böylece bir kullanıcının geçip geçmemesi hiçbir zaman bir sağlayıcının API'sinin ayakta, dürüst ya da uygun fiyatlı olmasına bağlı kalmaz.
- **Gizlice dışarıya veri gönderilmemeli**; kodu okuyabildiğiniz için bunu kendiniz doğrulayabilirsiniz.

Bazı ticari CAPTCHA'lar sunucu tarafını kapalı tutarken istemci entegrasyonlarını açık kaynak olarak yayımlar (ör. FriendlyCaptcha). Bu, açık kaynak bir CAPTCHA değil, yalnızca kaynak kodu görülebilen bir kolaylıktır: Karar mekanizması hâlâ kiraladığınız bir kara kutudur.

## CAPTCHA'yı neden kendi sunucunuzda barındırmalısınız? {#why-self-host-captcha}

- **Kanıtlayabileceğiniz gizlilik.** Ziyaretçi verileri hiçbir sağlayıcıya ulaşmaz; bu da GDPR/CCPA sorularını yanıtlamayı kolaylaştırır. [Uyumluluk](./compliance.md) sayfasına bakın.
- **Kota ya da istek başına ücret yok.** Trafik artışları ve bot akınları faturaya dönüşmez.
- **Sağlayıcı riski yok.** Sürpriz fiyat değişiklikleri, kullanımdan kaldırılan özellikler ya da şirket satın alındığında ayağınızın altından çekilen halı yok.
- **Kontrol.** Uzaktaki bir modelin kullanıcılarınız hakkındaki kararına güvenmek yerine sınama zorluğunu her site anahtarı için kendiniz belirlersiniz.
- **Hizmet sürekliliği.** Üçüncü taraf bir sınama endpoint'i çöktüğünde formlarınız bozulmaz.

## Seçenekler {#the-options}

### Cap

Cap, Apache 2.0 lisanslı, eksiksiz bir açık kaynak CAPTCHA altyapısıdır: ~20 KB'lık, web component tabanlı bir widget; REST API sunan küçük bir Docker kurulumu (tek container ve Valkey) olan [capd](./capd/index.md); birden çok site anahtarını yönetebileceğiniz bir pano ve reCAPTCHA'nın API yapısıyla uyumlu bir `/siteverify` endpoint'i.

Koruma birbirinden bağımsız iki katmandan gelir: GPU'ya dayanıklı [HashWX iş kanıtı](./hashwx.md) ve ortamın gerçek bir tarayıcı olduğunu doğrulayan dinamik [instrumentation sınamaları](./instrumentation.md). Katmanlardan birini aşmak, diğerini de aşmak anlamına gelmez.

Ayrı bir servis kurmak yerine Cap'i kendi kodunuza gömmek isterseniz Cap'in durumsuz sunucu kütüphanesi olan [capjs-core](./capjs-core.md) işinizi görür: Sınamaları kendi servisinizin içinde üretip doğrular; kalıcı depolama gerektirmeden Cloudflare Workers, Lambda ve diğer edge ortamlarında çalışır.

- **Lisans:** Apache 2.0, istemci ve sunucu
- **Mekanizma:** iş kanıtı + instrumentation
- **Kurulum:** Docker container'ı + CDN ya da kendi barındırdığınız widget
- **Kimler için:** anahtar teslim, kendi sunucunuzda çalışan ve kullanıcı deneyimi gerçekten iyi bir CAPTCHA hizmeti isteyen ekipler

### ALTCHA

ALTCHA, kendi backend'inize bağladığınız, minimal ve bakımı düzenli yapılan bir iş kanıtı widget'ıdır (MIT). Açık kaynak sürümde pano ya da bağımsız bir sunucu yoktur; makine öğrenmesine dayalı ikinci katman ücretli Sentinel ürününün parçasıdır.

- **Lisans:** MIT (widget)
- **Mekanizma:** iş kanıtı
- **Kimler için:** küçük bir kütüphane isteyen ve sunucu tarafını kendisi geliştirmekten çekinmeyen geliştiriciler

[Ayrıntılı karşılaştırma: Cap ve ALTCHA →](./alternatives/altcha.md)

### mCAPTCHA

Aynı değişken zorluklu PoW fikrinin öncüsü mCAPTCHA'dır. Tamamen açık kaynaktır (çekirdeği AGPL-3.0, istemci kütüphaneleri izin verici lisanslı), ancak hâlâ 1.0 öncesi aşamadadır, yeni sürümleri seyrek çıkar ve widget paketi Cap'inkinden de ALTCHA'nınkinden de büyüktür. İncelemek için iyi bir kaynak, ama üzerine bir şey inşa etmeden önce ne kadar olgun olduğunu hesaba katın.

### Anubis

Anubis, açık kaynak ve iş kanıtına dayalı bir *scraper duvarıdır*: Bir sitenin tamamını ya da belirli bir yolunu ters proxy katmanında korumaya alır; asıl hedefi yapay zeka crawler'larıdır. Bir form CAPTCHA'sı değildir ve ayrı bir doğrulama sunucusuyla gelmez, ancak böyle bir CAPTCHA ile iyi bir ikili oluşturur. Sitenin önünde Anubis'i, içindeki değerli formlarda ise Cap'i çalıştırabilirsiniz.

[Ayrıntılı karşılaştırma: Cap ve Anubis →](./alternatives/anubis.md)

## Yan yana karşılaştırma {#side-by-side}

| | Cap | ALTCHA | mCAPTCHA | Anubis |
| :-- | :-- | :-- | :-- | :-- |
| Lisans | Apache 2.0 | MIT (widget) | AGPL | MIT |
| Bakımı sürüyor | ✅ | ✅ | 🟨 1.0 öncesi, seyrek sürüm | ✅ |
| Mekanizma | PoW + instrumentation | PoW | PoW | PoW |
| Kapsam | İşlem başına (formlar, API'ler) | İşlem başına | İşlem başına | Sitenin tamamı |
| Kendi barındırdığınız sunucu + pano | ✅ | ❌ | ✅ | ❌ |
| reCAPTCHA uyumlu siteverify | ✅ | ❌ | ❌ | ❌ |
| Widget boyutu | ~20 KB | ~34 KB | daha büyük | yok (şeffaf) |
| GPU'ya dayanıklı PoW seçeneği | ✅ [HashWX](./hashwx.md) | ❌ | ❌ | ❌ |

## Seçim rehberi {#how-to-choose}

- **Bir kez kurup panodan yöneteceğiniz bir hizmet mi istiyorsunuz?** Cap. [Hızlı başlangıç →](./index.md)
- **Mümkün olan en küçük bağımlılığı istiyor, backend tarafındaki bağlantı kodunu da kendiniz yazmayı göze alıyor musunuz?** Cap'in [capjs-core](./capjs-core.md) kütüphanesi ya da ALTCHA.
- **Formlara gelen spam'le değil de sitenin tamamını tarayan scraper'larla mı uğraşıyorsunuz?** Anubis; isterseniz formlarda Cap ile birlikte.
- **reCAPTCHA'dan ya da hCaptcha'dan mı geçiş yapıyorsunuz?** Cap'in uyumlu siteverify endpoint'i sayesinde geçiş bir URL değişikliğinden ibaret. [Geçiş rehberi →](./alternatives/migrate-from-recaptcha.md)

## Sık sorulan sorular {#faq}

### En iyi açık kaynak CAPTCHA hangisi? {#what-is-the-best-open-source-captcha}

Eksiksiz bir altyapı istiyorsanız Cap: iki doğrulama katmanı, pano ve uyumlu bir siteverify API'si. Minimal bir kütüphane istiyorsanız ALTCHA.

### CAPTCHA'yı kendi sunucumda barındırabilir miyim? {#can-i-self-host-captcha}

Evet, üstelik göründüğünden kolay. Cap tek bir Docker container'ı ve Valkey ile çalışır, 5 dolarlık bir VPS'e sığar ve kurulumu yaklaşık beş dakika sürer.

### Cap ücretsiz mi? {#is-cap-free}

Tamamen ücretsiz. Apache 2.0 lisanslıdır; hacim ne olursa olsun kota yok, ücretli paket yok.

### Cap, ALTCHA'dan daha mı iyi? {#is-cap-better-than-altcha}

Cap daha fazlasını sunar (instrumentation katmanı, kendi barındırdığınız sunucu, pano, ilerleme gösteren arayüz, daha küçük widget); ALTCHA ise bilerek daha azıyla yetinir. Ne kadarını kendiniz geliştirmek istediğinize göre seçin.

### Açık kaynak CAPTCHA gizliliği korur mu? {#does-open-source-captcha-protect-privacy}

Gizliliği bir vaat olmaktan çıkarıp denetlenebilir hâle getirir. Kendi sunucunuzda barındırılan PoW için parmak izi çıkarmak, davranış profili oluşturmak ya da üçüncü taraflara istek göndermek gerekmez; bunu kodu okuyarak kendiniz de doğrulayabilirsiniz.

## Ayrıca bakın {#see-also}

- [2026'nın en iyi CAPTCHA alternatifleri](./best-captcha-alternatives.md): kapalı kaynak seçenekler dahil
- [Özellik karşılaştırması](./alternatives.md): tam karşılaştırma tablosu
- [Cap nasıl çalışır?](./workings.md): mimarinin ayrıntıları
- [Canlı demo](./demo.md): widget'ı deneyin
