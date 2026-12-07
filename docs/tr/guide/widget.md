---
outline: [2, 3]
description: "Cap'in istemci widget'ı, iş kanıtı sınamalarını yerel bir web bileşeni ve WASM ile alır, çözer ve gösterir. Widget'ı kurun, istediğiniz framework'te kullanın ve görünümünü özelleştirin."
---

# Widget

Widget, `<cap-widget>` adında bir web bileşenidir. Sunucunuzdan bir sınama alır, bunu WebAssembly ile Web Worker'larda çözer ve size doğrulayacağınız bir token verir.

## Kurulum {#install}

::: code-group

```sh [npm]
npm i cap-widget
```

```sh [pnpm]
pnpm add cap-widget
```

```sh [bun]
bun add cap-widget
```

```html [cdn]
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
```

:::

CDN kullanıyorsanız [sürümler sayfasından](https://github.com/tiagozip/cap/releases) bir sürüm seçip onu sabitleyin. jsDelivr Çin'in bazı bölgelerinde engellidir. Ziyaretçileriniz oradaysa paketi npm'den kurun ya da [widget'ı kendi sunucunuzda barındırın](#self-hosting-the-widget).

## Kullanım {#usage}

Widget'ın `data-cap-api-endpoint` niteliğine sunucunuzun adresini yazın. Sunucu olarak capd kullanıyorsanız bu adres `https://<instance>/<site-key>/` biçimindedir.

::: code-group

```html [HTML]
<cap-widget id="cap" data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>

<script>
  document.getElementById("cap").addEventListener("solve", (e) => {
    console.log(e.detail.token);
  });
</script>
```

```jsx [React]
import "cap-widget";

export default function Form() {
  return (
    <cap-widget
      data-cap-api-endpoint="https://cap.example.com/<site-key>/"
      onsolve={(e) => console.log(e.detail.token)}
    />
  );
}
```

```vue [Vue]
<script setup>
import "cap-widget";
</script>

<template>
  <cap-widget
    data-cap-api-endpoint="https://cap.example.com/<site-key>/"
    @solve="(e) => console.log(e.detail.token)"
  />
</template>
```

```svelte [Svelte]
<script>
  import "cap-widget";
</script>

<cap-widget
  data-cap-api-endpoint="https://cap.example.com/<site-key>/"
  onsolve={(e) => console.log(e.detail.token)}
></cap-widget>
```

```jsx [Solid]
import "cap-widget";

export default function Form() {
  return (
    <cap-widget
      data-cap-api-endpoint="https://cap.example.com/<site-key>/"
      on:solve={(e) => console.log(e.detail.token)}
    />
  );
}
```

```tsx [Qwik]
import { component$ } from "@builder.io/qwik";
import "cap-widget";

export default component$(() => (
  <cap-widget
    data-cap-api-endpoint="https://cap.example.com/<site-key>/"
    on:solve$={(e: CustomEvent) => console.log(e.detail.token)}
  />
));
```

```astro [Astro]
<cap-widget id="cap" data-cap-api-endpoint="https://cap.example.com/<site-key>/" />

<script>
  import "cap-widget";

  document.getElementById("cap").addEventListener("solve", (e) => {
    console.log(e.detail.token);
  });
</script>
```

:::

Framework'lerle ilgili birkaç not:

- React, özel öğelerin olaylarını 19 sürümünden itibaren düzgün işler. Preact da aynı söz dizimini kullanır.
- Vue, bileşeni tanımadığı için uyarı verebilir. Derleyicisine `cap-` ile başlayan etiketlerin özel öğe olduğunu bildirin:

  ```js
  vue({ template: { compilerOptions: { isCustomElement: (tag) => tag.startsWith("cap-") } } })
  ```

- Svelte örneği Svelte 5 içindir. Svelte 4'te `on:solve` kullanın.

### Form içinde {#in-a-form}

Widget bir `<form>` içindeyse, çözüm tamamlandığında forma gizli bir `cap-token` alanı ekler. Böylece token diğer alanlarla birlikte gönderilir. Çözüm tamamlanmadan formun gönderilmesini engellemek için `required` niteliğini ekleyin.

```html
<form action="/submit" method="POST">
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Submit</button>
</form>
```

Sınamayı ekranda widget göstermeden çözmek için [görünmez modu](./invisible.md), widget'ı yalnızca bir düğmeye basıldığında göstermek için [kayan modu](./floating.md) kullanın.

## Sınama ne zaman alınır ve çözülür {#when-it-fetches-and-solves}

Widget, çalışmaya başlamak için tıklanmayı beklemez. Sayfada görünür hâle gelir gelmez bir sınama alır ve [instrumentation](./instrumentation.md) iframe'ini başlatır. Bu iframe, çözüm bitene kadar sayfayı izler. Widget, sınamanın ne kadar geçerli olduğunu token'ından okur ve süresi dolmadan biraz önce yeni bir sınama alır. 10 dakikalık bir sınamada yeni sınama, SHA-256'da süre dolmadan 90 saniye, HashWX'te ise 3 dakika önce alınır.

Sayfada ilk fare hareketi, dokunma ya da tuş basışı olduğunda widget çözüme önceden başlar. HashWX'in kullandığı [format 2](./capjs-core.md#format-2-hashwx) sınamalarında bu aşamada yalnızca HashWX modülünü indirir. Format 1 SHA-256 sınamalarında ise 2,5 saniye bekler ve tek bir worker'la çözmeye başlar; widget'a tıklandığında çözümün kalanı tüm worker'lara dağıtılır. Site anahtarı etkileşim verisi gerektirmiyorsa widget çözümü arka planda token'a da çevirir ve token'ı saklar. Böylece widget'a tıklandığında sonuç beklemeden gelir. Anahtar etkileşimleri denetliyor ya da davranış puanlaması yapıyorsa widget, token'a çevirmek için tıklamayı bekler, çünkü tıklama da sunucunun denetlediği verilerin bir parçasıdır. Sunucu arka planda yapılan bu isteği reddettiyse hata, widget'a tıklandığında gösterilir.

## Olaylar {#events}

Her olay bir `CustomEvent` nesnesidir.

| Olay | Ne zaman tetiklenir | `detail` |
| --- | --- | --- |
| `solve` | Sınama çözüldüğünde | `{ token }` |
| `progress` | Çözüm ilerledikçe | `{ progress }`, 0 ile 100 arasında |
| `error` | Bir hata oluştuğunda | `{ isCap, code, message }`. Kodların listesi [hata kodları](./error-codes.md) sayfasındadır. |
| `reset` | Widget sıfırlandığında | `{}` |

## Nitelikler {#attributes}

| Nitelik | Ne işe yarar |
| --- | --- |
| `data-cap-api-endpoint` | Sunucunuzun endpoint'i. Zorunludur. |
| `data-cap-worker-count` | Çözücü worker sayısı. Varsayılanı CPU çekirdek sayısıdır; bu bilinmiyorsa 8. |
| `data-cap-hidden-field-name` | Gizli form alanının adı. Varsayılanı `cap-token`. |
| `data-cap-lang` | Widget'ın [dilini](#languages) sabitler. |
| `data-cap-troubleshooting-url` | Ziyaretçi engellendiğinde gösterilen sorun giderme bağlantısının adresi. |
| `data-cap-disable-haptics` | Telefonlarda titreşimi kapatır. |
| `required` | Widget çözülene kadar formun gönderilmesini engeller. |

## Diller {#languages}

Tarayıcının dili Arapça, Çince (Basitleştirilmiş), Fransızca, Almanca, Hintçe, Japonca, Portekizce, Rusça ya da İspanyolca ise widget bu dili kullanır; diğer dillerde İngilizce gösterilir. Dili kendiniz seçmek isterseniz widget'a `data-cap-lang="de"` niteliğini ekleyin ya da sayfanın tamamı için `window.CAP_LANG = "de"` tanımlayın.

Herhangi bir etiketi değiştirmek için ilgili `data-cap-i18n-*` niteliğini ayarlayın:

```html
<cap-widget
  data-cap-api-endpoint="https://cap.example.com/<site-key>/"
  data-cap-i18n-initial-state="I'm not a robot"
  data-cap-i18n-solved-label="Done"
></cap-widget>
```

Kullanabileceğiniz anahtarlar şunlardır: `initial-state`, `verifying-label`, `solved-label`, `error-label`, `csp-error-label`, `required-label`, `troubleshooting-label`, `wasm-disabled`; ekran okuyucu etiketleri için de `group-aria-label`, `verify-aria-label`, `verifying-aria-label`, `verified-aria-label` ve `error-aria-label`.

## Görünümü özelleştirme {#styling}

Aşağıdaki CSS değişkenlerini `cap-widget` üzerinde yeniden tanımlayın. Örnekteki değerler varsayılan değerlerdir.

```css
cap-widget {
  --cap-background: #fdfdfd;
  --cap-border-color: #dddddd8f;
  --cap-border-radius: 14px;
  --cap-widget-height: 30px;
  --cap-widget-width: 230px;
  --cap-widget-padding: 14px;
  --cap-gap: 15px;
  --cap-color: #212121;
  --cap-checkbox-size: 25px;
  --cap-checkbox-border: 1px solid #aaaaaad1;
  --cap-checkbox-border-radius: 6px;
  --cap-checkbox-background: #fafafa91;
  --cap-checkbox-margin: 2px;
  --cap-font: system-ui, -apple-system, sans-serif;
  --cap-spinner-color: #000;
  --cap-spinner-background-color: #eee;
  --cap-spinner-thickness: 5px;
}
```

## Sayfa genelinde geçerli seçenekler {#options}

Bu seçenekleri widget yüklenmeden önce `window` nesnesinde tanımlayın.

| Seçenek | Ne işe yarar |
| --- | --- |
| `CAP_CUSTOM_FETCH` | Widget'ın isteklerinde `fetch` yerine geçer. |
| `CAP_CSS_NONCE` | Widget'ın sayfaya eklediği `<style>` etiketinin nonce değeri; sıkı bir Content Security Policy için gerekir. `CAP_SCRIPT_NONCE` ayarlanmamışsa script'ler için de bu değer kullanılır. |
| `CAP_SCRIPT_NONCE` | Widget'ın sayfaya eklediği script'lerin nonce değeri. Bu script'ler sıkıştırılmış veriyi açan yedek script ve instrumentation iframe'idir. |
| `CAP_ISOLATE` | Instrumentation iframe'ini sayfanızın origin'i olmadan çalıştırır. Ayrıntılar için [HTML enjeksiyonu açığı olan sayfalar](#pages-with-an-html-injection-bug) bölümüne bakın. |
| `CAP_PAKO_URL` | Widget'ın yalnızca `DecompressionStream` desteklemeyen tarayıcılarda yüklediği `pako_inflate.min.js` dosyasının URL'si. |
| `CAP_CUSTOM_WASM_URL` | Kullanılacak `cap_wasm_bg.wasm` dosyasının URL'si. |
| `CAP_CUSTOM_HASHWX_URL` | Kullanılacak `hashwx.wasm` dosyasının URL'si. |
| `CAP_LANG` | Sayfadaki tüm widget'ların [dilini](#languages) sabitler. |
| `CAP_DISABLE_HAPTICS` | Tüm widget'larda titreşimi kapatır. |
| `CAP_DISABLE_WIDGET_REF` | Widget'taki Cap yazısının açtığı bağlantıya sayfanızın adresini eklemez. |
| `CAP_DEBUG` | Sınamanın alınması ve çözülmesi sırasındaki her adımı konsola yazar. |
| `CAP_SILENT` | Widget'ın konsola yazdığı tüm çıktıları kapatır. |

## Content Security Policy

Widget sıkı bir Content Security Policy altında da çalışır. Bunun için şu kaynaklara izin verilmesi gerekir:

| Yönerge | Kaynak | Neden |
| --- | --- | --- |
| `script-src` | `'nonce-...'` ya da widget'ın sunulduğu host | Widget script'ini yüklemek için. |
| `script-src` | `'wasm-unsafe-eval'` | WebAssembly çözücüsünü derlemek için. |
| `worker-src` | `blob:` | Çözücüyü blob URL'sinden oluşturulan Web Worker'larda çalıştırmak için. |
| `connect-src` | Cap sunucunuz; widget'ı [kendi sunucunuzda barındırmıyorsanız](#self-hosting-the-widget) `cdn.jsdelivr.net` de | Sınamaları almak, token'a çevirmek ve WASM dosyalarını indirmek için. |
| `style-src` | `'nonce-...'` | Widget'ın sayfaya eklediği `<style>` etiketine izin vermek için. `CAP_CSS_NONCE` değerini ayarlayın. |

[Instrumentation](./instrumentation.md) script'i, sayfanın politikasını devralan bir `srcdoc` iframe'inde çalışır. Widget bu script'e, eski tarayıcılarda da pako yedek script'ine nonce değerini ancak `window.CAP_SCRIPT_NONCE` değerini widget yüklenmeden önce `script-src` yönergenizdeki nonce olarak ayarladıysanız ekler. Bu ayar yapılmazsa tarayıcı script'i engeller ve iframe yüklendikten 250 ms sonra çözüm hatayla sonlanır. Widget "Blocked by this page" mesajını gösterir, `instr_csp_blocked` kodlu bir `error` olayı tetikler ve konsola bu bölüme yönlendiren bir hata yazar. Sunucu da hatayı aynı kodla kaydeder. Eğer pako'yu jsDelivr dışında bir yerden yüklüyorsanız `CAP_PAKO_URL` değerini ayarlayın ve o host'a `script-src` içinde izin verin.

```html
<script nonce="r4nd0m">
  window.CAP_SCRIPT_NONCE = "r4nd0m";
  window.CAP_CSS_NONCE = "r4nd0m";
</script>
<script nonce="r4nd0m" src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
```

```
Content-Security-Policy: script-src 'nonce-r4nd0m' 'wasm-unsafe-eval'; worker-src blob:; style-src 'nonce-r4nd0m'; connect-src 'self' https://cdn.jsdelivr.net
```

Her yanıt için yeni bir nonce üretin. Widget'ı capd'nin `/assets` yolundan sunuyorsanız `script-src` ve `connect-src` yönergelerinde Cap sunucunuza izin verin, jsDelivr'ı da listeden çıkarın.

Politikaya `'unsafe-eval'` eklemeniz gerekmez. Instrumentation kontrollerinin bazıları `eval` ve `new Function` kullanır. İkisi de `EvalError` fırlatırsa script bu kontrolleri atlayıp geri kalanları çalıştırır, sunucu da `riskFlags` listesine `csp_eval_blocked` ekler. Yalnızca biri hata fırlatırsa script bunu bir kurcalama girişimi olarak değerlendirir ve `instr_natives_tampered` hatasıyla sonlanır. Script ayrıca tarayıcının engellenen `eval` için bir `securitypolicyviolation` olayı tetikleyip tetiklemediğini kaydeder ve `isTrusted` değeri `false` olan olayları yok sayar. Böylece sayfadaki bir script bu doğrulamayı taklit edemez. Bu işaret yalnızca bilgi amaçlıdır ve hiçbir zaman ziyaretçinin lehine sayılmaz.

Bu sürümden eski widget'lar yeni sunucuyla çalışmaya devam eder; ancak [önceki sürümlerdeki widget'lar](./instrumentation.md#widgets-from-earlier-releases) bölümünde anlatılan sınırlamalar geçerlidir.

### HTML enjeksiyonu açığı olan sayfalar {#pages-with-an-html-injection-bug}

Instrumentation iframe'i sayfanızla aynı origin'i paylaşır ve `CAP_SCRIPT_NONCE` ayarlandıktan sonra widget, iframe'deki script'e sizin nonce değerinizi verir. Widget, `data-cap-api-endpoint` niteliğindeki sunucu hangi script'i gönderirse onu çalıştırır. Saldırgan, `CAP_SCRIPT_NONCE` ayarlanmış bir sayfaya HTML enjekte edebiliyorsa kendi sunucusunu gösteren bir `<cap-widget>` ekleyebilir. Bu sunucudan gelen script de sayfanızın origin'iyle çalışır ve politikanızdan geçer. Böylece o sayfada, politikanızın normalde etkisiz bırakacağı bir açık cross-site scripting'e dönüşür.

Bu durum yalnızca HTML enjeksiyonunu nonce tabanlı bir politikayla sınırlamaya güvenen sayfalar için önemlidir. Böyle bir politika yoksa enjekte edilen HTML zaten script çalıştırabilir; widget bu riske bir şey eklemez.

Sunucunun kendisi ise ayrı bir konudur. `CAP_ISOLATE` olmadan `data-cap-api-endpoint` adresinden gelen script sayfanızın origin'iyle çalışır. Yani o sunucuyu işleten ya da ele geçiren herkes sayfanızda script çalıştırabilir. Endpoint sizin yönetmediğiniz bir sunucuya aitse her zaman `CAP_ISOLATE` ayarlayın.

Bu tür sayfalarda widget yüklenmeden önce bir script içinde `window.CAP_ISOLATE = true` tanımlayın:

```html
<script nonce="r4nd0m">
  window.CAP_SCRIPT_NONCE = "r4nd0m";
  window.CAP_ISOLATE = true;
</script>
```

Bu durumda widget iframe'i `allow-same-origin` olmadan çalıştırır. Böylece iframe'deki script, hangi sunucudan gelmiş olursa olsun opak bir origin alır; sayfanızı, çerezlerinizi ya da depolama alanınızı okuyamaz ve değiştiremez. Bu ayar JavaScript ile yapılmalıdır, çünkü enjekte edilen HTML JavaScript çalıştıramaz, widget'a verilecek bir nitelik ise saldırganın elinde olurdu.

Bunun karşılığında kontrol, sayfadan okuyabildiği bilgilerden vazgeçer. [Otomasyonlu tarayıcı kontrollerini](./instrumentation.md#automated-browser-detection) kendi iframe'i üzerinde yine çalıştırır, ancak etkileşimleri, davranış izini ya da yapay zeka agent'larının bıraktığı izleri kaydedemez. Bu sinyalleri yalnızca raporlayan anahtarlarda sunucu bu çözümleri `isolated_frame` risk işaretiyle kabul eder. Otomasyonlu etkileşimleri engelleyen, engelleme açıkken davranış puanlaması yapan ya da agent'ları engelleyen anahtarlarda ise bu çözümleri `instr_isolated` koduyla reddeder.

## Widget'ı kendi sunucunuzda barındırma {#self-hosting-the-widget}

Widget varsayılan olarak jsDelivr'dan yüklenir; çözücünün indirdiği iki WASM dosyası da öyle. Hepsini kendi alan adınızdan sunmak için:

1. Script'i kendiniz sunun: `cap-widget` paketini bundler'ınız üzerinden içe aktarın ya da capd'nin [asset sunucusundaki](./capd/options.md#asset-server) `/assets/widget.js` dosyasını kullanın.
2. Widget herhangi bir şeyi çözmeden önce çözücüyü WASM dosyalarının sizdeki kopyalarına yönlendirin:

```html
<script>
  window.CAP_CUSTOM_WASM_URL = "https://cap.example.com/assets/cap_wasm_bg.wasm";
  window.CAP_CUSTOM_HASHWX_URL = "https://cap.example.com/assets/hashwx.wasm";
</script>
<script src="https://cap.example.com/assets/widget.js"></script>
```

Bundler kullanıyorsanız bu iki global değişkeni `import "cap-widget"` çalışmadan önce tanımlayın. URL'ler, dosyaları barındırdığınız herhangi bir yeri gösterebilir.
