---
title: Cap ve Altcha karşılaştırması
description: "Cap ve Altcha karşılaştırması: kendi sunucunuzda barındırabileceğiniz, iş kanıtına dayalı iki açık kaynak CAPTCHA yan yana. Cap'in fazladan neler sunduğunu görün: instrumentation sınamaları, widget ve yönetim panosu."
---

# Cap ve Altcha karşılaştırması

Altcha, felsefe olarak Cap'e en yakın proje: açık kaynak, iş kanıtına dayalı, parmak izi çıkarmıyor, üçüncü taraf bağımlılığı yok. İkisi de iyi seçenekler. Aradaki farklar, özelliklerde ve nasıl işletildiklerinde ortaya çıkıyor.

Altcha'nın, açık kaynak widget'ın üzerine makine öğrenmesine dayalı tehdit tespiti ekleyen **Altcha Sentinel** adlı ticari bir ürünü de var. Aşağıdaki karşılaştırma büyük ölçüde Cap ile açık kaynak Altcha widget'ı arasında. Sentinel'i düşünüyorsanız aylık 99 avrodan başlayan ücretli bir lisansı ücretsiz, açık kaynak bir projeyle karşılaştırıyorsunuz demektir; bu da ayrı bir karar.

## Kısa değerlendirme {#quick-verdict}

Bir Node projesine ekleyip unutabileceğiniz, kütüphane tarzında, sade bir PoW CAPTCHA istiyorsanız açık kaynak Altcha harika bir seçenek. Kendi sunucunuzda çalışan, anahtar teslim bir hizmet istiyorsanız Cap daha uygun: Pano, çoklu site anahtarı desteği, PoW'un üzerine eklenen instrumentation sınamaları ve çözümün ilerlemesini gösteren bir arayüz, Sentinel'e para ödemeden hazır gelir.

## Altcha'nın mantıklı olduğu durumlar {#where-altcha-makes-sense}

- Ayrı bir hizmet çalıştırmanız gerekmeyen, yalnızca kütüphaneden oluşan küçük bir entegrasyon istiyorsunuz.
- İş kanıtının ötesinde ikinci bir doğrulama katmanına ihtiyacınız yok ya da makine öğrenmesine dayalı tespit için Sentinel'e ödeme yapmaya hazırsınız.
- Altcha'yı zaten entegre ettiniz ve geçiş maliyeti, aşağıdaki farklardan ağır basıyor.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Birbirinden bağımsız iki doğrulama katmanı, ücretsiz.** Cap, iş kanıtını *ve* dinamik JavaScript [instrumentation sınamalarını](../instrumentation.md) paralel çalıştırır; ikisi de dahildir. Birini aşmak, diğerini de aşmak anlamına gelmez. Açık kaynak Altcha yalnızca PoW sunar; makine öğrenmesine dayalı ikinci katman için Sentinel'e ödeme yapmanız gerekir.
- **Pano dahil, kendi sunucunuzda ve ücretsiz.** Cap tek bir Docker container'ıyla kurulur ve web panosu, çoklu site anahtarı yönetimi, analiz ve reCAPTCHA uyumlu bir siteverify endpoint'iyle birlikte gelir. Altcha'nın açık kaynak tarafında bunları kendiniz bir araya getirmeniz gerekir; hepsi bir arada deneyim yalnızca Sentinel'de var.
- **Uyarlanabilir zorluk, ücretsiz.** Cap'in kuralları, çok sık istek gönderen ya da seçtiğiniz ağlardan, ülkelerden veya listelerden gelen ziyaretçilere [10 kata kadar daha zor bir bulmaca](../capd/index.md#adaptive-difficulty) verebilir. Açık kaynak Altcha her ziyaretçiye aynı zorluğu uygular; uyarlanabilir sınamaları için Altcha Cloud ya da Sentinel gerekir.
- **Daha küçük widget.** Cap ~20 KB, Altcha ise gzip'li hâliyle ~34 KB.
- **İlerleme takibi.** Cap'in widget'ı çözümün ilerlemesini kullanıcıya yüzde olarak gösterir; bu da kısa bekleme sırasında kullanıcı deneyimi açısından anlamlı bir geri bildirimdir.
- **Kayan ve görünmez modlar.** Cap tamamen gizlenebilir ya da form gönderilene kadar bir düğmenin üzerinde süzülerek bekleyebilir. Altcha'nın görüntüleme modları daha basittir.
- **Özelleştirilebilir görünüm.** Cap renkler, boyut, konum ve simgeler için CSS değişkenleri sunar. Altcha'nın özelleştirme seçenekleri daha sınırlıdır.

## Benzer oldukları noktalar {#where-they-re-similar}

- İkisi de açık kaynaktır (Cap Apache-2.0, Altcha'nın widget'ı MIT lisanslı) ve telemetri içermez.
- İkisi de kötüye kullanımı pahalı hâle getirmek için istemci tarafında iş kanıtı çalıştırır.
- Kendi sunucunuzda barındırıldığında ikisi de hiçbir üçüncü tarafa gidip gelmeden çalışır.
- İkisi de tasarımı gereği GDPR/CCPA dostudur.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [Açık kaynak CAPTCHA seçenekleri](../open-source-captcha.md): Cap, ALTCHA, mCAPTCHA ve Anubis karşılaştırması
