---
title: Cap ve SilentShield karşılaştırması
description: "Cap ve SilentShield karşılaştırması: kendi sunucunuzda barındırdığınız, açık kaynak ve iş kanıtına dayalı bir CAPTCHA ile hizmet olarak sunulan, davranışa dayalı bir bot tespit servisi. Gizliliği, fiyatlandırmayı ve kontrolü karşılaştırın."
faq:
  - q: Cap, SilentShield'den daha mı iyi?
    a: "İstek başına ücret alınmayan, zorluk ve veriler üzerinde tam kontrol sağlayan, açık kaynak ve kendi sunucularında barındırılan bir CAPTCHA isteyen ekipler için Cap daha güçlü bir seçimdir. SilentShield ise yönetilen, görünmez, davranış analizine dayalı bir hizmet isteyen ve istek kotasından ya da üçüncü taraf bağımlılığından rahatsız olmayan ekiplere uyar."
  - q: Cap açık kaynak mı?
    a: "Evet. Widget, sunucu ve Docker kurulumu olan capd dahil olmak üzere Cap'in tamamı Apache 2.0 lisansıyla açık kaynaktır."
  - q: SilentShield açık kaynak mı?
    a: "Hayır. SilentShield, hizmet olarak sunulan kapalı kaynak bir üründür. Tespit mantığı SilentShield'in sunucularında çalışır; denetlenemez ve kendi sunucunuzda barındırılamaz."
  - q: Kendi sunucunuzda barındırmak için hangisi daha iyi?
    a: "Cap. Kendi altyapınızda, hiçbir üçüncü tarafa gidip gelmeden çalıştırdığınız küçük bir Docker kurulumu olarak gelir. SilentShield'in kendi sunucunuzda barındırma seçeneği yoktur."
  - q: Gizliliğe önem veren ekipler için hangisi daha iyi?
    a: "Cap her şeyi sizin sunucularınızda tutar: çerez yok, davranış profili çıkarma yok, hiçbir sağlayıcıya veri gönderimi yok. SilentShield AB'deki sunucularıyla GDPR odaklıdır, ancak modeli kullanıcı etkileşim kalıplarının üçüncü taraf bir hizmette analiz edilmesine dayanır."
---

# Cap ve SilentShield karşılaştırması

**Kısa cevap:** İstek kotası olmayan, açık kaynak (Apache 2.0) ve kendi sunucunuzda barındırdığınız bir CAPTCHA istiyorsanız Cap daha iyi bir seçimdir: Hacim ne olursa olsun ücretsizdir ve botlara, etrafından dolaşamayacakları bir hesaplama maliyeti yükler. SilentShield ise davranışa dayalı bot tespiti yapan, kapalı kaynak ve hizmet olarak sunulan bir üründür. Ayda 500 isteğe kadar ücretsizdir, ücretli paketleri 5.000 istek için aylık 9 avrodan başlar. Yönetilen, görünmez bir eklenti isteyen WordPress sitelerine uygundur.

SilentShield, Alman şirketi Forge12'nin geliştirdiği, görünmez çalışan ve hizmet olarak sunulan bir bot koruma çözümüdür. Botları davranış analiziyle tespit eder: Bir yapay zeka modeli fare hareketlerini, klavye girdisini, kaydırma davranışını ve etkileşim zamanlamasını değerlendirir, bu sayede kullanıcıların çoğu hiçbir sınama görmez. Contact Form 7 / WPForms / Elementor eklentisi sayesinde WordPress ekosisteminde popülerdir.

Cap ise görsel bulmacaların yerine iş kanıtı ve [instrumentation sınamaları](../instrumentation.md) koyan, ücretsiz, açık kaynak ve kendi sunucunuzda barındırdığınız bir CAPTCHA alternatifidir. İkisinin yaklaşımı temelden farklıdır: SilentShield insan olup olmadığınızı davranışlarınızdan tahmin eder; Cap ise bir bot insanı ne kadar iyi taklit ederse etsin otomasyonu pahalı hâle getirir.

## Kısa değerlendirme {#quick-verdict}

Açık kaynak, kendi sunucularında barındırılan, istek kotası olmayan, zorluğu öngörülebilir ve kullanıcı verileri üzerinde tam kontrol sağlayan bir CAPTCHA isteyen ekipler için Cap daha iyi bir seçimdir. SilentShield ise yönetilen, hiç yapılandırma gerektirmeyen, görünmez bir ürün isteyen ve trafiği ücretli paketlerden birine sığan WordPress sitelerine uygun olabilir. İşin özü şu: SilentShield'de kararları başkasının sunucularındaki kapalı bir model verir; Cap'in sınamaları ise sizin sunucularınızda çalışır ve kuralları siz koyarsınız.

## Karşılaştırma {#comparison}

| | Cap | SilentShield |
| :-- | :-- | :-- |
| Açık kaynak | ✅ Apache 2.0, istemci ve sunucu | ❌ Kapalı kaynak hizmet |
| Kendi sunucunuzda barındırma | ✅ Docker (tek container ve Valkey) | ❌ Yalnızca hizmet olarak (AB sunucuları) |
| Ücretsiz kullanım | ✅ Her hacimde | 🟨 Ayda 500 isteğe kadar ücretsiz |
| İstek başına ücret | ✅ Yok | ❌ Kademeli: 5.000 istek için aylık 9 avro, 25.000 istek için aylık 29 avro |
| Ana mekanizma | İş kanıtı + instrumentation | Davranış analizi (fare, klavye, kaydırma, zamanlama) |
| Zorluk sizin kontrolünüzde | ✅ Site anahtarı başına siz belirlersiniz, kurallarınız şüpheli trafikte zorluğu artırır | ❌ Model karar verir |
| Denetlenebilir tespit mantığı | ✅ Kodu okuyabilirsiniz | ❌ Tescilli |
| Verilerin altyapınızdan çıkması | ✅ Hiçbir zaman | ❌ Etkileşim sinyallerini SilentShield işler |
| Davranış profili çıkarmadan çalışma | ✅ | ❌ Ürünün özü davranış sinyalleri |
| Widget özelleştirme | ✅ Renk, boyut ve şekil için CSS değişkenleri | Geçerli değil (varsayılan olarak görünmez) |
| reCAPTCHA uyumlu siteverify | ✅ | ❌ |
| WordPress eklentisi | Topluluk entegrasyonları | ✅ Resmî (CF7, WPForms, Elementor, WooCommerce) |

## SilentShield'in mantıklı olduğu durumlar {#where-silentshield-makes-sense}

- WordPress siteniz var ve barındırma gerektirmeyen, tak-çalıştır bir eklenti istiyorsunuz.
- Tamamen görünmez bir koruma istiyorsunuz ve geçiş/engelleme kararını üçüncü taraf bir modelin vermesini kabul ediyorsunuz.
- Form trafiğiniz ücretli paketlerden birine rahatça sığıyor ve kota modeli sizi rahatsız etmiyor.
- Verilerin AB'de işlenmesi (sunucular Almanya'da) uyumluluk gereksinimlerinizi karşılıyor.

## Cap'in daha iyi bir seçim olduğu durumlar {#where-cap-is-the-better-choice}

- **Baştan sona açık kaynak.** Widget'ı, sunucusu ve panosuyla Cap'in tamamı Apache 2.0 lisanslıdır. Kullanıcılarınızın tarayıcılarında ve sunucularınızda tam olarak neyin çalıştığını denetleyebilirsiniz. SilentShield'in tespit mekanizması ise tasarımı gereği bir kara kutudur.
- **Kendi sunucunuzda, kotasız.** Cap kendi altyapınızda çalışır (çoğu site için 5 dolarlık bir VPS yeterli); istek başına ücret de aylık üst sınır da yoktur. SilentShield'in ücretsiz paketi ayda 500 istekle sınırlıdır ve yoğun formlar bu sınırı çabucak aşabilir.
- **Karar sizin.** Davranışa dayalı sistemler bir puan üretir ve model yanıldığında müdahale edebileceğiniz bir ayar yoktur. Cap'te zorluğu site anahtarı başına siz belirler, güvenmediğiniz trafik için [kurallarla artırırsınız](../capd/index.md#adaptive-difficulty). Bir sınamanın ne kadar pahalı olacağına siz karar verirsiniz ve her kullanıcının geçebileceği garantili bir yol vardır.
- **Tahmine değil, maliyete dayalı.** Davranış analizi bir sınıflandırma problemidir. Kaydedilmiş insan girdisini yeniden oynatan ya da imleç hareketlerini insana benzeten tarayıcı otomasyonu kullanan botlar, doğrudan sınıflandırıcıyı hedef alır. Cap'in iş kanıtı ise kusursuz davranan bir bota karşı bile geçerliliğini koruyan gerçek bir hesaplama maliyeti yükler; [instrumentation sınamaları](../instrumentation.md) da bunun üzerine ikinci, bağımsız bir katman ekler.
- **İstek yolunda üçüncü taraf yok.** Cap'te ziyaretçilerinizle ilgili hiçbir şey (ne etkileşim kalıpları ne de IP adresleri) bir sağlayıcıya gönderilmez. SilentShield GDPR odaklıdır ve AB'de barındırılır, ancak modeli yine de etkileşim sinyallerinin kendi sunucularına gönderilmesini gerektirir.
- **Zahmetsiz geçiş.** Cap'in `/siteverify` endpoint'i reCAPTCHA'nın API yapısıyla uyumludur; bu sayede yalnızca URL'yi değiştirerek mevcut doğrulama kodunuza oturur.

## Benzer oldukları noktalar {#where-they-re-similar}

- İkisi de görsel bulmacalardan tamamen uzak durur: trafik lambası, yaya geçidi ya da çarpıtılmış yazı yok.
- İkisi de GDPR göz önünde bulundurularak tasarlanmıştır ve takip çerezi bırakmaz.
- İkisinin de istemcisi küçüktür (SilentShield 10 KB'ın altında olduğunu belirtiyor, Cap'in widget'ı ~20 KB).
- İkisi de gerçek kullanıcılar için neredeyse görünmez bir deneyim hedefler.

## Gizlilik ve veri kontrolü {#privacy-and-data-control}

Forge12'nin kendi açıklamalarına göre SilentShield, reCAPTCHA'dan daha güçlü bir gizlilik yaklaşımıyla pazarlanıyor: AB sunucuları, yalnızca AB içinde işleme ve takma adlandırılmış veriler. Ancak mimarisi yine de her ziyaretçinin fareyi nasıl hareket ettirdiğini, nasıl yazdığını ve sayfayı nasıl kaydırdığını, sizin kontrol etmediğiniz bir altyapıda gözlemlemeyi ve işlemeyi gerektirir. Cap bu soruyu baştan ortadan kaldırır: Mekanizma davranış profiline ihtiyaç duymadığı için ortada böyle bir profil yoktur; sunucuyu siz barındırdığınız için de arada bir sağlayıcı yoktur. Cap'in hangi düzenlemeler göz önünde bulundurularak geliştirildiğinin ayrıntılı dökümü için [Uyumluluk](../compliance.md) sayfasına bakın.

## Sık sorulan sorular {#faq}

### Cap, SilentShield'den daha mı iyi? {#is-cap-better-than-silentshield}

İstek başına ücret alınmayan, zorluk ve veriler üzerinde tam kontrol sağlayan, açık kaynak ve kendi sunucularında barındırılan bir CAPTCHA isteyen ekipler için Cap daha güçlü bir seçimdir. SilentShield ise yönetilen, görünmez, davranış analizine dayalı bir hizmet isteyen ve istek kotasından ya da üçüncü taraf bağımlılığından rahatsız olmayan ekiplere uyar.

### Cap açık kaynak mı? {#is-cap-open-source}

Evet. Widget, sunucu ve Docker kurulumu olan capd dahil olmak üzere Cap'in tamamı Apache 2.0 lisansıyla açık kaynaktır.

### SilentShield açık kaynak mı? {#is-silentshield-open-source}

Hayır. SilentShield, hizmet olarak sunulan kapalı kaynak bir üründür. Tespit mantığı SilentShield'in sunucularında çalışır; denetlenemez ve kendi sunucunuzda barındırılamaz.

### Kendi sunucunuzda barındırmak için hangisi daha iyi? {#which-is-better-for-self-hosting}

Cap. Kendi altyapınızda, hiçbir üçüncü tarafa gidip gelmeden çalıştırdığınız küçük bir Docker kurulumu olarak gelir. SilentShield'in kendi sunucunuzda barındırma seçeneği yoktur.

### Gizliliğe önem veren ekipler için hangisi daha iyi? {#which-is-better-for-privacy-focused-teams}

Cap her şeyi sizin sunucularınızda tutar: çerez yok, davranış profili çıkarma yok, hiçbir sağlayıcıya veri gönderimi yok. SilentShield AB'deki sunucularıyla GDPR odaklıdır, ancak modeli kullanıcı etkileşim kalıplarının üçüncü taraf bir hizmette analiz edilmesine dayanır.

## Ayrıca bakın {#see-also}

- [Canlı demo](../demo.md): Cap'i tarayıcınızda deneyin
- [Cap botları nasıl tespit eder](../effectiveness.md): iş kanıtı + instrumentation
- [Tüm alternatifler](../alternatives.md): özelliklerin tam karşılaştırma tablosu
- [2026'nın en iyi CAPTCHA alternatifleri](../best-captcha-alternatives.md): diğer seçeneklerle geniş karşılaştırma
