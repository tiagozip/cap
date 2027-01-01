<script>
import { Input, Row, Select, Switch } from "../../components/cap/index.js";
import Block from "../../polish/settings-c/Block.svelte";
import Unfold from "../../polish/settings-c/Unfold.svelte";
import { OBFUSCATION, obfuscationOf } from "./form.js";

let { form = $bindable(), errors = {} } = $props();

const canFallBack = $derived(
  form.protocol === "hashwx" && form.instrumentation,
);
</script>

<Block id="sec-puzzle" title="Puzzle">
  <Row label="Puzzle type" for="cfgChallengeProtocol">
    <Select
      id="cfgChallengeProtocol"
      options={[
        ["hashwx", "HashWX (recommended)"],
        ["sha256-pow", "SHA-256"],
      ]}
      bind:value={form.protocol}
    />
  </Row>

  <Unfold open={canFallBack}>
    <Row
      label="Allow SHA-256 when WebAssembly is off"
      for="cfgSha256Fallback"
      warning="Safari in Lockdown Mode and Tor Browser at Safer or Safest turn WebAssembly off. A bot can turn it off too, to get a puzzle that graphics cards solve much faster."
    >
      <Switch id="cfgSha256Fallback" bind:checked={form.sha256Fallback} />
    </Row>
  </Unfold>

  <Unfold nested={canFallBack} open={form.protocol === "sha256-pow" || (canFallBack && form.sha256Fallback)} class="divide-y divide-border">
    <Row label="Difficulty" for="cfgDifficulty" hint="Each step is about 16 times harder">
      <div class="flex w-full flex-col @2xl/row:max-w-sm @2xl/row:items-end">
        <Input
          type="number"
          id="cfgDifficulty"
          inputmode="numeric"
          min="1"
          max="8"
          class="w-24 tabular-nums"
          invalid={!!errors.difficulty}
          aria-describedby={errors.difficulty ? "cfgDifficulty-error" : undefined}
          bind:value={form.difficulty}
        />
        <Unfold open={!!errors.difficulty}><p id="cfgDifficulty-error" class="pt-1.5 text-sm text-destructive">{errors.difficulty}</p></Unfold>
      </div>
    </Row>
    <Row label="Puzzles per solve" for="cfgChallengeCount">
      <div class="flex w-full flex-col @2xl/row:max-w-sm @2xl/row:items-end">
        <Input
          type="number"
          id="cfgChallengeCount"
          inputmode="numeric"
          min="1"
          max="500"
          class="w-24 tabular-nums"
          invalid={!!errors.challengeCount}
          aria-describedby={errors.challengeCount ? "cfgChallengeCount-error" : undefined}
          bind:value={form.challengeCount}
        />
        <Unfold open={!!errors.challengeCount}><p id="cfgChallengeCount-error" class="pt-1.5 text-sm text-destructive">{errors.challengeCount}</p></Unfold>
      </div>
    </Row>
  </Unfold>

  <Row
    label="Instrumentation"
    for="cfgInstrumentation"
    help={form.instrumentation ? "" : "Cap can't tell bots from people without it, so only the puzzle slows them down."}
  >
    <Switch id="cfgInstrumentation" bind:checked={form.instrumentation} />
  </Row>
  <Unfold open={form.instrumentation}>
    <Row label="Instrumentation obfuscation" for="cfgObfuscation" hint="Stronger levels use more server CPU for every challenge">
      <Select
        id="cfgObfuscation"
        options={Object.entries(OBFUSCATION)}
        bind:value={
          () => String(obfuscationOf(form.obfuscationLevel)),
          (v) => (form.obfuscationLevel = Number(v))
        }
      />
    </Row>
  </Unfold>
</Block>
