<script>
let { text } = $props();
</script>

<div class="flex flex-col gap-2 text-center">
  <h1 class="text-xl font-semibold text-balance">Sign in through your proxy</h1>
  <p class="text-sm leading-relaxed text-pretty text-muted-foreground">{text ?? "This server only lets people in through its sign-in proxy. Open the dashboard from your proxy's address."}</p>
</div>
