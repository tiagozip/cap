---
description: "Cloudflare Workers ve D1 üzerinde capd çalıştırın: aynı kod, pano, site anahtarları ve siteverify API'si; ayakta tutmanız gereken bir sunucu ya da container yok."
---

# Cloudflare Workers

Workers desteği **deneysel** aşamadadır. Bir hata bulursanız lütfen [bildirin](https://github.com/tiagozip/cap/issues).

## Kurulum {#deploying}

Gerekenler: Node 22 ya da üstü, panoyu derlemek için [Bun](https://bun.sh) ve bir Cloudflare hesabı.

```bash
git clone https://github.com/tiagozip/cap.git
cd cap/workers && npm install
npm run deploy
npx wrangler secret put ADMIN_KEY
```

`npm run deploy` capd'nin paketlerini kurar, panoyu derler, Worker'ı yayına alır, ardından D1 veritabanı geçişlerini uygular. Geçişler en sona kalır, çünkü veritabanını ilk seferde `wrangler deploy` oluşturur. `ADMIN_KEY` pano parolasıdır; `openssl rand -hex 24` ile bir parola üretebilirsiniz.

Wrangler'ın yazdırdığı `workers.dev` URL'sini açın ve giriş yapın. Panoyu kendi alan adınızda sunmak için Worker'a bir [özel alan adı](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) ekleyin.

Güncellemek için depodaki son değişiklikleri çekin ve `secret put` dışındaki komutları yeniden çalıştırın.

## Docker imajından farkları {#how-it-differs-from-the-docker-image}

- **Ayarların her yerde geçerli olması birkaç saniye sürer.** Her isolate ayarları 10 saniyede bir yeniden yükler; anahtar yapılandırmasını ve listeleri 5 saniye, siteverify CORS origin'lerini 60 saniye önbellekte tutar.
- **Sınamayı token'a çevirme adımı daha yavaştır.** Her D1 yazma işlemi veritabanının birincil bölgesine gider ve bu adım art arda birkaç yazma yapar; bu yüzden birincil bölgeden uzaktaki ziyaretçiler daha uzun bekler.
- **IP veritabanı ayarları kapalıdır**, çünkü Cloudflare her ziyaretçinin ülkesini ve ASN'sini Worker'a zaten iletir.
- **4 ile 10 arasındaki karartma düzeylerinde kod küçültme adımı atlanır**, çünkü esbuild bir Worker içinde çalışamaz. Widget sınamayı yine aynı şekilde çözer.
- **Webhook'lar 1 ve 5 saniye sonra yeniden denenir.** 30 saniye sonraki üçüncü deneme, Cloudflare'in yanıt gönderildikten sonra Worker'a tanıdığı sürenin dışına taştığı için genellikle gerçekleşmez.
- **Events sayfasındaki canlı mod, yeni olayları 4 saniyede bir kontrol eder.** Docker imajı olayları WebSocket üzerinden anında iletir; bir Worker ise Durable Object olmadan bunları birden çok istemciye dağıtamaz.
- **`/swagger` adresinde API belgeleri yoktur.** Docker imajındaki belgeler aynı API'yi anlatır.
- **Docker imajındaki verileri buraya taşımanın bir yolu yoktur.** Site anahtarları, ayarlar ve olaylar boş başlar.

D1, bir veritabanının sorgularını tek tek çalıştırır; bu yüzden yoğun bir site, Worker'ın sınırına varmadan çok önce veritabanının sınırına dayanır. Bütün site anahtarlarında toplam saniyede yaklaşık 50 çözümü aşıyorsanız Docker imajını kullanın.

## Yerelde çalıştırma {#running-it-locally}

```bash
cd workers && npm install
echo "ADMIN_KEY=$(openssl rand -hex 24)" > .dev.vars
npm run dev
```

`npm run dev` panoyu derler, geçişleri yerel bir veritabanına uygular ve `wrangler dev` komutunu başlatır.
