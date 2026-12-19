---
title: Cap ve FriendlyCaptcha karşılaştırması
description: "Cap ve Friendly Captcha karşılaştırması: ücretsiz, kendi sunucunuzda barındırdığınız, açık kaynak ve iş kanıtına dayalı bir CAPTCHA ile ücretli bir SaaS karşı karşıya. Gizliliği, fiyatlandırmayı ve ziyaretçi verilerinizin nerede durduğunu karşılaştırın."
---

# Cap ve FriendlyCaptcha karşılaştırması

FriendlyCaptcha, AB gizlilik mevzuatına uyumu ön plana çıkaran, iş kanıtına dayalı ilk CAPTCHA'lardan biriydi. Hizmet olarak sunulan ticari bir üründür: Ticari olmayan kullanım için ücretsiz bir paketi, diğer tüm kullanımlar için ücretli paketleri vardır.

## Kısa değerlendirme {#quick-verdict}

Özellikle AB'de barındırılan, sağlayıcı desteği ve SLA sunan, satış ekibine ulaşabileceğiniz ücretli bir ürüne ihtiyacınız varsa FriendlyCaptcha makul bir seçim. Aynı iş kanıtı modelini fatura ve istek kotası olmadan istiyorsanız Cap ücretsiz, açık kaynak, kendi sunucunuzda çalışan ve uçtan uca sizin kontrolünüzde olan bir alternatiftir.

## FriendlyCaptcha'nın mantıklı olduğu durumlar {#where-friendlycaptcha-makes-sense}

- Sözleşme ve SLA sunan, AB'de barındırmayı sizin yerinize üstlenen bir sağlayıcıya ihtiyacınız var.
- Trafiğiniz öngörülebilir ve ücretli paketlerden birine rahatça sığacak kadar küçük.
- Hiçbir altyapıyı işletmek istemiyorsunuz.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Hacim ne olursa olsun kota yok.** FriendlyCaptcha'nın Starter planı ayda 1.000 istek için 9 avrodur; trafik büyüdükçe daha üst paketlere geçmeniz gerekir. Cap ise hacim ne olursa olsun ücretsizdir: İstek başına ücret de alan adı sınırı da yoktur.
- **Sunucu da açık kaynak.** FriendlyCaptcha'nın framework entegrasyonları açık kaynak, ama sunucusu kapalı kaynaktır. Cap ise baştan sona Apache-2.0 lisanslıdır.
- **Kendi sunucunuzda.** Cap kendi altyapınızda, 5 dolarlık bir VPS üzerinde, hiçbir üçüncü tarafa gidip gelmeden çalışır.
- **İki doğrulama katmanı.** Cap, iş kanıtının üzerine [instrumentation sınamaları](../instrumentation.md) ekler. FriendlyCaptcha yalnızca PoW kullanır.
- **Uyarlanabilir zorluk, ücretsiz.** Cap'in kuralları, çok sık istek gönderen ya da seçtiğiniz ağlardan, ülkelerden veya listelerden gelen ziyaretçilere [10 kata kadar daha zor bir bulmaca](../capd/index.md#adaptive-difficulty) verebilir. FriendlyCaptcha'nın Smart Difficulty Scaling özelliği için Advanced ya da Enterprise planı gerekir.
- **"Sağlayıcı riski" yok.** Açık kaynak, kendi sunucunuzda, Apache 2.0 lisanslı. Sürpriz fiyat değişiklikleri de beklenmedik kapanmalar da yok.

## Benzer oldukları noktalar {#where-they-re-similar}

- İkisi de ana mekanizma olarak iş kanıtını kullanır.
- İkisi de tasarımı gereği GDPR/CCPA dostudur.
- İkisinin de widget'ı sade ve erişilebilirdir; görsel bulmaca yoktur.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [2026'nın en iyi CAPTCHA alternatifleri](../best-captcha-alternatives.md): hizmet olarak sunulan ve kendi sunucunuzda barındırılan seçeneklerin sıralaması
