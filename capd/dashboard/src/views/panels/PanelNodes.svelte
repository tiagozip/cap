<script>
import {
  Button,
  CopyButton,
  Icon,
  Menu,
  MenuItem,
  Table,
  Tabs,
  Tag,
} from "../../components/cap/index.js";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../components/ui/index.js";
import { ago, fullFmt } from "../../lib/format.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import Avatar from "../accounts/Avatar.svelte";
import PanelChart from "./PanelChart.svelte";
import PanelField from "./PanelField.svelte";
import PanelForm from "./PanelForm.svelte";
import PanelFrame from "./PanelFrame.svelte";
import PanelMarkdown from "./PanelMarkdown.svelte";
import Self from "./PanelNodes.svelte";

let {
  nodes,
  view,
  values = null,
  errors = view.errors,
  class: className = "gap-3",
} = $props();

let tabs = $state({});
let folds = $state({});
let revealed = $state({});

const INK = {
  success: "text-success-ink",
  warning: "text-warning-ink",
  danger: "text-destructive",
};
const DOTS = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-destructive",
};
const FILLS = { ...DOTS, neutral: "bg-foreground/60" };
const RULED = ["item", "user"];
const userHref = (account) =>
  pageHref(`/keys/${app.key.siteKey}/users/${account}`);
const SIGNS = { success: "check", warning: "alert", danger: "alert" };
</script>

{#snippet when(at)}
  <time class="shrink-0 text-muted-foreground tabular-nums" datetime={new Date(at).toISOString()} title={fullFmt.format(new Date(at))}>{ago(at)}</time>
{/snippet}

{#snippet cell(c)}
  {#if c.time}{@render when(c.time)}
  {:else if c.image}<img src={c.image} alt={c.text ?? ""} loading="lazy" decoding="async" referrerpolicy="no-referrer" class="size-8 rounded-sm object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8" />
  {:else if c.user}{#if c.account}<a href={userHref(c.account)} class="underline decoration-foreground/30 underline-offset-2 [@media(hover:hover)]:hover:decoration-foreground">{c.text || c.user}</a>{:else}{c.text || c.user}{/if}
  {:else if c.badge}<Tag tone={c.tone ?? "neutral"}>{c.text}</Tag>
  {:else if c.copy}<span class="inline-flex max-w-full items-center gap-1"><span class="truncate font-mono text-[13px]">{c.text}</span><CopyButton text={c.text} label="Copy" class="-my-1 size-6" /></span>
  {:else if c.url}<a href={c.url} target="_blank" rel="noopener noreferrer" class="underline decoration-foreground/30 underline-offset-2 [@media(hover:hover)]:hover:decoration-foreground">{c.text || c.url}</a>
  {:else}<span class="inline-flex items-center gap-1.5 {INK[c.tone] ?? ''}">{#if SIGNS[c.tone]}<Icon name={SIGNS[c.tone]} size={13} />{/if}{c.text ?? ""}</span>{/if}
{/snippet}

{#snippet press(n)}
  {#if n.url}
    <Button size="sm" variant={n.style === "primary" ? "primary" : "secondary"} href={n.url} target="_blank" rel="noopener noreferrer">{n.label}<Icon name="external" size={13} /></Button>
  {:else}
    <Button size="sm" variant={n.style} loading={view.busy === n} disabled={!!view.busy && view.busy !== n} onclick={() => view.press(n)}>{n.label}</Button>
  {/if}
{/snippet}

{#snippet acts(actions, label)}
  {#each (actions ?? []).slice(0, 2) as b, k (k)}{@render press(b)}{/each}
  {#if actions?.length > 2}{@render more(label, actions.slice(2))}{/if}
{/snippet}

{#snippet more(label, items)}
  <Menu>
    {#snippet trigger(props)}<Button size="sm" variant="ghost" icon aria-label={label} {...props}><Icon name="more" size={15} /></Button>{/snippet}
    {#each items as item, i (i)}
      <MenuItem danger={item.style === "danger"} href={item.url} onselect={item.url ? undefined : () => view.press(item)}>{item.label}</MenuItem>
    {/each}
  </Menu>
{/snippet}

{#snippet picture(img, cls = "max-h-64")}
  <a href={img.url} target="_blank" rel="noopener noreferrer" class="block w-fit overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <img src={img.url} alt={img.alt ?? ""} loading="lazy" decoding="async" referrerpolicy="no-referrer" class="{cls} max-w-full rounded-md object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8" />
  </a>
{/snippet}

{#snippet draw(n, i)}
    {#if n.type === "text"}
      <p class="max-w-[75ch] text-sm whitespace-pre-line [overflow-wrap:anywhere] {INK[n.tone] ?? (n.muted ? 'text-muted-foreground' : '')}">{n.text}</p>
    {:else if n.type === "heading"}
      <h3 class="text-sm font-medium not-first:mt-2">{n.text}</h3>
    {:else if n.type === "badges"}
      <div class="flex flex-wrap gap-1.5">{#each n.items as b, k (k)}<Tag tone={b.tone}>{b.text}</Tag>{/each}</div>
    {:else if n.type === "facts"}
      <dl class="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-6 gap-y-1.5 text-sm">
        {#each n.items as f, k (k)}
          <dt class="text-muted-foreground">{f.label}</dt>
          <dd class="min-w-0 [overflow-wrap:anywhere]">{@render cell(f.value)}</dd>
        {/each}
      </dl>
    {:else if n.type === "table"}
      <Table class="[&_thead]:bg-transparent [&_th]:h-8! [&_th]:text-[13px] [&_th]:text-muted-foreground! [&_:is(td,th):first-child]:ps-0! [&_:is(td,th):last-child]:pe-0! {n.acts ? '' : '[&_td]:py-2!'}">
        <TableHeader>
          <TableRow>{#each n.columns as c, k (k)}<TableHead class={c.end ? "text-end" : ""}>{c.label}</TableHead>{/each}{#if n.acts}<TableHead><span class="sr-only">Actions</span></TableHead>{/if}</TableRow>
        </TableHeader>
        <TableBody>
          {#each n.rows as row, r (r)}
            <TableRow>{#each row.cells as c, k (k)}<TableCell class={n.columns[k].end ? "text-end tabular-nums" : ""}>{@render cell(c)}</TableCell>{/each}{#if n.acts}<TableCell class="text-end"><span class="inline-flex gap-1.5">{@render acts(row.actions, "More for this row")}</span></TableCell>{/if}</TableRow>
          {:else}
            <TableRow><TableCell colspan={n.columns.length} class="text-muted-foreground">{n.empty ?? "Nothing here"}</TableCell></TableRow>
          {/each}
        </TableBody>
      </Table>
    {:else if n.type === "image"}
      {@render picture(n)}
    {:else if n.type === "chart"}
      <PanelChart {...n} />
    {:else if n.type === "post"}
      <article class="flex min-w-0 gap-3 rounded-lg border border-border px-3 pt-2 pb-3 [&>:first-child:not(div)]:mt-1">
        {#if n.author}<Avatar text={n.author} src={n.avatar} />{/if}
        <div class="flex min-w-0 flex-1 flex-col gap-1 text-sm">
          <div class="flex min-h-8 min-w-0 items-center gap-2">
            {#if n.author}<span class="truncate font-medium">{n.author}</span>{/if}
            {#if n.at}{@render when(n.at)}{/if}
            {#if n.badge}<Tag tone={n.tone ?? "neutral"}>{n.badge}</Tag>{/if}
            {#each n.details ?? [] as d, k (k)}<span class="shrink-0 text-muted-foreground tabular-nums max-sm:hidden">{d}</span>{/each}
            <span class="ms-auto flex shrink-0 items-center gap-1.5">
              {#if n.url}<Button size="sm" variant="ghost" icon href={n.url} target="_blank" rel="noopener noreferrer" aria-label="Open this post"><Icon name="external" size={14} /></Button>{/if}
              {@render acts(n.actions, "More for this post")}
            </span>
          </div>
          {#if n.text}<p class="max-w-[75ch] whitespace-pre-line [overflow-wrap:anywhere]">{n.text}</p>{/if}
          {#if n.images?.length}<div class="flex flex-wrap gap-2 pt-1">{#each n.images as img, k (k)}{@render picture(img, "h-32")}{/each}</div>{/if}
        </div>
      </article>
    {:else if n.type === "thread"}
      <ol class="flex min-w-0 flex-col gap-2 text-sm">
        {#each n.messages as m, k (k)}
          <li class="flex max-w-[85%] flex-col gap-1 {m.mine ? 'items-end self-end' : 'items-start self-start'}">
            {#if m.name && (m.name !== n.messages[k - 1]?.name || m.mine !== n.messages[k - 1]?.mine)}<span class="flex gap-2 px-1 pt-1 text-[13px] text-muted-foreground">{m.name}{#if m.at}{@render when(m.at)}{/if}</span>{/if}
            {#if m.text}<p class="rounded-lg px-3 py-1.5 whitespace-pre-line [overflow-wrap:anywhere] {m.mine ? 'bg-foreground/12' : 'bg-muted'}">{m.text}</p>{/if}
            {#each m.images ?? [] as img, j (j)}{@render picture(img, "max-h-40")}{/each}
          </li>
        {/each}
      </ol>
    {:else if n.type === "row"}
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <Self nodes={n.items} {view} {values} {errors} class="contents!" />
      </div>
    {:else if n.type === "tabs" && n.items.length}
      {@const at = Math.min(tabs[i] ?? 0, n.items.length - 1)}
      <div class="flex min-w-0 flex-col gap-3">
        <Tabs label="Sections" class="-ms-2.5" items={n.items.map((t, k) => ({ id: String(k), label: t.label }))} bind:value={() => String(at), (v) => (tabs[i] = Number(v))} />
        <Self nodes={n.items[at].body} {view} {values} {errors} />
      </div>
    {:else if n.type === "markdown"}
      <PanelMarkdown text={n.text} />
    {:else if n.type === "code"}
      <div class="min-w-0 overflow-hidden rounded-lg bg-muted">
        <div class="flex h-9 items-center justify-between gap-2 ps-3 pe-1 text-[13px] text-muted-foreground"><span class="truncate">{n.title ?? "Text"}</span><CopyButton text={n.text} label="Copy {n.title ?? 'text'}" class="rounded-[calc(var(--radius)-4px)]" /></div>
        <pre class="max-h-80 overflow-auto px-3 pb-3 font-mono text-[13px]/5">{n.text}</pre>
      </div>
    {:else if n.type === "callout"}
      <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-border px-3 py-2.5 text-sm" role={n.tone === "danger" ? "alert" : "note"}>
        <Icon name={SIGNS[n.tone] ?? "info"} size={16} class="self-start mt-0.5 -me-1.5 shrink-0 {INK[n.tone] ?? 'text-muted-foreground'}" />
        <div class="min-w-48 flex-1">{#if n.title}<p class="font-medium">{n.title}</p>{/if}{#if n.text}<p class="text-pretty whitespace-pre-line [overflow-wrap:anywhere] {n.title ? 'text-muted-foreground' : ''}">{n.text}</p>{/if}</div>
        {#if n.actions?.length}<span class="flex shrink-0 gap-1.5">{@render acts(n.actions, "More")}</span>{/if}
      </div>
    {:else if n.type === "stats"}
      <dl class="grid grid-cols-[repeat(auto-fit,minmax(7rem,1fr))] gap-x-6 gap-y-3">
        {#each n.items as s, k (k)}
          <div class="flex min-w-0 flex-col">
            <dt class="truncate text-[13px] text-muted-foreground">{s.label}</dt>
            <dd class="truncate text-base font-medium tabular-nums {INK[s.tone] ?? ''}">{s.value}{#if s.note}<span class="ms-2 text-[13px] font-normal text-muted-foreground">{s.note}</span>{/if}</dd>
          </div>
        {/each}
      </dl>
    {:else if n.type === "progress"}
      <div class="flex flex-col gap-2 text-sm">
        <div class="flex justify-between gap-4"><span>{n.label}</span><span class="text-muted-foreground tabular-nums">{n.text || `${n.value} of ${n.max}`}</span></div>
        <div class="h-1.5 overflow-hidden rounded-full bg-input" role="progressbar" aria-label={n.label} aria-valuenow={n.value} aria-valuemin="0" aria-valuemax={n.max}><div class="h-full rounded-full {FILLS[n.tone]}" style:width="{(n.value / n.max) * 100}%"></div></div>
      </div>
    {:else if n.type === "rating"}
      <p class="flex items-center gap-2 text-sm">
        <span class="relative inline-flex" role="img" aria-label="{n.value} out of {n.max}">
          {#each ["text-foreground/15", "absolute inset-0 overflow-hidden text-warning"] as layer, k (k)}
            <span class="flex {layer}" style:width={k ? `${(n.value / n.max) * 100}%` : null}>{#each { length: n.max } as _, s (s)}<svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.4l-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" /></svg>{/each}</span>
          {/each}
        </span>
        {#if n.text}<span class="text-muted-foreground">{n.text}</span>{/if}
      </p>
    {:else if n.type === "item" || n.type === "user"}
      {@const title = n.title ?? n.name ?? n.user}
      {@const href = n.type === "user" ? n.account && userHref(n.account) : n.url}
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-border/60 text-sm {RULED.includes(nodes[i - 1]?.type) ? 'border-t pt-3' : ''}">
        {#if n.type === "user"}<Avatar text={title} src={n.avatar} account={n.account} />
        {:else if n.image}<img src={n.image} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="size-10 shrink-0 rounded-md object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8" />{/if}
        <div class="flex min-w-32 flex-1 flex-col">
          <span class="flex min-w-0 items-center gap-2">
            {#if href}<a {href} target={n.url ? "_blank" : undefined} rel={n.url ? "noopener noreferrer" : undefined} class="truncate font-medium [@media(hover:hover)]:hover:underline">{title}</a>{:else}<span class="truncate font-medium">{title}</span>{/if}
            {#if n.badge}<Tag tone={n.tone ?? "neutral"}>{n.badge}</Tag>{/if}
          </span>
          {#if n.text}<span class="line-clamp-2 text-muted-foreground [overflow-wrap:anywhere]">{n.text}</span>{/if}
        </div>
        {#if n.value}<span class="shrink-0 tabular-nums">{n.value}</span>{/if}
        {#if n.at}{@render when(n.at)}{/if}
        {#if n.actions?.length}<span class="flex shrink-0 gap-1.5 @max-md/panel:w-full">{@render acts(n.actions, `More for ${title}`)}</span>{/if}
      </div>
    {:else if n.type === "timeline"}
      <ol class="flex min-w-0 flex-col text-sm">
        {#each n.items as e, k (k)}
          <li class="relative flex min-w-0 gap-3 pb-4 last:pb-0">
            {#if k < n.items.length - 1}<span class="absolute start-[3.5px] top-4 -bottom-0.5 w-px bg-border" aria-hidden="true"></span>{/if}
            <span class="mt-1.5 size-2 shrink-0 rounded-full {DOTS[e.tone] ?? 'bg-foreground/40'}" aria-hidden="true"></span>
            <div class="flex min-w-0 flex-1 flex-col">
              <span class="flex min-w-0 items-baseline justify-between gap-3">{#if e.url}<a href={e.url} target="_blank" rel="noopener noreferrer" class="min-w-0 underline decoration-foreground/30 underline-offset-2">{e.title}</a>{:else}<span class="min-w-0">{e.title}</span>{/if}{#if e.at}{@render when(e.at)}{/if}</span>
              {#if e.text}<span class="whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">{e.text}</span>{/if}
            </div>
          </li>
        {/each}
      </ol>
    {:else if n.type === "gallery"}
      <ul class="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-3 text-[13px]">
        {#each n.items as img, k (k)}
          {@const covered = img.hidden && !revealed[img.url]}
          <li class="flex min-w-0 flex-col gap-1.5">
            <div class="relative aspect-square overflow-hidden rounded-md">
              <a href={img.url} target="_blank" rel="noopener noreferrer" class="block size-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset" inert={covered}><img src={img.url} alt={img.alt ?? ""} loading="lazy" decoding="async" referrerpolicy="no-referrer" class="size-full rounded-md object-cover outline outline-1 -outline-offset-1 outline-black/8 dark:outline-white/8 {covered ? 'scale-110 blur-2xl' : ''}" /></a>
              {#if covered}<span class="absolute inset-0 grid place-items-center"><Button size="sm" onclick={() => (revealed[img.url] = true)}>Show</Button></span>{/if}
            </div>
            {#if img.text}<span class="truncate text-muted-foreground" title={img.text}>{img.text}</span>{/if}
            {#if img.actions?.length}<span class="flex flex-wrap gap-1.5">{@render acts(img.actions, "More for this image")}</span>{/if}
          </li>
        {/each}
      </ul>
    {:else if n.type === "video"}
      <video src={n.url} poster={n.poster} controls preload="metadata" class="max-h-96 w-fit max-w-full rounded-md" aria-label={n.title ?? "Video"}><track kind="captions" /></video>
    {:else if n.type === "audio"}
      <div class="flex min-w-0 flex-col gap-1.5 text-sm">{#if n.title}<span>{n.title}</span>{/if}<audio src={n.url} controls preload="none" class="h-10 w-full max-w-md" aria-label={n.title ?? "Audio"}></audio></div>
    {:else if n.type === "file"}
      <a href={n.url} target="_blank" rel="noopener noreferrer" class="flex w-fit max-w-full min-w-0 items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(hover:hover)]:hover:bg-nav-hover"><Icon name="download" size={15} class="shrink-0 text-muted-foreground" /><span class="truncate">{n.name}</span>{#if n.text}<span class="shrink-0 text-muted-foreground">{n.text}</span>{/if}</a>
    {:else if n.type === "diff"}
      <div class="flex min-w-0 flex-col gap-1.5 text-sm">
        {#if n.label}<span class="text-muted-foreground">{n.label}</span>{/if}
        <div class="flex flex-col gap-1 whitespace-pre-line [overflow-wrap:anywhere]">
          <del class="flex gap-2 rounded-sm bg-destructive/10 px-2 py-1 no-underline"><span class="text-destructive select-none" aria-hidden="true">−</span>{n.before || "Empty"}</del>
          <ins class="flex gap-2 rounded-sm bg-success/10 px-2 py-1 no-underline"><span class="text-success-ink select-none" aria-hidden="true">+</span>{n.after || "Empty"}</ins>
        </div>
      </div>
    {:else if n.type === "columns"}
      <div class="@container min-w-0"><div class="grid gap-x-8 gap-y-4 @md:grid-cols-(--cols)" style:--cols={n.items.map((c) => `minmax(0,${c.width}fr)`).join(" ")}>
        {#each n.items as c, k (k)}<Self nodes={c.body} {view} {values} {errors} />{/each}
      </div></div>
    {:else if n.type === "card"}
      <section class="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-3 text-sm" aria-label={n.title}>
        {#if n.title || n.badge || n.actions.length}
          <div class="flex min-w-0 items-center gap-2">
            {#if n.title}<h3 class="min-w-0 truncate font-medium">{#if n.url}<a href={n.url} target="_blank" rel="noopener noreferrer" class="[@media(hover:hover)]:hover:underline">{n.title}</a>{:else}{n.title}{/if}</h3>{/if}
            {#if n.badge}<Tag tone={n.tone ?? "neutral"}>{n.badge}</Tag>{/if}
            {#if n.actions.length}<span class="-my-1 ms-auto flex shrink-0 gap-1.5">{@render acts(n.actions, `More for ${n.title ?? "this card"}`)}</span>{/if}
          </div>
        {/if}
        <Self nodes={n.items} {view} {values} {errors} />
      </section>
    {:else if n.type === "collapse"}
      {@const shown = folds[i] ?? n.open}
      <div class="flex min-w-0 flex-col gap-3">
        <button type="button" class="flex min-h-8 w-fit cursor-pointer items-center gap-1.5 rounded-sm text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={shown} onclick={() => (folds[i] = !shown)}><Icon name="right" size={14} class="chevron {shown ? 'rotate-90' : ''}" />{n.label}</button>
        <Unfold open={shown}><Self nodes={n.items} {view} {values} {errors} /></Unfold>
      </div>
    {:else if n.type === "form"}
      <PanelForm node={n} {view} />
    {:else if n.type === "divider"}
      <hr class="border-border" />
    {:else if n.type === "button"}
      <div class="flex">{@render press(n)}</div>
    {:else if n.type === "menu"}
      <div class="flex">{@render more(n.label, n.items)}</div>
    {:else if n.type === "frame"}
      <PanelFrame {...n} />
    {:else if values}
      <PanelField node={n} bind:value={values[n.name]} error={errors[n.name]} />
    {/if}
{/snippet}

<div class="flex min-w-0 flex-col {className}">
  {#each nodes as n, i (n.id ?? i)}
    {#if n.hover}
      <HoverCard openDelay={350}>
        <HoverCardTrigger>
          {#snippet child({ props })}<div {...props} class="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">{@render draw(n, i)}</div>{/snippet}
        </HoverCardTrigger>
        <HoverCardContent align="start" class="w-72"><Self nodes={n.hover} {view} /></HoverCardContent>
      </HoverCard>
    {:else}
      {@render draw(n, i)}
    {/if}
  {/each}
</div>
