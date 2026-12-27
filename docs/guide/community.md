---
description: "Libraries written by other people for using Cap in more languages and frameworks: widget wrappers, server ports and plugins."
---

# Community libraries

Other people write and maintain these libraries, and Cap doesn't review them for security. Many of them don't support newer features such as HashWX or instrumentation, so check what a library covers before you rely on it. To add one to this page, open a pull request.

## Widget wrappers

The widget already [works in any framework](./widget.md#frameworks), so these wrappers are optional.

| Library | Framework | Notes |
| --- | --- | --- |
| [@pitininja/cap-react-widget](https://www.npmjs.com/package/@pitininja/cap-react-widget) | React | |
| [cap-widget](https://ui.ednesdayw.com/docs/components/cap-widget) | React | A headless component that works with shadcn |
| [@takeshape/use-cap](https://www.npmjs.com/package/@takeshape/use-cap) | React | A hook for building your own UI |
| [@espressotutorialsgmbh/cap-angular-widget](https://www.npmjs.com/package/@espressotutorialsgmbh/cap-angular-widget) | Angular | |
| [nuxt-cap](https://github.com/dethdkn/nuxt-cap) | Nuxt | |
| [better-captcha](https://www.better-captcha.dev/docs/provider/cap-widget) | React, SolidJS, Vue, Svelte and others | |

## Servers

These reimplement the Cap server, or the parts of it that issue challenges and verify tokens.

| Platform | Library | Notes |
| --- | --- | --- |
| Cloudflare Workers | [kaerez/CFCap](https://github.com/kaerez/CFCap) | Stores data in R2 |
| Cloudflare Workers | [xyTom/cap-worker](https://github.com/xyTom/cap-worker) | Stores data in Durable Objects |
| Java | [luckygc/cap-server](https://github.com/luckygc/cap-server) | Replaces [wuhunyu/cap-server-java](https://github.com/wuhunyu/cap-server-java) and fixes [an issue](https://github.com/tiagozip/cap/issues/69#issuecomment-3079407189) in it |
| Go | [samwafgo/cap_go_server](https://github.com/samwafgo/cap_go_server) | |
| Go | [ackcoder/go-cap](https://github.com/ackcoder/go-cap) | |
| Python | [capjs-server](https://github.com/vshn/capjs-server) | A stateless verifier |
| Python | [django-cap](https://pypi.org/project/django-cap/) | For Django |
| .NET | [izanhzh/pow-cap-server](https://github.com/izanhzh/pow-cap-server) | |
| PHP | [clysss/capito](https://github.com/clysss/capito) | |
| PHP | [trilbymedia/cap-php](https://github.com/trilbymedia/cap-php) | |

Cap's own server also [runs on Workers](./capd/workers.md).

## Integrations

| Platform | Library | What it protects |
| --- | --- | --- |
| WordPress | [oliweb-proof-of-work-for-cap](https://github.com/oliweb-ch/oliweb-proof-of-work-for-cap) | Comments, login, registration and WooCommerce checkout |
| WordPress | [cap-captcha-wordpress](https://github.com/forge28labs/cap-captcha-wordpress) | Login and comments |
| Laravel | [laravel-cap](https://github.com/oliweb-ch/laravel-cap) | Forms, with Blade directives, middleware and validation rules |
| Statamic | [statamic-cap](https://github.com/oliweb-ch/statamic-cap) | Forms |
| Symfony | [cap-bundle](https://github.com/silarhi/cap-bundle) | Forms, with a form type, a validator and Turbo support. See its [docs](https://cap-bundle.silarhi.dev). |
| Keycloak | [schwebke/cap-captcha-keycloak](https://github.com/schwebke/cap-captcha-keycloak) | The registration flow |
| Node.js | [cap-client](https://codeberg.org/sanin/cap-client) | Your routes, with a client and Express middleware for verifying tokens |
