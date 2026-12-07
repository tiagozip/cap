---
title: Cap ve Cloudflare Turnstile karşılaştırması
description: "Cap ve Cloudflare Turnstile karşılaştırması: kendi sunucunuzda barındırdığınız, özelleştirilebilir, açık kaynak ve tamamen sizin kontrolünüzdeki bir CAPTCHA. Sağlayıcıya bağımlılık yok; iş kanıtı ve instrumentation var."
---

# Cap ve Cloudflare Turnstile karşılaştırması

Turnstile, Cloudflare'in ücretsiz CAPTCHA alternatifidir. Büyük ölçüde Cloudflare'in ağ sinyallerine ve tarayıcı parmak izine dayanan görünmez sınamalar çalıştırmaya odaklanır.

## Kısa değerlendirme {#quick-verdict}

Zaten Cloudflare kullanıyorsanız ve kararı onların vermesini kabul ediyorsanız Turnstile gerçekten iyi bir seçenek. Kendi sunucunuzda barındırmak, zorluğu kendiniz belirlemek, üçüncü taraf bağımlılığından kurtulmak ve kendi kullanıcılarınız hakkında verilen kararları geçersiz kılabilmek istiyorsanız Cap daha uygun.

## Turnstile'ın mantıklı olduğu durumlar {#where-turnstile-makes-sense}

- Trafiğinizi zaten Cloudflare üzerinden geçiriyorsunuz ve tek bir ekosistemde kalmak istiyorsunuz.
- Hiçbir şey barındırmak istemiyorsunuz; Turnstile tamamen yönetilen bir hizmettir.
- Cloudflare'in algoritmasının "şüpheli" ziyaretçiler için verdiği kararları, geçersiz kılamayacağınızı bilerek kabul etmeye hazırsınız.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Kendi sunucunuzda.** Cap sizin sunucularınızda çalışır. Turnstile'da ise her sınamanın Cloudflare'e gidip gelmesi gerekir.
- **Kuralları siz koyarsınız.** Turnstile'da Cloudflare'in algoritması bir kullanıcıyı şüpheli bulursa (Brave, Librewolf, Tor ya da VPN kullananlarda sık görülür) bu kararı geçersiz kılmanın yolu yoktur. Cap'te zorluğu kendiniz belirlersiniz ve güvenmediğiniz trafik için [kurallarla artırabilirsiniz](../capd/index.md#adaptive-difficulty).
- **Gizliliğine önem veren kullanıcılarda daha düşük hata oranı.** Turnstile'ın, güvenlik ayarları sıkılaştırılmış tarayıcıları yanlış sınıflandırdığı sıkça bildiriliyor. Cap'in iş kanıtı ise parmak iziyle ilgilenmez.
- **Açık kaynak.** Cap Apache 2.0 lisanslıdır; Turnstile'ın ise hem istemcisi hem sunucusu kapalı kaynaktır.
- **Telemetri yok.** Cap dışarıya veri göndermez ve çerez bırakmaz. Turnstile'ın istemcisi ise her sayfa yüklemesinde `challenges.cloudflare.com` ile iletişim kurar.
- **Özelleştirilebilir.** Cap renk, boyut ve şekil için CSS değişkenleri sunar. Turnstile'ın iframe'i ise büyük ölçüde sabittir.

## Benzer oldukları noktalar {#where-they-re-similar}

İkisi de küçük (~20-110 KB) bir istemciyle gelir. İkisinde de "görünmez" bir mod vardır (Cap'te buna [kayan mod](../floating.md) ya da [görünmez mod](../invisible.md) denir). İkisi de ana sınamanın üzerine davranışsal kontroller ekler: Cap bunlara [instrumentation sınamaları](../instrumentation.md), Turnstile ise "yönetilen sınamalar" der.

## Geçiş {#migration}

Cap'in `/siteverify` API'si yapı olarak Cloudflare'in `siteverify` endpoint'iyle uyumludur. Bu yüzden sunucu tarafı doğrulamada çoğu zaman URL'yi ve gizli anahtarı değiştirmek yeterlidir. İstemci tarafında yapmanız gereken, `<div class="cf-turnstile">` öğesini `<cap-widget>` ile değiştirip Cap kurulumunuza yönlendirmektir; kodun tamamı için [hızlı başlangıç](../index.md) sayfasına bakın.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [2026'nın en iyi CAPTCHA alternatifleri](../best-captcha-alternatives.md): Turnstile, Cap ve diğer seçeneklerin sıralaması
- [Mobil formlarda bot koruması](../mobile-form-bot-protection.md): parmak izi sinyallerinin en çok yanıldığı yer
