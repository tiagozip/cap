<template #widget>

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>

<form action="/reply" method="POST">
  <textarea name="comment" required></textarea>
  <cap-widget required data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit">Reply</button>
</form>
```

</template>
<template #floating>

```html
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>"></script>
<script src="https://cdn.jsdelivr.net/npm/cap-widget@<version>/cap-floating.min.js"></script>

<form action="/reply" method="POST">
  <textarea name="comment" required></textarea>
  <cap-widget id="cap" data-cap-api-endpoint="https://cap.example.com/<site-key>/"></cap-widget>
  <button type="submit" data-cap-floating="#cap">Reply</button>
</form>
```

</template>
<template #invisible>

```js
import Cap from "cap-widget";

const cap = new Cap({ apiEndpoint: "https://cap.example.com/<site-key>/" });

likeButton.addEventListener("click", async () => {
  const { token } = await cap.solve();
  await fetch("/like", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  cap.reset();
});
```

</template>
