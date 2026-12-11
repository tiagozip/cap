# tabs test

<Tabs labels="Docker, Cloudflare Workers">
<template #docker>

Run capd with **Docker**:

```bash
docker compose up -d
```

| a | b |
| --- | --- |
| 1 | 2 |

</template>
<template #cloudflare-workers>

Deploy with `wrangler`.

</template>
</Tabs>

<Tabs labels="Docker, Cloudflare Workers, Railway, Bun without Docker, Kubernetes, Something else long">
<template #docker>

A

</template>
</Tabs>

::: code-group
```js [fetch]
a()
```
```py [python]
b()
```
```php [php]
c()
```
:::
