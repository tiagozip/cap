---
outline: [2, 3]
description: "HashWX, Cap'in GPU'ya dayanıklı iş kanıtıdır. Her sınama yeni bir hash fonksiyonu üretir; bu sayede GPU'nun CPU'ya üstünlüğü 150 kat yerine yaklaşık 2 kata iner."
---

# HashWX

[HashWX](https://github.com/tevador/hashwx) (tasarım: [tevador](https://github.com/tevador/hashwx)), Cap'in varsayılan iş kanıtıdır. GPU'ya dayanıklıdır: SHA-256 sabit tek bir hash fonksiyonu kullanırken HashWX her nonce bloğu için yenisini üretir. Bu fonksiyonlar, GPU'ların verimsiz çalıştırdığı tamsayı işlemlerinden ve dallanmalardan oluşur.

## Neden SHA-256 değil {#why-not-sha-256}

Bot korumasında önemli olan, tek bir sınamanın ne kadar sürdüğü değil, saldırganın saatte kaç sınama çözebildiğidir. GPU, SHA-256 gibi sabit bir fonksiyonu binlerce paralel şeritte aynı anda çalıştırır; HashWX ise tek bir şeritte çalışacak şekilde tasarlanmıştır. Tüketici sınıfı bir GPU'da ölçülen değerler:

| Algoritma | CPU, Ryzen 3700X, 16 iş parçacığı | GPU, RTX 5060 Ti | GPU üstünlüğü |
| --------- | --------------------------------: | ---------------: | ------------: |
| SHA-256   |                           41 MH/s |        6150 MH/s |      ~150 kat |
| HashWX    |                          2,8 MH/s |         5,8 MH/s |        ~2 kat |

## Maliyet {#cost}

Aşağıdaki değerler, sınama başına harcanan sunucu süresini gösterir. Ölçüm tek bir Apple M3 çekirdeğinde yapıldı; 200 üretim ve 40 doğrulamanın medyanı alındı:

| Protokol                            | Üretim | Doğrulama | Toplam |
| ----------------------------------- | -----: | --------: | -----: |
| HashWX, 1 sınama                    |  14 µs |     40 µs |  54 µs |
| HashWX, 4 alt sınama (varsayılan)   |  20 µs |    129 µs | 149 µs |
| SHA-256, zorluğu 4 olan 50 sınama   |   4 µs |     83 µs |  87 µs |

Zorluk bu sayıları değiştirmez; çözümü bulmak ne kadar sürmüş olursa olsun doğrulama, alt sınama başına tek bir hash hesaplamaktan ibarettir.

İstemci tarafında tek bir sınamanın çözüm süresi rastgeledir: Aynı zorluk bir ziyaretçide 30 ms, bir sonrakinde 3 saniye sürebilir. Cap varsayılan olarak zorluğu dört alt sınamaya bölerek bu dalgalanmayı dengeler. Aşağıdaki ölçümler 8 çekirdekli bir M3'te, Chrome'da widget üzerinden ve her biri için 72 çözümle yapıldı; iki zorluk değeri yaklaşık aynı medyanı verecek şekilde ayarlandı:

|                      | 1 sınama, d = 1.330.000 | 4 alt sınama, d = 1.000.000 |
| -------------------- | ----------------------: | --------------------------: |
| Medyan               |                  536 ms |                      490 ms |
| p90                  |                 1447 ms |                      778 ms |
| 72 çözümün en yavaşı |                 2378 ms |                     1490 ms |

Sağdaki sütun varsayılan ayardır. Bir capd anahtarına karşı yapılan ölçümde medyan 578 ms, p90 ise 0,9 saniye çıktı. Zorluğu bölmek saldırganın ödediği bedeli değiştirmez, çünkü beklenen iş her iki durumda da `d` hash'tir.

### Tarayıcılar {#browsers}

WebAssembly derlemesi, yerel kod hızının yaklaşık %60'ında çalışır. Aynı M3'te ölçülen değerler:

| Tarayıcı    | 1 worker | 8 worker  | Yorumlayıcı yedeği |
| ----------- | -------: | --------: | -----------------: |
| Chrome 153  | 440 KH/s | 2050 KH/s |            94 KH/s |
| Firefox 156 | 420 KH/s | 1850 KH/s |           105 KH/s |
| Safari 27.2 | 410 KH/s | 1480 KH/s |           105 KH/s |

Safari tüm çekirdeklerde Chrome hızının yaklaşık %70'ine ulaşır, bu yüzden zorluğu Safari'ye göre ayarlayın. Varsayılan zorlukta bu, Chrome'da yaklaşık 0,5 saniye, Safari'de 0,7 saniye demektir.

Bunu kendiniz ölçecekseniz release derlemelerini kullanın ve sekmeyi ön planda tutun. Playwright'ın Firefox'u tüm WebAssembly kodunu gerçek Firefox'tan üç ila altı kat yavaş çalıştırır; arka plandaki bir sekme de verimlilik çekirdeklerine düşebilir.

### Telefonlar {#phones}

Aşağıda, BrowserStack üzerinden gerçek telefonlarda varsayılan zorlukla yapılan ölçümler var. Her cihazda 15 çözüm yapıldı ve her çözüm yeni yüklenmiş bir sayfadan başladı:

| Cihaz          | İşletim sistemi | Tüm çekirdekler | Medyan | En yavaş |
| -------------- | --------------- | --------------: | -----: | -------: |
| Galaxy S24     | Android 14      |       1238 KH/s |  1,1 s |    1,8 s |
| Pixel 9        | Android 15      |        837 KH/s |  1,4 s |    2,0 s |
| Pixel 6        | Android 12      |        746 KH/s |  1,9 s |    2,4 s |
| iPhone 15      | iOS 17          |       ölçülmedi |  1,9 s |    4,3 s |
| iPhone 12      | iOS 17          |        620 KH/s |  2,0 s |    3,3 s |
| iPhone 13      | iOS 15          |        678 KH/s |  2,2 s |    4,1 s |
| iPhone SE 2022 | iOS 15          |        588 KH/s |  2,4 s |    4,0 s |
| Redmi Note 11  | Android 11      |        456 KH/s |  2,4 s |    4,8 s |

Her çözüm, test sunucusuna her biri 80 ila 190 ms süren iki gidiş-dönüş içerir. Önceden bir dakika boyunca HashWX çalıştırmış bir sayfa ise %24 ila %29 daha hızlı çözdü; dolayısıyla önce ısınma turu atan performans testleri, ziyaretçilerin gerçekte yaşadığından daha iyi sonuç gösterir.

Trafiğinizin çoğu mobilden geliyorsa zorluğu düşürün. Çözüm süresi zorlukla orantılı değişir; zorluğu 500.000 yapmak bu sayıların çözümle ilgili kısmını kabaca yarıya indirir.

HashWX, WebAssembly gerektirir; iPhone'larda ayrıca iOS 15 veya üstü gerekir.

## WebAssembly kullanamayan tarayıcılar {#browsers-without-webassembly}

Kilitlenme Modu açık olan Safari'de WebAssembly yoktur; CSP'sinde `'wasm-unsafe-eval'` bulunmayan bir sayfa da WebAssembly derleyemez. Bu tarayıcılar için JavaScript yedeği olan SHA-256'yı kullanın ya da capd anahtarının gelişmiş ayarlarında "Allow SHA-256 when WebAssembly is off" seçeneğini açın.

Bu ayar açıkken WebAssembly derleyemeyen bir widget SHA-256 sınaması ister ve anahtarın SHA-256 zorluğu ile bulmaca sayısına göre oluşturulmuş bir sınama alır. Diğer bütün tarayıcılar yine HashWX alır. Relaxed hazır ayarı bu seçeneği açar; diğer her yerde kapalıdır, çünkü bu isteği her istemci yapabilir. Yani bir bot da SHA-256'yı seçebilir ve GPU'lar SHA-256'yı HashWX'ten daha hızlı çözer. Instrumentation açıkken tarayıcı kontrolü, WebAssembly'nin kendi iframe'inde derlenip derlenmediğini test eder. Derlenirse çözüm `instr_wasm_available` hatasıyla reddedilir; derlenmezse çözüme `wasm_fallback` risk işareti eklenir. Bu işareti de diğer işaretler gibi engelleyebilir ya da raporlayabilirsiniz. Böylece normal bir tarayıcıdan SHA-256 isteyen bir script yakalanır. Ancak WebAssembly kapatılarak başlatılmış bir tarayıcı yakalanmaz; SHA-256 kısmı da her yerde çözülebilir.

## Sınırlar {#limits}

- Özel donanım yine de CPU'yu geride bırakır. HashWX için üretilecek bir FPGA ya da ASIC'in tasarımı milyonlara mal olur ve bu, CAPTCHA çözmek için hiç mantıklı değildir. Ama bu kriptografik değil, ekonomik bir argümandır.

- Botnet'ler teoride HashWX'i daha hızlı çözebilir, ancak çoğu botnet, eski kameralar gibi HashWX'i makul bir hızda çözemeyen son derece zayıf donanımlardan oluşur. Kaldı ki bu iş için botnet kullanmak da abartı olur.

- HashWX yine de bir sunucuda çözülebilir. Gerçek bir tarayıcıyı da zorunlu kılmak için HashWX'i [instrumentation](./instrumentation.md) ile birlikte kullanın.
