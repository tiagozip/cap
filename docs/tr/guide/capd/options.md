---
description: "Kendi sunucunuzda barındırdığınız açık kaynak CAPTCHA capd'yi yapılandırma: ortam değişkenleri, proxy arkasında istemci IP'leri, widget dosyaları, sağlık kontrolleri ve API."
---

# Yapılandırma

Ayarların çoğu panodadır: tüm sunucuyu ilgilendirenler **Instance settings** altında, site anahtarlarına özel olanlar ise her anahtarın **Settings** sayfasında.

## Ortam değişkenleri {#environment-variables}

| Değişken | Ne işe yarar |
| --- | --- |
| `ADMIN_KEY` | Pano parolası, en az 12 karakter. Zorunludur. |
| `VALKEY_URL` | Valkey bağlantı dizesi, varsayılan değeri `redis://localhost:6379`. Redis de kullanılabilir. |
| `VALKEY_TLS_CA` | Valkey'e TLS üzerinden bağlanırken güvenilecek, PEM biçimindeki CA sertifikasının yolu; kendinden imzalı sertifika kullanan sunucular içindir. `rediss://` ile başlayan bir URL kullanın. Sunucu istemci sertifikası isterse bunu `VALKEY_TLS_CERT` ve `VALKEY_TLS_KEY` ile verebilirsiniz. |
| `CLICKHOUSE_URL` | Olayları DuckDB yerine ClickHouse'ta saklar, örneğin `http://cap:password@clickhouse:8123/cap`. Parolayı URL kodlaması yapmadan yazın. |
| `ANALYTICS` | Cap'in analiz verilerini nerede tutacağı: `duckdb`, `clickhouse`, `redis` ya da `off`. `redis` saatlik toplamları Valkey'de tutar, `off` hiçbir şey saklamaz; ayrıntılar için [yalnızca toplamlar ya da analizi kapatma](./index.md#analytics-off) bölümüne bakın. Ayarlanmazsa Cap, `CLICKHOUSE_URL` tanımlıysa ClickHouse'u, değilse DuckDB'yi kullanır. |
| `WEBHOOK_ALLOW_PRIVATE` | Webhook'ların özel ağ ve loopback adreslerine, örneğin yerel ağınızdaki bir n8n'e istek gönderebilmesi için `true` yapın. |
| `DUCKDB_MEMORY_LIMIT`, `DUCKDB_THREADS` | DuckDB sınırları; varsayılan değerler `256MB` ve `2`. |
| `CAP_UPDATE_CHECK` | [Güncelleme denetimini](./update-checks.md) kapatmak için `0` yapın. |
| `CAP_SETTINGS_FILE` | Cap'in her açılışta uyguladığı ayar dosyasının yolu; ayrıntılar için [ayar dosyası](#settings-file) bölümüne bakın. |

## Ayar dosyası {#settings-file}

Bir sunucuyu panoda tek tek ayar yapmadan kurmak için, daha önce kurduğunuz bir sunucuda **Instance settings > Backup > Settings file** üzerinden bir ayar dosyası dışa aktarın. Bu dosyayı container'a bağlayın ve `CAP_SETTINGS_FILE` değişkenini dosyanın yoluna ayarlayın. Cap dosyayı her açılışta, daha hiçbir isteği karşılamadan uygular.

```json
{
  "cap": "settings",
  "version": 1,
  "settings": {
    "ratelimit": { "max": 30, "duration": 5000 },
    "cors": { "origins": ["https://example.com"] },
    "headers": { "ipHeader": "CF-Connecting-IP" },
    "analytics": { "retentionDays": 365, "anonymizeDays": 30 }
  }
}
```

Dosya `ratelimit`, `cors`, `filtering`, `headers`, `analytics`, `assets` ve `updateCheck` bölümlerini içerebilir; alanlar ve sınırlar, karşılık gelen `/server/settings/...` API route'larındakilerle aynıdır. Dosyaya koymadığınız bölüm ya da alanlarda Cap sunucudaki mevcut değeri korur. Yeniden başlatmada dosya önceliklidir: dosyada yer alan bir ayarı panodan değiştirirseniz Cap bir sonraki açılışta bu ayarı dosyadaki değere geri döndürür.

Dosyada bir yazım hatası ya da izin verilen aralığın dışında bir değer varsa Cap hangi alanın hatalı olduğunu log'a yazar ve başlamaz. Site anahtarları, API anahtarları, kurallar ve listeler bu dosyaya dahil değildir; bunları panodan ya da API üzerinden oluşturun.

## Proxy arkasında istemci IP'leri {#client-ips-behind-a-proxy}

Cap, sınamalara istemci IP'si başına hız sınırı uygular; varsayılan sınır 5 saniyede 30 istektir. **Instance settings > Visitor location > Your proxy or CDN** altında proxy'nizi seçmediğiniz sürece soket adresini kullanır ve yönlendirme header'larını yok sayar. Cloudflare arkasındaysanız Cloudflare'i seçin. `X-Forwarded-For` header'ında Cap son girdiyi okur; bu girdiyi proxy'niz ekler.

Ters proxy'niz nginx ise adresi şu şekilde iletin:

```nginx
location / {
    proxy_pass http://localhost:3000;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

Proxy ayarı yapılmazsa bütün ziyaretçiler proxy'nin hız sınırı kotasını paylaşır. Bir header ayarladıktan sonra 3000 portunu doğrudan dışarıya açmayın; aksi halde istemciler istedikleri IP'yi gönderebilir.

## Proxy üzerinden giriş {#proxy-sign-in}

Pano Authentik, Authelia, oauth2-proxy ya da başka bir giriş proxy'sinin arkasındaysa Cap, proxy'nin içeri aldığı herkesi doğrudan panoya alabilir; böylece kimsenin `ADMIN_KEY` ile ikinci kez giriş yapması gerekmez. **Instance settings > Proxy sign-in** altında bir secret oluşturun, ardından proxy'nizin kimliğini doğruladığı isteklere bu değeri `X-Cap-Proxy-Secret` header'ı olarak eklemesini sağlayın. Caddy'de bu, forward auth yapılandırmanızın arkasındaki `reverse_proxy` bloğuna eklenecek tek bir satırdır:

```txt
reverse_proxy localhost:3000 {
    header_up X-Cap-Proxy-Secret {env.CAP_PROXY_SECRET}
}
```

Aynı işi nginx'te korunan location bloğundaki `proxy_set_header X-Cap-Proxy-Secret $cap_proxy_secret;` satırı yapar. Widget route'ları, yani `/assets/*`, `/<siteKey>/challenge`, `/<siteKey>/redeem`, `/<siteKey>/siteverify` ve `/health`, giriş proxy'nizin dışında kalır ve bu header'a ihtiyaç duymaz.

**Proxy or admin key** modunda header varsa oturumunuz otomatik açılır, diğer herkes yönetici anahtarıyla giriş yapmaya devam eder. **Proxy only** modu yönetici anahtarıyla girişi kapatır ve her pano isteğinde header'ı kontrol eder; böylece kimlik sağlayıcınızdan çıkardığınız biri, elinde sakladığı bir oturum token'ı olsa bile erişimini anında kaybeder. API anahtarları iki modda da çalışmaya devam eder. Cap'in Proxy only moduna geçmesi için bu modu açan isteğin header'ı taşıması gerekir; böylece panodan kendinizi dışarıda bırakamazsınız.

Cap secret'ın yalnızca hash'ini saklar; kaybederseniz yeni bir tane oluşturun. Bozuk bir proxy yüzünden yine de dışarıda kalırsanız ayarı `docker compose exec valkey valkey-cli DEL settings:proxy-auth` komutuyla silin. `REDIS_PREFIX` tanımladıysanız bu öneki anahtar adının başına ekleyin.

## Widget dosyaları {#asset-server}

Widget, script'ini ve WebAssembly dosyasını varsayılan olarak jsDelivr üzerinden yükler. **Instance settings > Widget files > Serve widget files from this server** ayarı açıkken Cap bu dosyaları Valkey'e indirip `/assets/` altında sunar; her anahtarın **Add Cap to your site** bölümündeki kod parçacığı da buraya işaret eder. Widget ve WASM sürümleri de aynı bölümden seçilir.

## IP verileri {#ip-data}

DB-IP ve MaxMind sorguları için Cap, `.mmdb` dosyalarını `/usr/src/app/data` klasörüne indirir. Container UID 1000 kullanıcısıyla çalıştığı için bind mount ile bağladığınız klasöre bu kullanıcının yazabilmesi gerekir:

```bash
mkdir -p ./cap-data && sudo chown 1000:1000 ./cap-data
```

## Sağlık kontrolleri {#health-checks}

`GET /health`, Valkey 2 saniye içinde yanıt verirse `200`, vermezse `503` döndürür; readiness kontrolü için bunu kullanın. `GET /health/live` ise süreç çalıştığı sürece `200` döndürür; liveness kontrolü için bunu kullanın. Böylece orkestratör, Valkey kesintisi sırasında Cap'i yeniden başlatmaz.

## API

Panoda yapabildiğiniz her şeyi bir REST API üzerinden de yapabilirsiniz; API'nin belgeleri kurulumunuzun `/swagger` adresindedir. **API and MCP** altında bir anahtar oluşturun ve bunu `Authorization: Bot <api-key>` olarak gönderin. Aynı sayfadaki **Copy API docs** düğmesi tüm endpoint'lerin Markdown biçimindeki açıklamasını kopyalar; bu metni bir yapay zeka agent'ına yapıştırabilirsiniz.

Bir API anahtarı varsayılan olarak her şeyi yapabilir. Anahtarı salt okunur yapabilir, belirli site anahtarlarıyla sınırlayabilir ya da ikisini birden uygulayabilirsiniz. Tek bir site anahtarıyla sınırlı, salt okunur bir anahtarı istatistiklerini görmesi için o sitenin sahibine gönül rahatlığıyla verebilirsiniz.

### MCP sunucusu {#mcp-server}

capd, `/mcp` adresinde bir [MCP](https://modelcontextprotocol.io) sunucusu çalıştırır. Sunucuda her API endpoint'i için bir araç bulunur; böylece bir agent, proxy üzerinden giriş ayarını değiştirmek dışında panoda yapabildiğiniz her şeyi yapabilir.

Agent'lar OAuth ile giriş yapar. Bir agent ilk kez bağlandığında tarayıcınızda, ona izin vermenizi isteyen bir capd sayfası açılır. Burada tam ya da salt okunur erişimi, ayrıca tüm site anahtarlarını ya da yalnızca bazılarını seçersiniz. Onayladığınız agent'lar **API and MCP > Connected apps** altında listelenir; bağlantılarını buradan kesebilirsiniz. Bu sayfada Claude Code, Codex, Cursor ve VS Code için kurulum adımları da yer alır. Claude Code için:

```bash
claude mcp add --transport http capd https://cap.example.com/mcp
```

Codex için:

```bash
codex mcp add capd --url https://cap.example.com/mcp
```

OAuth kullanamayan bir agent bunun yerine `Authorization: Bearer <api-key>` biçiminde bir API anahtarı gönderebilir. Bu durumda agent'ın erişimi anahtarınkiyle aynı olur.
