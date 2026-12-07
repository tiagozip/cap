---
title: "CAPTCHA ve dönüşüm oranı: bulmacaların bedeli"
description: "CAPTCHA'nın kayıt, giriş ve ödeme formlarında dönüşüm oranını nasıl etkilediğini ve Cap gibi kullanıcıyı yormayan alternatiflerin formları kullanıcı kaybetmeden nasıl koruduğunu anlatıyoruz."
faq:
  - q: CAPTCHA dönüşüm oranını düşürür mü?
    a: "Düşürebilir; bulmacalı CAPTCHA'lar ise bunu şaşmadan yapar. Üç temel neden var: sınamaya harcanan süre, yeniden deneme döngüleri ve gizliliğine önem veren kullanıcılarda görülen yanlış pozitifler. Kullanıcıyı yormayan, deterministik mekanizmalar bu üçünü de en aza indirir."
  - q: Dönüşüm için en iyi CAPTCHA hangisi?
    a: "Bulmaca göstermeyen ve kimseyi yanlış sınıflandırmayan bir CAPTCHA. Cap kullanıcıyı hiçbir zaman risk puanıyla yargılamaz: İş kanıtını arka planda sessizce çalıştırır ve etkileşimi tek bir onay kutusuyla sınırlar (kayan modda buna bile gerek kalmaz)."
  - q: Görünmez CAPTCHA dönüşüm oranı için daha mı iyi?
    a: "Yalnızca hata oranı düşükse. Kullanıcıların bir kısmını zor bulmacalara ya da engellemelere sürükleyen görünmez bir sistem, insanları her zaman geçiren görünür bir onay kutusundan daha kötü sonuç verebilir."
  - q: Cap kullanıcıları rahatsız etmemeyi nasıl başarıyor?
    a: "Resim seçtirmez, bozuk yazı okutmaz, sesli sınama dinletmez. Bir onay kutusu, bir ilerleme çubuğu ve birkaç saniye. Kendi sunucunuzda çalıştığı için sayfanızı şişiren üçüncü taraf bir script de yoktur."
  - q: Kayıt formları için en iyi CAPTCHA hangisi?
    a: "Deterministik ve bulmacasız bir CAPTCHA. Cap tam da bunun için geliştirildi: iş kanıtı ve instrumentation, ~20 KB'lık widget, kontrolü sizde olan zorluk ayarı ve backend'inizi yeniden yazmadan geçiş yapabilmeniz için reCAPTCHA uyumlu bir API."
---

# CAPTCHA ve dönüşüm oranı: bulmacaların kayıtlara verdiği zarar

**Kısa cevap:** Evet, CAPTCHA gözle görülür bir zahmet eklediğinde dönüşüm oranını düşürür. Görsel bulmacaları çözmek 10 ila 26 saniye sürer. Üstelik bu bulmacalar yeniden denemelerde bile aşılamayabilir ve en çok mobil, VPN ve gizlilik odaklı tarayıcı kullananların karşısına çıkar; hCaptcha'nın sınama ekranlarında kullanıcı kaybı zorluğa bağlı olarak %5-15'e ulaşır. Bot korumasından vazgeçmeden kullanıcıyı sorguya çekmeyi bırakabilirsiniz. Cap; iş kanıtını tek bir onay kutusunun arkasında sessizce çalıştıran, ücretsiz, açık kaynak ve kendi sunucunuzda barındırılan bir CAPTCHA alternatifidir. Böylece gerçek kullanıcılar hiçbir zaman bir risk puanıyla yargılanmaz, otomasyon ise pahalı olmaya devam eder.

## CAPTCHA dönüşüm oranını ne kadar düşürür? {#how-much-does-captcha-reduce-conversion-rates}

Her formun bir dönüşüm hunisi vardır ve CAPTCHA tam gönder düğmesinin önünde durur. Size kullanıcı kaybettiren üç sorun var:

1. **Zaman ve emek.** Resimli bulmacalar ("tüm trafik ışıklarını seçin") saniyeler, hatta dakikalar sürer ve çoğu zaman birkaç tur gerektirir. Bazı kullanıcılar başaramaz, yeniden dener ve sonunda vazgeçer. Zorluğa bağlı olarak hCaptcha sınamalarında kullanıcı kaybı **%5-15'e** ulaşabilir.
2. **Yanlış pozitifler.** Puana dayalı reCAPTCHA v3 ya da parmak izine dayalı Turnstile gibi sistemler; VPN, Brave, Librewolf, Tor Browser ya da sıkılaştırılmış Firefox kullananları sessizce cezalandırır. Bu kullanıcılar daha zor bulmacalarla, bitmeyen döngülerle ya da düpedüz retle karşılaşır. Geçmelerinin bir yolu yoktur, sizin de sağlayıcının kararını geçersiz kılma imkânınız yoktur.
3. **Erişilebilirlik engelleri.** Görsel bulmacalar az gören kullanıcıları dışarıda bırakır; sesli yedek seçenekler ise hem can sıkıcıdır hem de ironik biçimde yapay zeka çözücüleri için insanlardan daha kolaydır. Erişilebilirlikteki her eksik de kaybedilen bir dönüşüm demektir.

İşin acı tarafı şu: Bu bulmacalar giderek *botlar için insanlardan daha kolay* hâle geliyor. Modern görüntü tanıma modelleri trafik ışıklı ızgaraları sorunsuz çözerken gerçek kullanıcılarınız bulanık yaya geçitlerini seçmek için gözlerini kısıyor.

## Araştırma bulguları {#what-the-research-shows}

- Stanford araştırmacılarının 1.100'den fazla katılımcıyla yaptığı bir çalışmaya (Bursztein vd.) göre insanlar metin tabanlı bir CAPTCHA'yı ortalama 9,8 saniye civarında, sesli bir CAPTCHA'yı ise 28,4 saniyede çözüyor; sesli denemelerin de önemli bir kısmı yarıda bırakılıyor.
- UC Irvine araştırmacılarının 2023'te yaptığı bir çalışma (Searles vd.), resme dayalı sınamalarda insanların 15 ila 26 saniye harcadığını ve doğruluk oranlarının %71 ile %85 arasında kaldığını ölçtü; botlar ise aynı sınamaları daha hızlı ve daha isabetli çözdü.
- Sektör raporlarına göre hCaptcha'nın görsel sınamalarında kullanıcı kaybı, zorluğa bağlı olarak %5 ile %15 arasında.

Tablo hep aynı: Görünür bulmacalar ölçülebilir bir dönüşüm kaybına yol açıyor, bu zahmet tam gönder düğmesinin önünde duruyor ve insan olsun olmasın her ziyaretçinin karşısına çıkıyor.

## Kullanıcıların CAPTCHA'yı yarıda bıraktığı noktalar {#where-users-abandon-captcha-challenges}

- **İlk bulmaca ekranı.** Resim ızgarası belirdiği anda kullanıcıların bir kısmı hemen ayrılır; özellikle kullanıcının kolayca vazgeçebileceği formlarda (bülten, iletişim formu).
- **Yeniden deneme döngüsü.** Gerçekten uğraştıktan sonra gelen "Lütfen yeniden deneyin" mesajı, kullanıcıyı vazgeçiren en güçlü etkendir. Gizlilik odaklı tarayıcı kullananlar bu döngüyle çok daha sık karşılaşır.
- **Mobil.** Küçük dokunma alanları, yakınlaştırma gerektiren resim ızgaraları ve otomatik doldurmayı yarıda kesen bulmacalar. [Mobil formlarda bot koruması](./mobile-form-bot-protection.md) sayfasına bakın.
- **Ödeme.** Satın alma niyetiyle gelen kullanıcılar hem değerli hem de sabırsızdır. Burada sınamaya giden her saniyenin gelire etkisi doğrudan ölçülebilir.

## Kullanıcıyı yormayan CAPTCHA neden daha iyi sonuç verir {#why-low-friction-captcha-performs-better}

Dönüşüm açısından ideal bir CAPTCHA'nın iki özelliği vardır:

- **Risk puanından kaynaklanan yanlış pozitif yok.** İnsanlar hiç sınıflandırılmaz: Sınamayı çalıştırabilen her tarayıcı; ağından, eklentilerinden ya da gizlilik ayarlarından bağımsız olarak geçer.
- **Algılanan çaba en düşük düzeyde.** Tek bir tıklama ya da hiçbir şey; bekleme varsa da net bir ilerleme göstergesi.

Davranışa ve parmak izine dayalı "görünmez" sistemler ikinci özelliği sağlar ama birincisinden ödün verir: Modelleri zaman zaman ister istemez yanlış tahmin yapar ve bu yanlış tahminler, tam da sağlayıcının eğitim verisinde az temsil edilen kullanıcılarda yoğunlaşır. İş kanıtı ise ikisini birden sağlar: Sınamayı ziyaretçinin *cihazı* çözer, ziyaretçinin *kimliğine* bakılarak bir yargıya varılmaz. Dolayısıyla yanlış sınıflandırılacak bir şey yoktur.

## Cap dönüşümü nasıl korur {#how-cap-protects-conversion}

Cap, bulmacaların yerine iki görünmez katman kullanır:

- **İş kanıtı**: Tarayıcı kısa bir hesaplama yapar. Meşru tek bir ziyaretçi için ucuzdur, aynı işi milyon kez yapan bir bot için pahalıdır. Kullanıcı yalnızca onay kutusunun işaretlendiğini ve bir ilerleme yüzdesini görür, o kadar. [Nasıl çalışır →](./workings.md)
- **Instrumentation sınamaları**: ortamın gerçek bir tarayıcı olup olmadığını dinamik olarak denetleyen, Twitter ve YouTube'un kullandığı özel sınamalardan esinlenmiş kontroller. [Ayrıntılar →](./instrumentation.md)

Dönüşümün kritik olduğu akışlarda bunun anlamı şu:

- Hiçbir koşulda resimli bulmaca yok. Düşülebilecek bir "zor mod" da yok.
- Risk puanı olmadığı için VPN ya da gizlilik odaklı tarayıcı kullananlara sessiz ceza da yok.
- Zorluğu her site anahtarı için ayrı ayarlarsınız: Kayıt formunda yükseltin, ödeme adımında tüy gibi hafif tutun.
- [Kayan](./floating.md) ve [görünmez](./invisible.md) modlar, Cap'i form gönderilene kadar tamamen görünmez yapar.
- Widget ~20 KB olduğu için korumakla görevli olduğu sayfayı yavaşlatmaz. [Performans testi](./benchmark.md) sayfasına bakın.

Cap'in iş kanıtı deterministik olduğundan hiçbir insan bir risk puanı yüzünden yanlış sınıflandırılmaz: Sınamayı çalıştırabilen her tarayıcı geçer. Kullanıcı kaybı, çözümün sürdüğü birkaç saniyeyi beklemek istemeyenlerle sınırlı kalır; widget'taki ilerleme göstergesi de bu bekleyişi anlaşılır kılar.

## Kullanım senaryosuna göre {#by-use-case}

| Akış | Önemli olan | Öneri |
| :-- | :-- | :-- |
| Kayıt formları | Sıfır yanlış pozitif; büyüme huniniz burası | Varsayılan zorlukta Cap; instrumentation açık |
| Giriş formları | Gerçek kullanıcıları cezalandırmadan çalıntı parolalarla yapılan toplu giriş denemelerini yavaşlatmak | Daha yüksek zorlukta Cap ya da yalnızca başarısız girişlerden sonra gösterilen Cap |
| Ödeme | Her saniye gelir demek | [Kayan modda](./floating.md) Cap, düşük zorluk |
| İletişim formları | Spam hacmi; kullanıcı pek emek vermiyor | Varsayılan ayarlarla Cap; burada görünür bir onay kutusu bile sorun olmaz |
| Mobil formlar | Bulmaca yok, küçük paket, otomatik doldurmayla uyum | [Mobil rehbere](./mobile-form-bot-protection.md) bakın |

## Dönüşüm açısından alternatifler {#how-the-alternatives-compare-on-conversion}

- **reCAPTCHA v2**: dönüşümü öldüren CAPTCHA'ların tipik örneği; Google'ın güvenmediği herkes bulmaca döngüsüne girer. [Cap ve reCAPTCHA karşılaştırması →](./alternatives/recaptcha.md)
- **reCAPTCHA v3**: görünmez, ta ki görünür olana kadar; düşük puan alan kullanıcılar siz hiç fark etmeden kapıda kalır. Kararı geçersiz kılmanın yolu yok.
- **hCaptcha**: güçlü koruma ama kullanıcıya ağır bir bulmaca yükü; ücretsiz paket de bulmacaları oldukça sık gösterir. [Cap ve hCaptcha karşılaştırması →](./alternatives/hcaptcha.md)
- **Turnstile**: görünmez ve ücretsiz, ancak gizlilik odaklı tarayıcılarda hata oranının yüksek olmasıyla biliniyor ve kararlarını geçersiz kılamıyorsunuz. [Cap ve Turnstile karşılaştırması →](./alternatives/turnstile.md)
- **FriendlyCaptcha**: kullanıcıyı yormayan iyi bir PoW modeli, ancak barındırılan bir hizmet, kotaya göre fiyatlandırılıyor ve yalnız PoW'a dayanıyor. [Cap ve FriendlyCaptcha karşılaştırması →](./alternatives/friendlycaptcha.md)
- **SilentShield**: görünmez davranış puanlaması; dolayısıyla *model doğru karar verdiğinde* dönüşüm deneyimi iyidir. Yanlış sınıflandırmalar ise sizin elinizde değildir; ücretsiz paket ayda 500 istekle sınırlıdır, ücretli paketler ayda 5.000 istek için 9 avrodan başlar. [Cap ve SilentShield karşılaştırması →](./alternatives/silentshield.md)

## Sık sorulan sorular {#faq}

### CAPTCHA dönüşüm oranını düşürür mü? {#does-captcha-reduce-conversion-rates}

Düşürebilir; bulmacalı CAPTCHA'lar ise bunu şaşmadan yapar. Üç temel neden var: sınamaya harcanan süre, yeniden deneme döngüleri ve gizliliğine önem veren kullanıcılarda görülen yanlış pozitifler. Kullanıcıyı yormayan, deterministik mekanizmalar bu üçünü de en aza indirir.

### Dönüşüm için en iyi CAPTCHA hangisi? {#what-captcha-is-best-for-conversions}

Bulmaca göstermeyen ve kimseyi yanlış sınıflandırmayan bir CAPTCHA. Cap kullanıcıyı hiçbir zaman risk puanıyla yargılamaz: İş kanıtını arka planda sessizce çalıştırır ve etkileşimi tek bir onay kutusuyla sınırlar (kayan modda buna bile gerek kalmaz).

### Görünmez CAPTCHA dönüşüm oranı için daha mı iyi? {#is-invisible-captcha-better-for-conversion-rates}

Yalnızca hata oranı düşükse. Kullanıcıların bir kısmını zor bulmacalara ya da engellemelere sürükleyen görünmez bir sistem, insanları her zaman geçiren görünür bir onay kutusundan daha kötü sonuç verebilir.

### Cap kullanıcıları rahatsız etmemeyi nasıl başarıyor? {#how-does-cap-avoid-annoying-users}

Resim seçtirmez, bozuk yazı okutmaz, sesli sınama dinletmez. Bir onay kutusu, bir ilerleme çubuğu ve birkaç saniye. Kendi sunucunuzda çalıştığı için sayfanızı şişiren üçüncü taraf bir script de yoktur.

### Kayıt formları için en iyi CAPTCHA hangisi? {#what-is-the-best-captcha-for-signup-forms}

Deterministik ve bulmacasız bir CAPTCHA. Cap tam da bunun için geliştirildi: iş kanıtı ve instrumentation, ~20 KB'lık widget, kontrolü sizde olan zorluk ayarı ve backend'inizi yeniden yazmadan geçiş yapabilmeniz için reCAPTCHA uyumlu bir API.

## Ayrıca bakın {#see-also}

- [2026'nın en iyi CAPTCHA alternatifleri](./best-captcha-alternatives.md): tüm seçeneklerin sıralaması
- [Mobil formlarda bot koruması](./mobile-form-bot-protection.md): aynı sorunun mobildeki hâli
- [Etkinlik](./effectiveness.md): kimin insan olduğunu tahmin etmek yerine botlara bedel ödetmek neden daha iyi
- [Canlı demo](./demo.md): deneyimi kendiniz yaşayın
