---
title: Cap ve Anubis karşılaştırması
description: "Cap ve Anubis karşılaştırması: Anubis scraper'ları site genelinde caydırır; Cap ise formlar ve oturum açma ekranları için iş kanıtı kullanan, kendi sunucunuzda barındırdığınız açık kaynak bir CAPTCHA'dır. Hangisini ne zaman seçeceğinizi öğrenin."
---

# Cap ve Anubis karşılaştırması

Anubis, iş kanıtına dayalı bir scraper caydırıcısıdır. Yapay zeka eğitimi için veri toplayan crawler'ları ve agresif scraper'ları daha kapıda engellediği için kendi sunucusunu işletenler arasında popülerdir. Anubis ile Cap aynı iş kanıtı çekirdeğini paylaşır ama farklı sorunları hedefler.

## Kısa değerlendirme {#quick-verdict}

Genellikle crawler'lar bant genişliğinizi tükettiği için bir sitenin tamamını ya da bir alt yolunu ters proxy düzeyinde botlara ve scraper'lara karşı korumaya almak istiyorsanız **Anubis'i** kullanın. Belirli bir *eylemi* (form gönderimi, API çağrısı, hesap oluşturma) korurken normal gezinmenin serbestçe sürmesini istiyorsanız **Cap'i** kullanın.

## Anubis'in mantıklı olduğu durumlar {#where-anubis-makes-sense}

- Bir sitenin tamamının ya da bir alt yolunun önüne PoW duvarı koymak istiyorsunuz.
- Tehdit modelinizin merkezinde, sitenin girişinde yaşanan toplu veri kazıma ya da botların yarattığı istek selleri var.
- Her ziyaretçiye, daha hiçbir sayfa yüklenmeden küçük bir sınama çözdürmekte sakınca görmüyorsunuz.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Sayfa görüntüleme başına değil, eylem başına koruma.** Cap formları, kayıtları, iletişim sayfalarını ve API endpoint'lerini, yani kötüye kullanımın tam olarak maliyete dönüştüğü yerleri korur. Ziyaretçiler siteyi her zamanki gibi gezer.
- **Zorluk eyleme göre belirlenir.** Anubis'in sınaması her sayfa yüklemesini olumsuz etkilemeyecek kadar küçük olmak zorundadır; bu da zorluğu ne kadar artırabileceğinizi sınırlar. Cap eylem bazında yapılandırılır, böylece gezinmeyi etkilemeden kayıt ya da giriş formlarında zorluğu daha yükseğe ayarlayabilirsiniz.
- **İki doğrulama katmanı.** Cap, PoW'un üzerine [instrumentation sınamaları](../instrumentation.md) ekler; böylece iş kanıtı adımını GPU hızlandırmasıyla aşan botlar bile gerçek bir tarayıcı ortamını taklit etmek zorunda kalır.
- **Panosuyla birlikte kendi sunucunuzda.** Cap'te analiz, çoklu site anahtarı yönetimi ve reCAPTCHA uyumlu bir siteverify endpoint'i hazır olarak gelir.
- **Widget deneyimi.** Cap, formda insanların görebileceği şekilde tasarlanmıştır: Onay kutusu, ilerleme göstergesi ve marka alanı bulunur. Anubis ise saydam bir geçittir.

## Birlikte kullanılabilirler {#they-can-coexist}

Crawler'lara karşı korunmak için bir sitenin önünde zaten Anubis çalıştırıyorsanız, aynı sitedeki kritik formlarda ve API endpoint'lerinde yine de Cap'i kullanabilirsiniz. İkisi farklı sorunları çözer ve birbiriyle çakışmaz.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [Açık kaynak CAPTCHA seçenekleri](../open-source-captcha.md): Cap, ALTCHA, mCAPTCHA ve Anubis karşılaştırması
