<script>
import {
  Group,
  Input,
  Row,
  Segmented,
  Select,
  Switch,
} from "../../components/cap/index.js";
import { app } from "../../lib/state.svelte.js";
import SolveCost from "../../polish/key-settings/SolveCost.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { OBFUSCATION, obfuscationOf } from "./form.js";

let { form = $bindable(), errors = {}, baseline } = $props();
</script>

<Group
  id="cfgPuzzle"
  title="Puzzle"
>
  <Row label="Puzzle type">
    <div id="cfgChallengeProtocol" class="w-full @2xl/row:max-w-sm">
    <Segmented
      label="Puzzle type"
      class="w-full"
      options={[
        ["hashwx", "HashWX (recommended)"],
        ["sha256-pow", "SHA-256"],
      ]}
      bind:value={form.protocol}
    />
    </div>
  </Row>

  <SolveCost siteKey={app.key.siteKey} {form} baseline={baseline ?? form} />

  <Unfold open={form.protocol === "hashwx"}>
    <Row
      label="Allow SHA-256 when WebAssembly is off"
      for="cfgSha256Fallback"
      warning="Safari in Lockdown Mode and Tor Browser at Safer or Safest turn WebAssembly off. A bot can turn it off too, to get a puzzle that graphics cards solve much faster."
    >
      <Switch id="cfgSha256Fallback" bind:checked={form.sha256Fallback} />
    </Row>
  </Unfold>

  <Unfold nested={form.protocol === "hashwx"} open={form.protocol === "sha256-pow" || form.sha256Fallback} class="divide-y divide-border">
    <Row label="Difficulty" for="cfgDifficulty" hint="Each step is about 16 times harder">
      <div class="flex w-full flex-col @2xl/row:max-w-sm">
        <Input
          type="number"
          id="cfgDifficulty"
          inputmode="numeric"
          min="1"
          max="8"
          class="tabular-nums"
          invalid={!!errors.difficulty}
          aria-describedby={errors.difficulty ? "cfgDifficulty-error" : undefined}
          bind:value={form.difficulty}
        />
        <Unfold open={!!errors.difficulty}><p id="cfgDifficulty-error" class="pt-1.5 text-sm text-destructive">{errors.difficulty}</p></Unfold>
      </div>
    </Row>
    <Row label="Puzzles per solve" for="cfgChallengeCount">
      <div class="flex w-full flex-col @2xl/row:max-w-sm">
        <Input
          type="number"
          id="cfgChallengeCount"
          inputmode="numeric"
          min="1"
          max="500"
          class="tabular-nums"
          invalid={!!errors.challengeCount}
          aria-describedby={errors.challengeCount ? "cfgChallengeCount-error" : undefined}
          bind:value={form.challengeCount}
        />
        <Unfold open={!!errors.challengeCount}><p id="cfgChallengeCount-error" class="pt-1.5 text-sm text-destructive">{errors.challengeCount}</p></Unfold>
      </div>
    </Row>
  </Unfold>

  {#if form.instrumentation}
    <Row label="Browser check obfuscation" for="cfgObfuscation" hint="Stronger levels use more server CPU for every challenge">
      <Select
        id="cfgObfuscation"
        class="w-full @2xl/row:max-w-sm"
        options={Object.entries(OBFUSCATION)}
        bind:value={
          () => String(obfuscationOf(form.obfuscationLevel)),
          (v) => (form.obfuscationLevel = Number(v))
        }
      />
    </Row>
  {/if}
</Group>
