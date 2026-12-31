<script>
let { ink = null, photo = false } = $props();

const ground = $derived(photo ? "photo" : ink);
</script>

<footer data-on={ground}>
  <details class="about text-[13px] text-muted-foreground">
    <summary class="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-[9px] px-3 py-2.5 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50 [@media(hover:hover)]:hover:text-foreground [&::-webkit-details-marker]:hidden">
      <span class="question">What is this server?</span>
      <svg class="chevron size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6l6 -6" /></svg>
    </summary>
    <div class="flex flex-col gap-2 px-3 pt-0.5 pb-3.5 leading-relaxed text-pretty">
      <p>This runs Cap, an open source CAPTCHA, for a website's owner. If it shows up in your logs, that's visitors' browsers solving a short proof of work instead of an image puzzle. It isn't malware or a crypto miner.</p>
      <p><a class="rounded-sm text-foreground underline underline-offset-4 outline-none [text-decoration-skip-ink:auto] focus-visible:ring-2 focus-visible:ring-ring/50" href="https://trycap.dev/guide/workings" target="_blank" rel="noopener">How Cap works</a></p>
    </div>
  </details>
  <a class="report rounded-sm text-[13px] underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50" href="https://github.com/tiagozip/cap/issues/new/choose" target="_blank" rel="noopener">Report an issue</a>
</footer>

<style>
  footer {
    position: relative;
    z-index: 1;
    grid-row: 3;
    align-self: start;
    width: 100%;
    max-width: var(--card);
    padding: 20px var(--inset) 32px;
  }

  .about {
    border-radius: var(--button);
    corner-shape: round;
    border: 1px solid transparent;
    transition:
      background-color 200ms ease-out,
      border-color 200ms ease-out;
  }

  .about[open] {
    border-color: var(--border);
    background: var(--sidebar);
  }

  .question {
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
    text-underline-offset: 4px;
  }

  footer[data-on="light"] .about:not([open]) summary {
    color: #fff;
  }

  footer[data-on="dark"] .about:not([open]) summary {
    color: #000;
  }

  footer[data-on="photo"] .about {
    background: var(--background);
  }

  .report {
    --strong: var(--foreground);
    position: absolute;
    top: calc(20px + 11px);
    right: calc(var(--inset) + 13px);
    color: var(--muted-foreground);
  }

  footer[data-on="light"] .about:not([open]) + .report {
    --strong: #fff;
    color: #fff;
  }

  footer[data-on="dark"] .about:not([open]) + .report {
    --strong: #000;
    color: #000;
  }

  .report::before {
    position: absolute;
    inset: -10px -8px;
    content: "";
  }

  @media (max-width: 23rem) {
    .report {
      position: relative;
      inset: auto;
      display: block;
      width: fit-content;
      margin: 8px 13px 0;
    }
  }

  @media (hover: hover) {
    .report:hover {
      color: var(--strong);
      text-decoration-line: underline;
    }
  }

  .about[open] .chevron {
    rotate: 180deg;
  }

  @media (prefers-reduced-motion: reduce) {
    .about {
      transition: none;
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .chevron {
      transition: rotate 200ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .about {
      interpolate-size: allow-keywords;
    }

    .about::details-content {
      block-size: 0;
      overflow: clip;
      opacity: 0;
      transition:
        block-size 200ms cubic-bezier(0.22, 1, 0.36, 1),
        opacity 200ms ease-out,
        content-visibility 200ms allow-discrete;
    }

    .about[open]::details-content {
      block-size: auto;
      opacity: 1;
    }
  }
  @media (max-height: 650px) {
    footer:not(:has(details[open])) {
      padding-bottom: 0;
    }
  }

  @media (max-height: 420px) {
    footer {
      padding-block: 10px 6px;
    }

    .report {
      top: calc(10px + 11px);
    }
  }
</style>
