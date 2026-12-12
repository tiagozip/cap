<script>
import {
  Button,
  Checkbox,
  Group,
  Icon,
  Input,
  Row,
  Switch,
} from "../../components/cap/index.js";
import { app, pageHref } from "../../lib/state.svelte.js";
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

<Group id="cfgAccess" title="Access">
  <Row
    label="Use the server defaults"
    for="cfgAccessDefaults"
    help={form.accessCustom ? undefined : `${serverSummary[0].toUpperCase()}${serverSummary.slice(1)}.`}
  >
    <div class="flex items-center gap-3">
      {#if !form.accessCustom}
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
  {#if form.accessCustom}
  <Row
    label="Rate limit"
    help="Blank uses the server default of {max} every {seconds} seconds."
  >
    <div class="flex flex-col gap-1.5 md:items-end">
      <div class="flex items-center gap-2 text-sm whitespace-nowrap text-muted-foreground">
        <Input
          id="cfgRatelimitMax"
          type="number"
          inputmode="numeric"
          min="1"
          max="10000"
          class="max-w-20 tabular-nums"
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
          class="max-w-20 tabular-nums"
          aria-label="Seconds"
          invalid={!!errors.ratelimitSeconds}
          aria-describedby={rateError ? "cfgRate-error" : undefined}
          bind:value={form.ratelimitSeconds}
        />
        <span>seconds</span>
      </div>
      {#if rateError}<p id="cfgRate-error" class="text-sm text-destructive">{rateError}</p>{/if}
    </div>
  </Row>

  <div>
    <Row label="Restrict allowed domains" for="cfgCorsEnabled" help="Only these sites can use this key.">
      <Switch id="cfgCorsEnabled" bind:checked={form.corsOn} />
    </Row>
    {#if form.corsOn}
      <div class="-mt-2 flex w-full flex-col gap-1.5 pb-5 md:ms-auto md:max-w-sm">
        <OriginList
          id="cfgOrigin"
          bind:values={form.origins}
          bind:bad={originBad}
          describedby={errors.origins ? "cfgOrigin-error" : undefined}
        />
        {#if errors.origins}<p id="cfgOrigin-error" class="text-sm text-destructive">{errors.origins}</p>{/if}
      </div>
    {/if}
  </div>

  <Row label="Block curl, scripts and other non-browsers" for="cfgBlockNonBrowserUA">
    <Switch id="cfgBlockNonBrowserUA" bind:checked={form.blockNonBrowserUA} />
  </Row>

  <div>
    <Row
      label="Block requests missing browser headers"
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
    {#if form.headersOn}
      <fieldset class="-mt-2 grid w-full gap-x-6 gap-y-2.5 pb-5 sm:grid-cols-2 md:ms-auto md:max-w-md">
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
            <span class="font-mono text-sm whitespace-nowrap">{h}</span>
          </label>
        {/each}
      </fieldset>
    {/if}
  </div>
  {/if}
</Group>
