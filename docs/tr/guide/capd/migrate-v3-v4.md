---
search: false
head:
  - - meta
    - name: robots
      content: noindex, follow
description: "Kendi barındırdığınız bir Cap sunucusunu v3'ten (standalone) v4'e (capd) yükseltme: kendiliğinden taşınanlar ve elle yapmanız gereken gizli anahtar ve compose değişiklikleri."
---

# v3'ten v4'e geçiş

**Neler değişiyor:** v4, sunucunun adını `standalone` yerine `capd` yapar, analiz verilerini DuckDB'ye ya da ClickHouse'a taşır ve kayıtlı bütün token'ları SHA-256 ile yeniden hash'ler. Olayların kaydedilme biçimi değiştiği için bu süreçte bazı analiz verilerini kaybedebilirsiniz.

**Neler değişmiyor:** Docker imajı, site anahtarlarınız ve ayarlarınız. Geçişin büyük kısmı ilk açılışta kendiliğinden gerçekleşir. Bu sayfada yalnızca sizin yapmanız gereken birkaç adım var.

***

1. **Valkey'i yedekleyin.** Site anahtarları, gizli anahtarlar, ayarlar ve oturumların hepsi orada durur; bu anlık görüntü aynı zamanda v3'e geri dönüş yolunuzdur.

   ```bash
   docker compose exec valkey valkey-cli SAVE
   docker compose cp valkey:/data/dump.rdb ./valkey-backup-v3.rdb
   ```

2. **Cap'e bir veri volume'u ekleyin.** Compose dosyanız `/usr/src/app/data` yolunu zaten bağlıyorsa bu adımı atlayın. Volume olmazsa container her yeniden oluşturulduğunda olay veritabanı kaybolur.

   ```yaml
   services:
     cap:
       volumes:
         - cap-data:/usr/src/app/data

   volumes:
     cap-data:
   ```

3. **İmajı v4'e geçirin.** Etiketi compose dosyasında ya da `.env` içindeki `CAP_IMAGE` değişkeninde `tiago2/cap:4` olarak ayarlayın, ardından imajı çekip container'ları yeniden oluşturun. `:3` etiketini kullanan bir compose dosyası siz değiştirene kadar v3'te kalır; `:latest` kullanan ise imajı bir sonraki çektiğinizde v4'e geçer.

   ```bash
   docker compose pull && docker compose up -d
   ```

4. `ADMIN_KEY` ile **yeniden giriş yapın**. Tüm v3 pano oturumları sonlandırılır.

5. **Her site anahtarının gizli anahtarını sıfırlayın.** Siz sıfırlayana kadar `/siteverify` o anahtar için 403 döndürür. Anahtarın **Settings > Danger zone** bölümünü açın, gizli anahtarı sıfırlayın ve yenisini backend'inize girin. Anahtar listesi bu adımı bekleyen her anahtarı "Reset secret" etiketiyle işaretler; Cap de açılışta bu anahtarların kimliklerini log'a yazar.

6. **API anahtarlarınızı yenileyin.** v3 API anahtarları 401 döndürür. **API and MCP** altında yenilerini oluşturun ve eskilerini silin.

Hepsi bu kadar. ClickHouse kurmadığınız sürece analiz verileri container içindeki DuckDB'ye yazılır; ClickHouse kurulumu [Analiz verilerinin depolanması](./index.md#analytics-storage) bölümünde anlatılıyor. Bunun yerine v3'teki basit sayaçları Valkey'de tutmak ya da analizi kapatmak isterseniz [yalnızca toplamlar ya da analizi kapatma](./index.md#analytics-off) bölümünde gösterildiği gibi `ANALYTICS=redis` ya da `ANALYTICS=off` ayarlayın.

## Neler aktarılır {#what-carries-over}

Site anahtarları, ayarlar ve hız sınırları olduğu gibi çalışmaya devam eder. v3'teki saatlik çözüm, başarısız deneme ve hız sınırı sayıları ilk açılışta yeni olay deposuna kopyalanır; böylece zamana göre çizilen grafik geçmişini kaybetmez. Olay günlüğü ile ülkeye, ağa ve platforma göre dökümler ise boş başlar, çünkü v3 bunları istek bazında hiç saklamamıştı.

## Geri dönüş {#rolling-back}

Valkey anlık görüntüsünü geri yükleyin ve `tiago2/cap:3` imajını çalıştırın. Daha önce v4'te sıfırladığınız gizli anahtarları v3 okuyamaz; bu yüzden o anahtarları v3'te yeniden sıfırlayın. Dokunmadığınız gizli anahtarlar çalışmaya devam eder.
