---
title: Cap ve reCAPTCHA karşılaştırması
description: "Cap ve Google reCAPTCHA v2 ile v3 karşılaştırması: gizlilik odaklı, kendi sunucunuzda barındırdığınız, açık kaynak bir alternatif. Google izlemesi de görsel bulmaca da yok; yalnızca iş kanıtı sınamaları."
---

# Cap ve reCAPTCHA karşılaştırması

reCAPTCHA, Google'ın CAPTCHA hizmetidir ve iki ana sürümü vardır: v2 ("Ben robot değilim") ve v3 (görünmez, puana dayalı). İkisi de trafik verilerinin Google'a gönderilmesini gerektirir.

## Kısa değerlendirme {#quick-verdict}

Siteniz analiz ya da oturum açma için zaten Google'a bağlı değilse reCAPTCHA'yı tutmak için pek bir neden yok. Cap, kullanım senaryolarının büyük çoğunluğunda aynı düzeyde koruma sağlar. Üstelik bunu kullanıcılarınızı Google üzerinden geçirmeden, istek başına kota uygulamadan ve Google'ın risk puanının beğenmediği ziyaretçileri trafik lambası bulmacalarıyla uğraştırmadan yapar.

## reCAPTCHA'nın hâlâ mantıklı olduğu durumlar {#where-recaptcha-still-makes-sense}

- Zaten Google'ın kimlik altyapısına derinlemesine bağlısınız ve bir sağlayıcı kararıyla daha uğraşmak istemiyorsunuz.
- Özellikle Google'ın davranışsal risk puanına (v3) ihtiyacınız var ve bu puana göre işlem yapacak altyapınız hazır.
- Ekibiniz, tek bir Docker container'ı bile olsa hiçbir backend hizmeti çalıştırmak istemiyor.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Gizlilik.** reCAPTCHA, script'lerini `google.com` üzerinden yükler ve kullanıcı sinyallerini Google'a gönderir. Cap tamamen sizin altyapınızda çalışır ve sayfanıza üçüncü taraflara ait hiçbir şey eklemez.
- **Görsel bulmaca yok.** reCAPTCHA v2, kullanıcıları sık sık trafik lambası, yangın musluğu ve yaya geçidi bulmacalarıyla karşı karşıya bırakır. Bu bulmacalar yapay zeka çözücüleri için gitgide kolaylaşırken insanlar için gitgide zorlaşıyor; özellikle mobilde ve VPN ya da gizlilik odaklı tarayıcı kullananlar için.
- **Dosya boyutu.** reCAPTCHA istemcisi 500 KB'ın üzerindedir. Cap'in widget'ı ise ~20 KB.
- **Kota yok.** reCAPTCHA Enterprise her değerlendirme için ayrı ücretlendirilir. Cap'te istek başına ücret yoktur: Çoğu iş yükü için 5 dolarlık bir VPS yeterlidir.
- **"Şüpheli kullanıcı" engeli yok.** Tor, VPN ya da gizliliğe saygılı tarayıcı kullananları v3 sessizce cezalandırır. Cap'te zorluğu siz belirlersiniz ve kullanıcının önünde her zaman geçebileceği bir yol vardır.
- **Açık kaynak.** Apache 2.0 lisanslı. İnceleyin, fork'layın, yayına alın.

## Geçiş {#migration}

Cap'in `/siteverify` endpoint'i bilinçli olarak reCAPTCHA'nın API yapısıyla uyumlu tasarlandı. Bu yüzden sunucu tarafındaki geçişlerin çoğu, tek bir URL değişikliği ve yeni bir gizli anahtardan ibarettir. İstemci tarafında `<script src="https://www.google.com/recaptcha/api.js">` ve `<div class="g-recaptcha">` öğelerini Cap'in widget'ıyla değiştirin; adım adım anlatım için [hızlı başlangıç](../index.md) sayfasına bakın.

Geçiş sürecinde ikisini yan yana da çalıştırabilirsiniz: Cap'i ayrı bir öğeye yerleştirin ve içiniz rahat edene kadar iki token'ı da sunucu tarafında doğrulayın.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation modeli
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [2026'nın en iyi CAPTCHA alternatifleri](../best-captcha-alternatives.md): bütün reCAPTCHA alternatiflerinin sıralaması
- [CAPTCHA ve dönüşüm oranı](../captcha-conversion-rate.md): bulmaca döngüleri size kaç kayda mal oluyor
