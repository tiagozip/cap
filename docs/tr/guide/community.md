---
description: "Kendi sunucunuzda barındırdığınız açık kaynak CAPTCHA Cap'i daha fazla dilde ve framework'te kullanmanızı sağlayan, topluluğun bakımını yaptığı kütüphaneler: widget sarmalayıcıları, sunucu uyarlamaları ve eklentiler."
---

# Topluluk kütüphaneleri

Bu kütüphanelerin bakımını Cap değil, başka kişiler yapıyor. Güvenlik açısından incelenmemişlerdir ve birçoğu HashWX ya da instrumentation gibi yeni özellikleri desteklemez. Listeye bir kütüphane eklemek için pull request açın.

## Widget sarmalayıcıları {#widget-wrappers}

Widget her framework'te tek başına çalışır, bu yüzden bunları kullanmak isteğe bağlıdır.

- React için [@pitininja/cap-react-widget](https://www.npmjs.com/package/@pitininja/cap-react-widget)
- [cap-widget](https://ui.ednesdayw.com/docs/components/cap-widget), headless ve shadcn uyumlu bir React bileşeni
- [@takeshape/use-cap](https://www.npmjs.com/package/@takeshape/use-cap), kendi arayüzünüzü oluşturmanız için bir React hook'u
- Angular için [@espressotutorialsgmbh/cap-angular-widget](https://www.npmjs.com/package/@espressotutorialsgmbh/cap-angular-widget)
- Nuxt için [nuxt-cap](https://github.com/dethdkn/nuxt-cap)
- React, SolidJS, Vue, Svelte ve daha fazlasını destekleyen [better-captcha](https://www.better-captcha.dev/docs/provider/cap-widget)

## Sunucular {#servers}

- Cloudflare Workers: R2 kullanan [kaerez/CFCap](https://github.com/kaerez/CFCap) ve Durable Objects kullanan [xyTom/cap-worker](https://github.com/xyTom/cap-worker)
- Java: [wuhunyu/cap-server-java](https://github.com/wuhunyu/cap-server-java) yerine geçen ve oradaki [bir sorunu](https://github.com/tiagozip/cap/issues/69#issuecomment-3079407189) düzelten [luckygc/cap-server](https://github.com/luckygc/cap-server)
- Go: [samwafgo/cap_go_server](https://github.com/samwafgo/cap_go_server), [ackcoder/go-cap](https://github.com/ackcoder/go-cap)
- Python: durum tutmayan bir doğrulayıcı olan [capjs-server](https://github.com/vshn/capjs-server) ve Django için [django-cap](https://pypi.org/project/django-cap/)
- .NET: [izanhzh/pow-cap-server](https://github.com/izanhzh/pow-cap-server)
- PHP: [clysss/capito](https://github.com/clysss/capito), [trilbymedia/cap-php](https://github.com/trilbymedia/cap-php)

## Entegrasyonlar {#integrations}

- WordPress: yorumlar, giriş, kayıt ve WooCommerce ödeme adımı için [oliweb-proof-of-work-for-cap](https://github.com/oli217/oliweb-proof-of-work-for-cap); giriş ve yorumlar için [cap-captcha-wordpress](https://github.com/forge28labs/cap-captcha-wordpress)
- Laravel: Blade direktifleri, middleware ve doğrulama kuralları sunan [laravel-cap](https://github.com/oli217/laravel-cap)
- Statamic: formlar için [statamic-cap](https://github.com/oli217/statamic-cap)
- Symfony: form türü, doğrulayıcı ve Turbo desteği sunan [cap-bundle](https://github.com/silarhi/cap-bundle) ([belgeler](https://cap-bundle.silarhi.dev))
- Keycloak: kayıt akışı için [schwebke/cap-captcha-keycloak](https://github.com/schwebke/cap-captcha-keycloak)
- Node.js: token doğrulamak için bir istemci ve Express middleware'i sunan [cap-client](https://codeberg.org/sanin/cap-client)
