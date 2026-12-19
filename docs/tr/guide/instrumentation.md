---
outline: [2, 3]
description: "Cap'in instrumentation sınamaları, her sınama için ayrı üretilen bir script'i sandbox'lı bir iframe içinde çalıştırarak karşıda gerçek bir tarayıcı olduğunu doğrular. Kendi sunucunuzda barındırdığınız bu açık kaynak CAPTCHA'da iş kanıtıyla yan yana çalışır."
---

# Instrumentation

Instrumentation sınamaları, bir sınamanın gerçek bir tarayıcıda çözüldüğünü denetler. İş kanıtıyla yan yana çalışır; capd'de yeni anahtarlar için varsayılan olarak açıktır, [çekirdek kütüphanede](./capjs-core.md#instrumentation) ise isteğe bağlı olarak açılır.

<InstrumentationFlow />

## Nasıl çalışır {#how-it-works}

Her sınamayla birlikte, sunucunun daha önce hiç göndermediği bir program gelir. Programın yaptığı aritmetik işlemler her seferinde değişir; bu yüzden çözücü eski bir yanıtı tekrar kullanamaz, her yeni programı ayrıştırıp çalıştırmak zorundadır. Programın sayfa hakkında not ettiği her şey hash'lenerek yanıtına katılır ve sunucu bu yanıtı yeniden hesaplar. Böylece notlarla oynayan bir istemci doğrulamadan geçemez.

Programın çevresindeki sayfayı görebilmesi için iframe, sayfayla aynı origin'i paylaşır. Katı bir Content Security Policy kullanan sayfaların `window.CAP_SCRIPT_NONCE` tanımlaması gerekir; [HTML enjeksiyonu açığı bulunan sayfalar](./widget.md#pages-with-an-html-injection-bug) ise iframe'i `CAP_ISOLATE` ile yalıtabilir. Endpoint denetiminizde olmayan bir sunucudaysa iframe'i bu durumda da yalıtın, çünkü `CAP_ISOLATE` olmadan o sunucunun script'i sizin sayfanızda çalışabilir.

## Otomasyonlu tarayıcı tespiti {#automated-browser-detection}

Sunucu, capd'de **Attempt to block headless browsers** ayarı ya da çekirdek kütüphanede `blockAutomatedBrowsers` açıkken otomasyon izi taşıyan tarayıcıları engeller. Geçilemeyen kontroller `blockedBy` alanında listelenir; daha zayıf ipuçları ise engellemeye yol açmadan `riskFlags` alanına yazılır.

## Etkileşim tespiti {#interaction-detection}

Bu özellik deneyseldir ve varsayılan olarak kapalıdır. **Block automated clicks and typing** ayarı açıkken program, ziyaretçinin değil bir script'in tetiklediği tıklamaları ve tuş basışlarını sayar; bunlardan herhangi biri üçe ulaşırsa çözüm reddedilir. Program alan değerlerini hiçbir zaman okumaz; parola, tek kullanımlık kod ve ödeme kartı alanlarını da yok sayar.

## Davranış puanlaması {#behavior-scoring}

Davranış puanlaması varsayılan olarak kapalıdır ve anahtar bazında ayarlanır. Program, işaretçinin widget'a nasıl ulaştığını ve tuş basışlarının ritmini kaydeder; hangi tuşlara basıldığını asla kaydetmez. Sunucu bu verileri 0 ile 1 arasında bir puana ve `ok`, `suspicious`, `automated` ya da `agent` kararlarından birine dönüştürür; varsayılan olarak puan 0,75'e ulaştığında isteği `automated` olarak engeller. Dümdüz bir işaretçi yolu, bir script'in tetiklediği basış ya da kusursuz eşit aralıklarla yazma, puanı yükseltir.

[Görünmez](./invisible.md) ve [kayan](./floating.md) modlar `solve()` fonksiyonunu widget'a basılmasını beklemeden çağırır; bu yüzden basış gerektiren anahtarlarda doğrulamadan geçemez.

## Yapay zeka agent'ı tespiti {#ai-agent-detection}

Cap, yapay zeka agent'larını araçlarının sayfada bıraktığı izlerden, tıklama ve yazma kalıplarından, `User-Agent` ve imzalı `Signature-Agent` header'larından adıyla tanır. Tespit edilen bir agent, `riskFlags` alanına `agent:<name>` ekler. Anahtarlar tüm agent'ları ya da yalnızca yüksek güvenle tanınanları engelleyebilir veya doğrulanmış bir [Web Bot Auth](https://datatracker.ietf.org/doc/draft-meunier-web-bot-auth-architecture/) imzası taşıyan agent'ların geçmesine izin verebilir.

## Neleri durduramaz {#what-it-can-t-stop}

Program ziyaretçinin tarayıcısında çalıştığı için savunmalar, onu taklit etmeyi gerçekten çalıştırmaktan daha maliyetli hâle getirmeye dayanır: dondurulmuş yerleşik nesneler, her alanı kapsayan hash'ler, tek bir sınamaya bağlı sonuçlar ve yalnızca başarısızlığa yol açabilen hata işaretleri. Yine de Cap, bir insanın kullandığı gerçek bir tarayıcıyı sıradan bir ziyaretçiden ayırt edemez. Bu yüzden para karşılığı sınama çözen insanları, girdisi sıradan işletim sistemi olayları olarak gelen agent'ları ya da otomasyonu gizlemek için kaynak koddan yeniden derlenmiş tarayıcıları durdurmaz. Bu çözümlerin her birine yine de bedel ödeten şey iş kanıtıdır.

Bu hataların kodları [hata kodları](./error-codes.md) sayfasında listelenir.

## Önceki sürümlerdeki widget'lar {#widgets-from-earlier-releases}

Eski widget'lar yeni bir sunucuyla da sınama çözmeye devam eder; bu çözümler `legacy_widget` risk işaretini taşır. Otomasyonlu etkileşimleri engelleyen, davranış puanlaması yapan ya da agent'ları engelleyen anahtarlarda ise `instr_widget_outdated` hatasıyla reddedilirler. Widget'ı güncellemek sorunu çözer.
