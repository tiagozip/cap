---
description: "capd'nin güncelleme denetimi: karşılığında aldığı yeni sürüm ve güvenlik bildirimleri, gönderdiği anonim kullanım sayıları ve denetimin nasıl kapatılacağı."
---

# Güncelleme denetimi

capd varsayılan olarak günde bir kez `updates.trycap.dev` adresine, daha yeni bir capd sürümünün çıkıp çıkmadığını ve yayımlanmış bir güvenlik bülteninin çalıştırdığınız sürümü etkileyip etkilemediğini sorar. İkisinden biri söz konusuysa pano, **Instance settings** bölümünün üstünde bir bildirim gösterir.

Bu istekle birlikte anonim kullanım sayılarından oluşan küçük bir rapor da gönderilir.

## Gönderilen veriler {#what-capd-sends}

Sunucunuzun gönderdiği raporun tam halini **Instance settings > About > Manage > See what's sent** altında görebilirsiniz. Rapor şuna benzer:

```json
{
  "id": "bpkuc8lx",
  "version": "4.0.19",
  "runtime": "bun",
  "keys": 1,
  "solves": 1000,
  "memory": 128,
  "vars": "AQBB"
}
```

capd hiçbir zaman IP adreslerini, host adlarını, site anahtarlarını, anahtar adlarını, gizli bilgileri, ayar değerlerini ya da ziyaretçilerinizle ilgili herhangi bir bilgiyi göndermez. Güncelleme sunucusu da raporun geldiği adresi saklamaz.

## Ne sıklıkla denetler {#how-often-it-checks}

**Instance settings > About > Manage** altında 4 günde bir, haftada bir ya da ayda bir seçeneklerinden birini seçmediğiniz sürece capd günde bir kez denetim yapar. Ayrıca capd'yi güncellemenizin hemen ardından da denetler; böylece yeni sürüme geçtiğinizde o sürümle ilgili güvenlik bildirimlerini her zaman alırsınız.

## Kapatma {#turning-it-off}

Denetimi **Instance settings > About > Manage** altından kapatabilir ya da şu ortam değişkenini ayarlayabilirsiniz. İki durumda da capd hiçbir şey göndermez, pano da güncelleme ve güvenlik bildirimlerini göstermeyi bırakır:

```bash
CAP_UPDATE_CHECK=0
```

Denetim açıkken capd açılışta log'a tek bir satır yazar; böylece durumu log'lardan doğrulayabilirsiniz.
