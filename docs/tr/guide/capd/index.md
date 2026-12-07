---
description: "capd, açık kaynak CAPTCHA backend'ini kendi sunucunuzda barındırmanın en kolay yolu: pano, birden fazla site anahtarı ve reCAPTCHA uyumlu bir API sunan tek bir Docker container'ı."
---

# capd

capd, Docker imajı olarak paketlenmiş Cap sunucusudur. Widget'a sınamaları sunar, backend'iniz için token'ları doğrular; site anahtarları, canlı olaylar, kurallar, listeler ve ayarlar için de bir panosu vardır. Bun üzerinde çalışır ve boştayken yaklaşık 30 MB bellek kullanır. Verilerini Valkey'de, analiz olaylarını ise DuckDB'de ya da ClickHouse'ta tutar. Yalnızca toplam sayılara ihtiyacınız varsa ya da hiç analiz istemiyorsanız Valkey tek başına yeterlidir.

<DashboardDemo compact />

Pano dahil her şeyi sunucu gerektirmeden Cloudflare üzerinde çalıştırmak için [Cloudflare Workers](./workers.md) sayfasına bakın. Sınamaları yalnızca mevcut bir servisin içinde kullanmak istiyorsanız [çekirdek kütüphane](../capjs-core.md) bunu pano olmadan sağlar.

## Çalıştırma {#running-it}

[Hızlı başlangıç](../index.md#_1-set-up-capd) adımlarında bir compose dosyası indirip Cap'i başlatırsınız. Cap her kurulumda site anahtarları, ayarlar ve oturumlar için Valkey'e ihtiyaç duyar; analiz olaylarını ise DuckDB'de ya da ClickHouse'ta tutar.

Ayarlamanız zorunlu olan tek değer `ADMIN_KEY`. Bu, pano parolasıdır; tanımlı değilse ya da 12 karakterden kısaysa sunucu başlamaz. Geri kalan her şey [Yapılandırma](./options.md) sayfasında.

Güncellemek için yeni imajı çekin ve container'ları yeniden oluşturun:

```bash
docker compose pull && docker compose up -d
```

## Analiz verilerinin depolanması {#analytics-storage}

DuckDB, Cap container'ının içindeki bir dosyadır; bu yüzden ek bir container gerektirmez. ClickHouse ise Cap'in yanında kendi container'ında çalışır ve birden fazla Cap container'ının aynı olay geçmişini paylaşmasını sağlar.

::: code-group

```bash [DuckDB]
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.duckdb.yml
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .env
docker compose up -d
```

```bash [ClickHouse]
curl -fsSLo docker-compose.yml https://raw.githubusercontent.com/tiagozip/cap/main/capd/docker-compose.yml
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .env
docker compose up -d
```

:::

DuckDB compose dosyası Cap'i ve Valkey'i çalıştırır; Cap olayları `cap-data` volume'undaki `/usr/src/app/data/events.duckdb` dosyasına yazar. DuckDB en fazla 256 MB bellek ve 2 iş parçacığı kullanır; bu sınırları `DUCKDB_MEMORY_LIMIT` ve `DUCKDB_THREADS` ile değiştirebilirsiniz. ClickHouse compose dosyası ise Cap'i, Valkey'i ve ClickHouse'u çalıştırır. ClickHouse, `cap` kullanıcısının parolası olarak `ADMIN_KEY` değerini kullanır ve dışarıya hiçbir port açmaz; bu yüzden ayarlamanız gereken başka bir şey yoktur. Dosyayla gelen yapılandırma, ClickHouse'un kendi sistem log tablolarını kapatır ve bellek kullanımını 1 GB ile sınırlar.

| | DuckDB | ClickHouse | `ANALYTICS=redis` |
| --- | --- | --- | --- |
| Ek container | Hayır | Evet | Hayır |
| Deponun bellek kullanımı | Pano sorgu yaparken en fazla 256 MB | Boştayken yaklaşık 150 MB | Valkey'de birkaç anahtar |
| Birden fazla Cap container'ı | Her biri kendi geçmişini tutar | Tek bir olay geçmişini paylaşır | Aynı toplamları paylaşır |
| Olay listesi, konumlar ve içgörüler | Evet | Evet | Hayır |

Parolanızda boşluk, `#` ya da `$` varsa parolayı `.env` dosyasında tek tırnak içine alın.

### Kendi ClickHouse sunucunuz {#your-own-clickhouse}

DuckDB compose dosyasını kullanın ve `.env` dosyasına `CLICKHOUSE_URL` ekleyin:

```dotenv
CLICKHOUSE_URL=http://cap:password@clickhouse.internal:8123/cap
```

Cap, veritabanını ve tabloları ilk açılışta kendisi oluşturur. Kullanıcıya bu veritabanında tüm yetkileri, `system.parts` üzerinde de `SELECT` yetkisini verin. Cap açılırken ClickHouse'a ulaşamazsa yeniden başlatılana kadar olayları DuckDB'de saklar ve hatayı **Instance settings > Data and storage** altında gösterir.

### Cap olayları ne kadar süre saklar {#retention}

**Instance settings > Data and storage** altında bir sınır seçmediğiniz sürece Cap olayları süresiz saklar. 60 gün geçtikten sonra kayıtlı IP adreslerini kısaltır: IPv4 adreslerini /24, IPv6 adreslerini /48 önekine indirir. Böylece eski olaylarda ülke ve ağ bilgisi görünmeye devam eder ama kayıtlar artık tek bir ziyaretçiyi işaret etmez. Bu süreyi aynı sayfadan değiştirebilir ya da kısaltmayı tamamen kapatabilirsiniz. **Visitor IP addresses** ayarı **Shortened** ya da **Don't keep** olarak seçiliyse Cap tam adresleri baştan hiç kaydetmez.

### Yalnızca toplamlar ya da analizi kapatma {#analytics-off}

Yalnızca günlük çözüm ve başarısız deneme sayılarını görmek istiyorsanız ya da ClickHouse kullanmadan bir yük dengeleyicinin arkasında birden fazla Cap container'ı çalıştırıyorsanız `.env` dosyasında `ANALYTICS` değerini ayarlayın ve DuckDB compose dosyasını kullanın:

```dotenv
ANALYTICS=redis
```

`redis` modunda Cap, her site anahtarı için sınamaları, çözümleri, başarısız denemeleri, engellemeleri ve hız sınırı aşımlarını saatlik olarak Valkey'de sayar. Bütün Cap container'ları aynı sayaçları artırdığı için Overview sekmesi hepsini kapsar. Bu modda Cap tek tek olayları saklamaz; bu yüzden Events sayfası, konumlar, ağlar, risk işaretleri ve içgörüler boş kalır, grafikteki en kısa zaman adımı da bir saattir. **Instance settings > Data and storage** altında bir saklama süresi seçerseniz Cap bundan eski sayaçları siler. v3'ten kalan sayılar grafikte görünmeye devam eder.

`ANALYTICS=off` hiçbir analiz verisi saklamaz. İki modda da Cap DuckDB'yi hiç açmaz. Doğrulama, kurallar ve webhook'lar ise eskisi gibi çalışır, çünkü hiçbiri kayıtlı olayları okumaz.

### v3'ten yükseltme {#upgrading-from-v3}

v4 kayıtlı token'ları yeniden hash'lediği için v3'teki site anahtarlarınızın, API anahtarlarınızın ve pano oturumlarınızın ilk açılışta sıfırlanması gerekir. Analiz özelliği gelmeden önceki bir compose dosyasına da `/usr/src/app/data` için bir `cap-data` volume'u eklemeniz gerekir. [v3'ten v4'e geçiş](./migrate-v3-v4.md) sayfası bütün adımları tek tek anlatır.

## Yayına alma {#putting-it-online}

Widget, Cap'e ziyaretçilerinizin tarayıcısından istek gönderir; bu yüzden sunucunun herkese açık bir HTTPS URL'si olmalıdır. Sunucuyu her zaman kullandığınız ters proxy'nin arkasına koyun ve 3000 portunu internete kapalı tutun.

Cap, sınamalara istemci IP'si başına hız sınırı uygular; bu da ancak gerçek IP'yi görebildiğinde işe yarar. Yayına almadan önce [proxy arkasında istemci IP'leri](./options.md#client-ips-behind-a-proxy) bölümünü okuyun, yoksa bütün ziyaretçiler aynı hız sınırı kotasını paylaşır.

Events sayfasındaki canlı mod, `/server/live` adresindeki bir WebSocket bağlantısını kullanır. Çoğu proxy bu bağlantıyı olduğu gibi geçirir. Ters proxy olarak nginx kullanıyorsanız Cap'e ait location bloğuna `proxy_http_version 1.1` satırını ve `Upgrade` ile `Connection` header'larını ekleyin. Bu satırlar olmazsa pano, canlı bağlantı yerine yeni olayları 4 saniyede bir kontrol eder.

## Site anahtarları {#site-keys}

Her site anahtarının kendi gizli anahtarı, istatistikleri ve ayarları vardır: sınama protokolü ve zorluğu, [instrumentation](../instrumentation.md), hız sınırları ve engelleme kuralları. Yeni anahtarlar [HashWX](../hashwx.md) kullanır ve instrumentation açık gelir.

Gizli anahtarı sonradan yeniden görüntüleyebilir ya da kopyalayabilirsiniz. Anahtarın **Settings** sayfasındaki **Add Cap to your site** bölümünde, iki anahtarı da içeren bir `.env` kod parçacığının yanında durur. Sıfırlama seçeneği **Danger zone** altındadır. Cap gizli anahtarı `ADMIN_KEY` değerinden türetilen bir anahtarla şifreleyerek saklar; bu yüzden Valkey verilerinin bir kopyası tek başına gizli anahtarı ele vermez. `ADMIN_KEY` değerini değiştirirseniz kayıtlı gizli anahtarlar okunamaz hale gelir. Bu durumda gizli anahtarı sıfırlayın; yenisini yine görüntüleyebilirsiniz.

## Uyarlanabilir zorluk {#adaptive-difficulty}

Eylemi **Harder puzzle** olan bir kural, eşleştiği isteklerde anahtarın zorluğunu 1,5 ile 10 kat arasında bir çarpanla artırır; çarpan seçmezseniz 2 kat uygulanır. HashWX anahtarlarında zorluğu yükseltir, SHA-256 anahtarlarında ise sınama sayısını 500'e kadar artırır. Kurallar, bir IP'den ya da ziyaretçiden dakikada gelen sınama sayısına, ülkeye, ağa, user agent'a, header'lara ve ortak listelere göre eşleşebilir. Böylece kısa aralıklarla tekrar tekrar gelen ziyaretçiler ya da güvenmediğiniz ağlar daha yüksek bir bedel öderken geri kalan herkes her zamanki bulmacayı çözer.

**Harder puzzles for fast repeat visitors** şablonu, dakikada 20'den fazla sınama isteyen IP'lere 4 kat zorlaştırılmış bir bulmaca verir. Events sayfası bu istekleri **Puzzle ×4** olarak gösterir.

## Endpoint'ler {#endpoints}

Site anahtarının `abc123`, sunucunun `cap.example.com` olduğunu varsayalım:

| URL | Kim çağırır |
| --- | --- |
| `https://cap.example.com/abc123/` | Widget, `data-cap-api-endpoint` değeri olarak |
| `https://cap.example.com/abc123/siteverify` | Backend'iniz, gizli anahtar ve token ile |
| `https://cap.example.com/` | Siz, pano için |

`/siteverify`, reCAPTCHA'nınki gibi `secret` ve `response` alanlarını içeren bir JSON alır ve geçerli bir token için `{ "success": true }` döndürür. Token doğrulanamazsa `success: false` ile birlikte bir `error` mesajı ve 4xx durum kodu döner. Her token yalnızca bir kez kullanılabilir.

Panonun, anahtarları script'lerle yönetmenizi sağlayan bir [REST API'si](./options.md#api) de vardır.
