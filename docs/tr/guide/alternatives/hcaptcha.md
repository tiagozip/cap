---
title: Cap ve hCaptcha karşılaştırması
description: "Cap ve hCaptcha karşılaştırması: kendi sunucunuzda barındırdığınız, bulmacasız, açık kaynak bir CAPTCHA alternatifi. Resim ızgarası yok, reklamcılara satılan veri yok; iş kanıtı sayesinde yüksek trafikte bile ücretsiz."
---

# Cap ve hCaptcha karşılaştırması

hCaptcha, kendini gizlilik odaklı olarak konumlandıran, bulmacaya dayalı bir reCAPTCHA rakibidir. Ücretsiz paketi görsel bulmacaları agresif biçimde gösterir. Ücretli Pro paketi (yıllık ödemede ayda 99 dolar, aylık ödemede ayda 139 dolar, 100.000 değerlendirme) ise büyük ölçüde pasif çalışan bir modu ve analizi kullanıma açar. Büyük CAPTCHA hizmetleri arasında, ücretsiz planda görünür bulmaca gösterme konusunda en agresif olanı hCaptcha'dır.

## Kısa değerlendirme {#quick-verdict}

hCaptcha'yı asıl olarak Google'dan uzaklaşmak için kullanıyorsanız Cap daha basit bir adım. Google'ı başka bir üçüncü tarafla değiştirmiş olmazsınız; üçüncü taraf ortadan tamamen kalkar. Kullanıcılarınızdan her form gönderiminde "bulmaca vergisi" almayı da bırakırsınız.

## hCaptcha'nın mantıklı olduğu durumlar {#where-hcaptcha-makes-sense}

- Özellikle hCaptcha Enterprise'ın tehdit istihbaratı akışına ve büyük ölçekte risk puanlamasına ihtiyacınız var ve bunun için bütçeniz de hazır.
- hCaptcha'yı zaten sisteminize derinlemesine entegre ettiniz ve geçiş maliyeti, kazanacaklarınızdan ağır basıyor.
- Uyumluluk programınız, düzenlemeye tabi işlemler için özellikle görünür bulmacalı bir insan doğrulama adımını şart koşuyor.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Görsel bulmaca yok.** hCaptcha'da bulmacalardaki terk oranı zorluğa göre **%5 ile %15** arasında değişir. Bu, kayıt, ödeme ve iletişim formlarında kaybettiğiniz gerçek dönüşüm demektir. Cap hiçbir zaman bulmaca göstermez. (hCaptcha Pro'nun pasif modu bunu azaltır, ama o ücretli bir plandır.)
- **Dosya boyutu.** hCaptcha'nın istemcisi 600 KB'ın üzerindedir. Cap ise ~20 KB ile yaklaşık 30 kat daha küçüktür.
- **Kota ya da aşım ücreti yok.** hCaptcha Pro, 100.000 değerlendirme için ayda 99 dolardan başlar; sonrasında her 1.000 değerlendirme için 0,99 dolar ücret alır. Cap ise her ölçekte ücretsizdir, 5 dolarlık bir VPS'te çalışır ve istek başına ücret yoktur.
- **Kendi sunucunuzda.** Üçüncü taraf bağımlılığı yoktur. Cap, `hcaptcha.com` üzerinden hiçbir şey yüklemez.
- **Parmak izi çıkarma yok.** hCaptcha tarayıcı parmak izlerine ve davranış sinyallerine dayanır; bu da gizlilik odaklı tarayıcı kullananları zor durumda bırakır. Cap'in iş kanıtı ise tarayıcı ne olursa olsun aynı şekilde çalışır.
- **Açık kaynak.** Apache 2.0 lisanslı. İnceleyin, dış ağa kapalı altyapıda çalıştırın, fork'layın.

## Benzer oldukları noktalar {#where-they-re-similar}

İkisi de görünür sınamanın yanında bir instrumentation/davranış katmanı çalıştırır. İkisinin de görünmez modu vardır. İkisi de standart form gönderimi akışıyla çalışır.

## Geçiş {#migration}

Cap'in `/siteverify` endpoint'i, API yapısı bakımından hCaptcha'nınkiyle uyumludur. Backend tarafındaki değişikliklerin çoğu bir URL değişikliğinden ibarettir. İstemcide `<div class="h-captcha">` öğesini ve `https://js.hcaptcha.com/1/api.js` script'ini Cap'in `<cap-widget>` bileşeniyle değiştirin; ayrıntılar için [hızlı başlangıç](../index.md) sayfasına bakın.

Geçişi kademeli yapmak istiyorsanız önce yeni formlarda Cap'i kullanın, eski formlarda hCaptcha'yı tutun ve dönüşüm oranlarındaki farkı izleyin.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [CAPTCHA ve dönüşüm oranı](../captcha-conversion-rate.md): bulmaca vergisinin ayrıntılı hesabı
- [2026'nın en iyi CAPTCHA alternatifleri](../best-captcha-alternatives.md): bulmacasız seçeneklerin sıralaması
