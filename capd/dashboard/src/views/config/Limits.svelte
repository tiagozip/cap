<script>
import {
  Button,
  Checkbox,
  Icon,
  Input,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { me } from "../../lib/me.svelte.js";
import { app, pageHref } from "../../lib/state.svelte.js";
import Block from "../../polish/settings-c/Block.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { BROWSER_HEADERS } from "./form.js";
import OriginList from "./OriginList.svelte";

let { form = $bindable(), errors = {}, originBad = $bindable({}) } = $props();
const max = $derived(app.settings.ratelimit?.max ?? 30);
const seconds = $derived((app.settings.ratelimit?.duration ?? 5000) / 1000);
const rateError = $derived(errors.ratelimitMax ?? errors.ratelimitSeconds);
const serverOrigins = $derived(app.settings.cors?.origins ?? []);
const serverFilter = $derived(app.settings.filtering ?? {});
const serverSummary = $derived(
  [
    `${max} challenges every ${seconds} seconds per visitor`,
    serverOrigins.length ? `only ${serverOrigins.join(", ")}` : "any website",
    serverFilter.blockNonBrowserUA ? "blocks non-browsers" : "",
    serverFilter.requiredHeaders?.length
      ? `requires ${serverFilter.requiredHeaders.length} browser ${serverFilter.requiredHeaders.length === 1 ? "header" : "headers"}`
      : "",
  ]
    .filter(Boolean)
    .join(", "),
);

const customize = (on) => {
  form.accessCustom = on;
  if (!on || form.ratelimitMax !== null || form.corsOn || form.headersOn)
    return;
  form.ratelimitMax = max;
  form.ratelimitSeconds = seconds;
  form.corsOn = serverOrigins.length > 0;
  form.origins = [...serverOrigins];
  form.blockNonBrowserUA = !!serverFilter.blockNonBrowserUA;
  form.headersOn = !!serverFilter.requiredHeaders?.length;
  form.requiredHeaders = [...(serverFilter.requiredHeaders ?? [])];
};
</script>

<Block id="sec-access" title="Request limits">
  <Row
    label="Use the server defaults"
    inline
    for="cfgAccessDefaults"
    help={form.accessCustom ? "" : `${serverSummary[0].toUpperCase()}${serverSummary.slice(1)}.`}
  >
    <div class="flex items-center justify-end gap-3">
      {#if !form.accessCustom && me.admin}
        <Button size="sm" variant="ghost" href={pageHref(`/settings/security`)}>
          Change defaults
          <Icon name="right" size={13} />
        </Button>
      {/if}
      <Switch
        id="cfgAccessDefaults"
        bind:checked={() => !form.accessCustom, (on) => customize(!on)}
      />
    </div>
  </Row>
  <Unfold open={form.accessCustom} class="divide-y divide-border">
  <Row label="Rate limit">
    <div class="flex w-full flex-col @2xl/row:max-w-sm">
      <div class="flex items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
        <Input
          id="cfgRatelimitMax"
          type="number"
          inputmode="numeric"
          min="1"
          max="10000"
          class="min-w-0 flex-1 tabular-nums"
          placeholder={String(max)}
          aria-label="Requests"
          invalid={!!errors.ratelimitMax}
          aria-describedby={rateError ? "cfgRate-error" : undefined}
          bind:value={form.ratelimitMax}
        />
        <span>requests every</span>
        <Input
          id="cfgRatelimitSeconds"
          type="number"
          inputmode="numeric"
          min="1"
          max="3600"
          class="min-w-0 flex-1 tabular-nums"
          placeholder={String(seconds)}
          aria-label="Seconds"
          invalid={!!errors.ratelimitSeconds}
          aria-describedby={rateError ? "cfgRate-error" : undefined}
          bind:value={form.ratelimitSeconds}
        />
        <span>seconds</span>
      </div>
      <Unfold open={!!rateError}><p id="cfgRate-error" class="pt-1.5 text-sm text-destructive">{rateError}</p></Unfold>
    </div>
  </Row>

  <div class="@container/cors">
    <Row label="Only allow my websites" for="cfgCorsEnabled">
      <Switch id="cfgCorsEnabled" bind:checked={form.corsOn} />
    </Row>
    <Unfold open={form.corsOn}>
      <div class="flex w-full flex-col pb-5 @2xl/cors:ms-auto @2xl/cors:max-w-sm">
        <OriginList
          id="cfgOrigin"
          bind:values={form.origins}
          bind:bad={originBad}
          describedby={errors.origins ? "cfgOrigin-error" : undefined}
        />
        <Unfold open={!!errors.origins}><p id="cfgOrigin-error" class="pt-1.5 text-sm text-destructive">{errors.origins}</p></Unfold>
      </div>
    </Unfold>
  </div>

  <Row label="Block curl, scripts and other non-browsers" for="cfgBlockNonBrowserUA">
    <Switch id="cfgBlockNonBrowserUA" bind:checked={form.blockNonBrowserUA} />
  </Row>

  <div class="@container/hdr">
    <Row
      label="Require browser headers"
      for="cfgRequiredHeadersEnabled"
    >
      <Switch
        id="cfgRequiredHeadersEnabled"
        bind:checked={form.headersOn}
        onchange={(on) => {
          if (on && !form.requiredHeaders.length) form.requiredHeaders = ["accept-language", "accept-encoding"];
        }}
      />
    </Row>
    <Unfold open={form.headersOn}>
      <fieldset class="min-w-0 grid w-full gap-x-6 gap-y-2.5 pb-5 @md/hdr:grid-cols-2 @2xl/hdr:ms-auto @2xl/hdr:max-w-sm">
        <legend class="sr-only">Required headers</legend>
        {#each BROWSER_HEADERS as h (h)}
          <label class="flex cursor-pointer items-center gap-2.5">
            <Checkbox
              label={h}
              bind:checked={
                () => form.requiredHeaders.includes(h),
                (on) =>
                  (form.requiredHeaders = on
                    ? [...form.requiredHeaders, h]
                    : form.requiredHeaders.filter((x) => x !== h))
              }
            />
            <span class="text-sm whitespace-nowrap">{h}</span>
          </label>
        {/each}
      </fieldset>
    </Unfold>
  </div>
  </Unfold>
</Block>
