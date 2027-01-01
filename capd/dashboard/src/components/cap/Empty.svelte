<script>
import Icon from "../Icon.svelte";
import BaseEmpty from "../ui/empty/Empty.svelte";

const ICONS = {
  events: "activity",
  people: "user",
  devices: "laptop",
  lists: "list",
  webhooks: "webhook",
  keys: "key",
  history: "clock",
  signals: "fingerprint",
  clusters: "affiliate",
  inbox: "inbox",
  search: "search",
  offline: "alert",
  link: "link",
  location: "mapPin",
};

let {
  title,
  art,
  variant = "page",
  alarm = false,
  action,
  children,
  class: className = "",
} = $props();

const page = $derived(variant === "page");
const filtered = $derived(variant === "filtered");
const icon = $derived(ICONS[art ?? (filtered ? "search" : "")]);
const heading = $derived(title ?? (filtered ? "No results" : undefined));
</script>

<BaseEmpty class="cap-empty max-w-xl gap-0 {page ? 'min-h-80 pb-16' : 'py-5'} {className}" data-variant={variant} role={alarm ? "alert" : undefined}>
  {#if icon}<Icon name={icon} size={page ? 24 : 20} class="{page ? 'mb-3' : 'mb-2'} shrink-0 {alarm ? 'text-destructive' : 'text-muted-foreground'}" />{/if}
  <div class="flex max-w-sm flex-col items-center gap-1">
    {#if heading}<div class="{page ? 'text-[15px]' : 'text-sm'} font-medium text-balance text-foreground">{heading}</div>{/if}
    {#if children}<p class="text-sm text-balance wrap-anywhere text-muted-foreground">{@render children()}</p>{/if}
  </div>
  {#if action}
    <div class="flex w-full max-w-xl flex-col items-center {page ? 'mt-4' : 'mt-3'} empty:hidden">{@render action()}</div>
  {/if}
</BaseEmpty>
