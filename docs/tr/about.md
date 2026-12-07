---
title: Cap hakkında
description: "Açık kaynaklı, kendi sunucunuzda barındırılan CAPTCHA alternatifi Cap'in arkasında kim var: geliştiricisi, geçmişi, lisansı, finansmanı ve iletişim yolları."
sidebar: false
---

# Cap hakkında

**Kısaca:** Cap, görsel bulmacaların yerine iş kanıtı ve instrumentation sınamaları kullanan, ücretsiz ve açık kaynaklı bir CAPTCHA alternatifidir. Apache 2.0 lisansıyla dağıtılır ve tamamen kendi altyapınızda çalışır; bu yüzden ziyaretçi verileri hiçbir zaman üçüncü taraflara ulaşmaz.

## Cap nedir? {#what-is-cap}

Cap, kodunu okuyabileceğiniz, denetleyebileceğiniz ve kendi sunucunuzda barındırabileceğiniz bir bot korumasıdır:

- Görsel bulmacalar yerine tek bir onay kutusu gösteren **~20 KB'lık bir widget**.
- **capd**, panosu ve çoklu site anahtarı desteğiyle tek bir Docker container'ı olarak gelen bir sunucu.
- Sınamaları kendi backend'inizin içinde çalıştırmanızı sağlayan **sunucu kütüphanesi** `capjs-core` ve başka dillere yapılmış [topluluk uyarlamaları](./guide/community.md).
- Geçişi çoğunlukla bir URL değişikliğine indiren, **reCAPTCHA ve hCaptcha ile uyumlu bir siteverify API'si**.

Kaynak kodun tamamı [github.com/tiagozip/cap](https://github.com/tiagozip/cap) adresinde, [Apache 2.0 lisansıyla](https://www.apache.org/licenses/LICENSE-2.0) yayımlanır.

## Cap neden var? {#why-does-cap-exist}

Yaygın CAPTCHA'lar kullanıcıları ya bulmacalarla sorguya çeker ya da parmak izi ve risk puanlarıyla profillerini çıkarır. İki yaklaşımda da ziyaretçilerinizin verileri bir sağlayıcının üzerinden geçer. Cap farklı bir yol izler:

- **Yargılayıcı değil, deterministik.** Her gerçek kullanıcının geçebileceği garantili bir yol vardır; hiçbir sınıflandırıcı birini VPN ya da gizlilik odaklı bir tarayıcı kullandığı için sessizce reddedemez.
- **Kiralık değil, kendi sunucunuzda.** Doğrulama sizin sunucularınızda yapılır; bu da GDPR ve CCPA sorularını yanıtlamayı kolaylaştırır. [Uyumluluk](./guide/compliance.md) sayfasına bakın.
- **Vaat değil, açık kod.** Gizlilik iddiaları denetlenebilir, çünkü kararları veren kod herkese açıktır.

## İletişim {#get-in-touch}

- Hata bildirimleri ve özellik istekleri: [GitHub issue'ları](https://github.com/tiagozip/cap/issues)
- Güvenlik bildirimleri ve diğer her şey: [hi@tiago.zip](mailto:hi@tiago.zip)
