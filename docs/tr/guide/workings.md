---
description: "Cap nasıl çalışır: Kendi sunucunuzda barındırdığınız bu CAPTCHA, her ziyaretçinin tarayıcısına bir iş kanıtı sınaması çözdürür ve orada bir instrumentation script'i çalıştırır; ardından sonucu tek kullanımlık bir token'a çevirir."
---

# Cap nasıl çalışır

Cap, bir ziyaretçinin insan olup olmadığına karar vermeye çalışmaz. Her isteği belli bir hesaplama maliyetine bağlar; bu maliyet tek bir ziyaretçi için düşük, binlerce istek gönderen biri için ise yüksektir. Ayrıca hesaplamanın gerçek bir tarayıcıda yapıldığını denetler.

## Bir istekte neler olur {#what-happens-on-a-request}

1. Widget görünür olduğunda sunucunuzdan bir sınama ister. Sunucu, sınamayı tanımlayan imzalı bir token ile çoğu zaman bir de instrumentation script'i döndürür. Widget bu script'i hemen sandbox'lı bir iframe içinde başlatır.
2. Tarayıcı iş kanıtını Web Worker'larda, WebAssembly ile çözer. Sınamaya göre çözüm, ziyaretçi sayfayla ilk kez etkileşime girdiğinde ya da widget'a tıkladığında başlar.
3. Widget, instrumentation sonucunu toplar ve iki sonucu birlikte sunucuya gönderir. Sunucu token'ın imzasını ve iş kanıtını denetler, sınamayı kullanılmış olarak işaretler, ardından instrumentation sonucunu kontrol eder.
4. Her şey yolundaysa sunucu tek kullanımlık bir token verir. Widget bu token'ı formunuza ekler; backend'iniz de gönderime güvenmeden önce token'ı `/siteverify` ile doğrular.

Sunucu, henüz kullanılmamış bir sınama için hiçbir durum bilgisi tutmaz, çünkü ihtiyaç duyduğu her şey imzalı token'ın içindedir. Yalnızca kullanılmış sınamaları ve verdiği token'ları saklar.

## Neden iş kanıtı {#why-proof-of-work}

İster görüntü modelleriyle, ister tersine mühendislikle, ister çözüm başına para alan insanlarla olsun, her CAPTCHA er geç çözülebilir. Bir CAPTCHA'nın belirleyebileceği şey, her çözümün maliyetidir.

Bir spam gönderenin 10.000 mesaj göndermek için 1 dolar ödediğini ve bu mesajlardan 10 dolar kazandığını düşünün. Cap bu mesajların maliyetini 100 dolara çıkarırsa kampanya zarar eder. Tek bir form dolduran ziyaretçi ise yaklaşık yarım saniyelik CPU süresi öder ve hiçbir bulmacayla karşılaşmaz.

Fikrin kaynağı [Hashcash](https://www.researchgate.net/publication/2482110_Hashcash_-_A_Denial_of_Service_Counter-Measure).

## İki katman {#the-two-layers}

**İş kanıtı**, istemcinin hesaplamayı gerçekten yaptığını gösterir. SHA-256'da bir GPU, saniyede bir CPU'nun yaklaşık 150 katı sınama çözer; bu da saldırganın engeli az parayla aşmasına imkân verir. Varsayılan iş kanıtı olan [HashWX](./hashwx.md) bu farkı yaklaşık 2 kata indirir.

**[Instrumentation](./instrumentation.md)**, hesaplamanın bir tarayıcıda yapıldığını gösterir. Her sınamayla birlikte, o sınama için yeni üretilmiş ve DOM üzerinden aritmetik işlemler yapan bir script gelir; sunucu bu script'in hangi sonucu vermesi gerektiğini bilir. Bu script'i gerçek bir tarayıcı motorunun dışında çalıştırmak zordur. Instrumentation ayrıca yaygın otomasyon araçlarını ve yapay zeka agent'larını tespit edebilir, ziyaretçinin işaretçi ve klavye girdisinin widget'a nasıl ulaştığını da puanlayabilir.

Her katman diğerinin açığını kapatır. Tek başına iş kanıtını, tarayıcı kullanmayan bir script çözebilir; tek başına instrumentation'ı ise çok sayıda gerçek tarayıcı çalıştıran biri ucuza toplu olarak çözebilir. Sınamaları elle çözen insanlardan oluşan bir çiftliği ise ikisi de durduramaz, ama iş kanıtı bu kişilerin her çözümüne yine de bir maliyet yükler.

## Gizlilik {#privacy}

Cap çerez kullanmaz ve istemci tarafında telemetri toplamaz. Sınamalar, token'lar ve istatistikler sizin sunucunuzda kalır. Davranış puanlaması açıkken widget, ziyaretçinin işaretçi hareketlerini ve tuş zamanlamasını sunucunuza gönderir; ancak hangi tuşlara basıldığını ya da ne yazıldığını asla göndermez. Widget, kendisine verdiğiniz endpoint'e bağlanır; WASM dosyalarını [kendi sunucunuzda barındırmadığınız](./widget.md#self-hosting-the-widget) sürece bu dosyalar için jsDelivr'a da istek gönderir. GDPR, CCPA ve erişilebilirlik konuları için [uyumluluk](./compliance.md) sayfasına bakın.
