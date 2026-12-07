---
outline: [2, 3]
description: "Kendi sunucunuzda barındırdığınız açık kaynak CAPTCHA Cap'i yaklaşık beş dakikada kurun. Sunucuyu Docker ile ya da kendi backend'inizin içinde çalıştırın, widget'ı ekleyin ve token'ları doğrulayın. Google yok, telemetri yok, görsel bulmaca yok."
---

# Hızlı başlangıç

Cap iki parçadan oluşur. Widget, ziyaretçinin tarayıcısında çalışıp sınamaları çözer ve size bir token verir. Sunucu (capd) ise sınamaları üretir ve bu token'ları doğrular.

## 1. capd'yi kurun {#_1-set-up-capd}

İlk olarak capd'yi kurmanız gerekiyor. Kendi barındırdığınız bu sunucuda pano, analiz, kurallar ve bir API bulunur. Anahtarlar ve ayarlar Valkey'de saklanır. Başlamadan önce iki konuda karar verin:

**1. capd'yi nerede çalıştıracağınız:** Docker ile kendi sunucunuzda çalıştırabilir, [Railway](https://railway.com/deploy/cap-1?referralCode=93HYBZ&utm_medium=integration&utm_source=template&utm_campaign=generic) kullanabilir ya da [Workers](./capd/workers.md) gibi sunucusuz bir platform seçebilirsiniz. Bu rehberde Docker kullanılıyor.

**2. Analiz verilerini nerede saklayacağınız:** DuckDB (hafif, küçük siteler için en uygunu) ya da ClickHouse (daha iyi ölçeklenir) kullanabilirsiniz. İkisi de yerleşik olarak gelir ve kolayca kurulur.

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

Tarayıcınızda `http://localhost:3000` adresini açın ve `.env` dosyasındaki `ADMIN_KEY` değeriyle giriş yapın; pano parolası bu değerdir. Bir site anahtarı oluşturun ve hem site anahtarını hem de gizli anahtarını kopyalayın.

Widget bu sunucuyla ziyaretçilerinizin tarayıcılarından iletişim kurar, bu yüzden canlı ortamda sunucunun herkese açık bir URL'si olmalıdır. [Tunnels](https://developers.cloudflare.com/tunnel/) gibi bir çözüm öneriyoruz, ancak ters proxy'ler dahil diğer durumların çoğunu [capd belgelerinde](./capd/index.md) bulabilirsiniz.

## 2. Widget'ı ekleyin {#_2-add-the-widget}

[Sürümler sayfasından](https://github.com/tiagozip/cap/releases) bir sürüm seçip sabitleyerek script'i yükleyin:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
```

Widget'ı formunuzun içine yerleştirin:

```html
<form action="/submit" method="POST">
  <cap-widget data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

Endpoint `https://<your-instance>/<site-key>/` biçimindedir.

Ziyaretçi sınamayı çözdüğünde widget, forma gizli bir `cap-token` alanı ekler. Widget'ı form dışında kullanıyorsanız bunun yerine `solve` olayını dinleyin:

```js
document.querySelector("cap-widget").addEventListener("solve", (e) => {
  const token = e.detail.token;
});
```

React, Vue, Svelte ve diğer framework'ler için kod parçacıklarını [widget sayfasında](./widget.md) bulabilirsiniz.

## 3. Token'ı doğrulayın {#_3-verify-the-token}

Bir form gönderimine güvenmeden önce, gönderimle gelen token'ı sunucunuzdan `/siteverify` adresine gönderin:

::: code-group

```js [fetch]
const res = await fetch("https://cap.example.com/<site-key>/siteverify", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ secret: "<secret>", response: token }),
});
const { success } = await res.json();
```

```py [python]
import requests

success = requests.post(
    "https://cap.example.com/<site-key>/siteverify",
    json={"secret": "<secret>", "response": token},
).json()["success"]
```

```php [php]
$res = file_get_contents("https://cap.example.com/<site-key>/siteverify", false, stream_context_create([
  "http" => [
    "method" => "POST",
    "header" => "Content-Type: application/json",
    "content" => json_encode(["secret" => "<secret>", "response" => $token]),
  ],
]));
$success = json_decode($res, true)["success"] ?? false;
```

```sh [curl]
curl -X POST "https://cap.example.com/<site-key>/siteverify" \
  -H "Content-Type: application/json" \
  -d '{"secret": "<secret>", "response": "<token>"}'
```

:::

`<secret>` değeri `ADMIN_KEY` değil, site anahtarının gizli anahtarıdır. Kurulumda en sık yapılan hata bu ikisini karıştırmaktır.

Cap'e reCAPTCHA'dan geçiyorsanız, `/siteverify` aynı istek biçimini kabul ettiği için doğrulama kodunuzda yalnızca host adını kendi sunucunuzunkiyle değiştirmeniz yeterlidir.

Geçerli bir token için `{ "success": true }` döner. Her token tek kullanımlıktır, yani aynı token ikinci kez doğrulanamaz. Kurulumun uçtan uca çalıştığını hızlıca görmek için token'ı iki kez göndermeniz yeterli.

## Alternatif: çekirdek kütüphane {#using-the-core-library-instead}

Sınamaları kendi backend'inizin içinde üretip denetlemek isterseniz yalnızca bu işi yapan sade bir npm paketi olan [çekirdek kütüphaneyi](./capjs-core.md) kullanabilirsiniz. Token'ları kendi veritabanınızda saklarsınız; pano, analiz ve hız sınırlamadan da yararlanamazsınız.

## Sonraki adımlar {#next-steps}

- [Widget'ı özelleştirin](./widget.md#attributes): etiketleri, dili ve görünümü
- [capd'yi yapılandırın](./capd/options.md): proxy'ler, widget dosyaları ve API
- [Çekirdek kütüphane referansını](./capjs-core.md) okuyun
- [Cap'in nasıl çalıştığını](./workings.md) okuyun
