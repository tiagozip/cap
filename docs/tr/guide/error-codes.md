---
description: "Cap widget'ının, capjs-core'un ve capd'nin döndürdüğü tüm hata kodları; her birinin ne anlama geldiği ve nereden kaynaklandığıyla birlikte."
---

# Hata kodları

Bu tablo site sahipleri içindir. Widget bu kodları `error` olayının `code` alanına yazar, `validateChallenge` bunları `reason` olarak döndürür, capd ise engellenen ve başarısız olan olaylarda bunları neden olarak gösterir.

| Kod | Kaynak | Anlamı |
| --- | --- | --- |
| `missing_endpoint` | widget | Widget'ta ne `data-cap-api-endpoint` ne de `CAP_CUSTOM_FETCH` tanımlı. |
| `network_error` | widget | Sınama endpoint'i hata döndürdü ya da hiç sınama gelmedi. |
| `challenge_parse_error` | widget | Sınama yanıtı JSON değildi. |
| `challenge_unsupported` | widget | Sınama, bu widget sürümünün çözemediği bir protokol kullanıyor ya da WebAssembly olmayan bir tarayıcıda HashWX kullanıyor. |
| `solve_failed` | widget | Çözücü worker'lar hata verdi, bir istek sunucuya ulaşamadı ya da oluşan hatanın kendine ait bir kodu yoktu. |
| `redeem_failed` | widget | `/redeem` yanıtı JSON değildi. |
| `invalid_solution` | widget, sunucu | Sunucu, çözümü token'a çevirmeyi reddetti. Widget'ta olayın `message` alanı, sunucunun döndürdüğü `error` değeridir. Kod sunucudan geliyorsa iş kanıtı hatalıdır. |
| `invalid_expires` | widget | Token'ın son kullanma zamanı önümüzdeki 24 saat içinde değil; bu da sunucu saatinin yanlış olduğuna işaret eder. |
| `instr_csp_blocked` | widget, sunucu | Sayfanın Content Security Policy'si instrumentation script'ini engelledi. [Content Security Policy](./widget.md#content-security-policy) bölümünde anlatıldığı gibi `CAP_SCRIPT_NONCE` değerini ayarlayın. |
| `instr_natives_tampered` | widget, sunucu | Bir eklenti ya da sayfadaki bir script, instrumentation script'inin dayandığı tarayıcı fonksiyonlarını script çalışmadan önce değiştirdi. |
| `instr_env_failed` | widget, sunucu | Program çalışmadan önce ortam kontrolleri geçilemedi. Script gerçek bir tarayıcı sayfasında çalışmıyor ya da bir şey iframe'i değiştirmiş. |
| `instr_script_failed` | widget, sunucu | Ortam kontrolleri geçildikten sonra program hata fırlattı. |
| `instr_blocked` | widget | Script'in kendi otomasyonlu tarayıcı kontrolleri geçilemedi. Anahtar otomasyonlu tarayıcıları engelliyorsa sunucu `instr_automated_browser`, engellemiyorsa `instr_failed` kaydeder. |
| `instr_timeout` | widget, sunucu | Widget sonucu istedikten sonraki 20 saniye içinde script yanıt vermedi. |
| `invalid_body`, `missing_token`, `missing_solutions`, `invalid_solutions` | sunucu | `/redeem` isteğinin biçimi hatalı. |
| `invalid_token` | sunucu | Sınama token'ı sahte, biçimi hatalı ya da başka bir secret ile imzalanmış. |
| `scope_mismatch` | sunucu | Token başka bir site anahtarına ya da kapsama ait. |
| `expired` | sunucu | Sınamanın süresi, kullanılmadan önce doldu. |
| `already_redeemed` | sunucu | Sınama daha önce kullanılmış. Geçilemeyen bir instrumentation kontrolü de sınamayı tüketir. |
| `nonce_store_error` | sunucu | `consumeNonce` hata fırlattı. |
| `instr_missing` | sunucu | İstekte instrumentation sonucu yok. |
| `instr_corrupted` | sunucu | Sunucu, sınamanın instrumentation verisinin şifresini çözemedi. Bunun nedeni genellikle secret'ın değişmiş olmasıdır. |
| `instr_expired` | sunucu | Instrumentation sonucu, sınamanın süresi dolduktan sonra geldi. |
| `instr_stale` | sunucu | Sonuçta bildirilen geçen süre, sınamanın izin verdiğinden uzun. |
| `instr_oversized` | sunucu | Toplanan veri 65.536 karakteri aşıyor. |
| `id_mismatch` | sunucu | Sonuç başka bir sınamaya ait. |
| `failed_challenge` | sunucu | Sonuçtaki sayılar yanlış. Ya sonuçla oynanmış ya da tarayıcı programı hatalı hesaplamış. |
| `invalid_state`, `missing_output`, `missing_meta`, `invalid_meta` | sunucu | Sonucun ya da mühürlü sınama verisinin biçimi hatalı. |
| `instr_failed` | sunucu | Widget, sunucunun tanımadığı bir hata bildirdi. |
| `instr_automated_browser` | sunucu | [Otomasyonlu tarayıcı kontrolleri](./instrumentation.md#automated-browser-detection) geçilemedi. Hangilerinin geçilemediğini `blockedBy` listeler. |
| `instr_probe_missing` | sunucu | Anahtar otomasyonlu tarayıcıları engelliyor, ancak sonuçta tarayıcıya ait bilgi yok. |
| `instr_automated_interaction` | sunucu | Script'ler üç veya daha fazla tıklama ya da tuş basışı tetikledi. Ayrıntılar için [etkileşim tespiti](./instrumentation.md#interaction-detection) bölümüne bakın. |
| `instr_host_unreachable` | sunucu | Script, iframe'inin çevresindeki sayfayı okuyamadı ve anahtarın politikası bu bilgiye dayanıyor. |
| `instr_isolated` | sunucu | Sayfada [`CAP_ISOLATE`](./widget.md#pages-with-an-html-injection-bug) tanımlı, ancak bu anahtar yalıtılmış bir iframe'in toplayamayacağı etkileşim, davranış ya da agent verisine ihtiyaç duyuyor. Bu anahtar için ilgili engellemeleri kapatın ya da `CAP_ISOLATE` ayarını kaldırın. |
| `instr_wasm_available` | sunucu | Widget [SHA-256 yedeğini](./hashwx.md#browsers-without-webassembly) istedi, ancak tarayıcı kontrolünün iframe'inde WebAssembly derlenebildi. |
| `instr_widget_outdated` | sunucu | [Önceki bir sürümdeki widget](./instrumentation.md#widgets-from-earlier-releases) bu anahtarın gereksinimlerini karşılayamıyor. Widget'ı güncelleyin. |
| `behavior_missing` | sunucu | Davranış puanlaması açık, ancak sonuçta davranış izi yok. |
| `behavior_automated` | sunucu | [Davranış puanı](./instrumentation.md#behavior-scoring) eşiğe ulaştı. |
| `behavior_no_interaction` | sunucu | Widget'a hiç basılmadı, oysa anahtar bir etkileşim gerektiriyor. |
| `behavior_agent` | sunucu | Bir [yapay zeka agent'ı](./instrumentation.md#ai-agent-detection) tespit edildi ve anahtar bu agent'ı engelliyor. |
| `rate_limited` | capd | İstemci, anahtarın hız sınırını aştı. |
| `non_browser_ua`, `missing_header` | capd | Sınama isteği, anahtarın istek filtresine takıldı. |
| `rule:<id>` | capd | Anahtardaki bir kural isteği engelledi. |
| `signal:<flag>` | capd | Anahtar, bu risk işaretinde isteği engelleyecek şekilde ayarlanmış. |

capd'nin `/redeem` yanıtı, kendi `reason` alanında bu kodlardan bazılarını farklı adlarla döndürür: `instr_automated_browser` yerine `automated_browser_detected`, `instr_automated_interaction` yerine `automated_interaction_detected`, `instr_corrupted` yerine `corrupted_instrumentation_data`, `instr_missing` yerine `missing_instrumentation_response` ve `instr_expired` yerine `expired` kullanılır. `instr_timeout` ise `429` durum koduyla birlikte `timeout` olarak gönderilir.
