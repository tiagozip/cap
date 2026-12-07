---
description: "Cap widget'ının kayan modu, açık kaynak CAPTCHA'yı bir düğmeye basılana kadar gizler ve iş kanıtını ancak gerektiğinde çalıştırır. Tek bir data niteliğiyle kurulur."
---

# Kayan mod

Kayan modda widget, bir düğmeye basılana kadar gizli kalır. Düğmeye basılınca widget düğmenin yanında belirir, sınamayı çözer, yeniden gizlenir ve düğmeye bir kez daha tıklar. Böylece düğme bir gönder düğmesiyse form, içindeki token'la birlikte gönderilir.

Kayan mod script'ini widget'tan sonra yükleyin:

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>/cap-floating.min.js"></script>
```

Kayan mod script'i, capd'nin [asset sunucusunda](./capd/options.md#asset-server) `/assets/floating.js` yolunda bulunur.

Ardından bir CSS seçiciyle düğmeyi widget'a bağlayın:

```html
<form action="/submit" method="POST">
  <cap-widget id="cap" data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit" data-cap-floating="#cap">Submit</button>
</form>
```

| Nitelik | Ne işe yarar |
| --- | --- |
| `data-cap-floating` | Gösterilecek widget'ın seçicisi. |
| `data-cap-floating-position` | Widget'ın düğmeye göre konumu: üst için `top`, alt için `bottom`. Varsayılanı `top`. |
| `data-cap-floating-offset` | Düğme ile widget arasındaki piksel cinsinden boşluk. Varsayılanı `8`. |

Çözümden sonra token, düğmenin `data-cap-token` niteliğinde de bulunur.

Widget belirdiği anda, kendisine tıklanmasını beklemeden çözmeye başlar. [Davranış puanlaması yapan](./instrumentation.md#behavior-scoring) ve etkileşim isteyen anahtarlarda kayan moddaki çözümler, [görünmez moddakiler](./invisible.md#keys-with-behavior-scoring) gibi `behavior_no_interaction` hatasıyla reddedilir.
